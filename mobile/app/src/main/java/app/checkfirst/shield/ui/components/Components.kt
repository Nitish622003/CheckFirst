package app.checkfirst.shield.ui.components

import androidx.compose.animation.core.animateFloatAsState
import androidx.compose.animation.core.tween
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.interaction.MutableInteractionSource
import androidx.compose.foundation.interaction.collectIsPressedAsState
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.imePadding
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.ModalBottomSheet
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.OutlinedTextFieldDefaults
import androidx.compose.material3.rememberModalBottomSheetState
import app.checkfirst.shield.ui.theme.CfGroup
import app.checkfirst.shield.ui.theme.CfHero
import app.checkfirst.shield.ui.theme.CfMotion
import app.checkfirst.shield.ui.theme.CfShapes
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.alpha
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.scale
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import app.checkfirst.shield.core.domain.RiskLevel
import app.checkfirst.shield.ui.theme.CfRadii
import app.checkfirst.shield.ui.theme.CfSpacing
import app.checkfirst.shield.ui.theme.JakartaDisplayFont
import app.checkfirst.shield.ui.theme.LocalCheckFirstPalette
import app.checkfirst.shield.ui.theme.screenPadding

/** Standard screen scaffold: LazyColumn with consistent padding rhythm. */
@Composable
fun ScreenScaffold(
    modifier: Modifier = Modifier,
    bottom: androidx.compose.ui.unit.Dp = CfSpacing.fabClearance,
    content: androidx.compose.foundation.lazy.LazyListScope.() -> Unit,
) {
    androidx.compose.foundation.lazy.LazyColumn(
        modifier = modifier.fillMaxSize(),
        contentPadding = screenPadding(bottom = bottom),
        verticalArrangement = Arrangement.spacedBy(CfSpacing.sectionGap),
        content = content,
    )
}

/** Small caps section header, e.g. "SHIELD & ALERTS". */
@Composable
fun SectionLabel(text: String) {
    val p = LocalCheckFirstPalette.current
    Text(
        text = text.uppercase(),
        style = MaterialTheme.typography.labelSmall,
        fontWeight = FontWeight.Bold,
        letterSpacing = 1.2.sp,
        color = p.textMuted,
        modifier = Modifier.padding(horizontal = 4.dp),
    )
}

/** Bordered tonal card — the one true card in the redesign. */
@Composable
fun AppCard(
    modifier: Modifier = Modifier,
    containerColor: Color? = null,
    onClick: (() -> Unit)? = null,
    content: @Composable () -> Unit,
) {
    val p = LocalCheckFirstPalette.current
    val shape = RoundedCornerShape(CfRadii.card)
    var mod = modifier
        .fillMaxWidth()
        .clip(shape)
        .background(containerColor ?: p.card)
        .border(BorderStroke(p.borderWidth.takeIf { it > 0.dp } ?: 0.5.dp, p.borderLine), shape)
    if (onClick != null) mod = mod.clickable(onClick = onClick)
    Surface(shape = shape, color = Color.Transparent, modifier = mod) { content() }
}

/** Primary CTA — 50dp expressive button. */
@Composable
fun cfButton(
    label: String,
    onClick: () -> Unit,
    modifier: Modifier = Modifier,
    enabled: Boolean = true,
    outlined: Boolean = false,
) {
    val p = LocalCheckFirstPalette.current
    if (outlined) {
        OutlinedButton(onClick = onClick, modifier = modifier.height(50.dp), enabled = enabled,
            colors = ButtonDefaults.outlinedButtonColors(contentColor = p.accent),
            shape = RoundedCornerShape(CfRadii.field)) { Text(label, style = MaterialTheme.typography.labelLarge) }
    } else {
        Button(onClick = onClick, modifier = modifier.height(50.dp), enabled = enabled,
            colors = ButtonDefaults.buttonColors(containerColor = p.accent, contentColor = p.accentInk),
            shape = RoundedCornerShape(CfRadii.field)) { Text(label, style = MaterialTheme.typography.labelLarge) }
    }
}
/** Centered empty state with icon tile, title, subtitle and optional CTA. */
@Composable
fun EmptyState(
    icon: ImageVector,
    title: String,
    subtitle: String,
    ctaLabel: String? = null,
    onCta: (() -> Unit)? = null,
) {
    val p = LocalCheckFirstPalette.current
    AppCard {
        Column(
            modifier = Modifier.fillMaxWidth().padding(28.dp),
            horizontalAlignment = Alignment.CenterHorizontally,
            verticalArrangement = Arrangement.spacedBy(8.dp),
        ) {
            Surface(shape = CircleShape, color = p.subtle, modifier = Modifier.size(56.dp)) {
                Box(contentAlignment = Alignment.Center) {
                    Icon(icon, contentDescription = null, tint = p.textMuted, modifier = Modifier.size(26.dp))
                }
            }
            Spacer(Modifier.height(2.dp))
            Text(title, style = MaterialTheme.typography.titleMedium, color = p.textMain, textAlign = TextAlign.Center)
            Text(subtitle, style = MaterialTheme.typography.bodySmall, color = p.textMuted, textAlign = TextAlign.Center)
            if (ctaLabel != null && onCta != null) {
                Spacer(Modifier.height(6.dp))
                cfButton(label = ctaLabel, onClick = onCta)
            }
        }
    }
}

