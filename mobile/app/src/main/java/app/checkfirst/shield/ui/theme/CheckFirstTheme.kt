package app.checkfirst.shield.ui.theme

import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Shapes
import androidx.compose.material3.Typography
import androidx.compose.material3.darkColorScheme
import androidx.compose.material3.lightColorScheme
import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.remember
import androidx.compose.runtime.staticCompositionLocalOf
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.font.Font
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import app.checkfirst.shield.R
import app.checkfirst.shield.core.domain.RiskLevel
import app.checkfirst.shield.core.domain.ThemeId

data class CheckFirstPalette(
    val id: ThemeId,
    val isDark: Boolean,
    val canvas: Color,
    val card: Color,
    val subtle: Color,
    val nav: Color,
    val borderLine: Color,
    val borderWidth: Dp,
    val textMain: Color,
    val textMuted: Color,
    val accent: Color,
    val accentSoft: Color,
    val accentInk: Color,
    val safeBg: Color,
    val safeFg: Color,
    val safeBorder: Color,
    val warnBg: Color,
    val warnFg: Color,
    val warnBorder: Color,
    val dangerBg: Color,
    val dangerFg: Color,
    val dangerBorder: Color,
) {
    val dangerSolidBg: Color
        get() = if (isDark) Color(0xFFB91C1C) else dangerFg

    /**
     * Risk surfaces tinted by the theme accent so theme changes visibly refresh
     * verdict/deadline colors while safe/caution/danger stay instantly readable.
     * Light themes: accentSoft blended in. Dark themes: keep deep night tints so
     * accent ink stays legible — only the foreground shifts with the accent.
     */
    fun riskColors(risk: RiskLevel): Triple<Color, Color, Color> {
        fun blend(base: Color, tint: Color, amount: Float): Color = Color(
            red = base.red + (tint.red - base.red) * amount,
            green = base.green + (tint.green - base.green) * amount,
            blue = base.blue + (tint.blue - base.blue) * amount,
            alpha = base.alpha,
        )
        if (isDark) {
            val fg = when (risk) {
                RiskLevel.LOW -> safeFg
                RiskLevel.WARN -> accent
                RiskLevel.HIGH -> dangerFg
            }
            // Blend backgrounds toward the accent tint (like light themes) so
            // every dark theme visibly recolours verdict/deadline pills too —
            // previously all dark themes shared identical green/amber/red.
            val bg = when (risk) {
                RiskLevel.LOW -> blend(safeBg, accentSoft, 0.55f)
                RiskLevel.WARN -> accentSoft
                RiskLevel.HIGH -> blend(dangerBg, accentSoft, 0.55f)
            }
            val border = when (risk) {
                RiskLevel.LOW -> safeBorder
                RiskLevel.WARN -> accent
                RiskLevel.HIGH -> dangerBorder
            }
            return Triple(bg, fg, border)
        }
        // Strong accent tint so every theme visibly recolours verdict/deadline
        // pills, while safeFg/dangerFg ink keeps the semantics readable.
        return when (risk) {
            RiskLevel.LOW -> Triple(blend(safeBg, accentSoft, 0.65f), safeFg, safeBorder)
            RiskLevel.WARN -> Triple(blend(warnBg, accentSoft, 0.65f), accent, accent)
            RiskLevel.HIGH -> Triple(blend(dangerBg, accentSoft, 0.65f), dangerFg, dangerBorder)
        }
    }
}

private val BASE_LIGHT_PALETTE = CheckFirstPalette(
    id = ThemeId.THEME,
    isDark = false,
    canvas = Color(0xFFF4F6FA),
    card = Color(0xFFFFFFFF),
    subtle = Color(0xFFE9EEF6),
    nav = Color(0xFFF8FAFD),
    borderLine = Color(0xFFE0E5EC),
    borderWidth = 0.dp,
    textMain = Color(0xFF191C20),
    textMuted = Color(0xFF545F70),
    accent = Color(0xFF0B57D0),
    accentSoft = Color(0xFFD3E3FD),
    accentInk = Color(0xFFFFFFFF),
    safeBg = Color(0xFFE6F4EA),
    safeFg = Color(0xFF137333),
    safeBorder = Color(0xFFA8DAB5),
    warnBg = Color(0xFFFEF7E0),
    warnFg = Color(0xFFB06000),
    warnBorder = Color(0xFFFDD663),
    dangerBg = Color(0xFFFCE8E6),
    dangerFg = Color(0xFFC5221F),
    dangerBorder = Color(0xFFF6AEA9),
)

