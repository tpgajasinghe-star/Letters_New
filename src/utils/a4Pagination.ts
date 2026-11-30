import { LetterSegmentId } from '../types';

/**
 * Exact A4 page constants (210mm x 297mm) with 1-inch (25.4mm) margins,
 * mirrored at canonical 96 DPI CSS pixels for 1-to-1 Live Preview, Print, and PDF parity.
 */
export const A4_WIDTH_MM = 210;
export const A4_HEIGHT_MM = 297;
export const A4_MARGIN_MM = 25.4;
export const A4_USABLE_WIDTH_MM = A4_WIDTH_MM - A4_MARGIN_MM * 2; // 159.2 mm
export const A4_USABLE_HEIGHT_MM = A4_HEIGHT_MM - A4_MARGIN_MM * 2; // 246.2 mm

export const A4_PX_WIDTH = 794; // 210mm at 96 DPI
export const A4_PX_HEIGHT = 1123; // 297mm at 96 DPI
export const A4_MARGIN_PX = 96; // 25.4mm (1in) at 96 DPI
export const A4_USABLE_HEIGHT_PX = A4_PX_HEIGHT - A4_MARGIN_PX * 2; // 931px

export const PX_TO_MM = A4_WIDTH_MM / A4_PX_WIDTH; // ~0.26448 mm per canonical preview px

export const SEGMENT_LABELS: Record<LetterSegmentId, string> = {
  date: 'Date',
  recipientAddress: 'Recipient Address',
  subject: 'Subject Heading',
  salutation: 'Salutation',
  introParagraph1: 'Opening Paragraph',
  introParagraph2: 'Body / Confirmation Paragraph',
  itemsHeader: 'Items Heading',
  itemsTable: 'Items Table',
  warrantyNote: 'Warranty Note',
  warrantyTerms: 'Warranty Terms',
  closingSignature: 'Closing & Signature',
};

export type A4PageEntry =
  | {
      kind: 'segment';
      id: Exclude<LetterSegmentId, 'itemsTable' | 'warrantyTerms'>;
    }
  | {
      kind: 'itemsTable';
      id: 'itemsTable';
      startRow: number; // inclusive
      endRow: number; // exclusive
      isContinuation: boolean;
      isLastSlice: boolean;
    }
  | {
      kind: 'warrantyTerms';
      id: 'warrantyTerms';
      startParagraph: number; // inclusive
      endParagraph: number; // exclusive
      isContinuation: boolean;
    };

export interface A4PagePlan {
  pageNumber: number;
  entries: A4PageEntry[];
}

export type MeasuredBlock =
  | {
      kind: 'segment';
      id: Exclude<LetterSegmentId, 'itemsTable' | 'warrantyTerms'>;
      height: number;
      keepWithNext?: boolean;
    }
  | {
      kind: 'itemsTable';
      id: 'itemsTable';
      headerHeight: number;
      rowHeights: number[];
      wrapperVerticalOverhead: number; // e.g., my-2 (16px) + optional add-row controls
    }
  | {
      kind: 'warrantyTerms';
      id: 'warrantyTerms';
      paragraphHeights: number[];
      paragraphGap: number; // space-y-2 = 8px
    };

function getBlockFullHeight(block: MeasuredBlock): number {
  if (block.kind === 'segment') {
    return block.height;
  }
  if (block.kind === 'itemsTable') {
    const rowsSum = block.rowHeights.reduce((acc, h) => acc + h, 0);
    return block.headerHeight + rowsSum + block.wrapperVerticalOverhead;
  }
  if (block.paragraphHeights.length === 0) return 0;
  const sum = block.paragraphHeights.reduce((acc, h) => acc + h, 0);
  return sum + Math.max(0, block.paragraphHeights.length - 1) * block.paragraphGap;
}

/**
 * Splits ordered measured letter blocks into A4 pages:
 * - Strictly stays on 1 page whenever the full letter fits within usableHeightPx.
 * - Never splits a table row or single paragraph in half.
 * - Repeats table header on continuation pages when the Items Table splits.
 * - Keeps itemsHeader attached to the start of itemsTable.
 * - Keeps Closing & Signature together as one atomic block.
 */
