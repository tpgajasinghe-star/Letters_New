import jsPDF from 'jspdf';
import autoTable from 'jspdf-autotable';
import { LetterSegmentId, WarrantyFormData, WarrantyTableRow } from '../types';
import {
  KEVILTON_COMPANY_NAME,
  StyledSpan,
  resolveLetterContent,
  splitStyledSpans,
} from './letterContent';
import { cleanDescriptionForLetter } from './seriesGrouping';
import {
  A4PageEntry,
  A4PagePlan,
  A4_HEIGHT_MM,
  A4_MARGIN_MM,
  A4_USABLE_WIDTH_MM,
  PX_TO_MM,
} from './a4Pagination';

/**
 * Formats the first column "Product Description" (clean product type without raw item codes).
 */
export function formatProductDescription(
  item: Partial<WarrantyTableRow & { productFamily?: string }>
): string {
  const code = item.itemCode?.trim();
  const desc = (item.description || item.productType || '').trim();
  const cleaned = cleanDescriptionForLetter(desc, code);
  return cleaned || desc || '[Product Description]';
}

/**
 * Extracts rows from structured items or fallback for both letter formats:
 * 1st Column: Product Description (I Code & Item Description)
 * 2nd Column: Product Brand (shows Product Family / Brand)
 * 3rd Column: Warranty Period
 */
export function getWarrantyRows(formData: WarrantyFormData): WarrantyTableRow[] {
  if (formData.items && formData.items.length > 0) {
    return formData.items.map((item, idx) => {
      const fullDesc = formatProductDescription(item);
      const brand = (
        item.productBrand ||
        item.productFamily ||
        item.productType ||
        'Wiring Devices'
      ).trim();
      return {
        itemCode: item.itemCode?.trim() || `ITEM-${idx + 1}`,
        description: fullDesc,
        productType: fullDesc,
        warrantyPeriod: item.warrantyPeriod?.trim() || '1 Year',
        productBrand: brand || 'Wiring Devices',
      };
    });
  }

  return [
    {
      itemCode: 'KEV-101',
      description: 'KEV-101 - 1 Gang 1 Way Switch 10A White',
      warrantyPeriod: '5 Years',
      productType: '1 Gang 1 Way Switch 10A White',
      productBrand: 'Wiring Devices',
    },
  ];
}

/**
 * Computes the product brand subject title for common draft warranty letters:
 * e.g. "Warranty Declaration for Wiring Devices"
 */
export function getProductBrandSubject(rows: WarrantyTableRow[]): string {
  const brands = Array.from(
    new Set(rows.map((r) => r.productBrand?.trim()).filter(Boolean))
  ) as string[];

  if (brands.length === 0) {
    return 'Wiring Devices';
  }
  if (brands.length === 1) {
    return brands[0];
  }
  if (brands.length === 2) {
    return `${brands[0]} & ${brands[1]}`;
  }
  return `${brands.slice(0, -1).join(', ')} & ${brands[brands.length - 1]}`;
}

interface LineChunk {
  text: string;
  bold: boolean;
  width: number;
  isSpace?: boolean;
}

