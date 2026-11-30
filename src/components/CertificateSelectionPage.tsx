import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  Check,
  CheckCircle2,
  Download,
  FileText,
  Move,
  Pencil,
  Plus,
  Printer,
  RotateCcw,
  Trash2,
} from 'lucide-react';
import {
  LetterSegmentId,
  LetterWordingOverrides,
  ProductItemRow,
  SegmentOffset,
  WarrantyFormData,
} from '../types';
import {
  formatProductDescription,
  getProductBrandSubject,
  getWarrantyRows,
} from '../utils/cleanPdfGenerator';
import {
  KEVILTON_COMPANY_NAME,
  hasCustomWording,
  parseEditedDateToIso,
  resolveLetterContent,
  splitStyledSpans,
} from '../utils/letterContent';
import {
  A4PageEntry,
  A4PagePlan,
  A4_MARGIN_PX,
  A4_PX_HEIGHT,
  A4_PX_WIDTH,
  A4_USABLE_HEIGHT_PX,
  MeasuredBlock,
  SEGMENT_LABELS,
  buildDefaultSinglePagePlan,
  computeA4Pages,
} from '../utils/a4Pagination';
import { InlineEditableText } from './InlineEditableText';
import { InlineProductAutocomplete } from './InlineProductAutocomplete';
import { SelectableSegment } from './SelectableSegment';
import { CatalogItem, CatalogMatch } from '../utils/warrantyRules';
import { IndexedCatalogItem, getCachedCatalog, loadCatalogItems } from '../utils/catalogSearch';

interface CertificateSelectionPageProps {
  formData: WarrantyFormData;
  onChangeFormData: (newData: Partial<WarrantyFormData>) => void;
  onBack: () => void;
  onDownloadPdf: (paginationPlan?: A4PagePlan[]) => void;
  onDownloadDocx: () => void;
  isGenerating: boolean;
  isGeneratingDocx?: boolean;
}

const ZERO_OFFSET: SegmentOffset = { x: 0, y: 0 };

function renderRichText(text: string, boldTerms: string[]): React.ReactNode {
  const spans = splitStyledSpans(text, boldTerms);
  return spans.map((span, idx) =>
    span.bold ? (
      <strong key={idx} className="font-bold">
        {span.text}
      </strong>
    ) : (
      <React.Fragment key={idx}>{span.text}</React.Fragment>
    )
  );
}

