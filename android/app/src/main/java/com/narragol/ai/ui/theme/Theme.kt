package com.narragol.ai.ui.theme

import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.darkColorScheme
import androidx.compose.runtime.Composable
import androidx.compose.ui.graphics.Color

object StadiumColors {
    val Background = Color(0xFF090B0E)
    val Surface = Color(0xFF12161D)
    val SurfaceAlt = Color(0xFF1A2029)
    val Border = Color(0xFF27303F)
    val Emerald = Color(0xFF00E676)
    val EmeraldDark = Color(0xFF00B248)
    val Amber = Color(0xFFF59E0B)
    val Rose = Color(0xFFF43F5E)
    val Sky = Color(0xFF38BDF8)
    val TextPrimary = Color(0xFFF4F4F5)
    val TextSecondary = Color(0xFFA1A1AA)
    val TextMuted = Color(0xFF71717A)
}

private val NarraGolDarkScheme = darkColorScheme(
    primary = StadiumColors.Emerald,
    onPrimary = StadiumColors.Background,
    secondary = StadiumColors.Amber,
    onSecondary = StadiumColors.Background,
    background = StadiumColors.Background,
    onBackground = StadiumColors.TextPrimary,
    surface = StadiumColors.Surface,
    onSurface = StadiumColors.TextPrimary,
    surfaceVariant = StadiumColors.SurfaceAlt,
    onSurfaceVariant = StadiumColors.TextSecondary,
    outline = StadiumColors.Border,
    error = StadiumColors.Rose,
    onError = Color.White
)

@Composable
fun NarraGolTheme(content: @Composable () -> Unit) {
    MaterialTheme(
        colorScheme = NarraGolDarkScheme,
        content = content
    )
}
