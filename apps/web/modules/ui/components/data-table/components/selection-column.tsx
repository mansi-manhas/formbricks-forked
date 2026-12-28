"use client";

import { ColumnDef } from "@tanstack/react-table";
import { cn } from "@/lib/cn";
import { Checkbox } from "@/modules/ui/components/checkbox";

interface SelectionColumnOptions<T> {
  /** Translated names of the checkboxes, for screen readers. */
  selectAllLabel: string;
  getRowLabel: (row: T) => string;
}

/**
 * The checkbox column. With `options` its labels are translated, a partial selection shows a mixed header,
 * and it fits a `ListTable`. A row the table's `enableRowSelection` refuses is disabled.
 */
export const getSelectionColumn = <T extends object>(options?: SelectionColumnOptions<T>): ColumnDef<T> => {
  const wrapperClass = cn("flex w-full items-center justify-center", !options && "pr-4");
  return {
    id: "select",
    accessorKey: "select",
    size: options ? 40 : 60,
    enableResizing: false,
    header: ({ table }) => (
      <div className={wrapperClass}>
        <Checkbox
          checked={
            table.getIsAllPageRowsSelected() ||
            (options && table.getIsSomePageRowsSelected() ? "indeterminate" : false)
          }
          onCheckedChange={(value) => table.toggleAllPageRowsSelected(!!value)}
          aria-label={options?.selectAllLabel ?? "Select all"}
        />
      </div>
    ),
    cell: ({ row }) => (
      <div className={wrapperClass}>
        <Checkbox
          checked={row.getIsSelected()}
          disabled={!row.getCanSelect()}
          onCheckedChange={(value) => row.toggleSelected(!!value)}
          aria-label={options?.getRowLabel(row.original) ?? "Select row"}
        />
      </div>
    ),
  };
};
