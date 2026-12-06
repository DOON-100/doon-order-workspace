'use client';
import { Button as SharedButton } from '@/components/ui/button';
import { Input as SharedInput } from '@/components/ui/input';
import { Textarea as SharedTextarea } from '@/components/ui/textarea';
import { Badge as SharedBadge } from '@/components/ui/badge';
import { Card as SharedCard, CardContent as SharedCardContent } from '@/components/ui/card';
import { CustomerProjectRecordDialog } from './customer-project-record-dialog';
import { Field as FormField } from './ui';
import {notify} from './ui-feedback';
import { ExcelTable } from './excel-table';
import { useState, useRef, useEffect, useCallback } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Download, RefreshCw, ArrowUpRight, Wallet, Clock3, CheckCircle2, AlertCircle } from 'lucide-react';
import { request } from './ui';
import { clientId } from '@/lib/client-id';
import { useBusinessTeamScope } from './business-team-context';
import type { WorkspaceNavigate } from '@/lib/handoff-navigation';
import { ArInvoiceLedgerPanel } from './ar-invoice-ledger-panel';
import { ArCustomerProfilePanel } from './ar-customer-profile-panel';
import { ArProcessPanel } from './ar-process-panel';
import { ArMasterLedgerPanel } from './ar-master-ledger-panel';
import { CollectionWorkspacePanel } from './collection-workspace-panel';
import { ArOrderPiPanel } from './ar-order-pi-panel';
import { ArOrderPiPaymentsPanel } from './ar-order-pi-payments-panel';
import { ArLedgerPanel,ArBalanceRecordDetails } from './ar-ledger-panel';
type Row = Record<string, any>;
const money = (cents: unknown, currency = '') => typeof cents === 'number' && Number.isFinite(cents) ? `${currency} ${(cents / 100).toLocaleString('zh-CN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}` : '待核实';
const statuses: Record<string, string> = { credit: '贷方余额', draft: '草稿', open: '未收款', partial: '部分收款', settled: '已结清', pending: '待核对', cancelled: '已取消', reviewed: '业务已审核', issued: '已签发', confirmed: '待业务审核', unsupported: '原订单 PI 待接入' };
const tabs = [['collections', '应收实收对账中心'], ['order-pi', '客服 PI 台账'], ['pi-payments', '收款确认与 PI 分配'], ['master', '应收总表'], ['ledger', '统一余额与历史凭据'], ['overview', '回款总览'], ['invoices', '发票与对账单'], ['profiles', '客户模板与追踪'], ['process', '流程说明'], ['receivables', '应收明细'], ['documents', 'PI 审核与签发'], ['history', '收款与历史'], ['contribution', '业绩与客户贡献'], ['pending', '待核对']] as const;
function Table({ headers, rows, empty = '当前范围暂无记录' }: {
    headers: string[];
    rows: React.ReactNode[][];
    empty?: string;
}) { return <div><div className="relative w-full min-w-0 overflow-x-auto"><ExcelTable className="w-full min-w-full"><thead><tr>{headers.map(h => <th key={h}>{h}</th>)}</tr></thead><tbody>{rows.length ? rows.map((r, i) => <tr key={i}>{r.map((cell, j) => <td key={j}>{cell ?? '—'}</td>)}</tr>) : <tr><td colSpan={headers.length}><div>{empty}</div></td></tr>}</tbody></ExcelTable></div></div>; }
function Customer({ row }: {
    row: Row;
}) { return <span><b>{row.customerCode || row.customer || '待匹配客户'}</b>{row.customerCode && <small>{row.customer}</small>}</span>; }
function Badge({ children, tone = '' }: {
    children: React.ReactNode;
    tone?: string;
}) { return <SharedBadge variant="secondary">{children}</SharedBadge>; }
export function ArWorkspacePanel({ data, onNavigate, onDirtyChange, initialContext }: {
    data: any;
    initialContext?: {tab?:string;recordId?:string;customerId?:string};
    onNavigate: WorkspaceNavigate;
    onDirtyChange?: (dirty: boolean) => void;
}) {
    const teamScope = useBusinessTeamScope(), teamId = teamScope?.teamId || '', client = useQueryClient();
    const availableTabs = tabs.filter(([id]) => id !== 'collections' || data.arModuleAccess?.admin), defaultTab = data.arModuleAccess?.admin && !data.arModuleAccess?.readOnly ? 'pi-payments' : 'order-pi';
    const [tab, setTab] = useState<string>(() => {
        if (typeof window === 'undefined')
            return defaultTab;
        const requested = initialContext?.tab || new URLSearchParams(window.location.search).get('tab');
        return availableTabs.some(([id]) => id === requested) ? requested! : defaultTab;
    }), [currency, setCurrency] = useState(''), [customerId, setCustomerId] = useState(''), [periodType, setPeriodType] = useState('month'), [period, setPeriod] = useState(new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Shanghai', year: 'numeric', month: '2-digit' }).format(new Date())), [search, setSearch] = useState(''), [busy, setBusy] = useState(false), [error, setError] = useState(''), [message, setMessage] = useState('');
    const [binding, setBinding] = useState<Row | null>(null), [selectedTeam, setSelectedTeam] = useState(''), [reason, setReason] = useState('');
    const [documentAction, setDocumentAction] = useState<{
        row: Row;
        action: string;
    } | null>(null), [documentTeam, setDocumentTeam] = useState(''), [documentTerm, setDocumentTerm] = useState(''), [documentCategory, setDocumentCategory] = useState('bulk');
    const [milestone, setMilestone] = useState<Row | null>(null), [plannedShipDate, setPlannedShipDate] = useState(''), [actualShipDate, setActualShipDate] = useState('');
    const [quickReport,setQuickReport]=useState('');
    const [reportNotice,setReportNotice]=useState<{scope:string;message:string}|null>(null);
    const [createPiRequest,setCreatePiRequest]=useState<{key:string;scope:string}|null>(null);
    const createPiScope=JSON.stringify([data.me.id,data.arModuleAccess?.scopeKey,teamId]);
    const consumeCreatePiRequest=useCallback(()=>setCreatePiRequest(null),[]);
    const createScopeRef=useRef(createPiScope);
    useEffect(()=>{if(createScopeRef.current!==createPiScope){createScopeRef.current=createPiScope;setCreatePiRequest(null);}},[createPiScope]);
    const [profileDirty, setProfileDirty] = useState(false), independentTab = ['collections', 'order-pi', 'pi-payments', 'master', 'ledger', 'invoices', 'profiles', 'process'].includes(tab);
    const [balanceRecord,setBalanceRecord]=useState<{scope:string;record:Row}|null>(null);
    const [paymentTarget, setPaymentTarget] = useState(''), [paymentReceiptTarget, setPaymentReceiptTarget] = useState('');
    const [invoiceTarget, setInvoiceTarget] = useState(() => { const p = typeof window === 'undefined' ? new URLSearchParams() : new URLSearchParams(window.location.search); return { customerId: p.get('customerId') || '', invoiceId: p.get('recordId') || '' }; });
    const profileDirtyChanged = useCallback((dirty: boolean) => {
        setProfileDirty(dirty);
        onDirtyChange?.(dirty);
        if (!dirty)
            setError('');
    }, [onDirtyChange]);
    useEffect(() => () => onDirtyChange?.(false), [onDirtyChange]);
    useEffect(() => { const url = new URL(window.location.href); url.searchParams.set('tab', tab); window.history.replaceState(window.history.state, '', url.pathname + url.search + url.hash); }, [tab]);
    const changeTab = (next: string) => {
        if (next === tab)
            return;
        if (profileDirty) {
            setError('请先保存或放弃当前修改，再切换栏目。');
            return;
        }
        setError('');
        setTab(next);
        if(next!=='order-pi')setCreatePiRequest(null);
        setSearch('');
    };
    const masterNavigate: WorkspaceNavigate = (view, context) => {
        if (view === 'ar-workspace' && context?.tab && tabs.some(([id]) => id === context.tab)) {
            if (profileDirty) {
                setError('请先保存或放弃当前修改，再查看原发票。');
                return;
            }
            setInvoiceTarget({ customerId: context.customerId || '', invoiceId: context.recordId || '' });
            changeTab(context.tab);
            return;
        }
        onNavigate(view, context);
    };
    const inflight = useRef(false), retry = useRef<{
        key: string;
        token: string;
    } | null>(null);
    const params = new URLSearchParams({ teamId, customerId, currency, periodType, period });
    const query = useQuery({ queryKey: ['ar-workspace', data.me?.id, teamId, customerId, currency, periodType, period], queryFn: ({ signal }) => request('ar-workspace-data?' + params, undefined, { signal }) });
    const termQuery = useQuery({ queryKey: ['payment-terms', data.me?.id], queryFn: ({ signal }) => request('payment-terms-data', undefined, { signal }), enabled: tab === 'documents' || !!documentAction });
    const accessQuery = useQuery({ queryKey: ['ar-access', data.me?.id], queryFn: ({ signal }) => request('ar-access-data', undefined, { signal }), enabled: !!binding });
    const feed = query.data, rows = (list: Row[] = []) => list.filter(r => !search || [r.customer, r.customerCode, r.title, r.documentNo, r.number, r.teamName].join(' ').toLowerCase().includes(search.toLowerCase()));
    const mutate = async (action: string, body: Row) => {
        if (inflight.current)
            return false;
        inflight.current = true;
        setBusy(true);
        setError('');
        setMessage('');
        const key = JSON.stringify({ action, body });
        if (retry.current?.key !== key)
            retry.current = { key, token: clientId() };
        try {
            await request(action, { ...body, token: retry.current.token });
            retry.current = null;
            await client.invalidateQueries({ queryKey: ['ar-workspace'] });
            await client.invalidateQueries({ queryKey: ['ar-access'] });
            setMessage('已保存并刷新共享数据。');
            return true;
        }
        catch (e) {
            setError((e as Error).message);
            return false;
        }
        finally {
            inflight.current = false;
            setBusy(false);
        }
    };
    const openDocument = (row: Row, action: string) => { setError(''); setDocumentAction({ row, action }); setDocumentTeam(row.teamId || ''); setDocumentTerm(row.paymentTermId || ''); setDocumentCategory(row.category || 'bulk'); };
    const periodChange = (kind: string) => { const now = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Shanghai', year: 'numeric', month: '2-digit' }).format(new Date()); setPeriodType(kind); setPeriod(kind === 'year' ? now.slice(0, 4) : kind === 'quarter' ? now.slice(0, 4) + '-Q' + Math.ceil(Number(now.slice(5, 7)) / 3) : now); };
    const exportRows = () => {
        if (!feed)
            return;
        const collections: Record<string, Row[]> = { overview: feed.receivables, receivables: feed.receivables, history: feed.receipts, documents: feed.documents || [], contribution: feed.performance?.byCustomer || [], pending: feed.pending };
        const selected = rows(collections[tab] || []).map(r => ({ ...r, ...r.raw }));
        const columns = tab === 'pending' ? ['customer', 'title', 'currency', 'originalAmountDecimal', 'paymentTermsRaw', 'sourceSheet', 'sourceRow', 'issues'] : tab === 'contribution' ? ['customerCode', 'customer', 'currency', 'receiptsCents', 'refundsCents', 'netCashCents', 'shipmentCents'] : ['sourceKind', 'sourceId', 'customerCode', 'customer', 'teamName', 'title', 'currency', 'amountCents', 'receivedCents', 'balanceCents', 'date', 'dueDate', 'status', 'issues'];
        const labels: Record<string, string> = { originalAmountDecimal: '原表金额（待核实）', paymentTermsRaw: '原付款条件', sourceSheet: '原工作表', sourceRow: '原行号', sourceKind: '来源类型', sourceId: '来源编号', customerCode: '客户编号', customer: '客户', teamName: '所属组', title: '事项', currency: '币种', amountCents: '金额', receivedCents: '已核销', balanceCents: '未收余额', date: '发生日', dueDate: '到期日', status: '状态', issues: '待核对事项', receiptsCents: '实际到账', refundsCents: '实际退款', netCashCents: '净回款', shipmentCents: '已核实出货金额' };
        const cell = (v: unknown) => '"' + String(v ?? '').replace(/^[=+@\-]/, "'$&").replaceAll('"', '""') + '"';
        const csv = '\ufeff' + [columns.map(c => cell(labels[c] || c)).join(','), ...selected.map(r => columns.map(c => cell(c.endsWith('Cents') ? (typeof r[c] === 'number' ? (r[c] / 100).toFixed(2) : '待核实') : Array.isArray(r[c]) ? r[c].join('；') : r[c])).join(','))].join('\r\n');
        const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }));
        const a = document.createElement('a');
        a.href = url;
        a.download = `应收工作空间_${tabs.find(t => t[0] === tab)?.[1]}_${period}.csv`;
        a.click();
        setTimeout(() => URL.revokeObjectURL(url), 1000);
    };
    const sourceLink = (r: Row) => <SharedButton className="text-link" onClick={() => {
            if(['ar_master_entry','ar_invoice','ar_ledger_document'].includes(r.sourceKind)){setBalanceRecord({scope:createPiScope,record:r});return;}
            if (r.sourceKind === 'ar_order_pi_receipt') {
                setPaymentTarget('');
                setPaymentReceiptTarget(r.sourceId);
                changeTab('pi-payments');
                return;
            }
            if (r.sourceKind === 'ar_order_pi') {
                setInvoiceTarget({ customerId: r.customerId || '', invoiceId: r.sourceId });
                changeTab('order-pi');
            }
            else
                onNavigate(r.sourceKind === 'handoff_business_document' ? 'order-confirmations' : r.sourceKind?.startsWith('service') ? 'service-receivables' : 'project-finance', { customerId: r.customerId, projectId: r.projectId });
        }} variant="link">查看原记录 <ArrowUpRight size={13}/></SharedButton>;
    const receivableTable = (list: Row[]) => <Table headers={['客户 / 收费事项', '所属组', '币种', '应收金额', '已核销', '未收余额', '到期日', '状态', '来源']} rows={rows(list).map(r => [<><Customer row={r}/><small>{r.title}</small></>, r.teamName, r.currency, money(r.amountCents), money(r.receivedCents), <b>{money(r.balanceCents)}</b>, <>{r.dueDate || '分期 / 待触发'}{r.plan?.length > 0 && <details><summary>查看分期</summary>{r.plan.map((p: Row, i: number) => <small key={i}>{p.title} · {money(p.amountCents, r.currency)} · {p.dueDate || '等待日期触发'}</small>)}</details>}</>, <Badge tone={r.status === 'settled' ? 'green' : r.status === 'pending' ? 'amber' : ''}>{statuses[r.status] || r.status}</Badge>, sourceLink(r)])}/>;
    return <section aria-label="应收账款">
  <header className="panel-title"><h2>应收账款</h2><div className="row-actions">{data.arModuleAccess?.admin&&!data.arModuleAccess?.readOnly&&<SharedButton variant="outline" disabled={busy||profileDirty||!!quickReport} onClick={()=>{setInvoiceTarget({customerId:'',invoiceId:''});setTab('order-pi');setCreatePiRequest({key:clientId(),scope:createPiScope});}}>登记 PI</SharedButton>}<FormField label="工作清单"><select aria-label="应收工作清单" value={['order-pi','pi-payments','invoices'].includes(tab)?tab:'manage'} onChange={e=>changeTab(e.target.value==='manage'?'master':e.target.value)}><option value="order-pi">PI 台账与跟进</option><option value="pi-payments">收款记录</option><option value="invoices">客户对账</option>{data.arModuleAccess?.admin&&<option value="manage">资料维护</option>}</select></FormField></div></header>
  {!['order-pi','pi-payments','invoices'].includes(tab)&&<div className="row-actions"><FormField label="资料类型"><select aria-label="应收资料类型" value={tab} onChange={e=>changeTab(e.target.value)}>{availableTabs.filter(([id])=>!['order-pi','pi-payments','invoices'].includes(id)).map(([id,label])=><option key={id} value={id}>{label}</option>)}</select></FormField>{data.arModuleAccess?.admin&&<SharedButton variant="outline" onClick={()=>onNavigate('payment-terms')}>付款条件维护</SharedButton>}</div>}
  {!independentTab && <div className="form-grid"><></><SharedButton onClick={() => void query.refetch()} disabled={query.isFetching} variant="outline"><RefreshCw size={15}/>刷新</SharedButton>{tab !== 'invoices' && <SharedButton onClick={exportRows} disabled={!feed?.scope.canExport} variant="outline"><Download size={15}/>导出当前明细</SharedButton>}</div>}

  {!independentTab && <div className="form-grid"><FormField label={"\u5E01\u79CD"}><select value={currency} onChange={e => setCurrency(e.target.value)} aria-label={"\u5E01\u79CD"}><option value="">全部币种（分列）</option>{['CNY', 'USD', 'EUR', 'GBP', 'HKD'].map(c => <option key={c}>{c}</option>)}</select></FormField><FormField label={"\u5BA2\u6237"}><select value={customerId} onChange={e => setCustomerId(e.target.value)} aria-label={"\u5BA2\u6237"}><option value="">全部授权客户</option>{feed?.customers?.map((c: Row) => <option key={c.id} value={c.id}>{c.customerCode} {c.customer}</option>)}</select></FormField>{['overview', 'contribution', 'history'].includes(tab) && <><FormField label={"\u8D21\u732E\u671F\u95F4"}><select value={periodType} onChange={e => periodChange(e.target.value)} aria-label={"\u8D21\u732E\u671F\u95F4"}><option value="month">月</option><option value="quarter">季</option><option value="year">年</option></select></FormField><FormField label={"\u671F\u95F4"}><SharedInput aria-label="贡献期间值" value={period} type={periodType === 'month' ? 'month' : 'text'} placeholder={periodType === 'quarter' ? '2026-Q4' : '2026'} onChange={e => setPeriod(e.target.value)}/></FormField></>}<FormField label={"\u641C\u7D22"}><SharedInput placeholder="客户、事项或组名" value={search} onChange={e => setSearch(e.target.value)} aria-label={"\u641C\u7D22"}/></FormField></div>}
  {error && <p role="alert" className="error">{error}</p>}{message && <p role="status" className="success">{message}</p>}
  {reportNotice?.scope===createPiScope&&<p role="status" className="muted">{reportNotice.message}</p>}
  {tab === 'collections' && <CollectionWorkspacePanel onOpenTab={changeTab} onDirtyChange={profileDirtyChanged}/>}
  {tab === 'pi-payments' && <ArOrderPiPaymentsPanel data={data} initialClaimId={initialContext?.tab==='pi-payments'?initialContext.recordId:undefined} initialPiId={paymentTarget} initialReceiptId={paymentReceiptTarget} onDirtyChange={profileDirtyChanged}/>}
  {quickReport&&<ArOrderPiPaymentsPanel data={data} initialPiId={quickReport} dialogOnly onReportSubmitted={()=>{const message='报汇已提交，待 Ivy 银行确认。实收与待收金额保持不变。';setReportNotice({scope:createPiScope,message});notify.success('报汇已提交，待 Ivy 银行确认');}} onDialogClose={()=>setQuickReport('')} onDirtyChange={profileDirtyChanged}/>}
  {tab === 'order-pi' && <ArOrderPiPanel data={data} hideCreateButton={!!data.arModuleAccess?.admin} createRequestKey={createPiRequest?.scope===createPiScope?createPiRequest.key:''} onCreateRequestConsumed={consumeCreatePiRequest} onNavigate={onNavigate} onDirtyChange={profileDirtyChanged} initialPiId={invoiceTarget.invoiceId} onPayments={id=>{setReportNotice(null);setQuickReport(id);}}/>}
  {balanceRecord?.scope===createPiScope&&!query.isError&&<CustomerProjectRecordDialog title="应收来源详情" description="" busy={false} onClose={()=>setBalanceRecord(null)}><ArBalanceRecordDetails record={balanceRecord.record}/></CustomerProjectRecordDialog>}
  {tab === 'ledger' && <ArLedgerPanel data={data} onDirtyChange={profileDirtyChanged}/>}
  {tab === 'master' && <ArMasterLedgerPanel data={data} onNavigate={masterNavigate} onDirtyChange={profileDirtyChanged}/>}
  {tab === 'invoices' && <ArInvoiceLedgerPanel data={data} onNavigate={onNavigate} initialCustomerId={invoiceTarget.customerId} initialInvoiceId={invoiceTarget.invoiceId}/>}
  {tab === 'profiles' && <ArCustomerProfilePanel data={data} onNavigate={onNavigate} onDirtyChange={profileDirtyChanged}/>}
  {tab === 'process' && <ArProcessPanel onNavigate={onNavigate} onOpenTab={changeTab}/>}
  {!independentTab && (query.isPending ? <div>正在读取共享账款与权限…</div> : query.isError ? <div role="alert" className="error">{(query.error as Error).message}<SharedButton onClick={() => void query.refetch()} variant="outline">重试</SharedButton></div> : feed && <>
   {tab === 'overview' && <><div className="muted">已确认余额按原币汇总，历史快照保留截至日，不能视为今日完整余额。未分配预收和人民币折算请查看“统一余额与历史凭据”。</div><div className="metrics">{Object.entries(feed.totalsByCurrency || {}).length ? Object.entries(feed.totalsByCurrency).map(([c, v]) => { const t = v as Row, p = feed.performance.byCurrency[c]; return <SharedCard key={c}><SharedCardContent><div><Badge>{c}</Badge><span>{t.openCount} 笔未结清</span></div><span>{t.historicalCount?'已确认余额（含历史快照）':'当前未收余额'}</span>{t.historicalCount>0&&<small>历史截至日：{t.asOfDates.join('、')}</small>}<strong>{money(t.balanceCents, c)}</strong><div><div><span><Clock3 size={14}/>已逾期</span><b>{money(t.overdueCents)}</b></div><div><span><CheckCircle2 size={14}/>本期净回款</span><b>{money(p?.netCashCents ?? 0)}</b></div></div></SharedCardContent></SharedCard>; }) : <div>当前范围暂无已确认应收。完成 PI 业务审核与签发后，将自动归集到这里。</div>}</div><div><h3>优先跟进</h3><SharedButton className="text-link" onClick={() => setTab('receivables')} variant="link">全部应收 →</SharedButton></div>{receivableTable(feed.receivables.filter((r: Row) => r.balanceCents > 0&&!['draft','pending','cancelled'].includes(r.status)).sort((a: Row, b: Row) => (a.dueDate || '9999').localeCompare(b.dueDate || '9999')).slice(0, 8))}<div className="muted"><AlertCircle size={16}/> {feed.pending.length} 项待核对来源 · {feed.dataQuality.unvaluedShipmentCount} 项出货待核实价款。<SharedButton className="text-link" onClick={() => setTab('pending')} variant="link">查看清单</SharedButton></div></>}
   {tab === 'receivables' && <><div className="muted">样办、模具、订金及尾款统一归集；通过原记录办理到账、核销和冲销，保留完整来源。</div>{receivableTable(feed.receivables.filter((r: Row) => r.status !== 'settled'))}</>}
   {tab === 'documents' && <><div><div><h3>PI 业务审核与正式签发</h3><p>客服或业务制单 → 业务审核 → 签发生效。签发锁定付款条件与所属组，重复操作不会重复建账。</p></div><SharedButton onClick={() => onNavigate('customer-projects')} variant="outline">进入客户项目制单 <ArrowUpRight size={15}/></SharedButton></div><Table headers={['PI / 客户', '所属组', '金额', '状态 / 待办', '操作']} rows={rows(feed.documents || []).map(r => [<><b>{r.documentNo || r.number || r.title || r.sourceId}</b><Customer row={r}/></>, r.teamName || '待关联', money(r.amountCents, r.currency), <><Badge>{statuses[r.status] || r.status}</Badge><small>{r.reasons?.join('；')}</small></>, <div className="row-actions">{r.canReview && <SharedButton disabled={busy} onClick={() => openDocument(r, 'ar-document-review')} variant="outline">业务审核</SharedButton>}{r.canIssue && <SharedButton disabled={busy} onClick={() => openDocument(r, 'ar-document-issue')} variant="outline">正式签发</SharedButton>}{r.canSetMilestone && <SharedButton disabled={busy} onClick={() => { setMilestone(r); setPlannedShipDate(r.plannedShipDate || ''); setActualShipDate(r.actualShipDate || ''); setError(''); }} variant="outline">出货日期</SharedButton>}{sourceLink(r)}</div>])}/></>}
   {tab === 'history' && <><h3>本期实际回款与退款</h3><p className="muted">按实际发生日筛选；已结清记录继续贡献历史业绩。</p><Table headers={['发生日', '客户', '所属组', '类别', '金额', '来源']} rows={rows(feed.receipts.filter((r: Row) => r.date >= feed.performance.start && r.date < feed.performance.end)).map(r => [r.date, <Customer row={r}/>, r.teamName, r.eventType === 'refund' ? '退款' : '实际到账', money(r.netCents ?? r.amountCents, r.currency), sourceLink(r)])}/><div><h3>已结清应收档案（全部期间）</h3></div>{receivableTable(feed.receivables.filter((r: Row) => r.status === 'settled'))}</>}
   {tab === 'contribution' && <><div className="muted">主口径：实际到账 − 实际退款。出货业绩单独展示，不与净回款相加。退款按实际退款期间扣减。另有 {feed.dataQuality.unvaluedShipmentCount} 项出货未核实，暂未计入出货金额。</div><h3>各组贡献 · {feed.performance.period}</h3><Table headers={['所属组', '币种', '实际到账', '退款', '净回款', '已核实出货金额']} rows={rows(feed.performance.byTeam).map(r => [<b>{r.teamName}</b>, r.currency, money(r.receiptsCents), money(r.refundsCents), <b>{money(r.netCashCents)}</b>, money(r.shipmentCents)])}/><div><h3>客户贡献 · {feed.performance.period}</h3></div><Table headers={['客户', '币种', '实际到账', '退款', '净回款', '已核实出货金额']} rows={rows(feed.performance.byCustomer).sort((a, b) => a.currency.localeCompare(b.currency) || b.netCashCents - a.netCashCents).map(r => [<Customer row={r}/>, r.currency, money(r.receiptsCents), money(r.refundsCents), <b>{money(r.netCashCents)}</b>, money(r.shipmentCents)])}/></>}
   {tab === 'pending' && <><div className="muted">未登记的历史表格、未匹配的所属组及待核实出货集中处理。已登记历史明细请到“应收总表”查看来源、完善金额并关联原单。</div><Table headers={['客户 / 来源', '事项', '待核对内容', '处理']} rows={rows(feed.pending).map(r => [<><Customer row={r}/><small>{r.sourceKind} · {r.sourceRow || r.sourceId}</small></>, <>{r.title}{r.sourceKind === 'ar_legacy_pending' && <><small>原表金额（待核实）：{r.raw?.originalAmountDecimal || '未填写'} {r.currency}</small><small>原付款条件：{r.raw?.paymentTermsRaw || '未填写'}</small><small>来源：{r.raw?.sourceSheet} 第 {r.raw?.sourceRow} 行</small></>}</>, <span className="error">{r.issues?.join('；')}</span>, r.sourceKind === 'ar_legacy_pending' ? <Badge tone="amber">历史暂存 · 待迁移确认</Badge> : <div className="row-actions">{sourceLink(r)}{feed.scope.canConfigure && <SharedButton onClick={() => { setBinding(r); setSelectedTeam(r.teamId || ''); setReason(''); }} variant="outline">确认所属组</SharedButton>}</div>])}/></>}
   <footer>数据更新：{new Date(feed.generatedAt).toLocaleString('zh-CN', { timeZone: 'Asia/Shanghai' })} · {feed.basis?.currency} · {feed.scope.readOnly ? '当前账号可查看及导出' : '操作按账号授权生效'}</footer>
  </>)}
  {binding && <CustomerProjectRecordDialog title={"\u786E\u8BA4\u539F\u5355\u636E\u6240\u5C5E\u7EC4"} description="" busy={busy} onClose={() => {
                if (!busy)
                    (() => setBinding(null))();
            }}><form onSubmit={async (e) => {
                e.preventDefault();
                const prior = accessQuery.data?.bindings?.find((b: Row) => b.sourceKind === binding.sourceKind && b.sourceId === binding.sourceId);
                if (await mutate('ar-source-binding-save', { ...(prior ? { id: prior.id, version: prior.version } : {}), sourceKind: binding.sourceKind, sourceId: binding.sourceId, customerId: binding.customerId, teamId: selectedTeam, canonicalKey: prior?.canonicalKey || '', shipmentVerified: prior?.shipmentVerified || false, ...(prior?.shipmentVerified ? { shipmentAmountCents: prior.shipmentAmountCents, currency: prior.currency } : {}), reason }))
                    setBinding(null);
            }}><p>{binding.customer} · {binding.title}</p><FormField label={"\u6240\u5C5E\u7EC4"}><select required value={selectedTeam} onChange={e => setSelectedTeam(e.target.value)} aria-label={"\u6240\u5C5E\u7EC4"}><option value="">请选择原发生时所属组</option>{feed?.teams.map((t: Row) => <option key={t.id} value={t.id}>{t.name}</option>)}</select></FormField><FormField label={"\u6838\u5BF9\u4F9D\u636E"}><SharedTextarea required value={reason} onChange={e => setReason(e.target.value)} placeholder="记录原单据、经办人或核对依据" aria-label={"\u6838\u5BF9\u4F9D\u636E"}/></FormField>{error && <p role="alert" className="error">{error}</p>}<div className="row-actions"><SharedButton type="button" onClick={() => setBinding(null)} disabled={busy} variant="outline">取消</SharedButton><SharedButton disabled={busy || !reason.trim() || !selectedTeam || !accessQuery.data} variant="outline">保存归组</SharedButton></div></form></CustomerProjectRecordDialog>}
  {documentAction && <CustomerProjectRecordDialog title={documentAction.action === 'ar-document-review' ? '业务审核 PI' : '正式签发 PI'} description="" busy={busy} onClose={() => {
                if (!busy)
                    (() => setDocumentAction(null))();
            }}><form onSubmit={async (e) => {
                e.preventDefault();
                const r = documentAction.row;
                if (await mutate(documentAction.action, { sourceKind: r.sourceKind, sourceId: r.id, expectedVersion: r.version, teamId: documentTeam, paymentTermId: documentTerm, category: documentCategory, ...(documentAction.action === 'ar-document-issue' ? { reviewId: r.reviewId } : {}) }))
                    setDocumentAction(null);
            }}><p>{documentAction.row.documentNo} · {money(documentAction.row.amountCents, documentAction.row.currency)}</p><FormField label={"\u6240\u5C5E\u7EC4"}><select required disabled={documentAction.action === 'ar-document-issue'} value={documentTeam} onChange={e => setDocumentTeam(e.target.value)} aria-label={"\u6240\u5C5E\u7EC4"}><option value="">请选择所属组</option>{feed?.teams.map((t: Row) => <option key={t.id} value={t.id}>{t.name}</option>)}</select></FormField><FormField label={"\u516C\u53F8\u6388\u6743\u4ED8\u6B3E\u6761\u4EF6"}><select required disabled={documentAction.action === 'ar-document-issue'} value={documentTerm} onChange={e => setDocumentTerm(e.target.value)} aria-label={"\u516C\u53F8\u6388\u6743\u4ED8\u6B3E\u6761\u4EF6"}><option value="">请选择已授权条件</option>{termQuery.data?.terms?.filter((t: Row) => t.status === 'active').map((t: Row) => <option key={t.id} value={t.id}>{t.name} · V{t.termVersion}</option>)}</select></FormField><FormField label={"\u672C PI \u6536\u8D39\u7C7B\u578B"}><select disabled={documentAction.action === 'ar-document-issue'} value={documentCategory} onChange={e => setDocumentCategory(e.target.value)} aria-label={"\u672C PI \u6536\u8D39\u7C7B\u578B"}><option value="bulk">大货（含订金 / 尾款）</option><option value="sample">样办费</option><option value="mold">模具费</option></select></FormField><p>{documentAction.action === 'ar-document-review' ? '确认本 PI 的金额、所属组及付款条件。条件审核后仍需正式签发生效。' : '签发后自动归集应收，锁定当前付款条件和组别；按已授权分期生成收款要求。'}</p>{error && <p role="alert" className="error">{error}</p>}{termQuery.isError && <p role="alert">付款条件读取失败，请关闭后重试。</p>}<div className="row-actions"><SharedButton type="button" disabled={busy} onClick={() => setDocumentAction(null)} variant="outline">取消</SharedButton><SharedButton disabled={busy || !documentTeam || !documentTerm || !termQuery.data} variant="outline">{documentAction.action === 'ar-document-review' ? '确认业务审核' : '确认签发并归集'}</SharedButton></div></form></CustomerProjectRecordDialog>}
  {milestone && <CustomerProjectRecordDialog title={"\u66F4\u65B0\u51FA\u8D27\u65E5\u671F\uFF0C\u89E6\u53D1\u6536\u6B3E\u5230\u671F\u65E5"} description="" busy={busy} onClose={() => {
                if (!busy)
                    (() => setMilestone(null))();
            }}><form onSubmit={async (e) => {
                e.preventDefault();
                const dates = new FormData(e.currentTarget);
                if (await mutate('ar-document-milestone', { sourceKind: milestone.sourceKind, sourceId: milestone.id, ...(milestone.milestoneVersion ? { version: milestone.milestoneVersion } : {}), plannedShipDate: String(dates.get('plannedShipDate') || ''), actualShipDate: String(dates.get('actualShipDate') || '') }))
                    setMilestone(null);
            }}><p>{milestone.documentNo} · 仅按本 PI 已签发的付款条件计算；此操作不登记出货业绩。</p><FormField label={"\u8BA1\u5212\u51FA\u8D27\u65E5"}><SharedInput name="plannedShipDate" type="date" value={plannedShipDate} onChange={e => setPlannedShipDate(e.target.value)} aria-label={"\u8BA1\u5212\u51FA\u8D27\u65E5"}/></FormField><FormField label={"\u5B9E\u9645\u51FA\u8D27\u65E5"}><SharedInput name="actualShipDate" type="date" value={actualShipDate} onChange={e => setActualShipDate(e.target.value)} aria-label={"\u5B9E\u9645\u51FA\u8D27\u65E5"}/></FormField>{error && <p role="alert" className="error">{error}</p>}<div className="row-actions"><SharedButton type="button" disabled={busy} onClick={() => setMilestone(null)} variant="outline">取消</SharedButton><SharedButton disabled={busy} variant="outline">保存日期并计算分期</SharedButton></div></form></CustomerProjectRecordDialog>}
 </section>;
}
