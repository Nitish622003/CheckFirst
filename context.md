# CheckFirst — Master Context & Living Engineering Log

> **Purpose:** Single source of truth for any developer or AI agent joining this repository. Captures the product identity, non-negotiable constraints, current implementation status, remaining goals, architecture, and exact file map.

---

## 1. Product Goal & Vision
* **Product Name:** **CheckFirst**
* **Core Mission:** Give everyday people (**ages 20 to 70+**, non-technical consumers) a calm, trustworthy, daily-use pocket safeguard that:
  1. **Checks before you pay, sign, or click (`#7`)** — catches scam links/SMS/WhatsApp lures, verifies itemized bill arithmetic & hidden fees, and exposes fine-print traps.
  2. **Tracks deadlines automatically (`#2`)** — monitors free trials, return windows, subscriptions, and warranties with timely `.ics`/local alerts.
  3. **Remembers everything privately (`#4`)** — instant semantic + keyword search across saved bills, train/flight tickets, leases, and scanned receipts.
* **Persistent Customer Safety:** Customer **Sign Up / Log In** + Cloud Sync ensures user Vault documents, Radar deadlines, and Check history are **never lost** if they uninstall/reinstall the app or switch phones.

---

## 2. Hard Engineering & Design Constraints
1. **Zero LLM / Zero Paid AI Token Charges:**
   * **Never** call paid LLM APIs (OpenAI, Gemini, Anthropic, etc.).
   * Instead, combine **Deterministic Rule/Math Engines + Classical Machine Learning (TF-IDF + Naive Bayes / Logistic Scoring) + On-Device Neural Networks (`@huggingface/transformers` quantized `Xenova/all-MiniLM-L6-v2` ONNX running locally in a Web Worker via `onnxruntime-web`) + Adaptive CV Image Pre-Processing + Local OCR (`Tesseract.js` / `PDF.js` / Native ML Kit later)**.
2. **Free-Tier Cloud & Storage ($0/month):**
   * Auth & Cross-Device Sync built behind `IAuthProvider` & `ISyncEngine` ports targeting **Supabase Free Tier** (Email/Password, Google OAuth, Postgres with strict Row-Level Security).
   * Works seamlessly in **Local/Offline Mode** even when Supabase `.env` keys are absent, and seamlessly upgrades local scans into a user's cloud account upon signup.
3. **Zero AI-Slop Luxury UI Standard:**
   * **Strictly banned:** generic purple/neon gradients, identical boxy cards where "themes" only swap hex codes, or bloated uninspired layouts.
   * **Required:** true **structural theme differentiation** (distinct font pairings via bundled `@fontsource`, distinct border geometry, distinct surface materiality like smoked glass vs linen stationery vs Swiss grid vs stitched leather, distinct layouts, and custom SVG gauges/split-screen inspection).
4. **Ports & Adapters (Hexagonal Architecture):**
   * UI never directly couples to storage, OCR, neural engines, or auth SDKs; everything wires through `src/adapters/registry.ts` so upgrading from free local to future Capacitor native or paid Pro features requires **zero UI rewrites**.

---

## 3. Feature Goals & Progress Log

### Milestone A — Initial Blueprint & Prototype (Completed)
* [x] Brainstormed consumer-first ideas (`brainStorm.md`), zero-LLM engine plans (`implementation.md`), security & scale architecture (`techStack_architecture.md`), DB schema (`product_design_and_schema.md`), product copy (`product_positioning.md`), and design research (`ui_design_and_themes.md`).
* [x] Created initial `.gitignore` (tracking `.md` docs, ignoring `node_modules/`, `dist/`, `.env*`, `*.vaultbak`).
* [x] Pushed initial scaffold commit (`6377832`) to `https://github.com/Nitish622003/CheckFirst.git`.