export const CertificateSelectionPage: React.FC<CertificateSelectionPageProps> = ({
  formData,
  onChangeFormData,
  onBack,
  onDownloadPdf,
  onDownloadDocx,
  isGenerating,
  isGeneratingDocx = false,
}) => {
  const [isEditMode, setIsEditMode] = useState(false);
  const [isPrinting, setIsPrinting] = useState(false);
  const [selectedSegmentId, setSelectedSegmentId] = useState<LetterSegmentId | null>(null);
  const [editingSegmentId, setEditingSegmentId] = useState<LetterSegmentId | null>(null);
  const [catalog, setCatalog] = useState<IndexedCatalogItem[]>(() => getCachedCatalog());

  const previewStageRef = useRef<HTMLDivElement>(null);
  const measureContainerRef = useRef<HTMLDivElement>(null);
  const [sheetScale, setSheetScale] = useState(1);

  // Keep latest offsets and callback in refs for crisp Arrow-key repeat nudging
  const segmentOffsetsRef = useRef(formData.segmentOffsets);
  segmentOffsetsRef.current = formData.segmentOffsets;
  const onChangeFormDataRef = useRef(onChangeFormData);
  onChangeFormDataRef.current = onChangeFormData;

  // Share the cached /data/items.json catalog for inline table autocomplete
  useEffect(() => {
    let active = true;
    loadCatalogItems().then((items) => {
      if (active) {
        setCatalog(items);
      }
    });
    return () => {
      active = false;
    };
  }, []);

  // Temporarily exit visual selection/edit chrome during native browser Print (including Ctrl+P)
  useEffect(() => {
    const handleBeforePrint = () => {
      if (document.activeElement instanceof HTMLElement) {
        document.activeElement.blur();
      }
      setIsPrinting(true);
    };
    const handleAfterPrint = () => {
      setIsPrinting(false);
    };

    window.addEventListener('beforeprint', handleBeforePrint);
    window.addEventListener('afterprint', handleAfterPrint);
    return () => {
      window.removeEventListener('beforeprint', handleBeforePrint);
      window.removeEventListener('afterprint', handleAfterPrint);
    };
  }, []);

  // Scale the fixed 794px x 1123px A4 sheet cleanly to fit narrow preview panes
  useLayoutEffect(() => {
    const el = previewStageRef.current;
    if (!el) return;

    const updateScale = () => {
      const availableWidth = el.clientWidth;
      if (availableWidth <= 0) return;
      const nextScale = Math.min(1, Math.max(0.32, availableWidth / A4_PX_WIDTH));
      setSheetScale((prev) => (Math.abs(prev - nextScale) < 0.002 ? prev : nextScale));
    };

    updateScale();

    if (typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(updateScale);
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  const effectiveEditMode = isEditMode && !isPrinting;
  const rows = useMemo(() => getWarrantyRows(formData), [formData]);
  const brandSubject = useMemo(() => getProductBrandSubject(rows), [rows]);
  const content = useMemo(
    () => resolveLetterContent(formData, rows, brandSubject),
    [formData, rows, brandSubject]
  );
  const wordingModified = hasCustomWording(formData.wordingOverrides);

  // Editable raw items synced directly to formData.items
  const editableItems: ProductItemRow[] = useMemo(
    () =>
      formData.items && formData.items.length > 0
        ? formData.items
        : rows.map((r) => ({
            description: r.description,
            productBrand: r.productBrand || '',
            warrantyPeriod: r.warrantyPeriod,
          })),
    [formData.items, rows]
  );

  const hasMovedSegments = useMemo(() => {
    const offsets = formData.segmentOffsets;
    if (!offsets) return false;
    return Object.values(offsets).some((off) => off && (off.x !== 0 || off.y !== 0));
  }, [formData.segmentOffsets]);

  const showNoteBlock =
    content.hasNote ||
    ((effectiveEditMode || editingSegmentId === 'warrantyNote') &&
      formData.noteOption === 'withNote');

  const [pages, setPages] = useState<A4PagePlan[]>(() =>
    buildDefaultSinglePagePlan(
      content.isPoCertificate,
      Boolean(content.introParagraph1.trim()),
      Boolean(content.isPoCertificate && content.introParagraph2.trim()),
      Boolean(content.isPoCertificate && content.itemsHeader.trim()),
      rows.length,
      showNoteBlock,
      content.bodyParagraphs.length
    )
  );

  const lastPagesJsonRef = useRef<string>('');

  // Measure actual rendered A4 segment and table-row heights and compute exact A4 pages
  const recalculatePages = useCallback(() => {
    const container = measureContainerRef.current;
    if (!container) return;

    const measureSegmentHeight = (id: LetterSegmentId): number => {
      const node = container.querySelector<HTMLElement>(`[data-measure-segment="${id}"]`);
      if (!node) return 0;
      return Math.ceil(node.getBoundingClientRect().height);
    };

    const blocks: MeasuredBlock[] = [];

    blocks.push({ kind: 'segment', id: 'date', height: measureSegmentHeight('date') });
    blocks.push({
      kind: 'segment',
      id: 'recipientAddress',
      height: measureSegmentHeight('recipientAddress'),
    });

    if (content.isPoCertificate) {
      blocks.push({ kind: 'segment', id: 'subject', height: measureSegmentHeight('subject') });
      blocks.push({
        kind: 'segment',
        id: 'salutation',
        height: measureSegmentHeight('salutation'),
      });
      if (effectiveEditMode || editingSegmentId === 'introParagraph1' || content.introParagraph1.trim()) {
        blocks.push({
          kind: 'segment',
          id: 'introParagraph1',
          height: measureSegmentHeight('introParagraph1'),
        });
      }
      if (effectiveEditMode || editingSegmentId === 'introParagraph2' || content.introParagraph2.trim()) {
        blocks.push({
          kind: 'segment',
          id: 'introParagraph2',
          height: measureSegmentHeight('introParagraph2'),
        });
      }
      if (effectiveEditMode || editingSegmentId === 'itemsHeader' || content.itemsHeader.trim()) {
        blocks.push({
          kind: 'segment',
          id: 'itemsHeader',
          height: measureSegmentHeight('itemsHeader'),
          keepWithNext: true,
        });
      }
    } else {
      blocks.push({
        kind: 'segment',
        id: 'salutation',
        height: measureSegmentHeight('salutation'),
      });
      blocks.push({ kind: 'segment', id: 'subject', height: measureSegmentHeight('subject') });
      if (effectiveEditMode || editingSegmentId === 'introParagraph1' || content.introParagraph1.trim()) {
        blocks.push({
          kind: 'segment',
          id: 'introParagraph1',
          height: measureSegmentHeight('introParagraph1'),
        });
      }
    }

    // Measure Items Table header and individual rows
    const theadEl = container.querySelector<HTMLElement>('[data-measure-table-head]');
    const rowEls = Array.from(
      container.querySelectorAll<HTMLElement>('[data-measure-table-row]')
    );
    const headerHeight = theadEl ? Math.ceil(theadEl.getBoundingClientRect().height) : 34;
    const rowHeights = rowEls.map((el) => Math.max(24, Math.ceil(el.getBoundingClientRect().height)));

    if (rowHeights.length > 0) {
      blocks.push({
        kind: 'itemsTable',
        id: 'itemsTable',
        headerHeight,
        rowHeights,
        wrapperVerticalOverhead: 16, // my-2 (8px top + 8px bottom)
      });
    }

    if (showNoteBlock) {
      const noteH = measureSegmentHeight('warrantyNote');
      if (noteH > 0) {
        blocks.push({ kind: 'segment', id: 'warrantyNote', height: noteH });
      }
    }

    // Measure individual Warranty Terms paragraphs so no single paragraph is ever cut in half
    const termEls = Array.from(container.querySelectorAll<HTMLElement>('[data-measure-term-p]'));
    const paragraphHeights = termEls.map((el) => Math.ceil(el.getBoundingClientRect().height));
    if (paragraphHeights.length > 0) {
      blocks.push({
        kind: 'warrantyTerms',
        id: 'warrantyTerms',
        paragraphHeights,
        paragraphGap: 8, // space-y-2
      });
    }

    // Keep Closing & Signature completely together as one atomic block
    blocks.push({
      kind: 'segment',
      id: 'closingSignature',
      height: measureSegmentHeight('closingSignature'),
    });

    const computed = computeA4Pages(blocks, A4_USABLE_HEIGHT_PX, 16);
    const serialized = JSON.stringify(computed);
    if (serialized !== lastPagesJsonRef.current) {
      lastPagesJsonRef.current = serialized;
      setPages(computed);
    }
  }, [content, effectiveEditMode, editingSegmentId, showNoteBlock]);

  useLayoutEffect(() => {
    recalculatePages();
  }, [recalculatePages, rows, editableItems]);

  useEffect(() => {
    if (typeof document === 'undefined' || !document.fonts?.ready) return;
    let active = true;
    document.fonts.ready.then(() => {
      if (active) recalculatePages();
    });
    return () => {
      active = false;
    };
  }, [recalculatePages]);

  const blurActiveElement = useCallback(() => {
    if (document.activeElement instanceof HTMLElement) {
      document.activeElement.blur();
    }
  }, []);

  // Keyboard listener: Arrow-key nudging when a segment is selected & NOT editing text, Escape to exit/deselect
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (isPrinting) return;

      const activeEl = document.activeElement as HTMLElement | null;
      const isTextInputFocused = Boolean(
        activeEl &&
          (activeEl.tagName === 'INPUT' ||
            activeEl.tagName === 'TEXTAREA' ||
            activeEl.tagName === 'SELECT' ||
            activeEl.isContentEditable)
      );

      if (e.key === 'Escape') {
        if (e.defaultPrevented) return;
        if (isTextInputFocused || editingSegmentId) {
          blurActiveElement();
          setEditingSegmentId(null);
        } else if (selectedSegmentId) {
          setSelectedSegmentId(null);
        }
        return;
      }

      if (
        e.key !== 'ArrowUp' &&
        e.key !== 'ArrowDown' &&
        e.key !== 'ArrowLeft' &&
        e.key !== 'ArrowRight'
      ) {
        return;
      }

      // Never hijack Arrow keys while actively editing text
      if (!selectedSegmentId || isTextInputFocused || editingSegmentId === selectedSegmentId) {
        return;
      }

      e.preventDefault();
      const step = e.shiftKey ? 10 : 2;
      const dx = e.key === 'ArrowLeft' ? -step : e.key === 'ArrowRight' ? step : 0;
      const dy = e.key === 'ArrowUp' ? -step : e.key === 'ArrowDown' ? step : 0;

      const currentOffsets = segmentOffsetsRef.current || {};
      const current = currentOffsets[selectedSegmentId] || ZERO_OFFSET;
      const nextOffset: SegmentOffset = {
        x: current.x + dx,
        y: current.y + dy,
      };

      const updatedOffsets: Partial<Record<LetterSegmentId, SegmentOffset>> = {
        ...currentOffsets,
        [selectedSegmentId]: nextOffset,
      };

      if (nextOffset.x === 0 && nextOffset.y === 0) {
        delete updatedOffsets[selectedSegmentId];
      }

      segmentOffsetsRef.current = updatedOffsets;
      onChangeFormDataRef.current({
        segmentOffsets: Object.keys(updatedOffsets).length > 0 ? updatedOffsets : undefined,
      });
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [blurActiveElement, editingSegmentId, isPrinting, selectedSegmentId]);

  const handleSelectSegment = useCallback(
    (id: LetterSegmentId) => {
      setSelectedSegmentId(id);
      if (editingSegmentId && editingSegmentId !== id) {
        blurActiveElement();
        setEditingSegmentId(null);
      }
    },
    [blurActiveElement, editingSegmentId]
  );

  const handleEnterSegmentTextEdit = useCallback((id: LetterSegmentId) => {
    setSelectedSegmentId(id);
    setEditingSegmentId(id);
  }, []);

  const handleExitSegmentTextEdit = useCallback(() => {
    blurActiveElement();
    setEditingSegmentId(null);
    if (isEditMode) {
      setIsEditMode(false);
    }
  }, [blurActiveElement, isEditMode]);

  const handleResetSegmentOffset = useCallback((id: LetterSegmentId) => {
    const currentOffsets = { ...(segmentOffsetsRef.current || {}) };
    delete currentOffsets[id];
    const next = Object.keys(currentOffsets).length > 0 ? currentOffsets : undefined;
    segmentOffsetsRef.current = next;
    onChangeFormDataRef.current({ segmentOffsets: next });
  }, []);

  const handleResetAllPositions = () => {
    segmentOffsetsRef.current = undefined;
    onChangeFormData({ segmentOffsets: undefined });
  };

  const handleClearSelection = () => {
    if (selectedSegmentId || editingSegmentId) {
      blurActiveElement();
      setSelectedSegmentId(null);
      setEditingSegmentId(null);
    }
  };

  const isSegmentEditingText = (id: LetterSegmentId): boolean =>
    !isPrinting && (effectiveEditMode || editingSegmentId === id);

  const getSegmentOffset = (id: LetterSegmentId): SegmentOffset =>
    formData.segmentOffsets?.[id] || ZERO_OFFSET;

  const updateWordingOverride = <K extends keyof LetterWordingOverrides>(
    key: K,
    value: LetterWordingOverrides[K]
  ) => {
    onChangeFormData({
      wordingOverrides: {
        ...formData.wordingOverrides,
        [key]: value,
      },
    });
  };

  const updateBodyParagraph = (idx: number, value: string) => {
    const nextParagraphs = [...content.bodyParagraphs];
    nextParagraphs[idx] = value;
    updateWordingOverride('bodyParagraphs', nextParagraphs);
  };

  const handleResetWording = () => {
    const preservedDateDisplay = formData.wordingOverrides?.dateDisplay;
    onChangeFormData({
      wordingOverrides:
        preservedDateDisplay !== undefined ? { dateDisplay: preservedDateDisplay } : undefined,
    });
  };

  const handleDateChange = (nextText: string) => {
    const parsedIso = parseEditedDateToIso(nextText);
    const nextOverrides: LetterWordingOverrides = {
      ...formData.wordingOverrides,
      dateDisplay: nextText,
    };

    if (parsedIso) {
      onChangeFormData({
        date: parsedIso,
        wordingOverrides: nextOverrides,
      });
    } else {
      onChangeFormData({
        wordingOverrides: nextOverrides,
      });
    }
  };

  const handleDateBlur = () => {
    const currentDisplay = formData.wordingOverrides?.dateDisplay;
    if (currentDisplay === undefined) return;
    const parsedIso = parseEditedDateToIso(currentDisplay);
    if (parsedIso) {
      const rest: LetterWordingOverrides = { ...formData.wordingOverrides };
      delete rest.dateDisplay;
      onChangeFormData({
        date: parsedIso,
        wordingOverrides: Object.keys(rest).length > 0 ? rest : undefined,
      });
    }
  };

  const handleItemCellChange = (
    rowIndex: number,
    field: 'description' | 'productBrand' | 'warrantyPeriod',
    value: string
  ) => {
    const updated = editableItems.map((item, idx) => {
      if (idx !== rowIndex) return item;
      if (field === 'description') {
        return {
          ...item,
          itemCode: undefined,
          productType: undefined,
          description: value,
        };
      }
      return {
        ...item,
        [field]: value,
      };
    });
    onChangeFormData({ items: updated });
  };

  const handleSelectPreviewCatalogItem = (
    rowIndex: number,
    catalogItem: CatalogItem,
    match: CatalogMatch
  ) => {
    const updated = editableItems.map((item, idx) => {
      if (idx !== rowIndex) return item;
      return {
        ...item,
        itemCode: undefined,
        productType: undefined,
        description:
          catalogItem.itemCode && catalogItem.itemName
            ? `${catalogItem.itemCode} - ${catalogItem.itemName}`
            : catalogItem.itemName || catalogItem.itemCode,
        productBrand: match.productBrand,
        warrantyPeriod: match.warrantyPeriod,
      };
    });
    onChangeFormData({ items: updated });
  };

  const handleAddPreviewRow = () => {
    onChangeFormData({
      items: [...editableItems, { description: '', productBrand: '', warrantyPeriod: '' }],
    });
  };

  const handleRemovePreviewRow = (rowIndex: number) => {
    if (editableItems.length <= 1) return;
    onChangeFormData({
      items: editableItems.filter((_, idx) => idx !== rowIndex),
    });
  };

  const handlePrint = () => {
    blurActiveElement();
    setSelectedSegmentId(null);
    setEditingSegmentId(null);
    setIsPrinting(true);
    requestAnimationFrame(() => {
      requestAnimationFrame(() => {
        window.print();
        setIsPrinting(false);
      });
    });
  };

  const handleCleanDownloadPdf = () => {
    blurActiveElement();
    onDownloadPdf(pages);
  };

  const handleCleanDownloadDocx = () => {
    blurActiveElement();
    onDownloadDocx();
  };

  const getEditableItemDescription = (item: ProductItemRow): string => {
    if (item.itemCode?.trim()) {
      return formatProductDescription(item);
    }
    return item.description ?? item.productType ?? '';
  };

  const renderProductTableSlice = (
    startRow: number,
    endRow: number,
    isLastSlice: boolean,
    isTableEditing: boolean
  ) => {
    const slicedEditable = editableItems.slice(startRow, endRow);
    const slicedReadRows = rows.slice(startRow, endRow);

    return (
      <div className="my-2">
        <div className="overflow-x-auto">
          <table className="w-full border-collapse text-[12px]">
            <thead>
              <tr className="bg-transparent font-bold">
                <th className="border border-black p-2 text-left w-1/2">Product Description</th>
                <th className="border border-black p-2 text-left w-1/4">Product Brand</th>
                <th className="border border-black p-2 text-left w-1/4">Warranty Period</th>
                {isTableEditing && editableItems.length > 1 && (
                  <th
                    className="w-7 p-0 border-0 bg-transparent no-print"
                    aria-label="Row actions"
                  />
                )}
              </tr>
            </thead>
            <tbody>
              {isTableEditing
                ? slicedEditable.map((item, localIdx) => {
                    const globalIdx = startRow + localIdx;
                    return (
                      <tr key={globalIdx}>
                        <td className="border border-black p-2 align-top">
                          <InlineProductAutocomplete
                            value={getEditableItemDescription(item)}
                            catalog={catalog}
                            onChange={(val) =>
                              handleItemCellChange(globalIdx, 'description', val)
                            }
                            onSelect={(catalogItem, match) =>
                              handleSelectPreviewCatalogItem(globalIdx, catalogItem, match)
                            }
                            placeholder="Enter Item Code or Item Name"
                            ariaLabel={`Row ${globalIdx + 1} product description`}
                          />
                        </td>
                        <td className="border border-black p-2 align-top">
                          <InlineEditableText
                            value={item.productBrand ?? item.productFamily ?? ''}
                            onChange={(val) =>
                              handleItemCellChange(globalIdx, 'productBrand', val)
                            }
                            placeholder="Product brand"
                            ariaLabel={`Row ${globalIdx + 1} product brand`}
                          />
                        </td>
                        <td className="border border-black p-2 align-top">
                          <InlineEditableText
                            value={item.warrantyPeriod ?? ''}
                            onChange={(val) =>
                              handleItemCellChange(globalIdx, 'warrantyPeriod', val)
                            }
                            placeholder="Warranty period"
                            ariaLabel={`Row ${globalIdx + 1} warranty period`}
                          />
                        </td>
                        {editableItems.length > 1 && (
                          <td className="p-0 pl-1 align-middle border-0 bg-transparent no-print">
                            <button
                              type="button"
                              onClick={() => handleRemovePreviewRow(globalIdx)}
                              title="Remove row"
                              className="p-1 text-slate-400 hover:text-red-600 hover:bg-red-50 rounded transition-colors cursor-pointer"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </td>
                        )}
                      </tr>
                    );
                  })
                : slicedReadRows.map((row, localIdx) => (
                    <tr key={startRow + localIdx}>
                      <td className="border border-black p-2">{row.description}</td>
                      <td className="border border-black p-2">
                        {row.productBrand || 'Wiring Devices'}
                      </td>
                      <td className="border border-black p-2">{row.warrantyPeriod}</td>
                    </tr>
                  ))}
            </tbody>
          </table>
        </div>

        {isTableEditing && isLastSlice && (
          <div
            className="mt-1.5 flex items-center justify-end gap-2 no-print"
            style={{ fontFamily: 'Plus Jakarta Sans, sans-serif' }}
          >
            {formData.noteOption !== 'withNote' && (
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  onChangeFormData({ noteOption: 'withNote', noteContent: '' });
                }}
                className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-semibold text-slate-500 hover:text-blue-600 hover:bg-blue-50 rounded-lg border border-dashed border-slate-300 transition-colors cursor-pointer"
              >
                <Plus className="w-3 h-3" />
                <span>Add Note below table</span>
              </button>
            )}
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                handleAddPreviewRow();
              }}
              className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-semibold text-blue-700 bg-blue-50 hover:bg-blue-100 border border-blue-200/80 rounded-lg transition-colors cursor-pointer"
            >
              <Plus className="w-3 h-3" />
              <span>Add Row</span>
            </button>
          </div>
        )}
      </div>
    );
  };

  const renderEntryContent = (entry: A4PageEntry) => {
    if (entry.kind === 'itemsTable') {
      const editing = isSegmentEditingText('itemsTable');
      return renderProductTableSlice(entry.startRow, entry.endRow, entry.isLastSlice, editing);
    }

    if (entry.kind === 'warrantyTerms') {
      const editing = isSegmentEditingText('warrantyTerms');
      const sliced = content.bodyParagraphs.slice(entry.startParagraph, entry.endParagraph);
      return (
        <div className="space-y-2 text-[11.5px] leading-normal text-justify">
          {sliced.map((paragraph, localIdx) => {
            const globalIdx = entry.startParagraph + localIdx;
            return editing ? (
              <InlineEditableText
                key={globalIdx}
                value={paragraph}
                onChange={(val) => updateBodyParagraph(globalIdx, val)}
                allowNewlines
                className="text-justify leading-normal"
                ariaLabel={`Warranty term paragraph ${globalIdx + 1}`}
              />
            ) : (
              paragraph.trim() && (
                <p key={globalIdx} className="whitespace-pre-line">
                  {renderRichText(paragraph, [KEVILTON_COMPANY_NAME])}
                </p>
              )
            );
          })}
        </div>
      );
    }

    const editing = isSegmentEditingText(entry.id);

    switch (entry.id) {
      case 'date':
        return (
          <div>
            {editing ? (
              <InlineEditableText
                value={content.dateText}
                onChange={handleDateChange}
                onBlur={handleDateBlur}
                className="font-bold"
                placeholder="September 30, 2026"
                ariaLabel="Letter date"
              />
            ) : (
              <span className="font-bold">{content.dateText || '[Date]'}</span>
            )}
          </div>
        );

      case 'recipientAddress':
        return (
          <div className="space-y-0.5 leading-snug">
            {editing ? (
              <InlineEditableText
                value={formData.customerAddress}
                onChange={(val) => onChangeFormData({ customerAddress: val })}
                allowNewlines
                className="leading-snug"
                placeholder={
                  'Mr./Ms. [Customer Name]\n[Designation]\n[Company Name]\n[Company Address]'
                }
                ariaLabel="Customer name and address"
              />
            ) : (
              content.addressLines.map((line, idx) => (
                <p key={idx} className={idx === 0 ? 'font-bold' : ''}>
                  {line}
                </p>
              ))
            )}
          </div>
        );

      case 'subject':
        return editing ? (
          <div className="pt-1">
            <InlineEditableText
              value={content.subject}
              onChange={(val) => updateWordingOverride('subject', val)}
              className={content.isPoCertificate ? 'font-bold' : 'font-bold text-[13px]'}
              ariaLabel="Letter subject"
            />
          </div>
        ) : (
          <p className={content.isPoCertificate ? 'font-bold pt-1' : 'font-bold text-[13px] pt-1'}>
            {content.subject}
          </p>
        );

      case 'salutation':
        return editing ? (
          <InlineEditableText
            value={content.salutation}
            onChange={(val) => updateWordingOverride('salutation', val)}
            className="font-bold"
            ariaLabel="Salutation"
          />
        ) : (
          <p className="font-bold">{content.salutation}</p>
        );

      case 'introParagraph1':
        return editing ? (
          <InlineEditableText
            value={content.introParagraph1}
            onChange={(val) => updateWordingOverride('introParagraph1', val)}
            allowNewlines
            className="text-justify"
            ariaLabel="Opening paragraph"
          />
        ) : (
          content.introParagraph1.trim() && (
            <p className="text-justify whitespace-pre-line">
              {renderRichText(
                content.introParagraph1,
                content.isPoCertificate
                  ? [KEVILTON_COMPANY_NAME, content.referenceName]
                  : [content.referenceName, KEVILTON_COMPANY_NAME]
              )}
            </p>
          )
        );

      case 'introParagraph2':
        return editing ? (
          <InlineEditableText
            value={content.introParagraph2}
            onChange={(val) => updateWordingOverride('introParagraph2', val)}
            allowNewlines
            className="text-justify"
            ariaLabel="Body confirmation paragraph"
          />
        ) : (
          content.introParagraph2.trim() && (
            <p className="text-justify whitespace-pre-line">
              {renderRichText(content.introParagraph2, [content.poNumberText])}
            </p>
          )
        );

      case 'itemsHeader':
        return editing ? (
          <div className="pt-1">
            <InlineEditableText
              value={content.itemsHeader}
              onChange={(val) => updateWordingOverride('itemsHeader', val)}
              className="font-bold"
              ariaLabel="Items table heading"
            />
          </div>
        ) : (
          content.itemsHeader.trim() && <p className="font-bold pt-1">{content.itemsHeader}</p>
        );

      case 'warrantyNote':
        return editing ? (
          <div className="my-2.5 p-2 bg-blue-50/40 border border-blue-200/70 rounded-lg">
            <div className="flex items-start gap-1 text-[11.5px] leading-normal text-justify">
              <span className="font-bold select-none pt-0.5">Note:</span>
              <div className="flex-1">
                <InlineEditableText
                  value={content.noteText}
                  onChange={(val) => {
                    updateWordingOverride('noteContent', val);
                    onChangeFormData({ noteContent: val });
                  }}
                  allowNewlines
                  className="text-justify leading-normal"
                  placeholder="Enter additional note content to appear below the items table..."
                  ariaLabel="Additional note content"
                />
              </div>
            </div>
            <div className="flex justify-end mt-1 no-print">
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  onChangeFormData({ noteOption: 'withoutNote', noteContent: '' });
                  updateWordingOverride('noteContent', undefined);
                }}
                className="inline-flex items-center gap-1 text-[10px] text-slate-400 hover:text-red-500 cursor-pointer"
              >
                <Trash2 className="w-3 h-3" />
                <span>Remove note</span>
              </button>
            </div>
          </div>
        ) : (
          content.hasNote && (
            <div className="my-2.5 text-[11.5px] leading-normal text-justify whitespace-pre-line">
              <strong className="font-bold">Note: </strong>
              <span>{content.noteText}</span>
            </div>
          )
        );

      case 'closingSignature':
        return (
          <div className="pt-2">
            {editing ? (
              <InlineEditableText
                value={content.thankYou}
                onChange={(val) => updateWordingOverride('thankYou', val)}
                ariaLabel="Thank you line"
              />
            ) : (
              content.thankYou.trim() && <p>{content.thankYou}</p>
            )}

            {editing ? (
              <div className="mt-1">
                <InlineEditableText
                  value={content.closing}
                  onChange={(val) => updateWordingOverride('closing', val)}
                  className={content.isPoCertificate ? '' : 'font-bold'}
                  ariaLabel="Closing salutation"
                />
              </div>
            ) : (
              content.closing.trim() && (
                <p className={content.isPoCertificate ? 'mt-1' : 'font-bold mt-1'}>
                  {content.closing}
                </p>
              )
            )}

            {!content.isPoCertificate &&
              (editing ? (
                <InlineEditableText
                  value={content.closingCompany}
                  onChange={(val) => updateWordingOverride('closingCompany', val)}
                  className="font-bold"
                  ariaLabel="Closing company name"
                />
              ) : (
                content.closingCompany.trim() && (
                  <p className="font-bold">{content.closingCompany}</p>
                )
              ))}

            {/* Clean text signature area */}
            <div className="pt-8">
              {editing ? (
                <InlineEditableText
                  value={content.signatureLine}
                  onChange={(val) => updateWordingOverride('signatureLine', val)}
                  className="text-slate-400"
                  ariaLabel="Signature dotted line"
                />
              ) : (
                <p className="text-slate-400">{content.signatureLine}</p>
              )}

              {editing ? (
                <InlineEditableText
                  value={content.signatoryTitle}
                  onChange={(val) => updateWordingOverride('signatoryTitle', val)}
                  className="font-bold text-[12px]"
                  ariaLabel="Signatory title"
                />
              ) : (
                <p className="font-bold text-[12px]">{content.signatoryTitle}</p>
              )}

              {editing ? (
                <InlineEditableText
                  value={content.signatoryCompany}
                  onChange={(val) => updateWordingOverride('signatoryCompany', val)}
                  className="font-bold text-[11px]"
                  ariaLabel="Signatory company"
                />
              ) : (
                <p className="font-bold text-[11px]">{content.signatoryCompany}</p>
              )}
            </div>
          </div>
        );
    }
  };

  const scaledWidth = Math.round(A4_PX_WIDTH * sheetScale);
  const scaledHeight = Math.round(A4_PX_HEIGHT * sheetScale);

  return (
    <div className="space-y-6 animate-fadeIn print:space-y-0" onClick={handleClearSelection}>
      {/* Top Bar with Back Button and Status */}
      <div className="flex flex-wrap items-center justify-between gap-4 pb-4 border-b border-slate-200 no-print">
        <button
          onClick={onBack}
          type="button"
          className="inline-flex items-center gap-2 px-4 py-2 text-sm font-semibold text-slate-700 bg-white hover:bg-slate-50 border border-slate-200 rounded-xl transition-all shadow-xs cursor-pointer hover:border-slate-300"
        >
          <ArrowLeft className="w-4 h-4 text-slate-500" />
          <span>Back to Edit Details</span>
        </button>

        <div className="flex items-center gap-2">
          <span className="px-3 py-1 rounded-full text-xs font-bold bg-blue-50 text-blue-800 border border-blue-200/60 flex items-center gap-1.5">
            <CheckCircle2 className="w-3.5 h-3.5 text-blue-600" />
            {content.isPoCertificate
              ? '1. Common Warranty Certificate'
              : '2. Draft Warranty Certificate'}
          </span>
        </div>
      </div>

      {/* Info Card & Toolbar Controls */}
      <div
        onClick={(e) => e.stopPropagation()}
        className="bg-white rounded-2xl p-5 border border-blue-50 shadow-sm flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4 no-print"
      >
        <div>
          <h2 className="text-xl font-extrabold text-[#0D2447] tracking-tight">
            {content.isPoCertificate
              ? 'Common Warranty Certificate'
              : 'Draft Warranty Certificate'}
          </h2>
          <p className="text-slate-600 text-xs sm:text-sm mt-0.5">
            Pristine document generated matching your exact sample format without header, logo,
            watermark, rubber seal, or signature image.
          </p>
        </div>

        {/* Action Buttons Top Quick Access */}
        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <button
            onClick={() => {
              blurActiveElement();
              setEditingSegmentId(null);
              setIsEditMode((prev) => !prev);
            }}
            type="button"
            className={`px-3.5 py-2 rounded-xl text-xs font-semibold flex items-center gap-1.5 transition-all cursor-pointer border ${
              isEditMode
                ? 'bg-blue-600 hover:bg-blue-700 text-white border-blue-600 shadow-sm'
                : 'bg-white hover:bg-slate-50 text-slate-700 border-slate-200'
            }`}
          >
            {isEditMode ? (
              <>
                <Check className="w-3.5 h-3.5" />
                <span>Done Editing</span>
              </>
            ) : (
              <>
                <Pencil className="w-3.5 h-3.5 text-blue-600" />
                <span>Edit Letter</span>
              </>
            )}
          </button>

          {hasMovedSegments && (
            <button
              onClick={handleResetAllPositions}
              type="button"
              className="px-3 py-2 bg-sky-50 hover:bg-sky-100 text-sky-800 border border-sky-200 rounded-xl text-xs font-semibold flex items-center gap-1.5 transition-all cursor-pointer"
              title="Reset all moved letter segments back to their default positions (0, 0)"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              <span>Reset Positions</span>
            </button>
          )}

          {isEditMode && wordingModified && (
            <button
              onClick={handleResetWording}
              type="button"
              className="px-3 py-2 bg-amber-50 hover:bg-amber-100 text-amber-800 border border-amber-200 rounded-xl text-xs font-semibold flex items-center gap-1.5 transition-all cursor-pointer"
              title="Restore default letter wording while keeping customer and product details"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              <span>Reset Wording</span>
            </button>
          )}

          <button
            onClick={handlePrint}
            disabled={isGenerating || isGeneratingDocx}
            type="button"
            className="px-3.5 py-2 bg-white hover:bg-slate-50 text-slate-700 border border-slate-200 rounded-xl text-xs font-semibold flex items-center gap-1.5 transition-all cursor-pointer"
          >
            <Printer className="w-4 h-4 text-slate-600" />
            <span>Print</span>
          </button>

          <button
            onClick={handleCleanDownloadPdf}
            disabled={isGenerating || isGeneratingDocx}
            type="button"
            className="px-4 py-2 bg-blue-600 hover:bg-blue-700 text-white rounded-xl text-xs font-bold flex items-center gap-1.5 transition-all shadow-sm cursor-pointer"
          >
            <Download className="w-4 h-4" />
            <span>Download PDF</span>
          </button>

          <button
            onClick={handleCleanDownloadDocx}
            disabled={isGenerating || isGeneratingDocx}
            type="button"
            className="px-3.5 py-2 bg-white hover:bg-slate-50 text-slate-700 border border-slate-200 rounded-xl text-xs font-semibold flex items-center gap-1.5 transition-all cursor-pointer"
          >
            <FileText className="w-4 h-4 text-blue-600" />
            <span>Word (.docx)</span>
          </button>
        </div>
      </div>

      {/* Live Preview Container */}
      <div className="flex flex-col items-center w-full">
        <div className="text-center mb-3 space-y-1.5 no-print">
          <p className="text-xs font-semibold text-slate-500 uppercase tracking-wider">
            Live Document Preview (A4 210mm × 297mm · 1&quot; Margins · Times New Roman ·{' '}
            {pages.length} {pages.length === 1 ? 'Page' : 'Pages'})
          </p>
          <div className="flex flex-wrap items-center justify-center gap-2">
            {effectiveEditMode ? (
              <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-blue-50 border border-blue-200/80 text-[11px] font-semibold text-blue-700">
                <Pencil className="w-3 h-3" />
                <span>Click any text on the letter to edit</span>
              </div>
            ) : selectedSegmentId ? (
              <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-blue-50 border border-blue-200/80 text-[11px] font-semibold text-blue-700">
                <Move className="w-3 h-3" />
                <span>
                  {editingSegmentId === selectedSegmentId
                    ? `Editing ${SEGMENT_LABELS[selectedSegmentId]} · Press Esc to finish`
                    : `${SEGMENT_LABELS[selectedSegmentId]} selected · Arrow keys move 2px (Shift + Arrow 10px) · Double-click to edit text · Esc to deselect`}
                </span>
              </div>
            ) : (
              <p className="text-[11px] text-slate-500">
                Single-click any section to position with Arrow keys · Double-click to edit text
              </p>
            )}
          </div>
        </div>

        {/* Hidden Offscreen A4 Measurement Stage (exact canonical 794px width & typography) */}
        <div
          ref={measureContainerRef}
          aria-hidden="true"
          className="no-print"
          style={{
            position: 'fixed',
            left: '-99999px',
            top: 0,
            width: `${A4_PX_WIDTH}px`,
            padding: `${A4_MARGIN_PX}px`,
            boxSizing: 'border-box',
            visibility: 'hidden',
            pointerEvents: 'none',
            zIndex: -1,
            fontFamily: '"Times New Roman", Times, serif',
          }}
        >
          <div className="text-[13px] leading-relaxed text-black space-y-4">
            <div data-measure-segment="date">
              <span className="font-bold">{content.dateText || '[Date]'}</span>
            </div>

            <div data-measure-segment="recipientAddress" className="space-y-0.5 leading-snug">
              {content.addressLines.map((line, idx) => (
                <p key={idx} className={idx === 0 ? 'font-bold' : ''}>
                  {line}
                </p>
              ))}
            </div>

            {content.isPoCertificate ? (
              <>
                <div data-measure-segment="subject">
                  <p className="font-bold pt-1">{content.subject}</p>
                </div>
                <div data-measure-segment="salutation">
                  <p className="font-bold">{content.salutation}</p>
                </div>
                {content.introParagraph1.trim() && (
                  <div data-measure-segment="introParagraph1">
                    <p className="text-justify whitespace-pre-line">
                      {renderRichText(content.introParagraph1, [
                        KEVILTON_COMPANY_NAME,
                        content.referenceName,
                      ])}
                    </p>
                  </div>
                )}
                {content.introParagraph2.trim() && (
                  <div data-measure-segment="introParagraph2">
                    <p className="text-justify whitespace-pre-line">
                      {renderRichText(content.introParagraph2, [content.poNumberText])}
                    </p>
                  </div>
                )}
                {content.itemsHeader.trim() && (
                  <div data-measure-segment="itemsHeader">
                    <p className="font-bold pt-1">{content.itemsHeader}</p>
                  </div>
                )}
              </>
            ) : (
              <>
                <div data-measure-segment="salutation">
                  <p className="font-bold">{content.salutation}</p>
                </div>
                <div data-measure-segment="subject">
                  <p className="font-bold text-[13px] pt-1">{content.subject}</p>
                </div>
                {content.introParagraph1.trim() && (
                  <div data-measure-segment="introParagraph1">
                    <p className="text-justify whitespace-pre-line">
                      {renderRichText(content.introParagraph1, [
                        content.referenceName,
                        KEVILTON_COMPANY_NAME,
                      ])}
                    </p>
                  </div>
                )}
              </>
            )}

            <div className="my-2">
              <table className="w-full border-collapse text-[12px]">
                <thead data-measure-table-head>
                  <tr className="bg-transparent font-bold">
                    <th className="border border-black p-2 text-left w-1/2">Product Description</th>
                    <th className="border border-black p-2 text-left w-1/4">Product Brand</th>
                    <th className="border border-black p-2 text-left w-1/4">Warranty Period</th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map((row, idx) => (
                    <tr key={idx} data-measure-table-row={idx}>
                      <td className="border border-black p-2">{row.description}</td>
                      <td className="border border-black p-2">
                        {row.productBrand || 'Wiring Devices'}
                      </td>
                      <td className="border border-black p-2">{row.warrantyPeriod}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            {showNoteBlock && (
              <div
                data-measure-segment="warrantyNote"
                className="my-2.5 text-[11.5px] leading-normal text-justify whitespace-pre-line"
              >
                <strong className="font-bold">Note: </strong>
                <span>{content.noteText || ' '}</span>
              </div>
            )}

            <div className="space-y-2 text-[11.5px] leading-normal text-justify">
              {content.bodyParagraphs.map((paragraph, idx) => (
                <p key={idx} data-measure-term-p={idx} className="whitespace-pre-line">
                  {renderRichText(paragraph || ' ', [KEVILTON_COMPANY_NAME])}
                </p>
              ))}
            </div>

            <div data-measure-segment="closingSignature" className="pt-2">
              {content.thankYou.trim() && <p>{content.thankYou}</p>}
              {content.closing.trim() && (
                <p className={content.isPoCertificate ? 'mt-1' : 'font-bold mt-1'}>
                  {content.closing}
                </p>
              )}
              {!content.isPoCertificate && content.closingCompany.trim() && (
                <p className="font-bold">{content.closingCompany}</p>
              )}
              <div className="pt-8">
                <p className="text-slate-400">{content.signatureLine}</p>
                <p className="font-bold text-[12px]">{content.signatoryTitle}</p>
                <p className="font-bold text-[11px]">{content.signatoryCompany}</p>
              </div>
            </div>
          </div>
        </div>

        {/* Multi-Page Stacked A4 Sheets Preview Stage */}
        <div ref={previewStageRef} className="w-full flex flex-col items-center">
          <div className="a4-pages-stack flex flex-col items-center gap-8 print:block print:gap-0">
            {pages.map((page, pageIdx) => (
              <div
                key={page.pageNumber}
                className="a4-page-unit flex flex-col items-center print:block"
              >
                {/* Subtle Page Label outside sheet (hidden on Print / PDF) */}
                <div className="mb-2 flex items-center gap-2 text-[11px] font-semibold text-slate-500 tracking-wide uppercase select-none no-print">
                  <span>
                    Page {pageIdx + 1} of {pages.length}
                  </span>
                </div>

                {/* Scaled Outer Container Matching Scaled A4 Dimensions */}
                <div
                  className="a4-page-scale-outer relative"
                  style={{
                    width: `${scaledWidth}px`,
                    height: `${scaledHeight}px`,
                  }}
                >
                  {/* Fixed Canonical A4 Sheet Card (210mm x 297mm = 794px x 1123px) */}
                  <div
                    id={pageIdx === 0 ? 'warranty-letter-paper' : undefined}
                    onClick={handleClearSelection}
                    style={{
                      width: `${A4_PX_WIDTH}px`,
                      height: `${A4_PX_HEIGHT}px`,
                      padding: `${A4_MARGIN_PX}px`,
                      transform: sheetScale !== 1 ? `scale(${sheetScale})` : undefined,
                      transformOrigin: 'top left',
                      boxSizing: 'border-box',
                      fontFamily: '"Times New Roman", Times, serif',
                    }}
                    className={`a4-sheet-page bg-white rounded-sm shadow-2xl shadow-slate-400/25 border relative transition-colors overflow-visible print:overflow-hidden ${
                      effectiveEditMode
                        ? 'border-blue-300 ring-2 ring-blue-500/15'
                        : 'border-slate-300'
                    }`}
                  >
                    <div
                      id={pageIdx === 0 ? 'warranty-letter-paper-inner' : undefined}
                      className="text-[13px] leading-relaxed text-black space-y-4"
                    >
                      {page.entries.map((entry, entryIdx) => {
                        const segId = entry.id;
                        const entryKey =
                          entry.kind === 'itemsTable'
                            ? `itemsTable-${entry.startRow}-${entry.endRow}`
                            : entry.kind === 'warrantyTerms'
                              ? `warrantyTerms-${entry.startParagraph}-${entry.endParagraph}`
                              : `${entry.id}-${entryIdx}`;

                        const isSelected = selectedSegmentId === segId;
                        const isEditingThis = isSegmentEditingText(segId);

                        return (
                          <SelectableSegment
                            key={entryKey}
                            id={segId}
                            label={SEGMENT_LABELS[segId]}
                            offset={getSegmentOffset(segId)}
                            isSelected={isSelected}
                            isEditingText={isEditingThis}
                            isPrinting={isPrinting}
                            onSelect={handleSelectSegment}
                            onEnterTextEdit={handleEnterSegmentTextEdit}
                            onExitTextEdit={handleExitSegmentTextEdit}
                            onResetOffset={handleResetSegmentOffset}
                          >
                            {renderEntryContent(entry)}
                          </SelectableSegment>
                        );
                      })}
                    </div>
                  </div>
                </div>
              </div>
            ))}
          </div>
        </div>

        {/* Action Buttons right below the preview */}
        <div
          onClick={(e) => e.stopPropagation()}
          className="w-full max-w-[794px] mt-8 flex flex-col sm:flex-row gap-3 no-print"
        >
          {/* Primary PDF Download */}
          <button
            onClick={handleCleanDownloadPdf}
            disabled={isGenerating || isGeneratingDocx}
            type="button"
            className={`flex-1 py-4 px-6 rounded-2xl font-bold text-base text-white flex items-center justify-center gap-2.5 transition-all shadow-xl cursor-pointer ${
              isGenerating
                ? 'bg-blue-400 cursor-not-allowed'
                : 'bg-gradient-to-r from-blue-600 via-[#0066FF] to-blue-700 hover:from-blue-700 hover:to-blue-800 shadow-blue-500/30 hover:shadow-blue-500/40 active:scale-[0.99]'
            }`}
          >
            {isGenerating ? (
              <>
                <svg
                  className="animate-spin -ml-1 mr-2 h-5 w-5 text-white"
                  xmlns="http://www.w3.org/2000/svg"
                  fill="none"
                  viewBox="0 0 24 24"
                >
                  <circle
                    className="opacity-25"
                    cx="12"
                    cy="12"
                    r="10"
                    stroke="currentColor"
                    strokeWidth="4"
                  />
                  <path
                    className="opacity-75"
                    fill="currentColor"
                    d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4zm2 5.291A7.962 7.962 0 014 12H0c0 3.042 1.135 5.824 3 7.938l3-2.647z"
                  />
                </svg>
                <span>Generating PDF...</span>
              </>
            ) : (
              <>
                <Download className="w-5 h-5 text-white stroke-[2.5]" />
                <span>
                  Download {content.isPoCertificate ? 'Warranty Certificate' : 'Draft Certificate'}{' '}
                  (PDF)
                </span>
              </>
            )}
          </button>

          {/* Secondary Word (.docx) Download */}
          <button
            onClick={handleCleanDownloadDocx}
            disabled={isGenerating || isGeneratingDocx}
            type="button"
            className={`sm:w-auto px-6 py-4 rounded-2xl font-bold text-sm flex items-center justify-center gap-2 transition-all border cursor-pointer ${
              isGeneratingDocx
                ? 'bg-slate-100 text-slate-400 border-slate-200 cursor-not-allowed'
                : 'bg-white text-blue-900 border-blue-200 hover:bg-blue-50 hover:border-blue-300 shadow-sm'
            }`}
          >
            <FileText className="w-4 h-4 text-blue-600" />
            <span>Download Word (.docx)</span>
          </button>
        </div>
      </div>
    </div>
  );
};
