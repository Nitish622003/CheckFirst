package app.checkfirst.shield.ui.components

import android.Manifest
import android.content.pm.PackageManager
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.camera.core.CameraSelector
import androidx.camera.core.ImageAnalysis
import androidx.camera.core.Preview
import androidx.camera.lifecycle.ProcessCameraProvider
import androidx.camera.view.PreviewView
import androidx.compose.animation.animateContentSize
import androidx.compose.animation.core.animateFloatAsState
import androidx.compose.animation.core.tween
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.Canvas
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.systemBarsPadding
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.pager.HorizontalPager
import androidx.compose.foundation.pager.rememberPagerState
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.Outline
import androidx.compose.ui.graphics.Shape
import androidx.compose.ui.graphics.asComposePath
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.unit.Density
import androidx.compose.ui.unit.LayoutDirection
import androidx.graphics.shapes.CornerRounding
import androidx.graphics.shapes.RoundedPolygon
import androidx.graphics.shapes.star
import androidx.graphics.shapes.toPath
import app.checkfirst.shield.ui.theme.JakartaDisplayFont
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.filled.Backspace
import androidx.compose.material.icons.automirrored.rounded.ReceiptLong
import androidx.compose.material.icons.rounded.CheckCircle
import androidx.compose.material.icons.rounded.Close
import androidx.compose.material.icons.rounded.DeleteOutline
import androidx.compose.material.icons.rounded.Fingerprint
import androidx.compose.material.icons.rounded.Lock
import androidx.compose.material.icons.rounded.PhotoLibrary
import androidx.compose.material.icons.rounded.QrCodeScanner
import androidx.compose.material.icons.rounded.Shield
import androidx.compose.material.icons.rounded.VerifiedUser
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.FilledTonalButton
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.ModalBottomSheet
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.material3.rememberModalBottomSheetState
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.StrokeCap
import androidx.compose.foundation.layout.systemBarsPadding
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.role
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.semantics.stateDescription
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.compose.ui.viewinterop.AndroidView
import androidx.compose.ui.window.Dialog
import androidx.compose.ui.window.DialogProperties
import androidx.core.content.ContextCompat
import androidx.lifecycle.compose.LocalLifecycleOwner
import app.checkfirst.shield.core.domain.RiskLevel
import app.checkfirst.shield.native.MediaAndApkBridge
import app.checkfirst.shield.ui.theme.LocalCheckFirstPalette
import com.google.mlkit.vision.barcode.BarcodeScanning
import com.google.mlkit.vision.common.InputImage
import kotlinx.coroutines.launch
import java.util.concurrent.Executors

@Composable
fun CheckFirstCard(
    modifier: Modifier = Modifier,
    containerColor: Color? = null,
    onClick: (() -> Unit)? = null,
    content: @Composable () -> Unit,
) {
    val p = LocalCheckFirstPalette.current
    val shape = RoundedCornerShape(22.dp)
    val effectiveBorder = when {
        p.borderWidth > 0.dp -> BorderStroke(p.borderWidth, p.borderLine)
        else -> BorderStroke(0.5.dp, p.borderLine.copy(alpha = 0.55f))
    }
    Surface(
        modifier = modifier
            .fillMaxWidth()
            .animateContentSize()
            .then(if (onClick != null) Modifier.clip(shape).clickable(onClick = onClick) else Modifier),
        shape = shape,
        color = containerColor ?: p.card,
        border = effectiveBorder,
        tonalElevation = if (p.isDark) 2.dp else 0.dp,
        shadowElevation = if (!p.isDark && p.borderWidth == 0.dp) 1.dp else 0.dp,
    ) {
        content()
    }
}

private val SCALLOP_POLY by lazy {
    RoundedPolygon.star(
        numVerticesPerRadius = 8,
        radius = 1f,
        innerRadius = 0.80f,
        rounding = CornerRounding(radius = 0.22f),
    )
}

