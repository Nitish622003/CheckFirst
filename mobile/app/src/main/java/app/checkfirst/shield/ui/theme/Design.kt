package app.checkfirst.shield.ui.theme

import androidx.compose.animation.core.CubicBezierEasing
import androidx.compose.animation.core.Spring
import androidx.compose.animation.core.spring
import androidx.compose.animation.core.tween
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp

/**
 * Centralized design tokens for the modern redesign (2026-12-12, user-directed UI overhaul).
 * Theme palettes are intentionally untouched — screens compose these tokens with
 * [LocalCheckFirstPalette] colors so all 13 themes (incl. the 2 new Session-A additions) keep working.
 */
object CfSpacing {
    val xxs: Dp = 2.dp
    val xs: Dp = 4.dp
    val sm: Dp = 8.dp
    val md: Dp = 12.dp
    val lg: Dp = 16.dp
    val xl: Dp = 20.dp
    val xxl: Dp = 24.dp
    val screen: Dp = 16.dp
    val screenTop: Dp = 12.dp
    val fabClearance: Dp = 96.dp
    val sectionGap: Dp = 14.dp
}

object CfRadii {
    val chip: Dp = 999.dp
    val field: Dp = 16.dp
    val card: Dp = 20.dp
    val sheet: Dp = 24.dp
    val tile: Dp = 18.dp
}

object CfSizes {
    val touchMin: Dp = 48.dp
    val iconTile: Dp = 40.dp
    val iconTileSm: Dp = 36.dp
    val thumb: Dp = 56.dp
}

fun screenPadding(top: Dp = CfSpacing.screenTop, bottom: Dp = CfSpacing.fabClearance): PaddingValues =
    PaddingValues(start = CfSpacing.screen, end = CfSpacing.screen, top = top, bottom = bottom)

// ---------------------------------------------------------------------------
// Premium-fintech rebuild tokens (2026-12-12, user-approved full UI rebuild).
// Palettes in CheckFirstTheme.kt are intentionally NOT touched — these tokens
// only govern spacing rhythm, shape language, motion, and grouped-list metrics
// so all 15 themes keep working unchanged.
// ---------------------------------------------------------------------------

/** Motion system: spring-first for tactile elements, emphasized tweens for surfaces. */
object CfMotion {
    /** Emphasized enter/exit curve (accelerate-decelerate) for screens/cards/sheets. */
    val emphasized = CubicBezierEasing(0.2f, 0f, 0f, 1f)
    val emphasizedDecel = CubicBezierEasing(0.05f, 0.7f, 0.1f, 1f)
    val emphasizedAccel = CubicBezierEasing(0.3f, 0f, 1f, 1f)

    fun <T> emphasizedTween(durationMillis: Int = 380) =
        tween<T>(durationMillis = durationMillis, easing = emphasized)

    fun <T> emphasizedDecelTween(durationMillis: Int = 300) =
        tween<T>(durationMillis = durationMillis, easing = emphasizedDecel)

    fun <T> emphasizedAccelTween(durationMillis: Int = 200) =
        tween<T>(durationMillis = durationMillis, easing = emphasizedAccel)

    /** Resting spring for press/hover-scale feedback — settles fast, no overshoot. */
    fun <T> pressSpring() = spring<T>(
        dampingRatio = Spring.DampingRatioNoBouncy,
        stiffness = Spring.StiffnessMedium,
    )

    /** Playful spring for chips/badges that should land with a tiny overshoot. */
    fun <T> bounceSpring() = spring<T>(
        dampingRatio = Spring.DampingRatioLowBouncy,
        stiffness = Spring.StiffnessMediumLow,
    )

    /** Sheet/card entrance — slight overshoot, long settle. */
    fun <T> entranceSpring() = spring<T>(
        dampingRatio = 0.82f,
        stiffness = Spring.StiffnessLow,
    )

    const val staggerStepMs = 45
    const val staggerMaxItems = 8
}

/** Shape language: grouped surfaces share one outer radius; inner rows stay rectangular. */
object CfShapes {
    val group: Dp = 24.dp          // grouped card / hero surface outer radius
    val card: Dp = 20.dp           // standalone card radius (existing CfRadii.card parity)
    val sheet: Dp = 28.dp          // bottom sheet top radius
    val tile: Dp = 12.dp           // icon tiles / thumbnails
    val field: Dp = 16.dp          // text fields
    val chip: Dp = 999.dp          // pills
    val pressScale: Float = 0.97f  // press feedback scale for cards/rows
}

/** Grouped-list metrics (fintech settings/list pattern — one card, divider rows). */
object CfGroup {
    val rowPaddingH: Dp = 16.dp
    val rowPaddingV: Dp = 14.dp
    val dividerIndent: Dp = 72.dp  // aligns under row text (tile 40 + gaps)
    val iconTile: Dp = 40.dp
    val iconTileIcon: Dp = 20.dp
    val sectionTopGap: Dp = 20.dp
    val sectionBottomGap: Dp = 8.dp
}

/** Hero metric block metrics (dashboard-first headers). */
object CfHero {
    val padding: Dp = 20.dp
    val metricSizeSp = 34
    val gapAfterLabel: Dp = 4.dp
}
