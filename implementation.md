# Implementation Discussion Log

> **Target Ideas:** `#4` (Local "Where Did I Put That?" Memory Search) & `#7` ("Is This Legit / Fair?" — Fine-Print, Bill & Scam Checker)  
> **Hard Constraints:**
> 1. **Zero LLM / Zero API Charges:** No external LLM APIs or per-call token costs. Everything runs via lightweight local engines (deterministic rules, heuristics, local OCR, classical IR/ML).
> 2. **Common-User Priority (Ages 20+):** Must feel effortless for non-technical users (plain-language results, zero config, drag-and-drop / photo / single search bar).

---

## Shared Local Foundation (Why #4 and #7 Pair Well)

Both tools rely on the same core local pipeline: **turning messy real-world files/text (PDFs, photos, screenshots, messages) into structured, searchable, verifiable text on-device.**

```text
[Files / Photos / PDFs / Pasted Text]
                │
                ▼
  ┌───────────────────────────┐
  │ Local Extraction Pipeline │
  │ • PDF/Docx text parser    │
  │ • Local OCR (images/scans)│
  │ • Normalization & cleanup │
  └─────────────┬─────────────┘
                │
       ┌────────┴────────┐
       ▼                 ▼
[#4 Memory Search]  [#7 Legit / Fair Checker]
• SQLite FTS5       • Scam & URL forensics
• Time/type parser  • Bill math & fee audit
• Local index       • Clause red-flag rules
```

---

## Idea #4 — Local "Where Did I Put That?" Memory Search (Zero-LLM)

### Goal for Common Users (20+)
Not just a developer clipboard tool—make it an everyday **"Personal File & Screenshot Finder"** where anyone can find a lost train ticket, electricity bill, Aadhaar/ID scan, warranty PDF, or copied link using normal words.

### Lightweight Local Engine Architecture

1. **Ingestion & Folder Watchers**
   * Watch high-signal everyday folders (`Downloads`, `Desktop`, `Screenshots`, `Documents` or user-picked folders) + optional clipboard/saved-links history.
   * Incremental indexing: hash file (`size + mtime` or fast partial SHA-256) so unchanged files are never re-processed.

2. **Local Text & Metadata Extraction**
   * **PDFs & Docs:** Native text extraction (`pdfplumber` / `pypdf` / `pdf.js` / `mammoth`). Fall back to OCR only when a PDF page has no text layer (scanned docs).
   * **Images & Screenshots:** Lightweight local OCR:
     * OS-native OCR (e.g., Windows `Windows.Media.Ocr` / macOS Vision) for near-zero footprint and fast speed, OR
     * Portable **RapidOCR (ONNX)** / **Tesseract** for cross-platform consistency.
   * **Auto-Tagging (Rule + Regex):** Detect everyday categories automatically without an LLM:
     * *Receipt / Bill* (currency symbols, `"subtotal"`, `"total"`, `"GST/VAT"`, `"invoice"`).
     * *Ticket / Booking* (`"PNR"`, `"boarding"`, `"check-in"`, `"seat"`).
     * *ID / Official Doc* / *Link / Note*.

3. **Search & Natural-Query Engine (No LLM)**
   * **Primary Search:** **SQLite FTS5** with BM25 ranking + prefix matching + trigram/fuzzy fallback (handles typos like `"reciept"` -> `"receipt"`).
   * **Rule-Based Query Intent Parser:** Parse common natural phrases locally before hitting SQLite:
     * Time expressions (*"yesterday"*, *"last Tuesday"*, *"last month"*, *"in October"*) -> date filter (`dateparser` / `chrono` rules).
     * File hints (*"photo"*, *"screenshot"*, *"PDF"*, *"link"*) -> file-type filter/boost.
     * Everyday synonyms (local tiny dictionary: `"bill"` <-> `"invoice"`, `"receipt"`, `"payment"`; `"flight"` <-> `"boarding pass"`, `"ticket"`).
   * **Optional Upgrade (Still Zero-LLM, $0):**
     * *Tier A (Simplest, <15 MB):* Pure FTS5 + fuzzy + synonym map. Instant and tiny.
     * *Tier B (Semantic boost, ~30–80 MB):* Tiny local quantized embedding model (e.g., `all-MiniLM-L6-v2` ONNX) + cosine similarity blended with BM25—works offline with zero API cost.