val LocalCheckFirstPalette = staticCompositionLocalOf { BASE_LIGHT_PALETTE }

fun paletteForTheme(id: ThemeId): CheckFirstPalette = when (id) {
    ThemeId.THEME -> BASE_LIGHT_PALETTE

    ThemeId.LIQUID_GLASS -> CheckFirstPalette(
        id = id, isDark = false,
        canvas = Color(0xFFE8F1FA), card = Color(0xFFFFFFFF), subtle = Color(0xFFDCEAF8), nav = Color(0xFFF4F9FF),
        borderLine = Color(0xFFC4DCF2), borderWidth = 1.dp,
        textMain = Color(0xFF0D1B2A), textMuted = Color(0xFF475E75),
        accent = Color(0xFF0284C7), accentSoft = Color(0xFFD8F0FD), accentInk = Color(0xFFFFFFFF),
        safeBg = Color(0xFFE6F7F0), safeFg = Color(0xFF047857), safeBorder = Color(0xFFA7F3D0),
        warnBg = Color(0xFFFFFBEB), warnFg = Color(0xFFB45309), warnBorder = Color(0xFFFDE68A),
        dangerBg = Color(0xFFFEF2F2), dangerFg = Color(0xFFDC2626), dangerBorder = Color(0xFFFECACA),
    )

    ThemeId.AURORA_VELVET -> darkPalette(
        id = id,
        canvas = 0xFF090B14, card = 0xFF141728, subtle = 0xFF1D2238, nav = 0xFF0E111E, border = 0xFF282E4A,
        textMain = 0xFFF3F4FA, textMuted = 0xFFA2AAC7, accent = 0xFF38BDF8, accentSoft = 0xFF183652, accentInk = 0xFF041422,
    )

    ThemeId.DARK_GRAPHITE -> darkPalette(
        id = id,
        canvas = 0xFF0B0F17, card = 0xFF131A26, subtle = 0xFF1A2333, nav = 0xFF111722, border = 0xFF232E42,
        textMain = 0xFFF1F5F9, textMuted = 0xFF94A3B8, accent = 0xFF10B981, accentSoft = 0xFF0E332C, accentInk = 0xFF042016,
    )

    ThemeId.NEO_BRUTAL -> BASE_LIGHT_PALETTE.copy(
        id = id,
        canvas = Color(0xFFFAF6EE), card = Color(0xFFFFFFFF), subtle = Color(0xFFF3ECE0), nav = Color(0xFFFAF6EE),
        borderLine = Color(0xFF111111), borderWidth = 1.5.dp,
        textMain = Color(0xFF111111), textMuted = Color(0xFF4A4A4A),
        accent = Color(0xFF111111), accentSoft = Color(0xFFFFD400), accentInk = Color(0xFFFFFFFF),
    )

    ThemeId.BENTO_PASTEL -> BASE_LIGHT_PALETTE.copy(
        id = id,
        canvas = Color(0xFFEEF1F6), card = Color(0xFFF7F8FC), subtle = Color(0xFFE3E7F0), nav = Color(0xFFF7F8FC),
        borderLine = Color(0xFFD8DFEC), borderWidth = 0.dp,
        textMain = Color(0xFF1E2433), textMuted = Color(0xFF5D667B),
        accent = Color(0xFFE11D48), accentSoft = Color(0xFFFCE2E8), accentInk = Color(0xFFFFFFFF),
    )

    ThemeId.CYBER_KINETIC -> darkPalette(
        id = id,
        canvas = 0xFF05080D, card = 0xFF0B1018, subtle = 0xFF121926, nav = 0xFF070B12, border = 0xFF1D2C3D,
        textMain = 0xFFE6FFF7, textMuted = 0xFF7CA097, accent = 0xFF00E599, accentSoft = 0xFF0A3327, accentInk = 0xFF021A12,
    )

    ThemeId.SOVEREIGN_NOIR -> darkPalette(
        id = id,
        canvas = 0xFF0D0D0F, card = 0xFF16161A, subtle = 0xFF212127, nav = 0xFF121215, border = 0xFF2D2A24,
        textMain = 0xFFF6F2EA, textMuted = 0xFFA59E8E, accent = 0xFFD4AF37, accentSoft = 0xFF332A14, accentInk = 0xFF1A1405,
    )

    ThemeId.CASHMERE_BRASS -> BASE_LIGHT_PALETTE.copy(
        id = id,
        canvas = Color(0xFFF3ECE1), card = Color(0xFFFAF6F0), subtle = Color(0xFFEAE0D0), nav = Color(0xFFF7F1E7),
        borderLine = Color(0xFFDFD3C0), borderWidth = 1.dp,
        textMain = Color(0xFF231B14), textMuted = Color(0xFF6B5A49),
        accent = Color(0xFF8C6226), accentSoft = Color(0xFFEDE0CB), accentInk = Color(0xFFFFFFFF),
    )

    ThemeId.VELVET_OXBLOOD -> darkPalette(
        id = id,
        canvas = 0xFF12090B, card = 0xFF1C1013, subtle = 0xFF29171B, nav = 0xFF160C0E, border = 0xFF3A2228,
        textMain = 0xFFF6EAE8, textMuted = 0xFFB99A96, accent = 0xFFE29D8C, accentSoft = 0xFF3D211C, accentInk = 0xFF240D08,
    )

    ThemeId.ATELIER_IVORY -> BASE_LIGHT_PALETTE.copy(
        id = id,
        canvas = Color(0xFFF5F7FA), card = Color(0xFFFFFFFF), subtle = Color(0xFFF0F3F7), nav = Color(0xFFFFFFFF),
        borderLine = Color(0xFFE8ECF3), borderWidth = 0.dp,
        textMain = Color(0xFF0F172A), textMuted = Color(0xFF5B6779),
        accent = Color(0xFF009966), accentSoft = Color(0xFFE6F7F0), accentInk = Color(0xFFFFFFFF),
    )

    ThemeId.SWISS_COBALT -> BASE_LIGHT_PALETTE.copy(
        id = id,
        canvas = Color(0xFFF2F5FA), card = Color(0xFFFFFFFF), subtle = Color(0xFFE8EEF8), nav = Color(0xFFFFFFFF),
        borderLine = Color(0xFFDCE4F2), borderWidth = 0.dp,
        textMain = Color(0xFF0B1426), textMuted = Color(0xFF51607A),
        accent = Color(0xFF0052FF), accentSoft = Color(0xFFE0EAFF), accentInk = Color(0xFFFFFFFF),
    )

    ThemeId.CLARITY_MAX -> BASE_LIGHT_PALETTE.copy(
        id = id,
        canvas = Color(0xFFFFFFFF), card = Color(0xFFF4F6FB), subtle = Color(0xFFE5EAF5), nav = Color(0xFFFFFFFF),
        borderLine = Color(0xFF000000), borderWidth = 1.5.dp,
        textMain = Color(0xFF000000), textMuted = Color(0xFF222222),
        accent = Color(0xFF0033CC), accentSoft = Color(0xFFDCE5FF), accentInk = Color(0xFFFFFFFF),
    )

    ThemeId.MIDNIGHT_VELVET -> darkPalette(
        id = id,
        canvas = 0xFF07120E, card = 0xFF0E1E16, subtle = 0xFF16281E, nav = 0xFF0A1811, border = 0xFF1E3A2C,
        textMain = 0xFFE8F5EE, textMuted = 0xFF8FA99B, accent = 0xFF34D399, accentSoft = 0xFF0E2E20, accentInk = 0xFF04160E,
    )

    ThemeId.SAGE_CALM -> BASE_LIGHT_PALETTE.copy(
        id = id,
        canvas = Color(0xFFF2F5EF), card = Color(0xFFFFFFFF), subtle = Color(0xFFE4EBDD), nav = Color(0xFFFFFFFF),
        borderLine = Color(0xFFD5DFCB), borderWidth = 0.dp,
        textMain = Color(0xFF22301F), textMuted = Color(0xFF5E6E58),
        accent = Color(0xFF4C7A57), accentSoft = Color(0xFFDDEBD9), accentInk = Color(0xFFFFFFFF),
    )
}

