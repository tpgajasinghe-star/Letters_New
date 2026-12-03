# Kevilton Warranty Letter Generator (`Letters_New`) — Interview Quick Guide

A simple, easy-to-remember technical guide for explaining this project in a technical interview.

---

## 1. What This Project Does (30-Second Summary)

- **Purpose:** Automates creating official **A4 Warranty Certificates** and **Draft Warranty Letters** for **Kevilton Electrical Products (Pvt) Ltd**.
- **Problem Solved:** Staff no longer re-type customer names, addresses, PO/Invoice numbers, product descriptions, or warranty periods from emails and PDFs.
- **Result:** Data flows from Outlook emails into a searchable database, and the web app turns it into print-ready **PDF**, **Word (`.docx`)**, or **Print** letters in seconds.

### Key Links
| Resource | Link |
|---|---|
| **Live App** | https://letters-new.vercel.app/ |
| **GitHub Repo** | https://github.com/tpgajasinghe-star/Letters_New |
| **Vercel Dashboard** | https://vercel.com/tpgajasinghe-5709/letters-new |
| **Google Sheet DB** | `[ADD_GOOGLE_SHEET_URL]` |

---

## 2. Software Architecture (Interview Answer)

**Architecture Name:** **Component-Based Architecture with Centralized State & Service/Utility Modules**

> **Is this the right architecture name for this project?** **Yes — 100% accurate.**

How the 3 layers work together in this repo:

1. **Centralized State (`src/App.tsx`):**
   - `App.tsx` is the single parent controller. It holds the main `formData` (`WarrantyFormData`), screen switch (`viewMode`: `'form'` or `'preview'`), and export state.
   - Because state lives in one place, changing data on Screen 1 immediately stays in sync across Screen 2 Live Preview, PDF, Word, and Print.
2. **Component-Based UI (`src/components/*`):**
   - Each UI screen, modal, and input widget is a small, reusable React component (`WarrantyForm`, `CertificateSelectionPage`, `CustomerDatabaseModal`, `AiCustomerExtractor`, `SelectableSegment`, etc.).
3. **Service & Utility Modules (`src/utils/*` & `api/*`):**
   - All heavy logic (API fetching, AI extraction, warranty rules, item grouping, A4 page splitting, PDF/Word generation) lives in pure TypeScript modules outside the UI components.
   - **Why no Redux/Zustand?** This is a focused 2-screen workflow, so React state in `App.tsx` + clean utility modules keeps the app fast and simple without extra boilerplate.

---

## 3. End-to-End Data Flow

```text
1. Customer sends email with "WARRANTY" in subject (Outlook)
        │
        ▼
2. Microsoft Power Automate saves email body + attachments into Google Drive
   (Folder: WarrantySync/Incoming | Prefix: MAIL_YYYYMMDDHHmmss__)
        │
        ▼
3. Google Apps Script runs Drive OCR + Regex (+ optional free Gemini backup)
   and writes structured rows to Google Sheet ("Customers" tab) -> synced .xlsx
        │
        ▼
4. Vercel Serverless APIs (/api/customers & /api/parse-customer) serve live data
        │
        ▼
5. React + Vite Web App lets staff pick orders, edit live A4 preview & export
        │
        ▼
6. Output: Multi-Page A4 PDF / Word (.docx) / Print
```

---

## 4. Why Gemini API Is Used

- **Problem:** Customer POs, tax invoices, and emails come in messy formats (scanned PDFs, screenshots, tables, freeform text) where basic regex misses details.
- **Where it runs:**
  1. **Web App (`POST /api/parse-customer`):** Powers **AI Quick Extract** using `@google/genai` (`gemini-2.5-flash`) for pasted text, `Ctrl+V` images, and up to 20 PDF/image files (falls back to regex for text if no API key is set).
  2. **Google Apps Script (Backup):** Runs only when Drive OCR + Regex fails, using a **free-tier Google AI Studio key** to avoid billing (`402`) errors.

---

## 5. Tech Stack (Simple Overview)

| Layer | Technologies Used | Why Used |
|---|---|---|
| **Frontend** | React 19, TypeScript, Vite 8, Tailwind CSS v4, Lucide Icons | Fast SPA UI, strong typing, clean responsive + `@media print` styling |
| **Backend APIs** | Vercel Serverless Functions (`/api/customers.ts`, `/api/parse-customer.ts`) | Secure server-side Excel download and Gemini API key handling |
| **Document Export** | `jspdf`, `jspdf-autotable`, `docx`, `canvas-confetti` | Exact A4 multi-page PDF export and editable Word `.docx` files |
| **Data & AI** | `@google/genai`, `xlsx` | Multimodal PDF/image/text parsing and Excel `.xlsx` reading |
| **Automation** | Power Automate, Google Apps Script, Python (`openpyxl`), GitHub Actions | Zero-manual-typing email pipeline + automated price list sync (`items.json`) |

