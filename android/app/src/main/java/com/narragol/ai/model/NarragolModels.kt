package com.narragol.ai.model

import com.narragol.ai.BuildConfig

enum class PlayerPosition {
    GOL,
    DEF,
    MEI,
    ATA
}

data class Player(
    val id: String,
    val name: String,
    val number: Int,
    val position: PlayerPosition,
    val isStar: Boolean = false
)

data class Team(
    val id: String,
    val name: String,
    val shortName: String,
    val primaryColorHex: Long,
    val players: List<Player> = emptyList()
)

enum class NarratorStyle(
    val id: String,
    val label: String,
    val description: String
) {
    EMOCIONANTE(
        id = "emocionante",
        label = "Narrador brasileiro emocionante",
        description = "Construcao envolvente nos ataques e vibracao natural nos gols."
    ),
    PROFISSIONAL(
        id = "profissional",
        label = "Narrador esportivo profissional",
        description = "Leitura tatica limpa e tom equilibrado de grande transmissao."
    ),
    VIBRANTE(
        id = "vibrante",
        label = "Narrador vibrante e popular",
        description = "Proximidade da torcida e ritmo agil sem exageros artificiais."
    ),
    DESCONTRAIDO(
        id = "descontraido",
        label = "Narrador descontraido",
        description = "Conversa leve e espontanea acompanhando o ritmo da partida."
    ),
    RADIO(
        id = "radio",
        label = "Narrador estilo radio esportiva",
        description = "Descricao objetiva lance a lance com foco em posicionamento e ritmo."
    )
}

enum class IntensityLevel(val id: String, val label: String) {
    BAIXA("baixa", "Baixa"),
    MEDIA("media", "Media"),
    ALTA("alta", "Alta"),
    EXPLOSIVA("explosiva", "Explosiva")
}

enum class VoiceEngineMode(val id: String, val label: String, val description: String) {
    AUTO(
        id = "auto",
        label = "Automatico (Gemini + Offline)",
        description = "Prioriza Gemini Flash/Lite via backend HTTPS e usa voz Android offline se necessario."
    ),
    GEMINI_FLASH(
        id = "gemini_flash",
        label = "Gemini 3.8 Flash TTS",
        description = "Voz neural expressiva via servidor seguro (sem chave de API no APK)."
    ),
    GEMINI_FLASH_LITE(
        id = "gemini_flash_lite",
        label = "Gemini 3.8 Flash-Lite TTS",
        description = "Alternativa mais rapida e economica via servidor seguro."
    ),
    OFFLINE_TTS(
        id = "offline_tts",
        label = "Voz Offline do Android",
        description = "Usa diretamente o TextToSpeech pt-BR do sistema, sem depender de internet."
    )
}

enum class GeminiVoiceName(
    val apiName: String,
    val label: String,
    val timbre: String
) {
    CHARON("Charon", "Charon · Principal", "Masculino grave, quente e encorpado"),
    FENRIR("Fenrir", "Fenrir · Estadio", "Masculino intenso e vibrante"),
    PUCK("Puck", "Puck · Agil", "Masculino leve e comunicativo"),
    KORE("Kore", "Kore · Clareza", "Diccao nitida e articulada"),
    ZEPHYR("Zephyr", "Zephyr · Suave", "Tom ameno e fluido")
}

enum class ActiveVoiceEngineId(val label: String) {
    IDLE("Aguardando"),
    GEMINI_FLASH_TTS("Gemini 3.8 Flash TTS"),
    GEMINI_FLASH_LITE_TTS("Gemini 3.8 Flash-Lite TTS"),
    ANDROID_OFFLINE_TTS("Android TextToSpeech (Offline)")
}

enum class CommentaryFrequency(val id: String, val label: String, val minGapMs: Long) {
    BAIXA("baixa", "Baixa", 5200L),
    MEDIA("media", "Media", 2800L),
    ALTA("alta", "Alta", 1100L)
}

enum class GoalCelebrationDuration(val id: String, val label: String) {
    CURTA("curta", "Curta"),
    MEDIA("media", "Media"),
    LONGA("longa", "Longa")
}

enum class NarrationEmotionProfile(val label: String) {
    NORMAL("Narracao Normal"),
    DANGEROUS_ATTACK("Jogada Perigosa"),
    SHOT_FINISH("Finalizacao"),
    GOALKEEPER_SAVE("Defesa do Goleiro"),
    GOAL("Gol"),
    DECISIVE_GOAL("Gol Decisivo"),
    CARD("Cartao"),
    HALFTIME("Intervalo"),
    MATCH_END("Final de Jogo")
}

