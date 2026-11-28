# Product Design, Screen Flows, Data Schema & MVP Roadmap

> **Purpose:** Complete v1 product blueprint bridging our brainstorm, zero-LLM engines, and Ports & Adapters architecture into an actionable build plan for everyday users (ages 20 to 70+).

---

## 1. Everyday UX Philosophy (Ages 20 to 70+)

* **Zero Jargon:** Never show words like *"Regex"*, *"OCR"*, *"FTS5"*, *"Heuristics"*, or *"SQLite"* in the UI. Speak in plain everyday terms:
  * **Check** (*"Is this message, bill, or fine print safe & fair?"*)
  * **Radar** (*"What's about to expire, renew, or lose return eligibility?"*)
  * **Vault** (*"Find any saved receipt, ticket, ID, or screenshot in 1 second."*)
* **Value in 30 Seconds (No Sign-Up Wall):** Opening the app drops the user straight into the main screen with **sample test cards** (*"Try a sample fake bank SMS"* / *"Try a sample restaurant bill"*) so anyone immediately sees how it works.
* **Thumb-Friendly Bottom Navigation:** 3 core tabs (`Check`, `Radar`, `Vault`) + top-right **Settings / Theme / Backup** icon.

---

## 2. v1 Screen Map & User Flows

```text
┌──────────────────────────────────────────────────────────┐
│  Header: App Name              [Theme 🎨]  [Settings ⚙️]  │
├──────────────────────────────────────────────────────────┤
│                                                          │
│                  ACTIVE TAB CONTENT                      │
│                                                          │
│   [1. Check (#7)]   [2. Radar (#2)]   [3. Vault (#4)]    │
│                                                          │
├──────────────────────────────────────────────────────────┤
│      🔍 Check      │      ⏰ Radar      │     🗂️ Vault     │
└──────────────────────────────────────────────────────────┘
```

### Flow 1: `Check` Tab (#7 — Scam, Bill & Fine-Print)
1. **Landing Card (3 Big Clear Actions):**
   * **Paste Text / Link** (SMS, WhatsApp message, email)
   * **Scan / Upload Photo or PDF** (bill, receipt, rental/loan contract)
   * **Try Sample** (1-tap demo inputs for instant trust)
