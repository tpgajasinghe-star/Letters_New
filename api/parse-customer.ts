import type { IncomingMessage, ServerResponse } from 'http';
import { GoogleGenAI } from '@google/genai';

export interface ParseCustomerFileInput {
  name?: string;
  mimeType: string;
  base64: string;
}

export interface ParseCustomerRequestBody {
  text?: string;
  file?: ParseCustomerFileInput;
  // Multi-file & legacy compatibility
  files?: ParseCustomerFileInput[];
  subject?: string;
  bodyText?: string;
  imageBase64?: string;
  imageMimeType?: string;
}

export interface ParsedOrderItem {
  itemCode: string;
  description: string;
  qty: string;
}

export interface ParsedOrder {
  customerName: string;
  designation: string;
  companyName: string;
  projectName: string;
  customerAddress: string;
  poNumber: string;
  invoiceNumber: string;
  date: string;
  items: ParsedOrderItem[];
}

export interface ParseCustomerApiResponse {
  orders: ParsedOrder[];
  // Backwards compatibility properties from primary order
  customerName?: string;
  designation?: string;
  companyName?: string;
  projectName?: string;
  customerAddress?: string;
  locationAddress?: string;
  poNumber?: string;
  invoiceNumber?: string;
  date?: string;
  items?: ParsedOrderItem[];
  refType?: 'PO' | 'Invoice' | '';
  refNumber?: string;
  formattedAddressBlock?: string;
}

interface ApiResponse extends ServerResponse {
  status?: (code: number) => ApiResponse;
  json?: (data: unknown) => ApiResponse;
}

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

async function parseRequestBody(req: IncomingMessage): Promise<ParseCustomerRequestBody> {
  const reqAny = req as { body?: unknown };
  if (reqAny.body) {
    if (typeof reqAny.body === 'string') {
      try {
        return JSON.parse(reqAny.body);
      } catch {
        return {};
      }
    }
    if (typeof reqAny.body === 'object' && reqAny.body !== null) {
      return reqAny.body as ParseCustomerRequestBody;
    }
  }

  return new Promise((resolve) => {
    const chunks: Buffer[] = [];
    req.on('data', (chunk) => {
      chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
    });
    req.on('end', () => {
      const raw = Buffer.concat(chunks).toString('utf-8').trim();
      if (!raw) return resolve({});
      try {
        resolve(JSON.parse(raw));
      } catch {
        resolve({});
      }
    });
    req.on('error', () => {
      resolve({});
    });
  });
}

const EXTRACTION_INSTRUCTION = `You are an expert AI data extraction assistant for Kevilton Electrical Products (Pvt) Ltd warranty certificate issuance.
Your job is to analyze the provided text, documents, emails, Purchase Orders (POs), Tax Invoices, and attached files to extract warranty customer and order details.

CRITICAL EXTRACTION RULES:
1. SELLER IDENTITY:
   - Kevilton Electrical Products (Pvt) Ltd (and its employees, directors, sales staff, and branch offices) is the SELLER/SUPPLIER/WARRANTOR.
   - NEVER return Kevilton Electrical Products (Pvt) Ltd, Kevilton, or any Kevilton staff/offices as the customer, client, or buyer!
   - The customer is ALWAYS the external client, contractor, developer, or purchasing entity.

2. PRIORITIZE EMAIL SUBJECT & FULL THREAD:
   - Thoroughly inspect the Email Subject line and the entire email thread/body to find the official Company Name and Project Name (e.g. "Prime Grand Residencies", "Grand Horizon Towers", "Hotel RIU Ahungalla", "Apex Construction").
   - If a project name or client company name appears in the subject or message thread, prioritize it for companyName and projectName.

3. MERGING SAME-PO PURCHASE ORDERS & TAX INVOICES:
   - If a Purchase Order (PO) and a Tax Invoice share the same PO number or belong to the same order transaction, MERGE them into ONE single order object containing both poNumber and invoiceNumber.
   - When merging, prefer the Tax Invoice item codes, descriptions, and quantities as final billed items.
   - If there are multiple distinct POs or invoices for separate orders, return each distinct order as a separate object in the "orders" array.

4. EXACT ORDER FIELDS:
   Each object in the "orders" array must contain:
   - customerName: Contact person / recipient name (e.g. "Mr. Sunil Perera") or "" if not found.
   - designation: Job title or designation (e.g. "Project Manager", "Senior Electrical Engineer") or "" if not found.
   - companyName: Company, contractor, or firm name (e.g. "SP Lanka Engineering (Pvt) Ltd") or "" if not found.
   - projectName: Specific project name, building, or site location (e.g. "Prime Grand Residencies - Colombo 07") or "" if not found.
   - customerAddress: Multi-line physical/postal street address of the customer/site. Do NOT repeat company name or include email greeting/closing lines.
   - poNumber: Purchase order number (preserve leading zeros e.g. "0164" or "PO-2024-9981") or "" if not found.
   - invoiceNumber: Invoice or Tax Invoice number (e.g. "26NOV_VAT_9500330288" or "INV-4521") or "" if not found.
   - date: Document/order date in YYYY-MM-DD or DD/MM/YYYY format or "" if not found.
   - items: Array of ordered/invoiced items, each with:
     - itemCode: Specific item or catalog code (e.g. "KEV-SW-101") or "" if not specified.
     - description: Product description or item name (e.g. "1 Gang 1 Way Switch 10A White").
     - qty: Quantity ordered or invoiced (e.g. "50", "100 Nos") or "".

5. STRICT OUTPUT:
   Return strictly valid JSON with no markdown wrapping, matching this exact schema:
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
         "items": [
           {
             "itemCode": "",
             "description": "",
             "qty": ""
           }
         ]
       }
     ]
   }`;

