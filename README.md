# Kevilton Warranty Letter Generator (`Letters_New`) — AI Context & Architecture Handoff

> **Document Purpose:** Comprehensive technical reference and architecture handoff for **Kevilton Electrical Products (Pvt.) Ltd. — Automated Warranty Certificate & Letter Generator**. Every file path, TypeScript symbol, API contract, business rule, and rendering detail in this document reflects the exact implementation currently in the repository.

---

## Table of Contents

1. [Project Overview & End-to-End Ecosystem Architecture](#1-project-overview--end-to-end-ecosystem-architecture)
2. [Tech Stack, Installed Packages & Dependencies](#2-tech-stack-installed-packages--dependencies)
3. [Complete Directory & File Structure](#3-complete-directory--file-structure)
4. [Frontend Pages, Views, Modals & UI Layout](#4-frontend-pages-views-modals--ui-layout)
5. [Backend Serverless API Routes (`/api/*`) & Data Flow](#5-backend-serverless-api-routes-api--data-flow)
6. [Environment Variables & External Integrations](#6-environment-variables--external-integrations)
7. [Core State Management & Data Models (TypeScript Interfaces)](#7-core-state-management--data-models-typescript-interfaces)
8. [Critical Business Logic & Domain Rules (DO NOT BREAK)](#8-critical-business-logic--domain-rules-do-not-break)
9. [Live A4 Print Preview, Pagination & Canva-Style Segment Positioning](#9-live-a4-print-preview-pagination--canva-style-segment-positioning)
10. [Google Apps Script & Google Sheet Database Schema](#10-google-apps-script--google-sheet-database-schema)
11. [Microsoft Power Automate Flow (Upstream Email-to-Drive Pipeline)](#11-microsoft-power-automate-flow-upstream-email-to-drive-pipeline)
12. [Known Edge Cases & Guardrails for Future AI Assistants](#12-known-edge-cases--guardrails-for-future-ai-assistants)
13. [Local Development & Deployment Workflow](#13-local-development--deployment-workflow)

---

## 1. Project Overview & End-to-End Ecosystem Architecture

The **Kevilton Warranty Letter Generator** is a React + TypeScript + Vite SPA paired with Vercel Serverless Node APIs (`/api/customers` and `/api/parse-customer`). It enables Kevilton Quality Assurance / Sales staff to convert incoming customer warranty requests, Purchase Orders (POs), and Tax Invoices into standardized, print-ready A4 warranty letters and declarations with **zero manual re-typing**.

The system supports two official letter formats:
1. **Common Warranty Certificate** *(Default)* — PO and/or Tax Invoice-referenced certificate with multi-order grouping, deduplication, and dynamic `2nd Paragraph Reference`.
2. **Draft Warranty Certificate** — Warranty declaration letter with dynamic `Warranty Declaration for [Product Brand]` subject heading and `1st Paragraph Reference`.

### End-to-End Data Pipeline

```text
┌─────────────────────────────────────────────────────────────────────────────┐
│                   UPSTREAM AUTOMATION (External to This Repo)               │
├─────────────────────────────────────────────────────────────────────────────┤
│  1. Outlook Email ("WARRANTY" subject trigger)                              │
│       │                                                                     │
│       ▼                                                                     │
│  2. Microsoft Power Automate                                                │
│     • Saves email body + attachments with MAIL_YYYYMMDDHHmmss__ prefix      │
│       │                                                                     │
│       ▼                                                                     │
│  3. Google Drive (WarrantySync/Incoming)                                    │
│       │                                                                     │
│       ▼                                                                     │
│  4. Google Apps Script                                                      │
│     • Drive Native OCR + Regex + Free Gemini Fallback                       │
│     • MD5 attachment deduplication + 1-PO-multi-invoice row splitting       │
│       │                                                                     │
│       ▼                                                                     │
│  5. Google Sheet (Warranty_Customers_DB) & Auto-Synced OneDrive/Drive .xlsx │
└──────────────────────────────────────┬──────────────────────────────────────┘
                                       │  (Direct .xlsx download via CUSTOMERS_EXCEL_URL)
                                       ▼
┌─────────────────────────────────────────────────────────────────────────────┐
│                      VERCEL SERVERLESS BACKEND (/api/*)                     │
├─────────────────────────────────────────────────────────────────────────────┤
│  • GET  /api/customers       -> Downloads .xlsx, parses "Customers" sheet,  │
│                                 normalizes dates/items, returns JSON        │
│  • POST /api/parse-customer  -> @google/genai multimodal extractor (PDF,    │
│                                 images, text) + local regex fallback        │
└──────────────────────────────────────┬──────────────────────────────────────┘
                                       │
                                       ▼
┌─────────────────────────────────────────────────────────────────────────────┐
│                   REACT / VITE WEB APP (Letters_New)                        │
├─────────────────────────────────────────────────────────────────────────────┤
│  • Screen 1 (WarrantyForm): Customer search + Browsable DB Modal + Order    │
│    Selection Mode + Subject/Paragraph Reference + Series Grouping + Catalog │
│  • Screen 2 (CertificateSelectionPage): Offscreen A4 height measurement,    │
│    automatic page splitting, Canva-style Arrow-key positioning, Inline Edit │
└──────────────────────────────────────┬──────────────────────────────────────┘
                                       │
                                       ▼
┌─────────────────────────────────────────────────────────────────────────────┐
│                       MULTI-PAGE A4 DOCUMENT EXPORT                         │
├─────────────────────────────────────────────────────────────────────────────┤
│  • Download PDF  -> jsPDF + jspdf-autotable (exact pagination & X/Y parity) │
│  • Print         -> Native window.print() with CSS @media print A4 rules    │
│  • Word (.docx)  -> Editable Times New Roman Word document via `docx`       │
└─────────────────────────────────────────────────────────────────────────────┘
```

> **Note:** Also included in this repository is an automated price-list catalog sync pipeline (`scripts/sync_items.py` + `.github/workflows/sync-price-list.yml`) that converts the master Kevilton Excel price list from Google Drive into `public/data/items.json`.

---

## 2. Tech Stack, Installed Packages & Dependencies

All dependencies below are verified directly against `package.json`:

| Layer | Package / Tool | Version (`package.json`) | Exact Role in Codebase |
|---|---|---|---|
| **UI Framework** | `react`, `react-dom` | `^19.0.1` | Core SPA UI, hooks, and React `createPortal` modals/dropdowns |
| **Build Tool & Dev Server** | `vite`, `@vitejs/plugin-react` | `^8.3.0`, `^6.1.1` | Fast bundling, port `3000` dev server, custom `/api/*` dev middleware (`vite.config.ts`) |
| **Language** | `typescript`, `tsx`, `esbuild` | `^7.0.2`, `^4.21.0`, `^0.25.0` | Static type checking (`tsc --noEmit`) & running TypeScript serverless handlers locally |
| **Styling Engine** | `tailwindcss`, `@tailwindcss/vite`, `autoprefixer` | `^4.3.3`, `^4.3.3`, `^10.4.21` | Tailwind CSS v4 utility classes + `@media print` A4 rules in `src/index.css` |
| **Icons** | `lucide-react` | `^0.546.0` | All UI icons across forms, toolbar buttons, and modals |
| **PDF Generation** | `jspdf`, `jspdf-autotable` | `^4.2.1`, `^5.0.8` | Multi-page A4 PDF creation (`src/utils/cleanPdfGenerator.ts` & legacy `pdfGenerator.ts`) |
| **Word Export** | `docx` | `^9.7.2` | Clean editable `.docx` generation (`src/utils/docxGenerator.ts`) |
| **Excel Parsing** | `xlsx` | `^0.18.5` | Parses hosted `.xlsx` customer database & serial dates in `api/customers.ts` |
| **AI Extraction SDK** | `@google/genai` | `^2.4.0` | Gemini multimodal PDF/image/text extraction in `api/parse-customer.ts` |
| **UI Polish** | `canvas-confetti` | `^1.9.4` | Celebratory confetti burst on PDF download in `src/App.tsx` |
| **Additional Installed Packages** | `express`, `dotenv`, `motion` | `^4.21.2`, `^17.2.3`, `^12.23.24` | Installed in `package.json` (`express`/`dotenv`/`motion` are present in dependencies; local `/api/*` is currently served via `vite.config.ts` plugin and production `/api/*` via Vercel) |
| **Catalog Sync Script** | Python `3.11` + `openpyxl` | GitHub Actions (`ubuntu-latest`) | Downloads master price list `.xlsx` and compiles `public/data/items.json` |

---

## 3. Complete Directory & File Structure

```text
.
├── .github/
│   └── workflows/
│       └── sync-price-list.yml                  # GitHub Action (manual or issue `sync-price-list`) updating items.json
├── api/
│   ├── customers.ts                             # Serverless GET/HEAD route: fetches & parses hosted .xlsx customer DB
│   └── parse-customer.ts                        # Serverless POST route: Gemini multimodal extractor + regex fallback
├── public/
│   ├── assets/
│   │   └── aistudio/                            # Uploaded reference screenshots (ignored/static assets)
│   └── data/
│       ├── customers.json                         # Static fallback customer list when /api/customers is unreachable
│       └── items.json                             # Master Kevilton product catalog (JSON array of CatalogItem)
├── scripts/
│   └── sync_items.py                            # Python openpyxl parser building public/data/items.json from Drive .xlsx
├── src/
│   ├── components/
│   │   ├── AiCustomerExtractor.tsx              # Modal for AI Quick Extract (pasted text, Ctrl+V images, up to 20 PDFs/images)
│   │   ├── CertificateSelectionPage.tsx         # Screen 2: Multi-page A4 Live Preview, Inline Edit, Print/PDF/Docx exports
│   │   ├── CustomerAutocomplete.tsx             # Customer Address textarea with 1-char+ search & ranked dropdown
│   │   ├── CustomerDatabaseModal.tsx            # Wide 96vw portal modal with 12-col table, SLST date derivation & multi-check
│   │   ├── FeatureBadges.tsx                    # Bottom 3-pillar highlight badges + cursive tagline on Screen 1
│   │   ├── Header.tsx                           # Top navy corporate navigation bar (hidden on print)
│   │   ├── InlineEditableText.tsx               # Zero-shift auto-resizing transparent textarea for inline letter editing
│   │   ├── InlineProductAutocomplete.tsx        # Portal-positioned catalog autocomplete inside Live Preview table cells
│   │   ├── KeviltonLogo.tsx                     # SVG lightning bolt + KEVILTON corporate wordmark component
│   │   ├── ProductDescriptionAutocomplete.tsx   # Multi-token catalog autocomplete for Screen 1 product rows
│   │   ├── SelectableSegment.tsx                # Canva-style click-to-select, Arrow-key nudge, double-click edit wrapper
│   │   └── WarrantyForm.tsx                     # Screen 1: All form steps, sibling order matching, references & item rules
│   ├── utils/
│   │   ├── a4Pagination.ts                      # A4 geometry constants (mm & 96 DPI px) + deterministic multi-page splitter
│   │   ├── catalogSearch.ts                     # Loads /data/items.json, indexes & ranks items, matches order items to catalog
│   │   ├── cleanPdfGenerator.ts                 # Primary A4 multi-page PDF generator with 1-to-1 preview & offset parity
│   │   ├── customerExtractor.ts                 # Client fetch wrapper for /api/parse-customer + unstructured-row heuristic
│   │   ├── customerSearch.ts                    # Fetches /api/customers (fallback customers.json), indexes & ranks records
│   │   ├── docxGenerator.ts                     # Editable Word (.docx) generator matching resolved letter wording
│   │   ├── letterContent.ts                     # Single source of truth for subject, paragraphs, bolding & wording overrides
│   │   ├── pdfGenerator.ts                      # Legacy branded PDF generator (with canvas stamp/logo; unused by App.tsx)
│   │   ├── seriesGrouping.ts                    # Item code stripping, cross-order deduplication & Switch/MCB consolidation
│   │   ├── templateParser.ts                    # Customer address parser, legacy text item parser & date formatter
│   │   └── warrantyRules.ts                     # Rule-based Kevilton Product Brand & Warranty Period lookup engine
│   ├── App.tsx                                  # Root component: WarrantyFormData state, Screen 1/2 toggle, export handlers
│   ├── index.css                                # Tailwind CSS v4 import, fadeIn keyframes & @media print A4 rules
│   ├── main.tsx                                 # React 19 root mount
│   └── types.ts                                 # Shared TypeScript interfaces, union types & brand constants
├── .env.example                                 # Template env vars (CUSTOMERS_EXCEL_URL, GEMINI_API_KEY, GEMINI_MODEL)
├── .gitignore
├── bun.lock
├── index.html                                   # HTML entry loading Plus Jakarta Sans, Source Serif 4 & Caveat fonts
├── metadata.json                                # App metadata & server-side Gemini capability declaration
├── package.json
├── README.md
├── tsconfig.json                                # TS config (ES2022, bundler resolution, `@/*` alias)
├── vercel.json                                  # Vercel API + SPA rewrite rules
└── vite.config.ts                               # Vite config + `customerApiPlugin()` serving /api/* in dev
```

---

## 4. Frontend Pages, Views, Modals & UI Layout

Rather than using a static split-screen, `src/App.tsx` manages a **2-screen workflow** synchronized with the browser Back/Forward stack (`window.history.pushState` / `popstate`):

### Screen 1: Form Configuration View (`viewMode === 'form'` — `WarrantyForm.tsx`)
Centered single-column card (`max-w-2xl`) preceded by a hero title and followed by `FeatureBadges`. Contains a 3-step indicator (`1 Enter Details` → `2 Live Preview` → `3 Download PDF`) and sections in exact top-to-bottom order:

1. **Step 1 — Select Letter Type \***
   - Side-by-side cards: **`1. Common Warranty Certificate`** (`po_certificate`, default) and **`2. Draft Warranty Certificate`** (`declaration`).
2. **Step 2 — Customer Address \***
   - Header bar: `Customer Address *` label | `Fill Sample Data` + `Clear` buttons | `✨ AI Quick Extract` button.
   - `CustomerAutocomplete`: Multi-line `<textarea>` searching loaded records from character 1 (top 50 matches shown).
   - Compact trigger button directly below textarea: **`View Customer Database (N)`** showing `totalCustomerDbRows`.
3. **Step 2B — Order Selection Mode** *(Rendered automatically whenever `availableOrders.length >= 2`)*
   - Badge showing `{availableOrders.length} Orders Found`.
   - 2 or 3 mode radio cards: **`Single Order`**, **`By Project`** *(shown only if `distinctNamedProjectCount >= 2`)*, and **`Combined Letter (Multi-Select)`** *(max 20 orders, includes `Select All` / `Clear` and live item counts)*.
4. **Step 3A — Subject Reference \*** *(Rendered only for `Common Warranty Certificate`)*
   - 3 radio options: `PO Number` | `Invoice Number` | `PO + Invoice Number`.
   - Renders only the active input(s) (`PO Number`, `Invoice Number`, or a 2-column grid for both).
5. **Step 3 — 2nd / 1st Paragraph Reference \***
   - Dynamic heading & subtitle based on letter type.
   - 3 radio options: `Company Name` | `Customer Name` | `Project Name` + editable `referenceName` input.
6. **Step 5 — Product Items Table \***
   - Toolbar: **`Group by Series (ON/OFF)`** toggle, **`Auto-Fill N Items from Order(s)`** *(when active DB items exist)*, and **`Add Row`**.
   - Per-row card (`#1`, `#2`, ...): `ProductDescriptionAutocomplete` (shows `Unmatched — check warranty` badge if `isUnmatched: true`), plus `Product Brand *`, `Warranty Period *`, and `Quantity (Optional)`.
7. **Step 6 — Additional Note Below Table**
   - `Without Note` / `With Note` toggle + conditional `Note Content *` textarea.
8. **Step 7 — Date \*** & **Submit Button**
   - `<input type="date">` + **`Submit & View Live Preview`** button (validates, scrolls to and focuses the first invalid field on error).

---

### Screen 2: Live A4 Multi-Page Preview & Export View (`viewMode === 'preview'` — `CertificateSelectionPage.tsx`)
1. **Top Navigation & Status**: `Back to Edit Details` button + active template pill (`1. Common Warranty Certificate` or `2. Draft Warranty Certificate`).
2. **Toolbar Card**:
   - **`Edit Letter` / `Done Editing`** — Toggles global inline text & table editing across all pages.
   - **`Reset Positions`** — Appears whenever any segment has a non-zero `(x, y)` offset.
   - **`Reset Wording`** — Appears in Edit Mode when `hasCustomWording(wordingOverrides)` is true (preserves `dateDisplay` while restoring default copy).
   - **`Print`** — Clears selection chrome, sets `isPrinting`, waits two animation frames, and invokes `window.print()`.
   - **`Download PDF`** — Calls `generateCleanWarrantyPdf(formData, pages)` and triggers file download + confetti.
   - **`Word (.docx)`** — Calls `generateCleanWarrantyDocx(formData)`.
3. **Preview Stage**:
   - Dynamically scales canonical `794px × 1123px` white A4 sheets (`ResizeObserver` clamping scale `0.32..1.0`) stacked vertically with `Page X of Y` labels outside each sheet.
   - Duplicates bottom action buttons (`Download Warranty Certificate (PDF)` and `Download Word (.docx)`) underneath the last page.

---

### Modals & Popups

| Component | Trigger | Key Capabilities |
|---|---|---|
| **`CustomerDatabaseModal.tsx`** | `View Customer Database (N)` button | React portal modal (`w-[96vw] max-w-[1650px] h-[88vh]`). Flattens all customer rows sorted descending by `SNo`. Quick multi-token search across all columns, `Refresh DB` button, **Email Received Date** computed in Sri Lanka Time (`UTC+05:30`), comma-split address lines, bulleted vertical item list, soft line-breaks (`<wbr />`) on long PO/Invoice tokens, single-click row loading (triggers sibling detection), and left checkbox column with sticky footer **`Load Selected Orders (X)`** (capped at 20). |
| **`AiCustomerExtractor.tsx`** | `✨ AI Quick Extract` button | Accepts pasted email/PO text, direct `Ctrl+V` screenshot paste, and multi-file upload (PDF/PNG/JPG/WebP, max 20 files, 15MB/file). Processes text then each file sequentially via `/api/parse-customer` with progress banner, deduplicates orders by `poNumber::invoiceNumber` and items, and loads into `WarrantyForm`. |

---

## 5. Backend Serverless API Routes (`/api/*`) & Data Flow

In production on **Vercel**, `vercel.json` routes `/api/(.*)` to serverless functions in `/api`. In **local development**, `vite.config.ts` mounts `customerApiPlugin()` directly onto Vite's HTTP server middleware so `/api/customers` and `/api/parse-customer` run natively on port `3000`.

### 1. `GET` / `HEAD` `/api/customers` (`api/customers.ts`)

- **Purpose:** Downloads the live customer `.xlsx` workbook, parses the `Customers` sheet (or first sheet fallback), and returns normalized JSON records with `Cache-Control: no-store`.
- **Execution Flow:**
  1. Resolves download URL from `CUSTOMERS_EXCEL_URL` (checks fallbacks `CUSTOMER_LIST_URL`, `CUSTOMERS_URL`, `CUSTOMERS_XLSX_URL`, then `DEFAULT_DOWNLOAD_URL`). Appends `?_t=<timestamp>` to bypass CDN caches.
  2. Fetches with desktop Chrome `User-Agent` header and `redirect: 'follow'`. Validates zip magic bytes `0x50 0x4B` (`"PK"`); returns HTTP `502` if HTML/invalid.
  3. Reads workbook with `XLSX.read(buffer, { type: 'buffer', cellDates: true })`.
  4. Scans rows `0..15` (`matchHeaderToField`) to dynamically map column headers (`FIELD_PATTERNS` regexes supporting `Customer SNo`, `Customer Name`, `Designation`, `Company Name`, `Project Name`, `Customer Address`, `PO Number`, `Invoice Number`, `Date`, `Email Subject`, `Items`, `Mail Group ID` and aliases).
  5. Extracts string cells via `getCellString(cell)` preferring `cell.w` (formatted text) before `cell.v` so **leading zeros (e.g., `"0164"`) are preserved**.
  6. Normalizes Excel serial numbers, `Date` objects, `DD/MM/YYYY` (Sri Lankan/Commonwealth day-first default), ISO strings, and textual months into `YYYY-MM-DD` via `normalizeExcelDate()`.
  7. Parses `Items` cell text (`itemCode | description | qty ; ...`) via `parseItemsString()`.
  8. Filters out blank rows, falls back SNo to sequential `validRowCounter` if missing/formula (`=...`), builds `allValues`/`searchText`, and returns `CustomerApiRecord[]`.
- **Client Fallback (`src/utils/customerSearch.ts`):** If `/api/customers` fails or returns non-JSON, `loadCustomerRecords()` gracefully falls back to `/data/customers.json`.

### 2. `POST` `/api/parse-customer` (`api/parse-customer.ts`)

- **Purpose:** Extracts structured orders, customer entities, PO/Invoice numbers, dates, and items from unstructured email text, screenshots, or PDFs.
- **Request JSON Body (`ParseCustomerRequestBody`):**
  ```json
  {
    "text": "optional email or PO text",
    "subject": "optional legacy subject",
    "bodyText": "optional legacy body",
    "file": { "name": "po.pdf", "mimeType": "application/pdf", "base64": "..." },
    "files": [{ "name": "inv.png", "mimeType": "image/png", "base64": "..." }]
  }
  ```
- **Execution Flow:**
  1. Decodes `text` / `subject` + `bodyText` and normalizes `file`, `files[]`, and legacy `imageBase64` (`text/*` files are decoded as UTF-8 text; PDFs/images become `inlineData`, normalizing `image/jpg` → `image/jpeg`).
  2. **Primary Path (`GEMINI_API_KEY` present):** Invokes `@google/genai` (`ai.models.generateContent`) using `GEMINI_MODEL` (defaults to `gemini-2.5-flash`), `temperature: 0.1`, `responseMimeType: 'application/json'`, and `EXTRACTION_INSTRUCTION` enforcing seller exclusion (never Kevilton) and same-PO PO+Invoice merging.
  3. **Fallback Path (`GEMINI_API_KEY` absent & `text` provided):** Uses `heuristicExtractFromText()` regex parser for PO, Invoice, Date, Customer, Designation, Company, Project, and Address. (Images/PDFs without `GEMINI_API_KEY` return HTTP `500`.)
- **Response JSON (`ParseCustomerApiResponse`):**
  ```json
  {
    "orders": [
      {
        "customerName": "",
        "designation": "",
        "companyName": "",
        "projectName": "",
        "customerAddress": "",
        "poNumber": "",
        "invoiceNumber": "",
        "date": "",
        "items": [{ "itemCode": "", "description": "", "qty": "" }]
      }
    ],
    "customerName": "...",
    "companyName": "...",
    "formattedAddressBlock": "...",
    "refType": "PO | Invoice | ''",
    "refNumber": "..."
  }
  ```

---

## 6. Environment Variables & External Integrations

All environment variable references found in the codebase are listed below (no secrets stored in code or `.env.example`):

| Variable | Runtime Context | Required? | Default / Fallback | Purpose |
|---|---|---|---|---|
| `CUSTOMERS_EXCEL_URL` | Server (`api/customers.ts` on Vercel / local Vite) | Optional *(has built-in default)* | `https://drive.usercontent.google.com/download?id=1q4SI8H2wTT6rFvDsWXwt8YwWvCIdBRjq&export=download&confirm=t` | Direct `.xlsx` download URL for the synced `Warranty_Customers_DB` workbook (also checks legacy aliases `CUSTOMER_LIST_URL`, `CUSTOMERS_URL`, `CUSTOMERS_XLSX_URL`). |
| `GEMINI_API_KEY` | Server (`api/parse-customer.ts` on Vercel / local Vite) | Recommended | *(None — falls back to `heuristicExtractFromText` for plain text)* | Google Gemini API key used by `@google/genai` for AI Quick Extract & unstructured DB row parsing. |
| `GEMINI_MODEL` | Server (`api/parse-customer.ts`) | Optional | `gemini-2.5-flash` | Overrides the Gemini model ID used in `ai.models.generateContent`. |
| `PRICE_LIST_URL` | GitHub Actions secret / local Python (`scripts/sync_items.py`) | Optional | `https://drive.google.com/uc?export=download&id=164mM2xKuTeVHUUXqruMT5OFt_MXmVzAi` | Direct `.xlsx` download URL of the master Kevilton price list used to regenerate `public/data/items.json`. |
| `DISABLE_HMR` | Vite build/dev env (`vite.config.ts`) | Optional | `undefined` (HMR enabled) | When `'true'`, disables Vite HMR & file watching (used in AI Studio runtime). |
| `VITE_*` / `BASE_URL` | Client (`catalogSearch.ts`, `customerSearch.ts`) | Built-in Vite | `'/'` | Base path used to fetch `/api/customers`, `/data/customers.json`, and `/data/items.json`. |

**Where Configured:**
- **Vercel Dashboard:** Project Settings → Environment Variables (`CUSTOMERS_EXCEL_URL`, `GEMINI_API_KEY`, `GEMINI_MODEL`).
- **GitHub Repository:** Settings → Secrets and variables → Actions (`PRICE_LIST_URL`).
- **Local Dev:** `.env` (git-ignored; copy from `.env.example`).

---

## 7. Core State Management & Data Models (TypeScript Interfaces)

### Root State (`src/App.tsx`)
- `formData: WarrantyFormData` — Single source of truth passed to `WarrantyForm`, `CertificateSelectionPage`, `generateCleanWarrantyPdf`, and `generateCleanWarrantyDocx`. Initial `letterType` is `'po_certificate'` and `date` is today (`YYYY-MM-DD`). Switching `letterType` automatically clears `wordingOverrides` and `segmentOffsets`.
- `viewMode: 'form' | 'preview'` — Screen switcher synced with browser history.
- `isGenerating`, `isGeneratingDocx`, `downloadSuccess`, `lastBlobUrl`, `lastFormat` — Export feedback state.

### Form & DB State (`src/components/WarrantyForm.tsx`)
- `catalog: IndexedCatalogItem[]`, `customers: IndexedCustomerRecord[]` — Cached module-level + loaded on mount.
- `selectedCustomer: CustomerRecord | null`, `availableOrders: CustomerRecord[]` (sorted chronologically via `sortOrdersChronologically`).
- `multiOrderMode: MultiOrderMode` (`'single' | 'byProject' | 'combined'`), `selectedOrderIndex: number`, `selectedProjectName: string`, `checkedOrderIndices: number[]`, `activeOrderItems: CustomerRecordItem[]`.
- `groupBySeries: boolean` (default `true`).
- `hasManuallyEditedReference: boolean`, `hasManuallySelectedSubjectRef: boolean` — Prevents automatic defaults from overwriting intentional user overrides when toggling orders.

### Core TypeScript Interfaces (`src/types.ts` & `src/utils/customerSearch.ts`)

```typescript
export type WarrantyLetterType = 'declaration' | 'po_certificate';
export type ReferenceTypeOption = 'projectName' | 'companyName' | 'customerName' | 'designation' | 'theManager';
export type PoInvoiceTypeOption = 'PO' | 'Invoice' | 'PO_AND_INVOICE';
export type NoteOption = 'withoutNote' | 'withNote';
export type MultiOrderMode = 'single' | 'byProject' | 'combined';

export type LetterSegmentId =
  | 'date' | 'recipientAddress' | 'subject' | 'salutation'
  | 'introParagraph1' | 'introParagraph2' | 'itemsHeader' | 'itemsTable'
  | 'warrantyNote' | 'warrantyTerms' | 'closingSignature';

export interface ProductItemRow {
  itemCode?: string;
  description?: string;
  productBrand?: string;
  productFamily?: string;
  warrantyPeriod?: string;
  qty?: string;
  isUnmatched?: boolean;
  productType?: string;
}

export interface WarrantyFormData {
  letterType: WarrantyLetterType;
  date: string;
  customerAddress: string;
  poNumber?: string;
  invoiceNumber?: string;
  referenceType?: ReferenceTypeOption;
  referenceName?: string;
  poInvoiceType?: PoInvoiceTypeOption;
  noteOption?: NoteOption;
  noteContent?: string;
  multiOrderMode?: MultiOrderMode;
  selectedProjectName?: string;
  allPoNumbers?: string[];
  allInvoiceNumbers?: string[];
  orderDateRange?: string;
  groupBySeries?: boolean;
  items: ProductItemRow[];
  wordingOverrides?: LetterWordingOverrides;
  segmentOffsets?: Partial<Record<LetterSegmentId, { x: number; y: number }>>;
}
```

### Parsed Excel Row Schema (`CustomerApiRecord` / `CustomerRecord`)

| App Field | Excel Column / Header Pattern | Format & Notes |
|---|---|---|
| `sno` | `Customer SNo`, `SNo`, `Serial No` | String preserved; falls back to sequential counter if blank or `=...` |
| `customerName` | `Customer Name`, `Customer`, `Contact Person`, `Attn` | Contact person name |
| `designation` | `Designation`, `Job Title`, `Title`, `Position` | Recipient role |
| `companyName` | `Company Name`, `Company`, `Client Company`, `Client` | Contracting/purchasing company |
| `projectName` | `Project Name`, `Project`, `Site Name`, `Site` | Project / site label |
| `customerAddress` | `Customer Address`, `Address`, `Location Address`, `Postal Address` | Street/postal address (`locationAddress` kept as alias) |
| `poNumber` | `PO Number`, `PO No`, `Purchase Order Number` | String preserving leading zeros via `cell.w` |
| `invoiceNumber` | `Invoice Number`, `Invoice No`, `Tax Invoice No` | String preserving leading zeros via `cell.w` |
| `date` | `Date`, `Issue Date`, `Order Date`, `Invoice Date`, `PO Date` | Normalized to `YYYY-MM-DD` (`normalizeExcelDate`) |
| `emailSubject` | `Email Subject`, `Subject`, `Mail Subject` | Original email subject line |
| `items` | `Items`, `Item List`, `Products`, `Product List` | Parsed from `code \| description \| qty ; ...` into `CustomerItem[]` |
| `mailGroupId` | `Mail Group ID`, `Mail Group`, `Group ID` | Grouping & timestamp key (e.g., `MAIL_20261127053900` or `MANUAL_202611271109`) |

### Client-Side Derived Field: `Email Received Date` (`deriveEmailReceivedDate` in `CustomerDatabaseModal.tsx`)
Computed strictly in the browser without requiring any Excel column:
1. **`MAIL_YYYYMMDDHHmmss`** *(Power Automate UTC timestamp)* → Parsed as UTC, converted to Sri Lanka Standard Time (`UTC+05:30`), displayed on 2 lines: `YYYY-MM-DD` and `HH:mm`.
2. **`MANUAL_YYYYMMDDHHmm[ss]`** *(Already Sri Lanka Time)* → Parsed directly into 2 lines: `YYYY-MM-DD` and `HH:mm`.
3. **Legacy Fallback** → If `mailGroupId` is empty/unparseable AND `date` is non-empty AND both `poNumber` and `invoiceNumber` are empty, displays `date`; otherwise displays `NA`. Hovering the cell shows a tooltip with the raw `mailGroupId`.

---

## 8. Critical Business Logic & Domain Rules (DO NOT BREAK)

### A. Letter Types & Default Selection
- Order in UI (`WarrantyForm.tsx`): **1st & Default (`po_certificate`)**: `1. Common Warranty Certificate` (`App.tsx` line 23); **2nd (`declaration`)**: `2. Draft Warranty Certificate`.
- **Draft Subject:** `Warranty Declaration for ${brandSubject}` where `getProductBrandSubject(rows)` joins unique `productBrand` values using commas + `&` (defaults to `'Wiring Devices'`).

### B. Multi-Order & Multi-Invoice Grouping (`Order Selection Mode`)
- **Sibling Order Detection (`findSiblingOrdersForRecord` in `WarrantyForm.tsx`):**
  - Triggered whether the user clicks a suggestion in `CustomerAutocomplete` OR clicks a row in `CustomerDatabaseModal`.
  - Scans `allDatabaseRows` for any row matching:
    - Non-empty normalized `mailGroupId`, **OR**
    - Non-empty normalized `companyName`, **OR**
    - Non-empty normalized `customerName` *(excluding generic placeholders: `themanager`, `manager`, `sir`, `madam`, `sirmadam`, `dearsir`, `dearsirmadam`, `na`, `none`, `nil`)*, **OR**
    - Non-empty normalized `projectName`.
  - Deduplicated by `getOrderFingerprint` and sorted chronologically (`sno` numeric ascending, then `date`).
- **Default Selection Mode on Load:**
  - Defaults to `combined` (checking all rows sharing that `mailGroupId`, capped at `MAX_COMBINED_ORDERS = 20`) when 2+ sibling rows share the same non-empty `mailGroupId`; otherwise defaults to `single` on the clicked row.
  - Using `CustomerDatabaseModal` checkboxes + **`Load Selected Orders (X)`** (`handleSelectMultipleOrdersFromModal`) loads the exact checked rows (up to 20) directly into `combined` mode.
- **3 Modes:**
  1. `single` — Pick 1 specific order row (`#SNo | PO | Inv | Date | Project | N items`).
  2. `byProject` — Visible ONLY when `distinctNamedProjectCount >= 2`. Clicking a project pill selects all orders for that project (up to 20) into one combined letter; individual orders under that project can still be toggled.
  3. `combined` — Scrollable checklist with `Select All` (first 20) and `Clear`.
- **PO/Invoice Deduplication & Dynamic Subject Formatting (`letterContent.ts` + `seriesGrouping.ts`):**
  - `dedupePreserveOrder` strips duplicates case-insensitively across merged rows while preserving order (e.g., 1 PO appearing across 3 tax invoice rows collapses to 1 unique PO + 3 unique Invoices).
  - `formatListWithAmpersand(["0301", "0305", "0312"])` → `"0301, 0305 & 0312"`.
  - `buildDynamicSubject()` produces exact singular/plural grammar:
    - 1 PO: `Warranty Certificate for Kevilton Products Supplied Against PO 0775`
    - Multiple POs: `... Against POs 0775 & 0778`
    - 1 Invoice: `... Against Invoice 26NOV_VAT_9500330288`
    - Multiple Invoices: `... Against Invoices 9500330288, 9500330289 & 9500330290`
    - PO + Invoices: `... Against PO 0775 & Invoices 9500330288 & 9500330289`
    - Plus ` – ${selectedProjectName}` suffix when a project name is active.
  - `buildDynamicIntro2()` mirrors singular/plural `Purchase Order No(s).` and `Tax Invoice No(s).` plus single `dated <Date>` or `dated <StartDate> to <EndDate>`.

### C. Subject Reference Radio Rules (`PO Number`, `Invoice Number`, `PO + Invoice Number`)
- **Smart Auto-Selection (`resolveSmartSubjectReference`):**
  - Both PO(s) and Invoice(s) present → `PO_AND_INVOICE`
  - Only PO(s) present → `PO`
  - Only Invoice(s) present → `Invoice`
  - Neither present → `PO` with `""`
- **Zero Stale Data:** Only the active input(s) render. Switching radios updates `poNumber`/`invoiceNumber` cleanly from active order(s) (or clears unused fields) and sets `hasManuallySelectedSubjectRef = true` so subsequent order ticks respect the user's chosen radio mode until a new customer is loaded or `Reset` is clicked. Empty inputs show placeholder `"No record found — please enter manually"`.

### D. 1st & 2nd Paragraph Recipient Reference Rules
- Heading & subtitle adapt dynamically (`isPoCertificate` → **`2nd Paragraph Reference *`**; `declaration` → **`1st Paragraph Reference *`**).
- **UI exposes ONLY 3 radio options:** `Company Name` (`companyName`), `Customer Name` (`customerName`), and `Project Name` (`projectName`). *(Note: `theManager` and `designation` remain supported in `letterContent.ts` solely for legacy data safety.)*
- **Smart Priority (`resolveSmartReference`):** `companyName` → `customerName` → `projectName`.
- **Reactive Missing-Data Watermark:** Switching to a radio whose field is empty sets `referenceName: ""` (never leaves stale text from the previous radio) and shows `"No record found — please enter manually"`.

### E. Item Parsing, Deduplication, Series Grouping & Warranty Duration Lookup
1. **String Parsing (`api/customers.ts` → `parseItemsString`):** Splits on `;` or `\n`, then `|` into `{ itemCode, description, qty }`.
2. **Code Stripping (`seriesGrouping.ts` → `cleanDescriptionForLetter`):** Strips numeric ERP codes (`\b\d{7,14}\b - `) and prefixed codes (`KEV-SW-101 - `, `MS-10 - `, `MD-10 - `) so letter tables stay clean without internal catalog codes.
3. **Cross-Order Deduplication (`deduplicateItems`):** Deduplicates by `itemCode` (case-insensitive) and normalized alphanumeric description, then matches against `/data/items.json` (`matchOrderItemToCatalog`: exact/normalized `itemCode` → `description` substring → `getProductWarrantyInfo` rule fallback → unmatched fallback `Wiring Devices` / `1 Year` with `isUnmatched: true`).
4. **Smart Series Grouping (`groupItemsBySeries`, ON by default):**
   - **Modular / Gang Switches:** Groups by Series (`Modular White`, `Modular Black`, `Modular Gold`, `Modular Silver`, `Matt Series (Jet Black)`, `Nature Series` variants `Mahogany`, `Kumbuk`, `Teak`, `Deep`, `Cloudy Gray`, `Frosty White`), excluding Double Pole switches, sockets, bell presses, blank plates, dimmers, and fan regulators. Consolidates sorted gangs ascending into e.g. `Modular Black Switches – 1, 2, 3 & 4 Gang (1-Way) & 1 & 2 Gang (2-Way)` (+ `& Intermediate` if present).
   - **MCBs:** Groups by breaking capacity (`kA`), `Pole`, and curve (`K10C`, etc.), sorting amp ratings ascending, e.g. `MCB 10kA 1 Pole (6A, 10A, 16A, 20A & 32A) (K10C)`. (Excludes RCCB, MCCB, Isolator.)
5. **Catalog Warranty Rule Engine (`src/utils/warrantyRules.ts` — Order-Sensitive Priority):**
   1. Hotel Key Card & Shaver Socket (`hotel key`, `shaver`, `shv-sct`) → `Switch & Socket` | `5 Years`
   2. Multi / Trailer Sockets → `Electrical Accessory` | `6 Months`
   3. Enclosures, Conduits, Sunk/Mounting/Junction Boxes, Holders, Plug Tops, Tape, Busbar, Earth Rod, Trunking, Pipes, Bends → `Electrical Accessory` | `6 Months`
   4. Wall USB A&C / USB Items → `Switch & Socket` | `5 Years`
   5. Protection Devices:
      - Changeover → `Protection Device` | `2 Years`
      - SPD / Surge Protection → `Protection Device` | `6 Months`
      - Electric Bell → `Protection Device` | `1 Year`
      - Hexa RCCB → `Protection Device` | `10 Years`; other Hexa → `Protection Device` | `Lifetime`
      - Safetaa MCB/RCCB/Isolator → `Protection Device` | `5 Years`
      - Standard MCB/RCCB/MCCB/Isolator / Kevilton Protection → `Protection Device` | `10 Years`
   6. Ding Dong Bell (`1 Year`, `Electrical Accessory`), Ceiling Fan (`2 Years`), Ventilation Fan (`2 Years`), Solar Tubular Battery (`2 Years`)
   7. Lighting & LED *(checked on `itemName` before Switch & Socket)*: `Kevilton LED` / `KV-LED` (`3 Years`), other LEDs/Bulbs/Lamps/Panels/Flood/Drivers (`2 Years`)
   8. Switch & Socket Series (`White`, `Modular`, `Nature`, `Matt`, `Gang Switch`, `Dimmer`, `Controller`, `Bell Press`, `Blank Plate`, etc.) → `Switch & Socket` | `Lifetime`
   9. Category/SubCategory LED fallback → `Lighting` | `2 Years`

### F. Date Auto-Formatting
- **Server (`normalizeExcelDate`):** Converts Excel serial numbers (`XLSX.SSF.parse_date_code`), `Date` instances, `YYYY-MM-DD`, `DD/MM/YYYY` (Sri Lankan day-first), and textual months to canonical `YYYY-MM-DD`.
- **Letter Display (`formatDateForCertificate`):** Formats `YYYY-MM-DD` to `"Month D, YYYY"` (e.g., `September 30, 2026`).
- **Inline Date Sync (`parseEditedDateToIso`):** Editing the date on Screen 2 parses clean dates back into `formData.date` on blur while preserving intentional custom text formats (e.g., ordinal `"30th"`).

---

## 9. Live A4 Print Preview, Pagination & Canva-Style Segment Positioning

### Canonical A4 Geometry (`src/utils/a4Pagination.ts`)
- **Paper Size:** A4 Portrait `210mm × 297mm` (`794px × 1123px` at 96 DPI).
- **Margins:** `25.4mm` (1 inch / `96px`) on all 4 sides.
- **Usable Content Box:** `159.2mm × 246.2mm` (`602px × 931px`), `PX_TO_MM = 210 / 794`.
- **Typography:** `"Times New Roman", Times, serif`, body `13px`, table `12px`, terms `11.5px`.

### Automatic Multi-Page Splitting (`computeA4Pages`)
1. Screen 2 renders an offscreen hidden measurement container (`measureContainerRef` at `left: -99999px`, exact `794px` width and `96px` padding) measuring each segment, table `thead`, every `<tr>` (`[data-measure-table-row]`), and every Warranty Term paragraph (`[data-measure-term-p]`).
2. `computeA4Pages(blocks, 931, 16)`:
   - **Single-Page Fast Path:** If `totalHeight <= 931px`, strictly stays on 1 A4 page.
   - **Clean Page-Break Guarantees:**
     - Never splits an individual table row or single term paragraph in half.
     - Keeps `itemsHeader` (`keepWithNext: true`) attached to at least the table header + first row.
     - Repeats table `<thead>` cleanly at the top of continuation slices (`endRow` pagination).
     - Treats `closingSignature` (`Thank you` + `Yours faithfully` + dotted line + `Manager – Quality Assurance` + company) as an indivisible atomic block.

### 1-to-1 Export Parity (PDF, Print, Word)
- **PDF (`generateCleanWarrantyPdf`):** Consumes the exact `pages: A4PagePlan[]` array computed by the Live Preview, repeats `autoTable` headers (`showHead: 'everyPage'`, `rowPageBreak: 'avoid'`), converts `segmentOffsets[id]` using `PX_TO_MM`, and renders **no** header logo, watermark, rubber stamp, or signature image.
- **Browser Print (`src/index.css` `@media print`):** Forces `@page { size: A4 portrait; margin: 0; }`, resets `.a4-sheet-page { transform: none !important; }`, forces `.a4-page-unit` page breaks, and hides `.no-print` chrome (page labels, selection rings, floating badges).
- **Word (`.docx`) (`src/utils/docxGenerator.ts`):** Generates clean editable `Times New Roman` paragraphs and unshaded bordered tables (`DXA` cell borders `555555`) with 1-inch (`1440 DXA`) margins *(note: `docxGenerator` page size uses `12240 × 15840` DXA with clean Times New Roman flow rather than fixed PDF coordinates)*.

### Canva-Style Segment Positioning & Inline Editing (`SelectableSegment.tsx`)
All 11 segments (`date`, `recipientAddress`, `subject`, `salutation`, `introParagraph1`, `introParagraph2`, `itemsHeader`, `itemsTable`, `warrantyNote`, `warrantyTerms`, `closingSignature`) are wrapped in `SelectableSegment`:
- **Single-click:** Selects segment (blue ring + floating badge displaying label & `X:0px Y:0px` offset).
- **Arrow keys:** Nudges selected segment by **`2px`** (`10px` with `Shift+Arrow`). Offsets persist in `formData.segmentOffsets` and apply identically to Live Preview, Print, and PDF export. Arrow-key movement is automatically disabled whenever an input/textarea/edit mode is active.
- **Double-click or `Edit Text` / `Edit Letter`:** Activates `InlineEditableText` (or `InlineProductAutocomplete` inside table description cells). `Escape` exits text edit first, then clears selection.

---

## 10. Google Apps Script & Google Sheet Database Schema

Upstream automation populates the `Customers` tab of the Google Sheet (`Warranty_Customers_DB`) and syncs it to the `.xlsx` URL read by `api/customers.ts`. Any backend or Apps Script change must preserve compatibility with these column semantics:

| Column Header (`Customers` Sheet) | Accepted Aliases in `api/customers.ts` | Upstream / Format Rules |
|---|---|---|
| `Customer SNo` | `SNo`, `Serial No`, `No` | Sequential integer or string (`=ROW()-1` formulas fall back cleanly) |
| `Customer Name` | `Customer`, `Contact Person`, `Attn` | External buyer contact name (never Kevilton staff) |
| `Designation` | `Job Title`, `Title`, `Position` | Recipient title |
| `Company Name` | `Company`, `Client Company`, `Firm` | External buyer company |
| `Project Name` | `Project`, `Site Name`, `Site`, `Location Name` | Project / site identifier |
| `Customer Address` | `Address`, `Location Address`, `Postal Address` | Street/postal address |
| `PO Number` | `PO No`, `Purchase Order Number` | Stored/formatted as text to preserve leading zeros (e.g., `0164`) |
| `Invoice Number` | `Invoice No`, `Tax Invoice No`, `Inv No` | One row per Invoice when a single PO has multiple Invoices (1-PO-multi-invoice row splitting) |
| `Date` | `Issue Date`, `Order Date`, `Invoice Date`, `PO Date` | Order/document date |
| `Email Subject` | `Subject`, `Mail Subject` | Original email subject from Outlook |
| `Items` | `Item List`, `Products`, `Product List` | Semicolon-delimited `itemCode \| description \| qty ; ...` |
| `Mail Group ID` | `Mail Group`, `Group ID`, `Email Group ID` | Filename/email correlation key (`MAIL_YYYYMMDDHHmmss` UTC from Power Automate `MAIL_YYYYMMDDHHmmss__` naming, or `MANUAL_YYYYMMDDHHmm` SLST) used for multi-order grouping, `Email Received Date` derivation, and MD5 deduplication in Apps Script |

---

## 11. Microsoft Power Automate Flow (Upstream Email-to-Drive Pipeline)

> **Source Boundary Notice:** The Microsoft Power Automate Cloud Flow and Google Apps Script (`Code.gs`) live outside this Git repository. Specifications below combine **verified contracts enforced by this codebase** (such as `MAIL_YYYYMMDDHHmmss` / `MANUAL_YYYYMMDDHHmm` timestamp parsing in `src/components/CustomerDatabaseModal.tsx` and `mailGroupId` sibling grouping in `src/components/WarrantyForm.tsx`) with **`[VERIFY IN FLOW]`** placeholders for connector and UI-level flow settings stored inside Power Automate.

### 11.1 Flow Purpose & Trigger Configuration

The Power Automate flow bridges incoming customer warranty request emails in Microsoft 365 Outlook to Google Drive (`WarrantySync/Incoming`), grouping every email's body and attachments under a shared UTC timestamp prefix so Google Apps Script (`Code.gs`) and this React app treat the entire email as one correlated batch (`mailGroupId`).

| Setting | Expected / Configured Value | Notes |
|---|---|---|
| **Trigger Action** | **When a new email arrives (V3)** *(Office 365 Outlook connector)* | `[VERIFY IN FLOW]` Confirm exact trigger version, monitored mailbox/shared mailbox address, and folder (typically `Inbox`). |
| **Subject Filter** | Subject contains `"WARRANTY"` | `[VERIFY IN FLOW]` Verify whether **Subject Filter** is set directly on the trigger card or evaluated in a Condition/Trigger Condition (`toUpper(...)`) for case-insensitive matching, and whether replies (`RE:` / `FW:`) are included or excluded. |
| **Only with Attachments** | `No` *(should trigger even for text-only warranty emails)* | `[VERIFY IN FLOW]` Confirm `Only with Attachments = No` so emails whose PO/items appear only in the email body still generate `email_body.txt`. |
| **Include Attachments** | `Yes` *(or fetched via **Get Attachment (V2)**)* | `[VERIFY IN FLOW]` Confirm attachment payload retrieval method and max size limit. |
| **Polling / Run Frequency** | Connector push/polling interval (typically 1–3 min) | `[VERIFY IN FLOW]` Check Power Automate licensing tier & trigger check interval. |
| **Concurrency Control** | **Recommended: `1` (Sequential)** or unique per-run timestamp variable | `[VERIFY IN FLOW]` Verify **Settings → Concurrency Control** (`Degree of Parallelism`). Sequential runs (or per-email immutable `ReceivedTime` UTC timestamp) prevent two simultaneous emails from colliding on the exact same `MAIL_YYYYMMDDHHmmss` prefix. |
| **Sender / Internal Loop Guards** | `[VERIFY IN FLOW]` | `[VERIFY IN FLOW]` Confirm whether automated bounces, internal Kevilton-sent warranty replies, or calendar invites are filtered out. |

### 11.2 Email Body, Subject & Attachment Extraction Logic

For each triggered email, the flow initializes a batch timestamp prefix from the email's UTC received timestamp (`formatDateTime(triggerOutputs()?['body/receivedDateTime'], 'yyyyMMddHHmmss')`) and uploads both text context and binary attachments:

1. **Email Subject & Body Artifact (`email_body.txt` / `.txt`):**
   - **Why required:** Both `Code.gs` and `api/customers.ts` rely on email text alongside PDF/image POs/invoices to capture the `Email Subject`, recipient contact details, `Project Name`, or inline item lists when attachments omit them.
   - **Verified Web App Assumption:** `src/utils/customerSearch.ts`, `api/customers.ts`, and `CustomerDatabaseModal.tsx` expect `emailSubject` to hold the Outlook subject and all files from one email to share the same `MAIL_YYYYMMDDHHmmss` `Mail Group ID`.
   - **Plain Text / HTML Conversion:** `[VERIFY IN FLOW]` Confirm whether **Html to text (Preview)** is used to strip HTML tags from `Body` before writing `MAIL_<ts>__email_body.txt`, and confirm whether the email `Subject:` and `From:` headers are prepended inside `email_body.txt` (or encoded in the filename / metadata).
   - **Character Encoding:** `[VERIFY IN FLOW]` Confirm UTF-8 encoding so Sri Lankan company/project names and symbols survive Google Drive OCR / Apps Script `blob.getDataAsString('UTF-8')`.

2. **Attachment Extraction (`PDF`, `PNG`, `JPG`, `JPEG`, `WEBP`, `GIF`, etc.):**
   - **Looping:** Iterates over `triggerOutputs()?['body/attachments']` (`Apply to each` attachment).
   - **Supported Formats:** PDFs and raster images (`PDF`, `PNG`, `JPG`, `JPEG`, `WEBP`, `GIF` — matching Google Drive Native OCR / Gemini multimodal ingestion).
   - **Filename Sanitization:** `[VERIFY IN FLOW]` Confirm how special characters (`/`, `\`, `:`, `*`, `?`, `"`, `<`, `>`, `|`, `#`, `%`, or double underscores `__`) in customer attachment filenames are stripped or replaced before concatenating `<prefix>__<sanitized_filename>`.
   - **Inline Signature Images, Logos & Unwanted Files:**
     - Outlook frequently attaches `image001.png`, company footer logos, social icons, and `smime.p7s` as attachments (`isInline = true`).
     - `[VERIFY IN FLOW]` Confirm exact filter conditions inside the attachment loop:
       - `isInline` is `false` *(or allowed only when image dimensions/bytes exceed a banner threshold, e.g., `size > 15 KB–30 KB`, so screenshot POs pasted inline are NOT accidentally dropped while tiny email signature icons are skipped)*.
       - Extension / MIME allowlist (`pdf`, `png`, `jpg`, `jpeg`, `webp`, `gif`, `txt`) vs. blocklist (`ics`, `p7s`, `eml`, etc.).
   - **Duplicate Attachments:** `[VERIFY IN FLOW]` Confirm whether Power Automate deduplicates identically named attachments inside a single email, or delegates deduplication downstream to `Code.gs` (MD5 attachment hashing in Apps Script).

### 11.3 Google Drive Destination & File Naming Convention

#### Google Drive Folder Layout
```text
Google Drive/
└── WarrantySync/
    ├── Incoming/                      # Power Automate uploads all files here
    ├── Processed/                     # Code.gs moves successfully parsed files here
    ├── Failed/                        # Code.gs moves unparseable / errored files here
    └── Warranty_Customers_DB.xlsx     # Auto-synced Excel workbook fetched by GET /api/customers
```
- `[VERIFY IN FLOW]` Confirm the exact Google Drive connector connection account (`Google Drive` connector) and folder ID/path configured in every **Create file** action (`WarrantySync/Incoming`).

#### Exact File Naming Contract Expected by `Code.gs` & `Letters_New`
| Source | Uploaded Filename Pattern | Extracted `Mail Group ID` | Timestamp Timezone & Web App Behavior |
|---|---|---|---|
| **Power Automate (Email)** | `MAIL_YYYYMMDDHHmmss__<filename>` *(e.g. `MAIL_20261127053900__email_body.txt`, `MAIL_20261127053900__PO_0775.pdf`)* | `MAIL_YYYYMMDDHHmmss` | **Must be UTC.** Parsed in `deriveEmailReceivedDate()` (`src/components/CustomerDatabaseModal.tsx`) via `/^MAIL_(\d{4})(\d{2})(\d{2})(\d{2})(\d{2})(\d{2})$/i`, converted `+05:30` to **Sri Lanka Standard Time (SLST)**, and used by `WarrantyForm.tsx` to auto-group multi-attachment/multi-invoice sibling rows into `Combined Letter` mode. |
| **Manual Upload Fallback** | `MANUAL_YYYYMMDDHHmm__<filename>` *(or `MANUAL_YYYYMMDDHHmmss__...`)* | `MANUAL_YYYYMMDDHHmm` | **Already SLST (`UTC+05:30`).** Parsed directly without adding `+05:30` when files are manually dropped into `WarrantySync/Incoming` without Power Automate. |

> **Critical Naming Invariant:** The **double underscore `__`** delimiter separates the correlation `mailGroupId` from the original attachment filename. All files belonging to the same Outlook email **must** share the exact same 14-digit UTC `MAIL_YYYYMMDDHHmmss` prefix computed once before the attachment loop begins (never recompute `utcNow()` inside the attachment loop, otherwise attachments from one email receive different `mailGroupId`s and fail to group).

#### Upload Ordering & `MIN_QUIET_AGE_MS` Quiet-Period Behavior
- **Why ordering & quiet period matter:** When an email contains `email_body.txt` plus multiple PO/Invoice PDFs, Power Automate uploads files sequentially (or in parallel batches). If Google Apps Script triggers mid-upload, it could process half the email in one batch and the rest in the next.
- **Recommended Upload Order:** Upload attachments first and `email_body.txt` last (or compute the batch timestamp before the loop and ensure `Apply to each` finishes cleanly). `[VERIFY IN FLOW]` Confirm current action order (`email_body.txt` before vs. after attachment `Apply to each`, and `Degree of Parallelism` on `Apply to each`).
- **`MIN_QUIET_AGE_MS` Coordination (`Code.gs`):** Apps Script checks file `lastUpdated` timestamps in `WarrantySync/Incoming` and skips any `MAIL_<ts>` group whose newest file is younger than `MIN_QUIET_AGE_MS` (quiet period). This guarantees Power Automate finishes uploading every attachment in the group before `Code.gs` runs OCR/Gemini extraction and moves the complete batch to `Processed/` or `Failed/`.

### 11.4 Error Handling, Retries & Troubleshooting Checklist

#### Failure Modes & Upstream Behavior
| Failure Scenario | Expected Behavior / Impact | Verification / Mitigation |
|---|---|---|
| **Attachment upload to Google Drive fails (429 / 5xx / timeout)** | Partial batch may land in `Incoming/` (e.g., `email_body.txt` uploaded without PO PDF). | `[VERIFY IN FLOW]` Check **Create file → Settings → Retry Policy** (Exponential/Fixed retries) and **Configure run after** error-notification scope (Teams/Email alert to admin). |
| **Outlook or Google Drive connector OAuth token expires** | Flow runs fail immediately with `401 Unauthorized` / `InvalidConnection`; new `"WARRANTY"` emails accumulate unread/unprocessed. | Re-authenticate connection under **Power Automate → Data → Connections**; monitor flow failure alerts. |
| **Duplicate emails / forwarded threads arrive** | Power Automate receives a new Outlook `Message Id` and assigns a new `MAIL_YYYYMMDDHHmmss` prefix; downstream `Code.gs` MD5 attachment hashing prevents duplicate DB rows when identical attachments recur. | `[VERIFY IN FLOW]` Verify whether Outlook trigger includes `Message Id` tracking or folder-move (`Processed`) rules to prevent re-triggering. |
| **Same-second email collision** | Two separate emails arriving in the exact same UTC second share `MAIL_YYYYMMDDHHmmss`. | `[VERIFY IN FLOW]` Verify Concurrency Control = `1` and/or `receivedDateTime` uniqueness handling. |

#### Step-by-Step Troubleshooting Checklist (When a `"WARRANTY"` Email Is Missing from `WarrantySync/Incoming`)
1. **Check Email Subject & Trigger Match:** Confirm the email actually reached the monitored Outlook mailbox/folder and its subject matches the trigger's `"WARRANTY"` rule (`[VERIFY IN FLOW]`: check case sensitivity, leading/trailing spaces, or folder rules moving it out of Inbox before Power Automate polls).
2. **Inspect Power Automate Run History:** Open **Power Automate → My flows → [Warranty Flow] → 28-day run history**.
   - *No run recorded:* Trigger failed to fire — inspect **Trigger Conditions**, mailbox folder path, and Outlook connection status.
   - *Run status = `Skipped` / `Filtered`:* Subject condition or sender/attachment guard rejected the email.
   - *Run status = `Failed`:* Expand the failed action (typically **Html to text**, **Get Attachment (V2)**, or Google Drive **Create file**) and inspect the HTTP status / error JSON.
3. **Verify Connector Authentication:** Go to **Power Automate → Connections** and ensure both **Office 365 Outlook** and **Google Drive** show **Connected** (no `"Fix connection"` warning).
4. **Inspect Google Drive Folders (`Incoming` / `Processed` / `Failed`):**
   - If the file is missing from `Incoming/`, check if `Code.gs` already ran and moved it into **`Processed/`** or **`Failed/`**!
   - Search Drive by the UTC timestamp prefix (`MAIL_YYYYMMDD...`) — remember Outlook's local SLST time (`UTC+05:30`) is 5 hours 30 minutes ahead of the UTC digits in `MAIL_YYYYMMDDHHmmss`.
5. **Check Filename & Attachment Filtering:** Confirm the attachment filename did not contain illegal Drive characters (`/` or `:`), exceed Drive/Power Automate payload limits (`[VERIFY IN FLOW]`), or get wrongly skipped by an `isInline` / small-image filter rule.
6. **Verify Downstream Sheet → `.xlsx` → Web App Sync:** Once files appear in `Processed/`, verify the row exists in `Warranty_Customers_DB` (`Customers` sheet), wait/verify that the `.xlsx` file served at `CUSTOMERS_EXCEL_URL` updated, and click **Refresh DB** inside `View Customer Database (N)` (or query `/api/customers` directly).

---

## 12. Known Edge Cases & Guardrails for Future AI Assistants

1. **NEVER Treat Kevilton as the Customer:** `api/parse-customer.ts` explicitly instructs Gemini never to return *Kevilton Electrical Products (Pvt) Ltd*, branches, or staff as `companyName` / `customerName`. Preserve this rule in any prompt or heuristic updates.
2. **Preserve Leading Zeros on PO / Invoice / Item Codes:** `api/customers.ts` reads `cell.w` before `cell.v` (`getCellString`), and `scripts/sync_items.py` keeps `itemCode` as strings. Never cast `poNumber`, `invoiceNumber`, or `itemCode` to `Number`.
3. **Keep Letter Tables Clean (Zero Item Codes):** `cleanDescriptionForLetter()` in `src/utils/seriesGrouping.ts` must continue stripping `300000xxxx` and `KEV-xxx` prefixes before rendering table rows.
4. **Generic Contact Names Must Not Cross-Link Sibling Customers:** `findSiblingOrdersForRecord()` in `WarrantyForm.tsx` intentionally excludes `'The Manager'`, `'Sir'`, `'Madam'`, `'NA'`, etc. from `customerName` sibling matching so unrelated customers without personal contact names do not merge.
5. **No Letterhead / Watermark / Stamp / Signature Images on Primary Exports:** `CertificateSelectionPage.tsx`, `cleanPdfGenerator.ts`, and `docxGenerator.ts` intentionally output **clean** stationery-ready documents (printed onto pre-printed Kevilton letterheads). Do **not** wire legacy `src/utils/pdfGenerator.ts` back into `App.tsx` unless explicitly requested.
6. **Preserve `warrantyRules.ts` Evaluation Order:** Hotel Key/Shaver (`5 Years`) MUST run before generic Socket/Accessory (`6 Months`); Enclosures/Conduits/Boxes (`6 Months`) MUST run before LED/Switch; Switch & Socket (`Lifetime`) MUST run before the category-level LED fallback (`2 Years`).
7. **Reactive Clearing on Reference Switches:** Switching between `PO Number` / `Invoice Number` / `PO + Invoice Number` or `Company Name` / `Customer Name` / `Project Name` must clear missing values to `""` rather than retaining text from another option.
8. **Respect Multi-Order 20-Row Cap:** `MAX_COMBINED_ORDERS = 20` (`WarrantyForm.tsx`) and `MAX_MULTI_SELECT_ORDERS = 20` (`CustomerDatabaseModal.tsx`) prevent oversized tables and API overloads.
9. **Keep `CustomerDatabaseModal` `<colgroup>` Sum at `100%`:** On `lg:` desktop viewports, horizontal scrolling is disabled (`lg:overflow-x-hidden`); the 13 `<col>` widths (`2.5 + 3.5 + 7.5 + 7.5 + 6.5 + 9.5 + 9 + 11 + 5.5 + 8.5 + 6 + 9 + 14`) sum strictly to `100%`.
10. **Vite Dev Middleware Must Stay Aligned with Vercel `/api`:** Both `api/customers.ts` and `api/parse-customer.ts` are dynamically imported in `vite.config.ts` (`customerApiPlugin`). If adding new `/api/*` routes, register them in `vite.config.ts` as well as `/api/`.

---

## 13. Local Development & Deployment Workflow

### NPM Scripts (`package.json`)

| Command | Action | Notes |
|---|---|---|
| `npm install` | Installs all Node dependencies | Run first after cloning |
| `npm run dev` | `vite --port=3000 --host=0.0.0.0` | Runs UI + `/api/customers` & `/api/parse-customer` dev middleware on `http://localhost:3000` |
| `npm run lint` | `tsc --noEmit` | Full TypeScript type check across `src/` and `api/` |
| `npm run build` | `vite build` | Outputs production SPA bundle to `dist/` |
| `npm run preview` | `vite preview` | Previews static `dist/` bundle locally |
| `npm run clean` | `rm -rf dist server.js` | Cleans build artifacts |

### Price List Catalog Sync (`public/data/items.json`)
- **GitHub Actions (`.github/workflows/sync-price-list.yml`):**
  - Runs manually via **Actions → Sync Price List → Run workflow**, OR automatically whenever a GitHub Issue titled exactly `sync-price-list` is opened (commits updated `items.json`, posts item count, and closes the issue).
- **Local Python Execution:**
  ```bash
  pip install openpyxl
  PRICE_LIST_URL="https://your-direct-xlsx-download-url" python scripts/sync_items.py
  ```

### Vercel Deployment & End-to-End Verification
1. Push changes to GitHub; Vercel auto-builds with `npm run build` (output: `dist/`) and deploys `/api/customers.ts` + `/api/parse-customer.ts` as serverless functions (`vercel.json` handles `/api/*` and SPA fallback rewrites).
2. Ensure `CUSTOMERS_EXCEL_URL`, `GEMINI_API_KEY`, and optionally `GEMINI_MODEL` are configured in Vercel Environment Variables.
3. **End-to-End Verification Checklist:**
   - Run `npm run lint && npm run build` cleanly with zero errors.
   - Verify `/api/customers` returns live rows (not HTML or `502`), leading zeros in `poNumber` remain intact, and `View Customer Database (N)` opens with computed SLST `Email Received Date`.
   - Test selecting a multi-order customer and verify sibling detection, `Order Selection Mode`, PO/Invoice deduplication in `Subject Reference`, `Group by Series` consolidation, and 1-page / multi-page A4 Live Preview + PDF/Print/Docx parity.