enum class MatchEventType(val label: String) {
    MATCH_START("Inicio da partida"),
    POSSESSION("Posse de bola"),
    PASS("Passe"),
    TACKLE("Desarme"),
    SHOT("Chute / Finalizacao"),
    SAVE("Defesa do goleiro"),
    CORNER("Escanteio"),
    FOUL("Falta"),
    YELLOW_CARD("Cartao amarelo"),
    RED_CARD("Cartao vermelho"),
    SUBSTITUTION("Substituicao"),
    GOAL("Gol"),
    HALFTIME("Intervalo"),
    MATCH_END("Fim da partida")
}

enum class EventSourceMode {
    SIMULATED_DEMO,
    ANDROID_CAPTURE_FUTURE
}

data class PronunciationEntry(
    val id: String,
    val written: String,
    val spoken: String,
    val enabled: Boolean = true
)

data class NarratorSettings(
    val style: NarratorStyle = NarratorStyle.EMOCIONANTE,
    val intensity: IntensityLevel = IntensityLevel.ALTA,
    val rate: Float = 1.0f,
    val pitch: Float = 1.0f,
    val volume: Float = 0.9f,
    val voiceEngineMode: VoiceEngineMode = VoiceEngineMode.AUTO,
    val geminiVoiceName: GeminiVoiceName = GeminiVoiceName.CHARON,
    val allowExternalTts: Boolean = true,
    val allowOfflineFallback: Boolean = true,
    val backendBaseUrl: String = BuildConfig.DEFAULT_TTS_BACKEND_URL,
    val commentaryFrequency: CommentaryFrequency = CommentaryFrequency.MEDIA,
    val goalCelebrationDuration: GoalCelebrationDuration = GoalCelebrationDuration.MEDIA,
    val specialGoalCalls: Boolean = true,
    val starPlayerCalls: Boolean = true,
    val pronunciationDictionary: List<PronunciationEntry> = NarragolDefaults.defaultPronunciationDictionary
)

data class MatchEvent(
    val id: String,
    val type: MatchEventType,
    val minute: Int,
    val half: Int,
    val teamId: String? = null,
    val teamName: String? = null,
    val playerName: String? = null,
    val playerNumber: Int? = null,
    val playerIsStar: Boolean = false,
    val assistPlayerName: String? = null,
    val secondaryPlayerName: String? = null,
    val emotionProfile: NarrationEmotionProfile = NarrationEmotionProfile.NORMAL,
    val narrationText: String,
    val timestamp: String,
    val source: EventSourceMode = EventSourceMode.SIMULATED_DEMO
)

/**
 * Equivalente Kotlin de DetectedNativeEventPayload em src/services/androidBridgeContract.ts.
 * Sera alimentado apenas quando a leitura real de tela do EA FC Mobile estiver implementada.
 */
data class DetectedNativeEventPayload(
    val type: MatchEventType,
    val minute: Int,
    val half: Int,
    val teamSide: String? = null,
    val detectedPlayerName: String? = null,
    val detectedHomeScore: Int? = null,
    val detectedAwayScore: Int? = null,
    val confidence: Float
)

/**
 * Equivalente Kotlin de AndroidCaptureCapabilities em src/services/androidBridgeContract.ts.
 */
data class AndroidCaptureCapabilities(
    val isNativeAndroidHost: Boolean = true,
    val mediaProjectionAuthorized: Boolean = false,
    val ocrPipelineReady: Boolean = false,
    val foregroundServiceRunning: Boolean = false
)

object NarragolDefaults {
    val defaultTeams: Pair<Team, Team> = Pair(
        Team(
            id = "home",
            name = "Time Mandante",
            shortName = "MAN",
            primaryColorHex = 0xFF00E676,
            players = emptyList()
        ),
        Team(
            id = "away",
            name = "Time Visitante",
            shortName = "VIS",
            primaryColorHex = 0xFF3B82F6,
            players = emptyList()
        )
    )

    val defaultPronunciationDictionary: List<PronunciationEntry> = listOf(
        PronunciationEntry("dict-mbappe", "Mbappe", "Embape", true),
        PronunciationEntry("dict-debruyne", "De Bruyne", "De Broine", true),
        PronunciationEntry("dict-vandijk", "Van Dijk", "Van Daik", true),
        PronunciationEntry("dict-haaland", "Haaland", "Roland", true),
        PronunciationEntry("dict-bellingham", "Bellingham", "Belinram", true),
        PronunciationEntry("dict-fc", "FC", "Futebol Clube", true)
    )
}