function heuristicExtractFromText(text: string): ParsedOrder {
  const lines = text.split('\n').map((l) => l.trim()).filter(Boolean);
  let poNumber = '';
  let invoiceNumber = '';
  let date = '';
  let customerName = '';
  let designation = '';
  let companyName = '';
  let projectName = '';
  const addressLines: string[] = [];
  const items: ParsedOrderItem[] = [];

  const poMatch = text.match(/(?:P\.?O\.?|Purchase\s*Order)(?:\s*(?:No\.?|Number|\#)?\s*[:.-]?\s*)([A-Za-z0-9\-_/]+)/i);
  if (poMatch) poNumber = poMatch[1].trim();

  const invMatch = text.match(/(?:Tax\s*Invoice|Invoice|Inv\.?)(?:\s*(?:No\.?|Number|\#)?\s*[:.-]?\s*)([A-Za-z0-9\-_/]+)/i);
  if (invMatch) invoiceNumber = invMatch[1].trim();

  const dateMatch = text.match(/\b(\d{4}[-/]\d{1,2}[-/]\d{1,2}|\d{1,2}[/-]\d{1,2}[/-]\d{4})\b/);
  if (dateMatch) date = dateMatch[1].trim();

  for (const line of lines) {
    if (/^(?:Customer|Client|Attn|Attention|Contact|To)\s*[:.-]\s*(.+)/i.test(line)) {
      const match = line.match(/^(?:Customer|Client|Attn|Attention|Contact|To)\s*[:.-]\s*(.+)/i);
      if (match && !customerName) customerName = match[1].trim();
    } else if (/^(?:Designation|Title|Position)\s*[:.-]\s*(.+)/i.test(line)) {
      const match = line.match(/^(?:Designation|Title|Position)\s*[:.-]\s*(.+)/i);
      if (match && !designation) designation = match[1].trim();
    } else if (/^(?:Company|Firm|Contractor|Developer)\s*[:.-]\s*(.+)/i.test(line)) {
      const match = line.match(/^(?:Company|Firm|Contractor|Developer)\s*[:.-]\s*(.+)/i);
      if (match && !companyName) companyName = match[1].trim();
    } else if (/^(?:Project|Site|Location)\s*[:.-]\s*(.+)/i.test(line)) {
      const match = line.match(/^(?:Project|Site|Location)\s*[:.-]\s*(.+)/i);
      if (match && !projectName) projectName = match[1].trim();
    } else if (/^(?:Address)\s*[:.-]\s*(.+)/i.test(line)) {
      const match = line.match(/^(?:Address)\s*[:.-]\s*(.+)/i);
      if (match) addressLines.push(match[1].trim());
    } else if (line.includes('(Pvt) Ltd') || line.includes('Ltd') || line.includes('PLC') || line.includes('Corporation')) {
      if (!companyName && !/kevilton/i.test(line)) {
        companyName = line;
      }
    }
  }

  return {
    customerName,
    designation,
    companyName,
    projectName,
    customerAddress: addressLines.join('\n'),
    poNumber,
    invoiceNumber,
    date,
    items,
  };
}

export default async function handler(req: IncomingMessage, res: ApiResponse) {
  // Handle CORS preflight
  if (req.method === 'OPTIONS') {
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Access-Control-Allow-Methods', 'POST, OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
    return respond(res, 204, null);
  }

  // Only accept POST requests
  if (req.method !== 'POST') {
    return respond(res, 405, { error: 'Method not allowed. Use POST.' });
  }

  // 1. Read process.env.GEMINI_API_KEY
  const apiKey = (process.env.GEMINI_API_KEY || '').trim();

  // 2. Resolve model name: defaults to gemini-2.5-flash
  const model = (process.env.GEMINI_MODEL || 'gemini-2.5-flash').trim();

  try {
    // 3. Parse input body: accepts { text?: string, file?: { name, mimeType, base64 } }
    const body = await parseRequestBody(req);

    // Resolve text input
    let text = typeof body.text === 'string' ? body.text.trim() : '';
    if (!text) {
      const sub = typeof body.subject === 'string' ? body.subject.trim() : '';
      const bText = typeof body.bodyText === 'string' ? body.bodyText.trim() : '';
      if (sub && bText) text = `Subject: ${sub}\n\n${bText}`;
      else if (sub) text = `Subject: ${sub}`;
      else if (bText) text = bText;
    }

    // Resolve file inputs (supporting plain text, PNG/JPEG/WEBP images, and PDF files)
    const files: ParseCustomerFileInput[] = [];

    // Single file input: { file: { name, mimeType, base64 } }
    if (body.file && typeof body.file === 'object' && typeof body.file.base64 === 'string') {
      const f = body.file;
      const mime = (typeof f.mimeType === 'string' && f.mimeType ? f.mimeType.trim() : 'application/pdf').toLowerCase();
      files.push({
        name: typeof f.name === 'string' ? f.name : 'attached_file',
        mimeType: mime,
        base64: f.base64.replace(/^data:[^;]+;base64,/, '').trim(),
      });
    }

    // Multi-file array input: { files: [...] }
    if (Array.isArray(body.files)) {
      for (const f of body.files) {
        if (f && typeof f.base64 === 'string' && f.base64.trim()) {
          const mime = (typeof f.mimeType === 'string' && f.mimeType ? f.mimeType.trim() : 'application/pdf').toLowerCase();
          files.push({
            name: typeof f.name === 'string' ? f.name : 'attached_file',
            mimeType: mime,
            base64: f.base64.replace(/^data:[^;]+;base64,/, '').trim(),
          });
        }
      }
    }

    // Legacy imageBase64 input
    if (body.imageBase64 && typeof body.imageBase64 === 'string') {
      const mime = (typeof body.imageMimeType === 'string' && body.imageMimeType ? body.imageMimeType.trim() : 'image/png').toLowerCase();
      files.push({
        name: 'image.png',
        mimeType: mime,
        base64: body.imageBase64.replace(/^data:[^;]+;base64,/, '').trim(),
      });
    }

    if (!text && files.length === 0) {
      return respond(res, 400, {
        error: 'Please provide text or a file to parse.',
      });
    }

    let rawOrders: unknown[] = [];

    if (apiKey) {
      // 4. Build Gemini request parts
      const parts: Array<{ text?: string; inlineData?: { mimeType: string; data: string } }> = [
        { text: EXTRACTION_INSTRUCTION },
      ];

      if (text) {
        parts.push({
          text: `Input Document / Email Text:\n${text}`,
        });
      }

      for (const file of files) {
        if (file.mimeType.startsWith('text/')) {
          try {
            const decoded = Buffer.from(file.base64, 'base64').toString('utf-8');
            parts.push({
              text: `Attached Text File (${file.name || 'file'}):\n${decoded}`,
            });
            continue;
          } catch {
            // fallback to inlineData
          }
        }

        let mimeType = file.mimeType;
        if (mimeType === 'image/jpg') {
          mimeType = 'image/jpeg';
        }

        parts.push({
          inlineData: {
            mimeType,
            data: file.base64,
          },
        });
      }

      // 5. Call Gemini API via @google/genai SDK
      const ai = new GoogleGenAI({ apiKey });
      const response = await ai.models.generateContent({
        model,
        contents: parts as any,
        config: {
          responseMimeType: 'application/json',
          temperature: 0.1,
        },
      });

      const candidateText = response.text || '';
      if (!candidateText) {
        return respond(res, 500, {
          error: 'No response content returned by Gemini.',
        });
      }

      // 6. Safe JSON parse, stripping markdown fences if present
      let cleanedJsonText = candidateText.trim();
      if (cleanedJsonText.startsWith('```json')) {
        cleanedJsonText = cleanedJsonText.replace(/^```json\s*/, '').replace(/\s*```$/, '');
      } else if (cleanedJsonText.startsWith('```')) {
        cleanedJsonText = cleanedJsonText.replace(/^```\s*/, '').replace(/\s*```$/, '');
      }

      let parsed: Record<string, unknown> = {};
      try {
        parsed = JSON.parse(cleanedJsonText);
      } catch {
        return respond(res, 500, {
          error: 'Failed to parse JSON response from Gemini.',
          raw: candidateText,
        });
      }

      if (Array.isArray(parsed.orders)) {
        rawOrders = parsed.orders;
      } else if (Array.isArray(parsed)) {
        rawOrders = parsed;
      } else if (parsed && typeof parsed === 'object') {
        rawOrders = [parsed];
      }
    } else if (text) {
      // Graceful heuristic text extraction fallback when GEMINI_API_KEY is not configured
      const fallbackOrder = heuristicExtractFromText(text);
      rawOrders = [fallbackOrder];
    } else {
      return respond(res, 500, {
        error: 'GEMINI_API_KEY is not configured for document and image processing',
      });
    }

    const normalizedOrders: ParsedOrder[] = rawOrders.map((rawOrder: any) => {
      const customerName = typeof rawOrder?.customerName === 'string' ? rawOrder.customerName.trim() : '';
      const designation = typeof rawOrder?.designation === 'string' ? rawOrder.designation.trim() : '';
      const companyName = typeof rawOrder?.companyName === 'string' ? rawOrder.companyName.trim() : '';
      const projectName = typeof rawOrder?.projectName === 'string' ? rawOrder.projectName.trim() : '';
      const customerAddress = typeof rawOrder?.customerAddress === 'string'
        ? rawOrder.customerAddress.trim()
        : (typeof rawOrder?.locationAddress === 'string' ? rawOrder.locationAddress.trim() : '');
      const poNumber = typeof rawOrder?.poNumber === 'string' ? rawOrder.poNumber.trim() : '';
      const invoiceNumber = typeof rawOrder?.invoiceNumber === 'string' ? rawOrder.invoiceNumber.trim() : '';
      const date = typeof rawOrder?.date === 'string' ? rawOrder.date.trim() : '';

      const rawItems = Array.isArray(rawOrder?.items) ? rawOrder.items : [];
      const items: ParsedOrderItem[] = rawItems.map((item: any) => ({
        itemCode: typeof item?.itemCode === 'string' ? item.itemCode.trim() : '',
        description: typeof item?.description === 'string' ? item.description.trim() : '',
        qty: typeof item?.qty === 'string' ? item.qty.trim() : (item?.qty != null ? String(item.qty).trim() : ''),
      }));

      return {
        customerName,
        designation,
        companyName,
        projectName,
        customerAddress,
        poNumber,
        invoiceNumber,
        date,
        items,
      };
    });

    // 8. Construct response with orders array and backwards-compatible primary order fields
    const primaryOrder = normalizedOrders[0] || {
      customerName: '',
      designation: '',
      companyName: '',
      projectName: '',
      customerAddress: '',
      poNumber: '',
      invoiceNumber: '',
      date: '',
      items: [],
    };

    const blockLines: string[] = [];
    if (primaryOrder.customerName) blockLines.push(primaryOrder.customerName);
    if (primaryOrder.designation) blockLines.push(primaryOrder.designation);
    if (primaryOrder.companyName) blockLines.push(primaryOrder.companyName);
    if (primaryOrder.projectName) blockLines.push(primaryOrder.projectName);
    if (primaryOrder.customerAddress) {
      const addrLines = primaryOrder.customerAddress
        .split('\n')
        .map((l) => l.trim())
        .filter(Boolean);
      blockLines.push(...addrLines);
    }
    const formattedAddressBlock = blockLines.join('\n');

    const refType: 'PO' | 'Invoice' | '' = primaryOrder.poNumber
      ? 'PO'
      : (primaryOrder.invoiceNumber ? 'Invoice' : '');
    const refNumber = primaryOrder.poNumber || primaryOrder.invoiceNumber || '';

    const responsePayload: ParseCustomerApiResponse = {
      orders: normalizedOrders,
      customerName: primaryOrder.customerName,
      designation: primaryOrder.designation,
      companyName: primaryOrder.companyName,
      projectName: primaryOrder.projectName,
      customerAddress: primaryOrder.customerAddress,
      locationAddress: primaryOrder.customerAddress,
      poNumber: primaryOrder.poNumber,
      invoiceNumber: primaryOrder.invoiceNumber,
      date: primaryOrder.date,
      items: primaryOrder.items,
      refType,
      refNumber,
      formattedAddressBlock,
    };

    return respond(res, 200, responsePayload);
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : 'Unknown error during customer parsing';
    return respond(res, 500, { error: message });
  }
}
