package com.narragol.ai.ui

import android.app.Application
import androidx.lifecycle.AndroidViewModel
import androidx.lifecycle.viewModelScope
import com.narragol.ai.capture.CaptureModuleState
import com.narragol.ai.capture.StubHudOcrAnalyzer
import com.narragol.ai.capture.StubScreenCaptureController
import com.narragol.ai.data.SettingsRepository
import com.narragol.ai.model.AndroidCaptureCapabilities
import com.narragol.ai.model.MatchEvent
import com.narragol.ai.model.MatchEventType
import com.narragol.ai.model.NarrationEmotionProfile
import com.narragol.ai.model.NarratorSettings
import com.narragol.ai.model.Team
import com.narragol.ai.narration.DemoMatchSimulator
import com.narragol.ai.narration.HumanVoiceEngine
import com.narragol.ai.narration.NaturalCommentaryComposer
import com.narragol.ai.narration.VoiceEngineState
import com.narragol.ai.narration.VoiceSpeakRequest
import kotlinx.coroutines.Job
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.isActive
import kotlinx.coroutines.launch

enum class DemoMatchPhase(val label: String) {
    IDLE("Pronta"),
    FIRST_HALF("1º Tempo"),
    HALFTIME("Intervalo"),
    SECOND_HALF("2º Tempo"),
    PAUSED("Pausada"),
    ENDED("Encerrada")
}

data class DemoMatchUiState(
    val phase: DemoMatchPhase = DemoMatchPhase.IDLE,
    val previousActivePhase: DemoMatchPhase = DemoMatchPhase.FIRST_HALF,
    val minute: Int = 0,
    val half: Int = 1,
    val homeScore: Int = 0,
    val awayScore: Int = 0,
    val events: List<MatchEvent> = emptyList()
)

class MainViewModel(application: Application) : AndroidViewModel(application) {

    private val repository = SettingsRepository(application)
    private val composer = NaturalCommentaryComposer()
    private val simulator = DemoMatchSimulator(composer)
    private val voiceEngine = HumanVoiceEngine(application)

    // Contratos vazios e honestos da futura camada de captura do EA FC Mobile
    private val captureController = StubScreenCaptureController()
    private val ocrAnalyzer = StubHudOcrAnalyzer()

    private val _settings = MutableStateFlow(repository.loadSettings())
    val settings: StateFlow<NarratorSettings> = _settings.asStateFlow()

    private val _teams = MutableStateFlow(repository.loadTeams())
    val teams: StateFlow<Pair<Team, Team>> = _teams.asStateFlow()

    private val _matchState = MutableStateFlow(DemoMatchUiState())
    val matchState: StateFlow<DemoMatchUiState> = _matchState.asStateFlow()

    val voiceState: StateFlow<VoiceEngineState> = voiceEngine.state
    val captureState: StateFlow<CaptureModuleState> = captureController.moduleState
    val captureCapabilities: StateFlow<AndroidCaptureCapabilities> = captureController.capabilities
    val isOcrAnalyzerReady: Boolean get() = ocrAnalyzer.isReady

    private var simLoopJob: Job? = null

    fun updateSettings(updated: NarratorSettings) {
        _settings.value = updated
        repository.saveSettings(updated)
    }

    fun updateTeamNames(homeName: String, awayName: String) {
        repository.saveTeamNames(homeName, awayName)
        _teams.value = repository.loadTeams()
    }

    fun toggleMute() {
        voiceEngine.setMuted(!voiceState.value.isMuted)
    }

    fun testNarrationVoice() {
        val current = _settings.value
        val sampleText =
            "Atencao na jogada! Bola tocada na entrada da area... soltou o pe, e gol! " +
                "Teste de narracao do NarraGol AI ativo no seu aparelho Android."
        voiceEngine.enqueue(
            VoiceSpeakRequest(
                text = sampleText,
                emotionProfile = NarrationEmotionProfile.GOAL,
                priority = 3,
                settings = current,
                bypassCooldown = true
            )
        )
    }

    fun startDemoMatch() {
        simLoopJob?.cancel()
        composer.resetContext()
        _matchState.value = DemoMatchUiState(
            phase = DemoMatchPhase.FIRST_HALF,
            previousActivePhase = DemoMatchPhase.FIRST_HALF,
            minute = 1,
            half = 1,
            homeScore = 0,
            awayScore = 0,
            events = emptyList()
        )
        emitDemoEvent(forcedType = MatchEventType.MATCH_START)
        startSimulationTicker()
    }