4. **Common-User UX**
   * **Single search box** + **one-click category pills** (`Bills`, `Screenshots`, `PDFs`, `This Week`, `Copied Links`).
   * Instant **snippet highlight + thumbnail preview** + one-click **Open File / Open Folder / Copy Text**.

### Key Challenges & Mitigations
* **OCR CPU usage on huge folders:** Process in a low-priority background queue; skip huge binaries/videos/system files; throttle during active battery use.
* **Privacy:** 100% local SQLite DB; easy folder exclusion list; zero cloud sync required.

---

## Idea #7 — "Is This Legit / Fair?" Fine-Print, Bill & Scam Checker (Zero-LLM)

### Why Zero-LLM Is Actually a Strength Here
For scams, bills, and contracts, users need **verifiable facts and clear reasons**—not guesses. A deterministic rule + math + classical-ML engine never hallucinates numbers, runs in milliseconds, and can point to the exact line or URL trick that triggered a warning.

### Lightweight Local Engine Architecture (3 Sub-Engines)

#### Sub-Engine A: Scam & Phishing Message Checker
* **Input:** Pasted SMS, WhatsApp text, email, or screenshot (via local OCR).
* **1. URL & Domain Forensics (Deterministic):**
  * Extract all URLs; inspect Punycode (`xn--`), Unicode homoglyphs (`paypa1.com`, `arnazon`), URL shorteners (`bit.ly`, `tinyurl`), raw IP addresses, suspicious TLDs (`.xyz`, `.top`, `.click` combined with bank/courier/gov keywords), and misleading subdomains (`sbi-login.verify-account.xyz`).
  * Compare against a small **local brand whitelist** (official bank/courier/utility domains) + optional locally cached open phishing feed (bloom filter updated periodically, zero per-check API calls).
* **2. Social-Engineering Pattern Scorer (Weighted Rule Engine):**
  * **Urgency / Threat:** *"suspended within 24 hours"*, *"legal action"*, *"KYC blocked"*, *"final notice"*.
  * **Credential / Money Trap:** *"OTP"*, *"PIN"*, *"CVV"*, *"click to claim refund/prize"*, *"pay small customs/delivery fee"*.
  * **Channel Mismatch:** Message claims to be a major bank/agency but uses a personal phone number, free email (`@gmail.com`), or unofficial domain.
* **3. Tiny Offline Classifier (Optional Classical ML):**
  * **TF-IDF + Logistic Regression / Linear SVM** trained offline on public spam/smishing datasets. Model size `< 2 MB`, inference `< 5 ms`, zero external calls.
* **Output:** Clear traffic-light verdict (**Looks Safe / Be Careful / High Scam Risk**) + plain-English bullet list of *exact* clues found.

#### Sub-Engine B: Bill & Receipt Auditor
* **Input:** Photo/PDF of a hospital, restaurant, repair, utility, or shopping bill.
* **1. Line-Item & Layout Parser:** Local OCR + row/column alignment heuristics to extract line descriptions, quantities, unit prices, taxes, discounts, fees, and grand total.
* **2. Deterministic Math & Anomaly Checks:**
  * **Sum Verification:** Check `sum(line_items) + taxes + fees - discounts == total`. Flag any discrepancy immediately.
  * **Quantity × Unit-Price Check:** Flag rows where `qty × unit_price != row_total`.
  * **Duplicate Charge Detector:** Fuzzy-match item descriptions with identical amounts on the same bill.
  * **Hidden / Extra Fee Scanner:** Flag terms like *"service charge"* (especially if tip/gratuity is also present), *"convenience fee"*, *"platform fee"*, *"admin/misc charge"*, *"late fee"*.
  * **Tax Sanity Check:** Calculate effective tax rate (`tax / subtotal`) and flag unusual spikes or double-taxation on fees.
* **Output:** Annotated bill breakdown showing **Math Check (Pass/Mismatch)** + highlighted suspicious/extra charges + total potential overcharge.

#### Sub-Engine C: Fine-Print & Contract Red-Flag Scanner
* **Input:** Rental agreement, loan terms, gym/app T&Cs, job offer, warranty PDF/photo.
* **1. Clause Splitter:** Segment text by headings, numbered bullets, and sentence boundaries.
* **2. Curated Red-Flag Rulebook (Regex + Proximity Scoring + Negation Awareness):**
  * **Auto-Renewal & Cancellation Traps:** `"automatically renew"`, `"unless cancelled [N] days"`, `"non-refundable"`, `"early termination fee"`, `"lock-in period"`.
  * **Unilateral Power & Hidden Penalties:** `"sole discretion"`, `"without prior notice"`, `"liquidated damages"`, `"compound interest"`, `"penalty of"`.
  * **Rights & Privacy Waivers:** `"binding arbitration"`, `"waive right"`, `"sell or share personal data"`, `"indemnify"`.
  * **Everyday Rent / Deposit Traps:** `"forfeit security deposit"`, `"deduct painting"`, `"enter without notice"`.
