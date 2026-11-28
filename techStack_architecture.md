# Tech Stack, Application Architecture, Security & Scale Design

> **Scope:** Unified zero-LLM consumer application combining **#2 (Expiry & Return Radar)**, **#4 (Local Memory Vault)**, and **#7 (Scam, Bill & Fine-Print Checker)** for everyday users (ages 20+).  
> **Core Principle:** **Local-First, Zero-LLM, Privacy-by-Design.** All core intelligence runs on-device via deterministic engines and lightweight local models—keeping runtime API costs near zero and making the app resilient at massive user scale.

---

## 1. Tech Stack & Decision History

### Tech Stack History Log
| Date | Stage | Stack Decision | Reason |
| :--- | :--- | :--- | :--- |
| 2026-11-28 | Initial Concept | Pure Python / Desktop prototype considered | Fast for OCR/NLP prototyping, but harder to distribute to everyday 20+ mobile users |
| 2026-11-28 | Target Alignment | **Web-First -> Mobile Hybrid (React + TypeScript + Capacitor)** | One shared TypeScript core works in browsers (instant sharing/testing) and compiles to real Android/iOS apps with native offline OCR, SQLite, notifications, and Share Sheet |
| 2026-11-28 | Hard Constraint | **Zero-LLM Local Engines Only** | Eliminates recurring LLM token costs, removes cloud latency, and guarantees private processing of sensitive bills/IDs/messages |

### Full Selected Tech Stack

#### A. Frontend & Hybrid Mobile Shell
* **UI Framework:** **React 18+ with TypeScript** + **Vite** (fast builds, strict type safety across all rule engines).
* **Styling & Multi-Theme Engine:** **Tailwind CSS + CSS Design Tokens (`data-theme`)** for instant zero-reload theme switching (`Clean Daylight`, `Midnight Dark`, `Warm Paper`, `High-Contrast Senior`).
* **Native Mobile Wrapper:** **Capacitor** (wraps the React app into native Android & iOS binaries while letting browser PWA builds run from the same UI code).
* **Heavy Work Offloading:** **Web Workers** (browser) / **Native Background Threads** (mobile) so OCR, regex scanning, and indexing never freeze UI animations.

#### B. On-Device Engines (Zero-LLM)
* **OCR (Image/Scan -> Text):**
  * *Mobile (Android/iOS):* **Google ML Kit Text Recognition / Apple Vision** via Capacitor plugin (offline, free, fast on crumpled receipts).
  * *Web/Browser fallback:* **Tesseract.js (WASM)** + **PDF.js** (client-side PDF text extraction).