private val EXPRESSIVE_COOKIE_SHAPE: Shape = object : Shape {
    override fun createOutline(size: Size, layoutDirection: LayoutDirection, density: Density): Outline {
        val androidPath = SCALLOP_POLY.toPath()
        val matrix = android.graphics.Matrix()
        matrix.setRectToRect(
            android.graphics.RectF(-1f, -1f, 1f, 1f),
            android.graphics.RectF(0f, 0f, size.width, size.height),
            android.graphics.Matrix.ScaleToFit.CENTER,
        )
        androidPath.transform(matrix)
        return Outline.Generic(androidPath.asComposePath())
    }
}

@Composable
fun ExpressiveScallopBadge(
    icon: ImageVector,
    bgColor: Color,
    iconTint: Color,
    modifier: Modifier = Modifier,
    sizeDp: Int = 52,
) {
    Surface(
        shape = EXPRESSIVE_COOKIE_SHAPE,
        color = bgColor,
        modifier = modifier.size(sizeDp.dp),
    ) {
        Box(contentAlignment = Alignment.Center) {
            Icon(icon, contentDescription = null, tint = iconTint, modifier = Modifier.size((sizeDp * 0.48f).dp))
        }
    }
}

@Composable
fun RiskBadgePill(risk: RiskLevel, label: String = risk.label) {
    val p = LocalCheckFirstPalette.current
    val (bg, fg, border) = p.riskColors(risk)
    Surface(
        shape = RoundedCornerShape(999.dp),
        color = bg,
        border = BorderStroke(1.dp, border),
        modifier = Modifier.semantics(mergeDescendants = true) {
            stateDescription = label
            contentDescription = "Risk level: $label"
        },
    ) {
        Text(
            text = label,
            color = fg,
            style = MaterialTheme.typography.labelMedium,
            fontWeight = FontWeight.Bold,
            modifier = Modifier.padding(horizontal = 10.dp, vertical = 4.dp),
        )
    }
}

@Composable
fun RiskGaugeCanvas(score: Int, risk: RiskLevel, modifier: Modifier = Modifier) {
    val p = LocalCheckFirstPalette.current
    val (_, fg, _) = p.riskColors(risk)
    var started by remember { mutableStateOf(false) }
    LaunchedEffect(score) { started = true }
    val sweep by animateFloatAsState(
        targetValue = if (started) (score.coerceIn(0, 100) / 100f) * 360f else 0f,
        animationSpec = tween(durationMillis = 550),
        label = "riskSweep",
    )

    Box(
        modifier = modifier
            .size(96.dp)
            .semantics(mergeDescendants = true) {
                contentDescription = "Risk score $score out of 100, ${risk.label}"
            },
        contentAlignment = Alignment.Center,
    ) {
        Canvas(modifier = Modifier.fillMaxSize().padding(6.dp)) {
            drawArc(
                color = p.subtle,
                startAngle = -90f,
                sweepAngle = 360f,
                useCenter = false,
                style = Stroke(width = 18f, cap = StrokeCap.Round),
            )
            drawArc(
                color = fg,
                startAngle = -90f,
                sweepAngle = sweep,
                useCenter = false,
                style = Stroke(width = 18f, cap = StrokeCap.Round),
            )
        }
        Column(horizontalAlignment = Alignment.CenterHorizontally) {
            Text(
                text = "$score",
                fontFamily = JakartaDisplayFont,
                fontSize = 24.sp,
                fontWeight = FontWeight.ExtraBold,
                color = p.textMain,
                style = MaterialTheme.typography.displaySmall.copy(fontSize = 24.sp),
            )
            Text(text = "RISK", fontSize = 10.sp, letterSpacing = 0.8.sp, fontWeight = FontWeight.Bold, color = p.textMuted)
        }
    }
}