export function computeA4Pages(
  blocks: MeasuredBlock[],
  usableHeightPx: number = A4_USABLE_HEIGHT_PX,
  blockGapPx: number = 16
): A4PagePlan[] {
  const activeBlocks = blocks.filter((b) => {
    if (b.kind === 'segment') return b.height > 0;
    if (b.kind === 'itemsTable') return b.rowHeights.length > 0;
    return b.paragraphHeights.length > 0;
  });

  if (activeBlocks.length === 0) {
    return [{ pageNumber: 1, entries: [] }];
  }

  // Fast path: keep strictly on 1 A4 page whenever everything fits within usable height
  const totalHeight = activeBlocks.reduce(
    (sum, block, idx) => sum + (idx > 0 ? blockGapPx : 0) + getBlockFullHeight(block),
    0
  );

  if (totalHeight <= usableHeightPx) {
    const singlePageEntries: A4PageEntry[] = activeBlocks.map((block) => {
      if (block.kind === 'segment') {
        return { kind: 'segment', id: block.id };
      }
      if (block.kind === 'itemsTable') {
        return {
          kind: 'itemsTable',
          id: 'itemsTable',
          startRow: 0,
          endRow: block.rowHeights.length,
          isContinuation: false,
          isLastSlice: true,
        };
      }
      return {
        kind: 'warrantyTerms',
        id: 'warrantyTerms',
        startParagraph: 0,
        endParagraph: block.paragraphHeights.length,
        isContinuation: false,
      };
    });

    return [{ pageNumber: 1, entries: singlePageEntries }];
  }

  // Multi-page splitting
  const rawPages: A4PageEntry[][] = [[]];
  let currentHeight = 0;

  const currentPage = () => rawPages[rawPages.length - 1];
  const gapBefore = () => (currentPage().length > 0 ? blockGapPx : 0);
  const startNewPage = () => {
    if (currentPage().length > 0) {
      rawPages.push([]);
      currentHeight = 0;
    }
  };

  for (let i = 0; i < activeBlocks.length; i++) {
    const block = activeBlocks[i];

    if (block.kind === 'segment') {
      const gap = gapBefore();

      // Keep itemsHeader together with at least the header + first row of itemsTable
      if (block.keepWithNext && i + 1 < activeBlocks.length) {
        const nextBlock = activeBlocks[i + 1];
        if (nextBlock.kind === 'itemsTable' && nextBlock.rowHeights.length > 0) {
          const minTableStart =
            nextBlock.headerHeight +
            nextBlock.rowHeights[0] +
            Math.min(nextBlock.wrapperVerticalOverhead, 16);
          const neededTogether = gap + block.height + blockGapPx + minTableStart;
          if (currentPage().length > 0 && currentHeight + neededTogether > usableHeightPx) {
            startNewPage();
          }
        }
      }

      const effectiveGap = gapBefore();
      if (
        currentPage().length > 0 &&
        currentHeight + effectiveGap + block.height > usableHeightPx
      ) {
        startNewPage();
      }

      const appliedGap = gapBefore();
      currentPage().push({ kind: 'segment', id: block.id });
      currentHeight += appliedGap + block.height;
      continue;
    }

    if (block.kind === 'itemsTable') {
      const totalRows = block.rowHeights.length;
      const baseOverhead = Math.min(block.wrapperVerticalOverhead, 16);
      const trailingExtra = Math.max(0, block.wrapperVerticalOverhead - baseOverhead);

      let rowIdx = 0;
      let isContinuation = false;

      while (rowIdx < totalRows) {
        let avail = usableHeightPx - currentHeight - gapBefore();
        const isFinalSingleRow = rowIdx === totalRows - 1;
        const minFirstRowHeight =
          block.headerHeight +
          block.rowHeights[rowIdx] +
          baseOverhead +
          (isFinalSingleRow ? trailingExtra : 0);

        // Do not leave a table header orphaned without at least 1 row
        if (currentPage().length > 0 && minFirstRowHeight > avail) {
          startNewPage();
          avail = usableHeightPx;
        }

        let used = block.headerHeight + baseOverhead;
        let endRow = rowIdx;

        while (endRow < totalRows) {
          const rowH = block.rowHeights[endRow];
          const extraIfLast = endRow === totalRows - 1 ? trailingExtra : 0;
          if (endRow > rowIdx && used + rowH + extraIfLast > avail) {
            break;
          }
          used += rowH;
          endRow++;
        }

        const isLastSlice = endRow >= totalRows;
        const appliedGap = gapBefore();

        currentPage().push({
          kind: 'itemsTable',
          id: 'itemsTable',
          startRow: rowIdx,
          endRow,
          isContinuation,
          isLastSlice,
        });

        currentHeight += appliedGap + used + (isLastSlice ? trailingExtra : 0);

        if (!isLastSlice) {
          startNewPage();
          isContinuation = true;
        }

        rowIdx = endRow;
      }
      continue;
    }

    if (block.kind === 'warrantyTerms') {
      const totalParagraphs = block.paragraphHeights.length;
      let pIdx = 0;
      let isContinuation = false;

      while (pIdx < totalParagraphs) {
        let avail = usableHeightPx - currentHeight - gapBefore();

        if (currentPage().length > 0 && block.paragraphHeights[pIdx] > avail) {
          startNewPage();
          avail = usableHeightPx;
        }

        let used = 0;
        let endP = pIdx;

        while (endP < totalParagraphs) {
          const pGap = endP > pIdx ? block.paragraphGap : 0;
          const pH = block.paragraphHeights[endP];
          if (endP > pIdx && used + pGap + pH > avail) {
            break;
          }
          used += pGap + pH;
          endP++;
        }

        const appliedGap = gapBefore();
        currentPage().push({
          kind: 'warrantyTerms',
          id: 'warrantyTerms',
          startParagraph: pIdx,
          endParagraph: endP,
          isContinuation,
        });

        currentHeight += appliedGap + used;

        if (endP < totalParagraphs) {
          startNewPage();
          isContinuation = true;
        }

        pIdx = endP;
      }
    }
  }

  const nonEmptyPages = rawPages.filter((entries) => entries.length > 0);
  if (nonEmptyPages.length === 0) {
    return [{ pageNumber: 1, entries: [] }];
  }

  return nonEmptyPages.map((entries, idx) => ({
    pageNumber: idx + 1,
    entries,
  }));
}