### Milestone B — Production Refurbishment: Real ML + Neural + Auth + Luxury UI (Completed & Verified)
* [x] **B1. Real ML + Neural Network Identification Engine (Zero LLM):**
  * [x] Web Worker running `@huggingface/transformers` (`Xenova/all-MiniLM-L6-v2` quantized `q8` ONNX) with progressive model download & local Cache API persistence (`src/workers/neural.worker.ts`).
  * [x] Neural Semantic Prototype Scorer for `#7` (classifies paraphrased scams & deceptive contract clauses even when exact keywords differ from regex).
  * [x] Classical ML Classifier (`src/core/engines/mlClassifier.ts`, Naive Bayes TF-IDF unigram+bigram scorer) combined via **3-Layer Hybrid Confidence Ensemble** (`Deterministic Rules + Classical ML + Neural Similarity`).
  * [x] Canvas Computer-Vision Image Enhancer (`src/core/engines/imagePreprocessor.ts`: grayscale, contrast stretch, sharpening) before OCR, plus live photo preview.
  * [x] URL Forensic X-Ray (`src/core/engines/urlForensics.ts`: scheme, subdomain impersonation highlight, punycode check, tracker parameter stripper `utm_*` / `fbclid` / `gclid`).
  * [x] Interactive Bill Math Workbench (`src/ui/tabs/CheckTab.tsx`: toggle optional fees/lines, compute fair total, split across `1..6` people).
* [x] **B2. Customer Auth & Reinstall-Safe Cloud Persistence:**
  * [x] `IAuthProvider` & `ISyncEngine` ports (`src/core/ports/interfaces.ts`).
  * [x] Supabase Auth + Postgres RLS schema (`supabase/schema.sql`) supporting Email/Password, Google OAuth, Password Reset, and pull/push delta sync (`src/adapters/auth/hybridAuthAdapter.ts`, `src/adapters/sync/supabaseSyncAdapter.ts`).
  * [x] Built-in Local Account / Guest-to-Account upgrade path + `AuthModal` so local items migrate into the customer's account on signup.
  * [x] Upgraded local storage from `localStorage` (5 MB limit) to **IndexedDB** (`checkfirst_vault_db` v2) supporting compressed receipt image previews, neural 384-d embeddings, and Check History logs.
* [x] **B3. True Structural Luxury UI Refurbishment (CheckFirst Brand):**
  * [x] Rebranded completely from `ClearLedger` -> **CheckFirst**.
  * [x] Bundled local luxury font packages (`@fontsource/cormorant-garamond`, `@fontsource/plus-jakarta-sans`, `@fontsource/jetbrains-mono`).
  * [x] Built **6 genuinely distinct structural themes** (`src/themes/themes.ts` + `src/index.css`):
    1. `atelier-ivory` *(Signature Editorial Paper)*
    2. `sovereign-noir` *(Ultra-Luxury Frosted Obsidian & Brass Refraction)*
    3. `cashmere-brass` *(Boutique Borderless Linen Stationery)*
    4. `velvet-oxblood` *(Heritage Stitched Cordovan & Rose Gold)*
    5. `swiss-cobalt` *(Braun/Leica Razor Grid & Monospace Precision)*
    6. `clarity-max` *(50+ Pure 21:1 Contrast & Large Touch Targets)*
  * [x] Built responsive **Desktop Atelier Sidebar + Split-Pane Inspector** & **Mobile Luxury Dock** (`src/App.tsx`) with custom SVG `EnsembleGauge`, Receipt Image Previewer, Radar Action Checklists, Vault Semantic Similarity Badges & Pinning, and Auth/Sync Modal.

### Milestone C — Future Native Mobile & Store Release (Planned)
* [ ] Wrap with Capacitor (`@capacitor/core`, Android Studio) for native ML Kit OCR, SQLCipher, local scheduled push notifications, and Android/iOS Share Sheet.
* [ ] Deploy Web/PWA on Cloudflare Pages (`$0`) + connect live Supabase project credentials.

---

## 4. Key Architecture & File Map
* `context.md` — This master engineering log.
* `supabase/schema.sql` — Ready-to-run Postgres + RLS cloud sync schema for customer accounts.
* `.env.example` — Template for `VITE_SUPABASE_URL` & `VITE_SUPABASE_ANON_KEY`.
* `src/core/domain/types.ts` — Domain models (`UserSession`, `DocumentRecord`, `DeadlineRecord`, `CheckHistoryRecord`, `AnalysisReport`, `EnsembleBreakdown`, `ThemeId`).
* `src/core/ports/interfaces.ts` — Hexagonal ports (`IOcrEngine`, `INeuralEngine`, `IAnalyzerEngine`, `IVaultStore`, `IAuthProvider`, `ISyncEngine`, `INotifier`, `IEntitlementProvider`).
* `src/core/engines/` — Deterministic + Classical ML + Neural Hybrid engines + Image CV preprocessor + URL X-Ray.
* `src/workers/neural.worker.ts` — Background Web Worker running `@huggingface/transformers` ONNX neural network inference without blocking UI.
* `src/adapters/` — Concrete implementations (`localOcrAdapter`, `indexedDbVaultAdapter`, `hybridAuthAdapter`, `supabaseSyncAdapter`, `neuralClientAdapter`) wired in `registry.ts`.
* `src/themes/` — Multi-dimensional theme tokens & structural CSS profiles.
* `src/ui/` — CheckFirst responsive shell, Check Studio (split image/input + interactive bill & URL inspector + SVG gauge), Radar Studio (burn chart + action checklists), Vault Studio (semantic search + pinned cards + check history), Auth Modal, and Theme Studio Drawer.


