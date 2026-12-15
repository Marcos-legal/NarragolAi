package com.narragol.ai.narration

import android.content.Context
import android.media.AudioAttributes
import android.media.AudioFormat
import android.media.AudioTrack
import android.speech.tts.TextToSpeech
import android.speech.tts.UtteranceProgressListener
import android.util.Base64
import com.narragol.ai.model.ActiveVoiceEngineId
import com.narragol.ai.model.NarrationEmotionProfile
import com.narragol.ai.model.NarratorSettings
import com.narragol.ai.model.VoiceEngineMode
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.cancel
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.isActive
import kotlinx.coroutines.launch
import kotlinx.coroutines.suspendCancellableCoroutine
import kotlinx.coroutines.withContext
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.RequestBody.Companion.toRequestBody
import org.json.JSONObject
import java.util.Locale
import java.util.concurrent.TimeUnit
import java.util.concurrent.atomic.AtomicInteger
import kotlin.coroutines.resume

data class VoiceEngineState(
    val offlineTtsReady: Boolean = false,
    val isSpeaking: Boolean = false,
    val isGenerating: Boolean = false,
    val isMuted: Boolean = false,
    val activeEngine: ActiveVoiceEngineId = ActiveVoiceEngineId.IDLE,
    val queueSize: Int = 0,
    val lastLatencyMs: Long? = null,
    val lastSpokenText: String? = null,
    val lastNotice: String? = null,
    val lastError: String? = null
)

data class VoiceSpeakRequest(
    val text: String,
    val emotionProfile: NarrationEmotionProfile,
    val priority: Int,
    val settings: NarratorSettings,
    val bypassCooldown: Boolean = false
)

/**
 * Porte conceitual nativo de src/services/humanVoiceEngine.ts.
 *
 * Prioridade de voz:
 * 1) gemini-3.8-flash-tts via backend HTTPS seguro (/api/tts/synthesize)
 * 2) gemini-3.8-flash-lite-tts via backend HTTPS seguro
 * 3) android.speech.tts.TextToSpeech (pt-BR) offline no aparelho
 *
 * Nenhuma chave da API Gemini e armazenada no APK.
 */
class HumanVoiceEngine(context: Context) {

    private val appContext = context.applicationContext
    private val scope = CoroutineScope(SupervisorJob() + Dispatchers.Main.immediate)

    private val httpClient = OkHttpClient.Builder()
        .connectTimeout(12, TimeUnit.SECONDS)
        .readTimeout(22, TimeUnit.SECONDS)
        .writeTimeout(12, TimeUnit.SECONDS)
        .build()

    private val _state = MutableStateFlow(VoiceEngineState())
    val state: StateFlow<VoiceEngineState> = _state.asStateFlow()

    private val queue = ArrayDeque<VoiceSpeakRequest>()
    private val utteranceCounter = AtomicInteger(1)
    private var workerJob: Job? = null
    private var currentTrack: AudioTrack? = null
    private var lastSpokenAtMs: Long = 0L

    private var offlineTts: TextToSpeech? = null
    private var offlineTtsInitialized = false
    private var pendingUtteranceResume: ((Boolean) -> Unit)? = null

    init {
        initOfflineTts()
    }

    private fun initOfflineTts() {
        try {
            offlineTts = TextToSpeech(appContext) { status ->
                val ready = status == TextToSpeech.SUCCESS
                if (ready) {
                    val ptBr = Locale("pt", "BR")
                    val langResult = offlineTts?.setLanguage(ptBr)
                    val supported = langResult != TextToSpeech.LANG_MISSING_DATA &&
                        langResult != TextToSpeech.LANG_NOT_SUPPORTED
                    offlineTtsInitialized = supported
                    _state.update {
                        it.copy(
                            offlineTtsReady = supported,
                            lastNotice = if (supported) {
                                "TextToSpeech pt-BR pronto no aparelho."
                            } else {
                                "Idioma pt-BR indisponivel no TTS do sistema."
                            }
                        )
                    }
                } else {
                    offlineTtsInitialized = false
                    _state.update {
                        it.copy(
                            offlineTtsReady = false,
                            lastError = "Falha ao inicializar TextToSpeech do Android."
                        )
                    }
                }
            }
            offlineTts?.setOnUtteranceProgressListener(object : UtteranceProgressListener() {
                override fun onStart(utteranceId: String?) = Unit

                override fun onDone(utteranceId: String?) {
                    pendingUtteranceResume?.invoke(true)
                    pendingUtteranceResume = null
                }

                @Deprecated("Deprecated in Java")
                override fun onError(utteranceId: String?) {
                    pendingUtteranceResume?.invoke(false)
                    pendingUtteranceResume = null
                }

                override fun onError(utteranceId: String?, errorCode: Int) {
                    pendingUtteranceResume?.invoke(false)
                    pendingUtteranceResume = null
                }
            })
        } catch (t: Throwable) {
            _state.update {
                it.copy(
                    offlineTtsReady = false,
                    lastError = "Erro ao configurar TTS offline: ${t.message}"
                )
            }
        }
    }