private fun darkPalette(
    id: ThemeId,
    canvas: Long,
    card: Long,
    subtle: Long,
    nav: Long,
    border: Long,
    textMain: Long,
    textMuted: Long,
    accent: Long,
    accentSoft: Long,
    accentInk: Long,
) = CheckFirstPalette(
    id = id,
    isDark = true,
    canvas = Color(canvas),
    card = Color(card),
    subtle = Color(subtle),
    nav = Color(nav),
    borderLine = Color(border),
    borderWidth = 1.dp,
    textMain = Color(textMain),
    textMuted = Color(textMuted),
    accent = Color(accent),
    accentSoft = Color(accentSoft),
    accentInk = Color(accentInk),
    safeBg = Color(0xFF0D2E20),
    safeFg = Color(0xFF4ADE80),
    safeBorder = Color(0xFF1E563B),
    warnBg = Color(0xFF31220A),
    warnFg = Color(0xFFFBBF24),
    warnBorder = Color(0xFF634210),
    dangerBg = Color(0xFF381214),
    dangerFg = Color(0xFFF87171),
    dangerBorder = Color(0xFF701E22),
)

val JakartaDisplayFont = FontFamily(
    Font(R.font.jakarta_regular, FontWeight.Normal),
    Font(R.font.jakarta_medium, FontWeight.Medium),
    Font(R.font.jakarta_semibold, FontWeight.SemiBold),
    Font(R.font.jakarta_bold, FontWeight.Bold),
    Font(R.font.jakarta_extrabold, FontWeight.ExtraBold),
)

