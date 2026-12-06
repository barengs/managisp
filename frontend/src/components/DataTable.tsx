import React from 'react';
import { TablePagination, usePagination } from './TablePagination';

export interface DataColumn<T> {
  key: string;
  header: React.ReactNode;
  align?: 'left' | 'right' | 'center';
  headerClassName?: string;
  cellClassName?: string;
  render: (row: T, index: number) => React.ReactNode;
}

interface DataTableProps<T> {
  columns: DataColumn<T>[];
  data: T[];
  rowKey: (row: T, index: number) => React.Key;
  rowClassName?: (row: T) => string;
  emptyMessage?: React.ReactNode;
  defaultPageSize?: number;
  textSizeClass?: string;
  containerClassName?: string;
}

/**
 * Reusable component-based paginated data table with rows-per-page selector.
 */
export function DataTable<T>({
  columns,
  data,
  rowKey,
  rowClassName,
  emptyMessage = 'Belum ada data.',
  defaultPageSize = 10,
  textSizeClass = 'text-xs',
  containerClassName = 'bg-slate-900 border border-slate-800 rounded-xs overflow-hidden',
}: DataTableProps<T>) {
  const pg = usePagination(data, defaultPageSize);

  return (
    <div className={containerClassName}>
      <div className="overflow-x-auto">
        <table className={`w-full ${textSizeClass} text-left`}>
        <thead className="bg-slate-950 text-slate-400 border-b border-slate-800">
          <tr>
            {columns.map((col) => (
              <th
                key={col.key}
                className={`p-3 ${
                  col.align === 'right' ? 'text-right' : col.align === 'center' ? 'text-center' : ''
                } ${col.headerClassName || ''}`}
              >
                {col.header}
              </th>
            ))}
          </tr>
        </thead>
        <tbody className="divide-y divide-slate-800">
          {pg.paginatedItems.map((row, idx) => (
            <tr key={rowKey(row, idx)} className={rowClassName ? rowClassName(row) : 'hover:bg-slate-800/30'}>
              {columns.map((col) => (
                <td
                  key={col.key}
                  className={`p-3 ${
                    col.align === 'right' ? 'text-right' : col.align === 'center' ? 'text-center' : ''
                  } ${col.cellClassName || ''}`}
                >
                  {col.render(row, idx)}
                </td>
              ))}
            </tr>
          ))}
          {pg.paginatedItems.length === 0 && (
            <tr>
              <td colSpan={columns.length} className="p-6 text-center text-slate-500">
                {emptyMessage}
              </td>
            </tr>
          )}
        </tbody>
      </table>
      </div>
      <TablePagination
        page={pg.page}
        pageSize={pg.pageSize}
        totalItems={pg.totalItems}
        totalPages={pg.totalPages}
        startItem={pg.startItem}
        endItem={pg.endItem}
        onPageChange={pg.setPage}
        onPageSizeChange={pg.setPageSize}
      />
    </div>
  );
}
