package com.narragol.ai.ui.screens

import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.rounded.Pause
import androidx.compose.material.icons.rounded.PlayArrow
import androidx.compose.material.icons.rounded.Refresh
import androidx.compose.material.icons.rounded.SportsSoccer
import androidx.compose.material.icons.rounded.VolumeOff
import androidx.compose.material.icons.rounded.VolumeUp
import androidx.compose.material3.AssistChip
import androidx.compose.material3.AssistChipDefaults
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.Card
import androidx.compose.material3.CardDefaults
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.narragol.ai.model.MatchEvent
import com.narragol.ai.model.MatchEventType
import com.narragol.ai.model.Team
import com.narragol.ai.narration.VoiceEngineState
import com.narragol.ai.ui.DemoMatchPhase
import com.narragol.ai.ui.DemoMatchUiState
import com.narragol.ai.ui.theme.StadiumColors

@OptIn(ExperimentalLayoutApi::class)
@Composable
fun LiveMatchScreen(
    teams: Pair<Team, Team>,
    matchState: DemoMatchUiState,
    voiceState: VoiceEngineState,
    onStartDemo: () -> Unit,
    onPauseOrResume: () -> Unit,
    onReset: () -> Unit,
    onToggleMute: () -> Unit,
    onTriggerEvent: (MatchEventType, String?) -> Unit
) {
    val home = teams.first
    val away = teams.second

    Column(
        modifier = Modifier
            .fillMaxSize()
            .padding(16.dp),
        verticalArrangement = Arrangement.spacedBy(12.dp)
    ) {
        // Placar e estado da partida demo
        Card(
            colors = CardDefaults.cardColors(containerColor = StadiumColors.Surface),
            border = BorderStroke(1.dp, StadiumColors.Border),
            shape = RoundedCornerShape(18.dp)
        ) {
            Column(modifier = Modifier.padding(16.dp)) {
                Row(
                    modifier = Modifier.fillMaxWidth(),
                    horizontalArrangement = Arrangement.SpaceBetween,
                    verticalAlignment = Alignment.CenterVertically
                ) {
                    Surface(
                        color = StadiumColors.Amber.copy(alpha = 0.16f),
                        shape = RoundedCornerShape(8.dp)
                    ) {
                        Text(
                            text = "MODO DEMONSTRACAO",
                            color = StadiumColors.Amber,
                            fontSize = 10.sp,
                            fontWeight = FontWeight.Bold,
                            modifier = Modifier.padding(horizontal = 8.dp, vertical = 4.dp)
                        )
                    }

                    Row(verticalAlignment = Alignment.CenterVertically) {
                        Text(
                            text = "${matchState.minute}' · ${matchState.phase.label}",
                            color = StadiumColors.Emerald,
                            fontFamily = FontFamily.Monospace,
                            fontWeight = FontWeight.Bold,
                            fontSize = 13.sp
                        )
                        Spacer(modifier = Modifier.width(6.dp))
                        IconButton(onClick = onToggleMute, modifier = Modifier.size(32.dp)) {
                            Icon(
                                imageVector = if (voiceState.isMuted) Icons.Rounded.VolumeOff else Icons.Rounded.VolumeUp,
                                contentDescription = "Alternar mudo",
                                tint = if (voiceState.isMuted) StadiumColors.Rose else StadiumColors.Emerald
                            )
                        }
                    }
                }

                Spacer(modifier = Modifier.height(14.dp))

                Row(
                    modifier = Modifier.fillMaxWidth(),
                    horizontalArrangement = Arrangement.SpaceEvenly,
                    verticalAlignment = Alignment.CenterVertically
                ) {
                    Column(
                        horizontalAlignment = Alignment.CenterHorizontally,
                        modifier = Modifier.weight(1f)
                    ) {
                        Text(
                            text = home.name,
                            color = StadiumColors.TextPrimary,
                            fontWeight = FontWeight.Bold,
                            fontSize = 14.sp
                        )
                        Text(
                            text = home.shortName,
                            color = StadiumColors.TextMuted,
                            fontSize = 11.sp
                        )
                    }

                    Text(
                        text = "${matchState.homeScore}  x  ${matchState.awayScore}",
                        color = StadiumColors.TextPrimary,
                        fontFamily = FontFamily.Monospace,
                        fontWeight = FontWeight.ExtraBold,
                        fontSize = 28.sp
                    )

                    Column(
                        horizontalAlignment = Alignment.CenterHorizontally,
                        modifier = Modifier.weight(1f)
                    ) {
                        Text(
                            text = away.name,
                            color = StadiumColors.TextPrimary,
                            fontWeight = FontWeight.Bold,
                            fontSize = 14.sp
                        )
                        Text(
                            text = away.shortName,
                            color = StadiumColors.TextMuted,
                            fontSize = 11.sp
                        )
                    }
                }

                Spacer(modifier = Modifier.height(14.dp))

                // Botoes principais de controle
                Row(
                    modifier = Modifier.fillMaxWidth(),
                    horizontalArrangement = Arrangement.spacedBy(8.dp)
                ) {
                    val isRunning = matchState.phase == DemoMatchPhase.FIRST_HALF ||
                        matchState.phase == DemoMatchPhase.SECOND_HALF

                    Button(
                        onClick = if (matchState.phase == DemoMatchPhase.IDLE) onStartDemo else onPauseOrResume,
                        modifier = Modifier.weight(1f),
                        colors = ButtonDefaults.buttonColors(
                            containerColor = StadiumColors.Emerald,
                            contentColor = StadiumColors.Background
                        ),
                        shape = RoundedCornerShape(12.dp)
                    ) {
                        Icon(
                            imageVector = if (isRunning) Icons.Rounded.Pause else Icons.Rounded.PlayArrow,
                            contentDescription = null,
                            modifier = Modifier.size(18.dp)
                        )
                        Spacer(modifier = Modifier.width(6.dp))
                        Text(
                            text = when (matchState.phase) {
                                DemoMatchPhase.IDLE, DemoMatchPhase.ENDED -> "Iniciar Demo"
                                DemoMatchPhase.PAUSED -> "Retomar"
                                DemoMatchPhase.HALFTIME -> "Iniciar 2º Tempo"
                                else -> "Pausar"
                            },
                            fontWeight = FontWeight.Bold
                        )
                    }

                    OutlinedButton(
                        onClick = onReset,
                        border = BorderStroke(1.dp, StadiumColors.Border),
                        shape = RoundedCornerShape(12.dp)
                    ) {
                        Icon(
                            imageVector = Icons.Rounded.Refresh,
                            contentDescription = "Reiniciar",
                            tint = StadiumColors.TextPrimary,
                            modifier = Modifier.size(18.dp)
                        )
                    }
                }

                Spacer(modifier = Modifier.height(10.dp))

                // Status da voz ativa
                Text(
                    text = "Motor: ${voiceState.activeEngine.label}" +
                        if (voiceState.isSpeaking) " · Narrando agora" else "",
                    color = StadiumColors.TextSecondary,
                    fontSize = 11.sp
                )
            }
        }

        // Disparo manual de lances de teste para validar voz imediatamente no POCO X7 Pro
        Card(
            colors = CardDefaults.cardColors(containerColor = StadiumColors.Surface),
            border = BorderStroke(1.dp, StadiumColors.Border),
            shape = RoundedCornerShape(16.dp)
        ) {
            Column(modifier = Modifier.padding(12.dp)) {
                Text(
                    text = "Testar lances rapidos (Modo Demo):",
                    color = StadiumColors.TextSecondary,
                    fontSize = 12.sp,
                    fontWeight = FontWeight.SemiBold
                )
                Spacer(modifier = Modifier.height(8.dp))
                FlowRow(
                    horizontalArrangement = Arrangement.spacedBy(8.dp),
                    verticalArrangement = Arrangement.spacedBy(4.dp)
                ) {
                    QuickEventChip("Gol ${home.shortName}") {
                        onTriggerEvent(MatchEventType.GOAL, "home")
                    }
                    QuickEventChip("Gol ${away.shortName}") {
                        onTriggerEvent(MatchEventType.GOAL, "away")
                    }
                    QuickEventChip("Defesa") {
                        onTriggerEvent(MatchEventType.SAVE, null)
                    }
                    QuickEventChip("Chute") {
                        onTriggerEvent(MatchEventType.SHOT, null)
                    }
                    QuickEventChip("Cartao") {
                        onTriggerEvent(MatchEventType.YELLOW_CARD, null)
                    }
                }
            }
        }

        // Feed da transmissao
        LazyColumn(
            modifier = Modifier.weight(1f),
            verticalArrangement = Arrangement.spacedBy(8.dp)
        ) {
            if (matchState.events.isEmpty()) {
                item {
                    Card(
                        colors = CardDefaults.cardColors(containerColor = StadiumColors.SurfaceAlt),
                        border = BorderStroke(1.dp, StadiumColors.Border),
                        shape = RoundedCornerShape(14.dp)
                    ) {
                        Row(
                            modifier = Modifier.padding(16.dp),
                            verticalAlignment = Alignment.CenterVertically
                        ) {
                            Icon(
                                imageVector = Icons.Rounded.SportsSoccer,
                                contentDescription = null,
                                tint = StadiumColors.Emerald
                            )
                            Spacer(modifier = Modifier.width(12.dp))
                            Text(
                                text = "Toque em Iniciar Demo ou em um lance rapido acima para ouvir o NarraGol AI no seu aparelho.",
                                color = StadiumColors.TextSecondary,
                                fontSize = 12.sp
                            )
                        }
                    }
                }
            } else {
                items(matchState.events, key = { it.id }) { event ->
                    EventItemCard(event)
                }
            }
        }
    }
}

