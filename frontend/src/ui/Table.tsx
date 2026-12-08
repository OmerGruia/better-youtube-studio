import React, { useMemo } from 'react';
import { ArrowDown, ArrowUp, ArrowUpDown, ChevronLeft, ChevronRight } from 'lucide-react';

export type TableWidthSpec =
  | { kind: 'pixel'; width: number }
  | { kind: 'proportional'; weight: number; minWidth?: number };

export function pixel(width: number): TableWidthSpec {
  return { kind: 'pixel', width };
}

export function proportional(
  weight: number,
  options?: { minWidth?: number },
): TableWidthSpec {
  return { kind: 'proportional', weight, minWidth: options?.minWidth };
}

export interface TableColumn<T> {
  key: string;
  header: React.ReactNode;
  sortable?: boolean;
  align?: 'start' | 'end' | 'center';
  width?: TableWidthSpec;
  renderCell: (row: T, index: number) => React.ReactNode;
}

export type TableSortDirection = 'ascending' | 'descending';

export type TableSortState<K extends string = string> = Array<{
  sortKey: K;
  direction: TableSortDirection;
}>;

export interface TableSortableConfig<T> {
  sort: TableSortState<string>;
  onSortChange: (nextSort: TableSortState<string>) => void;
  sortedData?: T[];
}

export interface TablePaginationConfig {
  page: number;
  onPageChange: (nextPage: number) => void;
  totalItems: number;
  pageSize: number;
  onPageSizeChange?: (nextSize: number) => void;
  pageSizeOptions?: number[];
}

export function clampTablePage(page: number, totalItems: number, pageSize: number): number {
  const safeSize = Math.max(1, pageSize);
  const totalPages = Math.max(1, Math.ceil(Math.max(0, totalItems) / safeSize));
  return Math.min(Math.max(1, page), totalPages);
}

export function sortTableRows<T>(
  data: T[],
  sort: TableSortState<string>,
  comparators: Record<string, (a: T, b: T) => number>,
): T[] {
  if (!sort.length) return data;
  const active = sort[0];
  const cmp = comparators[active.sortKey];
  if (!cmp) return data;
  const dir = active.direction === 'descending' ? -1 : 1;
  return [...data].sort((a, b) => dir * cmp(a, b));
}

export function useTableSortableState<T>({
  data,
  sort,
  onSortChange,
  comparators,
}: {
  data: T[];
  sort: TableSortState<string>;
  onSortChange: (nextSort: TableSortState<string>) => void;
  comparators: Record<string, (a: T, b: T) => number>;
}): { sortedData: T[]; sortConfig: TableSortableConfig<T> } {
  const sortedData = useMemo(
    () => sortTableRows(data, sort, comparators),
    [data, sort, comparators],
  );
  const sortConfig = useMemo<TableSortableConfig<T>>(
    () => ({ sort, onSortChange, sortedData }),
    [sort, onSortChange, sortedData],
  );
  return { sortedData, sortConfig };
}

export function useTableSortable<T>(config: TableSortableConfig<T>): TableSortableConfig<T> {
  return config;
}

export function useTablePagination<T = unknown>(
  config: TablePaginationConfig,
): TablePaginationConfig & { _phantom?: T } {
  return config;
}

export interface TableProps<T> {
  data: T[];
  columns: TableColumn<T>[];
  idKey: keyof T & string;
  density?: 'compact' | 'balanced' | 'relaxed';
  dividers?: 'rows' | 'grid' | 'none';
  hasHover?: boolean;
  rowCount?: number;
  rowIndexStart?: number;
  plugins?: {
    sort?: TableSortableConfig<T>;
    pagination?: TablePaginationConfig;
  };
  emptyState?: React.ReactNode;
}

function getColumnStyle(width?: TableWidthSpec): React.CSSProperties | undefined {
  if (!width) return undefined;
  if (width.kind === 'pixel') {
    return { width: width.width, minWidth: width.width };
  }
  return { minWidth: width.minWidth ?? 120 };
}

