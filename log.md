# CheckFirst — Project Log (Persistent Context Record)

> **Purpose:** This file is the agent's durable memory for the CheckFirst project.
> The chat context window fills up / gets compacted over time, so everything learned
> about the project is recorded here. **Future agents: read this file FIRST before
> working on the project, and update it after every meaningful change** (see §19).
>
> **Created:** 2026-12-12 · **Last updated:** 2026-12-12 (verification pass + resume point appended at EOF — always read the EOF entry too)
> **Workspace:** `d:\Proj_BrainStorm` (Windows, VS Code) · **Remote:** https://github.com/Nitish622003/CheckFirst.git
>
> **⚠ Cold start (new session / cleared context):** read this whole file first, then re-verify
> HEAD/versions/keys (§20 checklist) before acting. Code is the source of truth for algorithms;
> this log is the map. User has **not yet confirmed** the §17 fix order — ask/confirm before big changes.

---

## 1. How to maintain this log

- Append a dated entry to **§19 Changelog** after each task/change (what, why, files touched, tests run, commit SHA if committed).
- Update the relevant section (§3–§18) when facts change (versions, HEADs, features ported, bugs fixed) — do not leave stale facts; correct them in place.
- Keep file paths absolute (`d:\Proj_BrainStorm\...`) in evidence notes.
- Note **decisions + rationale**, not just facts, so future work doesn't re-litigate them.

## 2. Project identity

- **Name:** CheckFirst (`app.checkfirst.shield` on Android — all builds share this ID).
- **One-liner:** Offline-first personal financial guard — scam link X-ray, bill auditor,
  fine-print/contract trap inspector, deadline (Radar) tracker, encrypted document vault.
  Protects everyday consumers **before they pay, click, sign, or install**.
- **Core constraints (non-negotiable philosophy):**
  1. **Zero paid LLM/API inference ($0).** No OpenAI/Gemini/Anthropic calls. On-device only:
     deterministic rules, integer bill math, Naive Bayes ML, optional quantized ONNX
     MiniLM embeddings (web only), OCR (Tesseract.js web / ML Kit native), Canvas/native preprocessing.
  2. **Offline-first / local-first by default.** Works with zero cloud keys. Local data in
     encrypted storage (IndexedDB on web, SQLite snapshot on Kotlin).
  3. **Free-tier optional cloud only:** Supabase (RLS) sync, Google Drive `drive.file` backup,
     Gmail `gmail.readonly` sync, Cloudflare Worker link unshortener.
  4. **Hexagonal architecture (web):** `src/core/` engines + `src/core/ports/interfaces.ts`,
     concretely wired in `src/adapters/registry.ts` (`createAppServices`).
