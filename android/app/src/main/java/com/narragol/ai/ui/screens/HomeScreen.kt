package com.narragol.ai.ui.screens

import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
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
import androidx.compose.material.icons.rounded.Cloud
import androidx.compose.material.icons.rounded.Info
import androidx.compose.material.icons.rounded.Mic
import androidx.compose.material.icons.rounded.PlayArrow
import androidx.compose.material.icons.rounded.Settings
import androidx.compose.material.icons.rounded.Visibility
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.Card
import androidx.compose.material3.CardDefaults
import androidx.compose.material3.Icon
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.narragol.ai.capture.CaptureModuleState
import com.narragol.ai.model.AndroidCaptureCapabilities
import com.narragol.ai.model.NarratorSettings
import com.narragol.ai.narration.VoiceEngineState
import com.narragol.ai.ui.theme.StadiumColors

@Composable
fun HomeScreen(
    settings: NarratorSettings,
    voiceState: VoiceEngineState,
    captureState: CaptureModuleState,
    captureCapabilities: AndroidCaptureCapabilities,
    isOcrReady: Boolean,
    onOpenLiveMatch: () -> Unit,
    onOpenSettings: () -> Unit
) {
    Column(
        modifier = Modifier
            .fillMaxSize()
            .verticalScroll(rememberScrollState())
            .padding(16.dp),
        verticalArrangement = Arrangement.spacedBy(14.dp)
    ) {
        // Cabecalho da marca
        Card(
            colors = CardDefaults.cardColors(containerColor = StadiumColors.Surface),
            border = BorderStroke(1.dp, StadiumColors.Border),
            shape = RoundedCornerShape(18.dp)
        ) {
            Column(modifier = Modifier.padding(18.dp)) {
                Row(
                    verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.SpaceBetween,
                    modifier = Modifier.fillMaxWidth()
                ) {
                    Row(verticalAlignment = Alignment.CenterVertically) {
                        Surface(
                            color = StadiumColors.Emerald.copy(alpha = 0.16f),
                            shape = RoundedCornerShape(12.dp)
                        ) {
                            Icon(
                                imageVector = Icons.Rounded.Mic,
                                contentDescription = null,
                                tint = StadiumColors.Emerald,
                                modifier = Modifier
                                    .padding(10.dp)
                                    .size(24.dp)
                            )
                        }
                        Spacer(modifier = Modifier.width(12.dp))
                        Column {
                            Text(
                                text = "NarraGol AI",
                                color = StadiumColors.TextPrimary,
                                fontSize = 22.sp,
                                fontWeight = FontWeight.ExtraBold
                            )
                            Text(
                                text = "Base Android Nativa · Kotlin + Compose",
                                color = StadiumColors.TextSecondary,
                                fontSize = 12.sp
                            )
                        }
                    }
                }

                Spacer(modifier = Modifier.height(14.dp))

                Text(
                    text = "Base independente pronta para testes de voz no POCO X7 Pro usando o modo de demonstracao, preservando o aplicativo web existente.",
                    color = StadiumColors.TextSecondary,
                    fontSize = 13.sp,
                    lineHeight = 19.sp
                )

                Spacer(modifier = Modifier.height(16.dp))

                Row(
                    modifier = Modifier.fillMaxWidth(),
                    horizontalArrangement = Arrangement.spacedBy(10.dp)
                ) {
                    Button(
                        onClick = onOpenLiveMatch,
                        modifier = Modifier.weight(1f),
                        colors = ButtonDefaults.buttonColors(
                            containerColor = StadiumColors.Emerald,
                            contentColor = StadiumColors.Background
                        ),
                        shape = RoundedCornerShape(12.dp)
                    ) {
                        Icon(
                            imageVector = Icons.Rounded.PlayArrow,
                            contentDescription = null,
                            modifier = Modifier.size(18.dp)
                        )
                        Spacer(modifier = Modifier.width(6.dp))
                        Text("Abrir Partida", fontWeight = FontWeight.Bold)
                    }

                    OutlinedButton(
                        onClick = onOpenSettings,
                        modifier = Modifier.weight(1f),
                        border = BorderStroke(1.dp, StadiumColors.Border),
                        shape = RoundedCornerShape(12.dp)
                    ) {
                        Icon(
                            imageVector = Icons.Rounded.Settings,
                            contentDescription = null,
                            tint = StadiumColors.TextPrimary,
                            modifier = Modifier.size(18.dp)
                        )
                        Spacer(modifier = Modifier.width(6.dp))
                        Text("Configurar", color = StadiumColors.TextPrimary)
                    }
                }
            }
        }

        // Estado honesto dos modulos futuros (EA FC Mobile)
        Card(
            colors = CardDefaults.cardColors(containerColor = StadiumColors.Amber.copy(alpha = 0.08f)),
            border = BorderStroke(1.dp, StadiumColors.Amber.copy(alpha = 0.35f)),
            shape = RoundedCornerShape(16.dp)
        ) {
            Column(
                modifier = Modifier.padding(16.dp),
                verticalArrangement = Arrangement.spacedBy(8.dp)
            ) {
                Row(verticalAlignment = Alignment.CenterVertically) {
                    Icon(
                        imageVector = Icons.Rounded.Visibility,
                        contentDescription = null,
                        tint = StadiumColors.Amber,
                        modifier = Modifier.size(18.dp)
                    )
                    Spacer(modifier = Modifier.width(8.dp))
                    Text(
                        text = "Captura EA FC Mobile (Etapa Futura)",
                        color = StadiumColors.Amber,
                        fontWeight = FontWeight.Bold,
                        fontSize = 14.sp
                    )
                }

                Text(
                    text = "As interfaces de MediaProjection, OCR e ponte nativa estao criadas e documentadas, mas sem captura real nem simulacao falsa nesta etapa.",
                    color = StadiumColors.TextSecondary,
                    fontSize = 12.sp,
                    lineHeight = 18.sp
                )

                StatusRow("Modulo de Captura", captureState.name)
                StatusRow(
                    "MediaProjection",
                    if (captureCapabilities.mediaProjectionAuthorized) "Autorizada" else "Aguardando implementacao"
                )
                StatusRow("Analisador OCR", if (isOcrReady) "Pronto" else "Contrato vazio (Etapa 2)")
            }
        }

        // Resumo do motor de voz
        Card(
            colors = CardDefaults.cardColors(containerColor = StadiumColors.Surface),
            border = BorderStroke(1.dp, StadiumColors.Border),
            shape = RoundedCornerShape(16.dp)
        ) {
            Column(
                modifier = Modifier.padding(16.dp),
                verticalArrangement = Arrangement.spacedBy(8.dp)
            ) {
                Row(verticalAlignment = Alignment.CenterVertically) {
                    Icon(
                        imageVector = Icons.Rounded.Cloud,
                        contentDescription = null,
                        tint = StadiumColors.Emerald,
                        modifier = Modifier.size(18.dp)
                    )
                    Spacer(modifier = Modifier.width(8.dp))
                    Text(
                        text = "Motor de Voz HumanVoiceEngine",
                        color = StadiumColors.TextPrimary,
                        fontWeight = FontWeight.Bold,
                        fontSize = 14.sp
                    )
                }

                StatusRow("Estilo ativo", settings.style.label)
                StatusRow("Modo de voz", settings.voiceEngineMode.label)
                StatusRow(
                    "TTS Offline (pt-BR)",
                    if (voiceState.offlineTtsReady) "Pronto no aparelho" else "Inicializando / verificar idioma"
                )
                StatusRow(
                    "Chaves no APK",
                    "Nenhuma (usa backend HTTPS)"
                )

                if (!voiceState.lastNotice.isNullOrBlank()) {
                    Spacer(modifier = Modifier.height(4.dp))
                    Row(verticalAlignment = Alignment.CenterVertically) {
                        Icon(
                            imageVector = Icons.Rounded.Info,
                            contentDescription = null,
                            tint = StadiumColors.Sky,
                            modifier = Modifier.size(14.dp)
                        )
                        Spacer(modifier = Modifier.width(6.dp))
                        Text(
                            text = voiceState.lastNotice,
                            color = StadiumColors.Sky,
                            fontSize = 11.sp
                        )
                    }
                }
            }
        }
    }
}

@Composable
private fun StatusRow(label: String, value: String) {
    Row(
        modifier = Modifier.fillMaxWidth(),
        horizontalArrangement = Arrangement.SpaceBetween,
        verticalAlignment = Alignment.CenterVertically
    ) {
        Text(text = label, color = StadiumColors.TextMuted, fontSize = 12.sp)
        Text(
            text = value,
            color = Color.White,
            fontSize = 12.sp,
            fontWeight = FontWeight.SemiBold
        )
    }
}