---

### Milestone B.1 — Layout Fix, 11 Distinct Design Systems, GSAP & Restricted Google Drive Backup (Completed)
* [x] **Split Layout Balance Fix (`src/ui/tabs/CheckTab.tsx`):** Made left input column `lg:sticky lg:top-4` with live telemetry counters (`Mode`, `Links`, `Prices`) and a `Recent Checks` quick-switcher below the editor; moved primary `Save Vault` / `Track` actions into the top verdict header and rendered findings in a tight 2-column Bento grid so both columns fit cleanly without endless scrolling.
* [x] **GSAP Motion Choreography (`gsap`):** Added smooth staggered card entrances (`CheckTab`), animated SVG risk gauge ring & count-up (`EnsembleGauge`), and snappy tab transitions (`App.tsx`) respecting `prefers-reduced-motion`.
* [x] **11 Structurally Distinct UI Themes (`src/themes/themes.ts` + `src/index.css`):** Added `liquid-glass` (frosted spatial glassmorphism + ambient mesh gradients), `aurora-velvet` (iridescent dark glassmorphism), `neo-brutal` (`2px` borders + `4px 4px 0` hard shadows + physical press offset), `bento-pastel` (claymorphism), and `cyber-kinetic` (dot-grid HUD), alongside `sovereign-noir`, `cashmere-brass`, `velvet-oxblood`, `atelier-ivory`, `swiss-cobalt`, and `clarity-max` + quick 1-tap top theme ribbon.
* [x] **Restricted User-Owned Google Drive Encrypted Backup (`src/adapters/cloud/googleDriveBackupAdapter.ts`):** Opt-in `drive.file` scope (cannot read user's other Drive files), volatile in-memory OAuth token only (zero token storage on servers), and client-side `PBKDF2-SHA256 + AES-256-GCM` encryption *before* upload—plus full manual `.vaultbak` download/restore option.


---

### Milestone C — Real-Time Passive Protection, Edge Backend & Capacitor Mobile APK (Implemented — Pending Live Worker Deploy)
* [x] **C1. Capacitor Android Build (`android/` in same repo — no separate codebase):**
  * [x] Wrapped exact React + Vite + TypeScript + ML/ONNX web build with `@capacitor/core`, `@capacitor/cli`, `@capacitor/android`, and `@capacitor/local-notifications` (`capacitor.config.ts`).
  * [x] Implemented native Android `ACTION_SEND` Share Sheet + `ACTION_VIEW` `.apk` handler + dual `.apk` Permission Risk Inspector (`src/core/engines/apkInspector.ts` ZIP/AXML scanner + native `PackageManager.getPackageArchiveInfo` in `CheckFirstShieldPlugin.java`).
  * [x] Compiled installable debug Android `.apk` locally (`android/app/build/outputs/apk/debug/app-debug.apk`, built with Gradle `9.6.0` + AGP `9.5.2` + SDK `37`).
  * [ ] Optional follow-up: Upgrade Canvas CV + `Tesseract.js` OCR to native Google ML Kit OCR plugin and configure release Play Store signing keystore.
* [x] **C2. Thin Free-Tier Edge Backend & Daily Signed Threat Feed:**
  * [x] Created Cloudflare Worker (`workers/edge-api/src/index.ts`, `wrangler.toml`) providing SSRF-guarded HEAD redirect unshortener (`/api/unshorten`) and `/api/health`. *(Deploy with `npx wrangler deploy` and set `VITE_EDGE_API_URL` when ready.)*
  * [x] Created Bloom filter + Ed25519 signature verification engine (`src/core/engines/bloomThreatEngine.ts`), build generator (`scripts/buildThreatFeed.mjs`), initial signed feed (`public/threat-feed.json`), and daily GitHub Actions workflow (`.github/workflows/threat-feed.yml`).
* [x] **C3. Zero-Friction Passive Protection:**
  * [x] Android `ACTION_VIEW` Link Gatekeeper (`MainActivity.java`, `CheckFirstShieldPlugin.java`, `src/platform/nativeShieldBridge.ts`, `PassiveShieldSheet.tsx`) + external browser handoff (`openUrlInExternalBrowser`).
  * [x] On-device loopback DNS Shield (`LocalDnsShieldVpnService.java` blocking flagged domains locally over `VpnService` with zero remote DNS servers).
  * [x] Chrome / Edge MV3 passive shield extension (`extensions/chrome-shield/`) flagging deceptive/shortened/APK links directly inside WhatsApp Web & Gmail.

---

### Milestone D — Zero-Manual Automation & Mobile Polish (Completed & Verified)
* [x] **D1. Invisible Mobile Scrollbars & Bottom Sheet UI (`src/index.css`, `src/App.tsx`, `src/ui/tabs/VaultTab.tsx`, `ThemeBackupSheet.tsx`):**
  * Removed clunky mobile horizontal theme bar (`hidden lg:flex`), made mobile header theme badge tappable, wrapped Vault filter chips (`flex-wrap`), added rounded-top bottom-sheet styling (`.sheet-atelier`), and hid all scrollbars cleanly across the UI.
* [x] **D2. Headless `<5ms` Safe-Link Pass-Through & Live Warm `onNewIntent` (`LinkGatekeeperActivity.java`, `NativeUrlFastGuard.java`):**
  * Safe `https://` taps strip tracking params and launch Chrome invisibly (`Theme.NoDisplay`) with zero WebView flash; suspicious, shortened, Punycode, `.apk`, or lookalike domains open `MainActivity` with the full Ensemble warning card.
  * Warm resumes & shares emit live `shieldIntentReceived` events into React without needing a cold restart.
* [x] **D3. Background Feed Sync, Opt-In Notification Pre-Scanner & ML Kit Screenshot Auto-Watcher:**
  * `ThreatFeedSyncWorker.java` (`WorkManager` 24h periodic sync) keeps offline threat lists and DNS Shield updated automatically.
  * `CheckFirstNotificationListenerService.java` (opt-in `NotificationListenerService` with Prominent Disclosure) inspects incoming SMS/WhatsApp/Telegram banners in RAM and alerts users *before* they tap malicious links or `.apk` lures.
  * `ScreenshotWatcherWorker.java` (`MediaStore` + Google Play Services `play-services-mlkit-text-recognition:19.0.1`) runs on-device OCR on new receipt/ticket screenshots and queues them automatically into Vault & Radar.
* [x] **D4. Zero-Upload Gmail Purchases/Trials Auto-Sync, Auto-Filing (+ Undo) & Extension Auto-Capture:**
  * `src/core/engines/autoFilingEngine.ts` + `CheckTab.tsx` auto-file scanned bills, tickets & trial/warranty deadlines into Vault + Radar with 1-tap `Undo`.
  * `src/adapters/cloud/gmailAutoSyncAdapter.ts` (sharing `googleOAuthHelper.ts` with `googleDriveBackupAdapter.ts`) syncs read-only `gmail.readonly` transactional mail (`category:purchases`) locally into Vault & Radar with deduplication and offline sample inbox preview.
  * `extensions/chrome-shield/` adds 1-click floating **`CheckFirst: Auto-Save Bill / Trial`** capture (`#auto-ingest=`) on transactional web pages & Gmail.


---

### Milestone E — Defense-in-Depth Security & Anti-Penetration Hardening (Completed & Verified)
* [x] **E1. Zero-Knowledge Vault E2EE, Keyring Separation & PBKDF2-SHA256 Auth (`vaultBackupCrypto.ts`, `localVaultAdapter.ts`, `hybridAuthAdapter.ts`, `supabaseSyncAdapter.ts`):**
  * Removed plaintext `localStorage` fallback mirroring (`LEGACY_LS_KEY`) and encrypted IndexedDB snapshots at rest (`CF_E2EE_v1:...`) with a non-extractable WebCrypto `AES-256-GCM` key stored in an isolated `checkfirst_keyring_db` keystore.
  * Upgraded offline credential verification from single-digest SHA-256 to salted `PBKDF2-HMAC-SHA256` (`210,000` rounds, `pbkdf2_v2:<saltB64>:<hashB64>`) with constant-time byte comparison and transparent one-time upgrade for legacy records.
  * Added optional volatile-RAM **Zero-Knowledge Cloud Sync Passphrase** in `AuthModal.tsx` + `supabaseSyncAdapter.ts` so `title`, `merchant`, and `raw_text` are encrypted client-side before Supabase upload.
* [x] **E2. App Privacy PIN Lock, Android Screen Lock & Untrusted Capture Review (`PrivacyLockOverlay.tsx`, `AuthModal.tsx`, `App.tsx`, `CheckFirstShieldPlugin.java`):**
  * Added optional salted-PBKDF2 App Privacy PIN + Android `KeyguardManager.createConfirmDeviceCredentialIntent` unlock with automatic 60-second background re-lock.
  * Replaced silent `#auto-ingest=` URL-hash ingestion with an interactive **`Confirm & Save`** vs **`Inspect Only`** review banner in `App.tsx`.
* [x] **E3. Anti-Tamper Ed25519 Feeds & Dual-Stack IPv4/IPv6 DNS Sinkhole (`NativeUrlFastGuard.java`, `ThreatFeedSyncWorker.java`, `LocalDnsShieldVpnService.java`, `edgeThreatClient.ts`, `bloomThreatEngine.ts`):**
  * Made the Ed25519 SPKI verification key mandatory in `syncLocalThreatFeed` and added strict Bloom bounds validation (`bitCount` `1024..4,194,304`, `hashCount` `1..12`).
  * Added native JCA Ed25519 canonical JSON verification (`verifyAndStoreSignedFeed`) + shared FNV-1a Bloom lookup in Android Java.
  * Hardened `LocalDnsShieldVpnService.java` with IPv6 ULA VPN routing (`fd00:88::2/128`, DNS `fd00:88::1`), IPv6 UDP:53 DNS parsing & RFC-compliant reply checksums, bounded RFC 1035 compression pointer handling (`0xC0`), and malware-filtering upstream DNS resolvers (`1.1.1.2`, `9.9.9.9`).
* [x] **E4. Android Device Hardening, Anti-Evasion Phishing & APK Dropper Checks (`MainActivity.java`, `CheckFirstShieldPlugin.java`, `urlForensics.ts`, `scamEngine.ts`, `apkInspector.ts`):**
  * Enabled `WindowManager.LayoutParams.FLAG_SECURE` by default in `MainActivity.java` (with toggle in `PassiveShieldSheet.tsx`) and hardened WebView settings (`allowFileAccess=false`, `allowFileAccessFromFileURLs=false`, `allowUniversalAccessFromFileURLs=false`, `geolocationEnabled=false`).
  * Blocked `@` authority spoofing, homoglyph/Damerau-Levenshtein brand typosquatting, and `upi://` / `intent://` deep-link traps across TypeScript & native `NativeUrlFastGuard` + `LinkGatekeeperActivity`.
  * Added ZIP-bomb bounds, embedded `.apk` / `assets/*.dex|bin|jar` dropper scanning, and Android `GET_SIGNING_CERTIFICATES` SHA-256 clone-signer detection (`CheckFirstShieldPlugin.java` + `apkInspector.ts`).
* [x] **E5. Edge Worker SSRF Hardening & Strict CSP (`workers/edge-api/src/index.ts`, `index.html`, `engines.test.ts`):**
  * Blocked `::ffff:*` IPv4-mapped IPv6, CGNAT `100.64.0.0/10`, decimal/hex IPv4, `.nip.io`/`.sslip.io` rebinding hosts, `@` redirect credentials, and response body leaks, alongside per-IP rate limiting (`30 req/min`) and CSP removal of `'unsafe-inline'` in `script-src`.
  * Verified **14/14 Vitest tests**, `tsc -b && vite build`, `npx cap sync android`, and offline `gradle assembleDebug` (`android/app/build/outputs/apk/debug/app-debug.apk`).
