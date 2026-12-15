package com.narragol.ai.capture

import android.content.Intent
import android.graphics.Bitmap
import android.graphics.RectF
import com.narragol.ai.model.AndroidCaptureCapabilities
import com.narragol.ai.model.DetectedNativeEventPayload
import com.narragol.ai.model.MatchEvent
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.emptyFlow

/**
 * Estado honesto dos modulos futuros de captura de tela e OCR.
 * Enquanto a captura real do EA FC Mobile nao for implementada,
 * o status permanece explicitamente como NOT_IMPLEMENTED.
 */
enum class CaptureModuleState {
    NOT_IMPLEMENTED,
    IDLE,
    AWAITING_PERMISSION,
    CAPTURING,
    ERROR
}

/**
 * Regioes normalizadas (0f..1f) do HUD do EA FC Mobile para recorte antes do OCR.
 * Sera calibrado na etapa de captura real no POCO X7 Pro.
 */
data class HudRegionConfig(
    val scoreboardRect: RectF = RectF(0.02f, 0.02f, 0.35f, 0.12f),
    val clockRect: RectF = RectF(0.14f, 0.02f, 0.24f, 0.09f),
    val bannerEventRect: RectF = RectF(0.25f, 0.10f, 0.75f, 0.24f)
)

/**
 * Contrato vazio para controle da captura autorizada via MediaProjection + ForegroundService.
 * Na etapa futura:
 * - Solicita consentimento ao usuario via MediaProjectionManager.createScreenCaptureIntent()
 * - Inicia ForegroundService com foregroundServiceType="mediaProjection"
 * - Captura frames via VirtualDisplay + ImageReader sem enviar imagens para fora do aparelho.
 */
interface ScreenCaptureController {
    val moduleState: StateFlow<CaptureModuleState>
    val capabilities: StateFlow<AndroidCaptureCapabilities>

    suspend fun startCapture(resultCode: Int, data: Intent): Result<Unit>
    suspend fun stopCapture()
}

/**
 * Contrato vazio para analise visual (OCR on-device gratuito, ex: Google ML Kit)
 * dos frames capturados do EA FC Mobile.
 * Deve validar estabilidade temporal e limiar de confianca antes de emitir eventos.
 */
interface HudOcrAnalyzer {
    val isReady: Boolean

    suspend fun analyzeFrame(
        frame: Bitmap,
        regions: HudRegionConfig
    ): DetectedNativeEventPayload?
}

/**
 * Ponte documentada entre eventos detectados nativamente e o motor de narracao
 * (NaturalCommentaryComposer + HumanVoiceEngine).
 */
interface NativeNarrationBridge {
    val detectedEvents: Flow<MatchEvent>

    fun submitDetectedEvent(payload: DetectedNativeEventPayload)
}

/**
 * Implementacao honesta de espera: NAO simula captura real e informa claramente
 * que a captura automatica do EA FC Mobile sera construida na proxima etapa.
 */
class StubScreenCaptureController : ScreenCaptureController {

    private val _moduleState = MutableStateFlow(CaptureModuleState.NOT_IMPLEMENTED)
    override val moduleState: StateFlow<CaptureModuleState> = _moduleState.asStateFlow()

    private val _capabilities = MutableStateFlow(
        AndroidCaptureCapabilities(
            isNativeAndroidHost = true,
            mediaProjectionAuthorized = false,
            ocrPipelineReady = false,
            foregroundServiceRunning = false
        )
    )
    override val capabilities: StateFlow<AndroidCaptureCapabilities> = _capabilities.asStateFlow()

    override suspend fun startCapture(resultCode: Int, data: Intent): Result<Unit> {
        return Result.failure(
            UnsupportedOperationException(
                "Captura via MediaProjection ainda nao implementada nesta base inicial."
            )
        )
    }

    override suspend fun stopCapture() {
        _moduleState.value = CaptureModuleState.NOT_IMPLEMENTED
    }
}

class StubHudOcrAnalyzer : HudOcrAnalyzer {
    override val isReady: Boolean = false

    override suspend fun analyzeFrame(
        frame: Bitmap,
        regions: HudRegionConfig
    ): DetectedNativeEventPayload? = null
}

class StubNativeNarrationBridge : NativeNarrationBridge {
    override val detectedEvents: Flow<MatchEvent> = emptyFlow()

    override fun submitDetectedEvent(payload: DetectedNativeEventPayload) {
        // Sem captura real implementada ainda: nenhuma simulacao falsa e disparada aqui.
    }
}
