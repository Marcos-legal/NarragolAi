package com.narragol.ai.narration

import com.narragol.ai.model.ActiveVoiceEngineId
import com.narragol.ai.model.GoalCelebrationDuration
import com.narragol.ai.model.IntensityLevel
import com.narragol.ai.model.MatchEventType
import com.narragol.ai.model.NarrationEmotionProfile
import com.narragol.ai.model.NarratorStyle
import com.narragol.ai.model.PronunciationEntry

data class SpeechBlock(
    val text: String,
    val pauseAfterMs: Long
)

/**
 * Porte conceitual de src/services/voiceDirection.ts.
 * Define perfil emocional, instrucoes de atuacao do Gemini TTS,
 * normalizacao de texto, dicionario de pronuncia e segmentacao de pausas.
 */
object VoiceDirection {

    private const val BASE_BROADCASTER_PERSONA =
        "Voce e um narrador esportivo brasileiro experiente, transmitindo uma partida de futebol ao vivo. " +
            "Fale em portugues brasileiro natural, com diccao clara, timbre masculino adulto encorpado, grave e quente, " +
            "ritmo espontaneo de radio e televisao esportiva e interpretacao humana. Use variacoes naturais de entonacao, " +
            "respiracao, intensidade e pausas. Demonstre entusiasmo genuino nos momentos decisivos. " +
            "Nao soe como um assistente virtual lendo um texto. Nunca imite narradores famosos ou pessoas reais. " +
            "Mantenha a mesma identidade vocal consistente durante toda a partida."

    private val profileDirectionMap = mapOf(
        NarrationEmotionProfile.NORMAL to
            "Narracao normal de transmissao esportiva: voz natural, conversada, presenca leve e ritmo fluido acompanhando a posse no meio-campo.",
        NarrationEmotionProfile.DANGEROUS_ATTACK to
            "Jogada perigosa: aumente gradualmente a energia, a tensao e o ritmo conforme o ataque se aproxima da area adversaria.",
        NarrationEmotionProfile.SHOT_FINISH to
            "Finalizacao: construa expectativa na preparacao do chute, de uma pequena pausa dramatica antes do desfecho e reaja com intensidade.",
        NarrationEmotionProfile.GOALKEEPER_SAVE to
            "Defesa do goleiro: voz surpresa e admirada, destacando o reflexo e a importancia da intervencao.",
        NarrationEmotionProfile.GOAL to
            "Gol: explosao imediata de alegria, energia vibrante e entusiasmo de estadio com alongamento vocal natural e quente.",
        NarrationEmotionProfile.DECISIVE_GOAL to
            "Gol decisivo nos instantes finais: interpretacao extremamente emocionante, vibracao arrepiante e prolongamento natural da comemoracao sem perder a clareza.",
        NarrationEmotionProfile.CARD to
            "Cartao disciplinar: tom firme, serio e assertivo ao informar a punicao do arbitro.",
        NarrationEmotionProfile.HALFTIME to
            "Intervalo de partida: tom tranquilo, equilibrado e analitico, apresentando o resumo da primeira etapa.",
        NarrationEmotionProfile.MATCH_END to
            "Final de jogo: encerramento emocionante e envolvente, contextualizando o resultado e o clima da partida."
    )

    private val styleNuanceMap = mapOf(
        NarratorStyle.EMOCIONANTE to "Estilo emocionante de grande decisao, valorizando o climax de cada jogada.",
        NarratorStyle.PROFISSIONAL to "Estilo profissional elegante, com leitura tatica limpa e firmeza.",
        NarratorStyle.VIBRANTE to "Estilo popular vibrante e proximo da torcida, com energia contagiante.",
        NarratorStyle.DESCONTRAIDO to "Estilo leve, humano e espontaneo, como conversa natural de transmissao.",
        NarratorStyle.RADIO to "Estilo agil de radio esportiva brasileira, descritivo e direto."
    )

    private val intensityNuanceMap = mapOf(
        IntensityLevel.BAIXA to "Mantenha a contencao e sobriedade mesmo nos lances agudos.",
        IntensityLevel.MEDIA to "Equilibre serenidade nos passes e firmeza nos momentos de perigo.",
        IntensityLevel.ALTA to "Traga forte entrega emocional e vibracao nitida nos momentos-chave.",
        IntensityLevel.EXPLOSIVA to "Entregue emocao maxima e energia vibrante nos lances decisivos."
    )

