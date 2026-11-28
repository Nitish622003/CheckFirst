# CheckFirst

**Offline-first personal financial guard, scam link X-ray, bill auditor, deadline tracker, and encrypted document vault — built with zero paid LLM API calls.**

CheckFirst (`v0.3.0`) protects everyday consumers (**ages 20 to 70+**) before they pay, click, sign, or install. It combines deterministic rule and integer-math engines, classical machine learning, optional in-browser ONNX neural inference, on-device OCR, a cryptographic threat-feed shield, and end-to-end encrypted local storage across a **React + Vite Web/PWA app**, an **Android APK** (`app.checkfirst.shield` via Capacitor + native Android security services), a **Chrome/Edge Manifest V3 extension**, and a thin **Cloudflare Worker**.

---

## Table of Contents

- [Core Philosophy & Constraints](#core-philosophy--constraints)
- [Core Product Modules](#core-product-modules)
  - [1. Check Studio (Inspect Before You Act)](#1-check-studio-inspect-before-you-act)
  - [2. Radar Studio (Deadlines & Burn Telemetry)](#2-radar-studio-deadlines--burn-telemetry)
  - [3. Vault Studio (Encrypted Document Memory & Semantic Search)](#3-vault-studio-encrypted-document-memory--semantic-search)
- [Zero-Manual Automation & Passive Shield](#zero-manual-automation--passive-shield)
  - [Android Native Shield (`android/app/src/main/java/app/checkfirst/shield/`)](#android-native-shield)
  - [Chrome / Edge Passive Extension (`extensions/chrome-shield/`)](#chrome--edge-passive-extension)
  - [Edge Unshortener & Daily Ed25519 Threat Feed](#edge-unshortener--daily-ed25519-threat-feed)
- [Defense-in-Depth Security & Privacy Model](#defense-in-depth-security--privacy-model)
- [11 Structural UI Design Systems](#11-structural-ui-design-systems)
- [Hexagonal Architecture & Project Tree](#hexagonal-architecture--project-tree)
- [Tech Stack](#tech-stack)
- [Setup, Environment Variables & Build Guide](#setup-environment-variables--build-guide)
  - [1. Web / PWA Local Development](#1-web--pwa-local-development)
  - [2. Optional Environment Variables](#2-optional-environment-variables)
  - [3. Tests & Type Checking](#3-tests--type-checking)
  - [4. Building the Android APK](#4-building-the-android-apk)
  - [5. Optional Supabase Cloud Restore Setup](#5-optional-supabase-cloud-restore-setup)
  - [6. Optional Cloudflare Edge Unshortener](#6-optional-cloudflare-edge-unshortener)
  - [7. Loading the Chrome / Edge Extension](#7-loading-the-chrome--edge-extension)
  - [8. Generating & Signing Threat Feeds](#8-generating--signing-threat-feeds)

---

## Core Philosophy & Constraints

1. **Zero LLM Costs ($0 Paid Inference):** Never calls OpenAI, Gemini, Anthropic, or paid remote inference APIs. All risk detection runs on-device via deterministic heuristics, integer bill math, Naive Bayes text classification, optional quantized ONNX embeddings (`Xenova/all-MiniLM-L6-v2`), Canvas computer vision preprocessing, and local OCR.
2. **Offline-First & Local-First by Default:** Works out of the box with zero cloud keys configured. Local data persists in an encrypted IndexedDB vault with an isolated WebCrypto non-extractable device key.
3. **Free-Tier Optional Cloud Enhancements:** Optional cloud restore (Supabase RLS), encrypted personal Google Drive backups (`drive.file` scope), read-only Gmail purchase sync (`gmail.readonly`), and Cloudflare Workers headless link unshortening (`workers/edge-api`).
4. **Hexagonal Architecture (Ports & Adapters):** Core engines (`src/core/`) and React UI (`src/ui/`) stay decoupled from concrete OCR, auth, storage, sync, or native bridges through TypeScript interfaces in `src/core/ports/interfaces.ts` wired via `src/adapters/registry.ts`.

---

## Core Product Modules

### 1. Check Studio (Inspect Before You Act)

Handled by `src/ui/tabs/CheckTab.tsx` and routed automatically by `src/core/engines/unifiedAnalyzer.ts` (`DeterministicAnalyzer`, rulepack `2026.11.2`):

- **3-Layer Hybrid Confidence Ensemble (`src/core/domain/types.ts` -> `EnsembleBreakdown`):**
  - **Layer 1 — Deterministic Rules & Forensics (`scamEngine.ts`, `finePrintEngine.ts`, `urlForensics.ts`):** Detects urgent KYC/OTP lures, `@` authority URL spoofing (`https://hdfcbank.com@evil.xyz`), Punycode/IDN lookalikes, homoglyph substitutions (`0`/`o`, `1`/`l`, `3`/`e`, `5`/`s`, `rn`/`m`, `vv`/`w`), Damerau-Levenshtein brand typosquatting, raw IP links, URL shorteners, `upi://` debit/collect payment traps, `intent://` deep links, and Ed25519-verified Bloom filter threat hits (`bloomThreatEngine.ts`). Strips tracking parameters (`utm_*`, `fbclid`, `gclid`, `mc_eid`, `igshid`, etc.) from `cleanUrl`.
  - **Layer 2 — Classical ML Classifier (`mlClassifier.ts`):** Zero-latency Multinomial Naive Bayes model trained over word unigrams and bigrams across `scam`, `trap`, `bill`, and `legit` corpora.
  - **Layer 3 — On-Device Neural Semantics (`neural.worker.ts` + `neuralClientAdapter.ts`):** Opt-in background Web Worker running `@huggingface/transformers` (`Xenova/all-MiniLM-L6-v2`, `q8` quantized ONNX) via `onnxruntime-web` with local Cache API weight caching. Computes cosine similarity against scam, trap, and routine receipt semantic prototypes even when attackers paraphrase keywords.
- **Exact Integer Bill Math Auditor (`billMathEngine.ts`):**
  - Converts amounts into integer minor units (no floating-point rounding drift) across `₹`, `$`, `€`, `£`.
  - Extracts subtotal, taxes (`GST`, `CGST`, `SGST`, `IGST`, `VAT`), service/convenience/packaging/delivery fees, discounts, and printed totals; exposes interactive fee toggles and 1–6 person bill splitting inside `CheckTab.tsx`.
- **Fine-Print Contract & Clause Trap Inspector (`finePrintEngine.ts`):**
  - Flags auto-renewal traps, mandatory advance-notice cancellation windows, non-refundable deposits, lock-in exit penalties, unilateral pricing terms, and binding arbitration clauses with negation guards and suggested questions to ask before paying or signing.
- **On-Device Image Preprocessing, OCR & PDF Parsing:**
  - `imagePreprocessor.ts` upscales photos cleanly between `1100px` and `1800px`, converts luminance to grayscale, stretches contrast, and applies sharpening filters before handing images to `tesseract.js` (`localOcrAdapter.ts`). Also extracts text locally from PDFs via `pdfjs-dist`.
- **WhatsApp / Sideloaded `.apk` Malware Inspector (`apkInspector.ts` + `CheckFirstShieldPlugin.java`):**
  - Parses APK ZIP local headers in pure TypeScript (and via Android `PackageManager` natively) to flag high-risk permissions (`READ_SMS`, `RECEIVE_SMS`, `BIND_ACCESSIBILITY_SERVICE`, `REQUEST_INSTALL_PACKAGES`, `SYSTEM_ALERT_WINDOW`), ZIP-bomb headers (`>1500` entries, `>64 MB` entry size, or `>120x` compression ratio), embedded secondary `.apk` or `assets/*.dex|bin|jar` dropper payloads, and mismatched `GET_SIGNING_CERTIFICATES` SHA-256 clone signatures for impersonated banking/messaging packages.
- **1-Tap Auto-Filing with Undo (`autoFilingEngine.ts`):**
  - When enabled (`Auto-File`), verified receipts, tickets, bills, and trial agreements save directly to Vault and generate Radar reminders automatically, showing a toast with 1-tap `Undo` while excluding scam lures from polluting the Vault.

### 2. Radar Studio (Deadlines & Burn Telemetry)

Handled by `src/ui/tabs/RadarTab.tsx` and `src/core/engines/radarEngine.ts`:

- Parses explicit cutoff dates with `chrono-node` and infers merchant return/warranty windows when receipts match retailer policies (such as Amazon, Flipkart, Croma, Apple, Myntra/Ajio/Zara/H&M, Decathlon).
- Tracks free trials, return windows, subscriptions, EMIs/bills, and warranties with urgency sorting, recurring spend metrics, `.ics` calendar export, and local Capacitor notifications (`localNotifierAdapter.ts` using `@capacitor/local-notifications`).

### 3. Vault Studio (Encrypted Document Memory & Semantic Search)

Handled by `src/ui/tabs/VaultTab.tsx`, `src/core/engines/vaultSearchEngine.ts`, and `src/adapters/free/localVaultAdapter.ts`:

- Stores receipts, bills, tickets, contracts, compressed image previews, and local 384-dimensional neural embeddings in IndexedDB (`checkfirst_vault_db` v2).
- Supports hybrid search combining synonym-expanded keyword matching (`bill` <-> `invoice` <-> `gst`, `train` <-> `irctc` <-> `pnr`, `lease` <-> `rent` <-> `deposit`), date filters, category filters (`All`, `Receipts`, `Bills`, `Tickets`, `Contracts`, `Messages`), pinned items, and Check History recall.
- **Read-Only Gmail Purchases & Trials Sync (`gmailAutoSyncAdapter.ts`):** Requests only `https://www.googleapis.com/auth/gmail.readonly` using volatile in-memory OAuth tokens (`googleOAuthHelper.ts`), filters transactional queries locally (`category:purchases` / invoices / PNR / trials), deduplicates records (`hasMatchingDocument`), files documents & deadlines on-device, and provides a 1-click **Sample Inbox** preview mode when no Google Client ID is configured.

---

## Zero-Manual Automation & Passive Shield

### Android Native Shield

Implemented under `android/app/src/main/java/app/checkfirst/shield/` and bridged via `src/platform/nativeShieldBridge.ts`:

| Component | Purpose & Mechanism |
| :--- | :--- |
| **`LinkGatekeeperActivity.java`** | Headless `Theme.NoDisplay` `ACTION_VIEW` handler for `http`/`https`. Validates URI scheme and rejects `@` userInfo authority spoofing. Clean URLs strip tracking params and forward straight to Chrome/default browser in `<5ms` without opening WebView; suspicious URLs launch `MainActivity`. |
| **`NativeUrlFastGuard.java`** | Shared low-latency evaluator checking synced domain sets, synced FNV-1a Bloom filter bits, `@` spoofing, `upi://` & `intent://` deep links, Punycode/IDN, raw/hex IPs, shorteners, homoglyphs, Damerau-Levenshtein typosquatting, and native `Ed25519` canonical threat-feed verification (`verifyAndStoreSignedFeed`). |
| **`LocalDnsShieldVpnService.java`** | On-device loopback `VpnService` (zero remote VPN server). Intercepts DNS queries over IPv4 (`10.88.0.2/32` -> `10.88.0.1`) and IPv6 ULA (`fd00:88::2/128` -> `fd00:88::1`), parses RFC 1035 names with guarded compression pointers (`0xC0`), returns `NXDOMAIN` for malicious hosts, and forwards safe DNS to malware-blocking upstream resolvers (`1.1.1.2`, fallback `9.9.9.9`). |
| **`CheckFirstNotificationListenerService.java`** | Opt-in `NotificationListenerService` scanning incoming messaging/SMS notifications strictly in volatile RAM for `.apk` lures, OTP pressure, and unsafe links. |
| **`ScreenshotWatcherWorker.java`** | `WorkManager` worker monitoring `MediaStore` screenshots using offline Google Play Services ML Kit OCR (`play-services-mlkit-text-recognition:19.0.1`) to auto-capture bills, tickets, and alerts offline. |
| **`ThreatFeedSyncWorker.java`** | Periodic 24-hour background `WorkManager` job fetching HTTPS signed threat feeds (`512,000` char cap, private host rejection), validating Ed25519 signatures natively, and hot-reloading `LocalDnsShieldVpnService`. |
| **`MainActivity.java` & `CheckFirstShieldPlugin.java`** | Handles warm `onNewIntent` shares (text, URLs, `.apk` intents), extracts native APK permissions, package ID, signing certificate SHA-256, and nested dropper ZIP entries, toggles `FLAG_SECURE`, hardens WebView settings, and exposes `KeyguardManager` device-credential unlock. |

### Chrome / Edge Passive Extension

Located in `extensions/chrome-shield/` (Manifest V3):

- **Content Script (`content.js`):** Runs on `https://web.whatsapp.com/*` and `https://mail.google.com/*` to highlight deceptive, Punycode, shortened, brand-mismatch, raw-IP, and `.apk` download links inline, and shows a 1-click **`CheckFirst: Auto-Save Bill / Trial`** floating trigger when transactional text is detected.
- **Confirmed Capture Handoff:** Opens the web app with `#auto-ingest=...`, which opens in `CheckTab` with a review banner (**`Confirm & Save`** vs **`Inspect Only`**) so untrusted external captures never silently overwrite IndexedDB without confirmation.
- **Popup (`popup.html`, `popup.js`):** Lets users configure their CheckFirst app URL and quick-paste text/URLs for inspection.

### Edge Unshortener & Daily Ed25519 Threat Feed

- **Thin Cloudflare Worker (`workers/edge-api/src/index.ts`):** Exposes `GET /api/unshorten?url=...` and `GET /api/health` on the 100k req/day free tier. Traces redirects server-side via `HEAD` requests (`MAX_HOPS = 6`, `3500ms` per hop) so user IP addresses are never disclosed to phishing servers.
- **Signed Threat Feed Generator (`scripts/buildThreatFeed.mjs` & `.github/workflows/threat-feed.yml`):** Aggregates curated domains with OpenPhish and URLhaus (`text_online`), encodes an FNV-1a Bloom filter (`public/threat-feed.json`), and signs canonical metadata with Ed25519 (`THREAT_FEED_PUBLIC_KEY_B64` in `src/core/engines/threatFeedKey.ts`).

---

## Defense-in-Depth Security & Privacy Model

```
+-----------------------------------------------------------------------------+
|                        CheckFirst Security Boundaries                       |
+-----------------------------------------------------------------------------+
|                                                                             |
|  [Browser / Android WebView]                                                |
|   |-- Strict CSP (no 'unsafe-inline' scripts; object-src 'none')            |
|   |-- #auto-ingest= Review Banner (confirm before saving external captures)  |
|   |-- FLAG_SECURE ON by default + WebView file/geolocation APIs disabled    |
|   '-- App Privacy PIN (PBKDF2-SHA256 210k) + KeyguardManager Unlock         |
|                                                                             |
|  [On-Device Storage & Auth]                                                 |
|   |-- IndexedDB Snapshot encrypted with AES-256-GCM (CF_E2EE_v1:)           |
|   |-- Non-extractable WebCrypto Key stored in isolated checkfirst_keyring_db|
|   |-- Plaintext localStorage vault mirror purged                            |
|   '-- Offline accounts hashed with salted PBKDF2-HMAC-SHA256 (210k rounds)  |
|                                                                             |
|  [Cloud & Drive Sync — Optional]                                            |
|   |-- Volatile-RAM Zero-Knowledge Passphrase encrypts title/merchant/rawText|
|   |-- Supabase Row-Level Security (auth.uid() = user_id on all tables)      |
|   '-- Restricted Google Drive (drive.file scope) + client-side .vaultbak AES|
|                                                                             |
|  [Threat Feeds, Network & Edge Worker]                                      |
|   |-- Mandatory Ed25519 SPKI verification + bounded Bloom parameters        |
|   |-- Loopback IPv4 + IPv6 DNS Shield (NXDOMAIN locally, upstream 1.1.1.2)  |
|   '-- Worker blocks CGNAT, ::ffff:*, hex/int IPv4, .nip.io/@ + rate limits  |
|                                                                             |
+-----------------------------------------------------------------------------+
```

Summary of defensive controls enforced in code:

- **Zero-Knowledge Local & Cloud Encryption (`src/core/utils/vaultBackupCrypto.ts`):**
  - Local Vault payloads serialize and encrypt with a **non-extractable** `AES-256-GCM` `CryptoKey` stored inside `checkfirst_keyring_db`.
  - Passwords and App Privacy PINs use `hashSecretPbkdf2` (`210,000` PBKDF2-HMAC-SHA256 iterations, random 16-byte salt) and constant-time comparison (`constantTimeEqual`).
  - Optional Cloud E2EE Sync derives a deterministic per-user key in memory (`deriveDeterministicSyncKey`) so Supabase stores encrypted `CF_E2EE_v1:...` envelopes instead of readable text.
  - Restricted Google Drive backup (`googleDriveBackupAdapter.ts`) encrypts full snapshots with passphrase-derived PBKDF2 + AES-GCM before uploading `.vaultbak` files under `drive.file`.
- **Fail-Closed Threat Feed Verification (`edgeThreatClient.ts`, `bloomThreatEngine.ts`, `NativeUrlFastGuard.java`):**
  - Rejects any feed if `THREAT_FEED_PUBLIC_KEY_B64` is empty, `signatureB64` fails Ed25519 verification, or Bloom `bitCount` (`1024..4,194,304`) / `hashCount` (`1..12`) bounds are exceeded.
- **Worker SSRF & Abuse Hardening (`workers/edge-api/src/index.ts`):**
  - Blocks `localhost`, `.local`, `.internal`, `.arpa`, `.nip.io`, `.sslip.io`, loopback/ULA/link-local IPv6, `::ffff:*` IPv4-mapped IPv6, CGNAT `100.64.0.0/10`, decimal/octal/hex encoded IPv4 addresses, and `@` credential URLs across every redirect hop, cancels unread bodies (`res.body?.cancel()`), sets `X-Content-Type-Options: nosniff` + `Referrer-Policy: no-referrer`, and enforces a `30 req/min` per-IP limiter.

---

## 11 Structural UI Design Systems

Defined in `src/themes/themes.ts` and `src/index.css` (using bundled `@fontsource/cormorant-garamond`, `@fontsource/plus-jakarta-sans`, and `@fontsource/jetbrains-mono`):

| Theme ID | Display Name | Design Era & Surface Style |
| :--- | :--- | :--- |
| `liquid-glass` | **Liquid Glass** | Frosted `blur(28px)` spatial glassmorphism over sapphire-teal mesh |
| `aurora-velvet` | **Aurora Glass Dark** | Dark iridescent glassmorphism over violet-emerald gradients |
| `neo-brutal` | **Neo-Brutalist Pop** | Hard `2.5px` ink borders, `4px` offset shadows & zero blur |
| `bento-pastel` | **Soft Clay Bento** | Pillowed claymorphic `28px` cards with porcelain rim highlights |
| `cyber-kinetic` | **Kinetic Terminal** | Dark fintech dot-grid canvas with monospace telemetry & emerald highlights |
| `sovereign-noir` | **Sovereign Noir** | Obsidian glass & champagne-brass luxury refraction |
| `cashmere-brass` | **Cashmere & Brass** | Borderless warm linen stationery sculpted with soft shadows |
| `velvet-oxblood` | **Velvet Oxblood** | Deep cordovan leather look with stitched inset double-rules |
| `atelier-ivory` | **Atelier Ivory** | Editorial broadsheet paper, mitered 8px corners & pine ink accents |
| `swiss-cobalt` | **Swiss Technical** | 2px Braun/Leica grid geometry with grotesque & monospace headers |
| `clarity-max` | **Clarity Max (50+)** | Pure black-on-white `21:1` contrast, `2px` frames & `1.14x` oversized tap targets |

Mobile ergonomics use invisible scrollbars across all views, wrapped Vault category chips (`flex-wrap`), rounded-top bottom sheets (`.sheet-atelier`), and a desktop quick-theme ribbon / mobile tappable theme badge (`App.tsx`).

---

## Hexagonal Architecture & Project Tree

```
d:\Proj_BrainStorm
|-- .github/workflows/threat-feed.yml      # Daily cron + manual workflow to rebuild & sign threat-feed.json
|-- android/                               # Capacitor Android project (app.checkfirst.shield)
|   |-- app/build.gradle                   # WorkManager 2.9.1 & ML Kit Text Recognition 19.0.1 deps
|   '-- app/src/main/java/app/checkfirst/shield/
|       |-- CheckFirstNotificationListenerService.java
|       |-- CheckFirstShieldPlugin.java
|       |-- LinkGatekeeperActivity.java
|       |-- LocalDnsShieldVpnService.java
|       |-- MainActivity.java
|       |-- NativeUrlFastGuard.java
|       |-- ScreenshotWatcherWorker.java
|       '-- ThreatFeedSyncWorker.java
|-- extensions/chrome-shield/              # Chrome / Edge MV3 extension (content.js, popup.html, popup.js)
|-- public/threat-feed.json                # Signed Bloom threat feed served statically
|-- scripts/buildThreatFeed.mjs            # Generates & Ed25519-signs public/threat-feed.json + threatFeedKey.ts
|-- supabase/schema.sql                    # Postgres RLS schema (profiles, documents, deadlines, check_history)
|-- workers/edge-api/                      # Cloudflare Worker headless unshortener (/api/unshorten, /api/health)
|-- index.html                             # Strict Content-Security-Policy & root SPA mount
|-- capacitor.config.ts                    # Capacitor config (allowMixedContent: false, webDir: dist)
'-- src/
    |-- core/
    |   |-- domain/types.ts                # Core interfaces (DocumentRecord, AnalysisReport, UrlXRayReport, etc.)
    |   |-- ports/interfaces.ts            # Hexagonal ports (IOcrEngine, INeuralEngine, IVaultStore, IAuthProvider, etc.)
    |   |-- utils/
    |   |   |-- ids.ts                     # Integer minor-unit currency parser/formatter & ID helpers
    |   |   '-- vaultBackupCrypto.ts       # PBKDF2-SHA256 (210k), AES-256-GCM envelopes, non-extractable IDB keyring
    |   '-- engines/
    |       |-- apkInspector.ts            # ZIP header parser, dropper/bomb detection, clone signer check
    |       |-- autoFilingEngine.ts        # Smart auto-filing rules, deduplication & CheckHistory builder
    |       |-- billMathEngine.ts          # Minor-unit invoice math auditor
    |       |-- bloomThreatEngine.ts       # Ed25519 signature verifier & FNV-1a Bloom lookups
    |       |-- finePrintEngine.ts         # Contract/subscription trap detector
    |       |-- imagePreprocessor.ts       # Canvas CV upscaling, grayscale, contrast & sharpening
    |       |-- mlClassifier.ts            # Naive Bayes unigram+bigram classifier
    |       |-- radarEngine.ts             # chrono-node deadline extractor & .ics builder
    |       |-- scamEngine.ts              # Heuristic phishing/UPI/scam analyzer + hybrid scorer
    |       |-- threatFeedKey.ts           # Embedded Ed25519 SPKI public key
    |       |-- threatSeedList.ts          # Synchronous seed list of known phishing domains
    |       |-- unifiedAnalyzer.ts         # Kind auto-router & DeterministicAnalyzer facade
    |       |-- urlForensics.ts            # @ spoofing, typosquatting, Punycode, upi:// & tracker stripping
    |       |-- vaultSearchEngine.ts       # Hybrid synonym + lexical + neural cosine search
    |       '-- __tests__/engines.test.ts  # 14 Vitest specs covering core engines & security regressions
    |-- adapters/
    |   |-- registry.ts                    # Dependency wiring root (`createAppServices`)
    |   |-- auth/hybridAuthAdapter.ts      # Supabase Auth + local PBKDF2-SHA256 offline profile fallback
    |   |-- cloud/
    |   |   |-- edgeThreatClient.ts        # Feed sync verifier & Worker unshortener client
    |   |   |-- gmailAutoSyncAdapter.ts    # Read-only Gmail purchase/trial auto-sync + sample inbox
    |   |   |-- googleDriveBackupAdapter.ts# Restricted `drive.file` encrypted `.vaultbak` sync
    |   |   '-- googleOAuthHelper.ts       # Google Identity Services (GIS) volatile RAM token helper
    |   |-- free/
    |   |   |-- localNotifierAdapter.ts    # Capacitor Local Notifications + `.ics` downloads
    |   |   |-- localOcrAdapter.ts         # Tesseract.js + PDF.js extraction
    |   |   |-- localVaultAdapter.ts       # Encrypted IndexedDB Vault store
    |   |   '-- neuralClientAdapter.ts     # Web Worker bridge for MiniLM embeddings & scoring
    |   '-- sync/supabaseSyncAdapter.ts    # Push/pull sync with optional Zero-Knowledge AES-GCM sealing
    |-- platform/nativeShieldBridge.ts     # Capacitor plugin bridge + #auto-ingest URL hash parser
    |-- themes/themes.ts                   # 11 structural theme metadata definitions & DOM applier
    |-- workers/neural.worker.ts           # On-device Transformers.js ONNX inference worker
    '-- ui/
        |-- components/
        |   |-- AuthModal.tsx              # Account signup/login, App PIN config & E2EE Sync Key
        |   |-- EnsembleGauge.tsx          # Animated SVG risk score dial
        |   |-- PassiveShieldSheet.tsx     # DNS Shield, Link Gatekeeper, Screenshot/Notif/FLAG_SECURE & APK drawer
        |   |-- PrivacyLockOverlay.tsx     # PIN + Android Device Lock unlock curtain
        |   '-- ThemeBackupSheet.tsx       # All 11 themes, Google Drive backup & manual `.vaultbak` export
        '-- tabs/
            |-- CheckTab.tsx               # Split inspection workbench, Bill Math UI, URL X-Ray & APK report
            |-- RadarTab.tsx               # Deadline countdowns, burn telemetry & `.ics` actions
            '-- VaultTab.tsx               # Semantic search, pinned filter, Gmail Sync & screenshot sweep
```

---

## Tech Stack

| Layer | Technologies |
| :--- | :--- |
| **Web UI & Animation** | React `19`, TypeScript `5.7`, Vite `6.1`, Tailwind CSS `4`, GSAP `3.15`, Lucide React |
| **On-Device AI, OCR & Parsing** | `@huggingface/transformers` `3.4` (`Xenova/all-MiniLM-L6-v2` ONNX `q8`), `tesseract.js` `6`, `pdfjs-dist` `4.10`, `chrono-node` `2.7`, `tldts` `6.1`, HTML5 Canvas CV |
| **Cryptography** | WebCrypto (`AES-256-GCM`, `PBKDF2-HMAC-SHA256`, `Ed25519`), non-extractable IDB keyring, JCA `Ed25519` (Android) |
| **Android Native Shell** | Capacitor `8.6` (`@capacitor/core`, `@capacitor/android`, `@capacitor/local-notifications`), WorkManager `2.9.1`, Google ML Kit Text Recognition `19.0.1`, Android `VpnService`, `NotificationListenerService`, `KeyguardManager` |
| **Optional Cloud & Edge** | Supabase Postgres + Auth + RLS (`@supabase/supabase-js` `2.49`), Google Identity Services (`drive.file`, `gmail.readonly`), Cloudflare Workers |
| **Testing** | Vitest `3.2` (`npm test`) |

---

## Setup, Environment Variables & Build Guide

### 1. Web / PWA Local Development

No API keys or backend services are needed to run CheckFirst locally:

```bash
npm install
npm run dev
```

Open the local Vite dev server URL shown in your terminal. Everything—scam checks, bill math, fine-print detection, local OCR, neural model warm-up, IndexedDB encrypted vault, PIN lock, and `.vaultbak` backups—works immediately in offline/local mode.

### 2. Optional Environment Variables

Create a local `.env.local` (ignored by Git via `.gitignore`) only if you want to connect external free-tier cloud features:

| Variable | Target | Purpose |
| :--- | :--- | :--- |
| `VITE_SUPABASE_URL` | Frontend | Enables cross-device Supabase Auth & Postgres RLS Vault/Radar sync (`hybridAuthAdapter.ts`) |
| `VITE_SUPABASE_ANON_KEY` | Frontend | Public anon key paired with `VITE_SUPABASE_URL` |
| `VITE_EDGE_API_URL` | Frontend | Base URL of your deployed Cloudflare Worker (`workers/edge-api`) for `/api/unshorten` & `/threat-feed.json` |
| `VITE_GOOGLE_CLIENT_ID` | Frontend | Google OAuth 2.0 Web Client ID enabling Restricted Drive Backup (`drive.file`) and Read-Only Gmail Sync (`gmail.readonly`) |
| `ALLOWED_ORIGIN` | Cloudflare Worker | Configured in `workers/edge-api/wrangler.toml` (defaults to `*`; restrict to your production domain) |

### 3. Tests & Type Checking

```bash
npm test
npm run typecheck
npm run build
```

`npm test` runs all 14 specs in `src/core/engines/__tests__/engines.test.ts`, verifying hybrid ML + neural ensemble verdicts, SSRF blocks, URL anti-evasion, APK dropper/ZIP-bomb/clone checks, fail-closed Bloom bounds, and AES-GCM + PBKDF2-SHA256 crypto helpers.

### 4. Building the Android APK

Prerequisites: JDK 17+ (`JAVA_HOME`), Android SDK (`ANDROID_HOME`), and Gradle (`9.6.0` configured in the Android wrapper).

```bash
npm run build
npx cap sync android
```

Then compile the debug APK inside `android/`:

```bash
cd android
./gradlew assembleDebug
```

*(On Windows PowerShell without network, you can run `& gradle.bat assembleDebug --offline --no-daemon` using your cached Gradle 9.6.0 distribution with `JAVA_HOME` set.)*

The compiled APK is written to:

`android/app/build/outputs/apk/debug/app-debug.apk`

### 5. Optional Supabase Cloud Restore Setup

1. Create a free Supabase project.
2. Open the **SQL Editor** and execute `supabase/schema.sql` to create `profiles`, `documents`, `deadlines`, `check_history`, auth user triggers, and `auth.uid() = user_id` Row-Level Security policies.
3. Add `VITE_SUPABASE_URL` and `VITE_SUPABASE_ANON_KEY` to `.env.local`.
4. Optionally set a **Cloud E2EE Passphrase** inside the CheckFirst **Account** modal (`AuthModal.tsx`) before syncing so text fields leave the device as `CF_E2EE_v1:` ciphertext.

### 6. Optional Cloudflare Edge Unshortener

```bash
cd workers/edge-api
npx wrangler deploy
```

Set `ALLOWED_ORIGIN` in `workers/edge-api/wrangler.toml` to your app origin, then set `VITE_EDGE_API_URL` in `.env.local` to the deployed Worker URL.

### 7. Loading the Chrome / Edge Extension

1. Open `chrome://extensions` (or `edge://extensions`).
2. Enable **Developer mode**.
3. Click **Load unpacked** and select the `extensions/chrome-shield` folder.
4. Click the extension popup icon to confirm your CheckFirst app URL (`http://localhost:5173/` by default for local dev).

### 8. Generating & Signing Threat Feeds

To refresh `public/threat-feed.json` from curated seeds, OpenPhish, and URLhaus with an Ed25519 signature:

```bash
node scripts/buildThreatFeed.mjs
```

In GitHub Actions (`.github/workflows/threat-feed.yml`), configure repository secret `THREAT_FEED_PRIVATE_KEY_PEM` (PKCS8 PEM) so scheduled daily runs preserve a consistent signing key matching `src/core/engines/threatFeedKey.ts` and `NativeUrlFastGuard.java`.