/** Risk verdict pill (Looks Safe / Caution / High Risk). */
@Composable
fun RiskChip(risk: RiskLevel) {
    val p = LocalCheckFirstPalette.current
    val (bg, fg, _) = p.riskColors(risk)
    Surface(shape = RoundedCornerShape(CfRadii.chip), color = bg) {
        Text(
            text = risk.label.uppercase(),
            style = MaterialTheme.typography.labelSmall,
            fontWeight = FontWeight.Bold,
            color = fg,
            modifier = Modifier.padding(horizontal = 10.dp, vertical = 4.dp),
        )
    }
}

/** Hero surface w/ icon tile + title + subtitle — used atop Check/Vault/Radar. */
@Composable
fun HeroCard(icon: ImageVector, title: String, subtitle: String) {
    val p = LocalCheckFirstPalette.current
    AppCard {
        Row(
            modifier = Modifier.fillMaxWidth().padding(16.dp),
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.spacedBy(12.dp),
        ) {
            Surface(shape = RoundedCornerShape(14.dp), color = p.accentSoft, modifier = Modifier.size(48.dp)) {
                Box(contentAlignment = Alignment.Center) {
                    Icon(icon, contentDescription = null, tint = p.accent, modifier = Modifier.size(24.dp))
                }
            }
            Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(2.dp)) {
                Text(title, style = MaterialTheme.typography.titleLarge, color = p.textMain)
                Text(subtitle, style = MaterialTheme.typography.bodySmall, color = p.textMuted)
            }
        }
    }
}

/** Animated score bar (0–100) with label — fills with tween. */
@Composable
fun ScoreBar(label: String, score: Int, color: Color, modifier: Modifier = Modifier) {
    val p = LocalCheckFirstPalette.current
    val animated by animateFloatAsState(
        targetValue = (score.coerceIn(0, 100) / 100f),
        animationSpec = tween(durationMillis = 700),
        label = "scoreBar-$label",
    )
    Column(modifier, verticalArrangement = Arrangement.spacedBy(4.dp)) {
        Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween) {
            Text(label, style = MaterialTheme.typography.labelMedium, color = p.textMuted)
            Text("$score", style = MaterialTheme.typography.labelMedium, fontWeight = FontWeight.Bold, color = p.textMain)
        }
        Box(
            Modifier.fillMaxWidth().height(8.dp).clip(RoundedCornerShape(CfRadii.chip)).background(p.subtle),
        ) {
            Box(
                Modifier.fillMaxWidth(animated).height(8.dp).clip(RoundedCornerShape(CfRadii.chip)).background(color),
            )
        }
    }
}

