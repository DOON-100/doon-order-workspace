import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { build } from 'esbuild';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';

const output = path.resolve('test-output', 'ar-invoice-ledger-filter-' + process.pid);
await fs.mkdir(output, { recursive: true });
const file = path.join(output, 'panel.mjs');
await build({
  stdin: {
    contents: `export { ArInvoiceLedgerPanel } from './app/ar-invoice-ledger-panel';
              export { FilterContext } from './app/excel-table';`,
    resolveDir: process.cwd(),
    loader: 'ts',
  },
  bundle: true,
  outfile: file,
  platform: 'node',
  format: 'esm',
  packages: 'external',
  jsx: 'automatic',
  alias: { '@': process.cwd() },
  loader: { '.css': 'empty' },
  plugins: [{ name: 'invoice-column-conditions', setup(builder) {
    builder.onResolve({ filter: /^(\.\/excel-table|\.\/app\/excel-table)$/ }, () => ({ path: 'filters', namespace: 'invoice-test' }));
    builder.onLoad({ filter: /^filters$/, namespace: 'invoice-test' }, () => ({
      contents: `
        import { createContext, createElement, useContext } from 'react';
        import { matchesExcelFilters } from '@/lib/excel-filters';
        export const FilterContext = createContext({});
        export function ExcelTable({ children }) { return createElement('table', null, children); }
        export function useExcelColumnFilters(records, getValues) {
          const filters = useContext(FilterContext);
          return { filters, rows: records.filter(row => matchesExcelFilters(getValues(row), filters)) };
        }
      `,
      resolveDir: process.cwd(),
    }));
  } }],
});

const { ArInvoiceLedgerPanel, FilterContext } = await import(pathToFileURL(file).href);
const makeInvoice = (index, overrides = {}) => ({
  id: 'invoice-' + index,
  invoiceNo: 'SYNTHETIC-' + String(index).padStart(3, '0'),
  invoiceDate: '2026-12-01',
  customerId: 'synthetic-customer',
  sourceSheet: 'Synthetic worksheet',
  documentType: 'Invoice',
  sourceVersion: 1,
  currency: 'USD',
  amountCents: 1_000,
  receivedCents: 1_000,
  balanceCents: 0,
  status: 'confirmed',
  paymentStatus: 'paid',
  issues: [],
  ...overrides,
});
const invoices = [
  ...Array.from({ length: 20 }, (_, i) => makeInvoice(i + 1)),
  makeInvoice(21, { invoiceDate: '2026-12-07', amountCents: 12_000, receivedCents: 0, balanceCents: 12_000, paymentStatus: 'unpaid' }),
  makeInvoice(22, { invoiceDate: '2026-12-08', amountCents: 10_001, receivedCents: 5_001, balanceCents: 5_000, currency: 'EUR', paymentStatus: 'partial' }),
  makeInvoice(23, { invoiceDate: '2026-12-07', amountCents: 12_000, receivedCents: 0, balanceCents: 12_000, status: 'pending' }),
  makeInvoice(24, { invoiceDate: '', amountCents: null, receivedCents: null, balanceCents: null, status: 'pending' }),
  makeInvoice(25, { invoiceDate: '2026-02-30', amountCents: 0, receivedCents: 0, balanceCents: 0 }),
];
const before = JSON.stringify(invoices);
const cache = new QueryClient({ defaultOptions: { queries: { staleTime: Infinity } } });
cache.setQueryData(['ar-invoice-ledger', 'viewer', '', '', ''], {
  customers: [{ id: 'synthetic-customer', customer: 'Synthetic customer', customerCode: 'SYN' }],
  invoices,
  attachments: [],
  batches: [],
  statements: [],
  canWrite: true,
});
function render(filters = {}, readOnly = true) {
  return renderToStaticMarkup(createElement(QueryClientProvider, { client: cache },
    createElement(FilterContext.Provider, { value: filters },
      createElement(ArInvoiceLedgerPanel, { data: { me: { id: 'viewer' } }, readOnly }))));
}
const invoiceNumbers = (markup) => markup.match(/SYNTHETIC-\d+/g) || [];

const firstPage = render();
assert.match(firstPage, /<th>发票日期<\/th>/);
assert.equal(invoiceNumbers(firstPage).length, 20);
assert(!firstPage.includes('SYNTHETIC-021'));
assert.doesNotMatch(firstPage, /导入历史发票|上传付款凭证|生成 STATEMENT 草稿/);
assert.match(render({}, false), /导入历史发票/);

const above100 = { kind: 'number', operator: 'gt', value: '100' };
const date = { kind: 'date', operator: 'equals', value: '2026-12-07' };
const zero = { kind: 'number', operator: 'equals', value: '0' };
const filtered = render({ 1: date, 2: above100, 3: zero, 4: above100 });
assert.deepEqual(invoiceNumbers(filtered), ['SYNTHETIC-021'], 'Combined conditions find an invoice beyond the original first page without treating pending receipts as zero.');
assert.match(filtered, /USD 120\.00/);
assert.match(filtered, /USD 0\.00/);
assert.deepEqual(invoiceNumbers(render({ 2: ['USD 120.00'] })), ['SYNTHETIC-021', 'SYNTHETIC-023'], 'Displayed currency labels still work for value selection.');
assert.deepEqual(invoiceNumbers(render({ 1: { kind: 'date', operator: 'between', value: '2026-12-07', to: '2026-12-08' }, 2: above100 })), ['SYNTHETIC-021', 'SYNTHETIC-022', 'SYNTHETIC-023']);
assert.deepEqual(invoiceNumbers(render({ 1: { kind: 'blank', operator: 'empty' } })), ['SYNTHETIC-024']);
assert.deepEqual(invoiceNumbers(render({ 2: zero })), ['SYNTHETIC-025']);
assert.deepEqual(invoiceNumbers(render({ 0: { kind: 'text', operator: 'contains', value: 'Synthetic worksheet' }, 1: date })), ['SYNTHETIC-021', 'SYNTHETIC-023']);
assert.equal(JSON.stringify(invoices), before);
console.log('PASS invoice ledger filters combine raw dates and original-currency amounts before paging, preserving value labels and pending amounts.');
