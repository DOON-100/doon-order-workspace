'use client';
import { Button as SharedButton } from '@/components/ui/button';
import { Input as SharedInput } from '@/components/ui/input';
import { Textarea as SharedTextarea } from '@/components/ui/textarea';
import { Badge as SharedBadge } from '@/components/ui/badge';
import { Card as SharedCard, CardContent as SharedCardContent } from '@/components/ui/card';
import { CustomerProjectRecordDialog } from './customer-project-record-dialog';
import { Field as FormField } from './ui';
import { clientId } from '@/lib/client-id';
import { useEffect, useMemo, useRef, useState } from 'react';
import { ExcelTable, useExcelColumnFilters } from './excel-table';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowUpRight, CheckCircle2, Download, FileText, Paperclip, RefreshCw, Upload, X } from 'lucide-react';
import type { ExcelFilterValue } from '@/lib/excel-filters';
import type { WorkspaceNavigate } from '@/lib/handoff-navigation';
import { request, dateTime } from './ui';
import { downloadBusinessTeamFile } from './business-team-client';
import { useBusinessTeamScope } from './business-team-context';
type Customer = {
    id: string;
    customer: string;
    customerCode: string;
};
type Invoice = {
    id: string;
    version: number;
    sourceVersion: number;
    customerId: string;
    batchId: string;
    invoiceNo: string;
    documentType: string;
    invoiceDate: string;
    currency: string;
    amountCents: number | null;
    receivedCents: number | null;
    balanceCents: number | null;
    sourceSheet: string;
    sourceCells: unknown;
    remarks: string;
    note: string;
    issues: string[];
    status: 'pending' | 'confirmed';
    paymentStatus: 'pending' | 'unpaid' | 'partial' | 'paid';
    paymentRemark: string;
    proofCount: number;
};
type Attachment = {
    id: string;
    invoiceId?: string;
    batchId?: string;
    category: string;
    filename: string;
    size: number;
    hash?: string;
    note?: string;
};
type Statement = {
    id: string;
    customerId: string;
    currency: string;
    asOf: string;
    status: string;
    createdAt?: string;
    accountSummary?: { totalsByCurrency: Record<string, { knownNetBalanceCents: number; netBalanceCents: number | null; knownAdvanceCents: number }> };
    customerProfileSnapshot?: {
        version?: number;
    };
    totals: {
        knownAmountCents: number;
        confirmedAmountCents: number;
        confirmedReceivedCents: number;
        confirmedBalanceCents: number;
        pendingCount: number;
        duplicateCount: number;
    };
    issues: string[];
};
type Batch = {
    id: string;
    filename: string;
    sourceAsOf?: string;
    sourceCutoff?: number | string;
    issues?: string[];
    statementRows?: unknown[];
};
type Feed = {
    customers: Customer[];
    invoices: Invoice[];
    attachments: Attachment[];
    batches: Batch[];
    statements: Statement[];
    canWrite: boolean;
};
type ImportManifest = {
    customerId?: string;
    sourceCutoff?: number | string;
    sourceAsOf?: string;
    invoices: Partial<Invoice>[];
    statementRows: unknown[];
    issues?: string[];
    [key: string]: unknown;
};
type Editor = {
    invoice: Invoice;
    mode: 'details' | 'note' | 'proof' | 'reconcile';
};
const paymentLabels = { pending: '未核对', unpaid: '未收款', partial: '部分收款', paid: '历史净应收已收' };
const pageSize = 20;
const today = () => new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Shanghai', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
const money = (value: unknown, currency = '') => typeof value === 'number' && Number.isFinite(value)
    ? `${currency ? currency + ' ' : ''}${(value / 100).toLocaleString('zh-CN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}` : '待核对';