/** Segmented single-choice row (pill track). */
@Composable
fun <T> SegmentedRow(
    options: List<Pair<T, String>>,
    selected: T,
    onSelect: (T) -> Unit,
) {
    val p = LocalCheckFirstPalette.current
    Row(
        Modifier.fillMaxWidth().clip(RoundedCornerShape(CfRadii.chip)).background(p.subtle).padding(4.dp),
        horizontalArrangement = Arrangement.spacedBy(4.dp),
    ) {
        options.forEach { (value, label) ->
            val isSel = value == selected
            Surface(
                shape = RoundedCornerShape(CfRadii.chip),
                color = if (isSel) p.card else Color.Transparent,
                modifier = Modifier.weight(1f).clip(RoundedCornerShape(CfRadii.chip))
                    .clickable { onSelect(value) },
            ) {
                Text(
                    text = label,
                    style = MaterialTheme.typography.labelMedium,
                    fontWeight = if (isSel) FontWeight.Bold else FontWeight.Medium,
                    color = if (isSel) p.textMain else p.textMuted,
                    textAlign = TextAlign.Center,
                    modifier = Modifier.fillMaxWidth().padding(vertical = 9.dp),
                )
            }
        }
    }
}

/** Fades/slides content in once (list stagger). Wrap each LazyColumn item's content. */
@Composable
fun StaggerItem(index: Int, content: @Composable () -> Unit) {
    var visible by remember { mutableStateOf(false) }
    LaunchedEffect(Unit) { visible = true }
    val alpha by animateFloatAsState(
        targetValue = if (visible) 1f else 0f,
        animationSpec = CfMotion.emphasizedDecelTween(380),
        label = "stagger-$index",
    )
    val offsetY by animateFloatAsState(
        targetValue = if (visible) 0f else 18f,
        animationSpec = androidx.compose.animation.core.spring(
            dampingRatio = androidx.compose.animation.core.Spring.DampingRatioNoBouncy,
            stiffness = androidx.compose.animation.core.Spring.StiffnessMediumLow,
        ),
        label = "stagger-y-$index",
    )
    Box(
        Modifier
            .alpha(alpha)
            .graphicsLayer { translationY = offsetY },
    ) { content() }
}

// ---------------------------------------------------------------------------
// Premium-fintech component library v2 (2026-12-12 full UI rebuild).
// ADDITIVE: every v1 API above keeps working. Palettes come exclusively from
// LocalCheckFirstPalette — themes untouched.
// ---------------------------------------------------------------------------

/** Tactile press feedback: springs scale while pressed (no ripple needed). */
@Composable
fun Modifier.pressScale(
    interactionSource: MutableInteractionSource,
    pressedScale: Float = CfShapes.pressScale,
): Modifier {
    val pressed by interactionSource.collectIsPressedAsState()
    val scale by animateFloatAsState(
        targetValue = if (pressed) pressedScale else 1f,
        animationSpec = CfMotion.pressSpring(),
        label = "pressScale",
    )
    return this.scale(scale)
}

/** Single grouped surface (one card holding many rows) — the fintech list pattern. */
@Composable
fun GroupedCard(
    modifier: Modifier = Modifier,
    containerColor: Color? = null,
    content: @Composable () -> Unit,
) {
    val p = LocalCheckFirstPalette.current
    Surface(
        modifier = modifier.fillMaxWidth(),
        shape = RoundedCornerShape(CfShapes.group),
        color = containerColor ?: p.card,
        border = BorderStroke(p.borderWidth.takeIf { it > 0.dp } ?: 0.5.dp, p.borderLine),
        tonalElevation = if (p.isDark) 2.dp else 0.dp,
    ) { content() }
}

/** Section header + grouped card (settings pattern): label above, card below. */
@Composable
fun GroupedSection(
    title: String,
    modifier: Modifier = Modifier,
    trailing: (@Composable () -> Unit)? = null,
    content: @Composable () -> Unit,
) {
    Column(
        modifier = modifier.fillMaxWidth(),
        verticalArrangement = Arrangement.spacedBy(CfGroup.sectionBottomGap),
    ) {
        Row(
            modifier = Modifier.fillMaxWidth().padding(top = CfGroup.sectionTopGap, bottom = 2.dp),
            horizontalArrangement = Arrangement.SpaceBetween,
            verticalAlignment = Alignment.CenterVertically,
        ) {
            SectionLabel(title)
            trailing?.invoke()
        }
        GroupedCard { content() }
    }
}

/** Hairline divider inside a grouped card, indented to align under row text. */
@Composable
fun GroupDivider() {
    val p = LocalCheckFirstPalette.current
    HorizontalDivider(
        modifier = Modifier.padding(start = CfGroup.dividerIndent, end = CfGroup.rowPaddingH),
        color = p.borderLine.copy(alpha = 0.7f),
        thickness = 1.dp,
    )
}