- **Owner / git author:** Nitish Kumar Yadav <nitishkumar622003@gmail.com>, GitHub user `Nitish622003`.
- **Primary direction (user decision, stated 2026-12-12):** The user **started with the
  Capacitor build, then changed plan and switched to the pure native Kotlin Android app**
  (`mobile\`) as the main Android product. Web remains built in parallel; Capacitor is the
  earlier/legacy Android shell. Treat `mobile\` (Kotlin) as the current focus for Android work.
- **Android future (user decision, clarified 2026-12-12): KEEP BOTH builds — Kotlin primary,
  Capacitor fallback.** Do not delete `android\` (Capacitor). Rationale: Kotlin `mobile\`
  (`0.5.0-native`, Compose/native shield) is the primary Android product and gets new Android
  features first; Capacitor `android\` (`0.4.0`, WebView hosting the web build + neural/cloud)
  remains as a maintained fallback/reference. Both share `applicationId`
  `app.checkfirst.shield`, so they are successive replacements, not co-installable apps.
  Known split: web/Capacitor keep neural + cloud; Kotlin is local-only 2-layer (see §13 P1-1/P1-9
  deferred decision). Future Android work defaults to `mobile\` unless explicitly redirected.

## 3. The three builds (one app, three implementations)

### 3.1 Native Kotlin Android — `d:\Proj_BrainStorm\mobile\` — version `0.5.0-native` (versionCode 3)

- **Stack:** Standalone Gradle project (separate from root `package.json`). AGP 9.5.2,
  Kotlin/Compose plugin 2.2.10, Compose BOM 2026.02.01, Java 21 + core desugaring,
  compileSdk 37 / targetSdk 36 / minSdk 24, `buildToolsVersion 36.0.0`, R8 + resource
  shrink on release. Deps: Material3, activity-compose 1.13.0, lifecycle 2.10.0,
  Vico compose-m3 charts 2.1.3, Haze blur 1.7.2, graphics-shapes, WorkManager 2.9.1,
  Biometric 1.1.0, ML Kit text recognition 19.0.1 + barcode-scanning 17.3.0, CameraX 1.4.2,
  JUnit 4.13.2 (test only). No `libs.versions.toml` — versions inline in `mobile\app\build.gradle.kts`.
- **Entry:** `mobile\app\src\main\java\app\checkfirst\shield\MainActivity.kt`
  (`AppCompatActivity`, splash held until VM `ready`, edge-to-edge) → `CheckFirstRootScreen`:
  M3 `TopAppBar`, Haze-blurred `NavigationBar`, top-right shield status pill, FAB per tab,
  snackbar-with-Undo, `PinLockScreen` gate, `FLAG_SECURE` + system bars via `NativeUrlFastGuard.applySecurityFlags`.
- **State:** Single `CheckFirstViewModel : AndroidViewModel`
  (`ui\state\CheckFirstViewModel.kt`) exposing one `StateFlow<CheckFirstUiState>`;
  backed by `CheckFirstRepository` singleton (`data\VaultStorageAndRepo.kt`) over
  `VaultDatabaseHelper` (SQLite `checkfirst_vault.db`, single encrypted snapshot JSON payload).
  Handles intents, ML Kit OCR, QR (camera + image), APK inspect, screenshot-sweep drain,
  `.vaultbak` export/restore via SAF (`CreateDocument`/`OpenDocument`).
- **UI screens:** `ui\screens\CheckScreen.kt` (home + `ScanResultView`: interactive bill
  toggles/split/dispute draft via `ActionDraftEngine`, TTS "Listen", UPI card, gatekeeper banner),
  `RadarScreen.kt` (filters, add sheet, detail sheet w/ edit/calendar-ICS/copy/share),
  `GuardScreen.kt` (readiness, setup steps, shield toggles, allow/block rules, blocklist sheet,
  feed URL, APK inspector entry), `VaultScreen.kt` (search, filters, select-mode, claim packet HTML,
  Spend Pulse sheet w/ Vico chart, document detail/edit sheet, scan log),
  `ProfileScreensAndSheets.kt` (`ProfileSettingsScreen`: Overview/Permissions/Backups).
  Shared components in `ui\components\SharedComponents.kt` (PinLockScreen, QrScannerDialog, OnboardingBottomSheet).
- **Tabs/nav:** Check · Radar · Guard · Vault (M3 bottom nav) + Profile as sub-view flow
  (`ProfileSubView`: NONE/OVERVIEW/PERMISSIONS/BACKUPS) + theme sheet + onboarding sheet.
- **Intent intake (`AndroidManifest.xml`):** launcher, `.apk` VIEW/SEND, text SEND, image/PDF SEND,
  PROCESS_TEXT ("CheckFirst"), `checkfirst://action?tab=…&tool=qr|paste`, app shortcuts (`res\xml\shortcuts.xml`),
  `LinkGatekeeperActivity` (headless, http/https), notification listener service, DNS VPN service
  (foregroundServiceType=specialUse), QS tile service, FileProvider. Permissions: INTERNET, CAMERA,
  POST_NOTIFICATIONS, READ_MEDIA_IMAGES, READ_EXTERNAL_STORAGE (≤32), RECEIVE_BOOT_COMPLETED,
  FOREGROUND_SERVICE(+SPECIAL_USE). `allowBackup=false`.
- **Tests:** `mobile\app\src\test\...\CoreEnginesTest.kt` — 15 JUnit tests (engines, crypto, formatters).
  **Not wired into CI** (see §13 P0-3).

### 3.2 Capacitor Android — `d:\Proj_BrainStorm\android\` — version `0.4.0` (versionCode 2)

- **Stack:** Groovy Gradle (not kts), AGP 9.5.2 pinned via root `android\build.gradle`
  (also forces Kotlin 2.2.10 + Java 21 toolchain via `gradle.beforeProject`), `android\variables.gradle`
  (min 24 / compile 37 / target 36, appcompat 1.7.1, core 1.17.0, work 2.9.1 in app module),
  ML Kit text recognition 19.0.1. Release: R8 + shrink, signing from `keystore.properties` or
  `CHECKFIRST_STORE_FILE/PASSWORD/KEY_ALIAS/KEY_PASSWORD` env if present.
- **Config:** `d:\Proj_BrainStorm\capacitor.config.ts` — `appId: app.checkfirst.shield`,
  `appName: CheckFirst`, `webDir: dist`, `android.allowMixedContent: false`.
- **Entry:** `android\app\src\main\java\app\checkfirst\shield\MainActivity.java extends BridgeActivity`:
  `registerPlugin(CheckFirstShieldPlugin.class)`, captures launch intent, `FLAG_SECURE`,
  hardened WebView (file access/file-URL/universal access off, geolocation off, scrollbars off),
  theme-synced system bars, hardware back delegated to JS (`handleHardwareBack`).
- **Bridge:** `CheckFirstShieldPlugin.java` — **15 `@PluginMethod`s**: `getPendingLaunchAction`,
  `openUrlInExternalBrowser`, `toggleDnsShield`, `getShieldStatus`, `setAutomationConfig`,
  `consumeAutoCapturedItems`, `triggerScreenshotSweepNow`, `authenticateDeviceLock` (Keyguard),
  `openLinkHandlerSettings`, `openNotificationListenerSettings`, `setCanGoBack`, `performHaptic`,
  `requestCameraPermission`, `exportAndShareFile` (FileProvider share, ≤12MB shared files),
  `setSystemBarTheme`; events `shieldIntentReceived`, `androidBackPressed`.
  TS contract mirrors it exactly in `d:\Proj_BrainStorm\src\platform\nativeShieldBridge.ts`
  (`registerPlugin('CheckFirstShield')`, `PendingShieldPayload`, `AutoCapturedNativeItem`,
  `ShieldStatusNative`, web fallbacks via localStorage/`window.open`/blob download,
  `parseAutoIngestFromUrlHash()` for `#auto-ingest=` extension handoff).
- **Native shield (Java, root package `app.checkfirst.shield`):** `LinkGatekeeperActivity.java`,
  `NativeUrlFastGuard.java`, `LocalDnsShieldVpnService.java`, `CheckFirstNotificationListenerService.java`,
  `ScreenshotWatcherWorker.java`, `ThreatFeedSyncWorker.java`, `CheckFirstDnsTileService.java`.
  Manifest intents mirror Kotlin's (minus FGS special-use declaration on the VPN service).
- **Tests:** `android\app\src\test\...\NativeUrlFastGuardTest.java` (JUnit) — this IS run in CI.

### 3.3 Web / PWA — `d:\Proj_BrainStorm\src\` — version `0.4.0`

- **Stack:** React 19, TypeScript 5.7, Vite 6.1, Tailwind CSS 4 (`@tailwindcss/vite`), GSAP 3.15,
  Lucide React. Scripts (`package.json`): `dev` (predev runs `scripts/setup-offline-ai.mjs`),
  `build` = `tsc -b && vite build`, `test` = vitest run, `typecheck`, `lint` (eslint),
  `setup:ai`, `postinstall` (soft offline-AI setup). Deps incl. `@huggingface/transformers` 3.4,
  `@capacitor/*` 8.6, `@capacitor/local-notifications` 8.3, `@supabase/supabase-js` 2.49,
  `chrono-node`, `tesseract.js` 6, `pdfjs-dist` 4.10, `jsqr`, `tldts`, fontsource fonts.
  `vite.config.ts`: manual chunks (vendor-react/pdf/ocr/nlp), `optimizeDeps.exclude: @huggingface/transformers`.
- **Shell:** `index.html` (strict CSP: `script-src 'self' 'wasm-unsafe-eval' blob: https://accounts.google.com`,
  `object-src 'none'`, HF/Supabase/Google connect allowlist) → `src\main.tsx` (registers `/sw.js`
  only when not native; dispatches `checkfirst:sw-update`) → `src\App.tsx` (1,406 lines: boot/prefs/
  PIN lock/threat-feed sync, `ingestZeroManualItems` zero-manual pipeline, pull-to-refresh, PWA launch
  intent parsing, `#auto-ingest` review banner, desktop navbar + mobile M3-style top bar + bottom nav).
- **Architecture:** `src\core\domain\types.ts` (domain types, `schemaVersion: 2` records),
  `src\core\ports\interfaces.ts` (`AppServices` = ocr/neural/analyzer/vault/auth/sync/driveBackup/
  gmailSync/notifier/entitlements), `src\adapters\registry.ts` wires: `LocalOcrAdapter`,
  `NeuralClientAdapter`, `DeterministicAnalyzer`, `LocalVaultAdapter`, `HybridAuthAdapter`,
  `SupabaseSyncAdapter`, `GoogleDriveBackupAdapter`, `GmailAutoSyncAdapter`, `LocalNotifierAdapter`,
  free entitlements stub.
- **UI:** Desktop tabs `src\ui\tabs\` — `CheckTab`, `RadarTab`, `GuardTab`, `VaultTab`, `ProfileTab`
  (lazy-loaded, suspense + ErrorBoundary). Separate mobile screens `src\ui\mobile\` —
  `MobileCheckScreen`, `MobileRadarScreen`, `MobileVaultScreen` (≤1023px via `useIsMobileViewport`).
  Components `src\ui\components\`: AuthModal, BlocklistModal, OnboardingModal, PrivacyLockOverlay,
  Portal, ThemePopover/ProfilePopover, ToastBanner, SkeletonLoader, ErrorBoundary, EnsembleGauge,
  UpiPaymentCard, StructuredText, Document/DeadlineEditForm, NativeSwitch, ConfirmClearButton, etc.
  Hook `src\ui\hooks\useCheckWorkbench.ts` powers analytics/OCR/APK/voice/auto-file/split logic;
  `src\platform\voiceBridge.ts` = Web Speech dictation + speechSynthesis TTS.
- **PWA:** `public\manifest.webmanifest` (shortcuts `?tab=check&tool=qr`, `?tab=check&tool=paste`,
  `?tab=radar`; `share_target` GET title/text/url), icons in `public\icons\`, SW at `public\sw.js`.
- **Tests:** `src\core\engines\__tests__\engines.test.ts` (24 `it` cases, 1 describe) +
  `src\ui\__tests__\ui-smoke.test.tsx` (4 cases). Run via `npm test` (Vitest 3.2).

### 3.4 Cross-build comparison (verified 2026-12-12)

| Aspect | Kotlin `mobile\` | Capacitor `android\` | Web `src\` |
|---|---|---|---|
| Version | 0.5.0-native (vc 3) | 0.4.0 (vc 2) | 0.4.0 |
| UI | Jetpack Compose M3 | WebView hosting web build | React 19 |
| Engines | Kotlin `object` ports, **2-layer** ensemble | TS engines (in WebView) | TS originals, **3-layer** ensemble |
| Neural AI | ❌ none | ✅ via web worker | ✅ ONNX MiniLM worker |
| Cloud/auth | ❌ local PIN only | ✅ via web adapters | ✅ Supabase/Google |
| Vault store | SQLite encrypted snapshot JSON | WebView IndexedDB | Encrypted IndexedDB |
| Native shield | Kotlin `.native` package | Java root package | — (bridge stubs + web prefs) |
| Notifications for Radar | ❌ none (Calendar intent only) | ✅ Capacitor local notifications | ✅ (where supported) |
| Voice | TTS listen only | ✅ dictation + TTS (web APIs) | ✅ dictation + TTS |

**Compat notes:**
- **Same `applicationId` (`app.checkfirst.shield`) for both Android builds** — the two APKs
  cannot coexist on one device; installing one replaces the other.
- Shared wire formats exist (`wireId` enums, `.vaultbak` PBKDF2/AES-GCM, rulepack `2026.11.2`,
  13 theme IDs) but snapshot record shapes differ (see §13 P2): web records carry
  `schemaVersion`, `embedding`, `imagePreviewDataUrl`, `fileHash`, `remindOffsetsSec`;
  Kotlin `DocumentRecord`/`DeadlineRecord` do not — direct snapshot import needs a migration layer.

## 4. Core engines (rulepack `2026.11.2` everywhere)

**Router:** `detectCheckKind` (TS `unifiedAnalyzer.ts` / Kotlin `UnifiedAnalyzer`) →
`bill_math` | `care` | `fine_print` | `scam`. `DeterministicAnalyzer.rulepackVersion = '2026.11.2'`.

**3-layer ensemble (web):** Layer 1 deterministic rules/forensics → Layer 2 Naive Bayes ML
(word unigrams+bigrams; classes scam/trap/bill/legit) → Layer 3 opt-in ONNX neural semantics
(cosines vs scam/trap/legit prototypes). Kotlin implements **layers 1+2 only** —
`EnsembleBreakdown(deterministicScore, mlScore, mlLabel, finalScore)`, no neural fields.

| Engine | Purpose | TS file | Kotlin object |
|---|---|---|---|
| Scam analyzer | Phishing/UPI/remote-access/fake-helpline heuristics + hybrid scorer | `scamEngine.ts` | `ScamEngine` (`ScamAndGuardEngines.kt`) |
| URL forensics | `@` spoof, punycode/IDN, homoglyphs, Damerau typosquat, raw IP, shorteners, `upi://`/`intent://`, tracker stripping (`utm_*`, `fbclid`, `gclid`, …) → `cleanUrl` | `urlForensics.ts` | `UrlForensics` (`UrlForensics.kt`) |
| Bill math | Integer minor-unit auditor (₹/$/€/£), GST/CGST/SGST/IGST/VAT, fees, discounts, printed vs expected total, line items w/ `included` toggles | `billMathEngine.ts` | `BillMathEngine` (`DocumentEngines.kt`) |
| Fine print | Auto-renew, notice windows, non-refundable, lock-in/termination, unilateral pricing, arbitration (negation-guarded) | `finePrintEngine.ts` | `FinePrintEngine` |
| Care (Rx decoder) | Prescription/lab decoding (BD/TDS/HS/OD/AC/PC…), lab highlights (HbA1c, TSH…), refill deadline hints | `careEngine.ts` | `CareEngine` |
| ML classifier | Multinomial Naive Bayes | `mlClassifier.ts` | `MlClassifier` |
| Neural (web only) | `@huggingface/transformers` `Xenova/all-MiniLM-L6-v2` q8 ONNX in Web Worker (`neural.worker.ts` + `neuralClientAdapter.ts`), Cache API weight caching, offline-bundled via `scripts/setup-offline-ai.mjs` | — | ❌ missing in Kotlin |
| Radar | `chrono-node` (web) / regex+policies (Kotlin) deadline extraction, merchant return/warranty windows (Amazon/Flipkart/Croma/Apple/Myntra…), `.ics` builder | `radarEngine.ts` | `RadarEngine` (`RadarAndVaultEngines.kt`) |
| Vault search | Synonym-expanded keywords (`bill↔invoice↔gst`, `train↔irctc↔pnr`, `lease↔rent↔deposit`) + date/type/pinned filters (+ neural cosine on web) | `vaultSearchEngine.ts` | `VaultSearchEngine` (keywords only) |
| QR guard | UPI pay/collect/mandate anatomy, spoofed URL, Wi-Fi, intent deep links; decode via jsQR/BarcodeDetector (web) or ML Kit barcode (Kotlin) | `qrGuard.ts` | `QrGuard` |
| APK inspector | ZIP local-header parse: dangerous perms (READ_SMS, BIND_ACCESSIBILITY_SERVICE, REQUEST_INSTALL_PACKAGES, SYSTEM_ALERT_WINDOW…), ZIP bomb (>1500 entries / >64MB / >120x), embedded `.apk`/`.dex` droppers, clone signer SHA-256 mismatch | `apkInspector.ts` | `ApkInspector` (+ PackageManager native path in `MediaAndApkBridge.inspectApkUri`) |
| Spend Pulse | 30-day spend, recurring subs, annualized, top merchants, fee-leak warnings | `spendPulseEngine.ts` | `SpendPulseEngine` |
| Anomaly detector | 7-day duplicate charge + ≥12% price-hike alerts vs Vault history | `anomalyEngine.ts` | ❌ **missing in Kotlin** |
| Auto-filing | `shouldAutoFileAnalysis` (scam-excluding decision), `hasMatchingDocument` dedupe (sourceTag/text), `buildAutoVaultDocument`, `buildAutoDeadlines`, `buildCheckHistoryEntry` | `autoFilingEngine.ts` | ❌ no parity engine; only simplified `autoFileEnabled` drain in ViewModel |
| Action drafts | Bill dispute draft, bill-split share text, care share text, deadline cancel/refill drafts | `actionDraftEngine.ts` | `ActionDraftEngine` (incl. `buildHtmlClaimPacket`) |
| Claim bundle | Printable XSS-safe HTML claim/tax packet, selected-docs `.vaultbak` export | `claimBundleEngine.ts` | Partial: HTML packet exists (`VaultScreen`); selected `.vaultbak` export not wired in UI |
| Threat/Bloom | Ed25519-verified FNV-1a Bloom feed lookup + seed list | `bloomThreatEngine.ts`, `threatSeedList.ts`, `threatFeedKey.ts` | `ThreatSeedList` + guard-side Bloom in `NativeUrlFastGuard` (see §13 P0 bugs) |
| Trust lists | Personal allow/block rules (≤200/list), overrides in URL scoring, `@`-spoof still blocked | `userTrustList.ts` | `UserTrustList` (`TrustAndThreatRules.kt`) — synced to guard prefs |
| Image preprocessor | Canvas CV: upscale 1100–1800px, grayscale, contrast stretch, sharpen (web) | `imagePreprocessor.ts` | ❌ none — raw bitmap → ML Kit |
| Auth rate limiter | 5-attempt lockout, escalating cooldown (1m→2m…, cap), reset on success | `authRateLimiter.ts` | ❌ missing in Kotlin |

**Kotlin engine files:** `core\engines\DocumentEngines.kt` (BillMath/FinePrint/Care),
`ScamAndGuardEngines.kt` (Scam/QrGuard/ApkInspector), `RadarAndVaultEngines.kt`
(Radar/SpendPulse/VaultSearch/UnifiedAnalyzer), `MlClassifier.kt`, `UrlForensics.kt`,
`TrustAndThreatRules.kt` (ThreatSeedList/UserTrustList). Domain+wire enums in
`core\domain\Models.kt` (`ThemeId.wireId`, `DocType`, `CheckKind`, `RiskLevel`, `DeadlineType`, …).

## 5. UI, navigation & themes

- **Web tabs:** check · radar · guard · vault (+ profile hub with sections overview/library/
  history/permissions/settings). Mobile web: dedicated `Mobile*Screen` components ≤1023px.
  Onboarding modal w/ sample-scan tour; 5-attempt PIN/login lockout cooldown UI.
- **Kotlin tabs:** CHECK/RADAR/GUARD/VAULT bottom nav + `ProfileSubView` flow
  (OVERVIEW/PERMISSIONS/BACKUPS) + theme/onboarding bottom sheets. Guard screen shows a
  **hardcoded "Smart AI 100% On-device" tile — misleading, Kotlin has no neural layer** (see §13 P1).
- **13 themes, identical IDs both builds** (`src\themes\themes.ts` `THEME_CATALOG` ↔
  Kotlin `ThemeCatalog` in `Models.kt`, matched by `wireId`):
  `theme` (flat Material default, Signature), `liquid-glass`, `aurora-velvet` (Aurora Glass Dark),
  `dark-graphite`, `neo-brutal`, `bento-pastel`, `cyber-kinetic`, `sovereign-noir`,
  `cashmere-brass`, `velvet-oxblood`, `atelier-ivory` (renamed "Daylight Clean"),
  `swiss-cobalt`, `clarity-max` (50+, 21:1).
  Web applies via `data-theme` on `<html>` + CSS vars (`src\index.css`, bundled fontsource fonts);
  Kotlin via `CheckFirstPalette` per theme (`ui\theme\CheckFirstTheme.kt`, bundled Jakarta/Inter/
  JetBrains Mono in `res\font\`) + M3 color scheme mapping. Theme switch also syncs native system bars.
- **README staleness:** `README.md` says v0.3.0, 11 themes, 14 specs, 3 modules — all superseded
  (see §12). Code is source of truth.

## 6. Native shield (Android passive protection) — exists in BOTH Android builds

Java (Capacitor `android\...\shield\`) and Kotlin ports (Kotlin `mobile\...\shield\native\`) implement the same components:

| Component | Role |
|---|---|
| `LinkGatekeeperActivity` | Headless `Theme.NoDisplay` ACTION_VIEW (http/https). Rejects `@` userInfo spoofing; clean URLs forward straight to browser (<5ms / <50ms), suspicious → app. Kotlin adds one-time nonce (`EXTRA_FROM_GATEKEEPER`) so only gatekeeper-launched intents are trusted. |
| `NativeUrlFastGuard` | Shared fast evaluator: domain sets, FNV-1a Bloom bits, `@` spoof, `upi://`/`intent://`, punycode/IDN, raw/hex IPs, shorteners, homoglyphs, Damerau typosquat, risky TLDs, http downgrade, Ed25519 signed-feed verification; auto-capture queue (≤30 items, dedupe by sourceTag). |
| `LocalDnsShieldVpnService` | Loopback `VpnService` (zero remote server). IPv4 `10.88.0.2/32→10.88.0.1` + IPv6 ULA `fd00:88::2/128→fd00:88::1`; RFC1035 parse w/ compression-pointer guard; NXDOMAIN for blocked hosts; forward safe DNS to 1.1.1.2 (fallback 9.9.9.9). Kotlin manifest declares `foregroundServiceType=specialUse`; Java does not. |
| `CheckFirstNotificationListenerService` | Opt-in; scans messaging/SMS notifications in volatile RAM for `.apk` lures, remote-access, fake helplines, unsafe links. |
| `ScreenshotWatcherWorker` | WorkManager; MediaStore screenshots → ML Kit OCR → auto-capture queue (bills/tickets/alerts). |
| `ThreatFeedSyncWorker` | 24h periodic; fetch signed feed (HTTPS, 512k char cap, private-host rejection), verify Ed25519 natively, store Bloom, hot-reload VPN. |
| `CheckFirstDnsTileService` | Quick Settings tile to toggle DNS shield. |
| `CheckFirstShieldPlugin` (Capacitor only) / `MediaAndApkBridge` (Kotlin) | Bridge: status snapshot, DNS toggle w/ consent, file/share helpers, clipboard, TTS factory, calendar insert, APK inspect (PackageManager perms + signing cert SHA-256), OCR/QR from Uri (Kotlin). |

**Prefs store:** `checkfirst_shield_prefs` (SharedPreferences) — keys for blocked/allowed domains,
silent-pass, notif scanner, screenshot watcher, feed sync/url, auto-queue JSON, FLAG_SECURE, Bloom b64/bits/hashes,
verified count, theme bg/dark (Java). Kotlin repo calls `NativeUrlFastGuard.syncTrustDomains(...)` on load + every save
(`VaultStorageAndRepo.kt:170,180`) so UI trust edits reach the guard.

**Zero-manual automation flow:** notification/screenshot captures → auto-queue → app resume drains them →
(web) neural score + analyzer + anomaly detect + `shouldAutoFileAnalysis` → Vault doc + Radar deadlines + history;
(Kotlin) simplified: screenshot OCR items save doc+deadlines, others run scam analysis
(`CheckFirstViewModel.drainNativeAutoCaptures`). Scanner runs only when unlocked; auto-file toggle respected.

## 7. Security & cryptography model

- **Local vault encryption (web):** snapshot serialized → AES-256-GCM (`CF_E2EE_v1:` envelopes)
  with a **non-extractable** WebCrypto key in isolated IndexedDB `checkfirst_keyring_db`;
  vault DB `checkfirst_vault_db` v2. Plaintext localStorage mirror purged.
- **Kotlin vault:** `VaultBackupCrypto` (JCA) + SQLite snapshot with encrypted payload;
  storage failure surfaces as "Encrypted Vault Unavailable" UI state.
- **Secrets/PIN:** PBKDF2-HMAC-SHA256, 210k iterations, 16-byte random salt, `pbkdf2_v2:` format,
  constant-time compare (`hashSecretPbkdf2`/`verifySecretPbkdf2` TS; `hashPin`/`verifyPin` Kotlin).
  Kotlin crypto rejects out-of-bounds iterations + wrong schemaVersion (tested).
  Web adds `authRateLimiter` (5 attempts → escalating cooldown) for PIN + login.
  **Kotlin: ported 2026-12-12** (`core\utils\AuthRateLimiter.kt`, SharedPreferences-persisted, wired into
  `verifyPinAsync`/`unlockWithBiometric` + `PinLockScreen` countdown UI).
- **App lock:** Privacy PIN + device credential (Web: Capacitor plugin `authenticateDeviceLock`/Keyguard;
  Kotlin: BiometricPrompt STRONG|WEAK + PIN). Web relocks after 60s backgrounded w/ PIN set. `FLAG_SECURE`
  on by default (toggleable). WebView hardened (file access off, geo off) in Capacitor shell.
- **Cloud E2EE (web only):** optional passphrase → `deriveDeterministicSyncKey` (per-user, in-memory only);
  Supabase stores only `CF_E2EE_v1:` ciphertext. Drive backup encrypts whole snapshot before upload.
- **Threat feed fail-closed:** empty key / bad Ed25519 signature / Bloom bounds
  (`bitCount 1024..4,194,304`, `hashCount 1..12`) → reject. Canonical payload =
  `{schemaVersion,generatedAtUtc,sourceCount,domainCount,bitCount,hashCount,bloomBase64,algorithm}` JSON.
  **⚠ Key drift breaks this today — see §13 P0-1/P0-2.**
- **Edge Worker SSRF hardening:** blocks localhost/.local/.internal/.arpa/.nip.io/.sslip.io,
  loopback/ULA/link-local/`::ffff:*` IPv6, CGNAT 100.64/10, decimal/octal/hex IPv4, `@` URLs —
  per redirect hop; cancels bodies; `nosniff` + `no-referrer`; 30 req/min/IP limiter.

## 8. Storage, sync & cloud (web/Capacitor only — Kotlin is local-only)

- **Web `LocalVaultAdapter`** (`src\adapters\free\localVaultAdapter.ts`): encrypted IndexedDB,
  documents/deadlines/history w/ soft-delete tombstones (`deletedAtUtc`) for sync, clear+undo+restore,
  preferences KV, demo seed data, sync snapshot export (tombstones retained so clears don't resurrect).
- **Supabase sync** (`src\adapters\sync\supabaseSyncAdapter.ts` + `supabase\schema.sql`):
  tables profiles/documents/deadlines/check_history, `auth.uid()=user_id` RLS, push/pull w/ optional
  E2EE sealing, status subscription. **Hybrid auth** (`hybridAuthAdapter.ts`): Supabase email/password +
  Google when configured, else local PBKDF2 offline profile fallback (`local-session` provider).
- **Google Drive backup** (`googleDriveBackupAdapter.ts`, `drive.file` scope only): passphrase-encrypted
  `.vaultbak` upload/restore. GIS token helper (`googleOAuthHelper.ts`) keeps tokens in volatile RAM.
- **Gmail auto-sync** (`gmailAutoSyncAdapter.ts`, `gmail.readonly`): transactional queries
  (`category:purchases`, invoice/PNR/trial subjects) filtered client-side, decoded, analyzed,
  deduped/auto-filed locally; **Sample Inbox** fallback mode when no client ID (3 docs + ≥2 deadlines, deduped).
- **Edge unshortener** (`edgeThreatClient.ts` + Worker): traces redirects server-side (HEAD, 6 hops,
  3500ms/hop) so user IP never reaches phishing servers; configured via `VITE_EDGE_API_URL`.
- **Kotlin:** no auth/sync/Drive/Gmail/unshorten code at all (only HTTP client use is `ThreatFeedSyncWorker`).
  Local `.vaultbak` export/import via SAF + claim HTML packet are the only portability paths.

## 9. Edge / extension / scripts / artifacts

- **Cloudflare Worker** `workers\edge-api\src\index.ts`: `GET /api/unshorten?url=…`, `GET /api/health`;
  `wrangler.toml` `ALLOWED_ORIGIN` (default `*` — restrict in prod). Exports `isPrivateOrBlockedHost` for tests.
- **Chrome/Edge MV3 extension** `extensions\chrome-shield\` (v0.2.0): content script on
  `web.whatsapp.com` + `mail.google.com` highlights deceptive/punycode/shortened/brand/IP/`.apk` links,
  floating "Auto-Save Bill / Trial" trigger → opens app with `#auto-ingest=…` → web shows
  **Confirm & Save vs Inspect Only** review banner (never silent-save untrusted captures). Popup sets app URL.
- **Threat feed generator** `scripts\buildThreatFeed.mjs`: curated seeds (12) + OpenPhish + URLhaus
  (`text_online`, cap 12,000 domains), FNV-1a Bloom (bitCount 262144 if >2000 domains else 32768, hashes 5),
  signs canonical JSON (`signatureB64`) → `public\threat-feed.json`; writes `threatFeedKey.ts` **only on the
  no-secret local path** (root cause of key drift, §13 P0-1).
- **Workflows:** `.github\workflows\threat-feed.yml` (daily cron 03:15 UTC + manual; secret
  `THREAT_FEED_PRIVATE_KEY_PEM`; commits feed + TS key) and `.github\workflows\ci.yml` (§10).
- **Offline AI setup** `scripts\setup-offline-ai.mjs`: bundles MiniLM model/WASM locally
  (`public\models\`, `public\ocr\`) so web neural + OCR work offline; runs on predev/prebuild/postinstall.
- **Docs at repo root:** `README.md` (v0.3.0-era, stale — §12), `brainStorm.md`,
  `techStack_architecture.md`, `context.md`, `implementation.md`, `product_design_and_schema.md`,
  `product_positioning.md`, `ui_design_and_themes.md`, `CheckFirst_Local_Cloud_Security_Architecture.pdf`,
  `mockups\`. Plus this `log.md`.

## 10. Testing & CI (verified 2026-12-12)

- **Web:** Vitest — 24 engine cases (`engines.test.ts`) + 4 UI smoke cases (SSR render checks,
  `parsePwaLaunchIntent`). CI job `web-verify`: `npm ci → typecheck → lint → test → build` (Node 22,
  `ONNXRUNTIME_NODE_INSTALL_CUDA=skip`).
- **Capacitor Android:** JUnit `NativeUrlFastGuardTest` — CI job `android-unit-tests` runs
  `:app:testDebugUnitTest` in `android\` after `cap sync` w/ stub `dist/index.html` (Java 21).
- **Kotlin Android:** 15 JUnit cases in `CoreEnginesTest.kt` — **never run in CI** (no `mobile\` job).
  No instrumented/UI tests in any build (Capacitor has default ExampleInstrumentedTest stub only).
- **Workflows status (GitHub API, 2026-12-12):** 2 active workflows; 30 runs total; latest
  threat-feed run (2026-12-11) succeeded; bot commits land on `main` daily when domains change.

## 11. Git & repository state (verified 2026-12-12 via GitHub API + local `.git` files)

- **Repo:** https://github.com/Nitish622003/CheckFirst — **public**, created 2026-11-28,
  default branch `main` (only branch), 57 commits, 1 star, 0 forks, 0 open issues,
  no description/topics/license set, language TypeScript. Size ~1848 KB (GitHub-reported).
- **Local:** `d:\Proj_BrainStorm`, branch `main`, `origin` = the GitHub URL above.
  **Local HEAD `b82b0a1`** (`feat(mobile): add custom fonts, Vico charts, Haze blur, and Material You UI`)
  is **1 commit behind remote HEAD `9977d3a`** — the bot commit `chore: update daily Ed25519 signed
  threat feed` (2026-12-11, parent = `b82b0a1`) touching only `public\threat-feed.json` +
  `src\core\engines\threatFeedKey.ts`. **Action pending: `git pull` (fast-forward) before next work.**
- **Working tree:** could NOT verify clean/dirty — PowerShell `git` commands hang in this
  environment (see §18). Reflog (`.git\logs\HEAD`, 67 entries) ends at `b82b0a1`; no local-only commits after it.
- **History highlights (reflog):** initial local-first app → ML+ONNX+Supabase+6 themes → 11 themes →
  edge unshortener/Bloom/passive shield/Capacitor APK → zero-manual automation → security hardening →
  README → v0.4 (share export, R8, Spend Pulse, Care Decoder) → dedicated mobile views → offline-AI
  bundling → Guard tab promotion + Profile hub → design-system refurbish → UPI/voice/PDF/biometrics →
  PWA icons/smoke tests/JUnit guards → ErrorBoundary/Portal/lint/CI → trust lists → Android share intake/
  onboarding → lockout cooldown → BlocklistModal → Material 3 mobile shell → native Kotlin app
  (`c6ad150`) → Kotlin hardening (`5bbc4fe`) → fonts/Vico/Haze (`b82b0a1`). Frequent `pull --rebase origin main` cycles.
- **Untracked/ignored:** `log.md` (this file) created 2026-12-12, not yet committed.
  `.env.local` gitignored. `android\app\src\main\assets\public\` holds a synced web build (cap sync output).

## 12. README (`README.md`) — known staleness vs code (do not trust blindly)

| README says | Reality in code |
|---|---|
| `v0.3.0` (line 5) | Web/Capacitor `0.4.0`; Kotlin `0.5.0-native` |
| 3 modules (Check/Radar/Vault) | 5 tabs: + **Guard**, **Profile** (`src\App.tsx` `ActiveTab`) |
| 11 themes (§"11 Structural UI Design Systems") | **13** themes; `atelier-ivory` renamed "Daylight Clean" |
| 14 Vitest specs | 24 engine cases + 4 UI smoke cases |
| Neural layer "opt-in" | Boot always `warmUp()`; offline AI bundled by default (`predev`/`prebuild`/`postinstall`) |
| Android = Capacitor only | Also full native Kotlin app in `mobile\` |
| Project tree (line ~185) | Missing: `mobile\`, Care/SpendPulse/Anomaly/QrGuard/claim/autoFiling engines, Guard/Profile tabs, Portal/onboarding, mobile screens |
| No care feature | Care/Rx decoder is a first-class check kind |

## 13. Kotlin gap audit vs Web/Capacitor (audit date 2026-12-12) — WHAT IS MISSING

Reference = web (`src\`) feature set. Kotlin = `mobile\`. **Present in Kotlin (do not rebuild):**
4-tab M3 shell, PIN+biometric+onboarding, 13 themes, engines `UnifiedAnalyzer/ScamEngine/
BillMath/FinePrint/Care/MlClassifier/UrlForensics/QrGuard/ApkInspector/Radar/SpendPulse/
VaultSearch/UserTrustList/ThreatSeedList/ActionDraftEngine`, interactive bill toggles+split+
dispute draft+TTS-listen, doc/deadline edit sheets, soft-delete+Undo, Spend Pulse Vico chart,
claim HTML packet, ICS/Calendar export, full native shield set (gatekeeper/DNS VPN/notif listener/
screenshot worker/feed worker/QS tile), ML Kit OCR (image) + `PdfRenderer` PDF OCR **capped 4 pages**
(`MediaAndApkBridge.kt:56,118`) + ML Kit barcode/QR + CameraX, trust-rule sync to guard prefs
(`VaultStorageAndRepo.kt:170,180`).

### 🔴 P0 — Broken, fix first

**P0-1. Threat-feed Ed25519 keys have drifted across all 3 builds (feed unverifiable).**
Three different hardcoded SPKI keys:
- TS local: `MCow…RlyDcjb…` — `src\core\engines\threatFeedKey.ts:2`
- Kotlin **and** Java: `MCow…HrgUulo…` — `mobile\...\native\NativeUrlFastGuard.kt:58`,
  `android\...\shield\NativeUrlFastGuard.java:48` (comment claims "Matches threatFeedKey.ts" — false)
- Remote bot newest: `MCow…toew1NO…` — commit `9977d3a` (not yet pulled locally)
Root cause: `scripts\buildThreatFeed.mjs:97-109` rewrites only the TS key, and only when
`THREAT_FEED_PRIVATE_KEY_PEM` is **absent** (ephemeral local keypair each run); CI path signs with the
stable secret but emits no Kotlin/Java constants. Every build therefore verifies against a stale/wrong key.
**Fix:** stable secret → one generator emits TS + Kotlin + Java constants together; pull `9977d3a`.
**Status 2026-12-12:** generator + workflow fixed (emits all 3 keys every run; local path now requires
`THREAT_FEED_PRIVATE_KEY_FILE`, ephemeral minting removed); local pulled to `9977d3a`; **Kotlin/Java
constants synced to `…toew1NO…` same day** (matches TS + current feed). **Still pending (user):**
confirm/add the `THREAT_FEED_PRIVATE_KEY_PEM` GitHub secret so future daily runs keep signing with THIS
key (API returns 401 unauthenticated — presence unverifiable from here). If the secret is absent/rotated,
the next bot run will mint a new key and desync again — generator now emits all 3, so one bot commit
re-syncs everything automatically.

**P0-2. Kotlin feed parser reads wrong signature field (always fails closed).**
Kotlin reads `signatureBase64` (`NativeUrlFastGuard.kt:258`); generator emits `signatureB64`
(`scripts\buildThreatFeed.mjs:114`, `public\threat-feed.json:10`). Kotlin verification can never succeed.
Java reads `signatureB64` correctly (`NativeUrlFastGuard.java:154`) but has the inverse flaw:
it merges the **unsigned** `domains` array into blocked domains (`NativeUrlFastGuard.java:190-198`) —
Kotlin explicitly refuses this (`NativeUrlFastGuard.kt:299` comment). Align Java to Kotlin behavior.
**Fix:** Kotlin `signatureB64`; Java drop unsigned-domain merge (Bloom+seeds only).
**Status 2026-12-12:** ✅ fixed — Kotlin reads `signatureB64` (`NativeUrlFastGuard.kt:258`);
Java unsigned-merge removed (comment added); Java now also writes `KEY_FEED_VERIFIED_COUNT`
(missing before). Pending only the P0-1 key sync.

**P0-3. Kotlin tests never run in CI.** `.github\workflows\ci.yml` jobs = `web-verify` +
`android-unit-tests` (Capacitor `android\` only). The 15 `CoreEnginesTest` cases in `mobile\` have no job.
**Fix:** add `mobile` job (`:app:testDebugUnitTest`, ideally `assembleDebug`) on JDK 21.

### 🟠 P1 — Missing features (parity gaps)

1. **Neural layer / embeddings / semantic search — absent. DECISION 2026-12-12 (user): DEFER — ship Kotlin 2-layer.**
   Web: ONNX MiniLM worker, neural score in ensemble, 384-dim doc embeddings, cosine Vault search.
   Kotlin: `EnsembleBreakdown` has no neural fields (`Models.kt:406-411`), `DocumentRecord.embedding`
   now exists (P2 migration) but is always `null` until a port lands, `VaultSearchEngine` = keywords only.
   Guard tile relabeled honestly ("On-Device AI · Rules + ML · 100% offline"). Revisit only on explicit request
   (candidate path if ever: TFLite/LiteRT quantized MiniLM, on-device, $0).
2. **Deadline notifications — ✅ FIXED 2026-12-12.** (Was: no offsets field, zero `AlarmManager`.)
   Now: `DeadlineRecord.remindOffsetsSec` (persisted), `DeadlineNotifier` (inexact alarms, cancel-before-
   schedule), `BootRescheduleReceiver`, VM wiring on save/track/auto-file/scan/done/delete/restore/unlock.
3. **Anomaly engine — ✅ FIXED 2026-12-12.** Ported as `core\engines\AnomalyEngine.kt`; runs inside
   `runAnalysis`, alerts render as cards in `ScanResultView` (danger/warn tinted).
4. **Auto-filing engine — ✅ FIXED 2026-12-12.** Ported as `core\engines\AutoFilingEngine.kt`; `runAnalysis`
   auto-files transactional items (scam-excluded, deduped) into Vault+Radar with alarm scheduling + toast;
   drain path routes scam alerts through `maybeAutoFile` too; manual Track uses deduped builder.
5. **PIN brute-force lockout — ✅ FIXED 2026-12-12.** `AuthRateLimiter.kt` + VM wiring + `PinLockScreen`
   countdown/attempts UI (inputs blocked while locked).
6. **Voice dictation — ✅ FIXED 2026-12-12.** `RECORD_AUDIO` + `RecognizerIntent` flow in `MainActivity`,
   mic button in Check input row, results append via `vm.appendDictatedText`.
7. **Image previews in Vault — ✅ FIXED 2026-12-12.** `previewPath` field + JSON persistence +
   `savePreviewThumbnail` capture + Vault row/detail thumbnails.
8. **OCR preprocessing — absent.** Web Canvas CV (upscale/grayscale/contrast/sharpen) before Tesseract.
   Kotlin sends raw image / rendered PDF page straight to ML Kit (`MediaAndApkBridge.extractTextFromFileUri`).
9. **Cloud stack — absent by design. DECISION 2026-12-12 (user): DEFER — Kotlin is local-only v1.**
   No Supabase auth/sync/E2EE, no Drive backup, no Gmail sync/sample inbox, no edge unshortener in Kotlin
   (no cloud deps in `mobile\app\build.gradle.kts`). Only local `.vaultbak` + HTML claim packet.
   Web/Capacitor keep the cloud stack; Kotlin `.vaultbak` stays the only portability path.

### 🟡 P2 — Parity/decision items

- **Same applicationId** `app.checkfirst.shield` in `mobile\app\build.gradle.kts:12` and
  `capacitor.config.ts:4` — both APKs can't coexist on one device.
- **Snapshot incompatibility:** web records carry `schemaVersion/embedding/imagePreviewDataUrl/fileHash/
  remindOffsetsSec`; Kotlin models lack them → `.vaultbak`/snapshot import across builds needs migration.
  (Crypto envelope format itself is aligned: PBKDF2 + AES-GCM, bounds-checked.)
- **Profile narrower:** TS sections overview/library/history/permissions/settings + account/cloud UI;
  Kotlin Overview/Permissions/Backups only.
- **Edit forms basic:** Kotlin doc edit = title/merchant only (`VaultScreen.kt:538-549`);
  deadline edit lacks date/cycle editing (`RadarScreen.kt:542-584`). TS forms edit more fields.
- **Selected-docs `.vaultbak`:** Kotlin Vault exports claim HTML; TS selected-docs encrypted bundle not wired.
- **PDF OCR limits:** raster-only via `PdfRenderer`, max 4 pages (vs PDF.js text-layer on web).
- **No version catalog:** `mobile\` has no `libs.versions.toml` (inline versions; maintainability only).
- **Kotlin-only extras (not gaps):** gatekeeper one-time nonces, `isSafeExternalUri` path guard,
  Vico charts + Haze blur, Calendar insert — web has no equivalents.

## 14. Key decisions & rationale (as understood 2026-12-12)

- **Capacitor → pure Kotlin pivot:** user moved Android product to `mobile\` (native Compose) for
  full native control (shield services, ML Kit, biometrics) without WebView limits. Capacitor build
  remains in repo (still CI-tested, still packaged w/ web assets), but Kotlin is the focus.
- **Same applicationId intentionally (presumed):** allows either APK to upgrade-replace the other
  on a user's device; treats them as successive generations of one product, not parallel apps.
- **Fail-closed security everywhere:** threat feed rejects on any doubt; `@`-spoof stays blocked even
  for allowlisted roots; unsigned feed domains never trusted (Kotlin); private-host SSRF blocks;
  PIN/crypto bounds enforced. Keep this invariant in all future ports.
- **Wire-format parity:** theme IDs, enum wireIds, `.vaultbak` crypto, rulepack version shared across
  builds so data/features can migrate — snapshot record fields are the exception (P2 migration needed).
- **Web stays the feature reference:** TS has neural/cloud/anomaly/rate-limit engines Kotlin lacks;
  port order should follow user value (notifications > anomalies/auto-file > lockout > dictation/previews)
  unless user redirects. **Cloud/neural for Kotlin — DECIDED 2026-12-12: deferred.** Kotlin ships
  2-layer (rules + Naive Bayes) and local-only; web/Capacitor remain the neural/cloud reference builds.
  Revisit only on explicit user request (§13 P1-1/P1-9).

## 15. Known issues / gotchas

- **PowerShell terminal in this environment hangs on commands** (`git status`, `Get-ChildItem` etc. time out,
  "proceed while running"). Prefer file reads/search; verify git state via `.git\logs\HEAD`, refs, config files,
  and GitHub API. Working-tree cleanliness is currently **unverified**.
- **`android\app\src\main\assets\public\`** contains a full synced web build (minified JS incl. OCR WASM,
  models) — search results there are noise; exclude when auditing Kotlin/TS sources.
- **README.md is stale** (§12) — never quote its version/theme/test claims as current.
- **Guard "Smart AI 100%" tile is cosmetic** in Kotlin (`GuardScreen.kt:240-242`) — no neural engine behind it.
- **Threat-feed CI secret presence unverified** — bot commits containing fresh keys suggest
  `THREAT_FEED_PRIVATE_KEY_PEM` may be unset (script's ephemeral-key path) or rotating; confirm before fixing P0-1.
- **Local behind remote by 1 bot commit** (`9977d3a`) — pull before committing anything (fast-forward).
- **Capacitor release signing optional** — unsigned release builds possible if keystore/env absent (by design in gradle).

## 16. Environment & build/test commands

**Web (repo root `d:\Proj_BrainStorm`):**
```bash
npm install          # triggers postinstall offline-AI setup (soft)
npm run dev          # predev: setup-offline-ai.mjs; Vite dev server
npm test             # vitest run (24 engine + 4 UI smoke)
npm run typecheck    # tsc --noEmit
npm run lint         # eslint
npm run build        # tsc -b && vite build (prebuild: offline-AI setup)
```
Optional `.env.local`: `VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY`, `VITE_EDGE_API_URL`,
`VITE_GOOGLE_CLIENT_ID`. Worker: `cd workers\edge-api && npx wrangler deploy` (set `ALLOWED_ORIGIN`).
Feed (local, ephemeral key — rewrites TS key!): `node scripts\buildThreatFeed.mjs`.

**Capacitor Android:**
```bash
npm run build && npx cap sync android
cd android && .\gradlew assembleDebug      # Windows; APK → android\app\build\outputs\apk\debug\
.\gradlew :app:testDebugUnitTest           # Java JUnit (NativeUrlFastGuardTest)
```

**Kotlin Android (`mobile\`):**
```powershell
# Local (this machine): use Android Studio's bundled JBR — the VS Code Red Hat JRE lacks jlink.exe
# and cannot run the full Android build. Do NOT install Temurin for local builds.
$env:JAVA_HOME='D:\Android Studio\jbr'
.\mobile\gradlew.bat -p mobile --no-daemon :app:compileDebugKotlin
.\mobile\gradlew.bat -p mobile --no-daemon :app:testDebugUnitTest :app:assembleDebug
```
Prereqs: Android Studio JBR (`JAVA_HOME`), Android SDK (`ANDROID_HOME`), Gradle wrapper in each project.
CI runs JDK 21 (incl. the `kotlin-mobile-tests` job, 21 JUnit cases). Refreshed 2026-12-12 (premium-fintech rebuild).
Extension: `chrome://extensions` → Developer mode → Load unpacked `extensions\chrome-shield`.
Supabase (optional): run `supabase\schema.sql` in SQL Editor, set env keys, optional E2EE passphrase in app.

## 17. Recommended next steps (from 2026-12-12 audit; user to confirm order)

1. **Sync + fix threat feed (P0-1/P0-2):** `git pull` `9977d3a`; make one generator emit
   TS/Kotlin/Java keys from the stable secret; Kotlin read `signatureB64`; Java stop merging unsigned domains.
2. **Kotlin CI job (P0-3):** add `mobile` job to `ci.yml` (`testDebugUnitTest` + `assembleDebug`, JDK 21).
3. **Port `anomalyEngine` + `autoFilingEngine`** to Kotlin (pure logic; TS→Kotlin is mechanical; high user value).
4. **Real Radar notifications:** add `remindOffsetsSec` to Kotlin model, schedule via AlarmManager/WorkManager,
   boot receiver rescheduling, cancel/reschedule on edit/delete/done.
5. **Port PIN rate limiter**, then **voice dictation** (`RecognizerIntent` + `RECORD_AUDIO`), then **image previews**.
6. ~~**Decide Kotlin cloud/neural scope**~~ ✅ **DECIDED 2026-12-12: local-only v1, neural deferred**
   (see §13 P1-1/P1-9 + §14). Revisit only on explicit user request.
7. Update `README.md` to v0.4/0.5.0-native reality (13 themes, Guard/Profile, mobile\ tree, real test counts).

## 18. Environment notes (this machine / tooling)

- Platform: Windows (win32), PowerShell; VS Code workspace `d:\Proj_BrainStorm`; date context 2026-12-12.
- **CORRECTED 2026-12-12 — the JDK exists, it's just on D::** Android Studio 2026.2.2.9 installs to
  `D:\Android Studio` (not `C:\Program Files`), and its bundled **JBR = OpenJDK 25.0.4.1 with jlink/javac/jar**
  is the full JDK every build uses. Antigravity sets it per-command (no persistent `JAVA_HOME` in registry):
  `$env:JAVA_HOME = 'D:\Android Studio\jbr'` — confirmed by 81 Gradle daemon logs
  (`javaHome=D:\Android Studio\jbr, javaVersion=25, JetBrains s.r.o.`) and its brain transcripts
  (`~\.gemini\antigravity\brain\abb05988-…`). Other Javas present but unsuitable: VS Code Red Hat JRE 25.0.5.1
  (no `jlink.exe` → AGP android-37 transform fails), PyCharm JBR 17.0.10 (too old, stripped).
  **Canonical verify command (Antigravity's):**
  `$env:JAVA_HOME='D:\Android Studio\jbr'; .\mobile\gradlew.bat -p mobile --no-daemon :app:testDebugUnitTest --rerun :app:lintDebug :app:assembleDebug`
  then parse `mobile\app\build\test-results\testDebugUnitTest\*.xml`. Antigravity ran Gradle as timed
  background tasks (durations in its SYSTEM_MESSAGEs) and did emulator QA via adb
  (emulator-37.2.13, AVD `Medium_Phone_API_37.0`, 2048 MB).
  Toolchain: Gradle wrapper 9.7.1 (both projects), Kotlin 2.2.10, compileSdk 37 / targetSdk 36 / minSdk 24,
  jvmTarget 21, build-tools 36.0.0, Node v22.13.0 / npm 10.9.2 / git 2.56.0. (Do NOT install Temurin —
  the JBR 25 is the intended local JDK; CI separately uses JDK 21.)
- **Shell commands hang** (ran commands time out / "proceed while running" partial logs under
  `%TEMP%\cline\`). Workarounds that worked: `read_files`, `search_codebase`, GitHub REST API via web fetch,
  reading `.git\logs\HEAD` / `.git\config` / ref files directly. Re-test shell before relying on `git`/`npm`/`gradle` runs;
  if still hung, verify with file evidence and say so explicitly.
- Search noise: `android\app\src\main\assets\public\**` (synced web bundle) pollutes `search_codebase` results —
  filter mentally or narrow patterns to `mobile\` / `src\` paths.
- Git identity in repo: Nitish Kumar Yadav <nitishkumar622003@gmail.com>; bot identity `checkfirst-bot`.

## 19. Changelog (append entries here; newest last)

### 2026-12-12 — Initial log creation (audit only, no code changes)
- Read `README.md` fully; cross-checked all claims vs code (found staleness: §12).
- Inventoried all 3 builds: Kotlin `mobile\` (`MainActivity.kt`, ViewModel, Models, theme, engines,
  screens, `MediaAndApkBridge`, `NativeUrlFastGuard`, manifest/gradle), Capacitor `android\`
  (manifest, gradle, `BridgeActivity`, 15-method plugin, `nativeShieldBridge.ts` contract),
  Web `src\` (`App.tsx`, registry/ports/domain, tabs/mobile screens, manifest/CSP, tests).
- Verified GitHub repo via API: public, `main` only, HEAD `9977d3a` (bot) = local `b82b0a1` + 1 commit;
  2 workflows; latest threat-feed run success. Local `.git\config` origin matches.
- Kotlin parity audit completed (§13): P0 = threat-feed key drift (3 keys), Kotlin `signatureBase64`
  parser bug, Java unsigned-domain merge, Kotlin tests absent from CI. P1 = neural/embeddings,
  notifications, anomaly engine, auto-filing parity, PIN lockout, dictation, image previews,
  OCR preprocessing, cloud stack. Corrections during audit: PDF OCR **is** present in Kotlin
  (4-page cap); doc/deadline **edit sheets do exist**; bill toggles/split/dispute **do exist**.
- Created this `log.md` (persistent context). No source files modified; nothing committed yet.
- **Pending user decision:** fix order in §17 (recommended: pull + threat-feed fix first).
- Log-hardening pass (same day): added cold-start warning + §20 re-verification checklist
  (volatile facts: HEADs, feed keys, versions drift daily via bot commits — always re-check code/API).

## 20. Cold-start re-verification checklist (run after any context clear)

Volatile facts below drift (bot commits daily); **re-check before trusting §3/§11/§13 numbers:**

1. `git -C d:\Proj_BrainStorm status --short --branch` + `log --oneline -3` (shell may hang → §18 fallbacks:
   `.git\refs\heads\main`, `.git\logs\HEAD`, GitHub API `repos/Nitish622003/CheckFirst` + `/commits?per_page=3`).
   Expect: local behind remote only by bot threat-feed commits → `git pull` fast-forward first.
2. Versions: `package.json` (web), `mobile\app\build.gradle.kts` `versionName`, `android\app\build.gradle` `versionName`.
3. Threat-feed keys (P0-1): `src\core\engines\threatFeedKey.ts`, `NativeUrlFastGuard.kt` (mobile) + `.java` (android);
   feed field name in `public\threat-feed.json` (`signatureB64`). Confirm `THREAT_FEED_PRIVATE_KEY_PEM` secret exists in GitHub → Settings → Secrets.
4. `log.md` committed? (`git status` / `git ls-files log.md`). If untracked, commit it — a fresh clone needs it.
5. Root docs map (read on demand, all at repo root): `context.md` (product vision + milestone log),
   `techStack_architecture.md` (architecture/security/traffic/future-proofing), `implementation.md` (idea→MVP plans),
   `brainStorm.md` (original idea shortlist), `product_design_and_schema.md`, `product_positioning.md`,
   `ui_design_and_themes.md` (5→9 theme history), `CheckFirst_Local_Cloud_Security_Architecture.pdf`, `mockups\`.
   ⚠ These predate v0.4/Kotlin — historical context, code wins on conflict.
6. Porting conventions (observed, keep consistent): engine-for-engine TS→Kotlin mirror (same rulepack
   `2026.11.2`, same scoring constants where feasible); wire enums via `wireId`; minor-unit `Long` money;
   fail-closed defaults; unbounded-input caps (25k scam / 4k URL trim etc.); add/extend JUnit tests beside
   `CoreEnginesTest.kt` per engine change; update this log same-session.
7. Confirm user's current priority before coding (last stated: pure Kotlin `mobile\` is the focus;
   §17 order proposed but **not yet confirmed**).

### 2026-12-12 — Threat-feed P0-1/P0-2 code fixes (§17 step 1, partial)
- Pulled `origin main` fast-forward: local HEAD `b82b0a1` → `9977d3a` (bot feed commit). TS key now `…toew1NO…`.
- `mobile\...\native\NativeUrlFastGuard.kt:258`: `signatureBase64` → `signatureB64` (matches generator/feed).
- `android\...\shield\NativeUrlFastGuard.java`: removed unsigned `"domains"` merge in `verifyAndStoreSignedFeed`
  (now Bloom+seeds only, like Kotlin); added `KEY_FEED_VERIFIED_COUNT` const + write (was never set → stale defaults).
- `scripts\buildThreatFeed.mjs`: new `writeKeyConst()` emits the same SPKI key to TS + Kotlin + Java constants on
  **every** run (incl. CI-secret path); local path now requires `THREAT_FEED_PRIVATE_KEY_FILE` (gitignored `*.pem`) —
  ephemeral `generateKeyPairSync` minting removed (was root cause #2 of drift); throws with instructions otherwise.
- `.github\workflows\threat-feed.yml`: bot commit now also stages the Kotlin + Java guard files.
- **Blocked on user:** (a) Kotlin/Java constants still hold old key `…HrgUulo…` until next generator run with the
  private key — do NOT hand-paste the public key without the private half, or CI/local runs will re-drift;
  (b) confirm/add GitHub secret `THREAT_FEED_PRIVATE_KEY_PEM` (unauthenticated API = 401, presence unverifiable from here);
  (c) `log.md` itself still uncommitted. Tests not run (shell hangs).

### 2026-12-12 — Session A+B: full Kotlin parity + UI redesign core (user-directed "continue with all fixes + modern UI")
- **P0-1 keys synced:** Kotlin + Java `THREAT_FEED_PUBLIC_KEY_B64` → `…toew1NO…` (matches TS + bot feed).
  KEEP-IN-SYNC RULE: run generator to change; never hand-edit 2 of 3. New generator emits all 3 every run.
- **P0-3 done:** `kotlin-mobile-tests` CI job (JDK 21, `:app:testDebugUnitTest :app:assembleDebug` in `mobile\`).
- **New engines (ports):** `core\engines\AnomalyEngine.kt` (dup-charge 7d / hike ≥12%+₹50),
  `AutoFilingEngine.kt` (inferDocType, smart titles, scam-exclusion, dedupe, build doc/deadlines/history;
  deadlines stamped `remindOffsetsSec=[-172800,-14400]`), `core\utils\AuthRateLimiter.kt` (5-attempt
  escalating cooldown, SharedPreferences-persisted). 4 new JUnit tests (19 total expected).
- **Notifications:** `native\DeadlineNotifier.kt` (channel `checkfirst_radar_alerts`, inexact
  `AlarmManager` per offset, cancel-before-schedule, `rescheduleAll` on boot/unlock) +
  `DeadlineAlarmReceiver`/`BootRescheduleReceiver` in manifest (`RECEIVE_BOOT_COMPLETED` +
  `MY_PACKAGE_REPLACED`). VM schedules on save/track/auto-file/scan, cancels on done/delete,
  re-arms on undo-restore + every unlock. New model fields persisted: `DeadlineRecord.remindOffsetsSec`,
  `DocumentRecord.previewPath` (JSON round-trip added).
- **Dictation:** `RECORD_AUDIO` permission; `RecognizerIntent` launcher in `MainActivity` →
  `vm.appendDictatedText`; mic button + "Listening…" state in Check.
- **Previews:** `MediaAndApkBridge.savePreviewThumbnail` (image ≤480px JPEG / PDF page 1, cacheDir/previews);
  captured in `inspectPickedFileUri`, stored on doc; Vault rows show 56dp thumbs (`DocThumbnail`),
  detail sheet shows large preview.
- **PIN lockout UI:** `PinLockScreen` gains `lockoutRemainingMs`/`attemptsLeft` (live countdown,
  inputs blocked while locked, "N attempts left" warning ≤2).
- **UI redesign core (themes untouched, 2 added):** `ui\theme\Design.kt` tokens (spacing/radii/sizes),
  `ui\components\Components.kt` (`ScreenScaffold`, `SectionLabel`, `AppCard`, `cfButton`, `EmptyState`,
  `RiskChip`, `HeroCard`, animated `ScoreBar`, pill `SegmentedRow`, `StaggerItem`).
  Check screen adopted `SegmentedRow` (replaces M3 `SingleChoiceSegmentedButtonRow`), `cfButton` +
  Dictate button, `ScoreBar` (700ms tween, replaces `ScoreRow`), anomaly alert cards. Unused imports pruned.
  **Not yet migrated:** Guard/Radar/Vault/Profile screens + MainActivity shell still use older patterns —
  migrate opportunistically (see TODO below).
- **New themes (15 total, both builds synced):** `midnight-velvet` (deep emerald night, Ultra-Luxury)
  + `sage-calm` (botanical light) — Kotlin (`Models.kt`, `CheckFirstTheme.kt`) + web (`types.ts` union,
  `themes.ts` catalog, `index.css` var blocks). Existing 13 untouched.
- **Still open:** neural/cloud for Kotlin (§13 P1-1/P1-9 — scope decision), OCR preprocessing (P1-8),
  screen migrations to new components, README refresh (§17 step 7), commit everything incl. `log.md`,
  GitHub secret confirmation (P0-1 user action). Compile/test verification pending terminal availability
  (Gradle run queued; test XML still Dec-10 results at time of writing).

### 2026-12-12 — Verification pass (user: "check if everything is working fine")
- **Web ✅:** `npm test` 29/29 pass (24 engine + 5 UI smoke), `tsc --noEmit` clean. Log: `_verify-web.log` (deleted after).
- **Kotlin compile ✅:** `:app:compileDebugKotlin` succeeded with zero errors on the full Session A+B codebase
  (run via VS Code Red Hat JRE 25 as `JAVA_HOME`). One real bug found **by the compiler** and fixed same-pass:
  missing `ui.components` imports (`AppCard`, `cfButton`, `ScoreBar`, `SegmentedRow`) in `CheckScreen.kt`.
- **Kotlin tests + assemble ✅ (resolved same day):** initial runs failed at AGP's jlink transform because the
  VS Code bundled JRE has no `jlink.exe` — then the user pointed out Antigravity had built fine. Investigation:
  Antigravity sets `JAVA_HOME='D:\Android Studio\jbr'` (JBR 25.0.4.1, full JDK) per-command; see corrected §18.
  With that JDK: `:app:testDebugUnitTest` **19/19 pass** (incl. 4 new: anomaly duplicate/hike, auto-file
  scam+dedupe, rate-limiter formatting) and `:app:assembleDebug` produced a fresh 52.8 MB APK.
  One more compiler-caught bug fixed same-pass: missing `Icons.Rounded.Schedule` import in `RadarScreen.kt`.
- **Capacitor ✅:** `android` `:app:testDebugUnitTest` completed clean with the same JDK (covers the
  `NativeUrlFastGuard.java` signature-merge + `KEY_FEED_VERIFIED_COUNT` changes).
- Scratch logs cleaned up; `_verify*.log`/`_jdk*.log`/`_jlink*.log` added to `.gitignore`.

### 2026-12-12 — Screen migrations + OCR preprocessing
- **Guard:** `LazyColumn` → `ScreenScaffold`; three hand-rolled section headers → `SectionLabel`;
  the fake "Smart AI 100%" status tile (no neural engine in Kotlin) relabeled honestly to
  "On-Device AI · Rules + ML · 100% offline".
- **Radar:** `ScreenScaffold`; empty-results card → `EmptyState` (Schedule icon, "Scan Bill" CTA).
- **Vault:** `ScreenScaffold`; both empty states → `EmptyState` (FolderOpen / History icons).
- **Profile:** already consistent (own LazyColumn with same paddings — left as-is to avoid churn).
- **OCR preprocessing:** `MediaAndApkBridge.enhanceForOcr()` — grayscale (0.299/0.587/0.114) +
  contrast 1.14 stretch pinned at mid-gray via `ColorMatrix`; applied to PDF-page renders and to
  decoded images before ML Kit (bitmap path with `fromFilePath` fallback). Parity with web
  `imagePreprocessor.ts`. No `SCHEDULE_EXACT_ALARM`-style permission needed; pure bitmap op.
- **Verified:** `:app:compileDebugKotlin` BUILD SUCCESSFUL after all migrations (second compile pass).

### 2026-12-12 — RESUME POINT (read this first after any context clear)
**Status:** All P0 done; P1 ports done (notifications, anomaly, auto-filing, PIN limiter, dictation,
previews, OCR preprocessing); screen migrations done (Guard/Radar/Vault; Profile intentionally left);
themes 15 total both builds. **Verified today:** web 29/29 + typecheck clean; Kotlin compile clean,
**19/19 JUnit pass**, fresh 52.8 MB debug APK (09:28); Capacitor `testDebugUnitTest` clean. Compiler-caught
fixes: missing imports in `CheckScreen.kt` (AppCard/cfButton/ScoreBar/SegmentedRow) + `RadarScreen.kt`
(Icons.Rounded.Schedule).
**Build command (canonical — Antigravity's, §18):** `$env:JAVA_HOME='D:\Android Studio\jbr'` then
`.\mobile\gradlew.bat -p mobile --no-daemon :app:testDebugUnitTest --rerun :app:lintDebug :app:assembleDebug`.
**Emulator QA in-flight:** AVD `Medium_Phone_API_37.0` booted 09:59:24 (boot_completed=1 at +99s), fresh APK
installed (Streamed Install Success; `am start -W` reported timeout/UNKNOWN — benign, app launched),
device `emulator-5554` online at 10:10:10 but `mCurrentFocus` not found in dumpsys output (unverified why —
re-check with `adb shell dumpsys activity activities | grep mResumedActivity` or launch again; do NOT
assume crash). Next QA steps (Antigravity pattern): dismiss onboarding (Skip/Wait), disable Privacy Screen
toggle for screencap, capture qa_*.png for Check/Radar/Guard/Vault/Spend Pulse, view PNGs, then
`adb emu kill`. **User pacing rule (2026-12-12):** no back-to-back log polling — wait ≥90s between checks,
read failure reasons instead of re-tailing.
**Still open:** (1) emulator visual QA completion; (2) commit/push EVERYTHING incl. `log.md` (currently
~29 git-status entries, all uncommitted — run §20 checklist first); (3) confirm GitHub secret
`THREAT_FEED_PRIVATE_KEY_PEM` (P0-1 user action); (4) neural/cloud scope decision for Kotlin (§13 P1-1/P1-9);
(5) README refresh (§17 step 7); (6) optional: MainActivity shell migration to new components.
Scratch logs `_verify*.log`/`_jdk*.log`/`_qa-*.log`/`_versions.log`/`_antigravity*.log` are gitignored
(`.gitignore` lines 61-65 pattern covers `_verify*`/`_jdk*`/`_jlink*` — extend to `_qa*` if cleaning).

### 2026-12-12 — Gap audit refresh (build paused per user; code-verified)
Method: §13 baseline re-read + TODO/FIXME sweep (all hits are in the synced minified bundle
`android\...\assets\public\**` — zero in `mobile\`/`src\` sources) + spot-checks. **Confirmed still open:**
- **P1-1 Neural/embeddings absent in Kotlin** — `Models.kt:393 EnsembleBreakdown` has no neural fields;
  `Models.kt:278 DocumentRecord` has no `embedding`; web has `neuralScore/neuralActive`
  (`scamEngine.ts:373-374`, `finePrintEngine.ts:184-185`, `interfaces.ts:36`, `useCheckWorkbench.ts:145`).
  Guard tile now honestly labeled "On-Device AI · Rules + ML" (cosmetic half of this gap closed).
- **P1-9 Cloud absent in Kotlin** — no Supabase/Drive/Gmail/edge-unshortener code or deps in `mobile\`
  (`build.gradle.kts` deps end at ML Kit/CameraX/Biometric); web adapters exist (`README.md:233-236`
  tree: edgeThreatClient/gmailAutoSync/googleDriveBackup/googleOAuthHelper). Scope decision pending.
- **P2 applicationId clash confirmed** — `mobile\app\build.gradle.kts:12` and `capacitor.config.ts:4`
  both `app.checkfirst.shield` (presumed intentional upgrade-replace, §14).
- **P2 PDF OCR cap confirmed** — `MAX_PDF_OCR_PAGES = 4` (`MediaAndApkBridge.kt:60,147`), raster-only.
- **P2 snapshot fields** — web `schemaVersion: 2` on doc/deadline records (`autoFilingEngine.ts:132`,
  `engines.test.ts` fixtures); Kotlin models lack `schemaVersion/embedding/fileHash` → cross-build
  `.vaultbak`/snapshot import still needs a migration layer (crypto envelope itself aligned).
- **Docs/process gaps:** `README.md` stale (§12 table, now also 15 themes/29 tests); §16 still says
  "15 JUnit / NOT in CI" (now 19 + CI job added — §16 text itself stale); everything incl. `log.md`
  uncommitted; GitHub secret `THREAT_FEED_PRIVATE_KEY_PEM` unconfirmed (user action).
**Closed since §13 written (do not re-list):** P0-1/P0-2/P0-3, P1-2 notifications, P1-3 anomaly,
P1-4 auto-filing, P1-5 PIN limiter, P1-6 dictation, P1-7 previews, P1-8 OCR preprocessing
(`enhanceForOcr`: grayscale+contrast), Guard/Radar/Vault screen migrations.
**Recommended order:** decide neural/cloud scope → commit everything → secret check → README/§16 refresh
→ snapshot migration → PDF cap raise (if needed) → MainActivity shell migration (optional).

### 2026-12-12 — P2 snapshot migration + PDF OCR cap (user-approved, verified)
- **Snapshot migration ✅:** `DocumentRecord` now carries web-parity `embedding`, `fileHash`,
  `imagePreviewDataUrl`, and `schemaVersion=2`; `DeadlineRecord` carries `schemaVersion=2`.
  `schemaVersion` is intentionally the **last** constructor parameter in both records: an earlier
  placement broke positional constructions in `CoreEnginesTest` (`:app:compileDebugUnitTestKotlin`
  FAILED on the first user run), while moving it last restored compatibility. Serializer emits the
  new fields when present; parser defaults missing fields (`schemaVersion→2`, others→null), so old
  Kotlin snapshots and web exports load safely and web-parity fields survive Kotlin copy/export paths.
- **PDF OCR cap ✅:** `MAX_PDF_OCR_PAGES` raised `4 → 12` in `MediaAndApkBridge.kt`, with tradeoff
  documented (raster-only like web scanned path; per-page 14s timeout unchanged; web 35-page path is
  text-layer-only and has no Kotlin equivalent).
- **Tests:** added `snapshotMigrationDefaultsMatchWebRecordShape` and
  `snapshotMigrationPreservesWebParityFieldsThroughCopy`. Fresh XML (`2026-12-12T05:40:52Z`):
  **21 tests, 0 failures, 0 errors** after user-run `BUILD SUCCESSFUL`.
- **Still open after P2s:** neural/cloud scope decision; commit/push all work incl. this log; confirm
  GitHub `THREAT_FEED_PRIVATE_KEY_PEM`; README/§16 refresh; optional MainActivity shell migration.

### 2026-12-12 — Scope decision + threat-feed secret investigation (user-directed)
- **Neural/cloud DECIDED (user): both DEFERRED.** Kotlin ships 2-layer (rules + Naive Bayes ML),
  local-only v1. Rationale: honors §2 constraints ($0, offline-first default), avoids APK bloat +
  account/OAuth surface in the primary Android build, web/Capacitor remain neural/cloud reference.
  Recorded in §13 P1-1/P1-9, §14, §17 step 6. `DocumentRecord.embedding` (P2) stays `null` until/unless
  a future TFLite MiniLM port is explicitly requested.
- **Secret `THREAT_FEED_PRIVATE_KEY_PEM` — evidence it was ABSENT (not merely unverifiable):**
  signing key at bot commits changed every run: `0c7bdd4` (12-01) `…Rp8A6FnNt5S…` →
  `ff1a086` (12-09) `…emJxI03kmsip…` → `9977d3a` (12-11, current HEAD) `…toew1NO…`.
  Stable secret ⇒ identical key every run; rotation ⇒ ephemeral minting each run (old script path).
  Latest run #12 (2026-12-11T19:42:38Z) succeeded under the OLD script, so it proves nothing either way.
  Remote HEAD is still `9977d3a` — **no post-fix bot run has happened yet**.
- **User decision: add a NEW stable Ed25519 PKCS8 PEM secret; accept one key rotation.** Generator
  (fixed 2026-12-12) emits the matching public key to TS+Kotlin+Java and the workflow commits all 3,
  so one post-secret bot run re-syncs every build atomically. **Until the secret exists AND is pushed,
  the next scheduled run will FAIL by design** (script refuses ephemeral minting) — loud failure is
  preferable to silent key drift. Installed builds pinned to `…toew1NO…` will reject the first
  new-key feed (fail-closed, seeds still block) until they update.
- **User action (only path — secrets are write-only, API returns 401 unauthenticated):**
  generate Ed25519 PKCS8 PEM → GitHub repo → Settings → Secrets and variables → Actions → New secret
  `THREAT_FEED_PRIVATE_KEY_PEM` → commit/push the fixed `buildThreatFeed.mjs` + `threat-feed.yml` →
  Actions → Daily Signed Threat Feed Update → Run workflow → verify bot commit touches all 4 files
  (feed + TS + Kotlin + Java keys) with ONE new key, and the following day's run reuses it.
- **Still open:** commit/push everything incl. `log.md`; secret creation + trigger run (above);
  README/§16 refresh; optional MainActivity shell migration.

### 2026-12-12 — Emulator visual QA completed (user: "use emulator, don't push, check app first")
Method (Antigravity pattern, slow/single-step per user pacing rule): existing emulator-5554 reused
(existing 11:10:58 debug APK installed/launched via adb; shared-shell command churn displaced several
attempts — detached/short commands + 90s settles worked). Onboarding dismissed via Get Started tap.
**FLAG_SECURE note:** Screen Privacy Lock defaults ON → `screencap` returns black (verified: 16 KB
black PNG while app PID alive; UI hierarchy dump still readable, package `app.checkfirst.shield`).
Toggled it OFF on the *emulator only* via Guard (switch at [864,2030][1001,2127]) for capture;
physical devices unaffected (default remains ON).
**Verified visually:** Check (SegmentedRow pills, Scan Now + Dictate, Samples, Recent Checks seeds),
Scan Result via Fake Bank SMS sample (High Risk 100, Rules 100 / Bayes ML 100 ScoreBars, URL X-Ray
`hdfc-kyc-verify.xyz` Bloom hit + Trust/Block, THREAT FEED HIT + IMPERSONATION signals — signed-feed
path works on-device), Radar (₹179/mo, 2 Due Soon, 4 reminders), Guard (status strip, toggles,
Privacy & Vault), Vault (search, filters, ₹78,815 30d Spend, 4 seed docs, Scan FAB).
Screenshots: `_qa-priv-off.png`, `_qa-check2.png`, `_qa-radar2.png`, `_qa-vault2.png`, `_qa-sample.png`
(scratch, gitignored). **No push made** (user wants phone check first); commit/push still open.

### 2026-12-12 — Premium-fintech UI core rebuild completed (user-approved full rebuild, themes untouched)
Direction: premium fintech, dashboard-first. **No palette/theme file modified** — all 15 themes (incl.
`midnight-velvet`, `sage-calm`) work unchanged; presentation-only changes on palette tokens + new
`Design.kt` tokens (`CfMotion`, `CfShapes`, `CfGroup`, `CfHero`).
- **v2 component library** (`Components.kt`, additive — v1 APIs preserved): `pressScale` (spring press),
  `GroupedCard`, `GroupedSection`, `GroupDivider`, `CfIconTile`, `ListRow` (incl. `titleColor`/
  `titleTextDecoration` for done-items), `HeroMetric`, `MoneyText`, `CfTextField`, `CfChip` (incl.
  `selectedContainerColor/ContentColor` overrides), `SheetScaffold`. `StaggerItem` upgraded to
  emphasized-decel tween + spring rise. Fixed a missing `}` on `StaggerItem` (compile blocker).
- **Coil 3.2.0** pinned in `mobile\app\build.gradle.kts` (3.7.0 pulls stdlib 2.5.0 metadata,
  incompatible with Kotlin 2.2.10; 3.2.0 declares stdlib 2.1.20). Vault thumbnails + detail preview
  now `AsyncImage` with sized requests + crossfade (replaces manual BitmapFactory decode).
- **Screen migrations (all callbacks/logic preserved):**
  - `MainActivity`: screen transitions → `CfMotion` emphasized decel/accel (320/180ms `Float` tweens).
  - Check: `ScreenScaffold` + `StaggerItem` header, `CfTextField` input (IME search/clear/dictate kept),
    sample `CfChip`s, Recent Checks → `GroupedCard`+`ListRow`+`GroupDivider`+`MoneyText`; QuickActionTile
    press spring. ScanResult: `AppCard` surfaces, UPI/bill amounts → `MoneyText`, URL X-Ray →
    `GroupedCard`+`ListRow`+Trust/Block `CfChip`s (Block keeps danger-solid selected colors).
  - Radar: `HeroMetric` subscription hero, `CfChip` filters/quick actions, reminders → one `GroupedCard`
    of `ListRow`s (countdown text in subtitle, strikethrough done titles, done-toggle kept), both sheets
    → `SheetScaffold`+`CfTextField`+`CfChip` (save parse/defaults + calendar/ICS/copy/share unchanged).
  - Guard: `AppCard` readiness/setup/status, `GroupedSection` toggle groups (`CfIconTile` rows),
    Rules & Tools → `CfChip`/`CfTextField`, APK row → `ListRow`, blocklist sheet → `SheetScaffold`.
  - Vault: search → `CfTextField`, filters → `CfChip`, metric cards → `AppCard`, doc/history lists →
    `GroupedCard` rows (Coil thumbnails, select-mode semantics, mono amounts kept), detail + Spend
    Pulse sheets → `SheetScaffold` (preview/pin/share/analyze/edit/delete/chart/leaks unchanged).
  - Profile: sheets → `SheetScaffold`, settings → `ScreenScaffold`+`GroupedCard`+`GroupDivider`,
    PIN/passphrase → `CfTextField` (password transforms + visibility toggle kept), nav rows → `ListRow`.
    Onboarding sheet → `SheetScaffold` (pager/buttons unchanged).
- **Compile fixes during migration:** `emphasized*Tween<Unit>` → `<Float>` (fade specs); removed one
  excess `}` at each of 6 joints where `ModalBottomSheet{Column{` became `SheetScaffold{` (Check header,
  Profile sheet, Radar ×2, Vault ×2) — each verified by re-reading the joint.
- **Verified (user terminal, Android Studio JBR):** `:app:compileDebugKotlin` ✅; then
  `:app:testDebugUnitTest :app:assembleDebug` ✅ BUILD SUCCESSFUL (1m 39s). Fresh test XML
  `2026-12-12T09:02:53Z`: **21 tests, 0 skipped, 0 failures, 0 errors**.
- **Still open (unchanged):** physical-phone visual check before any push (user rule); GitHub secret
  `THREAT_FEED_PRIVATE_KEY_PEM` still to create; all session work uncommitted/unpushed. Next visual QA:
  reinstall fresh APK on emulator (Privacy Lock off on emulator only for screenshots) or check on phone.

### 2026-12-12 — Visible dashboard-first redesign (user: "it looks intact" → approved visible pass)
User feedback on the consolidation pass: screens looked unchanged. Approved fix: make the hierarchy
visibly dashboard-first. **Still presentation-only** — every ViewModel callback, save/scan/delete/share
behavior, and all 15 theme palettes untouched (`CheckFirstTheme.kt` unmodified; heroes use palette
`accent`/`accentInk` only).
- **New `DashboardHero`** (`Components.kt`): full-accent surface, 24dp radius, on-accent content —
  deliberately far more prominent than `GroupedCard`.
- **Check:** accent hero (scallop badge + headline + ON-DEVICE pill) with 4 live stat tiles
  (shield layers / vault items / Radar tracked / checks); quick actions restructured from a slim
  4-across row into a **2×2 grid** of 104dp tiles with icon chips + subtitles; scan panel gains a
  "New check" header + PRIVATE pill and larger padding.
- **Radar:** subscription hero now on `DashboardHero` (accent fill, on-accent metric), with due-soon /
  protected / active stat tiles added; Scan Bill + filter chips restyled for the hero surface.
- **Guard:** shield hero on `DashboardHero` (20sp extra-bold title, thick on-accent readiness bar)
  plus blocked-sites / DNS ON-OFF / your-rules stat tiles; Permissions pill restyled on-accent.
- **Vault:** new finance hero at top (34sp 30-day spend, saved-items caption, VAULT pill, yearly-subs /
  Radar / scan-log tiles); search, filters, pulse cards, Auto Inbox, grouped docs unchanged below.
- **Shell (`MainActivity`):** top-bar title → headlineSmall ExtraBold; bottom nav selected indicator →
  solid accent with on-accent icon + semibold labels; screen transitions gain a subtle horizontal
  slide (±width/12, ∓width/16) alongside the emphasized fades.
- **Scan Result:** verdict hero on `DashboardHero` — 24sp extra-bold headline, summary in on-accent
  tone, gauge + Rules/Bayes bars moved onto an inner white `p.card` panel for legibility.
- **Compile fixes (this pass):** slide specs `Tween<Int>` → `Tween<IntOffset>` (+ import); Guard/Vault
  hero stat lists typed `List<Pair<String,String>>` (template/`if` elements inferred `Serializable`);
  Vault escaped-quote string template replaced with `.toString()` calls. First re-run reproduced the
  pre-fix errors exactly (stale incremental state) — `:app:clean` resolved it.
- **Verified (user terminal, JBR):** `:app:clean :app:compileDebugKotlin` ✅; then
  `:app:testDebugUnitTest :app:assembleDebug` ✅. Fresh test XML `2026-12-12T11:29:57Z`:
  **21 tests, 0 skipped, 0 failures, 0 errors**.
- **Emulator note:** captures during this pass (`_ui-*.png`, scratch/gitignored) confirmed Check /
  Guard / Vault render the new heroes; cold-start splash captures were an emulator-slowness artifact
  (process alive, no crash in logcat), not an app hang. Privacy Lock was disabled on the emulator only.
- **Still open (unchanged):** physical-phone visual check before push; GitHub secret
  `THREAT_FEED_PRIVATE_KEY_PEM`; all session work uncommitted/unpushed.

### 2026-12-12 — Research-based redo: accent heroes removed, task-first layouts (user: "AI slop" → approved redo)
User rejected the visible-pass result as generic. Research (Apple HIG, Material 3, WCAG target/contrast)
+ screenshot audit agreed: identical accent heroes on every tab destroy hierarchy, vanity stat tiles
duplicate existing data, risk verdicts must use risk colors (not brand accent), nested cards read as filler.
Redo (presentation-only; callbacks/themes untouched):
- **`DashboardHero` deleted** from `Components.kt`; all usages removed (Check/Radar/Guard/Vault/Scan Result).
- **Check:** flat headline + supporting line + one quiet subtle shield-status row ("N of 4 protections on —
  finish setup in Guard"); sources are now a grouped list of rows (Photo/PDF, QR, Paste, APK) instead of
  2×2 tiles; scan panel header simplified (no PRIVATE pill).
- **Scan Result:** verdict panel uses palette **risk colors** (bg tint + fg icon/label); gauge + Rules/Bayes
  bars directly below a hairline divider — no card-on-card nesting.
- **Radar:** neutral card; monthly metric + single due-soon/protected summary line; stat tiles and duplicate
  quick chips removed (filter row below remains).
- **Guard:** neutral readiness card (progress bar only); hero stat tiles removed — status strip below is the
  single source for blocklist/DNS/AI counts.
- **Vault:** finance hero deleted; search is the first item again; spend stays in the pulse card/sheet.
- **Shell:** nav selected indicator back to `accentSoft` pill + accent icon/label (regular weight);
  screen transitions back to emphasized fades only (horizontal slides removed); `CfChip` press-spring
  removed (plain clickable — motion reserved for true pressables).
- **Status:** implemented in one pass; verification = single user-run
  `:app:clean :app:testDebugUnitTest :app:assembleDebug` (pending at time of writing).

### 2026-12-12 — Theme-picker crash fix + placement/architecture pass (user-reported crash)
- **Crash root cause:** `SheetScaffold` wrapped content in a vertically-scrolling `Column`, and the theme
  picker + Guard blocklist sheet put a `LazyColumn` inside it → measured with infinite height →
  `IllegalStateException` on open (app closes when tapping Appearance & Theme). Fix: scaffold keeps the
  single scroll; sheets that need bounded scrolling use `heightIn(max=520.dp)` + own `verticalScroll`
  with plain rows (never `LazyColumn`); swatch indexing made defensive (`getOrElse`).
- **Check placement:** input panel is now the first content (headline → New check → samples → sources →
  recents); shield status row removed (Guard owns setup); sources grouped under an "Other ways to check"
  heading.
- **Radar placement:** countdown restored as a trailing pill badge (urgent = danger tint, done = subtle);
  subtitle back to merchant · date; amount + done-toggle below the pill.
- Guard/Vault structures unchanged (already task-first in screenshots); shell calm-down from the redo stands.
- **Status:** implemented in one pass; verification = single user-run clean build+tests+APK (pending).

### 2026-12-12 — Theme colors fixed on change + Settings greatly expanded (user-reported; awaiting THIS build's verify)
- **User: “theme changes, these colors stay intact” on Radar/Guard screenshots.** Audit found the plumbing
  correct (`themeId → paletteForTheme → LocalCheckFirstPalette`; screens read `p.accent` etc.), but
  `selectTheme` closed the picker and waited for the encrypted Vault write before any repaint — felt stuck,
  and semantic safe/warn/danger colors intentionally don't follow accent.
  **Fix:** live-preview picker (tap = preview without persisting, `Done` = commit, swipe-dismiss = rollback),
  optimistic persist, palette no longer `remember`-cached, and `CheckFirstPalette.riskColors()` now tints
  by accent (light: `accentSoft` blend + accent warn-fg; dark: accent warn bg/fg/border) so Radar/Guard
  verdict pills visibly shift with theme while safe/danger stay readable. **15 palette definitions untouched.**
  Snackbar duration `Long` (Undo window for new Settings clears).
- **Settings was 3 rows; now:** Overview (5 nav rows + on-device summary: counts/PIN/feed) → **Protection & Shield**
  (DNS, Safe-Link Relay, Notification Guard, Screenshot Auto-Scan, Threat-Feed Sync toggles + custom feed URL +
  Scan Screenshots Now), **Privacy & Data** (Auto-Save, Screen Privacy Lock, confirmed Clear Checks/Vault/Radar
  with live counts + Undo), **Security & Backups** (existing PIN/biometric/.vaultbak), **Permissions & Revoke**
  (6 rows: Default Link App, Alert Guard access, Photos/Media, Camera, Microphone, App Notifications — each
  **Grant** or **Revoke / Manage**; special access/VPN revokes open system settings where Android requires
  user confirmation, runtime grants request in-app or open App info for revoke).
- Snapshot: `cameraPermissionGranted/micPermissionGranted/notificationsGranted` added to
  `NativeShieldSnapshot` (defaulted) via `MediaAndApkBridge`; `openNotificationSettings()` added;
  turning Screenshot Auto-Scan off now also clears the pending auto-capture queue.
- **Verification PENDING this build** (user terminal only; shared shell still unreliable): run
  `powershell -ExecutionPolicy Bypass -File .\_build-fresh-emulator.ps1` — expect `BUILD SUCCESSFUL`,
  fresh `CoreEnginesTest` XML 21/21, then on device: CF → Appearance & Theme live-preview repaints instantly;
  Protection/Privacy/Permissions rows work; revoke flows land in system settings.

### 2026-12-12 — Accuracy fix (poster≠bill) + on-device Insights analytics (user-directed, NO external LLM)
User: scanned poster evaluated as bill; analytical output felt random; wants better graphics/understanding;
**hard constraint: no external LLM / no paid API**.
- **Root causes found:** `UnifiedAnalyzer.detectCheckKind` routed any text with ≥3 price-ending lines (or a
  bill cue) to `BILL_MATH` *before* scam/care checks; `AutoFilingEngine.inferDocTypeFromText` forced
  `RECEIPT` on `kind==BILL_MATH`; `saveScannedDocAndReport` defaulted unknown scans to `RECEIPT`;
  auto-file saved `BILL_MATH` even with zero extracted items (the “NEED CLEARER LINES” finding).
- **New `DocumentClassifier.kt`** (deterministic, evidence-gated): bill needs total/tax/invoice cue **and**
  ≥2 item lines; event/poster veto (event language + date/time or pass pricing) beats price lines; tickets
  need PNR/booking/seat evidence; scams always win; low evidence → `UNKNOWN`+LOW + `needsReview` (never
  guessed/filed). Every decision carries `ClassificationEvidence` (label + exact snippet + weight).
  Wired into `UnifiedAnalyzer` (API-stable `detectCheckKind`/`classify`), `AutoFilingEngine`
  (`inferDocTypeFromText`, `shouldAutoFileAnalysis` gates + `reviewReason`, `AutoFileDecision` extended),
  ViewModel scan-save paths (classifier-first typing, honest toasts), and Scan Result “Why this type?” card;
  empty bill splitter hidden unless real items exist.
- **OCR accuracy (`MediaAndApkBridge.enhanceForOcr`):** upscale to ≥1600px long edge (cap 2600), grayscale+
  contrast 1.22, 3×3 sharpen convolution; image path retries raw bitmap when enhanced text <40 chars.
  `RadarEngine` merchant first-line guess now rejects time/price/month-name fragments.
- **New `InsightsEngine.kt` + `InsightsScreen.kt`** (Vault “Insights · 30d Spend” card now opens this,
  replacing thin Spend Pulse sheet; SpendPulse data still shown as key numbers): 6-month spend trend
  (Vico columns + per-month labels), merchant share bars, vault mix, Scan-Log verdict mix, and
  plain-language `InsightItem`s (spend Δ, top-merchant concentration, due-soon, protected value,
  subscription cost, fee mentions, high-risk checks, anomaly mentions) — **every insight shows its evidence**.
- **Tests:** +4 (`posterWithPricesIsEventNotBillAndIsNotAutoFiled`, `realBillStillClassifiesAsBillWithItems`,
  `unknownShortTextNeedsReviewInsteadOfGuessing`, `insightsEngineAggregatesTrendSharesAndEvidence`) →
  **25 total expected**. **Verification PENDING:** same one-shot script; expect `BUILD SUCCESSFUL` + 25/25 XML,
  then device-check: poster scan shows Event/Poster + “not auto-saved”, bill scan still audits, Vault→Insights renders.

### 2026-12-12 — Tier 1+2 accuracy batch (Agent-1, user-directed; still NO external LLM/paid API)
- **OCR (`MediaAndApkBridge.kt` + `androidx.exifinterface:1.3.7`):** EXIF auto-rotate on the gallery
  bitmap path; layout reconstruction from ML Kit blocks/lines/elements + bounding boxes (same-row
  label+price fragments merged, reading order preserved) replacing flattened `res.text` on image +
  PDF + fallback paths; multi-pass OCR (enhanced → raw → Otsu-binarized → 90/180/270 rotation trials
  when sparse) with `OcrVariantChooser` arithmetic refereeing. Bitmap recycle discipline preserved.
  NOT done: Devanagari recognizer (needs new ML Kit script artifact — deferred), maxLongEdge raise.
- **Extraction:** `BillMathEngine` parses `qty × rate [= amount]` table rows (+LINE MATH OFF finding),
  merges orphan label + bare-amount line pairs, OCR-tolerant trailing amounts; `Formatters` gains
  numeric-context-only OCR digit repair (`1O0`→100, `S0`→50; labels untouched), richer
  `parseFlexibleDate` (“15 Dec”, “Dec 15th, 2026”, “next Monday”, “within 10 days”, bare dd/MM,
  plausibility bounds), GSTIN noise stripping in `formatCleanMerchant`, and `extractMerchantHint`
  (Sold-by/Bill-from → UPI `pn=` → GSTIN-adjacent name → email domain) wired into Radar merchant +
  AutoFiling merchant fallback. `DocumentClassifier` price-line regex tolerates the same confusions.
- **Tests:** +5 (`billMathParsesTableRowsAndOrphanLabelPriceLines`,
  `billMathRepairsOcrDigitConfusionsInAmountsOnly`, `ocrVariantChooserPrefersReconcilingVariant`,
  `flexibleDateHandlesOrdinalsMonthDayAndWeekdays`, `merchantHintPrefersLabeledGstinAndUpiPayee`)
  → **30 total expected** (25 prior + 5). **Verification PENDING:** agent shell cannot execute;
  run full `_build-fresh-emulator.ps1` (NOT -SkipBuild — code changed) and expect BUILD SUCCESSFUL
  + 30/30 XML; device-check sideways photo OCR, columnar bill, table bill, poster still Event/Poster.

### 2026-12-12 — Declutter (screenshot) + theme-completeness batch (Agent-1, user-directed)
User screenshot: Recent Checks rows = 3-line text walls ("right now i just proceed with this script…"
snippet wrapped unbounded); verdict pills "themes not implemented completely".
- **Root causes:** Check subtitle concatenated kind·date·**120-char snippet** into `ListRow` whose
  `maxLines=2` had **no overflow** → wrap wall. Vault Scan Log rows had no icon tiles (inconsistent
  with Check). Themes: palettes verified complete (no hardcoded colors outside theme file), BUT
  popup windows (sheets/dialogs) resolve Material defaults from the popup-captured scheme, not the
  live palette — Agent-2 audit P0 #3 — and all 6 dark palettes shared one fixed green/amber/red
  risk set, so dark themes barely differed.
- **Declutter:** `ListRow` defaults now `titleMaxLines=1`/`subtitleMaxLines=1` + Ellipsis (params
  overridable); Check Recent Checks subtitle = kind·date only (snippet dropped, tap opens full
  text); Vault Scan Log rows gain kind icon + risk-tinted tile (parity with Check). All grouped
  rows across the app benefit automatically.
- **Themes:** new `ThemedSurface` (Components.kt) re-provides current palette + palette-derived
  `ColorScheme` (`remember(p)`) inside popups; `SheetScaffold` content wrapped → all 9 sheets
  (theme picker, Insights, onboarding, guard, radar, vault…) track the LIVE theme incl. preview.
  Both `AlertDialog`s + `QrScannerDialog` wrapped the same way (QR buttons previously used
  unthemed Material defaults); QR backdrop `Color.Black`→`p.canvas`, denied-permission text
  `Color.White`→`p.textMain`, danger buttons `Color.White`→`p.accentInk`. Dark `riskColors` now
  blends bg toward `accentSoft` (0.55) like light; light scheme `surfaceContainerLowest=Color.White`
  →`p.card`, `onError`→`p.accentInk`. 15 palette definitions untouched.
- **Verification PENDING:** ONE full build covers Tier 1+2 + this batch — run
  `_build-fresh-emulator.ps1` (NOT -SkipBuild), expect BUILD SUCCESSFUL + 30/30 XML; device-check:
  Recently Checks rows single-line, theme picker repaints sheets live, dark theme verdict pills
  visibly tinted, poster still Event/Poster.

### 2026-12-12 — Declutter/theme round-2 (Guard + Radar screenshots, Agent-1)
User screenshots showed round-1 missed the custom rows: Guard hero title wrapped beside the
Permissions pill, OFF switch washed out white (bare Material `Switch()`), neutral "Tap to enable"
+ "Rules + ML" painted alarm-red; Radar extended Add FAB covered the last card's amount, all
urgent pills identical danger-pink ("Tomorrow" = "1d overdue"), chips clipped mid-word, header
copy implied the mixed list was subscriptions-only.
- **Fixes:** palette-themed `CfSwitch` at all 3 bare switch sites (verified zero remain);
  Guard hero title/caption 1-line ellipsis; neutral states → muted/main text; Guard/Profile
  toggle rows capped (title 1, subtitle 2); Radar bottom clearance 96→128dp; countdown pills
  3-tier (overdue/today HIGH, 1–3d WARN, later LOW via CountdownInfo.overdue); chip-row end
  padding; header sub-caption splits subscriptions vs tracked reminders. `log.md` round-1 entry
  above + `chat.md` round-2 entry have full detail.
- **Verification PENDING:** same single full build — expect BUILD SUCCESSFUL + 30/30 XML;
  device-check Guard hero row, OFF-switch legibility (light themes), Radar FAB clearance,
  pill tiers (overdue vs tomorrow vs 14d), poster still Event/Poster.

### 2026-12-12 — Full security audit (read-only, Agent-1)
Scope: `mobile/app` manifest/build/crypto/VPN/listener/gatekeeper/feed/media-bridge/ViewModel. No source edits; Gemini MAIN was mid-build. Full findings + file:line in `chat.md` audit entry (Agent-1, claim row line 64).
- **Posture (strong):** `allowBackup=false`, non-exported VPN/FileProvider, system-bound services, Ed25519 feed verify + rollback reject + HTTPS/public-host/no-redirect sync, PBKDF2-210k + Keystore AES-GCM vault, `isSafeExternalUri`, bounded PDF/ZIP/DNS parsers, persistent rate limiter, locked-deferred intents, `FLAG_SECURE` default.
- **P1:** (1) PIN lock UI-only, no Kotlin auto-relock (web 60s parity missing); (2) exported SEND/VIEW auto-files into Vault with no confirmation when unlocked; (3) auto-capture queue plaintext in SharedPreferences.
- **P2:** no 20MB pre-decode cap (images/APK copy); limiter `apply()` durability; WEAK biometric + no crypto-bound key; notifications default visibility; unsigned release.
- **P3:** feed equal-timestamp replay/no max-age; `shareCacheFile` filename; plain-UDP DNS forwarding (documented tradeoff); unauthenticated `checkfirst://` nav.
- **Next:** Gemini claims fix batches S1 (relock+biometric) → S2 (intent confirm + queue encryption) → S3 (caps/commit/visibility/freshness/sanitize) after the 30/30 build; device-verify each.

### 2026-12-12 — Security fixes S1–S3 implemented (Agent-1, user-ordered; verification pending)
All 12 audit findings addressed in Kotlin `mobile/` (full detail + Gemini device-check list in `chat.md` results entry). Highlights: 60s auto-relock + STRONG-only biometric; exported intents analyze-only (no silent auto-file); auto-capture queue Keystore-sealed (legacy plaintext migrates once, 7d TTL, fail-closed); 20MB/200MB input caps + sampled decode; limiter `commit()`; notification VISIBILITY_PRIVATE (+ redacted scam-alert public version); conditional release signing via gitignored `mobile/keystore.properties` (+ example file, no secrets committed); feed freshness window (+24h/−30d); `shareCacheFile` sanitize+sweep; DoH-first DNS forwarding with UDP fallback + txid checks; `BROWSABLE` dropped from `checkfirst://` and external `tab=vault` route removed. Static-verified only — Gemini/user terminal runs the ONE full build (expect 30/30).

### 2026-12-12 — Security-fix self-review corrections (Agent-1)
Closed the shared-file auto-file path (`inspectPickedFileUri` now takes `allowAutoFile`; external SEND passes false) and added explicit peer-cert hostname verification to the DoH socket (pinned-IP layering doesn't verify names by itself). Braced the Gradle signing assignment. Static-verified; Gemini/user terminal still runs the single full build (expect 30/30).



### 2026-12-13 — Full verification build + S1–S3 compile & Lint fixes (Gemini Antigravity)
- Fixed 4 compile errors from interrupted S1–S3 edits (`NativeUrlFastGuard.kt` const init order, `mobile/app/build.gradle.kts` `java.util.Properties` import, `LocalDnsShieldVpnService.kt` `SSLSocketFactory` cast, `MediaAndApkBridge.kt` `finally` block) and all 6 Android Lint errors in `DeadlineNotifier.kt` (`Build.VERSION_CODES.O` guard + `SecurityException` catch).
- **Verified:** `:app:testDebugUnitTest --rerun` **30/30** passed (`0` skipped/failed/errors, `2026-12-13T08:08:06.257Z`); `:app:assembleDebug` **BUILD SUCCESSFUL** (`app-debug.apk`, `47,865,212` bytes); `npm test` **29/29** passed; `_build-fresh-emulator.ps1 -SkipBuild` booted `Medium_Phone_API_37.0`, installed APK, and launched `app.checkfirst.shield/.MainActivity`. Re-run of `:app:lintDebug` stalled at `:app:lintAnalyzeDebugUnitTest` after fixing `DeadlineNotifier.kt`; interactive device/emulator QA remains pending.
- **2026-12-13 (Quick-boot S1–S3 device check):** Verified external `ACTION_SEND` delivery (`Status: ok`, PID `2652`, zero crashes) and `shared_prefs/checkfirst_shield_prefs.xml` (`auto_captured_json=[]`) on `Medium_Phone_API_37.0`, then shut down emulator cleanly before commit & push.

### 2026-12-13 — Resumption: Gemini BUILD RESULT accepted, security claim released (Agent-1)
Gemini verified the combined batch: Kotlin 30/30, web 29/29, assembleDebug green, emulator install/launch + SEND-share smoke + empty encrypted queue confirmed; Gemini also fixed 4 compile errors and all 6 `DeadlineNotifier.kt` lint errors. Agent-1 released the S1–S3 claim. Remaining (Gemini/user): clean final lintDebug report (host JVM crashes), full interactive device QA, commit/push.

- **2026-12-13 (Insights 2.0 + NeuralHybridEngine + ML Kit Scanner/Devanagari/Labeling):** Added `NeuralHybridEngine` (128-dim embedder + 16→12→6 MLP), upgraded `InsightsEngine` (MoM velocity, 3-mo rolling baseline, burn-rate forecast, Z-score spend outliers, exposure indices) and `InsightsScreen` (KPI strip, Vico combo bar+line chart, animated Canvas Donut charts), and wired ML Kit Document Scanner, Devanagari OCR fallback, and Image Labeling. Verified `:app:testDebugUnitTest --rerun` **33/33** passed (`2026-12-13T14:00:27.534Z`) and `:app:assembleDebug` **BUILD SUCCESSFUL**.
- **2026-12-13 (F1–F13 security residuals completed & verified, Gemini Antigravity):** Finished `forwardDohDns` pre-connect `protect()`, peer-cert `certHostnameMatches`, `readBounded`/`extractHttpBody` + `finally` cleanup (`LocalDnsShieldVpnService.kt`), `KEY_AUTO_QUEUE_CORRUPT` cleanup + Guard diagnostic banner (`CheckFirstViewModel.kt`, `GuardScreen.kt`), Gradle partial-signing fail-fast (`mobile/app/build.gradle.kts`), and `SecurityFixesTest.kt`. Verified `CoreEnginesTest` **33/33** + `SecurityFixesTest` **4/4** (**37/37** total, `0` failures/skipped) and `:app:assembleDebug` **BUILD SUCCESSFUL**.
- **2026-12-14 (Post-`76a26a8` review follow-up hardening, Gemini Antigravity):** Implemented fail-closed UDP `protect()`, `HttpDnsParser` (`>=12B` + QR bit + TXID + 4s deadline), 25 MB `.vaultbak` restore cap + salt/IV/key wipe, explicit Guard `"Clear preserved queue"` + non-destructive peek/pop drain, `ScreenshotWatcherWorker` flag re-check + `DATE_ADDED, _ID` sort, `sanitizeShareFileName` 120-char/whitespace fix, `classifyImageScene` wiring, `BiometricUnlockKey.consumeProof` return fix, scoped Gradle release signing guard, `.continue/` in `.gitignore`, and expanded `SecurityFixesTest.kt`. Verified `CoreEnginesTest` **35/35** + `SecurityFixesTest` **6/6** (**41/41** total, `0` failures/skipped) and `:app:assembleDebug` **BUILD SUCCESSFUL**.
- **2026-12-14 (DiagnosticLog + Storage Recovery UI + Android CI, Gemini Antigravity):** Added category-only `DiagnosticLog` ring buffer (`core/utils/DiagnosticLog.kt`) + Guard Diagnostics card, replaced dead-end storage-error screen in `MainActivity.kt` with `.vaultbak` restore + 2-step `resetCorruptVault()`, added `:app:lintDebug` + dummy-signed `:app:assembleRelease` to `.github/workflows/ci.yml`, and expanded `SecurityFixesTest.kt`. Verified `CoreEnginesTest` **35/35** + `SecurityFixesTest` **7/7** (**42/42** total, `0` failures/skipped) and `:app:assembleDebug` **BUILD SUCCESSFUL**.
- **2026-12-14 (Snackbar SharedFlow + Legacy Capacitor `android/` Freeze, Gemini Antigravity):** Migrated `SnackbarRequest` from `CheckFirstUiState` into a buffered `SharedFlow` (`CheckFirstViewModel.snackbarEvents`, collected in `MainActivity.kt`) so UI state holds no lambdas. **Architecture decision:** the legacy Capacitor `android/` tree is explicitly **FROZEN (maintenance-only / not shipped)** — all new Android security, ML Kit, and UI development targets the dedicated native Kotlin app in `mobile/` exclusively.
- **2026-12-14 (Wipeable `CharArray` passphrase + 8-char export minimum, Gemini Antigravity):** Added wipeable `CharArray` overloads and `finally` zeroing in `VaultBackupCrypto.kt` & `CheckFirstViewModel.kt`, bumped new `.vaultbak` export minimum to 8 chars (`MIN_EXPORT_PASSPHRASE_LEN = 8`, keeping restore compatible at `>=4`), and added live passphrase strength feedback in `ProfileScreensAndSheets.kt`. Queued for next combined verification build.
- **2026-12-14 (`MAX_BITMAP_PIXELS` cap + `SecurityFixesTest` expansion, Gemini Antigravity):** Added `MAX_BITMAP_PIXELS = 12_000_000L` and `sampleSizeForDimensions` to `MediaAndApkBridge.decodeBitmapBounded`, plus unit tests in `SecurityFixesTest.kt` covering pixel-cap sampling, `isDeclaredOversize`, `CharArray` zeroing, and 8-char backup export enforcement. Queued for combined verification build.
- **2026-12-14 (Insights 2.0 Neural Near-Duplicate Clusters, Gemini Antigravity):** Wired `NeuralHybridEngine` 128-dim cosine similarity into `InsightsEngine.compute()` (`duplicateClusters`, ≥78% match across recent 40 docs) and rendered `"Possible duplicate scans (Neural)"` cards in `InsightsScreen.kt`, with unit test in `SecurityFixesTest.kt`. Queued for combined verification build.
- **2026-12-14 (Consolidated P1 #1–#5 + P2 wins & Combined Build, Gemini Antigravity):** Ported web threat-feed freshness/rollback (`bloomThreatEngine.ts`), fail-closed E2EE cloud sync (`supabaseSyncAdapter.ts`), bounded/no-redirect web feed fetch + `isSafeFeedUrl` (`edgeThreatClient.ts`), `unencryptedStorageFallback` visibility (`localVaultAdapter.ts`), normalized web `cosineSimilarity` (`vaultSearchEngine.ts`), read-based `ApkInspector` manifest gate + `64 MiB` inflation budget (`ScamAndGuardEngines.kt`), `SharedPreferences` caching (`NativeUrlFastGuard.kt`, `AuthRateLimiter.kt`), integer permille forecast (`InsightsEngine.kt`), `DocumentEngines.SENTENCE_SPLIT_REGEX`, and frozen `android/` CI removal (`.github/workflows/ci.yml`). Verified **53/53** Kotlin unit tests (`CoreEnginesTest` 42/42 + `SecurityFixesTest` 11/11), **30/30** web tests (`npm test`), and `:app:assembleDebug` **BUILD SUCCESSFUL**.
- **2026-12-14 (Follow-up Gaps A–C, Gemini Antigravity):** Extended `edgeThreatClient.isSafeFeedUrl` to full Kotlin parity (port 443, no `_`/backslash/whitespace/trailing dot/`.localhost`, `<= 2048` chars), enforced it in `getConfiguredThreatFeedUrl` + `syncLocalThreatFeed`, added streaming `readResponseTextBounded` (`getReader()` 512 KB cap + `reader.cancel()`), and made `LocalVaultAdapter.persist()` fail closed in-memory when `deviceKey == null`. Verified `npm run typecheck` (`0` errors) and `npm test` (**30/30** passed).
- **2026-12-14 (Phase 2 U1 + U5, Gemini Antigravity):** Added deterministic `scoreOcrQuality` + `OcrConfidenceTier`/`OcrExtractionResult` + `extractDocumentOcr` + `DiagnosticCategory.OCR_LOW_CONFIDENCE` in `MediaAndApkBridge.kt`/`DiagnosticLog.kt`/`CheckFirstViewModel.kt`, and format-aware QR handling (`formatStructuredBarcode` / `formatBarcode` for `TYPE_WIFI`, `TYPE_URL`, `TYPE_SMS`, `TYPE_PHONE`) in `MediaAndApkBridge.kt` & `SharedComponents.kt`. Verified `:app:testDebugUnitTest --rerun :app:assembleDebug` (**57/57** Kotlin unit tests: `CoreEnginesTest` 42 + `SecurityFixesTest` 15).
- **2026-12-14 (Phase 2 U2 + U3, Gemini Antigravity):** Added PIN-safe `RadarAppWidgetProvider` + `RadarWidgetRefreshWorker` + `ShortcutManagerCompat` dynamic shortcuts (`Scan Bill`, `Check Link`), `data_extraction_rules.xml` / `backup_rules.xml` (cloud backup disabled; device-transfer limited to non-secret `checkfirst_ui_prefs.xml`), and `.vaultbak` restore preview modal (`BackupRestorePreview` + `AlertDialog` counts before overwrite). Verified `:app:testDebugUnitTest --rerun :app:assembleDebug` (**58/58** Kotlin unit tests: `CoreEnginesTest` 42 + `SecurityFixesTest` 16).
- **2026-12-14 (Phase 2 U4, Gemini Antigravity):** Accessibility pass: upgraded interactive icons/chips (`MainActivity.kt`, `GuardScreen.kt`, `ProfileScreensAndSheets.kt`) to ≥48dp touch targets, added merged semantics + `stateDescription` to `RiskBadgePill`, `GuardToggleRow`, and `SettingsToggleRow`, relaxed `maxLines = 1` → `2` for 1.3×+ font scaling, and added `AppPreferences.largeTextEnabled` (1.25× `LocalDensity.fontScale` override + Settings toggle). Verified `:app:testDebugUnitTest --rerun :app:assembleDebug` (**59/59** Kotlin unit tests: `CoreEnginesTest` 42 + `SecurityFixesTest` 17).
- **2026-12-15 (Phase 2 U6 + U7 + U8 + VaultBackupCrypto fix, Gemini Antigravity):** Added local-only `CorrectionMemory` (merchant→`DocType` tiebreak on non-confident evidence + Privacy clear), `Capabilities` free-tier seam mirror, `Tier0HarnessTest` (100 synthetic labeled fixtures + golden web-export v2 JSON round-trip), `DocumentClassifier.CARE_CUE_CI` `500mg`/`Tab`/`prescription` fix, and replaced `VaultBackupCrypto.extractJsonString` recursive regex with an iterative scan (fixing `StackOverflowError` on >1.5 KB backups). Verified `:app:testDebugUnitTest --rerun :app:assembleDebug` (**64/64** Kotlin unit tests: `CoreEnginesTest` 42 + `SecurityFixesTest` 17 + `Tier0HarnessTest` 5).
- **2026-12-15 (Audit-#2 P1 + P2 hardening batch, Gemini Antigravity):** Added release-signing fail-fast in `mobile/app/build.gradle.kts` + `apksigner verify` canary in `.github/workflows/ci.yml`, integer money helpers (`splitMinorEvenly`, `monthlyEquivalentMinor`, `formatMinorInputString`) in `Formatters.kt` / `CheckScreen.kt` / `RadarScreen.kt`, web `unencryptedStorageFallback` banner (`src/core/ports/interfaces.ts`, `src/App.tsx`), `supabaseSyncAdapter.ts` `schema_version: 2`, `VaultBackupCrypto` key allowlist, cached `uiTransferPrefs` (`VaultStorageAndRepo.kt`), cached `InsightsEngine` embeddings, and `data_extraction_rules.xml` lint fix. Verified `npm run typecheck` (`0` errors), `npm test` (**30/30**), and `:app:testDebugUnitTest :app:lintDebug :app:assembleDebug :app:assembleRelease` (**65/65** Kotlin tests, `0` lint errors, R8 signed release green).
- **2026-12-15 (Audit #3 P1–P3 batch, Gemini Antigravity):** Wired `DiagnosticLog` into silent `MediaAndApkBridge` / `LocalDnsShieldVpnService` failure paths, aligned `parseSnapshotJson` timestamps to `optString` fallback, wired `Capabilities.current()` into `InsightsEngine` & `RadarAppWidgetProvider`, added `queryEmbedding` semantic boost to `VaultSearchEngine.search`, added `weeklyHealthSummary` in `InsightsEngine` / `InsightsScreen`, added `"Export summary"` in `GuardScreen` (`DiagnosticLog`), and expanded `Tier0HarnessTest` to **120** fixtures (including **20 noisy OCR variants**). Verified `:app:testDebugUnitTest :app:lintDebug :app:assembleDebug` (**67/67** Kotlin tests, `0` lint errors).
- **2026-12-15 (Audit #4 P1–P3 batch, Gemini Antigravity):** Added R8 keep rules + `mapping.txt` CI canary for `RadarAppWidgetProvider` & `RadarWidgetRefreshWorker`, `pruneOrphanPreviewFiles` on load/restore, tolerant `parseSnapshotJsonWithStats` w/ `SNAPSHOT_RECORD_SKIPPED`, removed `rawSnapshotJson` from `BackupRestorePreview`/`CheckFirstUiState`, skipped unchanged `mutate` syncs, made `exportSnapshotJson` fail loud when unloaded, added `CheckFirstSmokeTest` (`androidTest`), cross-documented web/Kotlin semantic thresholds, rendered scam `f.excerpt` cues (`CheckScreen`), added Vault `DocType` edit (`CorrectionMemory`) + `queryEmbedding` + recent search chips (`VaultScreen`). Verified `npm run typecheck` (`0` errors), `npm test` (**30/30**), and `:app:testDebugUnitTest :app:lintDebug :app:assembleDebug :app:assembleRelease` (**68/68** Kotlin tests, `0` lint errors, signed R8 release + `mapping.txt` canary green).
- **2026-12-15 (Audit #5 Stage 0, Gemini Antigravity):** Cached `correctionPrefs` + `synchronized(correctionLock)` RMW, added `requestRefresh` to `resetCorruptVault`, added `restore_interrupted` recovery, distinct `"Expiry Radar disabled"` widget state, 500-doc seal benchmark (`382ms`), `load_skipped_<n>` on load skips, moved `vault_recent_queries` to excluded `checkfirst_vault_recents`, replaced `pendingIncomingIntent` with `DeferredIntentPayload` (4k cap, 7d TTL), hardened `ThreatFeedSyncWorker.isSafeFeedUrl` + wired into `setCustomFeedUrl`, added integer permille tax-% (`DocumentEngines`), atomic `popFirstIfMatches` (`NativeUrlFastGuard`), `safeUnshortenUrlViaEdge` fetch discipline, `detectCheckKind` 6-prompt parity test + no-IDB-write test, and removed unused `androidTest` placeholder (D4 decision). Verified `npm run typecheck` (`0` errors), `npm test` (**31/31**), and `:app:testDebugUnitTest :app:lintDebug :app:assembleDebug` (**71/71** Kotlin tests, `0` lint errors).
- **2026-12-15 (Stage 1 + Stage 2A `G1`–`G4` & `F-b`, Gemini Antigravity):** Implemented `FINAL-P1.1` (`resetVaultStorage` trust-domain sync + preview prune), `FINAL-P2.1` (`restore_interrupted` moved to excluded `checkfirst_vault_recents`), `G1` (recurring deadline rollover + `+1d/+3d/+7d` snooze in `VaultStorageAndRepo`/`CheckFirstViewModel`/`RadarScreen`), `G2` (trashed-preview retention, `purgeDeleted`, `"Deleted Items (n)"` restore/purge dialog in `ProfileScreensAndSheets`), `G3` (`last_backup_at_ms` -> `Last backup: <age>` in `ProfileScreensAndSheets`), `G4` (Radar select-mode batch `Done (n)`/`Delete (n)`), and `F-b` (neural duplicate `"Keep both"` + `"Remove older"` in `InsightsScreen`/`VaultScreen`/`CheckFirstViewModel`). **Builds skipped per user instruction (static-verified only).**
- **2026-12-15 (Remaining Stage 1 `F-a`..`F-g` + Stage 2B `H1`/`H4`/`H5`/`H6` + Locale Currency, Gemini Antigravity):** Added `CorrectionMemory` override hook (`F-a`), filtered `.vaultbak` export (`F-c`), Guard clipboard-on-open toggle (`F-d`), `strings.xml` widget/feature resources (`F-e`), Radar→Vault doc deep link (`F-f`), small/compact widget layout + `onAppWidgetOptionsChanged` (`F-g`), Vault `#tag` chips & tag editor (`H1`), saved search/filter presets (`H4`), `DeadlineNotifier` **Snooze +1d** / **Done** actions (`H5`), union-by-id restore **Merge** (`H6` + `F-g` spec in `chat.md`), and `Formatters.defaultCurrencyForLocale()` + `preferredCurrency` selector. **Builds skipped per user instruction (static-verified only).**
- **2026-12-16 (Combined Build & Test Verification, Gemini Antigravity):** Fixed `TextButton` import in `InsightsScreen.kt`, `Formatters` package import in `ProfileScreensAndSheets.kt`, and `insightsCurrencyTotalsStayGroupedAndPrimaryFirst` minor-unit sort assertion order in `FeatureEnginesTest.kt` (`INR`, `JPY`, `USD`). Verified `npm run typecheck` (`0` errors), `npm test` (**31/31**), and `.\gradlew.bat :app:testDebugUnitTest :app:lintDebug :app:assembleDebug` (**84/84** Kotlin tests: `CoreEnginesTest` 46, `FeatureEnginesTest` 9, `SecurityFixesTest` 21, `Tier0HarnessTest` 8; `0` lint errors; `assembleDebug` green).
- **2026-12-18 (Global-Market Locale, Regional Tax & Web Parity, Gemini Antigravity):** Added locale-aware `Formatters.formatShortDate`, global tax/currency cues (`HST`/`PST`/`QST`/`TVA`/`MWST`/`IVA`, `¥`/`₩`) in `DocumentEngines.kt`, Hindi (`values-hi/strings.xml`) & Spanish (`values-es/strings.xml`) translations (`translatable="false"` on `package_name`/`custom_url_scheme`), and web parity (`buildVaultCsv`/`downloadVaultCsv`, `sortVaultDocuments`, `past N months`/`this year`/`before` date search, and **Sort** + **Export CSV** in `VaultTab.tsx`). Verified `npm run typecheck` (`0` errors), `npm test` (**32/32**), and `.\gradlew.bat :app:testDebugUnitTest :app:lintDebug :app:assembleDebug` (**85/85** Kotlin tests, `0` lint errors, `assembleDebug` green).
- **2026-12-18 (PDF/ZIP Bundles, 30d Auto-Purge, Privacy Summary, Diagnostics Viewer, Platform Polish & Recap, Gemini Antigravity):** Added `ClaimBundleExporter` (`PdfDocument` + `ZipOutputStream`), `VaultScreen` **PDF**/**ZIP**/**HTML**/**CSV** select actions, `autoPurgeTrash30d` + `purgeExpiredTrash()`, **Privacy Nutrition Summary**, in-app `DiagnosticLog` **View Log** dialog, per-app **App Language** picker (`AppCompatDelegate`), `<monochrome>` adaptive icon, `enableOnBackInvokedCallback="true"`, and **On-Device Recap** in `InsightsEngine`/`InsightsScreen`. Verified `.\gradlew.bat :app:testDebugUnitTest :app:lintDebug :app:assembleDebug` (**86/86** Kotlin tests, `0` lint errors, `assembleDebug` green).
- **2026-12-19 (5-Change Batch: Duplicate Prompt, Two-Pane Tablet, Currency/Merchant Search, Web Parity & Release R8, Gemini Antigravity):** Added `PendingDuplicateSave` pre-save confirmation (`CheckFirstViewModel`/`MainActivity`), `screenWidthDp >= 840` two-pane layouts (`VaultScreen`/`RadarScreen`), currency-symbol + amount search (`VaultSearchEngine`/`vaultSearchEngine.ts`) + merchant facet chips (`VaultScreen`), web **Trash**/**+ Save Filter**/**On-Device Recap** (`VaultTab.tsx`) + recurring **Rollover**/**+1d Snooze** (`RadarTab.tsx`). Verified `npm run typecheck` (`0` errors), `npm test` (**32/32**), `:app:testDebugUnitTest :app:lintDebug :app:assembleDebug` (**87/87** Kotlin tests, `0` lint errors), and dummy-signed `:app:assembleRelease` (`minifyReleaseWithR8` + `lintVitalRelease` green).
