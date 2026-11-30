import type { IncomingMessage, ServerResponse } from 'http';
import * as XLSX from 'xlsx';

export interface CustomerItem {
  itemCode: string;
  description: string;
  qty: string;
}

export interface CustomerApiRecord {
  sno: string;
  date: string;
  customerName: string;
  designation: string;
  companyName: string;
  projectName: string;
  customerAddress: string;
  locationAddress: string; // backwards compatibility alias for customerAddress
  poNumber: string;
  invoiceNumber: string;
  refType: 'PO' | 'Invoice' | '';
  refNumber: string;
  emailSubject: string;
  items: CustomerItem[];
  mailGroupId: string;
  allValues: string;
  searchText: string;
}

interface ApiResponse extends ServerResponse {
  status?: (code: number) => ApiResponse;
  json?: (data: unknown) => ApiResponse;
}

const DEFAULT_DOWNLOAD_URL =
  'https://drive.usercontent.google.com/download?id=1q4SI8H2wTT6rFvDsWXwt8YwWvCIdBRjq&export=download&confirm=t';

function respond(res: ApiResponse, statusCode: number, data: unknown) {
  res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, proxy-revalidate');
  res.setHeader('Pragma', 'no-cache');
  res.setHeader('Expires', '0');

  const resWithHelpers = res as {
    status?: (code: number) => { json?: (body: unknown) => void };
    json?: (body: unknown) => void;
  };
  if (typeof resWithHelpers.status === 'function') {
    const chain = resWithHelpers.status(statusCode);
    if (chain && typeof chain.json === 'function') {
      return chain.json(data);
    }
  } else if (typeof resWithHelpers.json === 'function') {
    res.statusCode = statusCode;
    return resWithHelpers.json(data);
  }
  res.statusCode = statusCode;
  res.setHeader('Content-Type', 'application/json');
  res.end(JSON.stringify(data));
}

type FieldKey =
  | 'sno'
  | 'customerName'
  | 'designation'
  | 'companyName'
  | 'projectName'
  | 'customerAddress'
  | 'poNumber'
  | 'invoiceNumber'
  | 'date'
  | 'emailSubject'
  | 'items'
  | 'mailGroupId';

const FIELD_PATTERNS: Record<FieldKey, RegExp[]> = {
  sno: [
    /^customersno$/i,
    /^customers\.?no$/i,
    /^sno$/i,
    /^s\.?no$/i,
    /^serialno$/i,
    /^serial\.?no$/i,
    /^customerno$/i,
    /^no$/i,
  ],
  customerName: [
    /^customername$/i,
    /^customer$/i,
    /^contactperson$/i,
    /^clientname$/i,
    /^attn$/i,
    /^attention$/i,
  ],
  designation: [
    /^designation$/i,
    /^jobtitle$/i,
    /^title$/i,
    /^position$/i,
  ],
  companyName: [
    /^companyname$/i,
    /^company$/i,
    /^clientcompany$/i,
    /^client$/i,
    /^firm$/i,
  ],
  projectName: [
    /^projectname$/i,
    /^project$/i,
    /^sitename$/i,
    /^site$/i,
    /^locationname$/i,
  ],
  customerAddress: [
    /^customeraddress$/i,
    /^address$/i,
    /^locationaddress$/i,
    /^siteaddress$/i,
    /^postaladdress$/i,
    /^location$/i,
  ],
  poNumber: [
    /^ponumber$/i,
    /^po\.?no$/i,
    /^pono$/i,
    /^po$/i,
    /^purchaseordernumber$/i,
    /^purchaseorderno$/i,
    /^purchaseorder$/i,
  ],
  invoiceNumber: [
    /^invoicenumber$/i,
    /^invoice\.?no$/i,
    /^invoiceno$/i,
    /^invoice$/i,
    /^invnumber$/i,
    /^inv\.?no$/i,
    /^invno$/i,
    /^taxinvoicenumber$/i,
    /^taxinvoiceno$/i,
    /^taxinvoice$/i,
  ],
  date: [
    /^date$/i,
    /^issuedate$/i,
    /^orderdate$/i,
    /^invoicedate$/i,
    /^podate$/i,
  ],
  emailSubject: [
    /^emailsubject$/i,
    /^subject$/i,
    /^mailsubject$/i,
  ],
  items: [
    /^items$/i,
    /^itemlist$/i,
    /^products$/i,
    /^productitems$/i,
    /^productlist$/i,
  ],
  mailGroupId: [
    /^mailgroupid$/i,
    /^mailgroup$/i,
    /^groupid$/i,
    /^emailgroupid$/i,
    /^mailgroupidentification$/i,
  ],
};