export function Table<T extends object>({
  data,
  columns,
  idKey,
  density = 'balanced',
  dividers = 'rows',
  hasHover = false,
  rowCount,
  rowIndexStart = 1,
  plugins,
  emptyState,
}: TableProps<T>) {
  const sortPlugin = plugins?.sort;
  const paginationPlugin = plugins?.pagination;
  const activeSort = sortPlugin?.sort?.[0];

  const handleHeaderSort = (colKey: string) => {
    if (!sortPlugin) return;
    if (activeSort?.sortKey === colKey) {
      const nextDir: TableSortDirection =
        activeSort.direction === 'descending' ? 'ascending' : 'descending';
      sortPlugin.onSortChange([{ sortKey: colKey, direction: nextDir }]);
    } else {
      sortPlugin.onSortChange([{ sortKey: colKey, direction: 'descending' }]);
    }
  };

  if (data.length === 0 && emptyState) {
    return <div className="st-table-empty">{emptyState}</div>;
  }

  const totalItems = paginationPlugin?.totalItems ?? rowCount ?? data.length;
  const pageSize = paginationPlugin?.pageSize ?? Math.max(1, data.length);
  const totalPages = Math.max(1, Math.ceil(totalItems / Math.max(1, pageSize)));
  const currentPage = paginationPlugin
    ? clampTablePage(paginationPlugin.page, totalItems, pageSize)
    : 1;
  const rangeStart = totalItems === 0 ? 0 : rowIndexStart;
  const rangeEnd = totalItems === 0 ? 0 : Math.min(totalItems, rangeStart + data.length - 1);

  return (
    <div className="st-table-root" data-density={density} data-dividers={dividers}>
      <div className="st-table-wrap">
        <table className={`st-table ${hasHover ? 'has-hover' : ''}`}>
          <thead>
            <tr>
              {columns.map((col) => {
                const isSorted = activeSort?.sortKey === col.key;
                const align = col.align ?? 'start';
                return (
                  <th
                    key={col.key}
                    scope="col"
                    className={`st-table-th st-table-align--${align}`}
                    style={getColumnStyle(col.width)}
                    aria-sort={
                      col.sortable
                        ? isSorted
                          ? activeSort.direction
                          : 'none'
                        : undefined
                    }
                  >
                    {col.sortable && sortPlugin ? (
                      <button
                        type="button"
                        className={`st-table-sort-btn ${isSorted ? 'is-sorted' : ''}`}
                        onClick={() => handleHeaderSort(col.key)}
                      >
                        <span>{col.header}</span>
                        {isSorted ? (
                          activeSort.direction === 'descending' ? (
                            <ArrowDown size={12} strokeWidth={2.2} aria-hidden="true" />
                          ) : (
                            <ArrowUp size={12} strokeWidth={2.2} aria-hidden="true" />
                          )
                        ) : (
                          <ArrowUpDown size={11} className="st-table-sort-idle" aria-hidden="true" />
                        )}
                      </button>
                    ) : (
                      col.header
                    )}
                  </th>
                );
              })}
            </tr>
          </thead>
          <tbody>
            {data.map((row, idx) => {
              const rawId = (row as Record<string, unknown>)[idKey];
              const rowId = rawId !== undefined ? String(rawId) : String(idx);
              return (
                <tr key={rowId} className="st-table-tr">
                  {columns.map((col) => {
                    const align = col.align ?? 'start';
                    return (
                      <td
                        key={col.key}
                        className={`st-table-td st-table-align--${align}`}
                        style={getColumnStyle(col.width)}
                      >
                        {col.renderCell(row, idx)}
                      </td>
                    );
                  })}
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      {paginationPlugin && (
        <div className="st-table-footer">
          <div className="st-table-footer-info tabular-nums">
            Showing {rangeStart}–{rangeEnd} of {totalItems}
          </div>

          <div className="st-table-footer-controls">
            {paginationPlugin.onPageSizeChange && paginationPlugin.pageSizeOptions && (
              <label className="st-table-pagesize">
                <span>Rows</span>
                <select
                  aria-label="Rows per page"
                  value={paginationPlugin.pageSize}
                  onChange={(e) => paginationPlugin.onPageSizeChange?.(Number(e.target.value))}
                >
                  {paginationPlugin.pageSizeOptions.map((opt) => (
                    <option key={opt} value={opt}>
                      {opt}
                    </option>
                  ))}
                </select>
              </label>
            )}

            <div className="st-pagination st-pagination--sm">
              <button
                type="button"
                className="st-icon-btn st-icon-btn--sm st-btn--secondary"
                disabled={currentPage <= 1}
                aria-label="Previous page"
                onClick={() => paginationPlugin.onPageChange(Math.max(1, currentPage - 1))}
              >
                <ChevronLeft size={14} />
              </button>
              <span className="st-pagination-count tabular-nums">
                {currentPage} / {totalPages}
              </span>
              <button
                type="button"
                className="st-icon-btn st-icon-btn--sm st-btn--secondary"
                disabled={currentPage >= totalPages}
                aria-label="Next page"
                onClick={() => paginationPlugin.onPageChange(Math.min(totalPages, currentPage + 1))}
              >
                <ChevronRight size={14} />
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