@Composable
private fun QuickEventChip(label: String, onClick: () -> Unit) {
    AssistChip(
        onClick = onClick,
        label = { Text(label, fontSize = 12.sp, color = StadiumColors.TextPrimary) },
        colors = AssistChipDefaults.assistChipColors(containerColor = StadiumColors.SurfaceAlt),
        border = BorderStroke(1.dp, StadiumColors.Border)
    )
}

@Composable
private fun EventItemCard(event: MatchEvent) {
    val accent = when (event.type) {
        MatchEventType.GOAL -> StadiumColors.Emerald
        MatchEventType.YELLOW_CARD, MatchEventType.RED_CARD -> StadiumColors.Amber
        else -> StadiumColors.Sky
    }

    Card(
        colors = CardDefaults.cardColors(containerColor = StadiumColors.Surface),
        border = BorderStroke(1.dp, StadiumColors.Border),
        shape = RoundedCornerShape(14.dp)
    ) {
        Column(modifier = Modifier.padding(14.dp)) {
            Row(
                modifier = Modifier.fillMaxWidth(),
                horizontalArrangement = Arrangement.SpaceBetween
            ) {
                Text(
                    text = "${event.minute}' · ${event.type.label}",
                    color = accent,
                    fontSize = 11.sp,
                    fontWeight = FontWeight.Bold
                )
                Text(
                    text = event.timestamp,
                    color = StadiumColors.TextMuted,
                    fontFamily = FontFamily.Monospace,
                    fontSize = 11.sp
                )
            }
            Spacer(modifier = Modifier.height(6.dp))
            Text(
                text = event.narrationText,
                color = StadiumColors.TextPrimary,
                fontSize = 13.sp,
                lineHeight = 19.sp
            )
        }
    }
}
