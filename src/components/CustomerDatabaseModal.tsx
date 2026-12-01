import React, { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { CheckSquare, Database, Layers2, RotateCcw, Search, Square, X } from 'lucide-react';
import { CustomerRecord, IndexedCustomerRecord } from '../utils/customerSearch';

interface CustomerDatabaseModalProps {
  isOpen: boolean;
  onClose: () => void;
  customers: IndexedCustomerRecord[];
  onSelectCustomer: (customer: IndexedCustomerRecord) => void;
  onSelectMultipleOrders?: (records: CustomerRecord[]) => void;
  onRefreshDb: () => Promise<void> | void;
  isRefreshingDb: boolean;
}

const MAX_MULTI_SELECT_ORDERS = 20;

export interface DerivedEmailReceivedDate {
  dateLine: string;
  timeLine: string | null;
  searchText: string;
  isNA: boolean;
}

interface FlattenedDatabaseRow {
  rowKey: string;
  row: CustomerRecord;
  parentIndexed: IndexedCustomerRecord;
  orderIndexInGroup: number;
  snoNum: number;
  snoText: string;
  emailReceived: DerivedEmailReceivedDate;
  addressLines: string[];
  formattedItems: string[];
  searchableText: string;
}

const SL_OFFSET_MS = (5 * 60 + 30) * 60 * 1000; // UTC+05:30 Sri Lanka Standard Time

/**
 * Derives web-app-only "Email Received Date" from existing mailGroupId / legacy date fields:
 * - MAIL_YYYYMMDDHHmmss -> parse as UTC, convert to Sri Lanka time (UTC+05:30), 2 lines: YYYY-MM-DD / HH:mm
 * - MANUAL_YYYYMMDDHHmm -> already Sri Lanka time, 2 lines: YYYY-MM-DD / HH:mm
 * - Empty/unparseable -> if `date` exists and both `poNumber` & `invoiceNumber` are empty, show `date`; else `NA`
 */
export function deriveEmailReceivedDate(row: CustomerRecord): DerivedEmailReceivedDate {
  const mg = (row.mailGroupId || '').trim();

  if (mg) {
    // 1. Power Automate UTC timestamp: MAIL_YYYYMMDDHHmmss
    const mailMatch = mg.match(/^MAIL_(\d{4})(\d{2})(\d{2})(\d{2})(\d{2})(\d{2})$/i);
    if (mailMatch) {
      const year = Number(mailMatch[1]);
      const month = Number(mailMatch[2]);
      const day = Number(mailMatch[3]);
      const hour = Number(mailMatch[4]);
      const minute = Number(mailMatch[5]);
      const second = Number(mailMatch[6]);

      const utcMs = Date.UTC(year, month - 1, day, hour, minute, second);
      if (!isNaN(utcMs)) {
        const slDate = new Date(utcMs + SL_OFFSET_MS);
        const slY = String(slDate.getUTCFullYear()).padStart(4, '0');
        const slM = String(slDate.getUTCMonth() + 1).padStart(2, '0');
        const slD = String(slDate.getUTCDate()).padStart(2, '0');
        const slH = String(slDate.getUTCHours()).padStart(2, '0');
        const slMin = String(slDate.getUTCMinutes()).padStart(2, '0');
        const dateLine = `${slY}-${slM}-${slD}`;
        const timeLine = `${slH}:${slMin}`;
        return {
          dateLine,
          timeLine,
          searchText: `${dateLine} ${timeLine}`,
          isNA: false,
        };
      }
    }

    // 2. Manual entry timestamp (already Sri Lanka time): MANUAL_YYYYMMDDHHmm (optional ss)
    const manualMatch = mg.match(/^MANUAL_(\d{4})(\d{2})(\d{2})(\d{2})(\d{2})(?:\d{2})?$/i);
    if (manualMatch) {
      const dateLine = `${manualMatch[1]}-${manualMatch[2]}-${manualMatch[3]}`;
      const timeLine = `${manualMatch[4]}:${manualMatch[5]}`;
      return {
        dateLine,
        timeLine,
        searchText: `${dateLine} ${timeLine}`,
        isNA: false,
      };
    }
  }

  // 3. Fallback for legacy email log rows where mailGroupId is absent/unparseable
  const hasDate = Boolean(row.date?.trim());
  const hasPo = Boolean(row.poNumber?.trim());
  const hasInv = Boolean(row.invoiceNumber?.trim());
  if (hasDate && !hasPo && !hasInv) {
    const fallbackDate = row.date!.trim();
    return {
      dateLine: fallbackDate,
      timeLine: null,
      searchText: fallbackDate,
      isNA: false,
    };
  }

  return {
    dateLine: 'NA',
    timeLine: null,
    searchText: 'na',
    isNA: true,
  };
}

/**
 * Splits Customer Address after every comma so segments stack cleanly line-by-line.
 */
function formatAddressLines(raw: string): string[] {
  const trimmed = raw.trim();
  if (!trimmed) return [];

  const result: string[] = [];
  const existingLines = trimmed.split(/\r?\n/);
  for (const rawLine of existingLines) {
    const segments = rawLine
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);

    segments.forEach((seg, idx) => {
      const isLast = idx === segments.length - 1;
      result.push(isLast ? seg : `${seg},`);
    });
  }
  return result;
}

