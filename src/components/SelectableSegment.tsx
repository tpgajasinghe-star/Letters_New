import React, { useEffect, useRef } from 'react';
import { Check, Move, Pencil, RotateCcw } from 'lucide-react';
import { LetterSegmentId, SegmentOffset } from '../types';

interface SelectableSegmentProps {
  id: LetterSegmentId;
  label: string;
  offset: SegmentOffset;
  isSelected: boolean;
  isEditingText: boolean;
  isPrinting: boolean;
  onSelect: (id: LetterSegmentId) => void;
  onEnterTextEdit: (id: LetterSegmentId) => void;
  onExitTextEdit: () => void;
  onResetOffset: (id: LetterSegmentId) => void;
  children: React.ReactNode;
}

/**
 * Canva-style selectable letter segment wrapper:
 * - Single-click selects the segment (blue outline + floating badge + Arrow-key positioning).
 * - Double-click (or clicking "Edit Text") enters inline text-editing mode for this segment.
 * - Preserves exact X/Y translate offset during Print while hiding all selection UI chrome.
 */
export const SelectableSegment: React.FC<SelectableSegmentProps> = ({
  id,
  label,
  offset,
  isSelected,
  isEditingText,
  isPrinting,
  onSelect,
  onEnterTextEdit,
  onExitTextEdit,
  onResetOffset,
  children,
}) => {
  const containerRef = useRef<HTMLDivElement>(null);
  const wasEditingRef = useRef(false);

  // Focus the first inline editable field when entering text-edit mode on this segment
  useEffect(() => {
    if (isEditingText && !wasEditingRef.current) {
      requestAnimationFrame(() => {
        const el = containerRef.current;
        if (!el) return;
        const active = document.activeElement;
        if (active && el.contains(active) && (active.tagName === 'TEXTAREA' || active.tagName === 'INPUT')) {
          return;
        }
        const firstField = el.querySelector<HTMLTextAreaElement | HTMLInputElement>(
          'textarea, input'
        );
        if (firstField) {
          firstField.focus();
          const len = firstField.value.length;
          try {
            firstField.setSelectionRange(len, len);
          } catch {
            // ignore if selection range unsupported
          }
        }
      });
    }
    wasEditingRef.current = isEditingText;
  }, [isEditingText]);

  const hasOffset = offset.x !== 0 || offset.y !== 0;
  const showSelectionChrome = isSelected && !isPrinting;

  const handleClick = (e: React.MouseEvent<HTMLDivElement>) => {
    e.stopPropagation();
    const target = e.target as HTMLElement;
    // Allow normal text editing interactions when clicking directly inside an active input/textarea or action button
    if (target.closest('button') || target.tagName === 'TEXTAREA' || target.tagName === 'INPUT') {
      if (!isSelected) {
        onSelect(id);
      }
      return;
    }
    onSelect(id);
  };

  const handleDoubleClick = (e: React.MouseEvent<HTMLDivElement>) => {
    e.stopPropagation();
    const target = e.target as HTMLElement;
    if (target.closest('button')) return;
    onEnterTextEdit(id);
  };

  return (
    <div
      ref={containerRef}
      data-segment-id={id}
      onClick={handleClick}
      onDoubleClick={handleDoubleClick}
      style={{
        transform: hasOffset ? `translate(${offset.x}px, ${offset.y}px)` : undefined,
      }}
      className={`letter-segment-wrapper relative transition-shadow rounded-[2px] ${
        showSelectionChrome
          ? isEditingText
            ? 'ring-2 ring-blue-600/85 ring-offset-2 bg-blue-50/15 z-20 print:ring-0 print:ring-offset-0 print:bg-transparent'
            : 'ring-2 ring-blue-500 ring-offset-2 z-20 cursor-move print:ring-0 print:ring-offset-0'
          : !isPrinting
            ? 'hover:outline hover:outline-1 hover:outline-dashed hover:outline-blue-400/75 hover:outline-offset-2 cursor-pointer print:hover:outline-none'
            : ''
      }`}
    >
      {/* Floating Canva-style Segment Badge (hidden in Print/PDF) */}
      {showSelectionChrome && (
        <div
          onClick={(e) => e.stopPropagation()}
          onDoubleClick={(e) => e.stopPropagation()}
          style={{
            fontFamily:
              "'Plus Jakarta Sans', -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif",
          }}
          className="no-print print:hidden absolute -top-7 left-0 z-30 inline-flex items-center gap-1.5 px-2 py-0.5 rounded-md bg-[#0066FF] text-white text-[10px] font-semibold shadow-md whitespace-nowrap select-none"
        >
          <span className="inline-flex items-center gap-1">
            <Move className="w-2.5 h-2.5 opacity-90" />
            <span>{label}</span>
          </span>

          <span className="opacity-50">|</span>

          <span className="font-mono text-[9.5px] opacity-95 tabular-nums">
            X:{offset.x}px Y:{offset.y}px
          </span>

          <span className="opacity-50">|</span>

          {isEditingText ? (
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                onExitTextEdit();
              }}
              className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded bg-white/20 hover:bg-white/30 text-white transition-colors cursor-pointer"
              title="Finish text editing and return to arrow-key positioning (Esc)"
            >
              <Check className="w-2.5 h-2.5" />
              <span>Done</span>
            </button>
          ) : (
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                onEnterTextEdit(id);
              }}
              className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded bg-white/15 hover:bg-white/25 text-white transition-colors cursor-pointer"
              title="Double-click or press Edit Text to edit wording"
            >
              <Pencil className="w-2.5 h-2.5" />
              <span>Edit Text</span>
            </button>
          )}

          {hasOffset && (
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                onResetOffset(id);
              }}
              className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded bg-white/15 hover:bg-white/30 text-white transition-colors cursor-pointer"
              title="Reset this segment back to (0, 0)"
            >
              <RotateCcw className="w-2.5 h-2.5" />
              <span>Reset</span>
            </button>
          )}
        </div>
      )}

      {children}
    </div>
  );
};