    fun enqueue(request: VoiceSpeakRequest) {
        if (request.text.isBlank()) return
        if (_state.value.isMuted) return

        // Preempcao para lances urgentes (ex: gol = prioridade 3)
        if (request.priority >= 3) {
            queue.clear()
            stopActiveAudio()
        } else if (queue.size >= 4) {
            queue.removeFirst()
        }

        queue.addLast(request)
        _state.update { it.copy(queueSize = queue.size) }

        if (workerJob?.isActive != true) {
            workerJob = scope.launch { processQueue() }
        }
    }

    fun setMuted(muted: Boolean) {
        _state.update { it.copy(isMuted = muted) }
        if (muted) {
            stopAll()
        }
    }

    fun stopAll() {
        queue.clear()
        workerJob?.cancel()
        workerJob = null
        stopActiveAudio()
        _state.update {
            it.copy(
                isSpeaking = false,
                isGenerating = false,
                activeEngine = ActiveVoiceEngineId.IDLE,
                queueSize = 0
            )
        }
    }

    private fun stopActiveAudio() {
        try {
            currentTrack?.pause()
            currentTrack?.flush()
            currentTrack?.release()
        } catch (_: Throwable) {
        } finally {
            currentTrack = null
        }

        try {
            offlineTts?.stop()
        } catch (_: Throwable) {
        }
        pendingUtteranceResume?.invoke(false)
        pendingUtteranceResume = null
    }

    private suspend fun processQueue() {
        while (scope.isActive && queue.isNotEmpty()) {
            val req = queue.removeFirst()
            _state.update { it.copy(queueSize = queue.size) }

            if (!req.bypassCooldown && req.priority < 3) {
                val elapsed = System.currentTimeMillis() - lastSpokenAtMs
                val minGap = req.settings.commentaryFrequency.minGapMs
                if (elapsed < minGap) {
                    delay(minGap - elapsed)
                }
            }

            if (_state.value.isMuted) break
            speakSingle(req)
            lastSpokenAtMs = System.currentTimeMillis()
        }

        _state.update {
            it.copy(
                isSpeaking = false,
                isGenerating = false,
                activeEngine = ActiveVoiceEngineId.IDLE,
                queueSize = queue.size
            )
        }
    }