/** Standard icon tile used at the leading edge of grouped rows. */
@Composable
fun CfIconTile(
    icon: ImageVector,
    modifier: Modifier = Modifier,
    containerColor: Color? = null,
    iconTint: Color? = null,
    size: androidx.compose.ui.unit.Dp = CfGroup.iconTile,
    iconSize: androidx.compose.ui.unit.Dp = CfGroup.iconTileIcon,
) {
    val p = LocalCheckFirstPalette.current
    Surface(
        shape = RoundedCornerShape(CfShapes.tile),
        color = containerColor ?: p.accentSoft,
        modifier = modifier.size(size),
    ) {
        Box(contentAlignment = Alignment.Center) {
            Icon(icon, contentDescription = null, tint = iconTint ?: p.accent, modifier = Modifier.size(iconSize))
        }
    }
}

/**
 * One row inside a [GroupedCard]: leading tile (or custom slot), title/subtitle,
 * optional trailing value, optional press action. Rows are rectangular — the
 * group's outer radius provides the rounding (fintech grouped pattern).
 */
@Composable
fun ListRow(
    modifier: Modifier = Modifier,
    icon: ImageVector? = null,
    iconContainerColor: Color? = null,
    iconTint: Color? = null,
    title: String,
    subtitle: String? = null,
    titleColor: Color? = null,
    titleTextDecoration: androidx.compose.ui.text.style.TextDecoration? = null,
    // Declutter defaults: rows never wrap into walls of text. Callers that
    // truly need 2 lines (settings descriptions) pass subtitleMaxLines = 2.
    titleMaxLines: Int = 1,
    subtitleMaxLines: Int = 1,
    trailing: (@Composable () -> Unit)? = null,
    onClick: (() -> Unit)? = null,
    leading: (@Composable () -> Unit)? = null,
) {
    val p = LocalCheckFirstPalette.current
    val interaction = remember { MutableInteractionSource() }
    var rowMod = modifier.fillMaxWidth()
    if (onClick != null) {
        rowMod = rowMod
            .pressScale(interaction)
            .clickable(interactionSource = interaction, indication = null, onClick = onClick)
    }
    Row(
        modifier = rowMod.padding(horizontal = CfGroup.rowPaddingH, vertical = CfGroup.rowPaddingV),
        horizontalArrangement = Arrangement.spacedBy(12.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        when {
            leading != null -> leading()
            icon != null -> CfIconTile(icon = icon, containerColor = iconContainerColor, iconTint = iconTint)
        }
        Column(modifier = Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(2.dp)) {
            Text(
                title,
                style = MaterialTheme.typography.titleSmall,
                fontWeight = FontWeight.SemiBold,
                color = titleColor ?: p.textMain,
                textDecoration = titleTextDecoration,
                maxLines = titleMaxLines,
                overflow = androidx.compose.ui.text.style.TextOverflow.Ellipsis,
            )
            if (!subtitle.isNullOrBlank()) {
                Text(
                    subtitle,
                    style = MaterialTheme.typography.bodySmall,
                    color = p.textMuted,
                    maxLines = subtitleMaxLines,
                    overflow = androidx.compose.ui.text.style.TextOverflow.Ellipsis,
                )
            }
        }
        trailing?.invoke()
    }
}

/** Dashboard hero block: eyebrow label + big metric + optional sub-caption. */
@Composable
fun HeroMetric(
    label: String,
    value: String,
    modifier: Modifier = Modifier,
    subCaption: String? = null,
    valueColor: Color? = null,
    trailing: (@Composable () -> Unit)? = null,
) {
    val p = LocalCheckFirstPalette.current
    Column(modifier = modifier, verticalArrangement = Arrangement.spacedBy(CfHero.gapAfterLabel)) {
        Row(
            modifier = Modifier.fillMaxWidth(),
            horizontalArrangement = Arrangement.SpaceBetween,
            verticalAlignment = Alignment.CenterVertically,
        ) {
            Text(
                label.uppercase(),
                style = MaterialTheme.typography.labelSmall,
                fontWeight = FontWeight.Bold,
                letterSpacing = 1.sp,
                color = p.textMuted,
            )
            trailing?.invoke()
        }
        Text(
            value,
            fontFamily = JakartaDisplayFont,
            fontSize = CfHero.metricSizeSp.sp,
            lineHeight = (CfHero.metricSizeSp + 4).sp,
            fontWeight = FontWeight.ExtraBold,
            color = valueColor ?: p.textMain,
        )
        if (!subCaption.isNullOrBlank()) {
            Text(subCaption, style = MaterialTheme.typography.bodySmall, color = p.textMuted)
        }
    }
}

/** Mono tabular money/amount text — the fintech number treatment. */
@Composable
fun MoneyText(
    text: String,
    modifier: Modifier = Modifier,
    fontSize: Int = 15,
    bold: Boolean = true,
    color: Color? = null,
    maxLines: Int = 1,
) {
    val p = LocalCheckFirstPalette.current
    Text(
        text = text,
        modifier = modifier,
        fontFamily = app.checkfirst.shield.ui.theme.CheckFirstMonoFont,
        fontSize = fontSize.sp,
        lineHeight = (fontSize + 3).sp,
        fontWeight = if (bold) FontWeight.Bold else FontWeight.Medium,
        color = color ?: p.textMain,
        maxLines = maxLines,
    )
}

/** Standard rounded text field bound to the palette (fields stay consistent everywhere). */
@Composable
fun CfTextField(
    value: String,
    onValueChange: (String) -> Unit,
    modifier: Modifier = Modifier,
    label: (@Composable () -> Unit)? = null,
    placeholder: (@Composable () -> Unit)? = null,
    leadingIcon: (@Composable () -> Unit)? = null,
    trailingIcon: (@Composable () -> Unit)? = null,
    singleLine: Boolean = true,
    minLines: Int = 1,
    maxLines: Int = if (singleLine) 1 else Int.MAX_VALUE,
    enabled: Boolean = true,
    isError: Boolean = false,
    keyboardOptions: androidx.compose.foundation.text.KeyboardOptions = androidx.compose.foundation.text.KeyboardOptions.Default,
    keyboardActions: androidx.compose.foundation.text.KeyboardActions = androidx.compose.foundation.text.KeyboardActions.Default,
    visualTransformation: androidx.compose.ui.text.input.VisualTransformation = androidx.compose.ui.text.input.VisualTransformation.None,
) {
    val p = LocalCheckFirstPalette.current
    OutlinedTextField(
        value = value,
        onValueChange = onValueChange,
        modifier = modifier,
        label = label,
        placeholder = placeholder,
        leadingIcon = leadingIcon,
        trailingIcon = trailingIcon,
        enabled = enabled,
        isError = isError,
        singleLine = singleLine,
        minLines = minLines,
        maxLines = maxLines,
        keyboardOptions = keyboardOptions,
        keyboardActions = keyboardActions,
        visualTransformation = visualTransformation,
        shape = RoundedCornerShape(CfShapes.field),
        colors = OutlinedTextFieldDefaults.colors(
            focusedContainerColor = p.card,
            unfocusedContainerColor = p.card,
            disabledContainerColor = p.subtle,
            errorContainerColor = p.card,
            focusedBorderColor = p.accent,
            unfocusedBorderColor = p.borderLine,
            disabledBorderColor = p.borderLine,
            errorBorderColor = p.dangerFg,
            cursorColor = p.accent,
            focusedTextColor = p.textMain,
            unfocusedTextColor = p.textMain,
            disabledTextColor = p.textMuted,
            errorTextColor = p.textMain,
            focusedLabelColor = p.accent,
            unfocusedLabelColor = p.textMuted,
            focusedPlaceholderColor = p.textMuted,
            unfocusedPlaceholderColor = p.textMuted,
        ),
    )
}

/**
 * Palette-themed switch. Bare Material `Switch()` falls back to default
 * scheme colors — on light themes the OFF track/thumb washed out to
 * near-white on white (user screenshot). Always use this instead.
 * ON = accent track + accentInk thumb; OFF = subtle track + textMuted thumb.
 */
@Composable
fun CfSwitch(
    checked: Boolean,
    onCheckedChange: (Boolean) -> Unit,
    modifier: Modifier = Modifier,
    enabled: Boolean = true,
) {
    val p = LocalCheckFirstPalette.current
    androidx.compose.material3.Switch(
        checked = checked,
        onCheckedChange = onCheckedChange,
        modifier = modifier,
        enabled = enabled,
        colors = androidx.compose.material3.SwitchDefaults.colors(
            checkedThumbColor = p.accentInk,
            checkedTrackColor = p.accent,
            checkedBorderColor = p.accent,
            uncheckedThumbColor = p.card,
            uncheckedTrackColor = p.subtle,
            uncheckedBorderColor = p.borderLine,
            disabledCheckedThumbColor = p.accentInk.copy(alpha = 0.6f),
            disabledCheckedTrackColor = p.accent.copy(alpha = 0.6f),
            disabledUncheckedThumbColor = p.card.copy(alpha = 0.7f),
            disabledUncheckedTrackColor = p.subtle.copy(alpha = 0.7f),
            disabledUncheckedBorderColor = p.borderLine.copy(alpha = 0.7f),
        ),
    )
}

/** Small pill chip with optional leading icon — filters, tags, status shortcuts. */
@Composable
fun CfChip(
    label: String,
    modifier: Modifier = Modifier,
    selected: Boolean = false,
    icon: ImageVector? = null,
    selectedContainerColor: Color? = null,
    selectedContentColor: Color? = null,
    onClick: (() -> Unit)? = null,
) {
    val p = LocalCheckFirstPalette.current
    var mod = modifier
    if (onClick != null) {
        mod = mod.clickable(onClick = onClick)
    }
    val selectedBg = selectedContainerColor ?: p.accent
    val selectedFg = selectedContentColor ?: p.accentInk
    Surface(
        shape = RoundedCornerShape(CfShapes.chip),
        color = if (selected) selectedBg else p.subtle,
        border = if (selected) null else BorderStroke(1.dp, p.borderLine),
        modifier = mod,
    ) {
        Row(
            modifier = Modifier.padding(horizontal = 12.dp, vertical = 7.dp),
            horizontalArrangement = Arrangement.spacedBy(6.dp),
            verticalAlignment = Alignment.CenterVertically,
        ) {
            if (icon != null) {
                Icon(icon, contentDescription = null, modifier = Modifier.size(14.dp), tint = if (selected) selectedFg else p.textMuted)
            }
            Text(
                label,
                style = MaterialTheme.typography.labelMedium,
                fontWeight = if (selected) FontWeight.Bold else FontWeight.Medium,
                color = if (selected) selectedFg else p.textMain,
            )
        }
    }
}


/**
 * Re-provides the *current* palette + a palette-derived Material color scheme
 * inside popup windows (ModalBottomSheet / Dialog / AlertDialog).
 *
 * Why: popup content composes in a separate window hierarchy. It inherits our
 * CompositionLocal only through the call site, and Material defaults inside
 * the popup (scrim, drag handle, contained-button ripples/fills) resolve from
 * `MaterialTheme.colorScheme` — which, without this wrap, is whatever the
 * popup window captured (stale or default). Wrapping makes every sheet/dialog
 * track the live theme, including during theme-picker live preview.
 * `remember(p)` keeps the scheme stable per palette.
 */
@Composable
fun ThemedSurface(content: @Composable () -> Unit) {
    val p = LocalCheckFirstPalette.current
    val scheme = remember(p) {
        if (p.isDark) {
            androidx.compose.material3.darkColorScheme(
                primary = p.accent, onPrimary = p.accentInk,
                primaryContainer = p.accentSoft, onPrimaryContainer = p.accent,
                secondary = p.accent, onSecondary = p.accentInk,
                secondaryContainer = p.subtle, onSecondaryContainer = p.textMain,
                tertiary = p.safeFg, onTertiary = p.canvas,
                tertiaryContainer = p.safeBg, onTertiaryContainer = p.safeFg,
                background = p.canvas, onBackground = p.textMain,
                surface = p.card, onSurface = p.textMain,
                surfaceVariant = p.subtle, onSurfaceVariant = p.textMuted,
                surfaceContainerLowest = p.canvas, surfaceContainerLow = p.nav,
                surfaceContainer = p.card, surfaceContainerHigh = p.subtle,
                surfaceContainerHighest = p.subtle,
                surfaceDim = p.canvas, surfaceBright = p.card,
                outline = p.borderLine, outlineVariant = p.borderLine,
                error = p.dangerFg, onError = p.accentInk,
                errorContainer = p.dangerBg, onErrorContainer = p.dangerFg,
            )
        } else {
            androidx.compose.material3.lightColorScheme(
                primary = p.accent, onPrimary = p.accentInk,
                primaryContainer = p.accentSoft, onPrimaryContainer = p.accent,
                secondary = p.accent, onSecondary = p.accentInk,
                secondaryContainer = p.subtle, onSecondaryContainer = p.textMain,
                tertiary = p.safeFg, onTertiary = p.canvas,
                tertiaryContainer = p.safeBg, onTertiaryContainer = p.safeFg,
                background = p.canvas, onBackground = p.textMain,
                surface = p.card, onSurface = p.textMain,
                surfaceVariant = p.subtle, onSurfaceVariant = p.textMuted,
                surfaceContainerLowest = p.card, surfaceContainerLow = p.nav,
                surfaceContainer = p.card, surfaceContainerHigh = p.subtle,
                surfaceContainerHighest = p.subtle,
                surfaceDim = p.canvas, surfaceBright = p.card,
                outline = p.borderLine, outlineVariant = p.borderLine,
                error = p.dangerFg, onError = p.accentInk,
                errorContainer = p.dangerBg, onErrorContainer = p.dangerFg,
            )
        }
    }
    androidx.compose.runtime.CompositionLocalProvider(
        LocalCheckFirstPalette provides p,
    ) {
        MaterialTheme(colorScheme = scheme) { content() }
    }
}

/**
 * Unified bottom-sheet chrome: palette card surface, consistent radius/padding,
 * optional title + trailing action, vertically scrolling content column.
 * Sheets keep their own state/logic — this only standardizes presentation.
 */
@OptIn(androidx.compose.material3.ExperimentalMaterial3Api::class)
@Composable
fun SheetScaffold(
    onDismiss: () -> Unit,
    modifier: Modifier = Modifier,
    title: String? = null,
    subtitle: String? = null,
    trailing: (@Composable () -> Unit)? = null,
    sheetState: androidx.compose.material3.SheetState? = null,
    contentPadding: PaddingValues = PaddingValues(horizontal = 20.dp, vertical = 4.dp),
    bottomPadding: androidx.compose.ui.unit.Dp = 28.dp,
    content: @Composable androidx.compose.foundation.layout.ColumnScope.() -> Unit,
) {
    val p = LocalCheckFirstPalette.current
    val effectiveSheetState = sheetState ?: rememberModalBottomSheetState(skipPartiallyExpanded = true)
    ModalBottomSheet(
        onDismissRequest = onDismiss,
        sheetState = effectiveSheetState,
        containerColor = p.card,
        shape = RoundedCornerShape(topStart = CfShapes.sheet, topEnd = CfShapes.sheet),
        modifier = modifier,
    ) {
        // The scaffold owns the only vertical scroll. Content must render plain
        // rows/Columns only — NEVER a LazyColumn (measured with infinite height
        // inside a scrollable Column = IllegalStateException on open). Long
        // content may add its own heightIn-capped inner scroll, which is finite.
        // ThemedSurface: sheet window must track the LIVE palette/scheme
        // (incl. theme-picker preview), not the popup-captured defaults.
        ThemedSurface {
        Column(
            modifier = Modifier
                .fillMaxWidth()
                .verticalScroll(rememberScrollState())
                .imePadding()
                .padding(contentPadding)
                .padding(bottom = bottomPadding),
            verticalArrangement = Arrangement.spacedBy(12.dp),
        ) {
            if (!title.isNullOrBlank()) {
                Row(
                    modifier = Modifier.fillMaxWidth(),
                    horizontalArrangement = Arrangement.SpaceBetween,
                    verticalAlignment = Alignment.Top,
                ) {
                    Column(modifier = Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(2.dp)) {
                        Text(title, style = MaterialTheme.typography.titleLarge, color = p.textMain)
                        if (!subtitle.isNullOrBlank()) {
                            Text(subtitle, style = MaterialTheme.typography.bodySmall, color = p.textMuted)
                        }
                    }
                    trailing?.invoke()
                }
            }
            content()
        }
        }
    }
}