/**
 * Formats parsed items (or fallback semicolon-delimited text) into concise vertical lines.
 */
function formatItemsLines(row: CustomerRecord): string[] {
  if (!Array.isArray(row.items) || row.items.length === 0) return [];

  const lines: string[] = [];
  for (const item of row.items) {
    const code = (item.itemCode || '').trim();
    const desc = (item.description || '').trim();
    const qty = (item.qty || '').trim();

    if (!code && !desc) continue;

    let label = '';
    if (code && desc) {
      label = desc.toLowerCase().startsWith(code.toLowerCase()) ? desc : `${code} - ${desc}`;
    } else {
      label = desc || code;
    }

    if (qty) {
      label = `${label} (${qty})`;
    }
    lines.push(label);
  }
  return lines;
}

/**
 * Inserts <wbr /> soft break opportunities after _, -, and / so long tokens
 * like "26NOV_VAT_9500330288" wrap cleanly onto 2-3 lines without overflowing X-axis.
 */
function renderSoftBreakText(text: string): React.ReactNode {
  const parts = text.split(/([_\-/])/);
  if (parts.length <= 1) return text;
  return parts.map((part, idx) =>
    part === '_' || part === '-' || part === '/' ? (
      <React.Fragment key={idx}>
        {part}
        <wbr />
      </React.Fragment>
    ) : (
      <React.Fragment key={idx}>{part}</React.Fragment>
    )
  );
}

const NaText: React.FC = () => <span className="text-slate-400 font-normal">NA</span>;

