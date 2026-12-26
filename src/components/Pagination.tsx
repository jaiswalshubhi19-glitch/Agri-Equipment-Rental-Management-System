import { ChevronLeft, ChevronRight } from 'lucide-react';
import type { Language } from '../shared/types.ts';
import { tr } from '../lib/i18n.ts';

export function Pagination({
  page,
  totalItems,
  pageSize,
  onPageChange,
  lang = 'en',
}: {
  page: number;
  totalItems: number;
  pageSize: number;
  onPageChange: (nextPage: number) => void;
  lang?: Language;
}) {
  const totalPages = Math.max(1, Math.ceil(totalItems / pageSize));
  if (totalItems <= pageSize) return null;

  const start = (page - 1) * pageSize + 1;
  const end = Math.min(totalItems, page * pageSize);

  return (
    <nav
      aria-label={tr(lang, 'Pagination', 'पृष्ठ संख्या')}
      className="flex flex-wrap items-center justify-between gap-2 px-5 py-3 hairline-t bg-[var(--bg-subtle)] text-xs"
    >
      <span className="text-[var(--ink-secondary)] font-mono-num">
        {start}–{end} {tr(lang, 'of', 'में से')} {totalItems}
      </span>
      <div className="flex items-center gap-1.5">
        <button
          type="button"
          onClick={() => onPageChange(Math.max(1, page - 1))}
          disabled={page <= 1}
          aria-label={tr(lang, 'Previous page', 'पिछला पृष्ठ')}
          className="btn-secondary py-1 px-2 text-xs disabled:opacity-40"
        >
          <ChevronLeft className="w-3.5 h-3.5" />
          <span className="hidden sm:inline">{tr(lang, 'Prev', 'पिछला')}</span>
        </button>
        <span className="px-2 font-mono-num font-medium text-[var(--ink-primary)]">
          {page} / {totalPages}
        </span>
        <button
          type="button"
          onClick={() => onPageChange(Math.min(totalPages, page + 1))}
          disabled={page >= totalPages}
          aria-label={tr(lang, 'Next page', 'अगला पृष्ठ')}
          className="btn-secondary py-1 px-2 text-xs disabled:opacity-40"
        >
          <span className="hidden sm:inline">{tr(lang, 'Next', 'अगला')}</span>
          <ChevronRight className="w-3.5 h-3.5" />
        </button>
      </div>
    </nav>
  );
}
