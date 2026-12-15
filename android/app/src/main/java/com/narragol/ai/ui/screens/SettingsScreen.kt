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
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.rounded.VolumeUp
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.Card
import androidx.compose.material3.CardDefaults
import androidx.compose.material3.FilterChip
import androidx.compose.material3.FilterChipDefaults
import androidx.compose.material3.Icon
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Slider
import androidx.compose.material3.SliderDefaults
import androidx.compose.material3.Switch
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.narragol.ai.model.GeminiVoiceName
import com.narragol.ai.model.IntensityLevel
import com.narragol.ai.model.NarratorSettings
import com.narragol.ai.model.NarratorStyle
import com.narragol.ai.model.Team
import com.narragol.ai.model.VoiceEngineMode
import com.narragol.ai.narration.VoiceEngineState
import com.narragol.ai.ui.theme.StadiumColors

@OptIn(ExperimentalLayoutApi::class)
@Composable
fun SettingsScreen(
    teams: Pair<Team, Team>,
    settings: NarratorSettings,
    voiceState: VoiceEngineState,
    onUpdateSettings: (NarratorSettings) -> Unit,
    onUpdateTeamNames: (String, String) -> Unit,
    onTestVoice: () -> Unit
) {
    var homeInput by remember(teams.first.name) { mutableStateOf(teams.first.name) }
    var awayInput by remember(teams.second.name) { mutableStateOf(teams.second.name) }
    var backendInput by remember(settings.backendBaseUrl) { mutableStateOf(settings.backendBaseUrl) }

    Column(
        modifier = Modifier
            .fillMaxSize()
            .verticalScroll(rememberScrollState())
            .padding(16.dp),
        verticalArrangement = Arrangement.spacedBy(14.dp)
    ) {
        // Testar voz rapidamente
        Button(
            onClick = onTestVoice,
            modifier = Modifier.fillMaxWidth(),
            colors = ButtonDefaults.buttonColors(
                containerColor = StadiumColors.Emerald,
                contentColor = StadiumColors.Background
            ),
            shape = RoundedCornerShape(14.dp)
        ) {
            Icon(Icons.Rounded.VolumeUp, contentDescription = null, modifier = Modifier.size(18.dp))
            Spacer(modifier = Modifier.width(8.dp))
            Text("Testar Voz do Narrador Agora", fontWeight = FontWeight.Bold)
        }

        if (!voiceState.lastNotice.isNullOrBlank()) {
            Text(
                text = "Status: ${voiceState.lastNotice}",
                color = StadiumColors.Sky,
                fontSize = 12.sp
            )
        }

        // Times da demonstracao
        SectionCard("Times (Modo Demonstracao)") {
            OutlinedTextField(
                value = homeInput,
                onValueChange = {
                    homeInput = it
                    onUpdateTeamNames(it, awayInput)
                },
                label = { Text("Time Mandante") },
                singleLine = true,
                modifier = Modifier.fillMaxWidth()
            )
            Spacer(modifier = Modifier.height(8.dp))
            OutlinedTextField(
                value = awayInput,
                onValueChange = {
                    awayInput = it
                    onUpdateTeamNames(homeInput, it)
                },
                label = { Text("Time Visitante") },
                singleLine = true,
                modifier = Modifier.fillMaxWidth()
            )
        }

        // Estilo e Intensidade
        SectionCard("Estilo e Intensidade") {
            FlowRow(
                horizontalArrangement = Arrangement.spacedBy(8.dp),
                verticalArrangement = Arrangement.spacedBy(4.dp)
            ) {
                NarratorStyle.entries.forEach { style ->
                    val selected = settings.style == style
                    FilterChip(
                        selected = selected,
                        onClick = { onUpdateSettings(settings.copy(style = style)) },
                        label = { Text(style.label, fontSize = 11.sp) },
                        colors = FilterChipDefaults.filterChipColors(
                            selectedContainerColor = StadiumColors.Emerald.copy(alpha = 0.2f),
                            selectedLabelColor = StadiumColors.Emerald
                        )
                    )
                }
            }

            Spacer(modifier = Modifier.height(10.dp))
            Text("Intensidade", color = StadiumColors.TextSecondary, fontSize = 12.sp)
            FlowRow(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                IntensityLevel.entries.forEach { level ->
                    val selected = settings.intensity == level
                    FilterChip(
                        selected = selected,
                        onClick = { onUpdateSettings(settings.copy(intensity = level)) },
                        label = { Text(level.label, fontSize = 12.sp) },
                        colors = FilterChipDefaults.filterChipColors(
                            selectedContainerColor = StadiumColors.Emerald.copy(alpha = 0.2f),
                            selectedLabelColor = StadiumColors.Emerald
                        )
                    )
                }
            }
        }

        // Motor de Voz e Backend HTTPS
        SectionCard("Motor de Voz & Backend Seguro") {
            FlowRow(
                horizontalArrangement = Arrangement.spacedBy(8.dp),
                verticalArrangement = Arrangement.spacedBy(4.dp)
            ) {
                VoiceEngineMode.entries.forEach { mode ->
                    val selected = settings.voiceEngineMode == mode
                    FilterChip(
                        selected = selected,
                        onClick = { onUpdateSettings(settings.copy(voiceEngineMode = mode)) },
                        label = { Text(mode.label, fontSize = 11.sp) },
                        colors = FilterChipDefaults.filterChipColors(
                            selectedContainerColor = StadiumColors.Emerald.copy(alpha = 0.2f),
                            selectedLabelColor = StadiumColors.Emerald
                        )
                    )
                }
            }

            Spacer(modifier = Modifier.height(10.dp))
            Text("Voz Gemini (via servidor)", color = StadiumColors.TextSecondary, fontSize = 12.sp)
            FlowRow(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                GeminiVoiceName.entries.forEach { voice ->
                    val selected = settings.geminiVoiceName == voice
                    FilterChip(
                        selected = selected,
                        onClick = { onUpdateSettings(settings.copy(geminiVoiceName = voice)) },
                        label = { Text(voice.apiName, fontSize = 12.sp) },
                        colors = FilterChipDefaults.filterChipColors(
                            selectedContainerColor = StadiumColors.Emerald.copy(alpha = 0.2f),
                            selectedLabelColor = StadiumColors.Emerald
                        )
                    )
                }
            }

            Spacer(modifier = Modifier.height(10.dp))
            Row(
                modifier = Modifier.fillMaxWidth(),
                horizontalArrangement = Arrangement.SpaceBetween,
                verticalAlignment = Alignment.CenterVertically
            ) {
                Column(modifier = Modifier.weight(1f)) {
                    Text("Usar backend TTS HTTPS", color = StadiumColors.TextPrimary, fontSize = 13.sp)
                    Text(
                        "Nenhuma chave de API fica dentro do APK.",
                        color = StadiumColors.TextMuted,
                        fontSize = 11.sp
                    )
                }
                Switch(
                    checked = settings.allowExternalTts,
                    onCheckedChange = { onUpdateSettings(settings.copy(allowExternalTts = it)) }
                )
            }

            Spacer(modifier = Modifier.height(8.dp))
            OutlinedTextField(
                value = backendInput,
                onValueChange = {
                    backendInput = it
                    onUpdateSettings(settings.copy(backendBaseUrl = it))
                },
                label = { Text("URL HTTPS do Backend (server.ts)") },
                singleLine = true,
                modifier = Modifier.fillMaxWidth()
            )
        }

        // Velocidade e Volume
        SectionCard("Velocidade e Volume") {
            Text(
                text = "Ritmo da fala: ${String.format("%.2fx", settings.rate)}",
                color = StadiumColors.TextSecondary,
                fontSize = 12.sp
            )
            Slider(
                value = settings.rate,
                onValueChange = { onUpdateSettings(settings.copy(rate = it)) },
                valueRange = 0.80f..1.25f,
                colors = SliderDefaults.colors(
                    thumbColor = StadiumColors.Emerald,
                    activeTrackColor = StadiumColors.Emerald
                )
            )

            Text(
                text = "Volume da narracao: ${(settings.volume * 100).toInt()}%",
                color = StadiumColors.TextSecondary,
                fontSize = 12.sp
            )
            Slider(
                value = settings.volume,
                onValueChange = { onUpdateSettings(settings.copy(volume = it)) },
                valueRange = 0.1f..1.0f,
                colors = SliderDefaults.colors(
                    thumbColor = StadiumColors.Emerald,
                    activeTrackColor = StadiumColors.Emerald
                )
            )
        }

        // Nota pratica para POCO X7 Pro / HyperOS
        Card(
            colors = CardDefaults.cardColors(containerColor = StadiumColors.SurfaceAlt),
            border = BorderStroke(1.dp, StadiumColors.Border),
            shape = RoundedCornerShape(14.dp)
        ) {
            Column(modifier = Modifier.padding(14.dp)) {
                Text(
                    text = "Dica para POCO X7 Pro (HyperOS)",
                    color = StadiumColors.Amber,
                    fontWeight = FontWeight.Bold,
                    fontSize = 13.sp
                )
                Spacer(modifier = Modifier.height(4.dp))
                Text(
                    text = "Na etapa de captura do EA FC Mobile, sera importante liberar Economia de Bateria = Sem restricoes nas configuracoes do app para o HyperOS nao pausar a narracao em segundo plano.",
                    color = StadiumColors.TextSecondary,
                    fontSize = 12.sp,
                    lineHeight = 18.sp
                )
            }
        }
    }
}

@Composable
private fun SectionCard(title: String, content: @Composable () -> Unit) {
    Card(
        colors = CardDefaults.cardColors(containerColor = StadiumColors.Surface),
        border = BorderStroke(1.dp, StadiumColors.Border),
        shape = RoundedCornerShape(16.dp)
    ) {
        Column(modifier = Modifier.padding(16.dp)) {
            Text(
                text = title,
                color = StadiumColors.TextPrimary,
                fontWeight = FontWeight.Bold,
                fontSize = 14.sp
            )
            Spacer(modifier = Modifier.height(10.dp))
            content()
        }
    }
}