@Composable
fun ConfirmClearAction(
    label: String = "Clear All",
    dialogTitle: String,
    dialogMessage: String,
    onConfirm: () -> Unit,
) {
    val p = LocalCheckFirstPalette.current
    var showDialog by remember { mutableStateOf(false) }

    TextButton(onClick = { showDialog = true }, contentPadding = PaddingValues(horizontal = 8.dp, vertical = 2.dp)) {
        Icon(Icons.Rounded.DeleteOutline, contentDescription = null, modifier = Modifier.size(15.dp), tint = p.dangerFg)
        Spacer(Modifier.width(4.dp))
        Text(label, color = p.dangerFg, fontSize = 12.sp)
    }

    if (showDialog) {
        // ThemedSurface: dialog window must track the live palette/scheme.
        ThemedSurface {
        AlertDialog(
            onDismissRequest = { showDialog = false },
            containerColor = p.card,
            title = { Text(dialogTitle, color = p.textMain) },
            text = { Text(dialogMessage, color = p.textMuted) },
            confirmButton = {
                Button(
                    onClick = { showDialog = false; onConfirm() },
                    colors = ButtonDefaults.buttonColors(containerColor = p.dangerSolidBg, contentColor = p.accentInk),
                ) { Text("Clear") }
            },
            dismissButton = {
                TextButton(onClick = { showDialog = false }) { Text("Cancel", color = p.textMuted) }
            },
        )
        }
    }
}

private val ONBOARDING_SLIDES = listOf(
    Triple(
        "Check before you tap or pay",
        "Spot fake bank links, UPI collect traps, and malicious APKs in milliseconds.",
        listOf(
            "Share text, photos, or PDFs directly from WhatsApp & Files",
            "Trust or block specific websites and UPI handles anytime",
        ),
    ),
    Triple(
        "Catch bill overcharges & trial traps",
        "Audit restaurant math, decode fine print, and track cancellation cutoffs automatically.",
        listOf(
            "Split itemized bills fairly and generate 1-tap dispute drafts",
            "Save receipts, warranties, and Rx schedules into Radar & Vault",
        ),
    ),
    Triple(
        "100% private & on-device",
        "ML Kit OCR, Bayes analysis, and DNS link filtering run locally without uploading your messages.",
        listOf(
            "Hardware Keystore encryption + App PIN & Fingerprint unlock",
            "Export PBKDF2 AES-GCM backups whenever you switch phones",
        ),
    ),
)

