package com.narragol.ai.narration

import com.narragol.ai.model.EventSourceMode
import com.narragol.ai.model.MatchEvent
import com.narragol.ai.model.MatchEventType
import com.narragol.ai.model.NarratorSettings
import com.narragol.ai.model.Team
import java.text.SimpleDateFormat
import java.util.Date
import java.util.Locale
import java.util.UUID
import kotlin.random.Random

data class SimulationResult(
    val event: MatchEvent,
    val scoredTeamId: String?
)

/**
 * Simulador de demonstracao portado de src/services/matchSimulator.ts.
 * Mantem todos os eventos marcados explicitamente como SIMULATED_DEMO,
 * permitindo testar a voz no POCO X7 Pro sem fingir captura real do jogo.
 */
class DemoMatchSimulator(
    private val composer: NaturalCommentaryComposer = NaturalCommentaryComposer()
) {

    private val timeFormat = SimpleDateFormat("HH:mm:ss", Locale.getDefault())

    private val weightedEvents = listOf(
        MatchEventType.POSSESSION to 20,
        MatchEventType.PASS to 18,
        MatchEventType.TACKLE to 13,
        MatchEventType.SHOT to 16,
        MatchEventType.SAVE to 10,
        MatchEventType.CORNER to 6,
        MatchEventType.FOUL to 6,
        MatchEventType.YELLOW_CARD to 3,
        MatchEventType.RED_CARD to 1,
        MatchEventType.SUBSTITUTION to 3,
        MatchEventType.GOAL to 8
    )

    private fun pickWeightedType(): MatchEventType {
        val total = weightedEvents.sumOf { it.second }
        var roll = Random.nextInt(total)
        for ((type, weight) in weightedEvents) {
            roll -= weight
            if (roll < 0) return type
        }
        return MatchEventType.POSSESSION
    }

    fun buildEvent(
        minute: Int,
        half: Int,
        homeTeam: Team,
        awayTeam: Team,
        homeScore: Int,
        awayScore: Int,
        settings: NarratorSettings,
        forcedType: MatchEventType? = null,
        forcedTeamId: String? = null
    ): SimulationResult {
        val type = forcedType ?: pickWeightedType()
        val teamId = forcedTeamId ?: if (Random.nextFloat() < 0.52f) "home" else "away"
        val activeTeam = if (teamId == "home") homeTeam else awayTeam
        val opposingTeam = if (teamId == "home") awayTeam else homeTeam

        var scoredTeamId: String? = null
        var nextHomeScore = homeScore
        var nextAwayScore = awayScore
        if (type == MatchEventType.GOAL) {
            scoredTeamId = teamId
            if (teamId == "home") nextHomeScore += 1 else nextAwayScore += 1
        }

        val isDangerous = (type == MatchEventType.POSSESSION || type == MatchEventType.PASS) &&
            (Random.nextFloat() < 0.4f || minute >= 75)

        val emotion = VoiceDirection.resolveEmotionProfile(
            type = type,
            minute = minute,
            homeScore = homeScore,
            awayScore = awayScore,
            scoringTeamId = scoredTeamId,
            isDangerousBuildup = isDangerous
        )

        val narrationText = composer.compose(
            ctx = NarrationContext(
                type = type,
                homeTeamName = homeTeam.name,
                awayTeamName = awayTeam.name,
                teamName = activeTeam.name,
                opponentName = opposingTeam.name,
                homeScore = nextHomeScore,
                awayScore = nextAwayScore,
                minute = minute,
                emotionProfile = emotion
            ),
            settings = settings
        )

        val event = MatchEvent(
            id = UUID.randomUUID().toString(),
            type = type,
            minute = minute,
            half = half,
            teamId = if (
                type == MatchEventType.MATCH_START ||
                type == MatchEventType.HALFTIME ||
                type == MatchEventType.MATCH_END
            ) null else teamId,
            teamName = if (
                type == MatchEventType.MATCH_START ||
                type == MatchEventType.HALFTIME ||
                type == MatchEventType.MATCH_END
            ) null else activeTeam.name,
            emotionProfile = emotion,
            narrationText = narrationText,
            timestamp = timeFormat.format(Date()),
            source = EventSourceMode.SIMULATED_DEMO
        )

        return SimulationResult(event = event, scoredTeamId = scoredTeamId)
    }
}