    private suspend fun speakSingle(req: VoiceSpeakRequest) {
        val settings = req.settings
        val started = System.currentTimeMillis()
        val backendUrl = settings.backendBaseUrl.trim().trimEnd('/')
        val canTryBackend = settings.allowExternalTts &&
            backendUrl.startsWith("https://") &&
            settings.voiceEngineMode != VoiceEngineMode.OFFLINE_TTS

        if (canTryBackend) {
            val modelsToTry = when (settings.voiceEngineMode) {
                VoiceEngineMode.GEMINI_FLASH -> listOf("gemini-3.8-flash-tts")
                VoiceEngineMode.GEMINI_FLASH_LITE -> listOf("gemini-3.8-flash-lite-tts")
                else -> listOf("gemini-3.8-flash-tts", "gemini-3.8-flash-lite-tts")
            }

            for (modelId in modelsToTry) {
                val supportsBursts = modelId == "gemini-3.8-flash-tts"
                val engineLabel = if (supportsBursts) {
                    ActiveVoiceEngineId.GEMINI_FLASH_TTS
                } else {
                    ActiveVoiceEngineId.GEMINI_FLASH_LITE_TTS
                }

                val preparedText = VoiceDirection.prepareTextForGeminiTts(
                    rawText = req.text,
                    profile = req.emotionProfile,
                    dictionary = settings.pronunciationDictionary,
                    supportsVocalBursts = supportsBursts,
                    goalCelebrationDuration = settings.goalCelebrationDuration
                )
                val styleDirection = VoiceDirection.buildGeminiStyleDirection(
                    profile = req.emotionProfile,
                    style = settings.style,
                    intensity = settings.intensity
                )

                _state.update {
                    it.copy(
                        isGenerating = true,
                        activeEngine = engineLabel,
                        lastError = null
                    )
                }

                val wavResult = requestBackendTtsWav(
                    backendBaseUrl = backendUrl,
                    model = modelId,
                    voiceName = settings.geminiVoiceName.apiName,
                    text = preparedText,
                    styleDirection = styleDirection
                )

                if (wavResult.wavBytes != null) {
                    val latency = System.currentTimeMillis() - started
                    _state.update {
                        it.copy(
                            isGenerating = false,
                            isSpeaking = true,
                            activeEngine = engineLabel,
                            lastLatencyMs = latency,
                            lastSpokenText = req.text,
                            lastNotice = "Voz neural via backend HTTPS ($modelId).",
                            lastError = null
                        )
                    }
                    playWavViaAudioTrack(wavResult.wavBytes, wavResult.sampleRate, settings.volume)
                    return
                } else {
                    _state.update {
                        it.copy(
                            isGenerating = false,
                            lastNotice = wavResult.errorMessage ?: "Backend TTS indisponivel no momento."
                        )
                    }
                }
            }
        }

        // Fallback garantido no aparelho via Android TextToSpeech
        if (settings.allowOfflineFallback || settings.voiceEngineMode == VoiceEngineMode.OFFLINE_TTS) {
            val offlineText = VoiceDirection.prepareTextForSpeech(
                rawText = req.text,
                profile = req.emotionProfile,
                dictionary = settings.pronunciationDictionary
            )
            val paceFactor = VoiceDirection.getSpeechPaceFactor(
                profile = req.emotionProfile,
                intensity = settings.intensity,
                engine = ActiveVoiceEngineId.ANDROID_OFFLINE_TTS
            )
            val effectiveRate = (settings.rate * paceFactor).coerceIn(0.75f, 1.35f)

            _state.update {
                it.copy(
                    isGenerating = false,
                    isSpeaking = true,
                    activeEngine = ActiveVoiceEngineId.ANDROID_OFFLINE_TTS,
                    lastLatencyMs = System.currentTimeMillis() - started,
                    lastSpokenText = req.text,
                    lastNotice = if (canTryBackend) {
                        "Backend TTS indisponivel; usando voz offline do Android."
                    } else {
                        "Usando voz offline do Android (TextToSpeech pt-BR)."
                    }
                )
            }
            speakOfflineBlocks(
                blocks = VoiceDirection.segmentNarrationBlocks(
                    preparedText = offlineText,
                    profile = req.emotionProfile,
                    goalCelebrationDuration = settings.goalCelebrationDuration
                ),
                rate = effectiveRate,
                pitch = settings.pitch
            )
        }
    }

    private data class BackendTtsResult(
        val wavBytes: ByteArray? = null,
        val sampleRate: Int = 24_000,
        val errorMessage: String? = null
    )

    private suspend fun requestBackendTtsWav(
        backendBaseUrl: String,
        model: String,
        voiceName: String,
        text: String,
        styleDirection: String
    ): BackendTtsResult = withContext(Dispatchers.IO) {
        try {
            val payload = JSONObject().apply {
                put("text", text)
                put("styleDirection", styleDirection)
                put("model", model)
                put("voiceName", voiceName)
            }
            val body = payload.toString().toRequestBody("application/json; charset=utf-8".toMediaType())
            val request = Request.Builder()
                .url("$backendBaseUrl/api/tts/synthesize")
                .post(body)
                .build()

            httpClient.newCall(request).execute().use { response ->
                val rawBody = response.body?.string().orEmpty()
                if (!response.isSuccessful) {
                    val serverMsg = runCatching {
                        JSONObject(rawBody).optString("message")
                    }.getOrNull().orEmpty()
                    return@withContext BackendTtsResult(
                        errorMessage = serverMsg.ifBlank { "HTTP ${response.code} no backend TTS." }
                    )
                }

                val json = JSONObject(rawBody)
                val b64 = json.optString("audioBase64")
                val sampleRate = json.optInt("sampleRate", 24_000)
                if (b64.isBlank()) {
                    return@withContext BackendTtsResult(errorMessage = "Audio vazio retornado pelo backend.")
                }

                val bytes = Base64.decode(b64, Base64.DEFAULT)
                BackendTtsResult(wavBytes = bytes, sampleRate = sampleRate)
            }
        } catch (t: Throwable) {
            BackendTtsResult(errorMessage = "Falha de rede com backend TTS: ${t.message}")
        }
    }

