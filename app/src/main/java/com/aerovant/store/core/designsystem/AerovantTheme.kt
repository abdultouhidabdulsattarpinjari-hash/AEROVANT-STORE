package com.aerovant.store.core.designsystem

import androidx.compose.foundation.isSystemInDarkTheme
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Typography
import androidx.compose.material3.darkColorScheme
import androidx.compose.material3.lightColorScheme
import androidx.compose.runtime.Composable
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.sp

object AerovantColors {
    val Obsidian = Color(0xFF050816)
    val ObsidianSurface = Color(0xFF0D1430)
    val ObsidianCard = Color(0xB8111B3F)
    val ElectricBlue = Color(0xFF2D7EFF)
    val Cyan = Color(0xFF00E5FF)
    val NeonViolet = Color(0xFF7C3AED)
    val LightBackground = Color(0xFFF3F6FD)
    val LightSurface = Color(0xFFFFFFFF)
    val Success = Color(0xFF34D399)
    val Warning = Color(0xFFFBBF24)
    val Error = Color(0xFFFB7185)
    val TextDarkPrimary = Color(0xFFEEF4FF)
    val TextDarkSecondary = Color(0xFF94A3C4)
    val TextLightPrimary = Color(0xFF0A1026)
    val TextLightSecondary = Color(0xFF475569)
}

private val DarkColors = darkColorScheme(
    primary = AerovantColors.ElectricBlue,
    onPrimary = Color.White,
    secondary = AerovantColors.Cyan,
    onSecondary = AerovantColors.Obsidian,
    tertiary = AerovantColors.NeonViolet,
    background = AerovantColors.Obsidian,
    onBackground = AerovantColors.TextDarkPrimary,
    surface = AerovantColors.ObsidianSurface,
    onSurface = AerovantColors.TextDarkPrimary,
    surfaceVariant = Color(0xFF151F47),
    onSurfaceVariant = AerovantColors.TextDarkSecondary,
    error = AerovantColors.Error,
)

private val LightColors = lightColorScheme(
    primary = AerovantColors.ElectricBlue,
    onPrimary = Color.White,
    secondary = Color(0xFF0088A8),
    onSecondary = Color.White,
    tertiary = AerovantColors.NeonViolet,
    background = AerovantColors.LightBackground,
    onBackground = AerovantColors.TextLightPrimary,
    surface = AerovantColors.LightSurface,
    onSurface = AerovantColors.TextLightPrimary,
    surfaceVariant = Color(0xFFE6ECFA),
    onSurfaceVariant = AerovantColors.TextLightSecondary,
    error = Color(0xFFB42318),
)

private val AerovantTypography = Typography(
    headlineLarge = TextStyle(fontWeight = FontWeight.Bold, fontSize = 28.sp, letterSpacing = (-0.5).sp),
    headlineMedium = TextStyle(fontWeight = FontWeight.Bold, fontSize = 22.sp),
    titleLarge = TextStyle(fontWeight = FontWeight.SemiBold, fontSize = 18.sp),
    titleMedium = TextStyle(fontWeight = FontWeight.SemiBold, fontSize = 15.sp),
    bodyLarge = TextStyle(fontWeight = FontWeight.Normal, fontSize = 15.sp),
    bodyMedium = TextStyle(fontWeight = FontWeight.Normal, fontSize = 13.sp),
    labelMedium = TextStyle(fontWeight = FontWeight.SemiBold, fontSize = 12.sp),
)

enum class ThemeMode { SYSTEM, DARK, LIGHT }

@Composable
fun AerovantTheme(
    themeMode: ThemeMode = ThemeMode.DARK,
    content: @Composable () -> Unit,
) {
    val useDark = when (themeMode) {
        ThemeMode.SYSTEM -> isSystemInDarkTheme()
        ThemeMode.DARK -> true
        ThemeMode.LIGHT -> false
    }
    MaterialTheme(
        colorScheme = if (useDark) DarkColors else LightColors,
        typography = AerovantTypography,
        content = content,
    )
}
