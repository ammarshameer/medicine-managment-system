import React, { useEffect, useMemo, useState } from 'react';
import {
  ChevronLeft,
  ChevronRight,
  ChevronsLeft,
  ChevronsRight
} from 'lucide-react';
import { useTranslation } from '../i18n';

export const PER_PAGE_OPTIONS = [10, 20, 50, 100];

function getPageItems(currentPage, totalPages) {
  if (totalPages <= 0) return [];
  if (totalPages <= 7) {
    return Array.from({ length: totalPages }, (_, index) => index + 1);
  }

  const siblingCount = 1;
  const leftSibling = Math.max(currentPage - siblingCount, 1);
  const rightSibling = Math.min(currentPage + siblingCount, totalPages);
  const showLeftEllipsis = leftSibling > 2;
  const showRightEllipsis = rightSibling < totalPages - 1;

  if (!showLeftEllipsis && showRightEllipsis) {
    const leftRange = Array.from(
      { length: 3 + siblingCount * 2 },
      (_, i) => i + 1
    );
    return [...leftRange, 'ellipsis', totalPages];
  }

  if (showLeftEllipsis && !showRightEllipsis) {
    const rightRange = Array.from(
      { length: 3 + siblingCount * 2 },
      (_, i) => totalPages - (3 + siblingCount * 2) + 1 + i
    );
    return [1, 'ellipsis', ...rightRange];
  }

  const middleRange = Array.from(
    { length: rightSibling - leftSibling + 1 },
    (_, i) => leftSibling + i
  );
  return [1, 'ellipsis', ...middleRange, 'ellipsis', totalPages];
}