    private suspend fun playWavViaAudioTrack(
        wavOrPcmBytes: ByteArray,
        sampleRate: Int,
        volume: Float
    ) = withContext(Dispatchers.IO) {
        val pcmOffset = findWavDataOffset(wavOrPcmBytes)
        val pcmLength = wavOrPcmBytes.size - pcmOffset
        if (pcmLength <= 0) return@withContext

        val minBuf = AudioTrack.getMinBufferSize(
            sampleRate,
            AudioFormat.CHANNEL_OUT_MONO,
            AudioFormat.ENCODING_PCM_16BIT
        ).coerceAtLeast(4096)

        val audioAttributes = AudioAttributes.Builder()
            .setUsage(AudioAttributes.USAGE_ASSISTANCE_ACCESSIBILITY)
            .setContentType(AudioAttributes.CONTENT_TYPE_SPEECH)
            .build()

        val audioFormat = AudioFormat.Builder()
            .setEncoding(AudioFormat.ENCODING_PCM_16BIT)
            .setSampleRate(sampleRate)
            .setChannelMask(AudioFormat.CHANNEL_OUT_MONO)
            .build()

        val track = AudioTrack.Builder()
            .setAudioAttributes(audioAttributes)
            .setAudioFormat(audioFormat)
            .setBufferSizeInBytes(minBuf.coerceAtLeast(pcmLength.coerceAtMost(minBuf * 4)))
            .setTransferMode(AudioTrack.MODE_STREAM)
            .build()

        currentTrack = track
        try {
            track.setVolume(volume.coerceIn(0f, 1f))
            track.play()

            var cursor = pcmOffset
            while (cursor < wavOrPcmBytes.size && isActive) {
                val chunk = minOf(4096, wavOrPcmBytes.size - cursor)
                val written = track.write(wavOrPcmBytes, cursor, chunk)
                if (written <= 0) break
                cursor += written
            }

            // Aguarda escoamento basico do buffer antes de liberar
            val durationMs = ((pcmLength / 2.0) / sampleRate * 1000.0).toLong().coerceAtMost(8000L)
            delay(durationMs.coerceAtLeast(80L).coerceAtMost(600L))
        } catch (_: Throwable) {
        } finally {
            try {
                track.stop()
                track.release()
            } catch (_: Throwable) {
            }
            if (currentTrack === track) {
                currentTrack = null
            }
        }
    }

    private fun findWavDataOffset(bytes: ByteArray): Int {
        if (bytes.size >= 44 &&
            bytes[0] == 'R'.code.toByte() &&
            bytes[1] == 'I'.code.toByte() &&
            bytes[2] == 'F'.code.toByte() &&
            bytes[3] == 'F'.code.toByte()
        ) {
            var pos = 12
            while (pos + 8 <= bytes.size) {
                val isData = bytes[pos] == 'd'.code.toByte() &&
                    bytes[pos + 1] == 'a'.code.toByte() &&
                    bytes[pos + 2] == 't'.code.toByte() &&
                    bytes[pos + 3] == 'a'.code.toByte()
                if (isData) return pos + 8
                val chunkSize = ((bytes[pos + 4].toInt() and 0xFF)) or
                    ((bytes[pos + 5].toInt() and 0xFF) shl 8) or
                    ((bytes[pos + 6].toInt() and 0xFF) shl 16) or
                    ((bytes[pos + 7].toInt() and 0xFF) shl 24)
                pos += 8 + chunkSize.coerceAtLeast(0)
            }
            return 44
        }
        return 0
    }

    private suspend fun speakOfflineBlocks(
        blocks: List<SpeechBlock>,
        rate: Float,
        pitch: Float
    ) {
        val tts = offlineTts
        if (tts == null || !offlineTtsInitialized) {
            _state.update {
                it.copy(lastError = "TTS offline do sistema ainda nao esta pronto.")
            }
            return
        }

        tts.setSpeechRate(rate)
        tts.setPitch(pitch.coerceIn(0.8f, 1.25f))

        for (block in blocks) {
            if (_state.value.isMuted) break
            val utteranceId = "narragol_${utteranceCounter.incrementAndGet()}"
            suspendCancellableCoroutine<Boolean> { cont ->
                pendingUtteranceResume = { ok ->
                    if (cont.isActive) cont.resume(ok)
                }
                val result = tts.speak(block.text, TextToSpeech.QUEUE_FLUSH, null, utteranceId)
                if (result == TextToSpeech.ERROR) {
                    pendingUtteranceResume = null
                    if (cont.isActive) cont.resume(false)
                }
            }
            if (block.pauseAfterMs > 0) {
                delay(block.pauseAfterMs)
            }
        }
    }

    fun release() {
        stopAll()
        scope.cancel()
        try {
            offlineTts?.shutdown()
        } catch (_: Throwable) {
        }
        offlineTts = null
    }
}