function moneyFilterValue(cents: number | null, currency: string): ExcelFilterValue {
    const raw = cents != null && Number.isFinite(cents) ? cents / 100 : null;
    return { excelFilterValue: true, display: money(cents, currency), raw, type: raw === null ? 'unknown' : 'number' };
}
const invoiceDateLabel = (value: string) => value || '日期待核对';
const textValue = (value: unknown): string => value == null || value === '' ? '—' : typeof value === 'object' ? JSON.stringify(value) : String(value);
const sourceCells = (value: unknown) => Array.isArray(value) ? value.map(textValue).join('、') : value && typeof value === 'object' ? Object.entries(value).map(([key, cell]) => `${key}: ${textValue(cell)}`).join('；') : textValue(value);
function decimalCents(value: string): number | null {
    if (!/^\d+(\.\d{1,2})?$/.test(value.trim()))
        return null;
    const [integer, decimal = ''] = value.trim().split('.');
    const cents = Number(integer) * 100 + Number(decimal.padEnd(2, '0'));
    return Number.isSafeInteger(cents) ? cents : null;
}
function Status({ invoice }: {
    invoice: Invoice;
}) {
    const state = invoice.status === 'pending' ? 'pending' : invoice.paymentStatus;
    return <SharedBadge variant="secondary">{paymentLabels[state] || '未核对'}</SharedBadge>;
}
export function ArInvoiceLedgerPanel({ data, onNavigate, initialCustomerId = '', initialInvoiceId = '', readOnly = false }: {
    data: {
        me?: {
            id?: string;
        };
        arModuleAccess?: { scopeKey?: string };
        revision?: unknown;
    };
    onNavigate?: WorkspaceNavigate;
    initialCustomerId?: string;
    initialInvoiceId?: string;
    readOnly?: boolean;
}) {
    const client = useQueryClient(), scope = useBusinessTeamScope(), teamId = scope?.teamId || '';
    const [customerId, setCustomerId] = useState(initialCustomerId), [currency, setCurrency] = useState(''), [status, setStatus] = useState(''), [search, setSearch] = useState(''), [page, setPage] = useState(0);
    const [error, setError] = useState(''), [message, setMessage] = useState(''), [busy, setBusy] = useState(false), [downloading, setDownloading] = useState(false);
    const [editor, setEditor] = useState<Editor | null>(null), [note, setNote] = useState(''), [proof, setProof] = useState<File | null>(null), [received, setReceived] = useState(''), [reason, setReason] = useState(''), [verified, setVerified] = useState(false);
    const [importOpen, setImportOpen] = useState(false), [manifest, setManifest] = useState<ImportManifest | null>(null), [manifestName, setManifestName] = useState(''), [workbook, setWorkbook] = useState<File | null>(null), [importVerified, setImportVerified] = useState(false);
    const [asOf, setAsOf] = useState(today), [statementCurrency, setStatementCurrency] = useState('USD');
    const inflight = useRef(false), retry = useRef<{
        key: string;
        token: string;
    } | null>(null), importRead = useRef(0);
    const params = new URLSearchParams({ customerId, teamId });
    const scopeKey = data.arModuleAccess?.scopeKey || '';
    const query = useQuery<Feed>({ queryKey: ['ar-invoice-ledger', data.me?.id, scopeKey, teamId, customerId], queryFn: ({ signal }) => request('ar-invoice-data?' + params, undefined, { signal }) });
    const feed = query.data, canWrite = !readOnly && !!feed?.canWrite, invoices = feed?.invoices || [];
    const selectedCustomer = feed?.customers.find(customer => customer.id === customerId);
    const baseRows = useMemo(() => invoices.filter(invoice => (!currency || invoice.currency === currency) && (!status || (invoice.status === 'pending' ? 'pending' : invoice.paymentStatus) === status) && (!search || [invoice.invoiceNo, invoice.sourceSheet, invoice.remarks, invoice.note, invoice.paymentRemark].join(' ').toLowerCase().includes(search.toLowerCase()))), [invoices, currency, status, search]);
    const currencies = Array.from(new Set(invoices.map(invoice => invoice.currency).filter(Boolean))).sort();
    const customerLabel = (id: string) => { const customer = feed?.customers.find(item => item.id === id); return customer ? [customer.customerCode, customer.customer].filter(Boolean).join(' · ') : '客户待核对'; };
    const columnModel = useExcelColumnFilters(baseRows, invoice => [
        [invoice.invoiceNo, !customerId ? customerLabel(invoice.customerId) : '', invoice.documentType || '类型待核对', `源版本 ${invoice.sourceVersion || 1}`, invoice.sourceSheet].filter(Boolean).join(' · '),
        { excelFilterValue: true, display: invoiceDateLabel(invoice.invoiceDate), raw: invoice.invoiceDate, type: invoice.invoiceDate ? 'date' : 'blank' } satisfies ExcelFilterValue,
        moneyFilterValue(invoice.amountCents, invoice.currency),
        moneyFilterValue(invoice.status === 'pending' ? null : invoice.receivedCents, invoice.currency),
        moneyFilterValue(invoice.status === 'pending' ? null : invoice.balanceCents, invoice.currency),
        [paymentLabels[invoice.status === 'pending' ? 'pending' : invoice.paymentStatus], invoice.paymentRemark || '等待历史实收核对', invoice.note, invoice.issues?.length ? `${invoice.issues.length} 项待核查` : ''].filter(Boolean).join(' '),
        `${invoice.proofCount || 0} 份付款凭证`,
    ]);
    const filtered = columnModel.rows, pages = Math.max(1, Math.ceil(filtered.length / pageSize)), currentPage = Math.min(page, pages - 1);
    const columnFilterKey = JSON.stringify(columnModel.filters);
    useEffect(() => setPage(0), [columnFilterKey]);
    useEffect(() => columnModel.clearFilters(), [customerId, teamId]);
    const currentInvoice = editor && invoices.find(invoice => invoice.id === editor.invoice.id);
    const editorStale = !!editor && (!currentInvoice || currentInvoice.version !== editor.invoice.version);
    useEffect(() => setPage(0), [customerId, currency, status, search, teamId]);
    const openedInitialInvoice = useRef(false);
    useEffect(() => {
        if (!openedInitialInvoice.current && initialInvoiceId && feed) {
            openedInitialInvoice.current = true;
            const invoice = invoices.find(row => row.id === initialInvoiceId);
            if (invoice)
                openInvoice(invoice);
            else
                setError('该原发票在当前授权范围内不可读取，请回总表核对来源。');
        }
    }, [feed, initialInvoiceId, invoices]);
    async function mutate(action: string, body: Record<string, unknown> | FormData, key: string, success: string) {
        if (inflight.current || !canWrite)
            return false;
        inflight.current = true;
        setBusy(true);
        setError('');
        setMessage('');
        if (retry.current?.key !== key)
            retry.current = { key, token: clientId() };
        try {
            if (body instanceof FormData)
                body.set('token', retry.current.token);
            await request(action, body instanceof FormData ? body : { ...body, token: retry.current.token });
            retry.current = null;
            await Promise.all([client.invalidateQueries({ queryKey: ['ar-invoice-ledger'] }), client.invalidateQueries({ queryKey: ['ar-workspace'] })]);
            setMessage(success);
            return true;
        }
        catch (cause) {
            setError((cause as Error).message);
            return false;
        }
        finally {
            inflight.current = false;
            setBusy(false);
        }
    }
    function openInvoice(invoice: Invoice, mode: Editor['mode'] = 'details') {
        setEditor({ invoice, mode });
        setNote(mode === 'note' ? invoice.note || '' : '');
        setProof(null);
        setReceived('');
        setReason('');
        setVerified(false);
        setError('');
    }
    async function download(action: string, id: string, filename: string) {
        if (downloading)
            return;
        setDownloading(true);
        setError('');
        try {
            await downloadBusinessTeamFile(`/api/workspace/${action}?id=${encodeURIComponent(id)}`, filename);
        }
        catch (cause) {
            setError((cause as Error).message);
        }
        finally {
            setDownloading(false);
        }
    }
    async function readManifest(file?: File) {
        const sequence = ++importRead.current;
        setManifest(null);
        setManifestName('');
        setImportVerified(false);
        setError('');
        if (!file)
            return;
        try {
            if (file.size > 4 * 1024 * 1024)
                throw new Error('导入清单不能超过 4 MB。');
            const parsed = JSON.parse((await file.text()).replace(/^\uFEFF/, '')) as ImportManifest;
            if (!parsed || typeof parsed !== 'object' || !Array.isArray(parsed.invoices) || !parsed.invoices.length || parsed.invoices.length > 200 || !Array.isArray(parsed.statementRows))
                throw new Error('导入清单须包含 1–200 条发票记录及对账明细。请使用已核对的导入清单。');
            if (parsed.invoices.some(invoice => !invoice || typeof invoice !== 'object' || !invoice.invoiceNo || !invoice.sourceSheet))
                throw new Error('导入清单中每张发票都须有发票号和来源工作表，不能缺少追溯依据。');
            if (sequence === importRead.current) {
                setManifest(parsed);
                setManifestName(file.name);
            }
        }
        catch (cause) {
            if (sequence === importRead.current)
                setError(cause instanceof SyntaxError ? '导入清单格式无法识别，请重新选择由历史总表整理的已核对导入清单。' : (cause as Error).message);
        }
    }
    async function importHistory() {
        if (!manifest || !workbook || !customerId || !importVerified)
            return;
        const body = new FormData(), submitted = { ...manifest, customerId };
        body.set('file', workbook);
        body.set('manifest', JSON.stringify(submitted));
        const key = JSON.stringify({ action: 'import', manifest: submitted, file: [workbook.name, workbook.size, workbook.lastModified] });
        if (await mutate('ar-invoice-import', body, key, '历史发票及原件已入档。请逐张核对金额、版本和历史实收，再生成对账单。')) {
            setImportOpen(false);
            setManifest(null);
            setManifestName('');
            setWorkbook(null);
            setImportVerified(false);
        }
    }
    async function saveEditor() {
        if (!editor || editorStale)
            return;
        const invoice = editor.invoice;
        if (editor.mode === 'note') {
            const body = { id: invoice.id, version: invoice.version, note };
            if (await mutate('ar-invoice-note', body, JSON.stringify(body), '发票备注已保存。'))
                setEditor(null);
        }
        else if (editor.mode === 'proof' && proof) {
            const body = new FormData();
            body.set('invoiceId', invoice.id);
            body.set('version', String(invoice.version));
            body.set('file', proof);
            body.set('note', note);
            const key = JSON.stringify({ action: 'proof', id: invoice.id, version: invoice.version, note, file: [proof.name, proof.size, proof.lastModified] });
            if (await mutate('ar-invoice-proof', body, key, '付款凭证已归档；实收与核销金额保持原值。'))
                setEditor(null);
        }
        else if (editor.mode === 'reconcile') {
            const cents = decimalCents(received);
            if (cents === null || !verified || !reason.trim()) {
                setError('请填写最多两位小数的累计实收、核对依据，并确认金额与发票归属。');
                return;
            }
            if (invoice.status === 'confirmed') {
                setError('当前版本已有历史核对记录。更正须保留原核对记录，请先核查差异。');
                return;
            }
            if (invoice.amountCents == null || !invoice.currency || cents > invoice.amountCents) {
                setError('累计实收不能超过已明确的历史净应收；超收、金额或币种不明请先核对。');
                return;
            }
            const body = { id: invoice.id, version: invoice.version, receivedCents: cents, reason: reason.trim() };
            if (await mutate('ar-invoice-reconcile', body, JSON.stringify(body), '历史实收已核对，发票收款备注及余额已刷新；未新增现金收款。'))
                setEditor(null);
        }
    }
    async function createStatement() {
        if (!customerId || !statementCurrency || !asOf)
            return;
        const body = { customerId, currency: statementCurrency, asOf };
        await mutate('ar-invoice-statement', body, JSON.stringify({ action: 'statement', ...body }), 'STATEMENT 核对草稿已生成，可从下方快照下载。');
    }
    const attachmentButton = (attachment: Attachment) => <SharedButton className="text-link" type="button" key={attachment.id} disabled={downloading} onClick={() => void download('ar-invoice-file', attachment.id, attachment.filename)} variant="link"><Download size={13}/>{attachment.filename}</SharedButton>;
    return <section aria-label="历史发票与客户对账单" className="panel section-pad">
    <div className="panel-title"><div><span className="muted">INVOICES / STATEMENT</span><h3>历史发票与客户对账</h3><p>保留每个发票版本、原表依据和付款凭证。核对完成后，已收款备注随历史实收自动更新。</p></div><FileText size={30}/></div>
    <ol aria-label="应收处理流程">{['历史导入', '核对金额与版本', '历史实收核销', '补付款凭证', '生成对账单'].map((step, index) => <li key={step}><span>{index + 1}</span>{step}</li>)}</ol>
    <div className="form-grid"><FormField label={"\u5BA2\u6237"}><select aria-label="历史发票客户" value={customerId} disabled={busy || !!editor || importOpen} onChange={event => { setCustomerId(event.target.value); setMessage(''); }}><option value="">全部授权客户</option>{feed?.customers.map(customer => <option key={customer.id} value={customer.id}>{customer.customerCode} · {customer.customer}</option>)}</select></FormField><SharedButton type="button" disabled={query.isFetching || busy} onClick={() => void query.refetch()} variant="outline"><RefreshCw size={15}/>刷新</SharedButton>{canWrite && <SharedButton type="button" disabled={!customerId || busy} onClick={() => { setImportOpen(true); setImportVerified(false); setError(''); }} variant="outline"><Upload size={15}/>导入历史发票</SharedButton>}<></></div>
    {error && <p role="alert" className="error">{error}</p>}{message && <p role="status" className="success"><CheckCircle2 size={16}/>{message}</p>}
    {query.isPending ? <div role="status">正在读取发票档案和权限…</div> : query.isError ? <div role="alert" className="error">{(query.error as Error).message}<SharedButton onClick={() => void query.refetch()} variant="outline">重新读取</SharedButton></div> : feed && <>
      <div className="form-grid"><div><strong>{invoices.length}</strong><span>发票版本</span></div><div><strong>{invoices.filter(invoice => invoice.status === 'pending').length}</strong><span>尚未核对</span></div><div><strong>{invoices.filter(invoice => invoice.status === 'confirmed' && invoice.paymentStatus === 'paid').length}</strong><span>已收款版本</span></div><div><strong>{feed.statements.length}</strong><span>对账单快照</span></div></div>
      <div className="muted">历史净应收按本次对账范围列示；已收款仅表示该范围的应收已收，整张 PI / 订单的其余款项仍须核查。同号版本分别保留，未核对的实收与余额显示“待核对”，原表逐行余额不能直接作本票未收。</div>
      <div className="form-grid"><FormField label={"\u5E01\u79CD"}><select aria-label="历史发票币种" value={currency} onChange={event => setCurrency(event.target.value)}><option value="">全部币种</option>{currencies.map(item => <option key={item}>{item}</option>)}</select></FormField><FormField label={"\u6536\u6B3E\u72B6\u6001"}><select aria-label="历史发票收款状态" value={status} onChange={event => setStatus(event.target.value)}><option value="">全部状态</option>{Object.entries(paymentLabels).map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select></FormField><FormField label={"\u67E5\u627E\u53D1\u7968"}><SharedInput aria-label="查找历史发票" placeholder="发票号、工作表或备注" value={search} onChange={event => setSearch(event.target.value)}/></FormField></div>
      <div className="relative w-full min-w-0 overflow-x-auto">
        <ExcelTable className="w-full min-w-full" filterModel={columnModel}>
          <thead><tr><th>发票 / 来源</th><th>发票日期</th><th>历史净应收</th><th>已核对历史实收</th><th>历史未收</th><th>收款状态与备注</th><th>凭证 / 操作</th></tr></thead>
          <tbody>
            {filtered.slice(currentPage * pageSize, (currentPage + 1) * pageSize).map(invoice => <tr key={invoice.id}>
              <td>
                <SharedButton type="button" className="text-link" onClick={() => openInvoice(invoice)} variant="link">{invoice.invoiceNo}</SharedButton>
                <small>{!customerId && customerLabel(invoice.customerId) + ' · '}{invoice.documentType || '类型待核对'} · 源版本 {invoice.sourceVersion || 1}</small>
                <small>{invoice.sourceSheet}</small>
              </td>
              <td>{invoiceDateLabel(invoice.invoiceDate)}</td>
              <td>{money(invoice.amountCents, invoice.currency)}</td>
              <td>{money(invoice.status === 'pending' ? null : invoice.receivedCents, invoice.currency)}</td>
              <td><b>{money(invoice.status === 'pending' ? null : invoice.balanceCents, invoice.currency)}</b></td>
              <td><Status invoice={invoice}/><small>{invoice.paymentRemark || '等待历史实收核对'}</small>{invoice.note && <small className="muted">{invoice.note}</small>}{invoice.issues?.length > 0 && <small className="error">{invoice.issues.length} 项待核查</small>}</td>
              <td><div className="row-actions"><SharedButton type="button" onClick={() => openInvoice(invoice)} variant="outline">详情与来源</SharedButton>{canWrite && <SharedButton type="button" onClick={() => openInvoice(invoice, 'proof')} variant="outline"><Paperclip size={13}/>上传付款凭证</SharedButton>}</div><small>{invoice.proofCount || 0} 份付款凭证</small></td>
            </tr>)}
            {!filtered.length && <tr><td colSpan={7}><div>当前范围暂无发票。{canWrite && '选择客户后，可上传已核对导入清单及原始工作簿。'}</div></td></tr>}
          </tbody>
        </ExcelTable>
      </div>
      <div className="row-actions"><span>第 {currentPage + 1} / {pages} 页 · {filtered.length} 个版本</span><SharedButton disabled={currentPage === 0} onClick={() => setPage(currentPage - 1)} variant="outline">上一页</SharedButton><SharedButton disabled={currentPage + 1 >= pages} onClick={() => setPage(currentPage + 1)} variant="outline">下一页</SharedButton></div>
      {!!feed.batches?.length && <details><summary>历史导入批次与原表依据 · {feed.batches.length} 批</summary><div>{feed.batches.map(batch => <SharedCard key={batch.id}><SharedCardContent><b>{batch.filename}</b><p>发票截止号：{textValue(batch.sourceCutoff)} · 原表截止日：{batch.sourceAsOf || '未注明'} · 对账原始行：{batch.statementRows?.length || 0}</p>{batch.issues?.map((issue, index) => <p key={index} className="error">{issue}</p>)}{feed.attachments.filter(attachment => attachment.category === 'source-workbook' && attachment.batchId === batch.id).map(attachmentButton)}</SharedCardContent></SharedCard>)}</div></details>}
      <SharedCard><SharedCardContent><div className="panel-title"><div><h3>STATEMENT 客户对账单</h3><p>按客户、币种及截止日留存快照。含未核对或同号冲突的快照保留草稿提示，供核查后使用。</p></div></div><div className="form-grid"><FormField label={"\u5E01\u79CD"}><select aria-label="对账单币种" value={statementCurrency} disabled={busy} onChange={event => setStatementCurrency(event.target.value)}>{Array.from(new Set(['USD', 'EUR', 'CNY', 'GBP', 'HKD', ...currencies])).map(item => <option key={item}>{item}</option>)}</select></FormField><FormField label={"\u5BF9\u8D26\u622A\u6B62\u65E5"}><SharedInput aria-label="对账截止日" type="date" value={asOf} disabled={busy} onChange={event => setAsOf(event.target.value)}/></FormField>{canWrite && <SharedButton type="button" disabled={busy || !customerId || !asOf} onClick={() => void createStatement()} variant="outline"><FileText size={15}/>生成 STATEMENT 草稿</SharedButton>}{!customerId && <span className="muted">请先选择一个客户</span>}</div><div>{feed.statements.length ? [...feed.statements].sort((a, b) => (b.createdAt || '').localeCompare(a.createdAt || '')).map(statement => <SharedCard key={statement.id}><SharedCardContent><div><b>{customerLabel(statement.customerId)}</b><p>{statement.currency} · 截至 {statement.asOf} · 核对草稿</p>{statement.accountSummary&&<p><b>统一净余额：</b>{money(statement.accountSummary.totalsByCurrency[statement.currency]?.netBalanceCents,statement.currency)} · 已知部分 {money(statement.accountSummary.totalsByCurrency[statement.currency]?.knownNetBalanceCents,statement.currency)} · 未分配预收 {money(statement.accountSummary.totalsByCurrency[statement.currency]?.knownAdvanceCents,statement.currency)}</p>}<p>生成时间：{statement.createdAt ? dateTime(statement.createdAt) : '未记录'} · {statement.customerProfileSnapshot?.version ? `客户模板第 ${statement.customerProfileSnapshot.version} 版` : '历史默认模板'}</p>{statement.totals?.confirmedAmountCents === 0 && statement.totals.pendingCount > 0 ? <p className="error">暂无可按截至日汇总的已核对金额，请查看快照核对事项。</p> : <p><b>已核对部分：</b>历史净应收 {money(statement.totals?.confirmedAmountCents, statement.currency)} · 历史实收 {money(statement.totals?.confirmedReceivedCents, statement.currency)} · 历史未收 {money(statement.totals?.confirmedBalanceCents, statement.currency)}</p>}<p className="error">{statement.totals?.pendingCount || 0} 个版本待核对 · {statement.totals?.duplicateCount || 0} 项同号冲突</p>{statement.issues?.length > 0 && <details><summary>查看快照核对事项</summary>{statement.issues.map((issue, index) => <p key={index} className="error">{issue}</p>)}</details>}</div><SharedButton disabled={downloading} onClick={() => void download('ar-invoice-statement-file', statement.id, `STATEMENT_${statement.currency}_${statement.asOf}.html`)} variant="outline"><Download size={14}/>下载对账单 HTML</SharedButton></SharedCardContent></SharedCard>) : <p className="muted">尚未生成对账单快照。</p>}</div></SharedCardContent></SharedCard>
      <div><div><b>日后新增</b><p>新订单沿客户项目、订单 / PI、出货、应收和财务收款流程登记。历史核销只补录已发生事实；新增到账继续由现有财务入口记录。</p></div>{onNavigate && <SharedButton onClick={() => onNavigate('project-finance', customerId ? { customerId } : {})} variant="outline">客户项目财务 <ArrowUpRight size={14}/></SharedButton>}</div>
    </>}

    {importOpen && <CustomerProjectRecordDialog title={"\u5BFC\u5165\u5386\u53F2\u53D1\u7968"} description="" busy={busy} onClose={() => {
                if (!busy)
                    (() => setImportOpen(false))();
            }}><section><div><div><></><p>{selectedCustomer ? customerLabel(selectedCustomer.id) : '请先选择客户'}</p></div><></></div><p className="muted">请使用由历史总表整理的已核对导入清单，先核对预览，再与原始工作簿一同归档。清单归属当前选择的客户；原件、异常与全部版本完整保留。</p><FormField label={"1. \u5DF2\u6838\u5BF9\u5BFC\u5165\u6E05\u5355"}><SharedInput type="file" accept=".json,application/json" disabled={busy} onChange={event => void readManifest(event.target.files?.[0])} aria-label={"1. \u5DF2\u6838\u5BF9\u5BFC\u5165\u6E05\u5355"}/></FormField><FormField label={"2. \u5BF9\u5E94\u539F\u59CB Excel \u5DE5\u4F5C\u7C3F"}><SharedInput type="file" accept=".xlsx,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" disabled={busy} onChange={event => { setWorkbook(event.target.files?.[0] || null); setImportVerified(false); }} aria-label={"2. \u5BF9\u5E94\u539F\u59CB Excel \u5DE5\u4F5C\u7C3F"}/></FormField>{manifest && <div><b>预览：{manifestName}</b><p>{manifest.invoices.length} 个发票版本 · {manifest.statementRows.length} 条对账原始行 · 截止 {textValue(manifest.sourceCutoff)} 号 · {manifest.sourceAsOf || '原表日期未注明'}</p><div>{manifest.invoices.map((invoice, index) => <div key={index}><b>{invoice.invoiceNo}</b><span>{invoice.sourceSheet}</span><span>{money(invoice.amountCents, invoice.currency)}</span><span>{invoice.issues?.length || 0} 项异常</span></div>)}</div>{manifest.issues?.map((issue, index) => <p key={index} className="error">{issue}</p>)}<label><input type="checkbox" checked={importVerified} disabled={busy} onChange={event => setImportVerified(event.target.checked)}/>已核对客户、截止号、原件对应关系和全部发票版本；未确认的实收继续待核对。</label></div>}{error && <p role="alert" className="error">{error}</p>}<div className="row-actions"><SharedButton disabled={busy} onClick={() => setImportOpen(false)} variant="outline">取消</SharedButton><SharedButton disabled={busy || !canWrite || !manifest || !workbook || !customerId || !importVerified} onClick={() => void importHistory()} variant="outline">{busy ? '正在导入…' : '确认导入历史发票'}</SharedButton></div></section></CustomerProjectRecordDialog>}

    {editor && <CustomerProjectRecordDialog title={editor.invoice.invoiceNo} description="" busy={busy} onClose={() => {
                if (!busy)
                    (() => setEditor(null))();
            }}><section><div><div><></><p>{customerLabel(editor.invoice.customerId)} · {editor.invoice.sourceSheet} · 源版本 {editor.invoice.sourceVersion || 1}</p></div><></></div><div className="form-grid"><Status invoice={editor.invoice}/><span>历史净应收 {money(editor.invoice.amountCents, editor.invoice.currency)}</span><span>实收 {money(editor.invoice.status === 'pending' ? null : editor.invoice.receivedCents, editor.invoice.currency)}</span><span>未收 {money(editor.invoice.status === 'pending' ? null : editor.invoice.balanceCents, editor.invoice.currency)}</span></div><div><p><b>来源单元格：</b>{sourceCells(editor.invoice.sourceCells)}</p><p><b>原表备注：</b>{editor.invoice.remarks || '—'}</p><p><b>收款备注：</b>{editor.invoice.paymentRemark || '待核对'}</p><p><b>补充备注：</b>{editor.invoice.note || '—'}</p>{feed?.attachments.filter(attachment => attachment.category === 'source-workbook' && attachment.batchId === editor.invoice.batchId).map(attachmentButton)}</div>{editor.invoice.issues?.length > 0 && <div className="error"><b>需核查的原表事项</b>{editor.invoice.issues.map((issue, index) => <p key={index}>{issue}</p>)}</div>}
      <div><b>付款凭证</b>{feed?.attachments.filter(attachment => attachment.category === 'payment-proof' && attachment.invoiceId === editor.invoice.id).map(attachment => <div key={attachment.id}>{attachmentButton(attachment)}{attachment.note && <small>{attachment.note}</small>}</div>)}{!feed?.attachments.some(attachment => attachment.category === 'payment-proof' && attachment.invoiceId === editor.invoice.id) && <p className="muted">尚未上传付款凭证。</p>}</div>
      {canWrite && <div aria-label="发票维护操作" className="row-actions">{([['details', '查看详情'], ['note', '修改备注'], ['proof', '上传付款凭证'], ['reconcile', '核对历史实收']] as const).map(([mode, label]) => <SharedButton key={mode} disabled={busy || (mode === 'reconcile' && editor.invoice.status === 'confirmed')} aria-pressed={editor.mode === mode} onClick={() => openInvoice(editor.invoice, mode)} variant={editor.mode === mode ? "secondary" : "outline"}>{label}</SharedButton>)}</div>}
      {editor.mode === 'note' && <FormField label={"\u53D1\u7968\u8865\u5145\u5907\u6CE8"}><SharedTextarea value={note} maxLength={4000} disabled={busy} onChange={event => setNote(event.target.value)} placeholder="补充客户对账、差异处理或凭证情况；收款状态由核销金额生成。" aria-label={"\u53D1\u7968\u8865\u5145\u5907\u6CE8"}/></FormField>}
      {editor.mode === 'proof' && <><p className="muted">附件仅作为付款依据补证，上传不会新增实收或修改余额。请核对该凭证确实对应当前发票。</p><FormField label={"\u4ED8\u6B3E\u51ED\u8BC1\u6587\u4EF6\uFF08PDF\u3001\u56FE\u7247\u6216 XLSX\uFF0C\u6700\u5927 20 MB\uFF09"}><SharedInput type="file" accept=".pdf,.png,.jpg,.jpeg,.webp,.xlsx" disabled={busy} onChange={event => setProof(event.target.files?.[0] || null)} aria-label={"\u4ED8\u6B3E\u51ED\u8BC1\u6587\u4EF6\uFF08PDF\u3001\u56FE\u7247\u6216 XLSX\uFF0C\u6700\u5927 20 MB\uFF09"}/></FormField><FormField label={"\u51ED\u8BC1\u8BF4\u660E"}><SharedTextarea value={note} maxLength={2000} disabled={busy} onChange={event => setNote(event.target.value)} placeholder="例如银行回单日期、付款批次、该发票分配依据" aria-label={"\u51ED\u8BC1\u8BF4\u660E"}/></FormField></>}
      {editor.mode === 'reconcile' && <><p className="error">仅核对历史对账单已发生的累计实收，不新增现金收款。合并付款、跨票分配及原表公式异常须先明确归属。这里填写该发票累计实收，每个版本仅确认一次；后续更正须保留原核对记录。</p>{(editor.invoice.amountCents == null || !editor.invoice.currency) && <p className="error">历史净应收或币种尚不明确，暂不能核销。请先核对原表。</p>}<FormField label={"\u672C\u53D1\u7968\u7D2F\u8BA1\u5B9E\u6536\uFF08"}>{editor.invoice.currency || '币种待核对'}）<SharedInput inputMode="decimal" value={received} disabled={busy || editor.invoice.amountCents == null || !editor.invoice.currency || editor.invoice.status === 'confirmed'} onChange={event => { setReceived(event.target.value); setVerified(false); }} placeholder="手工填写，例如 1234.50；未收填 0" aria-label={"\u672C\u53D1\u7968\u7D2F\u8BA1\u5B9E\u6536\uFF08"}/></FormField><FormField label={"\u6838\u5BF9\u4F9D\u636E\u4E0E\u5206\u914D\u8BF4\u660E"}><SharedTextarea value={reason} maxLength={4000} disabled={busy} onChange={event => { setReason(event.target.value); setVerified(false); }} placeholder="请写明对账单工作表 / 单元格、实收日期、归属该发票的依据及差异处理。" aria-label={"\u6838\u5BF9\u4F9D\u636E\u4E0E\u5206\u914D\u8BF4\u660E"}/></FormField><label><input type="checkbox" checked={verified} disabled={busy} onChange={event => setVerified(event.target.checked)}/>已核对当前发票金额、有效版本与付款归属，不将客户累计余额直接记为本票实收。</label></>}
      {editorStale && <p role="alert" className="error">记录已更新或离开当前授权范围。请关闭并重新打开详情后维护。</p>}{error && <p role="alert" className="error">{error}</p>}<div className="row-actions"><SharedButton disabled={busy} onClick={() => setEditor(null)} variant="outline">关闭</SharedButton>{canWrite && editor.mode !== 'details' && <SharedButton disabled={busy || editorStale || (editor.mode === 'proof' && !proof) || (editor.mode === 'reconcile' && (!verified || !reason.trim() || decimalCents(received) === null || editor.invoice.amountCents == null || !editor.invoice.currency || editor.invoice.status === 'confirmed'))} onClick={() => void saveEditor()} variant="outline">{busy ? '正在保存…' : editor.mode === 'proof' ? '保存付款凭证' : editor.mode === 'reconcile' ? '确认历史实收核对' : '保存备注'}</SharedButton>}</div>
    </section></CustomerProjectRecordDialog>}
  </section>;
}
