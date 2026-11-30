# Kevilton Warranty Letter Generator

A web application for generating formatted **Kevilton Electrical Products (Pvt.) Ltd.** warranty certificates and draft warranty declarations with live customer database browsing, AI-assisted order extraction, smart product catalog search, automatic A4 multi-page live preview with Canva-style section positioning, and one-click **PDF**, **Print**, and **Word (`.docx`)** export.

---

## Features

- **Two Official Letter Formats**
  - **1. Common Warranty Certificate** *(Default)* — Purchase Order and/or Invoice based certificate supporting **PO Number**, **Invoice Number**, or **PO + Invoice Number** in the subject heading, multi-order grouping, and dynamic **2nd Paragraph Reference**.
  - **2. Draft Warranty Certificate** — Warranty declaration letter with dynamic `Warranty Declaration for [Product Brand]` subject line synced with selected items and **1st Paragraph Reference**.
- **Customer Database Auto-Suggest & Browsable Modal Popup**
  - Loads live customer records from the hosted Excel database via `/api/customers` (with graceful fallback to `public/data/customers.json`).
  - Instant auto-suggest dropdown as you type in **Customer Address** (search by `SNo`, customer name, company, project, address, PO, or Invoice).
  - **View Customer Database (N)** button below the Customer Address input opens a wide, responsive modal (`w-[96vw] max-w-[1650px] h-[88vh]`) featuring:
    - 12 balanced, X-axis-fitted columns (`SNo`, `Email Received Date`, `Customer Name`, `Designation`, `Company Name`, `Project Name`, `Customer Address`, `PO No.`, `Invoice No.`, `Date`, `Email Subject`, `Items`) sorted newest-first by `SNo` descending.
    - Client-side derived **Email Received Date** in Sri Lanka Standard Time (`UTC+05:30`) parsed from `mailGroupId` (`MAIL_YYYYMMDDHHmmss` / `MANUAL_YYYYMMDDHHmm`, shown as a hover tooltip) with legacy date and `NA` fallbacks.
    - Line-by-line wrapping for comma-separated addresses, vertical multi-line items, soft breaks for long invoice/reference codes, quick modal search, **Refresh DB**, and one-click row loading directly into the form.
- **AI Quick Extract & Multi-Order Support**
  - **✨ AI Quick Extract** parses pasted customer emails or order text into structured customer details, PO/Invoice references, and line items via `/api/parse-customer` (Gemini API with local heuristic fallback).
  - **Subject Reference** (`PO Number`, `Invoice Number`, `PO + Invoice Number`) and **Paragraph Reference** (`Company Name`, `Customer Name`, `Project Name`) automatically select non-empty database fields and reactively clear missing fields with a manual-entry placeholder.
  - Supports **Single Order**, **By Project**, and **Combined Orders** modes plus a **Group by Series** toggle for consolidating modular switches and protection devices.
- **Smart Product Catalog Autocomplete & Automated Warranty Rules**
  - Multi-word token search over `public/data/items.json` across item code (including tail digits such as `0559`), description, category, sub-category, and matched product brand.
  - Automated rule engine (`src/utils/warrantyRules.ts`) covering Switch & Socket series, Protection Devices (MCB, RCCB, MCCB, Isolator, Hexa, Safetaa, SPD, Changeover), Lighting & LED, Electrical Accessories, Fans, and Solar Tubular Batteries.
- **Automatic Multi-Page A4 Live Preview, Print & PDF Parity**
  - Exact **A4 (`210mm × 297mm`)** layout with 1-inch (`25.4mm`) margins and Times New Roman typography.
  - Stays strictly on 1 A4 page whenever content fits; automatically splits overflowing content into stacked white A4 sheets (`Page 1 of N`) with repeated table headers on continuation pages, intact table rows/paragraphs, and an atomic Closing & Signature block.
  - **1-to-1 Export Parity:** Native browser **Print** and **Download PDF** (`jsPDF` + `jspdf-autotable`) mirror the exact Live Preview pagination and custom offsets with all UI chrome hidden, alongside editable **Microsoft Word (`.docx`)** export.
- **Canva-Style Segment Positioning & Inline Editing**
  - **Single-click** any letter section (`Date`, `Recipient Address`, `Subject Heading`, `Salutation`, `Opening Paragraph`, `Body / Confirmation Paragraph`, `Items Heading`, `Items Table`, `Warranty Note`, `Warranty Terms`, `Closing & Signature`) to select it and nudge its position smoothly using **Arrow keys** (`2px` per press, `10px` with `Shift`).
  - **Double-click** any section (or use **Edit Text** / global **Edit Letter**) to edit wording and table cells inline without hijacking Arrow keys.
  - Reset individual segment offsets from the floating badge or reset all positions with the **Reset Positions** toolbar button.
- **Automated Excel Price List Sync**
  - Python sync script (`scripts/sync_items.py`) and GitHub Actions workflow (`.github/workflows/sync-price-list.yml`) to keep `public/data/items.json` updated from the master Excel price list.

---

## Tech Stack