/**
 * Builds a default single-page plan before DOM measurements run on initial mount.
 */
export function buildDefaultSinglePagePlan(
  isPoCertificate: boolean,
  hasIntro1: boolean,
  hasIntro2: boolean,
  hasItemsHeader: boolean,
  rowCount: number,
  showNote: boolean,
  bodyParagraphCount: number
): A4PagePlan[] {
  const entries: A4PageEntry[] = [
    { kind: 'segment', id: 'date' },
    { kind: 'segment', id: 'recipientAddress' },
  ];

  if (isPoCertificate) {
    entries.push({ kind: 'segment', id: 'subject' });
    entries.push({ kind: 'segment', id: 'salutation' });
    if (hasIntro1) entries.push({ kind: 'segment', id: 'introParagraph1' });
    if (hasIntro2) entries.push({ kind: 'segment', id: 'introParagraph2' });
    if (hasItemsHeader) entries.push({ kind: 'segment', id: 'itemsHeader' });
  } else {
    entries.push({ kind: 'segment', id: 'salutation' });
    entries.push({ kind: 'segment', id: 'subject' });
    if (hasIntro1) entries.push({ kind: 'segment', id: 'introParagraph1' });
  }

  if (rowCount > 0) {
    entries.push({
      kind: 'itemsTable',
      id: 'itemsTable',
      startRow: 0,
      endRow: rowCount,
      isContinuation: false,
      isLastSlice: true,
    });
  }

  if (showNote) {
    entries.push({ kind: 'segment', id: 'warrantyNote' });
  }

  if (bodyParagraphCount > 0) {
    entries.push({
      kind: 'warrantyTerms',
      id: 'warrantyTerms',
      startParagraph: 0,
      endParagraph: bodyParagraphCount,
      isContinuation: false,
    });
  }

  entries.push({ kind: 'segment', id: 'closingSignature' });

  return [{ pageNumber: 1, entries }];
}