    fun resolveEmotionProfile(
        type: MatchEventType,
        minute: Int,
        homeScore: Int,
        awayScore: Int,
        scoringTeamId: String? = null,
        isDangerousBuildup: Boolean = false
    ): NarrationEmotionProfile {
        return when (type) {
            MatchEventType.GOAL -> {
                val diffBefore = kotlin.math.abs(homeScore - awayScore)
                val isLateGame = minute >= 78
                val isWinnerOrEqualizer = scoringTeamId != null && (
                    (scoringTeamId == "home" && homeScore + 1 >= awayScore && homeScore <= awayScore) ||
                        (scoringTeamId == "away" && awayScore + 1 >= homeScore && awayScore <= homeScore)
                    )
                if (isLateGame && (diffBefore <= 1 || isWinnerOrEqualizer)) {
                    NarrationEmotionProfile.DECISIVE_GOAL
                } else {
                    NarrationEmotionProfile.GOAL
                }
            }
            MatchEventType.SAVE -> NarrationEmotionProfile.GOALKEEPER_SAVE
            MatchEventType.SHOT -> NarrationEmotionProfile.SHOT_FINISH
            MatchEventType.YELLOW_CARD, MatchEventType.RED_CARD -> NarrationEmotionProfile.CARD
            MatchEventType.HALFTIME -> NarrationEmotionProfile.HALFTIME
            MatchEventType.MATCH_END -> NarrationEmotionProfile.MATCH_END
            MatchEventType.CORNER -> NarrationEmotionProfile.DANGEROUS_ATTACK
            MatchEventType.POSSESSION, MatchEventType.PASS ->
                if (isDangerousBuildup) NarrationEmotionProfile.DANGEROUS_ATTACK else NarrationEmotionProfile.NORMAL
            else -> NarrationEmotionProfile.NORMAL
        }
    }

    fun buildGeminiStyleDirection(
        profile: NarrationEmotionProfile,
        style: NarratorStyle,
        intensity: IntensityLevel
    ): String {
        return listOfNotNull(
            BASE_BROADCASTER_PERSONA,
            profileDirectionMap[profile],
            styleNuanceMap[style],
            intensityNuanceMap[intensity]
        ).joinToString(" ")
    }

    fun applyPronunciationDictionary(
        text: String,
        dictionary: List<PronunciationEntry>
    ): String {
        if (dictionary.isEmpty()) return text
        var output = text
        val activeEntries = dictionary
            .filter { it.enabled && it.written.isNotBlank() && it.spoken.isNotBlank() }
            .sortedByDescending { it.written.trim().length }

        for (entry in activeEntries) {
            val written = entry.written.trim()
            val spoken = entry.spoken.trim()
            val escaped = Regex.escape(written)
            val pattern = Regex("(^|[^\\p{L}\\p{N}])$escaped(?=[^\\p{L}\\p{N}]|$)", RegexOption.IGNORE_CASE)
            output = pattern.replace(output) { mr ->
                "${mr.groupValues[1]}$spoken"
            }
        }
        return output
    }

    private fun normalizeCommonTerms(
        rawText: String,
        dictionary: List<PronunciationEntry>
    ): String {
        var text = rawText
            .replace(Regex("<[^>]+>"), " ")
            .replace("★", "")
            .replace(Regex("(^|[^\\d])1º(?=$|[^\\p{L}\\p{N}])", RegexOption.IGNORE_CASE)) { mr ->
                "${mr.groupValues[1]}primeiro"
            }
            .replace(Regex("(^|[^\\d])2º(?=$|[^\\p{L}\\p{N}])", RegexOption.IGNORE_CASE)) { mr ->
                "${mr.groupValues[1]}segundo"
            }
            .replace(Regex("(\\d+)\\s*[xX×]\\s*(\\d+)")) { mr ->
                "${mr.groupValues[1]} a ${mr.groupValues[2]}"
            }
            .replace(Regex("\\b(\\d+)\\s*min\\b", RegexOption.IGNORE_CASE)) { mr ->
                "${mr.groupValues[1]} minutos"
            }
            .replace(Regex("\\bEC\\b"), "Esporte Clube")
            .replace(Regex("\\bAC\\b"), "Atletico Clube")
            .replace(Regex("\\bSC\\b"), "Sport Club")
            .replace(Regex("\\bCR\\b"), "Clube de Regatas")
            .replace(Regex("\\bSE\\b"), "Sociedade Esportiva")

        return applyPronunciationDictionary(text, dictionary)
    }

    fun prepareTextForGeminiTts(
        rawText: String,
        profile: NarrationEmotionProfile,
        dictionary: List<PronunciationEntry>,
        supportsVocalBursts: Boolean,
        goalCelebrationDuration: GoalCelebrationDuration = GoalCelebrationDuration.MEDIA
    ): String {
        var text = normalizeCommonTerms(rawText, dictionary)
            .replace(Regex("g+o{3,}l+!*", RegexOption.IGNORE_CASE)) {
                if (goalCelebrationDuration == GoalCelebrationDuration.LONGA) {
                    "Goooool! E gol!"
                } else {
                    "Gooool!"
                }
            }
            .replace(Regex("!{2,}"), "!")
            .replace(Regex("\\s+"), " ")
            .trim()

        if (supportsVocalBursts) {
            if (profile == NarrationEmotionProfile.GOALKEEPER_SAVE && !text.contains("<gasp>")) {
                text = text.replaceFirst(Regex("\\.\\.\\.\\s*"), "... <gasp> ")
            } else if (
                (profile == NarrationEmotionProfile.GOAL || profile == NarrationEmotionProfile.DECISIVE_GOAL) &&
                !text.contains("<breath>")
            ) {
                text = if (text.contains("...")) {
                    text.replaceFirst(Regex("\\.\\.\\.\\s*"), "... <breath> ")
                } else {
                    "<breath> $text"
                }
            }
        }

        return text
    }

