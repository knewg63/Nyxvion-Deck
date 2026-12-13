package com.nyxvion.decks.ui.theme

import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.darkColorScheme
import androidx.compose.runtime.Composable

private val NyxDarkColorScheme = darkColorScheme(
    primary = NyxColors.PrimaryButtonBg,
    onPrimary = NyxColors.PrimaryButtonFg,
    secondary = NyxColors.TextSecondary,
    onSecondary = NyxColors.Bg0,
    background = NyxColors.Bg0,
    onBackground = NyxColors.TextPrimary,
    surface = NyxColors.Bg1,
    onSurface = NyxColors.TextPrimary,
    surfaceVariant = NyxColors.Bg2,
    onSurfaceVariant = NyxColors.TextSecondary,
    outline = NyxColors.BorderStrong,
    outlineVariant = NyxColors.BorderSubtle,
    error = NyxColors.StatusDanger,
    onError = NyxColors.TextPrimary
)

@Composable
fun NyxTheme(content: @Composable () -> Unit) {
    MaterialTheme(
        colorScheme = NyxDarkColorScheme,
        typography = NyxTypography,
        content = content
    )
}
