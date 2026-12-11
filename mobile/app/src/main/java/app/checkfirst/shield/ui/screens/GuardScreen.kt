package app.checkfirst.shield.ui.screens

import android.app.Activity
import androidx.compose.animation.core.animateFloatAsState
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.imePadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.rounded.Add
import androidx.compose.material.icons.rounded.Bolt
import androidx.compose.material.icons.rounded.CameraAlt
import androidx.compose.material.icons.rounded.CheckCircle
import androidx.compose.material.icons.rounded.ChevronRight
import androidx.compose.material.icons.rounded.Close
import androidx.compose.material.icons.rounded.FileOpen
import androidx.compose.material.icons.rounded.NotificationsActive
import androidx.compose.material.icons.rounded.PhonelinkLock
import androidx.compose.material.icons.rounded.PrivacyTip
import androidx.compose.material.icons.rounded.RadioButtonUnchecked
import androidx.compose.material.icons.rounded.Refresh
import androidx.compose.material.icons.rounded.Shield
import androidx.compose.material.icons.rounded.VerifiedUser
import androidx.compose.material.icons.rounded.Wifi
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.FilterChip
import androidx.compose.material3.FilterChipDefaults
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.LinearProgressIndicator
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.ModalBottomSheet
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Surface
import androidx.compose.material3.Switch
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.material3.rememberModalBottomSheetState
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import app.checkfirst.shield.core.engines.ThreatSeedList
import app.checkfirst.shield.core.engines.TrustRuleKind
import app.checkfirst.shield.core.engines.UserTrustList
import app.checkfirst.shield.native.MediaAndApkBridge
import app.checkfirst.shield.native.NativeUrlFastGuard
import app.checkfirst.shield.ui.components.CheckFirstCard
import app.checkfirst.shield.ui.components.ExpressiveScallopBadge
import app.checkfirst.shield.ui.state.CheckFirstUiState
import app.checkfirst.shield.ui.theme.CheckFirstMonoFont
import app.checkfirst.shield.ui.theme.JakartaDisplayFont
import app.checkfirst.shield.ui.theme.LocalCheckFirstPalette