    fun prepareTextForSpeech(
        rawText: String,
        profile: NarrationEmotionProfile,
        dictionary: List<PronunciationEntry>
    ): String {
        var text = normalizeCommonTerms(rawText, dictionary)
            .replace(Regex("g+o{3,}l+!*", RegexOption.IGNORE_CASE), "Gooool!")
            .replace(Regex("!{2,}"), "!")
            .replace(Regex("\\b([A-ZÀ-Ú]{2,})\\b")) { mr ->
                val word = mr.groupValues[1]
                if (word == "GOL" || word == "GOOL") "gol"
                else word.first() + word.substring(1).lowercase()
            }
            .replace(Regex("\\s+"), " ")
            .trim()

        if (profile == NarrationEmotionProfile.HALFTIME || profile == NarrationEmotionProfile.MATCH_END) {
            text = text
                .replace(Regex("\\s*!+\\s*"), ". ")
                .replace(Regex("\\.\\s*\\."), ".")
                .trim()
        }

        return text
    }

    fun getSpeechPaceFactor(
        profile: NarrationEmotionProfile,
        intensity: IntensityLevel,
        engine: ActiveVoiceEngineId
    ): Float {
        if (engine == ActiveVoiceEngineId.GEMINI_FLASH_TTS ||
            engine == ActiveVoiceEngineId.GEMINI_FLASH_LITE_TTS
        ) {
            return 1.0f
        }

        val intensityBoost = when (intensity) {
            IntensityLevel.EXPLOSIVA -> 1.04f
            IntensityLevel.ALTA -> 1.02f
            IntensityLevel.BAIXA -> 0.96f
            IntensityLevel.MEDIA -> 1.0f
        }

        val baseOffline = when (profile) {
            NarrationEmotionProfile.NORMAL -> 1.0f
            NarrationEmotionProfile.DANGEROUS_ATTACK -> 1.04f
            NarrationEmotionProfile.SHOT_FINISH -> 1.05f
            NarrationEmotionProfile.GOALKEEPER_SAVE -> 1.04f
            NarrationEmotionProfile.GOAL -> 1.05f
            NarrationEmotionProfile.DECISIVE_GOAL -> 1.06f
            NarrationEmotionProfile.CARD -> 0.96f
            NarrationEmotionProfile.HALFTIME -> 0.94f
            NarrationEmotionProfile.MATCH_END -> 0.95f
        }

        return (baseOffline * intensityBoost).coerceIn(0.88f, 1.12f)
    }

    fun segmentNarrationBlocks(
        preparedText: String,
        profile: NarrationEmotionProfile,
        goalCelebrationDuration: GoalCelebrationDuration = GoalCelebrationDuration.MEDIA
    ): List<SpeechBlock> {
        val cleaned = preparedText.trim()
        if (cleaned.isEmpty()) return emptyList()

        val pauseMs = when (profile) {
            NarrationEmotionProfile.NORMAL -> 75L
            NarrationEmotionProfile.DANGEROUS_ATTACK -> 55L
            NarrationEmotionProfile.SHOT_FINISH -> 105L
            NarrationEmotionProfile.GOALKEEPER_SAVE -> 75L
            NarrationEmotionProfile.GOAL -> when (goalCelebrationDuration) {
                GoalCelebrationDuration.LONGA -> 180L
                GoalCelebrationDuration.CURTA -> 75L
                GoalCelebrationDuration.MEDIA -> 125L
            }
            NarrationEmotionProfile.DECISIVE_GOAL -> 150L
            NarrationEmotionProfile.CARD -> 100L
            NarrationEmotionProfile.HALFTIME -> 145L
            NarrationEmotionProfile.MATCH_END -> 130L
        }

        val parts = Regex("[^.!?;…]+(?:[.!?;…]|\\.\\.\\.)*\\s*")
            .findAll(cleaned)
            .map { it.value.trim() }
            .filter { it.isNotEmpty() }
            .toList()

        if (parts.isEmpty()) return listOf(SpeechBlock(cleaned, 0L))

        return parts.mapIndexed { idx, part ->
            SpeechBlock(
                text = part,
                pauseAfterMs = if (idx < parts.lastIndex) pauseMs else 0L
            )
        }
    }
}
