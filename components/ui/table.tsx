"use client"

import * as React from "react"
import { ExcelTable } from "@/app/excel-table"

import { uiSlot } from "./ui-slot"
import { cn } from "@/lib/utils"

function Table({ className, ...props }: React.ComponentProps<typeof ExcelTable>) {
  return (
    <div
      data-slot="table-container"
      className="relative w-full overflow-x-auto"
    >
      <ExcelTable
        data-slot="table"
        className={cn("w-full caption-bottom text-sm", className)}
        {...props}
      />
    </div>
  )
}

const TableHeader = uiSlot("thead", "table-header", "")
const TableBody = uiSlot("tbody", "table-body", "")
const TableRow = uiSlot("tr", "table-row", "transition-colors data-[state=selected]:bg-muted")
const TableHead = uiSlot("th", "table-head", "text-left align-middle whitespace-nowrap [&:has([role=checkbox])]:pr-0 [&>[role=checkbox]]:translate-y-[2px]")
const TableCell = uiSlot("td", "table-cell", "align-middle whitespace-nowrap [&:has([role=checkbox])]:pr-0 [&>[role=checkbox]]:translate-y-[2px]")

export {
  Table,
  TableHeader,
  TableBody,
  TableHead,
  TableRow,
  TableCell,
}