function parseSnoNumeric(sno: string): number {
  const cleaned = sno.replace(/^#/, '').trim();
  const match = cleaned.match(/\d+/);
  return match ? Number(match[0]) : -1;
}

export const CustomerDatabaseModal: React.FC<CustomerDatabaseModalProps> = ({
  isOpen,
  onClose,
  customers,
  onSelectCustomer,
  onSelectMultipleOrders,
  onRefreshDb,
  isRefreshingDb,
}) => {
  const [searchQuery, setSearchQuery] = useState('');
  const [checkedRowKeys, setCheckedRowKeys] = useState<string[]>([]);
  const searchInputRef = useRef<HTMLInputElement>(null);

  // Reset multi-select ticks when modal opens/closes
  useEffect(() => {
    if (!isOpen) {
      setCheckedRowKeys([]);
    }
  }, [isOpen]);

  // Close on Escape and lock page scroll while modal is open
  useEffect(() => {
    if (!isOpen) return;

    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onClose();
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    const focusTimer = requestAnimationFrame(() => {
      searchInputRef.current?.focus();
    });

    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener('keydown', handleKeyDown);
      cancelAnimationFrame(focusTimer);
    };
  }, [isOpen, onClose]);

  // Flatten all grouped customer orders into individual Excel rows sorted newest-first by SNo descending
  const allRows: FlattenedDatabaseRow[] = useMemo(() => {
    const flat: FlattenedDatabaseRow[] = [];
    let globalCounter = 0;

    for (const indexed of customers) {
      const orderList =
        indexed.orders && indexed.orders.length > 0 ? indexed.orders : [indexed.record];

      orderList.forEach((row, orderIdx) => {
        const snoText = (row.sno || '').replace(/^#/, '').trim();
        const snoNum = parseSnoNumeric(snoText);
        const emailReceived = deriveEmailReceivedDate(row);
        const rawAddress = (row.customerAddress || row.locationAddress || '').trim();
        const addressLines = formatAddressLines(rawAddress);
        const formattedItems = formatItemsLines(row);
        const rowKey = `${snoText || 'r'}-${row.poNumber || ''}-${row.invoiceNumber || ''}-${row.mailGroupId || ''}-${globalCounter++}`;

        const searchableText = [
          snoText,
          snoText ? `#${snoText}` : '',
          emailReceived.searchText,
          row.customerName || '',
          row.designation || '',
          row.companyName || '',
          row.projectName || '',
          rawAddress,
          row.poNumber || '',
          row.invoiceNumber || '',
          row.date || '',
          row.emailSubject || '',
          row.mailGroupId || '',
          formattedItems.join(' '),
        ]
          .join(' ')
          .toLowerCase();

        flat.push({
          rowKey,
          row,
          parentIndexed: indexed,
          orderIndexInGroup: orderIdx,
          snoNum,
          snoText,
          emailReceived,
          addressLines,
          formattedItems,
          searchableText,
        });
      });
    }

    // Sort newest-first by SNo descending
    flat.sort((a, b) => {
      if (a.snoNum !== b.snoNum) {
        return b.snoNum - a.snoNum;
      }
      return b.snoText.localeCompare(a.snoText, undefined, { numeric: true });
    });

    return flat;
  }, [customers]);

  // Quick filter across all columns
  const filteredRows = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return allRows;
    const tokens = q.split(/\s+/).filter(Boolean);
    return allRows.filter((item) => tokens.every((tok) => item.searchableText.includes(tok)));
  }, [allRows, searchQuery]);

  if (!isOpen || typeof document === 'undefined') {
    return null;
  }

  const handleRowClick = (entry: FlattenedDatabaseRow) => {
    const { parentIndexed, orderIndexInGroup, row } = entry;
    // Preserve exact multi-order group while making the clicked row the primary selected order
    const targetIndexed: IndexedCustomerRecord =
      orderIndexInGroup === 0
        ? parentIndexed
        : {
            ...parentIndexed,
            record: row,
            orders: [
              row,
              ...parentIndexed.orders.filter((_, idx) => idx !== orderIndexInGroup),
            ],
          };

    onSelectCustomer(targetIndexed);
    onClose();
  };

  const handleToggleRowCheckbox = (e: React.MouseEvent, rowKey: string) => {
    e.stopPropagation();
    setCheckedRowKeys((prev) => {
      if (prev.includes(rowKey)) {
        return prev.filter((k) => k !== rowKey);
      }
      if (prev.length >= MAX_MULTI_SELECT_ORDERS) {
        return prev;
      }
      return [...prev, rowKey];
    });
  };

  const handleLoadCheckedOrders = () => {
    if (checkedRowKeys.length === 0) return;
    const keySet = new Set(checkedRowKeys);
    const selectedEntries = allRows.filter((r) => keySet.has(r.rowKey));
    if (selectedEntries.length === 0) return;

    if (onSelectMultipleOrders) {
      onSelectMultipleOrders(selectedEntries.map((e) => e.row));
    } else {
      handleRowClick(selectedEntries[0]);
      return;
    }
    setCheckedRowKeys([]);
    onClose();
  };

  return createPortal(
    <div
      className="fixed inset-0 z-50 bg-slate-900/55 backdrop-blur-[2px] flex items-center justify-center p-2 sm:p-4 animate-fadeIn"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-labelledby="customer-database-modal-title"
    >
      <div
        className="w-[96vw] max-w-[1650px] h-[88vh] bg-white rounded-2xl shadow-2xl border border-slate-200 flex flex-col overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Sticky Modal Header */}
        <div className="shrink-0 bg-slate-50 border-b border-slate-200 px-4 sm:px-5 py-3.5 flex flex-col md:flex-row md:items-center justify-between gap-3">
          <div className="flex items-start sm:items-center gap-3 min-w-0">
            <div className="w-9 h-9 rounded-xl bg-blue-100/80 text-blue-700 flex items-center justify-center shrink-0">
              <Database className="w-4.5 h-4.5" />
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-2 flex-wrap">
                <h3
                  id="customer-database-modal-title"
                  className="text-base font-extrabold text-[#0D2447] tracking-tight"
                >
                  Customer Database
                </h3>
                <span className="px-2 py-0.5 rounded-md text-[11px] font-bold bg-blue-50 text-blue-700 border border-blue-200/80 tabular-nums">
                  {searchQuery.trim()
                    ? `${filteredRows.length} of ${allRows.length}`
                    : `${allRows.length} ${allRows.length === 1 ? 'record' : 'records'}`}
                </span>
              </div>
              <p className="text-xs text-slate-500 mt-0.5">
                Click any row to load that customer into the letter form, or tick checkboxes to combine multiple orders
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 flex-wrap sm:flex-nowrap shrink-0">
            {/* Quick Search / Filter Box */}
            <div className="relative flex-1 sm:flex-initial sm:w-72 md:w-80">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                ref={searchInputRef}
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Filter by SNo, name, company, PO, invoice, items..."
                className="w-full pl-8.5 pr-8 py-1.5 text-xs text-slate-800 bg-white border border-slate-200 rounded-xl focus:outline-none focus:border-blue-500 focus:ring-2 focus:ring-blue-500/20 placeholder:text-slate-400 transition-all"
              />
              {searchQuery && (
                <button
                  type="button"
                  onClick={() => setSearchQuery('')}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 cursor-pointer"
                  aria-label="Clear search filter"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              )}
            </div>

            {/* Refresh DB Button */}
            <button
              type="button"
              onClick={onRefreshDb}
              disabled={isRefreshingDb}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-slate-700 bg-white hover:bg-slate-100 border border-slate-200 rounded-xl transition-colors cursor-pointer disabled:opacity-50 shrink-0"
              title="Reload latest records from Customer Excel database"
            >
              <RotateCcw
                className={`w-3.5 h-3.5 text-slate-600 ${isRefreshingDb ? 'animate-spin' : ''}`}
              />
              <span>{isRefreshingDb ? 'Refreshing...' : 'Refresh DB'}</span>
            </button>

            {/* Close X Button */}
            <button
              type="button"
              onClick={onClose}
              className="p-1.5 text-slate-500 hover:text-slate-800 hover:bg-slate-200/70 rounded-xl transition-colors cursor-pointer shrink-0"
              aria-label="Close Customer Database"
              title="Close (Esc)"
            >
              <X className="w-4.5 h-4.5" />
            </button>
          </div>
        </div>

        {/* Y-Axis Scrollable Table Container (X-Axis Fitted on Laptop/Desktop) */}
        <div className="flex-1 overflow-y-auto overflow-x-auto lg:overflow-x-hidden bg-white">
          {filteredRows.length === 0 ? (
            <div className="h-full flex flex-col items-center justify-center text-center p-8 text-slate-500">
              <Database className="w-10 h-10 text-slate-300 mb-3" />
              <p className="text-sm font-semibold text-slate-700">
                {allRows.length === 0
                  ? 'No customer records loaded yet.'
                  : 'No matching customer records found.'}
              </p>
              <p className="text-xs text-slate-500 mt-1">
                {allRows.length === 0
                  ? 'Click Refresh DB to load records from the customer sheet.'
                  : 'Try clearing or adjusting your search filter.'}
              </p>
            </div>
          ) : (
            <table className="table-fixed w-full min-w-[1050px] lg:min-w-0 border-collapse text-[11.5px] leading-snug text-slate-800">
              <colgroup>
                <col style={{ width: '2.5%' }} />
                <col style={{ width: '3.5%' }} />
                <col style={{ width: '7.5%' }} />
                <col style={{ width: '7.5%' }} />
                <col style={{ width: '6.5%' }} />
                <col style={{ width: '9.5%' }} />
                <col style={{ width: '9%' }} />
                <col style={{ width: '11%' }} />
                <col style={{ width: '5.5%' }} />
                <col style={{ width: '8.5%' }} />
                <col style={{ width: '6%' }} />
                <col style={{ width: '9%' }} />
                <col style={{ width: '14%' }} />
              </colgroup>

              <thead className="sticky top-0 z-10 bg-slate-100/95 backdrop-blur-xs text-[11px] font-bold text-slate-700 uppercase tracking-tight border-b border-slate-200 shadow-2xs">
                <tr>
                  <th
                    className="px-1.5 py-2.5 text-center align-top border-r border-slate-200/70"
                    title="Select multiple rows to combine into one letter (max 20)"
                  >
                    <span className="sr-only">Select</span>
                  </th>
                  <th className="px-2 py-2.5 text-left align-top border-r border-slate-200/70">
                    SNo
                  </th>
                  <th className="px-2 py-2.5 text-left align-top border-r border-slate-200/70">
                    Email Received Date
                  </th>
                  <th className="px-2 py-2.5 text-left align-top border-r border-slate-200/70">
                    Customer Name
                  </th>
                  <th className="px-2 py-2.5 text-left align-top border-r border-slate-200/70">
                    Designation
                  </th>
                  <th className="px-2 py-2.5 text-left align-top border-r border-slate-200/70">
                    Company Name
                  </th>
                  <th className="px-2 py-2.5 text-left align-top border-r border-slate-200/70">
                    Project Name
                  </th>
                  <th className="px-2 py-2.5 text-left align-top border-r border-slate-200/70">
                    Customer Address
                  </th>
                  <th className="px-2 py-2.5 text-left align-top border-r border-slate-200/70">
                    PO No.
                  </th>
                  <th className="px-2 py-2.5 text-left align-top border-r border-slate-200/70">
                    Invoice No.
                  </th>
                  <th className="px-2 py-2.5 text-left align-top border-r border-slate-200/70">
                    Date
                  </th>
                  <th className="px-2 py-2.5 text-left align-top border-r border-slate-200/70">
                    Email Subject
                  </th>
                  <th className="px-2 py-2.5 text-left align-top">Items</th>
                </tr>
              </thead>

              <tbody className="divide-y divide-slate-200/80">
                {filteredRows.map((entry, idx) => {
                  const { row, emailReceived, addressLines, formattedItems, snoText } = entry;
                  const customerName = row.customerName?.trim() || '';
                  const designation = row.designation?.trim() || '';
                  const companyName = row.companyName?.trim() || '';
                  const projectName = row.projectName?.trim() || '';
                  const poNumber = row.poNumber?.trim() || '';
                  const invoiceNumber = row.invoiceNumber?.trim() || '';
                  const dateVal = row.date?.trim() || '';
                  const emailSubject = row.emailSubject?.trim() || '';
                  const mailGroupTooltip = row.mailGroupId?.trim()
                    ? `Mail Group ID: ${row.mailGroupId.trim()}`
                    : 'Mail Group ID: NA';
                  const isChecked = checkedRowKeys.includes(entry.rowKey);
                  const isAtLimit = !isChecked && checkedRowKeys.length >= MAX_MULTI_SELECT_ORDERS;

                  return (
                    <tr
                      key={entry.rowKey}
                      onClick={() => handleRowClick(entry)}
                      className={`cursor-pointer transition-colors group ${
                        isChecked
                          ? 'bg-blue-50/90 hover:bg-blue-100/70'
                          : 'even:bg-slate-50/45 hover:bg-blue-50/80'
                      }`}
                    >
                      {/* 0. Multi-select Checkbox */}
                      <td
                        onClick={(e) => handleToggleRowCheckbox(e, entry.rowKey)}
                        className={`px-1.5 py-2 align-top text-center border-r border-slate-100 ${
                          isAtLimit ? 'opacity-40 cursor-not-allowed' : 'cursor-pointer'
                        }`}
                        title={
                          isAtLimit
                            ? `Maximum ${MAX_MULTI_SELECT_ORDERS} orders can be combined`
                            : isChecked
                            ? 'Uncheck order'
                            : 'Check order to include in Combined Letter'
                        }
                      >
                        <span className="inline-flex items-center justify-center pt-0.5">
                          {isChecked ? (
                            <CheckSquare className="w-3.5 h-3.5 text-blue-600" />
                          ) : (
                            <Square className="w-3.5 h-3.5 text-slate-400 group-hover:text-blue-500" />
                          )}
                        </span>
                      </td>

                      {/* 1. SNo */}
                      <td className="px-2 py-2 align-top whitespace-normal break-words font-bold text-slate-700 border-r border-slate-100 tabular-nums">
                        {snoText ? snoText : <NaText />}
                      </td>

                      {/* 2. Email Received Date (2 compact lines + hover tooltip for Mail Group ID) */}
                      <td
                        className="px-2 py-2 align-top whitespace-normal break-words border-r border-slate-100 tabular-nums"
                        title={mailGroupTooltip}
                      >
                        {emailReceived.isNA ? (
                          <NaText />
                        ) : (
                          <div className="leading-tight">
                            <div className="font-medium text-slate-800">
                              {emailReceived.dateLine}
                            </div>
                            {emailReceived.timeLine && (
                              <div className="text-[11px] text-slate-500 mt-0.5">
                                {emailReceived.timeLine}
                              </div>
                            )}
                          </div>
                        )}
                      </td>

                      {/* 3. Customer Name */}
                      <td className="px-2 py-2 align-top whitespace-normal break-words border-r border-slate-100">
                        {customerName ? (
                          <span className="font-medium text-slate-900">
                            {renderSoftBreakText(customerName)}
                          </span>
                        ) : (
                          <NaText />
                        )}
                      </td>

                      {/* 4. Designation */}
                      <td className="px-2 py-2 align-top whitespace-normal break-words border-r border-slate-100">
                        {designation ? renderSoftBreakText(designation) : <NaText />}
                      </td>

                      {/* 5. Company Name */}
                      <td className="px-2 py-2 align-top whitespace-normal break-words border-r border-slate-100">
                        {companyName ? (
                          <span className="font-semibold text-slate-900 group-hover:text-blue-900">
                            {renderSoftBreakText(companyName)}
                          </span>
                        ) : (
                          <NaText />
                        )}
                      </td>

                      {/* 6. Project Name */}
                      <td className="px-2 py-2 align-top whitespace-normal break-words border-r border-slate-100">
                        {projectName ? renderSoftBreakText(projectName) : <NaText />}
                      </td>

                      {/* 7. Customer Address (comma-split line-by-line) */}
                      <td className="px-2 py-2 align-top whitespace-normal break-words border-r border-slate-100">
                        {addressLines.length > 0 ? (
                          <div className="space-y-0.5 leading-tight text-slate-700">
                            {addressLines.map((line, lIdx) => (
                              <div key={lIdx}>{renderSoftBreakText(line)}</div>
                            ))}
                          </div>
                        ) : (
                          <NaText />
                        )}
                      </td>

                      {/* 8. PO No. */}
                      <td className="px-2 py-2 align-top whitespace-normal break-words border-r border-slate-100 font-medium text-slate-800">
                        {poNumber ? renderSoftBreakText(poNumber) : <NaText />}
                      </td>

                      {/* 9. Invoice No. (soft breaks after _, -, /) */}
                      <td className="px-2 py-2 align-top whitespace-normal break-words border-r border-slate-100 font-medium text-slate-800">
                        {invoiceNumber ? renderSoftBreakText(invoiceNumber) : <NaText />}
                      </td>

                      {/* 10. Date */}
                      <td className="px-2 py-2 align-top whitespace-normal break-words border-r border-slate-100 tabular-nums text-slate-700">
                        {dateVal ? renderSoftBreakText(dateVal) : <NaText />}
                      </td>

                      {/* 11. Email Subject */}
                      <td className="px-2 py-2 align-top whitespace-normal break-words border-r border-slate-100 text-slate-700">
                        {emailSubject ? renderSoftBreakText(emailSubject) : <NaText />}
                      </td>

                      {/* 12. Items (stacked vertically line-by-line) */}
                      <td className="px-2 py-2 align-top whitespace-normal break-words text-slate-700">
                        {formattedItems.length > 0 ? (
                          <ul className="space-y-1 leading-tight">
                            {formattedItems.map((itLine, iIdx) => (
                              <li
                                key={iIdx}
                                className="pl-2 relative before:content-['•'] before:absolute before:left-0 before:text-blue-500/80"
                              >
                                {renderSoftBreakText(itLine)}
                              </li>
                            ))}
                          </ul>
                        ) : (
                          <NaText />
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          )}
        </div>

        {/* Sticky Footer Action Bar when 1+ rows are checked */}
        {checkedRowKeys.length > 0 && (
          <div className="shrink-0 bg-blue-50/95 border-t border-blue-200 px-4 sm:px-5 py-3 flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2.5 text-xs">
              <span className="inline-flex items-center gap-1.5 font-bold text-blue-900">
                <Layers2 className="w-4 h-4 text-blue-600 shrink-0" />
                {checkedRowKeys.length}{' '}
                {checkedRowKeys.length === 1 ? 'order' : 'orders'} selected
                {checkedRowKeys.length >= MAX_MULTI_SELECT_ORDERS && (
                  <span className="text-[11px] font-semibold text-amber-700 bg-amber-100/80 px-2 py-0.5 rounded-md ml-1">
                    Max {MAX_MULTI_SELECT_ORDERS} reached
                  </span>
                )}
              </span>
              <button
                type="button"
                onClick={() => setCheckedRowKeys([])}
                className="text-xs font-semibold text-slate-600 hover:text-slate-900 underline underline-offset-2 cursor-pointer"
              >
                Clear selection
              </button>
            </div>

            <button
              type="button"
              onClick={handleLoadCheckedOrders}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-bold text-white bg-blue-600 hover:bg-blue-700 rounded-xl shadow-sm transition-colors cursor-pointer"
            >
              <Layers2 className="w-3.5 h-3.5" />
              <span>Load Selected Orders ({checkedRowKeys.length})</span>
            </button>
          </div>
        )}
      </div>
    </div>,
    document.body
  );
};