@Composable
fun GuardScreen(
    ui: CheckFirstUiState,
    onOpenPermissions: () -> Unit,
    onToggleDnsVpn: (Boolean) -> Unit,
    onToggleFlag: (String, Boolean, String) -> Unit,
    onToggleAutoFile: (Boolean) -> Unit,
    onSweepScreenshots: () -> Unit,
    onPickApk: () -> Unit,
    onAddTrustRule: (String, TrustRuleKind, ((Boolean) -> Unit)?) -> Unit,
    onRemoveTrustRule: (String, TrustRuleKind) -> Unit,
    onSaveFeedUrl: (String) -> Unit,
) {
    val context = LocalContext.current
    val p = LocalCheckFirstPalette.current
    val native = ui.nativeShield
    val trust = ui.snapshot?.trustLists ?: app.checkfirst.shield.core.domain.UserTrustLists()
    val effectiveBlocked = remember(trust) { UserTrustList.getEffectiveBlockedDomains(ThreatSeedList.SEED_THREAT_DOMAINS, trust) }

    var setupDismissed by rememberSaveable { mutableStateOf(false) }
    var blocklistSheetOpen by rememberSaveable { mutableStateOf(false) }
    var ruleKind by rememberSaveable { mutableStateOf(TrustRuleKind.BLOCK) }
    var ruleInput by rememberSaveable { mutableStateOf("") }

    LazyColumn(
        modifier = Modifier.fillMaxSize(),
        contentPadding = PaddingValues(start = 16.dp, end = 16.dp, top = 12.dp, bottom = 96.dp),
        verticalArrangement = Arrangement.spacedBy(14.dp),
    ) {
        item {
            val readinessDone = if (native == null) 0 else listOf(native.isDefaultBrowserRole, native.notificationAccessGranted, native.dnsActive).count { it }
            val animatedReadiness by animateFloatAsState(targetValue = (readinessDone / 3f).coerceIn(0.15f, 1f), label = "shield_readiness")
            CheckFirstCard {
                Column(modifier = Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(12.dp)) {
                    Row(
                        modifier = Modifier.fillMaxWidth(),
                        horizontalArrangement = Arrangement.SpaceBetween,
                        verticalAlignment = Alignment.CenterVertically,
                    ) {
                        Row(
                            modifier = Modifier.weight(1f).padding(end = 8.dp),
                            horizontalArrangement = Arrangement.spacedBy(12.dp),
                            verticalAlignment = Alignment.CenterVertically,
                        ) {
                            ExpressiveScallopBadge(
                                icon = Icons.Rounded.Shield,
                                bgColor = if (readinessDone >= 2) p.safeBg else p.accentSoft,
                                iconTint = if (readinessDone >= 2) p.safeFg else p.accent,
                                sizeDp = 44,
                            )
                            Column {
                                Text(
                                    if (readinessDone == 3) "Full Shield Active" else "On-Device Shield",
                                    fontFamily = JakartaDisplayFont,
                                    fontWeight = FontWeight.Bold,
                                    fontSize = 17.sp,
                                    color = p.textMain,
                                )
                                Text("$readinessDone/3 protection layers enabled", style = MaterialTheme.typography.bodySmall, color = p.textMuted)
                            }
                        }
                        Surface(
                            modifier = Modifier.clip(RoundedCornerShape(999.dp)).clickable(onClick = onOpenPermissions),
                            color = p.subtle,
                        ) {
                            Row(modifier = Modifier.padding(horizontal = 12.dp, vertical = 7.dp), horizontalArrangement = Arrangement.spacedBy(6.dp), verticalAlignment = Alignment.CenterVertically) {
                                Icon(Icons.Rounded.VerifiedUser, contentDescription = null, tint = p.accent, modifier = Modifier.size(15.dp))
                                Text("Permissions", fontSize = 12.sp, fontWeight = FontWeight.SemiBold, color = p.textMain)
                            }
                        }
                    }
                    LinearProgressIndicator(
                        progress = { animatedReadiness },
                        modifier = Modifier.fillMaxWidth().height(7.dp).clip(RoundedCornerShape(999.dp)),
                        color = if (readinessDone >= 2) p.safeFg else p.accent,
                        trackColor = p.subtle,
                    )
                }
            }
        }

        if (!setupDismissed && native != null && !(native.isDefaultBrowserRole && native.notificationAccessGranted && native.dnsActive)) {
            val doneCount = listOf(native.isDefaultBrowserRole, native.notificationAccessGranted, native.dnsActive).count { it }
            item {
                CheckFirstCard {
                    Column(modifier = Modifier.padding(14.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                        Row(modifier = Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween, verticalAlignment = Alignment.CenterVertically) {
                            Row(horizontalArrangement = Arrangement.spacedBy(8.dp), verticalAlignment = Alignment.CenterVertically) {
                                Icon(Icons.Rounded.VerifiedUser, contentDescription = null, tint = p.accent, modifier = Modifier.size(18.dp))
                                Text("Protection Setup · $doneCount/3", fontWeight = FontWeight.Bold, fontSize = 13.sp, color = p.textMain)
                            }
                            IconButton(onClick = { setupDismissed = true }, modifier = Modifier.size(28.dp)) {
                                Icon(Icons.Rounded.Close, contentDescription = "Dismiss", tint = p.textMuted, modifier = Modifier.size(16.dp))
                            }
                        }
                        SetupStepRow("1. Set Default Link App", native.isDefaultBrowserRole) {
                            (context as? Activity)?.let { MediaAndApkBridge.openDefaultLinkHandlerSettings(it) }
                        }
                        SetupStepRow("2. Allow Alert Guard", native.notificationAccessGranted) {
                            MediaAndApkBridge.openNotificationListenerSettings(context)
                        }
                        SetupStepRow("3. Enable DNS Shield", native.dnsActive) {
                            onToggleDnsVpn(!native.dnsActive)
                        }
                    }
                }
            }
        }

        // 3-COLUMN STATUS STRIP
        item {
            CheckFirstCard {
                Row(
                    modifier = Modifier.fillMaxWidth().padding(14.dp),
                    horizontalArrangement = Arrangement.spacedBy(10.dp),
                    verticalAlignment = Alignment.CenterVertically,
                ) {
                    Column(
                        modifier = Modifier.weight(1f).clickable { blocklistSheetOpen = true },
                        verticalArrangement = Arrangement.spacedBy(4.dp),
                    ) {
                        Row(horizontalArrangement = Arrangement.spacedBy(2.dp), verticalAlignment = Alignment.CenterVertically) {
                            Text("Blocklist", fontSize = 12.sp, color = p.textMuted)
                            Icon(Icons.Rounded.ChevronRight, contentDescription = null, tint = p.textMuted, modifier = Modifier.size(14.dp))
                        }
                        Text("${maxOf(native?.verifiedFeedCount ?: 297, effectiveBlocked.size)} Sites", fontWeight = FontWeight.Bold, fontSize = 16.sp, color = p.textMain)
                        Text("● Verified", fontSize = 11.sp, color = p.safeFg, fontWeight = FontWeight.SemiBold)
                    }

                    Box(modifier = Modifier.width(1.dp).height(52.dp).background(p.borderLine))

                    val dnsActive = native?.dnsActive == true
                    Column(
                        modifier = Modifier.weight(1f).clickable { onToggleDnsVpn(!dnsActive) },
                        verticalArrangement = Arrangement.spacedBy(4.dp),
                    ) {
                        Text("DNS Shield", fontSize = 12.sp, color = p.textMuted)
                        Text(
                            if (dnsActive) "Active" else "Off",
                            fontWeight = FontWeight.Bold,
                            fontSize = 16.sp,
                            color = if (dnsActive) p.safeFg else p.textMain,
                        )
                        Text(
                            if (dnsActive) "● VPN filtering" else "Tap to enable",
                            fontSize = 11.sp,
                            color = if (dnsActive) p.safeFg else p.accent,
                            fontWeight = FontWeight.SemiBold,
                        )
                    }

                    Box(modifier = Modifier.width(1.dp).height(52.dp).background(p.borderLine))

                    Column(
                        modifier = Modifier.weight(0.9f).clickable(onClick = onOpenPermissions),
                        verticalArrangement = Arrangement.spacedBy(4.dp),
                    ) {
                        Text("Smart AI", fontSize = 12.sp, color = p.textMuted)
                        Text("100%", fontWeight = FontWeight.Bold, fontSize = 16.sp, color = p.accent)
                        Text("On-device", fontSize = 11.sp, color = p.textMuted)
                    }
                }
            }
        }

        item { Text("SHIELD & ALERTS", fontSize = 11.sp, fontWeight = FontWeight.Bold, color = p.textMuted, modifier = Modifier.padding(horizontal = 4.dp)) }

        item {
            CheckFirstCard {
                Column {
                    GuardToggleRow(
                        icon = Icons.Rounded.Wifi,
                        title = "DNS Scam Blocker",
                        subtitle = "Blocks scam sites on-device via local loopback VPN",
                        checked = native?.dnsActive == true,
                        onCheckedChange = onToggleDnsVpn,
                    )
                    HorizontalDivider(color = p.borderLine)
                    GuardToggleRow(
                        icon = Icons.Rounded.PhonelinkLock,
                        title = "Safe-Link Relay",
                        subtitle = "Checks tapped links before opening a browser",
                        checked = native?.silentPassEnabled ?: true,
                        onCheckedChange = { onToggleFlag(NativeUrlFastGuard.KEY_SILENT_PASS, it, if (it) "Safe-Link Relay On" else "Safe-Link Relay Off") },
                        actionLabel = "Set Default Link App",
                        onActionClick = { (context as? Activity)?.let { MediaAndApkBridge.openDefaultLinkHandlerSettings(it) } },
                    )
                    HorizontalDivider(color = p.borderLine)
                    GuardToggleRow(
                        icon = Icons.Rounded.NotificationsActive,
                        title = "Notification Guard",
                        subtitle = "Screens WhatsApp/SMS alerts privately in RAM",
                        checked = native?.notifScannerEnabled ?: false,
                        onCheckedChange = { onToggleFlag(NativeUrlFastGuard.KEY_NOTIF_SCANNER, it, if (it) "Notification Guard On" else "Notification Guard Off") },
                        actionLabel = "Allow Notification Access",
                        onActionClick = { MediaAndApkBridge.openNotificationListenerSettings(context) },
                    )
                    HorizontalDivider(color = p.borderLine)
                    GuardToggleRow(
                        icon = Icons.Rounded.CameraAlt,
                        title = "Screenshot Auto-Scan",
                        subtitle = "Extracts bills & trial dates via ML Kit OCR",
                        checked = native?.screenshotWatcherEnabled ?: false,
                        onCheckedChange = { onToggleFlag(NativeUrlFastGuard.KEY_SCREENSHOT_WATCHER, it, if (it) "Screenshot Auto-Scan On" else "Screenshot Auto-Scan Off") },
                        actionLabel = "Scan Screenshots Now",
                        onActionClick = onSweepScreenshots,
                    )
                }
            }
        }

        item { Text("PRIVACY & VAULT", fontSize = 11.sp, fontWeight = FontWeight.Bold, color = p.textMuted, modifier = Modifier.padding(horizontal = 4.dp)) }

        item {
            CheckFirstCard {
                Column {
                    GuardToggleRow(
                        icon = Icons.Rounded.Bolt,
                        title = "Auto-Save Bills & Dates",
                        subtitle = "Files scanned receipts & trials into Vault",
                        checked = ui.snapshot?.preferences?.autoFileEnabled ?: true,
                        onCheckedChange = onToggleAutoFile,
                    )
                    HorizontalDivider(color = p.borderLine)
                    GuardToggleRow(
                        icon = Icons.Rounded.PrivacyTip,
                        title = "Screen Privacy Lock",
                        subtitle = "Hides CheckFirst screen preview in Android recents",
                        checked = native?.flagSecureEnabled ?: true,
                        onCheckedChange = { onToggleFlag(NativeUrlFastGuard.KEY_FLAG_SECURE, it, if (it) "Screen Privacy Lock On" else "Screen Privacy Lock Off") },
                    )
                }
            }
        }

        item { Text("RULES & TOOLS", fontSize = 11.sp, fontWeight = FontWeight.Bold, color = p.textMuted, modifier = Modifier.padding(horizontal = 4.dp)) }

        item {
            CheckFirstCard {
                Column(modifier = Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
                    Row(modifier = Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween, verticalAlignment = Alignment.CenterVertically) {
                        Text("My Allow & Block Rules", style = MaterialTheme.typography.titleMedium, color = p.textMain)
                        Surface(
                            modifier = Modifier.clip(RoundedCornerShape(999.dp)).clickable { blocklistSheetOpen = true },
                            color = p.accentSoft,
                        ) {
                            Text(
                                "View All (${trust.blocklist.size + trust.allowlist.size}) >",
                                color = p.accent,
                                fontSize = 12.sp,
                                fontWeight = FontWeight.SemiBold,
                                modifier = Modifier.padding(horizontal = 10.dp, vertical = 5.dp),
                            )
                        }
                    }
                    Row(modifier = Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                        FilterChip(
                            selected = ruleKind == TrustRuleKind.BLOCK,
                            onClick = { ruleKind = TrustRuleKind.BLOCK },
                            modifier = Modifier.weight(1f),
                            shape = RoundedCornerShape(12.dp),
                            label = { Text("Block Site / UPI", fontSize = 12.sp) },
                            colors = FilterChipDefaults.filterChipColors(
                                selectedContainerColor = p.dangerBg,
                                selectedLabelColor = p.dangerFg,
                            ),
                        )
                        FilterChip(
                            selected = ruleKind == TrustRuleKind.ALLOW,
                            onClick = { ruleKind = TrustRuleKind.ALLOW },
                            modifier = Modifier.weight(1f),
                            shape = RoundedCornerShape(12.dp),
                            label = { Text("Trust Safe", fontSize = 12.sp) },
                            colors = FilterChipDefaults.filterChipColors(
                                selectedContainerColor = p.safeBg,
                                selectedLabelColor = p.safeFg,
                            ),
                        )
                    }
                    Row(horizontalArrangement = Arrangement.spacedBy(8.dp), verticalAlignment = Alignment.CenterVertically) {
                        OutlinedTextField(
                            value = ruleInput,
                            onValueChange = { ruleInput = it },
                            placeholder = { Text("scam-site.xyz or name@ybl", fontSize = 13.sp) },
                            modifier = Modifier.weight(1f),
                            singleLine = true,
                        )
                        Button(
                            onClick = {
                                onAddTrustRule(ruleInput, ruleKind) { ok -> if (ok) ruleInput = "" }
                            },
                            colors = ButtonDefaults.buttonColors(containerColor = p.accent, contentColor = p.accentInk),
                        ) { Text("Add") }
                    }
                }
            }
        }

        item {
            CheckFirstCard(onClick = onPickApk) {
                Row(modifier = Modifier.fillMaxWidth().padding(16.dp), horizontalArrangement = Arrangement.SpaceBetween, verticalAlignment = Alignment.CenterVertically) {
                    Row(horizontalArrangement = Arrangement.spacedBy(12.dp), verticalAlignment = Alignment.CenterVertically) {
                        Surface(shape = RoundedCornerShape(12.dp), color = p.dangerBg, modifier = Modifier.size(40.dp)) {
                            Box(contentAlignment = Alignment.Center) {
                                Icon(Icons.Rounded.FileOpen, contentDescription = null, tint = p.dangerFg, modifier = Modifier.size(20.dp))
                            }
                        }
                        Column {
                            Text("APK Safety Inspector", style = MaterialTheme.typography.titleMedium, color = p.textMain)
                            Text("Checks .APK permissions & signing cert locally", fontSize = 12.sp, color = p.textMuted)
                        }
                    }
                    Icon(Icons.Rounded.ChevronRight, contentDescription = null, tint = p.textMuted)
                }
            }
        }
    }

    if (blocklistSheetOpen) {
        GuardBlocklistSheet(
            allowlist = trust.allowlist,
            blocklist = trust.blocklist,
            currentFeedUrl = native?.feedUrl.orEmpty(),
            onDismiss = { blocklistSheetOpen = false },
            onAddRule = onAddTrustRule,
            onRemoveRule = onRemoveTrustRule,
            onSaveFeedUrl = onSaveFeedUrl,
        )
    }
}

@Composable
private fun SetupStepRow(label: String, done: Boolean, onClick: () -> Unit) {
    val p = LocalCheckFirstPalette.current
    Surface(
        modifier = Modifier.fillMaxWidth().clip(RoundedCornerShape(12.dp)).clickable(onClick = onClick),
        shape = RoundedCornerShape(12.dp),
        color = p.subtle,
    ) {
        Row(modifier = Modifier.padding(horizontal = 12.dp, vertical = 10.dp), horizontalArrangement = Arrangement.SpaceBetween, verticalAlignment = Alignment.CenterVertically) {
            Row(horizontalArrangement = Arrangement.spacedBy(8.dp), verticalAlignment = Alignment.CenterVertically) {
                Icon(
                    if (done) Icons.Rounded.CheckCircle else Icons.Rounded.RadioButtonUnchecked,
                    contentDescription = null,
                    tint = if (done) p.safeFg else p.textMuted,
                    modifier = Modifier.size(18.dp),
                )
                Text(label, fontSize = 13.sp, fontWeight = FontWeight.Medium, color = p.textMain)
            }
            Icon(Icons.Rounded.ChevronRight, contentDescription = null, tint = p.textMuted, modifier = Modifier.size(18.dp))
        }
    }
}

@Composable
private fun GuardToggleRow(
    icon: ImageVector,
    title: String,
    subtitle: String,
    checked: Boolean,
    onCheckedChange: (Boolean) -> Unit,
    actionLabel: String? = null,
    onActionClick: (() -> Unit)? = null,
) {
    val p = LocalCheckFirstPalette.current
    Column(modifier = Modifier.fillMaxWidth().padding(14.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
        Row(modifier = Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(12.dp), verticalAlignment = Alignment.CenterVertically) {
            Surface(shape = RoundedCornerShape(12.dp), color = p.accentSoft, modifier = Modifier.size(38.dp)) {
                Box(contentAlignment = Alignment.Center) {
                    Icon(icon, contentDescription = null, tint = p.accent, modifier = Modifier.size(20.dp))
                }
            }
            Column(modifier = Modifier.weight(1f)) {
                Text(title, style = MaterialTheme.typography.titleMedium, fontSize = 15.sp, color = p.textMain)
                Text(subtitle, fontSize = 12.sp, color = p.textMuted)
            }
            Switch(checked = checked, onCheckedChange = onCheckedChange)
        }
        if (actionLabel != null && onActionClick != null) {
            Surface(
                modifier = Modifier.fillMaxWidth().clip(RoundedCornerShape(12.dp)).clickable(onClick = onActionClick),
                shape = RoundedCornerShape(12.dp),
                color = p.subtle,
            ) {
                Row(modifier = Modifier.padding(horizontal = 12.dp, vertical = 10.dp), horizontalArrangement = Arrangement.SpaceBetween, verticalAlignment = Alignment.CenterVertically) {
                    Text(actionLabel, fontSize = 13.sp, fontWeight = FontWeight.Medium, color = p.textMain)
                    Icon(Icons.Rounded.ChevronRight, contentDescription = null, tint = p.textMuted, modifier = Modifier.size(18.dp))
                }
            }
        }
    }
}

@OptIn(ExperimentalMaterial3Api::class)
@Composable
private fun GuardBlocklistSheet(
    allowlist: List<String>,
    blocklist: List<String>,
    currentFeedUrl: String,
    onDismiss: () -> Unit,
    onAddRule: (String, TrustRuleKind, ((Boolean) -> Unit)?) -> Unit,
    onRemoveRule: (String, TrustRuleKind) -> Unit,
    onSaveFeedUrl: (String) -> Unit,
) {
    val p = LocalCheckFirstPalette.current
    val sheetState = rememberModalBottomSheetState(skipPartiallyExpanded = true)
    var input by remember { mutableStateOf("") }
    var kind by remember { mutableStateOf(TrustRuleKind.BLOCK) }
    var feedUrl by remember(currentFeedUrl) { mutableStateOf(currentFeedUrl) }
    val allowSet = remember(allowlist) { allowlist.toSet() }

    ModalBottomSheet(onDismissRequest = onDismiss, sheetState = sheetState, containerColor = p.card) {
        LazyColumn(
            modifier = Modifier.fillMaxWidth().imePadding().padding(horizontal = 20.dp),
            contentPadding = PaddingValues(bottom = 32.dp),
            verticalArrangement = Arrangement.spacedBy(12.dp),
        ) {
            item {
                Text("Guard Blocklist & Rules", style = MaterialTheme.typography.titleLarge, color = p.textMain)
                Text("${ThreatSeedList.SEED_THREAT_DOMAINS.size} built-in scam seeds · ${blocklist.size} custom blocked · ${allowlist.size} trusted", fontSize = 12.sp, color = p.textMuted)
            }

            item {
                Row(horizontalArrangement = Arrangement.spacedBy(8.dp), verticalAlignment = Alignment.CenterVertically) {
                    OutlinedTextField(value = input, onValueChange = { input = it }, label = { Text("Domain or UPI ID") }, modifier = Modifier.weight(1f), singleLine = true)
                    TextButton(onClick = { kind = if (kind == TrustRuleKind.BLOCK) TrustRuleKind.ALLOW else TrustRuleKind.BLOCK }) {
                        Text(if (kind == TrustRuleKind.BLOCK) "Block" else "Trust", fontWeight = FontWeight.Bold, color = if (kind == TrustRuleKind.BLOCK) p.dangerFg else p.safeFg)
                    }
                    Button(
                        onClick = { onAddRule(input, kind) { ok -> if (ok) input = "" } },
                        colors = ButtonDefaults.buttonColors(containerColor = p.accent, contentColor = p.accentInk),
                    ) {
                        Icon(Icons.Rounded.Add, contentDescription = "Add rule", modifier = Modifier.size(18.dp))
                    }
                }
            }

            if (blocklist.isNotEmpty() || allowlist.isNotEmpty()) {
                item { Text("Your Custom Rules", style = MaterialTheme.typography.labelMedium, color = p.textMuted) }
                items(blocklist, key = { "block_$it" }) { d ->
                    Row(modifier = Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween, verticalAlignment = Alignment.CenterVertically) {
                        Text("Block: $d", fontFamily = CheckFirstMonoFont, fontSize = 13.sp, color = p.dangerFg, maxLines = 1, overflow = TextOverflow.Ellipsis, modifier = Modifier.weight(1f))
                        TextButton(onClick = { onRemoveRule(d, TrustRuleKind.BLOCK) }) { Text("Remove") }
                    }
                }
                items(allowlist, key = { "allow_$it" }) { d ->
                    Row(modifier = Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween, verticalAlignment = Alignment.CenterVertically) {
                        Text("Trust: $d", fontFamily = CheckFirstMonoFont, fontSize = 13.sp, color = p.safeFg, maxLines = 1, overflow = TextOverflow.Ellipsis, modifier = Modifier.weight(1f))
                        TextButton(onClick = { onRemoveRule(d, TrustRuleKind.ALLOW) }) { Text("Remove") }
                    }
                }
            }

            item {
                Row(horizontalArrangement = Arrangement.spacedBy(8.dp), verticalAlignment = Alignment.CenterVertically) {
                    OutlinedTextField(value = feedUrl, onValueChange = { feedUrl = it }, label = { Text("Signed HTTPS Feed URL (optional)") }, modifier = Modifier.weight(1f), singleLine = true)
                    OutlinedButton(onClick = { onSaveFeedUrl(feedUrl) }) {
                        Icon(Icons.Rounded.Refresh, contentDescription = "Save and sync threat feed", modifier = Modifier.size(16.dp))
                    }
                }
            }

            item { Text("Built-in Scam Seeds (${ThreatSeedList.SEED_THREAT_DOMAINS.size})", style = MaterialTheme.typography.labelMedium, color = p.textMuted) }

            items(ThreatSeedList.SEED_THREAT_DOMAINS, key = { "seed_$it" }) { dom ->
                val trusted = dom in allowSet
                Row(modifier = Modifier.fillMaxWidth().padding(vertical = 4.dp), horizontalArrangement = Arrangement.SpaceBetween, verticalAlignment = Alignment.CenterVertically) {
                    Text(dom, fontFamily = CheckFirstMonoFont, fontSize = 13.sp, color = p.textMain, maxLines = 1, overflow = TextOverflow.Ellipsis, modifier = Modifier.weight(1f))
                    TextButton(onClick = {
                        if (trusted) onRemoveRule(dom, TrustRuleKind.ALLOW) else onAddRule(dom, TrustRuleKind.ALLOW, null)
                    }) {
                        Text(if (trusted) "Trusted" else "Unblock", color = if (trusted) p.safeFg else p.textMuted, fontSize = 12.sp)
                    }
                }
            }
        }
    }
}