@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun OnboardingBottomSheet(
    onDismiss: () -> Unit,
    onTrySampleScan: () -> Unit,
) {
    val p = LocalCheckFirstPalette.current
    val sheetState = rememberModalBottomSheetState(skipPartiallyExpanded = true)
    val pagerState = rememberPagerState(pageCount = { 3 })
    val scope = rememberCoroutineScope()

    SheetScaffold(
        onDismiss = onDismiss,
        sheetState = sheetState,
        bottomPadding = 24.dp,
    ) {
            Row(
                modifier = Modifier.fillMaxWidth(),
                horizontalArrangement = Arrangement.SpaceBetween,
                verticalAlignment = Alignment.CenterVertically,
            ) {
                Surface(shape = RoundedCornerShape(999.dp), color = p.accentSoft) {
                    Text(
                        text = "Step ${pagerState.currentPage + 1} of 3",
                        color = p.accent,
                        style = MaterialTheme.typography.labelMedium,
                        modifier = Modifier.padding(horizontal = 12.dp, vertical = 5.dp),
                    )
                }
                IconButton(onClick = onDismiss) {
                    Icon(Icons.Rounded.Close, contentDescription = "Skip intro", tint = p.textMuted)
                }
            }

            HorizontalPager(state = pagerState, modifier = Modifier.fillMaxWidth()) { page ->
                val (title, subtitle, bullets) = ONBOARDING_SLIDES[page]
                val icon = when (page) {
                    0 -> Icons.Rounded.VerifiedUser
                    1 -> Icons.AutoMirrored.Rounded.ReceiptLong
                    else -> Icons.Rounded.Lock
                }
                Column(verticalArrangement = Arrangement.spacedBy(12.dp)) {
                    Surface(shape = RoundedCornerShape(16.dp), color = p.accentSoft, modifier = Modifier.size(48.dp)) {
                        Box(contentAlignment = Alignment.Center) {
                            Icon(icon, contentDescription = null, tint = p.accent, modifier = Modifier.size(26.dp))
                        }
                    }
                    Text(title, style = MaterialTheme.typography.headlineSmall, color = p.textMain)
                    Text(subtitle, style = MaterialTheme.typography.bodyMedium, color = p.textMuted)
                    Surface(shape = RoundedCornerShape(16.dp), color = p.subtle) {
                        Column(modifier = Modifier.fillMaxWidth().padding(14.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                            bullets.forEach { b ->
                                Row(horizontalArrangement = Arrangement.spacedBy(8.dp), verticalAlignment = Alignment.Top) {
                                    Icon(Icons.Rounded.CheckCircle, contentDescription = null, tint = p.accent, modifier = Modifier.size(18.dp))
                                    Text(b, style = MaterialTheme.typography.bodySmall, color = p.textMain)
                                }
                            }
                        }
                    }
                }
            }

            Row(
                modifier = Modifier.fillMaxWidth(),
                horizontalArrangement = Arrangement.SpaceBetween,
                verticalAlignment = Alignment.CenterVertically,
            ) {
                Row(horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                    repeat(3) { idx ->
                        Box(
                            modifier = Modifier
                                .height(8.dp)
                                .width(if (idx == pagerState.currentPage) 22.dp else 8.dp)
                                .clip(CircleShape)
                                .background(if (idx == pagerState.currentPage) p.accent else p.subtle)
                        )
                    }
                }
                Row(horizontalArrangement = Arrangement.spacedBy(8.dp), verticalAlignment = Alignment.CenterVertically) {
                    TextButton(onClick = onDismiss) {
                        Text("Skip", color = p.textMuted)
                    }
                    if (pagerState.currentPage < 2) {
                        Button(
                            onClick = { scope.launch { pagerState.animateScrollToPage(pagerState.currentPage + 1) } },
                            colors = ButtonDefaults.buttonColors(containerColor = p.accent, contentColor = p.accentInk),
                        ) {
                            Text("Next")
                        }
                    } else {
                        Button(
                            onClick = onTrySampleScan,
                            colors = ButtonDefaults.buttonColors(containerColor = p.accent, contentColor = p.accentInk),
                        ) {
                            Text("Try Sample Scan")
                        }
                    }
                }
            }
    }
}

@Composable
fun PinLockScreen(
    biometricAvailable: Boolean,
    onPinAttempt: (String, (Boolean) -> Unit) -> Unit,
    onRequestBiometric: () -> Unit,
    lockoutRemainingMs: Long = 0L,
    attemptsLeft: Int = 5,
) {
    val p = LocalCheckFirstPalette.current
    var pin by remember { mutableStateOf("") }
    var checking by remember { mutableStateOf(false) }
    var errorMsg by remember { mutableStateOf<String?>(null) }
    val lockedOut = lockoutRemainingMs > 0L
    var tickNow by remember { mutableStateOf(System.currentTimeMillis()) }
    LaunchedEffect(lockoutRemainingMs) {
        while (lockoutRemainingMs > 0L && System.currentTimeMillis() < lockoutRemainingMs) {
            tickNow = System.currentTimeMillis()
            kotlinx.coroutines.delay(1000)
        }
        tickNow = System.currentTimeMillis()
    }
    val lockoutLabel = if (lockedOut) {
        val remainSec = ((lockoutRemainingMs - tickNow).coerceAtLeast(0L) + 999L) / 1000L
        val mins = remainSec / 60
        val secs = remainSec % 60
        if (mins > 0) "Locked · ${mins}m ${secs}s" else "Locked · ${secs}s"
    } else null

    LaunchedEffect(biometricAvailable) {
        if (biometricAvailable) onRequestBiometric()
    }

    fun submitPin(candidate: String, silentIfFour: Boolean = false) {
        if (checking || lockedOut || candidate.length < 4) return
        checking = true
        onPinAttempt(candidate) { ok ->
            checking = false
            if (ok) {
                pin = ""
                errorMsg = null
            } else if (!silentIfFour || candidate.length >= 8) {
                errorMsg = "Incorrect PIN. Try again."
                pin = ""
            }
        }
    }

    fun appendDigit(digit: String) {
        if (checking || lockedOut) return
        errorMsg = null
        if (pin.length < 8) {
            val next = pin + digit
            pin = next
            if (next.length == 4) {
                submitPin(next, silentIfFour = true)
            }
        }
    }

    Surface(modifier = Modifier.fillMaxSize(), color = p.canvas) {
        Column(
            modifier = Modifier
                .fillMaxSize()
                .systemBarsPadding()
                .verticalScroll(rememberScrollState())
                .padding(horizontal = 28.dp, vertical = 32.dp),
            horizontalAlignment = Alignment.CenterHorizontally,
            verticalArrangement = Arrangement.SpaceBetween,
        ) {
            Column(horizontalAlignment = Alignment.CenterHorizontally, verticalArrangement = Arrangement.spacedBy(10.dp)) {
                ExpressiveScallopBadge(
                    icon = Icons.Rounded.Shield,
                    bgColor = p.accentSoft,
                    iconTint = p.accent,
                    sizeDp = 72,
                )
                Text("Vault Locked", style = MaterialTheme.typography.headlineSmall, color = p.textMain)
                Text("Enter your CheckFirst PIN or use Fingerprint unlock", style = MaterialTheme.typography.bodyMedium, color = p.textMuted, textAlign = TextAlign.Center)
                Spacer(Modifier.height(10.dp))
                val dotCount = maxOf(4, pin.length)
                Row(
                    horizontalArrangement = Arrangement.spacedBy(12.dp),
                    modifier = Modifier.semantics { contentDescription = "${pin.length} digits entered" },
                ) {
                    repeat(dotCount) { idx ->
                        Box(
                            modifier = Modifier
                                .size(14.dp)
                                .clip(CircleShape)
                                .background(if (idx < pin.length) p.accent else p.subtle)
                        )
                    }
                }
                errorMsg?.let { msg ->
                    Text(msg, color = p.dangerFg, style = MaterialTheme.typography.bodySmall)
                }
                if (lockoutLabel != null) {
                    Text(lockoutLabel, color = p.dangerFg, fontWeight = FontWeight.Bold, style = MaterialTheme.typography.labelLarge)
                } else if (attemptsLeft in 1..2) {
                    Text(
                        "$attemptsLeft attempt${if (attemptsLeft == 1) "" else "s"} left before cooldown",
                        color = p.warnFg, style = MaterialTheme.typography.bodySmall,
                    )
                }
            }

            Column(verticalArrangement = Arrangement.spacedBy(12.dp), horizontalAlignment = Alignment.CenterHorizontally) {
                val rows = listOf(listOf("1", "2", "3"), listOf("4", "5", "6"), listOf("7", "8", "9"))
                rows.forEach { row ->
                    Row(horizontalArrangement = Arrangement.spacedBy(20.dp)) {
                        row.forEach { digit ->
                            KeypadCircleButton(digit, p.card, p.textMain) { appendDigit(digit) }
                        }
                    }
                }
                Row(horizontalArrangement = Arrangement.spacedBy(20.dp), verticalAlignment = Alignment.CenterVertically) {
                    if (biometricAvailable) {
                        IconButton(onClick = onRequestBiometric, modifier = Modifier.size(72.dp)) {
                            Icon(Icons.Rounded.Fingerprint, contentDescription = "Biometric unlock", tint = p.accent, modifier = Modifier.size(32.dp))
                        }
                    } else {
                        Spacer(Modifier.size(72.dp))
                    }
                    KeypadCircleButton("0", p.card, p.textMain) { appendDigit("0") }
                    IconButton(
                        onClick = {
                            if (!checking && pin.isNotEmpty()) pin = pin.dropLast(1)
                            errorMsg = null
                        },
                        modifier = Modifier.size(72.dp),
                    ) {
                        Icon(Icons.AutoMirrored.Filled.Backspace, contentDescription = "Backspace", tint = p.textMuted)
                    }
                }
                Button(
                    onClick = { submitPin(pin, silentIfFour = false) },
                    enabled = !checking && pin.length >= 4,
                    colors = ButtonDefaults.buttonColors(containerColor = p.accent, contentColor = p.accentInk),
                ) {
                    Text(if (checking) "Checking..." else "Unlock")
                }
            }
        }
    }
}

@Composable
private fun KeypadCircleButton(label: String, bg: Color, fg: Color, onClick: () -> Unit) {
    Surface(
        modifier = Modifier
            .size(72.dp)
            .clip(CircleShape)
            .semantics { role = Role.Button; contentDescription = "Digit $label" }
            .clickable(onClick = onClick),
        shape = CircleShape,
        color = bg,
    ) {
        Box(contentAlignment = Alignment.Center) {
            Text(label, fontFamily = JakartaDisplayFont, fontSize = 24.sp, fontWeight = FontWeight.SemiBold, color = fg)
        }
    }
}

@androidx.annotation.OptIn(androidx.camera.core.ExperimentalGetImage::class)
@Composable
fun QrScannerDialog(
    onDismiss: () -> Unit,
    onDecodedPayload: (String) -> Unit,
    onPickQrImage: () -> Unit,
) {
    val context = LocalContext.current
    val lifecycleOwner = LocalLifecycleOwner.current
    val p = LocalCheckFirstPalette.current
    var hasCameraPerm by remember {
        mutableStateOf(ContextCompat.checkSelfPermission(context, Manifest.permission.CAMERA) == PackageManager.PERMISSION_GRANTED)
    }
    val permLauncher = rememberLauncherForActivityResult(ActivityResultContracts.RequestPermission()) { granted ->
        hasCameraPerm = granted
    }
    LaunchedEffect(Unit) {
        if (!hasCameraPerm) permLauncher.launch(Manifest.permission.CAMERA)
    }

    Dialog(onDismissRequest = onDismiss, properties = DialogProperties(usePlatformDefaultWidth = false)) {
        // ThemedSurface: dialog window must track the live palette/scheme
        // (buttons below relied on Material defaults = unthemed).
        ThemedSurface {
        Surface(
            modifier = Modifier.fillMaxSize().padding(16.dp),
            shape = RoundedCornerShape(24.dp),
            color = p.card,
        ) {
            Column(modifier = Modifier.fillMaxSize().padding(18.dp), verticalArrangement = Arrangement.spacedBy(12.dp)) {
                Row(
                    modifier = Modifier.fillMaxWidth(),
                    horizontalArrangement = Arrangement.SpaceBetween,
                    verticalAlignment = Alignment.CenterVertically,
                ) {
                    Row(horizontalArrangement = Arrangement.spacedBy(8.dp), verticalAlignment = Alignment.CenterVertically) {
                        Icon(Icons.Rounded.QrCodeScanner, contentDescription = null, tint = p.accent)
                        Text("Safe QR Inspector", style = MaterialTheme.typography.titleMedium, color = p.textMain)
                    }
                    IconButton(onClick = onDismiss) {
                        Icon(Icons.Rounded.Close, contentDescription = "Close scanner", tint = p.textMuted)
                    }
                }

                Box(
                    modifier = Modifier.weight(1f).fillMaxWidth().clip(RoundedCornerShape(18.dp)).background(p.canvas),
                    contentAlignment = Alignment.Center,
                ) {
                    if (hasCameraPerm) {
                        val cameraExecutor = remember { Executors.newSingleThreadExecutor() }
                        val scanner = remember { BarcodeScanning.getClient() }
                        val disposed = remember { java.util.concurrent.atomic.AtomicBoolean(false) }
                        val handled = remember { java.util.concurrent.atomic.AtomicBoolean(false) }
                        var boundProvider by remember { mutableStateOf<ProcessCameraProvider?>(null) }
                        var boundAnalysis by remember { mutableStateOf<ImageAnalysis?>(null) }

                        DisposableEffect(Unit) {
                            onDispose {
                                disposed.set(true)
                                runCatching { boundAnalysis?.clearAnalyzer() }
                                runCatching { boundProvider?.unbindAll() }
                                runCatching { scanner.close() }
                                runCatching { cameraExecutor.shutdown() }
                            }
                        }
                        AndroidView(
                            modifier = Modifier.fillMaxSize(),
                            factory = { ctx ->
                                val previewView = PreviewView(ctx)
                                val cameraProviderFuture = ProcessCameraProvider.getInstance(ctx)
                                cameraProviderFuture.addListener({
                                    if (disposed.get()) return@addListener
                                    val provider = runCatching { cameraProviderFuture.get() }.getOrNull() ?: return@addListener
                                    boundProvider = provider
                                    val preview = Preview.Builder().build().also {
                                        it.surfaceProvider = previewView.surfaceProvider
                                    }
                                    val analysis = ImageAnalysis.Builder()
                                        .setBackpressureStrategy(ImageAnalysis.STRATEGY_KEEP_ONLY_LATEST)
                                        .build()
                                    boundAnalysis = analysis
                                    analysis.setAnalyzer(cameraExecutor) { imageProxy ->
                                        val mediaImage = imageProxy.image
                                        if (mediaImage != null && !handled.get() && !disposed.get()) {
                                            val input = InputImage.fromMediaImage(mediaImage, imageProxy.imageInfo.rotationDegrees)
                                            scanner.process(input)
                                                .addOnSuccessListener { list ->
                                                    val value = list.firstOrNull()
                                                        ?.let { MediaAndApkBridge.formatBarcode(it) }
                                                        ?.takeIf { it.isNotEmpty() }
                                                    if (value != null && handled.compareAndSet(false, true)) {
                                                        previewView.post { onDecodedPayload(value) }
                                                    }
                                                }
                                                .addOnCompleteListener { imageProxy.close() }
                                        } else {
                                            imageProxy.close()
                                        }
                                    }
                                    runCatching {
                                        provider.unbindAll()
                                        provider.bindToLifecycle(lifecycleOwner, CameraSelector.DEFAULT_BACK_CAMERA, preview, analysis)
                                    }
                                }, ContextCompat.getMainExecutor(ctx))
                                previewView
                            },
                        )
                    } else {
                        Column(horizontalAlignment = Alignment.CenterHorizontally, verticalArrangement = Arrangement.spacedBy(8.dp), modifier = Modifier.padding(24.dp)) {
                            Text("Camera permission needed for live QR scan.", color = p.textMain, textAlign = TextAlign.Center)
                            Button(onClick = { permLauncher.launch(Manifest.permission.CAMERA) }) {
                                Text("Enable Camera")
                            }
                        }
                    }
                }

                Row(modifier = Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                    FilledTonalButton(
                        onClick = onPickQrImage,
                        modifier = Modifier.weight(1f),
                        contentPadding = PaddingValues(vertical = 12.dp),
                    ) {
                        Icon(Icons.Rounded.PhotoLibrary, contentDescription = null, modifier = Modifier.size(18.dp))
                        Spacer(Modifier.width(6.dp))
                        Text("Pick QR Image")
                    }
                    OutlinedButton(
                        onClick = { onDecodedPayload("upi://collect?pa=refunddesk@ybl&pn=RefundSupport&tn=Verify+Refund") },
                        modifier = Modifier.weight(1f),
                        contentPadding = PaddingValues(vertical = 12.dp),
                    ) {
                        Text("Test Sample QR")
                    }
                }
            }
        }
        }
    }
}