* **Image Pre-Processing:** Lightweight canvas / native crop, deskew, grayscale, and adaptive contrast before OCR.
* **Local Database & Search (#4 Vault + #2 Deadlines):**
  * *Mobile:* **SQLite with SQLCipher + FTS5** (`@capacitor-community/sqlite`) for encrypted storage and sub-millisecond BM25 full-text search.
  * *Web fallback:* **SQLite WASM / IndexedDB** with FlexSearch/FTS5.
* **Rule, Math & NLP Engines (Pure TypeScript Modules):**
  * **#7 Scam & URL Forensics:** Linear-time URL parser (`tldts` / `URL`), Punycode/homoglyph detector, local bloom-filter phishing cache, weighted social-engineering rules, optional `<2 MB` quantized **TF-IDF + Logistic Regression** JSON weights.
  * **#7 Bill Auditor:** Row/column OCR coordinate clustering + deterministic decimal arithmetic (`integer cents/paise` to avoid floating-point errors).
  * **#7 Fine-Print Scanner:** Sentence/clause splitter + curated rulebook with negation guards + plain-English explanation & reply templates.
  * **#2 Radar:** `chrono-node` / locale-aware date parser + editable merchant/category policy JSON + `.ics` calendar generator + Capacitor Local Notifications.

#### C. Optional Lightweight Edge & Cloud Services (For Updates, Sync & Scale)
*(Core app works 100% offline without these; backend exists only for rulepack updates, static hosting, and optional opt-in encrypted backup.)*
* **Edge CDN & Static Hosting:** Cloudflare Pages / CloudFront + R2 / S3.
* **Edge API / Sync Gateway:** Stateless **TypeScript (Cloudflare Workers / Fastify on Node)** behind an API Gateway.
* **Metadata / Sync Store:** Managed **PostgreSQL** (partitioned by `user_id` hash) + **Redis** (rate limiting & ephemeral token checks).
* **Encrypted Blob Backup:** **S3 / Cloudflare R2** via pre-signed URLs (zero-knowledge client-encrypted backups).

---

## 2. Application Architecture

### High-Level Architecture (Local-First + Thin Edge)

```text
┌──────────────────────────────────────────────────────────────────────┐
│                         USER DEVICE (95%+ OF WORK)                   │
│                                                                      │
│  ┌────────────────────────────────────────────────────────────────┐  │
│  │ UI Layer (React + Multi-Theme Engine + Bottom Tabs)            │  │
│  │  • [Check #7]  • [Radar #2]  • [Vault #4]  • [Themes/Settings] │  │
│  └───────────────────────────────┬────────────────────────────────┘  │
│                                  ▼                                   │
│  ┌────────────────────────────────────────────────────────────────┐  │
│  │ Shared Platform Abstraction Layer (Web vs Capacitor Native)    │  │
│  │  • Capture (Camera / File / Share Sheet)                       │  │
│  │  • Local OCR + PDF Parser                                      │  │
│  │  • Encrypted SQLite (SQLCipher + FTS5)                         │  │
│  │  • Local Notification Scheduler + .ics Exporter                │  │
│  └───────────────────────────────┬────────────────────────────────┘  │
│                                  ▼                                   │
│  ┌────────────────────────────────────────────────────────────────┐  │
│  │ Pure TypeScript Core Engines (Sandboxed Worker Thread)         │  │
│  │  [Scam/URL Engine]  [Bill Math Engine]  [Fine-Print Rules]     │  │
│  │  [Receipt/Trial Date Engine]           [FTS Query Parser]      │  │
│  └───────────────────────────────┬────────────────────────────────┘  │
└──────────────────────────────────┼───────────────────────────────────┘
                                   │ (Periodic / Opt-In Only)
         ┌─────────────────────────┴─────────────────────────┐
         ▼                                                   ▼
┌──────────────────────┐                        ┌─────────────────────────┐
│ Edge CDN (Static UI  │                        │ Thin Stateless Cloud    │
│ & Signed Rulepacks)  │                        │ • E2EE Backup Sync      │
│ • Ed25519 signed     │                        │ • Pre-signed R2/S3 URLs │
│ • Phishing bloom db  │                        │ • App Integrity Check   │
└──────────────────────┘                        └─────────────────────────┘
```

### Core Data Flow (Unified "Drop Anything" Pipeline)
1. **Capture:** User snaps a receipt, uploads a PDF, shares a WhatsApp message, or types a query.
2. **Sanitize & Extract (Sandboxed Worker):** Strip active scripts/links -> run local PDF text extraction or image pre-processing + offline OCR -> produce clean plain text + bounding boxes.
3. **Analyze (#7 & #2):**
   * Run **Scam / Bill Math / Fine-Print** detectors -> return explainable findings card.
   * Run **Date / Merchant / Trial / Warranty** extractor -> show 1-tap confirmation card -> schedule local notifications.
4. **Index (#4):** Store encrypted metadata + extracted text in local **SQLite FTS5** + encrypted file copy in app private storage.

---

## 3. Hardened "No-Loophole" System Security Design

Because this app handles **two high-risk extremes**—(a) **untrusted hostile inputs** (scam messages, phishing URLs, shady PDFs) and (b) **highly sensitive personal data** (medical bills, IDs, financial receipts)—every attack surface must be closed by design.

### Threat Model & Defense Controls

| Attack Vector / Loophole | Real-World Risk | Hardened Control (Zero-Loophole Design) |
| :--- | :--- | :--- |
| **1. Malicious PDF / Image / SMS Payload (XSS in WebView)** | An attacker sends `<img src=x onerror=...>` in a scam SMS or malicious PDF metadata hoping to execute JS inside the Capacitor WebView. | **Strict CSP** (`default-src 'self'; script-src 'self'; object-src 'none'`). **Zero `innerHTML` / `dangerouslySetInnerHTML`** anywhere—render all extracted text purely as escaped React text nodes. Disable JS execution inside PDF.js. |
| **2. Decompression / Image / PDF Bombs (DoS)** | A crafted 50 KB PNG/PDF decompresses to 4 GB in memory and crashes the phone. | Enforce **strict pre-decode limits**: max file size (e.g., 20 MB), max PDF page count (e.g., 50 pages per scan), max image pixel dimensions (downscale before OCR), and hard Web Worker memory/time watchdogs. |
| **3. ReDoS (Regex Denial of Service)** | Crafted text triggers catastrophic regex backtracking in fine-print or URL rules, freezing the app. | Use **linear-time regexes only** (no nested quantifiers like `(a+)+`, use `re2`/RE2-safe patterns), cap per-input string length, and run parsing inside an abortable Worker with a 500 ms timeout. |
| **4. Accidental Phishing Click / IP Leak** | While analyzing a suspicious URL in `#7`, auto-fetching a link preview leaks the user's IP or triggers a drive-by download. | **Zero automatic outbound HTTP requests** when checking messages/links. All URL forensics (homoglyph, Punycode, TLD, brand mismatch, local bloom filter) happen **100% offline**. External links cannot be clicked directly without an explicit double-confirm warning gate. |
| **5. Stolen / Rooted Device Data Theft** | Someone accesses the phone's local SQLite file or cached receipt photos directly. | Encrypt local DB with **SQLCipher (AES-256)** + encrypt stored files at rest using **AES-256-GCM**. Keep encryption keys inside **Android Keystore / iOS Keychain** (never hardcoded in JS). Disable OS cloud unencrypted auto-backup (`allowBackup="false"` on Android) and optionally blur thumbnails behind biometric/PIN lock. |
| **6. Fake Rulepack / Phishing List Poisoning** | MITM attacker or compromised CDN serves a tampered rulepack that whitelists a scam domain. | Every downloadable rulepack & phishing bloom filter is **signed offline with an Ed25519 private key**; the app embeds only the **pinned public key** and rejects any bundle whose signature or SHA-256 checksum fails. Always serve over HTTPS with HSTS. |
| **7. Server / Database Breach (If Opt-In Cloud Sync Enabled)** | Attackers dump the cloud database and steal millions of users' receipts, IDs, and bills. | **True End-to-End Encryption (Zero-Knowledge):** Files and metadata are encrypted on-device with a user-held recovery/passkey-derived key *before* upload. The server stores only opaque ciphertext blobs and cannot read user documents—even under total DB compromise. |
| **8. Bot Abuse / Credential Stuffing / API Scraping** | Automated bots hammer sync endpoints or spam account creation. | Enforce **Apple App Attest / Google Play Integrity** tokens for mobile sync, strict per-IP/per-account token-bucket rate limits at the edge, short-lived JWTs + rotating refresh tokens, and zero password-based auth (Passkeys / Magic OTP / Local-only mode by default). |
| **9. Floating-Point Rounding Errors in #7 Bill Math** | `0.1 + 0.2 !== 0.3` causes false "bill mismatch!" alerts on real receipts. | Convert all parsed currency amounts to **integer minor units (paise/cents)** before running arithmetic verification. |

### Zero-Permission Principle
* **Default mode requires zero account and zero internet permissions for core features.**
* Camera, Storage, and Notifications are requested **just-in-time** only when the user clicks Scan, Folder Vault, or Reminders—never all at first launch.

---

## 4. Handling Large Traffic (100K -> 10M+ Users)

### The Architectural Secret: Local-First Absorbs 95%+ of Load
In a typical cloud/LLM app, 1 million daily active users scanning 3 receipts/messages a day = **3 million expensive compute/API calls per day**.  
In our architecture:
* **3 million daily scans happen on users' own CPUs** -> **0 backend compute requests**.
* **Vault searches (#4)** happen in local SQLite -> **0 backend database queries**.
* **Scheduled reminders (#2)** fire from local OS schedulers -> **0 backend cron/push workers needed**.

### Scaling the Thin Cloud & Edge Layer for Massive Traffic

When millions of users open the web app, download rulepack updates, or use optional encrypted backup, the backend is built strictly for **high-fanout static delivery + tiny stateless writes**:

```text
[Millions of Devices]
        │
        ├──(95% of checks/searches)──▶ Executed 100% Locally On-Device
        │
        ├──(Static UI + Signed Rulepacks)──▶ [Global Edge CDN (Cloudflare/CloudFront)]
        │                                       • 99%+ cache hit ratio
        │                                       • Delta diffs for bloom filters
        │
        └──(Optional E2EE Sync Only)──────▶ [Edge WAF + Rate Limiter]
                                                │
                                                ▼
                                     [Stateless API Cluster (Auto-Scaled)]
                                        │               │
                        ┌───────────────┘               └───────────────┐
                        ▼                                               ▼
             [PostgreSQL (Sharded/Partitioned)]             [Pre-Signed R2/S3 URLs]
             • Only sync pointers & timestamps              • Direct client-to-bucket
             • Read replicas + PgBouncer pooling            • Encrypted blobs bypass API
```

### Key Large-Traffic Engineering Strategies

1. **99% Edge-Cached Distribution (Rulepacks & Web App):**
   * Package scam patterns, merchant policies, and phishing bloom filters as **versioned, immutable static artifacts** (`rulepack-v142.json.sig`) on a global CDN with long `Cache-Control` TTLs.
   * Ship **delta updates / compact Bloom filters** (~200–500 KB instead of full lists) and stagger client update checks with **randomized jitter** (e.g., once every 24h ± random 0–6h) to eliminate thundering-herd spikes when a new rulepack is published.
2. **Direct-to-Storage Uploads (Zero API Bottleneck for Files):**
   * For opt-in encrypted backups, the API server only validates auth/quota and returns a **60-second pre-signed S3/R2 upload URL**.
   * Encrypted PDFs/photos stream directly from the phone to object storage—API servers never buffer large binary payloads in RAM.
3. **Stateless Horizontal Auto-Scaling & Connection Pooling:**
   * Keep API nodes 100% stateless (JWT + Redis session/rate-limit store) so Kubernetes/Cloud Run/Workers scale horizontally in seconds.
   * Use **PgBouncer** + **PostgreSQL table partitioning** by `user_id` hash and **read replicas** for metadata sync queries.
4. **Backpressure, Circuit Breakers & Graceful Offline Degradation:**
   * Every sync call uses **idempotency keys** and **exponential backoff with jitter**.
   * If cloud sync ever hits peak traffic, rate limits, or an outage, **circuit breakers open immediately** and the app stays **100% functional offline**—queuing encrypted sync deltas locally until connectivity/capacity recovers.
5. **Observability Without Spying:**
   * Anonymous, opt-in health telemetry only (crash counts, OCR failure rates, rule false-positive taps)—**never log raw receipt text, URLs checked, or personal filenames**.


---

## 5. Zero-Budget / 100% Free-Tier Plan ($0/Month)

> **Constraint Update:** Run everything on **$0 budget** (free & open-source libraries + free-tier hosting) with zero surprise cloud bills.

### What Costs Literally $0 Forever (Runs On-Device)
* **Frontend & Hybrid Shell:** React + TypeScript + Vite + Tailwind CSS + Capacitor (100% free, open source).
* **OCR & PDF Parsing:** Google ML Kit (Android), Apple Vision (iOS), Tesseract.js & PDF.js (Browser) — **$0/scan, zero API keys**.
* **Local Encrypted Vault & Search:** SQLite / SQLCipher / IndexedDB — **$0/month**.
* **Notifications (#2):** Capacitor Local Notifications + `.ics` calendar export — **$0/month (no push server)**.
* **Backups in v1 (Zero-Server Trick):** Instead of paying for cloud storage early on, give users **1-tap AES-256 Encrypted Backup Export/Import (`.vaultbak`)** they can save in their own Google Drive / iCloud / PC—giving cross-device safety at **$0 backend cost**.

### Free-Tier Infrastructure Map (When Publishing Online)

| Component | Free-Tier Pick | Why It Fits ($0 Cost) | Caveat to Know |
| :--- | :--- | :--- | :--- |
| **Web / PWA Hosting + Signed Rulepacks** | **Cloudflare Pages** (or **GitHub Pages**) | Global CDN, HTTPS, unlimited static bandwidth on Cloudflare Pages | Static files only (which is all we need for v1!) |
| **Rulepack Build & Ed25519 Signing** | **GitHub Actions** (Free tier) | Automatically compiles & signs updated scam/merchant rulepacks | Free minutes are generous for public repos / scheduled daily builds |
| **Optional Serverless API (Future)** | **Cloudflare Workers** (Free tier) | 100,000 free requests/day for lightweight endpoints | Strict CPU time per request (fine for tiny sync checks) |
| **Optional Auth & Metadata DB (Future)** | **Supabase / Neon / Turso** (Free tier) | Free Postgres/libSQL + Auth for opt-in sync later | Free tiers pause after inactivity or cap storage (~500 MB) |
| **Optional Encrypted Blob Storage (Future)** | **Cloudflare R2** (Free tier) | 10 GB storage + zero egress fees | Requires card on file for Cloudflare R2 even on free tier (skip until needed!) |

### Mobile Distribution Cost Reality Check
* **Web / Installable PWA (Android, iOS, Desktop):** **$0** — anyone can open and use it right away.
* **Android App (`.apk` for your phone & early testers):** **$0** — built locally with Capacitor + Android Studio.
* **Public Store Listings (Only when ready to launch publicly):**
  * Google Play Console: **\$25 one-time** registration fee.
  * Apple Developer Program: **\$99/year** (only needed if publishing on the iOS App Store).

### Recommended $0 Starting Path
1. Build **v1 completely serverless** (`React + TypeScript + Capacitor + Local Engines + Encrypted .vaultbak Export/Import`).
2. Host the Web/PWA + signed rulepacks on **Cloudflare Pages** or **GitHub Pages** for **$0/month**.
3. Build Android `.apk` locally for **$0** to test native ML Kit OCR, Share Sheet, and offline notifications on a real phone.
4. Only touch cloud DBs or store fees *after* real users love the app.


---

## 6. Future-Proof "Free-to-Paid Without Rewrites" Architecture (Ports & Adapters)

> **Goal:** Ship 100% free & local today, while keeping the codebase structured so adding **Paid / Pro / Cloud** upgrades later is a **drop-in adapter swap**—never a rewrite.

### Core Pattern: Hexagonal Architecture (Ports & Adapters)
The React UI and business workflows **never call concrete tools directly** (no direct calls to `Tesseract`, `IndexedDB`, `Capacitor`, or cloud APIs inside components). Everything goes through clean **TypeScript interfaces (Ports)** wired at app startup via a **Provider Registry**.

```text
┌──────────────────────────────────────────────────────────┐
│            UI & Domain Workflows (Unchanged)             │
│         [Check #7]     [Radar #2]     [Vault #4]         │
└───────────────────────────┬──────────────────────────────┘
                            ▼
┌──────────────────────────────────────────────────────────┐
│              Stable TypeScript Interfaces (Ports)        │
│  IOcrEngine | IAnalyzer | IVaultStore | INotifier | IAuth│
└───┬────────────────┬─────────────────┬──────────────┬────┘
    │ (Free v1)      │ (Optional Pro)  │              │
    ▼                ▼                 ▼              ▼
[Local OCR]    [Cloud Vision]    [SQLite/IDB]   [E2EE Cloud Sync]
[Rule Engine]  [Pro Enricher]    [Local Alerts] [Push / Email / WA]
```

### Pluggable Upgrade Map (Zero Rewrite Required)

| Port Interface | Free v1 Implementation (`$0`) | Optional Paid / Pro Upgrade (Later) | Why No Rewrite Is Needed |
| :--- | :--- | :--- | :--- |
| **`IOcrEngine`** | `LocalOcrAdapter` (ML Kit / Vision / Tesseract.js) | `EnhancedCloudOcrAdapter` (for complex/handwritten docs) | Both return the exact same `ExtractedDoc { text, blocks, confidence }` shape |
| **`IAnalyzer`** | `DeterministicRuleEngine` (scam, math, fine-print, dates) | `HybridProAnalyzer` (runs local rules first, optionally adds deeper verification) | UI only renders `AnalysisReport { riskLevel, findings[], mathCheck, deadlines[] }` |
| **`IVaultStore`** | `LocalEncryptedVault` (SQLCipher / IDB + `.vaultbak`) | `SyncedVaultDecorator` (wraps `LocalEncryptedVault` + delta sync to cloud) | Local DB stays source of truth; cloud sync wraps it cleanly as a decorator |
| **`INotifier`** | `LocalSchedulerAdapter` (OS alerts + `.ics` export) | `MultiChannelNotifier` (Web/Mobile Push + Email/WhatsApp reminders) | Same `scheduleReminder(deadline)` contract |
| **`IEntitlements`** | `FreeForeverProvider` (`tier: 'free'`) | `StoreBillingProvider` (Play Billing / StoreKit / Stripe / RevenueCat) | UI checks capabilities (`caps.canCloudSync`), not hardcoded plan names |

### 4 Robustness Rules Built In From Day 1

1. **Sync-Ready Schema From Day 1 (Even While 100% Offline):**
   * Every record (`documents`, `deadlines`, `checks`) uses **UUIDv7 / ULID primary keys** (never auto-increment `1, 2, 3`), plus `created_at_utc`, `updated_at_utc`, `deleted_at_utc` (soft-delete tombstone), and `schema_version`.
   * *Payoff:* When multi-device cloud sync is added later, there are **zero ID collisions** and existing local users migrate seamlessly.
2. **Automatic Fallback Chain (Paid -> Free Local):**
   * Any optional cloud/paid adapter must wrap calls with a timeout + circuit breaker that **falls back automatically to the Free Local Adapter** if the user is offline or a service is down.
3. **Versioned Migrations & Portable `.vaultbak` Format:**
   * All local DB schemas and `.vaultbak` backup files carry a `schema_version` with deterministic forward-only migration scripts so user data from v1 never breaks in v2+.
4. **Capability Flags Instead of Scattered `if (isPaid)` Checks:**
   * Resolve a clean `Capabilities` object once at boot (`{ cloudSync, multiChannelAlerts, enhancedOcr, extraThemes }`). Moving a feature between free and paid later takes **one config change**, not hunting through 40 UI files.


---

## 7. Restricted User-Owned Google Drive Backup & Zero-Breach Architecture

> **Requirement:** Let users *optionally* grant restricted permission to back up encrypted Vault snapshots directly to **their own Google Drive**, while keeping manual `.vaultbak` download/upload completely free and ensuring **zero chance of user data exposure even if CheckFirst servers are compromised**.

### How Restricted Access Works (Least-Privilege OAuth Scopes)
* **Never request full Drive access** (`drive` or `drive.readonly` are strictly forbidden).
* Use **only** Google's sandboxed least-privilege scopes:
  * **`https://www.googleapis.com/auth/drive.file`** (App-Created Files Only): CheckFirst can **only** see and update the exact `.vaultbak` backup files CheckFirst itself created (e.g., inside `CheckFirst Encrypted Backups/`). It has **0% permission** to list, read, or modify the user's personal Docs, Photos, or Drive folders.
  * *(Alternative: `drive.appdata` for an invisible hidden app folder inside Drive; `drive.file` is preferred because users can also see and delete the `.vaultbak` file anytime in their own Drive!)*

### Why Even a Full CheckFirst Server Hack Cannot Breach User Data (3-Lock Model)
1. **Lock 1 — Zero-Server Token Storage (In-Memory OAuth / PKCE Only):**
   * Google Drive OAuth tokens live **strictly in volatile client RAM** on the user's device—never stored in CheckFirst's Postgres/backend. Hacking CheckFirst's database yields **zero Google Drive access tokens**.
2. **Lock 2 — Client-Side Envelope Encryption BEFORE Upload (`PBKDF2-SHA256 + AES-256-GCM`):**
   * Before leaving the phone/browser, the backup JSON is encrypted locally with the user's personal Vault Passphrase (`150,000` PBKDF2 iterations + random salt/IV + AES-256-GCM).
   * Even if **both** CheckFirst *and* the user's Google Drive file were compromised, attackers obtain only opaque AES-256-GCM ciphertext.
3. **Lock 3 — Complete User Choice & Instant Revocation:**
   * Opt-in toggle (`Google Drive Restricted Auto-Backup` vs `Manual .vaultbak Export/Import Only`), plus 1-click Google OAuth token revocation (`google.accounts.oauth2.revoke`) right inside CheckFirst.


---

## 8. Backend Implementation, Passive Threat Interception & Mobile APK Strategy

### A. What Backend Components Are Actually Needed (Free-Tier Compatible)
1. **What Already Runs Serverless / Free Tier:**
   * Customer Auth, Row-Level Security DB (`documents`, `deadlines`, `check_history`, `profiles`) via **Supabase Free Tier** (`supabase/schema.sql`), plus client-side AES-256-GCM **Restricted Google Drive (`drive.file`)** backup.
2. **Thin Edge Backend (To Add Next — Cloudflare Workers Free Tier: 100k req/day):**
   * **Safe Redirect Unshortener (`GET /api/unshorten`):** Resolves `bit.ly` / `tinyurl` / `rb.gy` redirect chains server-side (HEAD/redirect-only, never fetches body scripts) so the user's phone IP is never exposed to scammers.
   * **Signed Threat-Feed Compiler (GitHub Actions -> CDN):** Pulls open phishing/malware feeds (`URLhaus`, `OpenPhish`), compiles a compact Bloom filter (~300 KB), signs it with `Ed25519`, and serves it via Cloudflare Pages CDN for 0 ms offline link checks on devices.

### B. Solving the "Nobody Copies & Pastes Every Link" UX Problem
Manual copy-paste does **not** stick for daily phishing defense. To warn users **at the exact moment they tap a link or receive a malicious `.apk`**, CheckFirst uses OS-level passive hooks (respecting Play Store policies):

1. **Android Safe Link Gatekeeper (`ACTION_VIEW` / `ROLE_BROWSER`):**
   * Registers CheckFirst as a lightweight link relay. When a user taps a link in WhatsApp/SMS, CheckFirst inspects it locally in `< 50 ms`:
     * *Safe:* Instantly forwards to the user's normal browser with near-zero friction.
     * *High Risk:* Blocks before the browser opens and displays CheckFirst's clearly branded warning card.
2. **On-Device Local DNS Shield (Android `VpnService`, No Remote Tunnel):**
   * Inspects only DNS hostname queries locally against the signed phishing/malware Bloom filter—blocking malicious domains across *every* app (Chrome, WhatsApp, Instagram, SMS) without spying on traffic.
3. **WhatsApp `.apk` Scam Guard (Play-Store Safe Path):**
   * Register for `.apk` (`application/vnd.android.package-archive`) view/share intents + optional user-approved `PackageInstaller` / `PACKAGE_ADDED` audit: inspects requested dangerous permissions (`READ_SMS`, `BIND_ACCESSIBILITY_SERVICE`, `REQUEST_INSTALL_PACKAGES`) to warn users immediately against fake KYC/wedding-invite banking trojans.
   * *(Avoid broad `MANAGE_EXTERNAL_STORAGE` or undeclared `AccessibilityService` / `NotificationListenerService` scraping in Play Store builds—stick to explicit Prominent Disclosure + Share Sheet + Link/APK intent handlers.)*
4. **OS Share Sheet (Android & iOS) + Desktop Browser Extension (MV3):**
   * Long-press any suspicious WhatsApp message, bill photo, or PDF -> `Share -> CheckFirst`; and run the exact same TypeScript `urlForensics` + ML engine inside a lightweight Chrome/Edge extension for WhatsApp Web & Gmail.

### C. Do We Need a Separate Mobile Codebase?
* **No.** Because CheckFirst is built with **React + TypeScript + Vite**, adding **Capacitor** (`@capacitor/core`, `@capacitor/cli`, `@capacitor/android`) wraps this exact repository into a real installable **Android `.apk`** (`android/` directory) with zero UI rewrite.
* Native Kotlin plugins inside `android/` cleanly attach to our existing Ports (`ML Kit Offline OCR`, `Share Sheet`, `Local Notifications`, `Link Gatekeeper`, `.apk Permission Inspector`) while web/PWA testing continues from the same repo.
