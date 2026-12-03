# Kevilton Warranty Letter Generator (`Letters_New`) — Interview Quick Guide

## 1. Key Links

| Resource | Link |
|---|---|
| **Live App** | https://letters-new.vercel.app/ |
| **GitHub Repo** | https://github.com/tpgajasinghe-star/Letters_New |
| **Vercel Dashboard** | https://vercel.com/tpgajasinghe-5709/letters-new |
| **Google Sheet DB** | `[ADD_GOOGLE_SHEET_URL]` |

---

## 2. Software Architecture

**Architecture:** Component-Based Architecture with Centralized State & Service/Utility Modules

1. **UI Components (`src/components/*`):** Breaks the interface into clean, reusable parts (form, A4 preview, modals, search dropdowns).
2. **Service & Utility Modules (`src/utils/*` & `api/*`):** Keeps heavy logic (API calls, AI extraction, warranty rules, item grouping, PDF/Word export) separate from UI components.
3. **Centralized State (`src/App.tsx`):** Holds the main `formData` (`WarrantyFormData`), screen view (`'form'` or `'preview'`), and download state in one place so the Form, Live Preview, PDF, Word, and Print stay in sync.

---

## 3. End-to-End Data Flow

```text
1. Customer sends email with "WARRANTY" in subject (Outlook)
        ▼
2. Power Automate saves email body + attachments to Google Drive
   (Folder: WarrantySync/Incoming | Prefix: MAIL_YYYYMMDDHHmmss__)
        ▼
3. Google Apps Script runs Drive OCR + Regex (+ optional free Gemini backup)
   and saves rows to Google Sheet ("Customers" tab) -> synced .xlsx
        ▼
4. Vercel APIs (/api/customers & /api/parse-customer) serve live data
        ▼
5. React + Vite Web App lets staff select orders, edit live A4 preview & export
        ▼
6. Output: Multi-Page A4 PDF / Word (.docx) / Print
```

---

## 4. Gemini API

- **Why used:** Customer POs, invoices, and emails arrive as scanned PDFs, screenshots, or messy text where regex alone can miss details.
- **Web App (`POST /api/parse-customer`):** Powers **AI Quick Extract** using `@google/genai` (`gemini-2.5-flash`) for pasted text, `Ctrl+V` images, and up to 20 PDF/image files (falls back to regex for text if no API key is set).
- **Google Apps Script (Backup):** Runs only when Drive OCR + Regex misses fields, using a free-tier Google AI Studio key so there are no billing (`402`) errors.

---

## 5. Tech Stack

| Layer | Technologies | Purpose |
|---|---|---|
| **Frontend** | React 19, TypeScript, Vite 8, Tailwind CSS v4, Lucide Icons | Fast SPA UI, type safety, responsive & print styling |
| **Backend APIs** | Vercel Serverless (`/api/customers.ts`, `/api/parse-customer.ts`) | Server-side Excel download and secure Gemini calls |
| **Export** | `jspdf`, `jspdf-autotable`, `docx`, `canvas-confetti` | A4 multi-page PDF and editable Word `.docx` files |
| **Data & AI** | `@google/genai`, `xlsx` | AI extraction and `.xlsx` Excel parsing |
| **Automation** | Power Automate, Google Apps Script, Python (`openpyxl`), GitHub Actions | Email-to-DB automation and product catalog sync (`items.json`) |

---

## 6. Key Files

### Backend (`/api`)
- `api/customers.ts` — Downloads the live `.xlsx` DB, keeps leading zeros (e.g., `0164`), fixes dates, returns JSON.
- `api/parse-customer.ts` — Extracts customer info, PO/Invoice numbers, and items using Gemini (or regex fallback).

### UI Components (`src/components`)
- `WarrantyForm.tsx` — Screen 1: Letter type, customer search, multi-order selector, references, and product table.
- `CertificateSelectionPage.tsx` — Screen 2: Live A4 multi-page preview, inline editing, Print, PDF, and Word export.
- `CustomerDatabaseModal.tsx` — Full searchable database popup with Sri Lanka Time (`UTC+05:30`) email date and multi-order checkboxes.
- `AiCustomerExtractor.tsx` — Popup for pasting text/screenshots or uploading up to 20 PDF/image files.
- `SelectableSegment.tsx` — Click any letter block and move it with Arrow keys (`2px` or `10px`).

### Utilities (`src/utils`)
- `letterContent.ts` — Generates dynamic subjects (`PO`/`POs`, `Invoice`/`Invoices`) and paragraphs.
- `warrantyRules.ts` — Matches products to their Brand and Warranty Period (`Lifetime`, `10 Years`, `5 Years`, `2 Years`, `1 Year`, `6 Months`).
- `seriesGrouping.ts` — Removes internal item codes and groups switches/MCBs by series.
- `a4Pagination.ts` & `cleanPdfGenerator.ts` — Splits long letters cleanly across A4 pages (`794px × 1123px`) so Live Preview, Print, and PDF match 1-to-1.

---

## 7. Key Business Rules

- **Never Treat Kevilton as the Customer:** AI extraction ignores *Kevilton Electrical Products (Pvt) Ltd* and its staff.
- **Multi-Order & 1-PO-Multi-Invoice Support:** Separate invoice rows stay intact in the DB; staff can combine up to 20 orders (`Single Order`, `By Project`, or `Combined Letter`) while removing duplicate PO/Invoice numbers.
- **Smart References & No Stale Text:**
  - *Common Warranty Certificate* (default) uses `Subject Reference *` (`PO`, `Invoice`, `PO + Invoice`) + `2nd Paragraph Reference *`.
  - *Draft Warranty Certificate* uses `1st Paragraph Reference *`.
  - Paragraph references use only `Company Name`, `Customer Name`, or `Project Name`. Empty fields clear old text and show `"No record found — please enter manually"`.
- **Clean Print-Ready Output:** Exports have **no** logos, stamps, or signatures because letters are printed on pre-printed Kevilton letterheads.
- **Keep Leading Zeros:** Reads Excel formatted text (`cell.w`) so numbers like `0164` never lose their leading zero.