* **3. Plain-English Explanation Cards + Action Templates:**
  * Every matched rule maps to a **human-written plain-English warning** (no LLM needed!) and a **ready-to-copy question** the user can send back (*"Could you clarify how early cancellation works and whether auto-renewal can be turned off?"*).

### Key Challenges & Mitigations
* **Messy phone photos (crumpled receipts, poor lighting):** Add basic local image pre-processing before OCR (auto-deskew, grayscale, adaptive contrast/thresholding via OpenCV/Pillow) + let users quickly tap/correct misread totals if needed.
* **Legal/medical disclaimer clarity:** Frame outputs clearly as *"automated checks & red flags to double-check"* rather than formal legal/medical advice.

---

## Possible Tech Stack Options (100% Local, $0 Runtime Cost)

| Option | Stack | Best Fit For | Pros | Cons |
| :--- | :--- | :--- | :--- | :--- |
| **A. Client-Side Web / PWA** | TypeScript + `pdf.js` + `tesseract.js` + SQLite WASM / IndexedDB | **#7** (works instantly on phone/desktop browser) | Zero install, total privacy, $0 server/API cost | Browser cannot silently auto-watch OS folders for **#4** |
| **B. Desktop App (Tauri / Electron + Local Engine)** | Tauri (Rust) or Electron + SQLite FTS5 + OS OCR / RapidOCR | **#4** + **#7** combined | Native folder watcher, global shortcut, simple double-click installer | Requires desktop install; separate mobile story |
| **C. Python Local Backend + Clean Web UI** | Python (`FastAPI` + `sqlite3` FTS5 + `pdfplumber` + `RapidOCR` + `scikit-learn`) + simple HTML/React UI | **Fastest MVP** to prototype & iterate both **#4** and **#7** | Huge library support for OCR, PDF parsing, and classical NLP | Packaging for non-tech end users needs a wrapper (PyInstaller/Tauri sidecar) |

---

## Suggested Build Strategy (Step-by-Step)