- **Frontend:** React 19, TypeScript, Vite, Tailwind CSS v4, Lucide React
- **Document Generation:** `jspdf`, `jspdf-autotable`, `docx`
- **API & AI Extraction:** Vercel/Node serverless routes (`/api/customers`, `/api/parse-customer`), `xlsx`, `@google/genai`
- **Catalog Sync Automation:** Python 3.11, `openpyxl`, GitHub Actions

---

## Project Structure

```text
.
├── .github/
│   └── workflows/
│       └── sync-price-list.yml                # GitHub Action to sync Excel price list to items.json
├── api/
│   ├── customers.ts                           # Fetches & parses live Customer Excel workbook
│   └── parse-customer.ts                      # AI + heuristic customer/order text extractor
├── public/
│   └── data/
│       ├── customers.json                     # Local fallback customer records
│       └── items.json                         # Auto-synced product catalog used by autocomplete
├── scripts/
│   └── sync_items.py                          # Downloads & parses Excel workbook into items.json
├── src/
│   ├── components/
│   │   ├── AiCustomerExtractor.tsx            # Modal for AI Quick Extract from email/order text
│   │   ├── CertificateSelectionPage.tsx       # Multi-page A4 Live Preview, editing & export screen
│   │   ├── CustomerAutocomplete.tsx           # Customer address search & suggestion dropdown
│   │   ├── CustomerDatabaseModal.tsx          # Wide 12-column browsable Customer Database modal
│   │   ├── FeatureBadges.tsx                  # Feature highlights section
│   │   ├── Header.tsx                         # Top navigation bar
│   │   ├── InlineEditableText.tsx             # Auto-resizing inline document text editor
│   │   ├── InlineProductAutocomplete.tsx      # Inline table product search editor
│   │   ├── KeviltonLogo.tsx                   # Brand logo component
│   │   ├── ProductDescriptionAutocomplete.tsx # Multi-token relevance-ranked product search input
│   │   ├── SelectableSegment.tsx              # Canva-style selectable & nudgeable segment wrapper
│   │   └── WarrantyForm.tsx                   # Main form, references, multi-order & item rows
│   ├── utils/
│   │   ├── a4Pagination.ts                    # A4 page geometry & automatic multi-page splitter
│   │   ├── catalogSearch.ts                   # Product catalog indexing & ranking
│   │   ├── cleanPdfGenerator.ts               # A4 multi-page PDF generator with offset parity
│   │   ├── customerExtractor.ts               # Client helper for /api/parse-customer
│   │   ├── customerSearch.ts                  # Customer DB loading, mail grouping & ranking
│   │   ├── docxGenerator.ts                   # Clean Word (.docx) generator
│   │   ├── letterContent.ts                   # Shared subject, paragraph & template wording logic
│   │   ├── seriesGrouping.ts                  # Series grouping & item deduplication utilities
│   │   ├── templateParser.ts                  # Date formatting & address parsing utilities
│   │   └── warrantyRules.ts                   # Product brand & warranty period matching rules
│   ├── App.tsx                                # App state, view switching & browser history sync
│   ├── index.css                              # Tailwind styles & A4 multi-page @media print rules
│   ├── main.tsx                               # React entry point
│   └── types.ts                               # Shared TypeScript interfaces
├── .env.example
├── index.html
├── package.json
├── tsconfig.json
└── vite.config.ts
```

---

## Getting Started

### Prerequisites

- **Node.js** 18+ (and `npm`)
- **Python 3.11+** (optional, only needed if running the Excel catalog sync script locally)

### Environment Variables

Create a `.env` file based on `.env.example` if overriding defaults:

```bash
CUSTOMERS_EXCEL_URL=https://your-direct-xlsx-download-url
GEMINI_API_KEY=your_gemini_api_key
```

### Installation & Local Development

```bash
# Install dependencies
npm install

# Start the development server (runs on http://localhost:3000)
npm run dev
```

### Available Scripts

| Command | Description |
|---|---|
| `npm run dev` | Starts the Vite development server on port `3000`. |
| `npm run build` | Builds the production bundle into `dist/`. |
| `npm run preview` | Previews the production build locally. |
| `npm run lint` | Runs TypeScript type checking (`tsc --noEmit`). |
| `npm run clean` | Removes build artifacts (`dist/`). |

---

## Automated Price List Sync

The product autocomplete reads from `public/data/items.json`, which can be refreshed automatically from the master `.xlsx` price list:

### 1. Via GitHub Actions (Recommended)
- **Manual run:** Open the **Actions** tab → select **Sync Price List** → click **Run workflow**.
- **Issue trigger:** Open a new GitHub Issue titled exactly `sync-price-list`. The workflow downloads the latest `.xlsx`, updates `public/data/items.json` if changed, commits and pushes it, comments with the total synced item count, and automatically closes the issue.
- **Custom URL override:** Optionally configure a repository secret named `PRICE_LIST_URL` in **Settings → Secrets and variables → Actions** to point to a different direct `.xlsx` download URL.

### 2. Locally via Python

```bash
pip install openpyxl
PRICE_LIST_URL="https://your-direct-xlsx-download-url" python scripts/sync_items.py
```

---

## Deployment

This project deploys directly to **Vercel** (including `/api/customers` and `/api/parse-customer` serverless routes) or any Node/static host:

- **Build Command:** `npm run build`
- **Output Directory:** `dist`