    fun pauseOrResumeDemoMatch() {
        val current = _matchState.value
        when (current.phase) {
            DemoMatchPhase.FIRST_HALF, DemoMatchPhase.SECOND_HALF -> {
                simLoopJob?.cancel()
                _matchState.update {
                    it.copy(
                        phase = DemoMatchPhase.PAUSED,
                        previousActivePhase = current.phase
                    )
                }
            }
            DemoMatchPhase.PAUSED -> {
                _matchState.update { it.copy(phase = current.previousActivePhase) }
                startSimulationTicker()
            }
            DemoMatchPhase.HALFTIME -> {
                _matchState.update {
                    it.copy(
                        phase = DemoMatchPhase.SECOND_HALF,
                        previousActivePhase = DemoMatchPhase.SECOND_HALF,
                        half = 2,
                        minute = 46
                    )
                }
                startSimulationTicker()
            }
            DemoMatchPhase.IDLE, DemoMatchPhase.ENDED -> startDemoMatch()
        }
    }

    fun resetDemoMatch() {
        simLoopJob?.cancel()
        voiceEngine.stopAll()
        composer.resetContext()
        _matchState.value = DemoMatchUiState()
    }

    fun triggerManualDemoEvent(type: MatchEventType, teamId: String? = null) {
        val current = _matchState.value
        if (current.phase == DemoMatchPhase.IDLE) {
            _matchState.update {
                it.copy(
                    phase = DemoMatchPhase.FIRST_HALF,
                    previousActivePhase = DemoMatchPhase.FIRST_HALF,
                    minute = 12,
                    half = 1
                )
            }
        }
        emitDemoEvent(forcedType = type, forcedTeamId = teamId)
    }

    private fun startSimulationTicker() {
        simLoopJob?.cancel()
        simLoopJob = viewModelScope.launch {
            while (isActive) {
                delay(4200L)
                val current = _matchState.value
                if (current.phase != DemoMatchPhase.FIRST_HALF &&
                    current.phase != DemoMatchPhase.SECOND_HALF
                ) {
                    break
                }

                val nextMinute = current.minute + 3
                if (current.half == 1 && nextMinute >= 45) {
                    _matchState.update {
                        it.copy(
                            minute = 45,
                            phase = DemoMatchPhase.HALFTIME
                        )
                    }
                    emitDemoEvent(forcedType = MatchEventType.HALFTIME)
                    break
                } else if (current.half == 2 && nextMinute >= 90) {
                    _matchState.update {
                        it.copy(
                            minute = 90,
                            phase = DemoMatchPhase.ENDED
                        )
                    }
                    emitDemoEvent(forcedType = MatchEventType.MATCH_END)
                    break
                } else {
                    _matchState.update { it.copy(minute = nextMinute) }
                    emitDemoEvent()
                }
            }
        }
    }

    private fun emitDemoEvent(forcedType: MatchEventType? = null, forcedTeamId: String? = null) {
        val current = _matchState.value
        val (homeTeam, awayTeam) = _teams.value
        val result = simulator.buildEvent(
            minute = current.minute,
            half = current.half,
            homeTeam = homeTeam,
            awayTeam = awayTeam,
            homeScore = current.homeScore,
            awayScore = current.awayScore,
            settings = _settings.value,
            forcedType = forcedType,
            forcedTeamId = forcedTeamId
        )

        val updatedHome = if (result.scoredTeamId == "home") current.homeScore + 1 else current.homeScore
        val updatedAway = if (result.scoredTeamId == "away") current.awayScore + 1 else current.awayScore

        _matchState.update {
            it.copy(
                homeScore = updatedHome,
                awayScore = updatedAway,
                events = listOf(result.event) + it.events.take(49)
            )
        }

        voiceEngine.enqueue(
            VoiceSpeakRequest(
                text = result.event.narrationText,
                emotionProfile = result.event.emotionProfile,
                priority = priorityForEvent(result.event.type),
                settings = _settings.value,
                bypassCooldown = forcedType != null
            )
        )
    }

    private fun priorityForEvent(type: MatchEventType): Int = when (type) {
        MatchEventType.GOAL, MatchEventType.RED_CARD, MatchEventType.MATCH_END -> 3
        MatchEventType.SAVE, MatchEventType.SHOT, MatchEventType.YELLOW_CARD,
        MatchEventType.HALFTIME, MatchEventType.MATCH_START -> 2
        MatchEventType.CORNER, MatchEventType.FOUL, MatchEventType.SUBSTITUTION -> 1
        else -> 0
    }

    override fun onCleared() {
        super.onCleared()
        simLoopJob?.cancel()
        voiceEngine.release()
    }
}