val InterUiFont = FontFamily(
    Font(R.font.inter_regular, FontWeight.Normal),
    Font(R.font.inter_medium, FontWeight.Medium),
    Font(R.font.inter_semibold, FontWeight.SemiBold),
    Font(R.font.jakarta_bold, FontWeight.Bold),
)

val CheckFirstMonoFont = FontFamily(
    Font(R.font.jetbrains_mono_regular, FontWeight.Normal),
    Font(R.font.jetbrains_mono_medium, FontWeight.Medium),
)

private val CheckFirstTypography = Typography(
    displaySmall = TextStyle(
        fontFamily = JakartaDisplayFont,
        fontWeight = FontWeight.ExtraBold,
        fontSize = 30.sp,
        lineHeight = 36.sp,
        letterSpacing = (-0.6).sp,
        fontFeatureSettings = "tnum",
    ),
    headlineMedium = TextStyle(
        fontFamily = JakartaDisplayFont,
        fontWeight = FontWeight.Bold,
        fontSize = 25.sp,
        lineHeight = 31.sp,
        letterSpacing = (-0.4).sp,
    ),
    headlineSmall = TextStyle(
        fontFamily = JakartaDisplayFont,
        fontWeight = FontWeight.Bold,
        fontSize = 22.sp,
        lineHeight = 28.sp,
        letterSpacing = (-0.3).sp,
    ),
    titleLarge = TextStyle(
        fontFamily = JakartaDisplayFont,
        fontWeight = FontWeight.Bold,
        fontSize = 20.sp,
        lineHeight = 26.sp,
        letterSpacing = (-0.25).sp,
    ),
    titleMedium = TextStyle(
        fontFamily = JakartaDisplayFont,
        fontWeight = FontWeight.SemiBold,
        fontSize = 16.sp,
        lineHeight = 22.sp,
        letterSpacing = (-0.1).sp,
    ),
    titleSmall = TextStyle(
        fontFamily = JakartaDisplayFont,
        fontWeight = FontWeight.SemiBold,
        fontSize = 14.sp,
        lineHeight = 20.sp,
    ),
    bodyLarge = TextStyle(
        fontFamily = InterUiFont,
        fontWeight = FontWeight.Normal,
        fontSize = 15.sp,
        lineHeight = 22.sp,
    ),
    bodyMedium = TextStyle(
        fontFamily = InterUiFont,
        fontWeight = FontWeight.Normal,
        fontSize = 14.sp,
        lineHeight = 20.sp,
    ),
    bodySmall = TextStyle(
        fontFamily = InterUiFont,
        fontWeight = FontWeight.Normal,
        fontSize = 12.sp,
        lineHeight = 16.sp,
    ),
    labelLarge = TextStyle(
        fontFamily = InterUiFont,
        fontWeight = FontWeight.SemiBold,
        fontSize = 14.sp,
        lineHeight = 20.sp,
        letterSpacing = 0.1.sp,
    ),
    labelMedium = TextStyle(
        fontFamily = InterUiFont,
        fontWeight = FontWeight.SemiBold,
        fontSize = 12.sp,
        lineHeight = 16.sp,
        letterSpacing = 0.15.sp,
    ),
    labelSmall = TextStyle(
        fontFamily = InterUiFont,
        fontWeight = FontWeight.SemiBold,
        fontSize = 11.sp,
        lineHeight = 14.sp,
        letterSpacing = 0.3.sp,
    ),
)