function matchHeaderToField(rawHeader: string): FieldKey | null {
  const norm = rawHeader.toLowerCase().trim().replace(/[^a-z0-9]/g, '');
  if (!norm) return null;

  for (const [field, patterns] of Object.entries(FIELD_PATTERNS) as [FieldKey, RegExp[]][]) {
    for (const pattern of patterns) {
      if (pattern.test(norm)) {
        return field;
      }
    }
  }

  return null;
}

/**
 * Normalizes any Excel serial date number, Date instance, or formatted date string into YYYY-MM-DD.
 */
export function normalizeExcelDate(val: unknown, cell?: XLSX.CellObject): string {
  if (val === undefined || val === null) return '';

  // 1. If Date instance
  if (val instanceof Date && !isNaN(val.getTime())) {
    const y = val.getFullYear();
    const m = String(val.getMonth() + 1).padStart(2, '0');
    const d = String(val.getDate()).padStart(2, '0');
    return `${y}-${m}-${d}`;
  }

  // 2. If number (Excel serial date number e.g. 45622)
  if (typeof val === 'number' && !isNaN(val)) {
    if (val > 0 && val < 3000000) {
      try {
        const parsed = XLSX.SSF.parse_date_code(val);
        if (parsed && parsed.y && parsed.m && parsed.d) {
          const y = String(parsed.y).padStart(4, '0');
          const m = String(parsed.m).padStart(2, '0');
          const d = String(parsed.d).padStart(2, '0');
          return `${y}-${m}-${d}`;
        }
      } catch {
        // continue
      }
    }
  }

  // Check cell.w or string value
  const str = String(cell?.w || val).trim();
  if (!str) return '';

  // 3. If numeric string (e.g. "45622")
  if (/^\d{5}$/.test(str)) {
    const num = Number(str);
    if (!isNaN(num) && num > 10000 && num < 100000) {
      try {
        const parsed = XLSX.SSF.parse_date_code(num);
        if (parsed && parsed.y && parsed.m && parsed.d) {
          const y = String(parsed.y).padStart(4, '0');
          const m = String(parsed.m).padStart(2, '0');
          const d = String(parsed.d).padStart(2, '0');
          return `${y}-${m}-${d}`;
        }
      } catch {
        // continue
      }
    }
  }

  // 4. ISO Date: YYYY-MM-DD or YYYY/MM/DD
  const isoMatch = str.match(/^(\d{4})[-/](\d{1,2})[-/](\d{1,2})/);
  if (isoMatch) {
    const y = isoMatch[1];
    const m = String(Number(isoMatch[2])).padStart(2, '0');
    const d = String(Number(isoMatch[3])).padStart(2, '0');
    return `${y}-${m}-${d}`;
  }

  // 5. Day/Month/Year or Month/Day/Year: DD/MM/YYYY or DD-MM-YYYY
  const dmyMatch = str.match(/^(\d{1,2})[/-](\d{1,2})[/-](\d{4})/);
  if (dmyMatch) {
    const p1 = Number(dmyMatch[1]);
    const p2 = Number(dmyMatch[2]);
    const year = dmyMatch[3];

    let day = p1;
    let month = p2;
    if (p1 > 12) {
      day = p1;
      month = p2;
    } else if (p2 > 12) {
      day = p2;
      month = p1;
    } else {
      // In Sri Lankan / Commonwealth commercial context, DD/MM/YYYY is standard
      day = p1;
      month = p2;
    }

    return `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
  }

  // 6. Textual months: e.g. "26 Nov 2024", "26-Nov-2024", "Nov 26, 2024", "November 26, 2024"
  const monthMap: Record<string, string> = {
    jan: '01', january: '01',
    feb: '02', february: '02',
    mar: '03', march: '03',
    apr: '04', april: '04',
    may: '05',
    jun: '06', june: '06',
    jul: '07', july: '07',
    aug: '08', august: '08',
    sep: '09', sept: '09', september: '09',
    oct: '10', october: '10',
    nov: '11', november: '11',
    dec: '12', december: '12',
  };

  const dayMonthYear = str.match(/^(\d{1,2})[-/\s]+([a-zA-Z]+)[-/\s,]+(\d{4})/);
  if (dayMonthYear) {
    const d = String(Number(dayMonthYear[1])).padStart(2, '0');
    const mName = dayMonthYear[2].toLowerCase();
    const y = dayMonthYear[3];
    if (monthMap[mName]) {
      return `${y}-${monthMap[mName]}-${d}`;
    }
  }

  const monthDayYear = str.match(/^([a-zA-Z]+)[-/\s]+(\d{1,2})[-/\s,]+(\d{4})/);
  if (monthDayYear) {
    const mName = monthDayYear[1].toLowerCase();
    const d = String(Number(monthDayYear[2])).padStart(2, '0');
    const y = monthDayYear[3];
    if (monthMap[mName]) {
      return `${y}-${monthMap[mName]}-${d}`;
    }
  }

  // 7. General JS Date parsing fallback
  const parsedTime = Date.parse(str);
  if (!isNaN(parsedTime)) {
    const parsedDate = new Date(parsedTime);
    const y = parsedDate.getFullYear();
    const m = String(parsedDate.getMonth() + 1).padStart(2, '0');
    const d = String(parsedDate.getDate()).padStart(2, '0');
    if (y >= 1990 && y <= 2100) {
      return `${y}-${m}-${d}`;
    }
  }

  return str;
}

/**
 * Parses the Items column string format:
 * `itemCode | description | qty ; itemCode | description | qty`
 * into a structured array: Array<{ itemCode: string; description: string; qty: string }>
 */
export function parseItemsString(rawItems: string): CustomerItem[] {
  if (!rawItems || typeof rawItems !== 'string') return [];
  const trimmed = rawItems.trim();
  if (!trimmed) return [];

  // Split by ';' or newlines
  const segments = trimmed
    .split(/[;\n]+/)
    .map((s) => s.trim())
    .filter(Boolean);

  const items: CustomerItem[] = [];

  for (const segment of segments) {
    const parts = segment.split('|').map((p) => p.trim());
    if (parts.length >= 3) {
      items.push({
        itemCode: parts[0] || '',
        description: parts[1] || '',
        qty: parts[2] || '',
      });
    } else if (parts.length === 2) {
      items.push({
        itemCode: parts[0] || '',
        description: parts[1] || '',
        qty: '',
      });
    } else if (parts.length === 1 && parts[0]) {
      items.push({
        itemCode: '',
        description: parts[0],
        qty: '',
      });
    }
  }

  return items;
}

/**
 * Extracts a cell string value while preserving leading zeros for codes/numbers.
 */
function getCellString(cell?: XLSX.CellObject): string {
  if (!cell) return '';
  if (cell.w !== undefined && cell.w !== null) {
    return String(cell.w).trim();
  }
  if (cell.v !== undefined && cell.v !== null) {
    return String(cell.v).trim();
  }
  return '';
}

export default async function handler(req: IncomingMessage, res: ApiResponse) {
  // Support GET and HEAD requests
  if (req.method && req.method !== 'GET' && req.method !== 'HEAD') {
    return respond(res, 405, { error: 'Method not allowed' });
  }

  // 1. Read download URL from environment variables (preferring CUSTOMERS_EXCEL_URL)
  const downloadUrl = (
    process.env.CUSTOMERS_EXCEL_URL ||
    process.env['https://drive.usercontent.google.com/download?id=1q4SI8H2wTT6rFvDsWXwt8YwWvCIdBRjq&export=download&confirm=t'] ||
    process.env.CUSTOMER_LIST_URL ||
    process.env.CUSTOMERS_URL ||
    process.env.CUSTOMERS_XLSX_URL ||
    DEFAULT_DOWNLOAD_URL
  )?.trim();

  // If missing or unconfigured, return HTTP 200 with [] to degrade gracefully
  if (!downloadUrl) {
    return respond(res, 200, []);
  }

  try {
    // Append cache-busting timestamp query parameter to bypass intermediary/CDN caches
    const separator = downloadUrl.includes('?') ? '&' : '?';
    const fetchUrlWithTimestamp = `${downloadUrl}${separator}_t=${Date.now()}`;

    // 2. Fetch the .xlsx file with a browser User-Agent header, no-store cache headers, and follow redirects
    const response = await fetch(fetchUrlWithTimestamp, {
      headers: {
        'User-Agent':
          'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36',
        'Cache-Control': 'no-cache, no-store, must-revalidate',
        Pragma: 'no-cache',
      },
      redirect: 'follow',
    });

    if (!response.ok) {
      return respond(res, 502, {
        error: `Failed to fetch customer workbook: HTTP ${response.status} ${response.statusText}`,
      });
    }

    // 3. Convert to Buffer and verify first 2 bytes are "PK" (valid .xlsx zip header)
    const arrayBuffer = await response.arrayBuffer();
    const buffer = Buffer.from(arrayBuffer);

    if (buffer.length < 2 || buffer[0] !== 0x50 || buffer[1] !== 0x4b) {
      return respond(res, 502, {
        error: 'Downloaded file is not a valid .xlsx workbook (missing "PK" zip header).',
      });
    }

    // 4. Parse workbook using xlsx: Read "Customers" sheet (or fallback to first sheet)
    const workbook = XLSX.read(buffer, { type: 'buffer', cellDates: true });
    const sheetName = workbook.SheetNames.includes('Customers')
      ? 'Customers'
      : workbook.SheetNames[0];

    const sheet = workbook.Sheets[sheetName];
    if (!sheet) {
      return respond(res, 200, []);
    }

    // 5. Decode worksheet range
    const range = XLSX.utils.decode_range(sheet['!ref'] || 'A1:Z100');

    // 6. Dynamically locate the header row by finding the row with the most matching field headers
    let headerRowIndex = 0;
    let bestMatchCount = -1;
    let fieldToColMap: Partial<Record<FieldKey, number>> = {};
    const maxScanRows = Math.min(range.e.r, 15);

    for (let r = range.s.r; r <= maxScanRows; r++) {
      let currentMatches = 0;
      const tempMap: Partial<Record<FieldKey, number>> = {};

      for (let c = range.s.c; c <= range.e.c; c++) {
        const cell = sheet[XLSX.utils.encode_cell({ r, c })];
        const text = getCellString(cell);
        if (text) {
          const matchedField = matchHeaderToField(text);
          if (matchedField && tempMap[matchedField] === undefined) {
            tempMap[matchedField] = c;
            currentMatches++;
          }
        }
      }

      if (currentMatches > bestMatchCount) {
        bestMatchCount = currentMatches;
        headerRowIndex = r;
        fieldToColMap = tempMap;
      }
    }

    // 7. Parse data rows dynamically using fieldToColMap
    const records: CustomerApiRecord[] = [];
    let validRowCounter = 0;

    for (let r = headerRowIndex + 1; r <= range.e.r; r++) {
      const getVal = (key: FieldKey): string => {
        const c = fieldToColMap[key];
        if (c === undefined) return '';
        const cell = sheet[XLSX.utils.encode_cell({ r, c })];
        return getCellString(cell);
      };

      const getRawCell = (key: FieldKey): XLSX.CellObject | undefined => {
        const c = fieldToColMap[key];
        if (c === undefined) return undefined;
        return sheet[XLSX.utils.encode_cell({ r, c })];
      };

      const customerName = getVal('customerName');
      const designation = getVal('designation');
      const companyName = getVal('companyName');
      const projectName = getVal('projectName');
      const customerAddress = getVal('customerAddress');

      // Preserve leading zeros as string (e.g. "0164")
      const poNumber = getVal('poNumber');
      const invoiceNumber = getVal('invoiceNumber');

      // Normalize Date to YYYY-MM-DD
      const dateCell = getRawCell('date');
      const date = normalizeExcelDate(dateCell?.v !== undefined ? dateCell.v : dateCell?.w, dateCell);

      const emailSubject = getVal('emailSubject');
      const rawItemsString = getVal('items');
      const mailGroupId = getVal('mailGroupId');

      // Filter out empty rows (skip if no identifying details)
      if (
        !customerAddress &&
        !companyName &&
        !projectName &&
        !customerName &&
        !poNumber &&
        !invoiceNumber &&
        !rawItemsString
      ) {
        continue;
      }

      validRowCounter++;

      // Handle Customer SNo: preserve numeric/string or fallback to formula/counter
      let sno = getVal('sno');
      if (!sno || sno.startsWith('=')) {
        sno = String(validRowCounter);
      }

      // Parse items string format "itemCode | description | qty ; ..."
      const items = parseItemsString(rawItemsString);

      const refType: 'PO' | 'Invoice' | '' = poNumber ? 'PO' : (invoiceNumber ? 'Invoice' : '');
      const refNumber = poNumber || invoiceNumber || '';

      // Collect all non-empty cell values from that row for robust full-text search
      const cellValues: string[] = [];
      if (sno) cellValues.push(sno);

      for (let c = range.s.c; c <= range.e.c; c++) {
        const cell = sheet[XLSX.utils.encode_cell({ r, c })];
        const str = getCellString(cell);
        if (str && !str.startsWith('=') && !cellValues.includes(str)) {
          cellValues.push(str);
        }
      }

      // Ensure parsed item piece strings are also included in search text
      for (const it of items) {
        if (it.itemCode && !cellValues.includes(it.itemCode)) cellValues.push(it.itemCode);
        if (it.description && !cellValues.includes(it.description)) cellValues.push(it.description);
      }

      const allValues = cellValues.join(' ');
      const searchText = allValues;

      records.push({
        sno,
        date,
        customerName,
        designation,
        companyName,
        projectName,
        customerAddress,
        locationAddress: customerAddress, // backward compatibility alias
        poNumber,
        invoiceNumber,
        refType,
        refNumber,
        emailSubject,
        items,
        mailGroupId,
        allValues,
        searchText,
      });
    }

    // 8. Return records array directly as JSON with Cache-Control: no-store
    return respond(res, 200, records);
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : 'Unknown error while processing customers';
    return respond(res, 500, { error: message });
  }
}