function layoutRichParagraphLines(
  doc: jsPDF,
  spans: StyledSpan[],
  maxWidth: number,
  fontSize: number
): LineChunk[][] {
  doc.setFontSize(fontSize);

  const words: { text: string; bold: boolean; isSpace?: boolean; isNewline?: boolean }[] = [];
  for (const span of spans) {
    const isBold = !!span.bold;
    const rawLines = span.text.split('\n');
    rawLines.forEach((rawLine, lineIdx) => {
      if (lineIdx > 0) {
        words.push({ text: '', bold: isBold, isNewline: true });
      }
      const parts = rawLine.split(/(\s+)/);
      for (const part of parts) {
        if (!part) continue;
        if (/^\s+$/.test(part)) {
          words.push({ text: ' ', bold: isBold, isSpace: true });
        } else {
          words.push({ text: part, bold: isBold, isSpace: false });
        }
      }
    });
  }

  const lines: LineChunk[][] = [];
  let currentLine: LineChunk[] = [];
  let currentLineWidth = 0;

  for (const item of words) {
    if (item.isNewline) {
      while (currentLine.length > 0 && currentLine[currentLine.length - 1].isSpace) {
        currentLineWidth -= currentLine.pop()!.width;
      }
      lines.push(currentLine);
      currentLine = [];
      currentLineWidth = 0;
      continue;
    }

    doc.setFont('times', item.bold ? 'bold' : 'normal');
    const w = doc.getTextWidth(item.text);

    if (item.isSpace) {
      if (currentLine.length > 0) {
        currentLine.push({ text: ' ', bold: item.bold, width: w, isSpace: true });
        currentLineWidth += w;
      }
      continue;
    }

    if (currentLineWidth + w > maxWidth && currentLine.length > 0) {
      while (currentLine.length > 0 && currentLine[currentLine.length - 1].isSpace) {
        currentLineWidth -= currentLine.pop()!.width;
      }
      lines.push(currentLine);
      currentLine = [];
      currentLineWidth = 0;
    }

    currentLine.push({ text: item.text, bold: item.bold, width: w });
    currentLineWidth += w;
  }

  if (currentLine.length > 0) {
    while (currentLine.length > 0 && currentLine[currentLine.length - 1].isSpace) {
      currentLine.pop();
    }
    lines.push(currentLine);
  }

  return lines;
}

/**
 * Renders pre-laid-out rich paragraph lines at (x, startY) and returns total height consumed.
 */
function drawRichParagraphLines(
  doc: jsPDF,
  lines: LineChunk[][],
  x: number,
  startY: number,
  fontSize: number = 10.5,
  lineHeight: number = 5.2
): number {
  doc.setFontSize(fontSize);
  let y = startY;
  for (const line of lines) {
    let curX = x;
    for (const chunk of line) {
      doc.setFont('times', chunk.bold ? 'bold' : 'normal');
      doc.text(chunk.text, curX, y);
      curX += chunk.width;
    }
    y += lineHeight;
  }
  return lines.length * lineHeight;
}

/**
 * Generates an official, pristine A4 PDF without any header logos, decorative rules,
 * watermarks, rubber seals, or signature blocks.
 *
 * Page geometry:
 * - A4 Portrait (210mm x 297mm)
 * - Normal Margins: Top = 25.4mm (1"), Bottom = 25.4mm (1"), Left = 25.4mm (1"), Right = 25.4mm (1")
 * - Typography: Times New Roman
 * - Exact 1-to-1 pagination & segment X/Y offset parity with the Live Preview.
 */