---

## 6. Key Files to Mention in an Interview

### Backend APIs (`/api`)
- `api/customers.ts` — Downloads the live `.xlsx` customer database, preserves leading zeros (e.g., PO `0164`), normalizes dates, and returns clean JSON.
- `api/parse-customer.ts` — Calls Gemini (`@google/genai`) to extract customer details, PO/Invoice numbers, and items from text, images, or PDFs.

### Main UI Components (`src/components`)
- `WarrantyForm.tsx` — Screen 1: Letter type, customer search, multi-order selector, references, product table, and validation.
- `CertificateSelectionPage.tsx` — Screen 2: Live A4 multi-page preview, inline text editing, Print, PDF, and Word export.
- `CustomerDatabaseModal.tsx` — Searchable full-database popup with Sri Lanka Time (`UTC+05:30`) email received date and multi-order checkboxes.
- `AiCustomerExtractor.tsx` — Popup for pasting email text/screenshots or uploading up to 20 PDF/image files.
- `SelectableSegment.tsx` — Lets users click any letter section and nudge it with Arrow keys (`2px` or `10px`).

### Core Logic Utilities (`src/utils`)
- `letterContent.ts` — Builds dynamic subjects (`PO`/`POs`, `Invoice`/`Invoices`) and letter paragraphs.
- `warrantyRules.ts` — Maps Kevilton products to their official Product Brand and Warranty Period (`Lifetime`, `10 Years`, `5 Years`, `2 Years`, `1 Year`, `6 Months`).
- `seriesGrouping.ts` — Removes internal ERP item codes and groups switches/MCBs cleanly by series.
- `a4Pagination.ts` & `cleanPdfGenerator.ts` — Measures real A4 height (`794px × 1123px`) and guarantees 1-to-1 parity between Live Preview, Print, and PDF.

---

## 7. Key Business Rules (Great Interview Talking Points)

1. **Never Treat Kevilton as the Customer:** AI extraction explicitly ignores *Kevilton Electrical Products (Pvt) Ltd* and its staff so buyer info is never mixed up.
2. **1-PO-Multi-Invoice & Multi-Order Mode:** If 1 PO has multiple Tax Invoices (or 1 email has multiple orders), the DB keeps separate invoice rows, and the UI lets staff combine up to 20 orders (`Single Order`, `By Project`, or `Combined Letter`) while deduplicating PO/Invoice numbers.
3. **Smart References & No Stale Data:**
   - **Common Warranty Certificate** (default) uses `Subject Reference *` (`PO`, `Invoice`, `PO + Invoice`) + `2nd Paragraph Reference *`.
   - **Draft Warranty Certificate** uses `1st Paragraph Reference *`.
   - Paragraph references use only `Company Name`, `Customer Name`, or `Project Name`. Switching to an empty field clears old text and shows `"No record found — please enter manually"`.
4. **Clean Stationery Output:** Primary PDF, Word, and Print outputs have **no** logos, stamps, or signatures because letters are printed on pre-printed Kevilton letterheads.
5. **Leading Zero Protection:** Excel parser reads formatted cell text (`cell.w`) before numeric values so codes like `0164` never become `164`.

---

## 8. Quick Interview Q&A Cheat Sheet

- **Q: How did you keep the Live Preview and downloaded PDF identical?**
  - **A:** Both share the same A4 dimensions (`210mm × 297mm` / `794px × 1123px`) and page plan (`computeA4Pages` in `a4Pagination.ts`). Screen 2 measures real rendered heights offscreen, builds exact page slices (never cutting a table row in half), and passes those same page slices and Arrow-key `(x, y)` offsets directly to `jsPDF`.
- **Q: Why use both Regex and Gemini?**
  - **A:** Regex + Google Drive OCR is fast and free for clean, standard files. Gemini acts as the smart layer for messy layouts, screenshots, and multi-page PDFs—giving high accuracy without unnecessary API cost.
- **Q: How are multi-attachment emails linked together?**
  - **A:** Power Automate prefixes every file from the same email with `MAIL_YYYYMMDDHHmmss__` (UTC). Apps Script stores that as `Mail Group ID`, and the web app uses it both to group related orders automatically and to display the exact Sri Lanka time (`UTC+05:30`) when the email arrived.