2. **Mode Auto-Detect (with 1-tap override pills):** `Scam / Link` | `Bill Math` | `Fine Print`
3. **Results Screen (Traffic-Light Clarity):**
   * **Verdict Banner:** Green (*Looks Clear*), Amber (*Check These Details*), Red (*High Risk / Red Flags Found*).
   * **Exact Findings List:** Plain-English cards pointing to exact lines/URLs (e.g., *"Lookalike link detected"*, *"Total is ₹140 higher than item sum"*, *"Auto-renews unless cancelled 15 days early"*).
   * **Action Buttons:**
     * *Copy Safe Reply / Question* (for bills & contracts)
     * **Save to Vault (#4)** + **Track Dates on Radar (#2)** (1-tap handoff!)

### Flow 2: `Radar` Tab (#2 — Expiry, Returns & Subscriptions)
1. **Top Summary Strip:** `Urgent (Next 3 Days)` count + `Active Monthly Subscriptions` total.
2. **Timeline Sections:**
   * **Expiring Soon** (color-coded badges: `Return in 2 days`, `Trial ends tomorrow`)
   * **Upcoming This Month**
   * **Warranty Vault** (active 6-mo / 1-yr / 2-yr warranties)
3. **Add New Item (+):**
   * Snap/Upload receipt -> **1-Tap Confirmation Card** (*Merchant, Amount, Purchase Date, Return By, Warranty Until*) -> **Save + Add `.ics` / Local Reminder**.
   * Or **Quick 5-Second Trial Add** (*Service name, trial days, cost after trial*).

### Flow 3: `Vault` Tab (#4 — Memory Search)
1. **Top Search Bar:** Natural everyday search (*"train ticket"*, *"electricity bill"*, *"last week"*).
2. **One-Tap Filter Chips:** `All` | `Bills & Receipts` | `Tickets` | `Contracts` | `Screenshots` | `This Month`.
3. **Results Cards:** Thumbnail/type icon + title + matched text snippet highlighted + `Open`, `Copy Text`, or `Run Check (#7)`.

### Flow 4: `Themes & Backup` Sheet
* **Theme Selector (Live Preview):**
  1. `Clean Daylight` (default)
  2. `Midnight Dark`
  3. `Warm Paper`
  4. `Senior High-Contrast` (larger font + strong borders)
  5. `Fresh Mint`
* **Backup & Restore ($0 Serverless):**
  * `Export Encrypted Backup (.vaultbak)` (user sets passphrase)
  * `Restore From Backup`
* **Safety Lock (Optional):** App PIN / Biometric lock toggle.

---

## 3. Sync-Ready Local Data Schema (v1)

> All IDs are **UUIDv7 / ULID**, all timestamps are **UTC ISO-8601**, all money values are **integer minor units** (paise/cents), and deletes use **soft tombstones (`deleted_at_utc`)** so future Pro cloud sync works with zero migrations/collisions.

```sql
-- Schema tracking for safe forward migrations
CREATE TABLE schema_migrations (
  version INTEGER PRIMARY KEY,
  applied_at_utc TEXT NOT NULL
);

-- Saved files, receipts, PDFs, screenshots, and pasted items (#4)
CREATE TABLE documents (
  id TEXT PRIMARY KEY,                    -- UUIDv7 / ULID
  schema_version INTEGER NOT NULL DEFAULT 1,
  doc_type TEXT NOT NULL,                 -- 'receipt' | 'bill' | 'contract' | 'message' | 'ticket' | 'other'
  title TEXT NOT NULL,
  merchant TEXT,
  raw_text TEXT NOT NULL DEFAULT '',
  file_path TEXT,                         -- Encrypted local file reference (nullable for pasted text)
  mime_type TEXT,
  file_hash TEXT,                         -- SHA-256 for deduplication
  amount_minor INTEGER,                   -- Integer cents/paise (nullable)
  currency TEXT DEFAULT 'INR',
  doc_date_utc TEXT,
  created_at_utc TEXT NOT NULL,
  updated_at_utc TEXT NOT NULL,
  deleted_at_utc TEXT                     -- Tombstone for future multi-device sync
);

-- Fast full-text search index (#4)
CREATE VIRTUAL TABLE vault_fts USING fts5(
  doc_id UNINDEXED,
  title,
  merchant,
  raw_text,
  doc_type,
  tokenize = 'porter unicode61'
);

-- Deadlines: returns, free trials, warranties, renewals (#2)
CREATE TABLE deadlines (
  id TEXT PRIMARY KEY,
  schema_version INTEGER NOT NULL DEFAULT 1,
  document_id TEXT REFERENCES documents(id),
  deadline_type TEXT NOT NULL,            -- 'return' | 'trial' | 'warranty' | 'subscription'
  title TEXT NOT NULL,
  merchant TEXT,
  amount_minor INTEGER,
  currency TEXT DEFAULT 'INR',
  billing_cycle TEXT,                     -- 'once' | 'monthly' | 'yearly'
  due_at_utc TEXT NOT NULL,
  remind_offsets_json TEXT NOT NULL,      -- e.g. '[-259200, -86400]' (seconds before due)
  status TEXT NOT NULL DEFAULT 'active',  -- 'active' | 'done' | 'cancelled' | 'expired'
  created_at_utc TEXT NOT NULL,
  updated_at_utc TEXT NOT NULL,
  deleted_at_utc TEXT
);

-- Saved check verdicts (#7)
CREATE TABLE checks (
  id TEXT PRIMARY KEY,
  schema_version INTEGER NOT NULL DEFAULT 1,
  document_id TEXT REFERENCES documents(id),
  check_kind TEXT NOT NULL,               -- 'scam' | 'bill_math' | 'fine_print'
  risk_level TEXT NOT NULL,               -- 'low' | 'warn' | 'high'
  summary TEXT NOT NULL,
  findings_json TEXT NOT NULL,            -- Structured rule triggers & math breakdown
  rulepack_version TEXT NOT NULL,
  created_at_utc TEXT NOT NULL,
  updated_at_utc TEXT NOT NULL,
  deleted_at_utc TEXT
);

-- Local preferences & theme state
CREATE TABLE app_preferences (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL,
  updated_at_utc TEXT NOT NULL
);
```

---

## 4. Core TypeScript Port Contracts (Free-to-Paid Ready)

```text
src/
├── core/
│   ├── domain/          # Shared types: Document, Deadline, AnalysisReport, Capabilities
│   ├── ports/           # Interfaces: IOcrEngine, IAnalyzer, IVaultStore, INotifier, IEntitlements
│   └── engines/         # Pure TS zero-LLM engines (#7 scam/bill/fine-print, #2 dates, #4 query)
├── adapters/
│   ├── free/            # LocalOcr, DeterministicAnalyzer, LocalVault, LocalNotifier, FreeEntitlements
│   └── pro/             # (Future optional drop-ins: CloudSyncDecorator, PushNotifier, Billing)
├── platform/            # Web vs Capacitor bridge detection & safe abstractions
├── themes/              # CSS token themes (daylight, midnight, warm-paper, senior-hc, mint)
└── ui/                  # React screens: CheckTab, RadarTab, VaultTab, ThemeSheet, BackupSheet
```

---

## 5. Phased Build Roadmap ($0 Cost)

1. **Phase 1 — Pure TypeScript Core Engines + Unit Tests (Immediate Next Step)**
   * Build and test `#7` (URL/scam scorer, integer bill math auditor, fine-print clause scanner), `#2` (date/trial/warranty extractor + `.ics` generator), and `#4` (query intent parser) with real-world sample fixtures.
2. **Phase 2 — Multi-Theme Mobile-First Web/PWA App**
   * Build React + Tailwind UI (`Check`, `Radar`, `Vault`), theme switcher (5 themes including Senior High-Contrast), `Tesseract.js` + `PDF.js` local extraction, IndexedDB/SQLite WASM vault, and `.vaultbak` export/import.
   * Deploy free on **Cloudflare Pages / GitHub Pages**.
3. **Phase 3 — Capacitor Android Wrap (Still $0)**
   * Wrap with Capacitor to swap in **Google ML Kit offline OCR**, **SQLCipher FTS5**, **Local Scheduled Notifications**, and **Android Share Sheet** (direct share from WhatsApp/SMS/Files).
4. **Phase 4 — Optional Pro Upgrades (Zero Rewrite)**
   * Plug in `SyncedVaultDecorator` + `MultiChannelNotifier` + `StoreBillingProvider` cleanly behind existing Port interfaces only if/when desired.