export const Pagination = ({
  currentPage = 1,
  totalPages = 0,
  totalRecords,
  pageSize = 10,
  onPageChange,
  onPerPageChange,
  firstRowRef,
  className = ''
}) => {
  const { t } = useTranslation();

  const safeTotalPages = Math.max(0, Number(totalPages) || 0);
  const safeCurrentPage = Math.min(
    Math.max(Number(currentPage) || 1, 1),
    Math.max(safeTotalPages, 1)
  );
  const safePageSize = Number(pageSize) || 10;

  const [jumpValue, setJumpValue] = useState(String(safeCurrentPage));

  useEffect(() => {
    setJumpValue(String(safeCurrentPage));
  }, [safeCurrentPage]);

  const derivedStart =
    totalRecords != null && totalRecords > 0
      ? (safeCurrentPage - 1) * safePageSize + 1
      : 0;
  const derivedEnd =
    totalRecords != null
      ? Math.min(safeCurrentPage * safePageSize, totalRecords)
      : 0;

  const pageItems = useMemo(
    () => getPageItems(safeCurrentPage, safeTotalPages),
    [safeCurrentPage, safeTotalPages]
  );

  const canGoPrev = safeCurrentPage > 1 && safeTotalPages > 0;
  const canGoNext = safeCurrentPage < safeTotalPages && safeTotalPages > 0;

  const scrollToFirstRow = () => {
    firstRowRef?.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
  };

  const handlePageChange = (nextPage) => {
    if (!Number.isFinite(nextPage) || nextPage < 1) return;
    if (safeTotalPages > 0 && nextPage > safeTotalPages) return;
    if (nextPage === safeCurrentPage) return;
    scrollToFirstRow();
    onPageChange?.(nextPage);
  };

  const commitJump = () => {
    const parsed = Number.parseInt(jumpValue, 10);
    if (!Number.isFinite(parsed)) {
      setJumpValue(String(safeCurrentPage));
      return;
    }
    const nextPage = Math.min(Math.max(parsed, 1), Math.max(safeTotalPages, 1));
    setJumpValue(String(nextPage));
    handlePageChange(nextPage);
  };

  const handlePerPageSelect = (e) => {
    const nextLimit = Number.parseInt(e.target.value, 10);
    if (!Number.isFinite(nextLimit) || nextLimit <= 0) return;
    onPerPageChange?.(nextLimit);
    if (safeCurrentPage !== 1) {
      onPageChange?.(1);
    }
  };

  if (totalRecords === 0 && safeTotalPages === 0) {
    return null;
  }

  return (
    <nav
      aria-label={t('Pagination')}
      className={`flex flex-col gap-3 border-t border-gray-200 bg-white px-4 py-3 text-sm text-gray-600 lg:flex-row lg:items-center lg:justify-between ${className}`}
    >
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
        {onPerPageChange && (
          <div className="flex items-center gap-2">
            <label
              htmlFor="pagination-rows-per-page"
              className="whitespace-nowrap text-sm font-medium text-gray-700"
            >
              {t('Rows per page')}
            </label>
            <select
              id="pagination-rows-per-page"
              value={String(safePageSize)}
              onChange={handlePerPageSelect}
              aria-label={t('Rows per page')}
              className="h-8 w-[76px] rounded-md border border-gray-300 bg-white px-2 text-sm text-gray-700 focus:border-blue-500 focus:outline-none focus:ring-1 focus:ring-blue-500"
            >
              {PER_PAGE_OPTIONS.map((opt) => (
                <option key={opt} value={String(opt)}>
                  {opt}
                </option>
              ))}
            </select>
          </div>
        )}

        {totalRecords != null && (
          <p className="whitespace-nowrap text-sm text-gray-600">
            {t('Showing')} <span className="font-medium text-gray-900">{derivedStart}</span>–
            <span className="font-medium text-gray-900">{derivedEnd}</span> {t('of')}{' '}
            <span className="font-medium text-gray-900">{totalRecords}</span>
          </p>
        )}

        <p className="whitespace-nowrap text-sm text-gray-600">
          {t('Page')}{' '}
          <span className="font-medium text-gray-900">
            {safeTotalPages === 0 ? 0 : safeCurrentPage}
          </span>{' '}
          {t('of')}{' '}
          <span className="font-medium text-gray-900">{safeTotalPages}</span>
        </p>
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <div className="flex items-center gap-1">
          <button
            type="button"
            aria-label={t('Go to first page')}
            onClick={() => handlePageChange(1)}
            disabled={!canGoPrev}
            className="inline-flex h-8 w-8 items-center justify-center rounded-md border border-gray-300 bg-white text-gray-700 transition-colors hover:border-blue-500 hover:bg-blue-50 hover:text-blue-600 disabled:cursor-not-allowed disabled:opacity-40"
          >
            <ChevronsLeft className="h-4 w-4 rtl:rotate-180" />
          </button>
          <button
            type="button"
            aria-label={t('Go to previous page')}
            onClick={() => handlePageChange(safeCurrentPage - 1)}
            disabled={!canGoPrev}
            className="inline-flex h-8 w-8 items-center justify-center rounded-md border border-gray-300 bg-white text-gray-700 transition-colors hover:border-blue-500 hover:bg-blue-50 hover:text-blue-600 disabled:cursor-not-allowed disabled:opacity-40"
          >
            <ChevronLeft className="h-4 w-4 rtl:rotate-180" />
          </button>

          <div className="mx-1 flex items-center gap-0.5">
            {pageItems.map((item, index) =>
              item === 'ellipsis' ? (
                <span
                  key={`ellipsis-${index}`}
                  className="inline-flex h-8 min-w-[2rem] items-center justify-center px-1 text-sm font-medium text-gray-400"
                  aria-hidden="true"
                >
                  …
                </span>
              ) : (
                <button
                  type="button"
                  key={item}
                  aria-label={`${t('Page')} ${item}`}
                  aria-current={item === safeCurrentPage ? 'page' : undefined}
                  onClick={() => handlePageChange(item)}
                  className={`inline-flex h-8 min-w-[2rem] items-center justify-center rounded-md px-2 text-sm font-medium transition-colors ${
                    item === safeCurrentPage
                      ? 'bg-blue-600 text-white shadow-sm'
                      : 'text-gray-700 hover:bg-blue-50 hover:text-blue-600'
                  }`}
                >
                  {item}
                </button>
              )
            )}
          </div>

          <button
            type="button"
            aria-label={t('Go to next page')}
            onClick={() => handlePageChange(safeCurrentPage + 1)}
            disabled={!canGoNext}
            className="inline-flex h-8 w-8 items-center justify-center rounded-md border border-gray-300 bg-white text-gray-700 transition-colors hover:border-blue-500 hover:bg-blue-50 hover:text-blue-600 disabled:cursor-not-allowed disabled:opacity-40"
          >
            <ChevronRight className="h-4 w-4 rtl:rotate-180" />
          </button>
          <button
            type="button"
            aria-label={t('Go to last page')}
            onClick={() => handlePageChange(safeTotalPages)}
            disabled={!canGoNext}
            className="inline-flex h-8 w-8 items-center justify-center rounded-md border border-gray-300 bg-white text-gray-700 transition-colors hover:border-blue-500 hover:bg-blue-50 hover:text-blue-600 disabled:cursor-not-allowed disabled:opacity-40"
          >
            <ChevronsRight className="h-4 w-4 rtl:rotate-180" />
          </button>
        </div>

        <div className="flex items-center gap-2 border-s border-gray-300 ps-2">
          <label
            htmlFor="pagination-jump-page"
            className="whitespace-nowrap text-sm font-medium text-gray-700"
          >
            {t('Go to')}
          </label>
          <input
            id="pagination-jump-page"
            type="number"
            min={1}
            max={Math.max(safeTotalPages, 1)}
            value={jumpValue}
            onChange={(e) => setJumpValue(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault();
                commitJump();
              }
            }}
            aria-label={t('Jump to page number')}
            className="h-8 w-14 rounded-md border border-gray-300 bg-white px-2 text-center text-sm text-gray-700 focus:border-blue-500 focus:outline-none focus:ring-1 focus:ring-blue-500"
          />
          <button
            type="button"
            onClick={commitJump}
            disabled={safeTotalPages <= 0}
            className="inline-flex h-8 items-center justify-center rounded-md bg-blue-600 px-3 text-sm font-medium text-white transition-colors hover:bg-blue-700 disabled:cursor-not-allowed disabled:opacity-40"
          >
            {t('Go')}
          </button>
        </div>
      </div>
    </nav>
  );
};

export default Pagination;