private val CheckFirstShapes = Shapes(
    small = RoundedCornerShape(14.dp),
    medium = RoundedCornerShape(22.dp),
    large = RoundedCornerShape(28.dp),
)

@Composable
fun CheckFirstTheme(
    themeId: ThemeId,
    content: @Composable () -> Unit,
) {
    // No remember() on the palette: always resolve from the latest themeId so a
    // theme tap repaints every palette reader immediately (no stale capture).
    val p = paletteForTheme(themeId)
    val scheme = remember(p) {
        if (p.isDark) {
            darkColorScheme(
                primary = p.accent,
                onPrimary = p.accentInk,
                primaryContainer = p.accentSoft,
                onPrimaryContainer = p.accent,
                secondary = p.accent,
                onSecondary = p.accentInk,
                secondaryContainer = p.subtle,
                onSecondaryContainer = p.textMain,
                tertiary = p.safeFg,
                onTertiary = p.canvas,
                tertiaryContainer = p.safeBg,
                onTertiaryContainer = p.safeFg,
                background = p.canvas,
                onBackground = p.textMain,
                surface = p.card,
                onSurface = p.textMain,
                surfaceVariant = p.subtle,
                onSurfaceVariant = p.textMuted,
                surfaceContainerLowest = p.canvas,
                surfaceContainerLow = p.nav,
                surfaceContainer = p.card,
                surfaceContainerHigh = p.subtle,
                surfaceContainerHighest = p.subtle,
                surfaceDim = p.canvas,
                surfaceBright = p.card,
                outline = p.borderLine,
                outlineVariant = p.borderLine,
                error = p.dangerFg,
                onError = Color.White,
                errorContainer = p.dangerBg,
                onErrorContainer = p.dangerFg,
            )
        } else {
            lightColorScheme(
                primary = p.accent,
                onPrimary = p.accentInk,
                primaryContainer = p.accentSoft,
                onPrimaryContainer = p.accent,
                secondary = p.accent,
                onSecondary = p.accentInk,
                secondaryContainer = p.subtle,
                onSecondaryContainer = p.textMain,
                tertiary = p.safeFg,
                onTertiary = Color.White,
                tertiaryContainer = p.safeBg,
                onTertiaryContainer = p.safeFg,
                background = p.canvas,
                onBackground = p.textMain,
                surface = p.card,
                onSurface = p.textMain,
                surfaceVariant = p.subtle,
                onSurfaceVariant = p.textMuted,
                surfaceContainerLowest = p.card,
                surfaceContainerLow = p.nav,
                surfaceContainer = p.card,
                surfaceContainerHigh = p.subtle,
                surfaceContainerHighest = p.subtle,
                surfaceDim = p.canvas,
                surfaceBright = p.card,
                outline = p.borderLine,
                outlineVariant = p.borderLine,
                error = p.dangerFg,
                onError = p.accentInk,
                errorContainer = p.dangerBg,
                onErrorContainer = p.dangerFg,
            )
        }
    }
    CompositionLocalProvider(LocalCheckFirstPalette provides p) {
        MaterialTheme(
            colorScheme = scheme,
            typography = CheckFirstTypography,
            shapes = CheckFirstShapes,
            content = content,
        )
    }
}