1. **Pick which one to build MVP first** (or share one unified app with 2 tabs: **"Find My Stuff (#4)"** and **"Check This (#7)"**).
2. **Start with Option C (Python local engine + lightweight local Web UI)** to validate extraction accuracy, search quality, and rule precision on real receipts, PDFs, leases, and scam texts—then package it into a one-click desktop app (Option B) or browser PWA (Option A for #7) for common users.

---

## Open Decisions for Next Discussion
1. Do we build **#4** and **#7** as **two separate focused tools**, or **one unified "Personal Safety & Memory" local app**?
2. Which one do you want to **prototype first**—`#4` (Memory Search) or `#7` (Legit/Fair Checker)?
3. Preferred target platform for the first version: **Windows desktop app**, **cross-platform web/PWA** (phone + PC), or **Python prototype first**?


---

## Idea #2 — Expiry, Return-Window & Subscription Radar (Zero-LLM)

### How #2 Fits With #4 and #7
Interestingly, **#2, #4, and #7 can share the exact same local backbone** (OCR + PDF parser + SQLite):
* **#4** indexes the document so you can find it later.
* **#7** checks the bill/fine-print for errors, fees, or traps.
* **#2** extracts dates/deadlines from that same receipt, email, or warranty card and watches the clock for you.

### Lightweight Local Engine Architecture

1. **Zero-Friction Inputs (For Everyday Users 20+)**
   * **Camera / Screenshot / PDF Drop:** Snap a paper receipt, warranty card, or upload an invoice PDF.
   * **Paste / `.eml` Drop:** Paste an order confirmation, free-trial email, or subscription welcome message.
   * **Quick 3-Tap Manual Entry:** Fallback for quick trials (e.g., *"App trial • 7 days • ₹199/mo"* in 5 seconds).
   * **Optional Local Inbox Filter:** Scan user-approved local `.eml`/IMAP messages matching deterministic receipt keywords (`"order confirmed"`, `"trial"`, `"invoice"`, `"renews on"`), strictly on-device.

2. **Local Extraction Engine (No LLM)**
   * **Step 1 — Text & OCR:** Reuse the shared `pdfplumber`/`pdf.js` + `RapidOCR`/`Tesseract`/OS OCR pipeline (with basic deskew/contrast cleanup for phone photos).
   * **Step 2 — Deterministic Field Parsers (Regex + Proximity Rules):**
     * **Merchant / Service:** Top-lines receipt heuristic (first 1–3 uppercase/header lines) or email sender domain + local merchant dictionary.
     * **Purchase Date & Amount:** `dateparser` / `chrono` + currency regex anchored near `"Date"`, `"Order Date"`, `"Total"`, `"Paid"`.
     * **Deadline & Cycle Phrases:**
       * *Return Window:* `"return within [N] days"`, `"returnable until [DATE]"`, `"exchange by [DATE]"`.
       * *Warranty:* `"[N] year warranty"`, `"[N] months warranty"`, `"valid till [DATE]"`.
       * *Trials & Subscriptions:* `"[N]-day free trial"`, `"charged [AMT] on [DATE]"`, `"renews monthly/annually"`, `"next billing date"`.
   * **Step 3 — Local Merchant & Category Policy Fallback Table:**
     * Many receipts don't print their return window. Use a **local editable JSON ruleset** of common defaults (e.g., *Electronics -> 7–14 day return / 1-yr warranty; Clothing -> 30-day return; Generic trial -> prompt user to pick 7/14/30 days*).
   * **Step 4 — 1-Tap Confirmation Card:**
     * Immediately show what was extracted (*"Amazon • ₹2,499 • Return by Dec 5 • 1-Yr Warranty"*) with quick-edit chips so one tap fixes any misread (like `DD/MM` vs `MM/DD` date ambiguity).

3. **Deadline Scheduler & Notification Engine**
   * **SQLite Schema:** Store `item_name`, `merchant`, `category`, `amount`, `purchase_date`, `return_deadline`, `warranty_expiry`, `next_renewal_date`, `billing_cycle`, `status`, and `linked_file_path`.
   * **Smart Deterministic Nudge Timing:**
     * **Free Trials:** Alert at `T - 2 days` and `T - 4 hours` before paid conversion.
     * **Return Windows:** Alert at `T - 3 days` and `T - 1 day`.
     * **Subscriptions:** Alert at `T - 3 days` before annual/monthly renewal (*"Still using this?"*).
     * **Warranties:** Alert at `T - 30 days` and `T - 7 days` before expiry.
   * **Zero-Server Alert Delivery (So Alerts Actually Reach Common Users):**
     * **OS Native Notifications** (via desktop tray/background worker) +
     * **1-Click `.ics` Calendar Export** (pushes the deadline straight into Google/Apple/Outlook Calendar so the user gets reliable phone notifications even without a cloud server or open browser tab).

4. **Everyday UI ("Radar" View)**
   * **Action Queue:** `Expiring This Week` (urgent) -> `Upcoming This Month` -> `Warranty Vault`.
   * **Monthly Subscription Burn Counter:** Simple `SUM` of active recurring subscriptions (`"You have 5 active subscriptions totaling $48/mo"`).
   * **Return/Cancel Quick Card:** Opens the original receipt photo/order ID alongside a local directory link to that merchant's return/cancel page.

### Key Challenges & Mitigations
* **Date format confusion (`04/05/2026`):** Use system locale + merchant region hint, and highlight the interpreted date on the 1-tap confirmation card.
* **Alerts failing when browser/app is closed:** Pair local desktop notifications with `.ics` calendar event generation so mobile phones still ring on time without needing any cloud push server.

---

## Unified Picture: How #2 + #4 + #7 Could Become One Cohesive Everyday Tool
Instead of three disconnected utilities, they form a natural **Personal Paperwork & Money Guard** built on one local engine:
1. **Drop or snap anything** (receipt, bill, contract, screenshot, suspicious message).
2. **#7 Checks it** (*"Is this bill math right? Any hidden fees or scam links?"*).
3. **#2 Tracks its dates** (*"Return closes in 12 days; warranty ends next Nov; trial renews Friday"*).
4. **#4 Remembers it forever** (*"Find that washing machine receipt from last year in 1 second"*).


---

## Platform Decision: Web App vs Mobile App (for #2 + #4 + #7)

### Evaluating Through Our Core Constraints
1. **Common Users (20+):** Everyday users encounter suspicious WhatsApp/SMS links, paper bills, and store receipts **on their phone**—not at a terminal.
2. **Zero LLM / Zero Server Cost:** Heavy OCR and search must run locally on the user's device without paid cloud APIs.
3. **Feature Needs:**
   * **#7** needs fast camera capture + easy paste/share from SMS/WhatsApp.
   * **#2** needs reliable background reminders (`T - 2 days`, `T - 4 hrs`) without needing a browser tab open.
   * **#4** needs fast local search over saved receipts/PDFs/screenshots (and ideally background folder/gallery access).

### Comparison: Web App (PWA) vs Mobile App

| Criteria | Web App / Offline PWA | Native / Cross-Platform Mobile App |
| :--- | :--- | :--- |
| **Access Friction** | Instant (open URL, zero install) | Requires install (APK / App Store / Play Store) |
| **Runs on PC + Phone?** | Yes, one codebase everywhere | Primarily phone (unless desktop target added) |
| **Camera & Receipt OCR Speed** | Slower (`tesseract.js` in browser WASM) | Fast & accurate (native ML Kit / Apple Vision, 100% free offline) |
| **WhatsApp/SMS "Share To App"** | Limited (Android PWA only; weak on iOS) | Native OS Share Sheet works smoothly |
| **Background Reminders (#2)** | Weak without a backend push server (needs `.ics` workaround) | Built-in local scheduled notifications (zero server needed) |
| **Auto-Watch Folders (#4)** | Blocked by browser sandbox (manual upload only) | Can scan Downloads/Screenshots/Photos with permission (especially Android) |
| **Development Speed** | Fastest to prototype UI & rules | Slightly more setup, much better daily UX |

### Recommended Strategy
* **Best Long-Term Product for Common Users: Mobile App** (because paper receipts, scam texts, and trial reminders happen on phones—plus native OCR and local notifications are free, fast, and offline).
* **Smartest Way to Build Without Double Work:**
  1. **Option 1 — Web-to-Mobile Hybrid (React/Vite + Capacitor):** Build the UI and rule/math/scam engines once in TypeScript as a clean **Web App** (easy to test on PC & phone right away), then wrap it with **Capacitor** into an Android/iOS mobile app to unlock native local OCR, SQLite FTS5, Share Sheet, and offline local notifications.
  2. **Option 2 — Mobile-First Directly (Flutter / React Native):** Skip the browser limits from Day 1 and build straight for Android/iOS with native ML Kit OCR + SQLite + local notifications (and optionally add a desktop build later for PC `#4` folder watching).
  3. **Option 3 — Pure Web App First (MVP Validation):** Ship a 100% client-side web app first to test `#7` + `#2` + `#4` (manual upload + `.ics` calendar reminders) in days, then convert to mobile once the rules feel great.


---

## UI Quality & Multi-Theme System (React + Capacitor)

### Can We Build High-Craft Mobile UI in Hybrid?
* **Yes.** Because React + Capacitor renders full modern CSS inside the mobile app shell, we get smooth animations, bottom-sheet modals, thumb-friendly bottom tab bars, clean card layouts, and identical polish across Web, Android, and iOS.
* **Mobile-Native Polish Checklist:** Respect phone notch/gesture safe areas (`env(safe-area-inset-*)`), disable awkward web text-selection on UI controls, use smooth bottom sheets/drawers, and keep primary actions inside the bottom thumb zone.

### User-Selectable Theme Architecture
* **Zero-Reload Theme Switching:** Define semantic CSS design tokens (`--bg-app`, `--bg-card`, `--text-main`, `--text-muted`, `--accent`, `--risk-low`, `--risk-warn`, `--risk-high`, `--font-scale`) and switch them instantly via `<html data-theme="...">` persisted locally.
* **Planned Theme Presets (Designed for Ages 20 to 70+):**
  1. **Clean Daylight (Default):** Crisp, airy light mode built for instant clarity and trust.
  2. **Midnight Dark:** Low-glare dark mode for comfortable night use.
  3. **Warm Paper:** Soft cream/sepia tone inspired by reading paper receipts/contracts comfortably.
  4. **High-Contrast / Large Text (Accessibility-First):** Larger base typography, strong borders, and high contrast—making the app effortless for older adults (50+).
  5. **Fresh Mint / Accent Pack (Optional):** Modern, friendly color palette option for personalization.