export async function generateCleanWarrantyPdf(
  formData: WarrantyFormData,
  paginationPlan?: A4PagePlan[]
): Promise<Blob> {
  const doc = new jsPDF({
    orientation: 'portrait',
    unit: 'mm',
    format: 'a4', // 210mm x 297mm
  });

  const rows = getWarrantyRows(formData);
  const brandSubject = getProductBrandSubject(rows);
  const content = resolveLetterContent(formData, rows, brandSubject);

  const marginX = A4_MARGIN_MM; // 25.4 mm
  const marginY = A4_MARGIN_MM; // 25.4 mm
  const printableWidth = A4_USABLE_WIDTH_MM; // 159.2 mm
  const maxY = A4_HEIGHT_MM - marginY; // 271.6 mm

  const tableData = rows.map((r) => [
    r.description,
    r.productBrand || 'Wiring Devices',
    r.warrantyPeriod,
  ]);

  const getOffsetMm = (id: LetterSegmentId): { dx: number; dy: number } => {
    const off = formData.segmentOffsets?.[id];
    if (!off) return { dx: 0, dy: 0 };
    return {
      dx: (off.x || 0) * PX_TO_MM,
      dy: (off.y || 0) * PX_TO_MM,
    };
  };

  let cursorY = marginY;

  const ensureSpace = (neededMm: number) => {
    if (cursorY > marginY + 0.5 && cursorY + neededMm > maxY) {
      doc.addPage();
      cursorY = marginY;
    }
  };

  const renderSegmentEntry = (entry: A4PageEntry) => {
    doc.setTextColor(0, 0, 0);

    if (entry.kind === 'segment') {
      const { dx, dy } = getOffsetMm(entry.id);

      switch (entry.id) {
        case 'date': {
          ensureSpace(9);
          doc.setFont('times', 'bold');
          doc.setFontSize(11);
          doc.text(content.dateText || '', marginX + dx, cursorY + dy);
          cursorY += 9;
          break;
        }

        case 'recipientAddress': {
          const addrLines = content.addressLines;
          const needed = addrLines.length * 5.5 + 4;
          ensureSpace(needed);
          doc.setFontSize(11);
          let y = cursorY;
          for (let i = 0; i < addrLines.length; i++) {
            doc.setFont('times', i === 0 ? 'bold' : 'normal');
            doc.text(addrLines[i], marginX + dx, y + dy);
            y += 5.5;
          }
          cursorY += needed;
          break;
        }

        case 'subject': {
          doc.setFont('times', 'bold');
          doc.setFontSize(11.5);
          const subjectLines: string[] = doc.splitTextToSize(content.subject, printableWidth);
          const lineStep = content.isPoCertificate ? 5.8 : 5.5;
          const needed = subjectLines.length * lineStep + 4;
          ensureSpace(needed);
          doc.text(subjectLines, marginX + dx, cursorY + dy);
          cursorY += needed;
          break;
        }

        case 'salutation': {
          const step = content.isPoCertificate ? 7.5 : 8;
          ensureSpace(step);
          doc.setFont('times', 'bold');
          doc.setFontSize(11);
          doc.text(content.salutation, marginX + dx, cursorY + dy);
          cursorY += step;
          break;
        }

        case 'introParagraph1': {
          if (!content.introParagraph1.trim()) break;
          const boldTerms = content.isPoCertificate
            ? [KEVILTON_COMPANY_NAME, content.referenceName]
            : [content.referenceName, KEVILTON_COMPANY_NAME];
          const lineHeight = content.isPoCertificate ? 5.2 : 5.0;
          const lines = layoutRichParagraphLines(
            doc,
            splitStyledSpans(content.introParagraph1, boldTerms),
            printableWidth,
            10.5
          );
          const blockH = lines.length * lineHeight;
          ensureSpace(blockH);
          drawRichParagraphLines(doc, lines, marginX + dx, cursorY + dy, 10.5, lineHeight);
          cursorY += blockH + 3.5;
          break;
        }

        case 'introParagraph2': {
          if (!content.isPoCertificate || !content.introParagraph2.trim()) break;
          const lines = layoutRichParagraphLines(
            doc,
            splitStyledSpans(content.introParagraph2, [content.poNumberText]),
            printableWidth,
            10.5
          );
          const blockH = lines.length * 5.2;
          ensureSpace(blockH);
          drawRichParagraphLines(doc, lines, marginX + dx, cursorY + dy, 10.5, 5.2);
          cursorY += blockH + 4;
          break;
        }

        case 'itemsHeader': {
          if (!content.isPoCertificate || !content.itemsHeader.trim()) break;
          // Guard against orphaning itemsHeader at the very bottom
          ensureSpace(22);
          doc.setFont('times', 'bold');
          doc.setFontSize(10.5);
          doc.text(content.itemsHeader, marginX + dx, cursorY + dy);
          cursorY += 4.5;
          break;
        }

        case 'warrantyNote': {
          if (!content.hasNote || !content.noteText.trim()) break;
          const fontSize = content.isPoCertificate ? 10.5 : 10;
          const lineHeight = content.isPoCertificate ? 5.0 : 4.6;
          const afterGap = content.isPoCertificate ? 3.5 : 3.0;
          const lines = layoutRichParagraphLines(
            doc,
            splitStyledSpans(`Note: ${content.noteText}`, ['Note:']),
            printableWidth,
            fontSize
          );
          const blockH = lines.length * lineHeight;
          ensureSpace(blockH);
          drawRichParagraphLines(doc, lines, marginX + dx, cursorY + dy, fontSize, lineHeight);
          cursorY += blockH + afterGap;
          break;
        }

        case 'closingSignature': {
          // Keep Closing & Signature completely together as one atomic block
          const isPo = content.isPoCertificate;
          let totalH = 0;
          if (!isPo) totalH += 1;
          if (content.thankYou.trim()) totalH += isPo ? 6.5 : 5.5;
          if (content.closing.trim()) totalH += isPo ? 16 : 5.5;
          if (!isPo && content.closingCompany.trim()) totalH += 16;
          totalH += 5 + 5 + 4; // signatureLine + signatoryTitle + signatoryCompany

          ensureSpace(totalH);

          let y = cursorY;
          if (!isPo) y += 1;

          doc.setFont('times', 'normal');
          doc.setFontSize(10.5);
          if (content.thankYou.trim()) {
            doc.text(content.thankYou, marginX + dx, y + dy);
            y += isPo ? 6.5 : 5.5;
          }

          if (isPo) {
            if (content.closing.trim()) {
              doc.text(content.closing, marginX + dx, y + dy);
              y += 16;
            }
          } else {
            doc.setFont('times', 'bold');
            if (content.closing.trim()) {
              doc.text(content.closing, marginX + dx, y + dy);
              y += 5.5;
            }
            if (content.closingCompany.trim()) {
              doc.text(content.closingCompany, marginX + dx, y + dy);
              y += 16;
            }
          }

          doc.setFont('times', 'normal');
          doc.setFontSize(10);
          doc.text(content.signatureLine, marginX + dx, y + dy);
          y += 5;

          doc.setFont('times', 'bold');
          doc.text(content.signatoryTitle, marginX + dx, y + dy);
          y += 5;
          doc.text(content.signatoryCompany, marginX + dx, y + dy);

          cursorY = y + 4;
          break;
        }
      }
      return;
    }

    if (entry.kind === 'itemsTable') {
      const slice = tableData.slice(entry.startRow, entry.endRow);
      if (slice.length === 0) return;

      const { dx, dy } = getOffsetMm('itemsTable');
      const pagesBefore = doc.getNumberOfPages();
      const effectiveStartY = Math.max(5, cursorY + dy);
      const appliedDy = effectiveStartY - cursorY;
      const leftMargin = Math.max(5, marginX + dx);
      const rightMargin = Math.max(5, marginX - dx);

      autoTable(doc, {
        startY: effectiveStartY,
        margin: { left: leftMargin, right: rightMargin, top: marginY, bottom: marginY },
        head: [['Product Description', 'Product Brand', 'Warranty Period']],
        body: slice,
        showHead: 'everyPage',
        rowPageBreak: 'avoid',
        theme: 'grid',
        headStyles: {
          fillColor: false,
          textColor: [0, 0, 0],
          font: 'times',
          fontStyle: 'bold',
          fontSize: 10,
          lineWidth: 0.2,
          lineColor: [0, 0, 0],
        },
        styles: {
          font: 'times',
          fontSize: 10,
          textColor: [0, 0, 0],
          cellPadding: 3,
          lineWidth: 0.2,
          lineColor: [0, 0, 0],
        },
        columnStyles: {
          0: { cellWidth: 79.6 },
          1: { cellWidth: 39.8 },
          2: { cellWidth: 39.8 },
        },
      });

      const pagesAfter = doc.getNumberOfPages();
      // @ts-expect-error autoTable attaches lastAutoTable to doc
      const finalY: number = doc.lastAutoTable?.finalY ?? cursorY;

      // Remove dy offset from flow cursor if table remained on the same page,
      // matching CSS transform: translate(x, y) behavior.
      cursorY = (pagesAfter === pagesBefore ? finalY - appliedDy : finalY) + 6.5;
      return;
    }

    if (entry.kind === 'warrantyTerms') {
      const { dx, dy } = getOffsetMm('warrantyTerms');
      const fontSize = content.isPoCertificate ? 10.5 : 10;
      const lineHeight = content.isPoCertificate ? 5.0 : 4.6;
      const slice = content.bodyParagraphs.slice(entry.startParagraph, entry.endParagraph);

      slice.forEach((paragraph, localIdx) => {
        if (!paragraph.trim()) return;
        const globalIdx = entry.startParagraph + localIdx;
        const isLast = globalIdx === content.bodyParagraphs.length - 1;
        const spacingAfter = content.isPoCertificate
          ? isLast
            ? 4
            : 3
          : isLast
            ? 3.5
            : 2.6;

        const lines = layoutRichParagraphLines(
          doc,
          splitStyledSpans(paragraph, [KEVILTON_COMPANY_NAME]),
          printableWidth,
          fontSize
        );
        const blockH = lines.length * lineHeight;
        ensureSpace(blockH);
        drawRichParagraphLines(doc, lines, marginX + dx, cursorY + dy, fontSize, lineHeight);
        cursorY += blockH + spacingAfter;
      });
    }
  };

  if (paginationPlan && paginationPlan.length > 0) {
    paginationPlan.forEach((page, pageIdx) => {
      if (page.entries.length === 0) return;
      if (pageIdx > 0) {
        doc.addPage();
        cursorY = marginY;
      }
      page.entries.forEach((entry) => {
        renderSegmentEntry(entry);
      });
    });
  } else {
    // Fallback automatic A4 pagination if invoked without a preview plan
    const fallbackEntries: A4PageEntry[] = [
      { kind: 'segment', id: 'date' },
      { kind: 'segment', id: 'recipientAddress' },
    ];

    if (content.isPoCertificate) {
      fallbackEntries.push({ kind: 'segment', id: 'subject' });
      fallbackEntries.push({ kind: 'segment', id: 'salutation' });
      if (content.introParagraph1.trim()) {
        fallbackEntries.push({ kind: 'segment', id: 'introParagraph1' });
      }
      if (content.introParagraph2.trim()) {
        fallbackEntries.push({ kind: 'segment', id: 'introParagraph2' });
      }
      if (content.itemsHeader.trim()) {
        fallbackEntries.push({ kind: 'segment', id: 'itemsHeader' });
      }
    } else {
      fallbackEntries.push({ kind: 'segment', id: 'salutation' });
      fallbackEntries.push({ kind: 'segment', id: 'subject' });
      if (content.introParagraph1.trim()) {
        fallbackEntries.push({ kind: 'segment', id: 'introParagraph1' });
      }
    }

    fallbackEntries.push({
      kind: 'itemsTable',
      id: 'itemsTable',
      startRow: 0,
      endRow: rows.length,
      isContinuation: false,
      isLastSlice: true,
    });

    if (content.hasNote && content.noteText.trim()) {
      fallbackEntries.push({ kind: 'segment', id: 'warrantyNote' });
    }

    if (content.bodyParagraphs.length > 0) {
      fallbackEntries.push({
        kind: 'warrantyTerms',
        id: 'warrantyTerms',
        startParagraph: 0,
        endParagraph: content.bodyParagraphs.length,
        isContinuation: false,
      });
    }

    fallbackEntries.push({ kind: 'segment', id: 'closingSignature' });

    fallbackEntries.forEach((entry) => {
      renderSegmentEntry(entry);
    });
  }

  return doc.output('blob');
}
