'use client';
import { Button as SharedButton } from '@/components/ui/button';
import { Input as SharedInput } from '@/components/ui/input';
import { Field as FormField } from './ui';
import { useEffect, useState, useContext, createContext, useRef, isValidElement, Children } from 'react';
import {ArOrderPiProofPreview} from './ar-order-pi-proof-preview';
import {downloadBusinessTeamFile} from './business-team-client';
import { CustomerProjectRecordDialog } from './customer-project-record-dialog';
import { ServiceSearchSelect } from './service-search-select';
import { useBusinessTeamScope } from './business-team-context';
import { ExcelTable, useExcelColumnFilters } from './excel-table';
import { CollectionMatchingPanel } from './collection-matching-panel';
type Row = Record<string, any>;
const entities: Record<string, string> = { doon_hk: '度昂香港', moni_cn: '魔你大陆', doon_cn: '度昂大陆' };
const channels: Record<string, string> = { unknown: '渠道待核对', hk_hsbc: '香港HSBC', paypal: 'PayPal', moni_mainland: '魔你大陆代收' };
const currencies = Object.fromEntries(['USD', 'CNY', 'HKD', 'EUR', 'GBP', 'AUD', 'CAD', 'JPY'].map(c => [c, c]));
const money = (c: number) => Number.isSafeInteger(c) ? (c / 100).toFixed(2) : '待核对';
function historicalCustomerRows(batch: Row | undefined) {
    const source = batch?.sheets.find((s: Row) => s.name === '按客户汇总应收款'), groups = new Map<string, {
        amount: bigint;
        count: number;
        issues: string[];
    }>();
    for (const r of source?.rows || []) {
        if (r.rowType === 'subtotal')
            continue;
        const customer = String(r.cells.B?.value || ''), value = String(r.cells.F?.value ?? '');
        if (!customer && !value)
            continue;
        const g = groups.get(customer) || { amount: BigInt(0), count: 0, issues: [] };
        g.count++;
        if (/^-?\d+(\.\d{1,8})?$/.test(value)) {
            const neg = value.startsWith('-'), [a, b = ''] = value.replace(/^-/, '').split('.');
            g.amount += (BigInt(a) * BigInt(100000000) + BigInt(b.padEnd(8, '0'))) * (neg ? BigInt(-1) : BigInt(1));
            if (b.slice(2).replaceAll('0', ''))
                g.issues.push('含超过两位小数原值，未舍入');
        }
        else
            g.issues.push('含金额未知或公式未重算');
        groups.set(customer, g);
    }
    const counts = new Map<string, number[]>();
    for (const [index, name] of ['度昂香港HSBC 收款记录', 'paypal收款记录'].entries())
        for (const r of batch?.sheets.find((s: Row) => s.name === name)?.rows || []) {
            if (r.rowType === 'subtotal')
                continue;
            const code = String(r.cells.A?.value || '').trim();
            if (!code)
                continue;
            const c = counts.get(code) || [0, 0];
            c[index]++;
            counts.set(code, c);
        }
    return [...new Set([...groups.keys(), ...counts.keys()])].map(customer => { const g = groups.get(customer), n = g?.amount || BigInt(0), abs = n < BigInt(0) ? -n : n, c = counts.get(customer) || [0, 0]; return [customer, g ? 'USD（原表DEBIT列）' : '查各原币来源', g?.count || 0, g ? (g.issues.includes('含金额未知或公式未重算') ? '部分已知：' : '') + (n < BigInt(0) ? '-' : '') + (abs / BigInt(100000000)).toString() + '.' + (abs % BigInt(100000000)).toString().padStart(8, '0').replace(/0+$/, '').padEnd(2, '0') : '汇总表未列示，不能视为零', batch?.asOf, c[0], c[1], '来源口径，不与群凭证重复累计', g ? [...new Set(g.issues)].join('；') || '客户归属及DEBIT口径待核对' : '收款来源有记录；当前应收余额待核对']; });
}
async function call(action: string, body?: FormData | Row) {
    const r = await fetch('/api/workspace/' + action, body ? { method: 'POST', ...(body instanceof FormData ? { body } : { headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }) } : undefined);
    const d = await r.json() as Row;
    if (!r.ok)
        throw Error(d.error || '保存失败');
    return d;
}
type FormContextValue = {
    draft: Row;
    patch: (v: Row) => void;
    inspect: (headers: string[], row: any[]) => void;
    reusable: Record<string, string[]>; original:(url:string,label:string)=>void;
};
const FormValues = createContext<FormContextValue>({ draft: {}, patch: () => { }, inspect: () => { }, original:()=>{}, reusable: {} });
function cellValue(v: any): any { if (isValidElement<{
    children?: React.ReactNode;
}>(v))
    return Children.toArray(v.props.children).map(cellValue).join(''); return v ?? ''; }
function Grid({ headers, rows }: {
    headers: string[];
    rows: any[][];
}) { const context = useContext(FormValues), model = useExcelColumnFilters(rows, r => r.map(cellValue)); return <><p className="muted">匹配 {model.rows.length} / {model.total} 条 <SharedButton className="text-link" variant="link" onClick={model.clearFilters}>清除筛选</SharedButton></p><div className="relative w-full min-w-0 overflow-x-auto"><ExcelTable className="w-full min-w-full" filterModel={model}><thead><tr>{headers.map(h => <th key={h}>{h}</th>)}<th data-excel-no-filter>详情</th></tr></thead><tbody>{model.rows.map((r, i) => <tr key={i}>{r.map((v, j) => <td key={j} data-filter-value={String(cellValue(v))}>{isValidElement<{href?:string;children?:React.ReactNode}>(v)&&v.type==='a'&&v.props.href?<SharedButton className="text-link" variant="link" onClick={()=>context.original(v.props.href!,String(cellValue(v)))}>{v.props.children}</SharedButton>:v ?? '—'}</td>)}<td><SharedButton className="text-link" variant="link" onClick={() => context.inspect(headers, r)}>查看详情</SharedButton></td></tr>)}{!model.rows.length && <tr><td colSpan={headers.length + 1}>暂无记录</td></tr>}</tbody></ExcelTable></div></>; }
const Select = ({ name, label, values, required = true }: {
    name: string;
    label: string;
    values: Record<string, string>;
    required?: boolean;
}) => { const context = useContext(FormValues); return <FormField label={label}><select name={name} aria-label={label} required={required} disabled={!!context.draft.sourcePiId&&['customerId','seller','currency','relation'].includes(name)} value={String(context.draft[name] || '')} onChange={e => context.patch({ [name]: e.target.value })}><option value="">请选择</option>{Object.entries(values).map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select></FormField>; };
const Input = ({ name, label, type = 'text', required = true }: {
    name: string;
    label: string;
    type?: string;
    required?: boolean;
}) => { const context = useContext(FormValues), options = context.reusable[name] || []; return <FormField label={label}>{name === 'basis' || name === 'reason' ? <select name={name} aria-label={label} required={required} value={context.draft[name] || ''} onChange={e => context.patch({ [name]: e.target.value })}><option value="">请选择核对依据</option>{[...new Set([...options, '原表注明', '已核对原件及对应记录', '财务确认', '客户书面确认'])].map(v => <option key={v} value={v}>{v}</option>)}</select> : <><SharedInput name={name} aria-label={label} type={type} required={required} list={options.length ? 'reuse-' + name : undefined} value={String(context.draft[name] || '')} onChange={e => context.patch({ [name]: e.target.value })}/>{!!options.length && <datalist id={'reuse-' + name}>{options.map(v => <option key={v} value={v}/>)}</datalist>}</>}</FormField>; };
export function CollectionWorkspacePanel({ onOpenTab, onDirtyChange }: {
    onOpenTab?: (tab: string) => void;
    onDirtyChange?: (dirty: boolean) => void;
} = {}) {
    const teamId = useBusinessTeamScope()?.teamId || '', loadSequence = useRef(0);
    const [preview,setPreview]=useState<Row|null>(null),mutationBusy=useRef(false);
    const [action, setAction] = useState(''), [draft, setDraft] = useState<Row>({}), [baseline, setBaseline] = useState(''), [inspection, setInspection] = useState<{
        headers: string[];
        row: any[]; fileUrl?:string;filename?:string;
    } | null>(null);
    const dirty = !!action && JSON.stringify(draft) !== baseline;
    useEffect(() => { onDirtyChange?.(dirty); return () => onDirtyChange?.(false); }, [dirty, onDirtyChange]);
    function openAction(next: string, defaults: Row = {}) { setDraft(defaults); setBaseline(JSON.stringify(defaults)); setAction(next); setError(''); }
    function closeAction() { if (busy || dirty && !window.confirm('放弃未保存的填写？'))
        return; setAction(''); setRoute(null); setAgency(null); }
    function choosePi(id: string) { const p = feed?.orderPis?.find((p: Row) => p.id === id); if (!p) {
        setDraft({});
        return;
    } setDraft({ sourcePiId: id, customerId: p.customerId, seller: p.seller, invoiceNo: p.piNo, obligationRef: 'ar_order_pi:' + p.id, invoiceDate: p.issueDate, dueDate: p.dueDate || '', currency: p.currency, amount: (p.faceAmountCents / 100).toFixed(2), relation: 'reference', existingReceivableRef: p.id, note: '引用已有PI，仅归档，不重复新增应收' }); }
    const [feed, setFeed] = useState<Row | null>(null), [error, setError] = useState(''), [notice, setNotice] = useState(''), [busy, setBusy] = useState(false), [tab, setTab] = useState('matching'), [batchId, setBatchId] = useState(''), [sheet, setSheet] = useState('度昂香港HSBC 收款记录'), [showFormula, setShowFormula] = useState(false), [route, setRoute] = useState<Row | null>(null), [agency, setAgency] = useState<Row | null>(null);
    const load = async () => { const seq = ++loadSequence.current; try {
        const [center, pi] = await Promise.all([call('collection-data'), call('ar-order-pi-data?' + new URLSearchParams({ teamId }))]);
        if (seq === loadSequence.current)
            setFeed({ ...center, orderPis: pi.items, orderSources: pi.orders });
    }
    catch (e) {
        if (seq === loadSequence.current)
            setError(String(e));
    } };
    useEffect(() => { setAction('');setPreview(null); setInspection(null); setDraft({}); void load(); return () => { loadSequence.current++; }; }, [teamId]);
    const act = async (action: string, body: FormData | Row) => {
        if(mutationBusy.current)return;mutationBusy.current=true;setBusy(true);
        setError('');
        try {
            const r = await call(action, body);
            setNotice(r.duplicate ? '该原件已归档，未重复新增。' : '已保存并刷新');
            setRoute(null);
            setAgency(null);
            setAction('');
            setDraft({});
            await load();
            if (action === 'collection-import')
                setBatchId(r.item.id);
        }
        catch (e) {
            setError(String(e));
        }
        finally {
            mutationBusy.current=false;setBusy(false);
        }
    };
    const metaForm = (e: React.FormEvent<HTMLFormElement>, action: string) => {
        e.preventDefault();
        const f = new FormData(e.currentTarget), v: Row = {};
        for (const [k, value] of f)
            if (k !== 'file')
                v[k] = String(value);
        if(action==='collection-invoice'&&draft.sourcePiId){v.customerId=draft.customerId;v.seller=draft.seller;v.currency=draft.currency;v.relation='reference';v.existingReceivableRef=draft.sourcePiId;}
        const b = new FormData();
        b.set('file', f.get('file')!);
        b.set('metadata', JSON.stringify(v));
        void act(action, b);
    };
    const batch = feed?.workbooks.find((b: Row) => b.id === batchId) || feed?.workbooks.at(-1), source = batch?.sheets.find((s: Row) => s.name === sheet), customers = Object.fromEntries((feed?.customers || []).map((c: Row) => [c.id, `${c.code || ''} ${c.name || ''}`]));
    const receipts = (feed?.receipts || []).flatMap((r: Row) => r.lines.map((l: Row, i: number) => ({ ...r, line: l, lineIndex: i })));
    return <FormValues.Provider value={{draft,patch:value=>setDraft(prev=>({...prev,...value})),inspect:(headers,row)=>setInspection({headers,row}),original:(url,label)=>{const id=new URL(url,window.location.origin).searchParams.get('id'),r=[...(feed?.workbooks||[]),...(feed?.invoices||[]),...(feed?.intercompany||[])].find((r:Row)=>r.id===id);if(!r)return;const attachment={...r,scope:teamId,contentType:r.mime,createdBy:r.createdBy||'',createdAt:r.createdAt||''};if(/^(image\/|application\/pdf)/.test(r.mime))setPreview({...attachment,fileUrl:url});else setInspection({headers:['文件名','截至日','依据','SHA-256','大小'],row:[r.filename,r.asOf,r.basis,r.hash,r.size],fileUrl:url,filename:r.filename});},reusable:{basis:(feed?.workbooks||[]).map((b:Row)=>b.basis).filter(Boolean),reason:(feed?.allocations||[]).map((a:Row)=>a.reason).filter(Boolean),kingdeeOrder:(feed?.orderSources||[]).map((o:Row)=>o.orderNo).filter(Boolean)}}}><section aria-label="应收实收对账中心" className="panel section-pad"><header className="panel-title"><h3>应收实收对账中心</h3><div className="row-actions">{onOpenTab&&<><SharedButton variant="outline" onClick={()=>onOpenTab('order-pi')}>登记 PI 台账</SharedButton><SharedButton variant="outline" onClick={()=>onOpenTab('pi-payments')}>待确认收款</SharedButton></>}</div></header><></><></>
 {error && <p role="alert">{error}</p>}{notice && <p role="status">{notice}</p>}<nav aria-label="收款中心栏目">{[['matching', '逐笔匹配与异常确认'], ['sources', '原件与历史'], ['invoices', '外部发票台账'], ['receipts', '实收台账'], ['summary', '全客户汇总与对账'], ['internal', '公司往来']].map(([v, l]) => <SharedButton key={v} aria-pressed={tab === v} onClick={() => setTab(v)} variant={tab === v ? "secondary" : "outline"}>{l}</SharedButton>)}<SharedButton onClick={() => void load()} variant="outline">刷新收款中心</SharedButton></nav>
 {!feed ? <></> : <>
 {tab === 'matching' && <CollectionMatchingPanel onOpenSource={(workbookId, sheet) => { setBatchId(workbookId); setSheet(sheet); setTab('sources'); }}/>}
 {tab === 'sources' && <><h4>最新账表原件与三个工作表</h4><></>{feed.canWrite && <><SharedButton variant="outline" disabled={busy} onClick={() => openAction('collection-import')}>归档工作簿</SharedButton>{action === "collection-import" && <CustomerProjectRecordDialog title="归档工作簿" description="" busy={busy} onClose={closeAction}><form onSubmit={e => { e.preventDefault(); void act('collection-import', new FormData(e.currentTarget)); }}><fieldset disabled={busy}><Input name="asOf" label="账表截至日" type="date"/><Input name="basis" label="截至日依据"/><FormField label={"\u6700\u65B0\u4E09\u8868\u539F\u5DE5\u4F5C\u7C3F"}><SharedInput aria-label="最新三表原工作簿" name="file" type="file" accept=".xlsx" required/></FormField><SharedButton variant="outline">完整归档并读取三个表</SharedButton></fieldset></form></CustomerProjectRecordDialog>}</>}
 {feed.workbooks.length>0&&<FormField label={"\u8D26\u8868\u7248\u672C"}><select aria-label="账表版本" value={batch?.id || ''} onChange={e => setBatchId(e.target.value)}>{feed.workbooks.map((b: Row) => <option key={b.id} value={b.id}>{b.asOf} · {b.filename}</option>)}</select></FormField>}{batch && <><p>截至 {batch.asOf} · 依据：{batch.basis} · SHA256：{batch.hash} · <a href={'/api/workspace/collection-file?id=' + batch.id}>下载完整三表原件</a></p><FormField label={"\u539F\u5DE5\u4F5C\u8868"}><select aria-label="原工作表" value={sheet} onChange={e => setSheet(e.target.value)}>{batch.sheets.map((s: Row) => <option key={s.name}>{s.name}</option>)}</select></FormField><label><input type="checkbox" checked={showFormula} onChange={e => setShowFormula(e.target.checked)}/>显示公式及保存值</label>{source && <><p>共 {source.rows.length} 个非空来源行；小计行不重复计入应收。</p><Grid headers={['原行', '行类型', ...source.columns.map((c: string) => `${c} ${source.headers[c]?.value || ''}`)]} rows={source.rows.map((r: Row) => [r.sourceRow, r.rowType === 'subtotal' ? '原表小计' : '来源明细', ...source.columns.map((c: string) => { const x = r.cells[c]; return !x ? '' : x.formula ? (showFormula ? `=${x.formula}；保存值：${x.value ?? '未知'}` : x.value ?? '公式无保存值') : x.datePreview || x.formatted || x.value; })])}/></>}</>}
 </>}
 {tab === 'invoices' && <><h4>开票后上传并登记应收</h4><></>{feed.canWrite && <><SharedButton variant="outline" disabled={busy} onClick={() => openAction('collection-invoice')}>补录外部发票</SharedButton>{action === "collection-invoice" && <CustomerProjectRecordDialog title="补录外部发票" description="" busy={busy} onClose={closeAction}><form onSubmit={e => metaForm(e, 'collection-invoice')}><fieldset disabled={busy}><FormField label="引用已有 PI"><ServiceSearchSelect aria-label="引用已有 PI" value={draft.sourcePiId||''} onChange={e=>choosePi(e.target.value)}><option value="">不引用</option>{(feed.orderPis||[]).filter((p:Row)=>p.status==='registered').map((p:Row)=><option key={p.id} value={p.id}>{p.piNo} · {p.customer}</option>)}</ServiceSearchSelect></FormField><Select name="customerId" label="发票客户" values={customers}/><Select name="seller" label="销售主体" values={entities}/><Input name="invoiceNo" label="发票号"/><Input name="obligationRef" label="唯一应收义务编号"/><Input name="invoiceDate" label="发票日期" type="date"/><Input name="dueDate" label="应收日期" type="date"/><Select name="currency" label="发票币种" values={currencies}/><Input name="amount" label="本次应收原币金额"/><Select name="relation" label="与已有应收关系" values={{ new: '新增独立应收', reference: '引用已有应收，不重复累计' }}/><FormField label="引用已有应收"><select name="existingReceivableRef" aria-label="引用已有应收" value={draft.existingReceivableRef||''} disabled={!!draft.sourcePiId} onChange={e=>setDraft(d=>({...d,existingReceivableRef:e.target.value}))}><option value="">不引用</option>{[...(feed.orderPis||[]).map((p:Row)=>({id:p.id,label:p.piNo})),...feed.invoices.map((i:Row)=>({id:i.id,label:i.invoiceNo}))].map((r:Row)=><option key={r.id} value={r.id}>{r.label}</option>)}</select>{draft.sourcePiId&&<input type="hidden" name="existingReceivableRef" value={draft.sourcePiId}/>}</FormField><Input name="note" label="发票说明" required={false}/><FormField label={"\u53D1\u7968\u539F\u4EF6"}><SharedInput aria-label="发票原件" type="file" name="file" accept=".xlsx,.pdf,.png,.jpg,.jpeg" required/></FormField><SharedButton variant="outline">上传发票并登记应收</SharedButton></fieldset></form></CustomerProjectRecordDialog>}</>}
 <Grid headers={['客户', '销售主体', '发票', '应收义务', '币种', '票面/本期金额', '已分配实收', '未收', '关系', '状态', '原件']} rows={feed.invoices.map((i: Row) => [customers[i.customerId], entities[i.seller], i.invoiceNo, i.obligationRef, i.currency, money(i.amountCents), money(i.receivedCents), money(i.balanceCents), i.relation === 'new' ? '独立应收' : '引用已有', i.paymentStatus, <a key={i.id} href={'/api/workspace/collection-file?id=' + i.id}>原票</a>])}/></>}
 {tab === 'receipts' && <><h4>多渠道实收与持款主体</h4><p>来源 {feed.receipts.length} 份。渠道、实际持款公司与客户归属分别登记；魔你直接收客款先按代香港收款，归属待逐笔确认。</p><a href="/finance-documents">打开凭证归档、实收明细与Ivy / 管理员确认入口</a><Grid headers={['来源编号', '笔次', '付款人', '日期', '客户备注', '币种', '原币金额', '渠道', '实际持款主体', '客户归属', '最终状态', '操作']} rows={receipts.map((r: Row) => [r.id, r.lineIndex + 1, r.line.payer, r.line.date, r.line.customer, r.line.currency, r.line.amount, channels[r.channel], entities[r.legalEntity] || '待核对', customers[r.customerId] || '待确认', r.finalStatus === 'confirmed' ? '已确认' : '待 Ivy / 管理员确认', feed.canWrite && r.finalStatus !== 'confirmed' ? <SharedButton key={r.id} onClick={() => {setRoute(r);openAction('collection-receipt-route',{channel:r.channel,legalEntity:r.legalEntity||'',customerId:r.customerId||'',note:r.note||''});}} variant="outline">核对归属</SharedButton> : feed.canConfirm && r.finalStatus === 'confirmed' && r.channel === 'moni_mainland' ? <SharedButton key={r.id} onClick={() => {setAgency(r);openAction('collection-agency-confirm',{});}} variant="outline">确认代收归属</SharedButton> : ''])}/>{agency && <CustomerProjectRecordDialog title="确认代收归属" description="" busy={busy} onClose={closeAction}><form onSubmit={e => { e.preventDefault(); void act('collection-agency-confirm', { id: agency.id, version: agency.version, reason: String(new FormData(e.currentTarget).get('reason')) }); }}><fieldset disabled={busy}><legend>Ivy / 管理员确认魔你代香港收款归属</legend><></><Input name="reason" label="代收归属确认依据"/><SharedButton variant="outline">Ivy / 管理员确认代收归属</SharedButton><SharedButton type="button" onClick={() => setAgency(null)} variant="outline">取消</SharedButton></fieldset></form></CustomerProjectRecordDialog>}{route && <CustomerProjectRecordDialog title="核对收款归属" description="" busy={busy} onClose={closeAction}><form onSubmit={e => { e.preventDefault(); void act('collection-receipt-route', { id: route.id, version: route.version, ...Object.fromEntries(new FormData(e.currentTarget)) }); }}><fieldset disabled={busy}><legend>登记渠道与客户归属</legend><Select name="channel" label="收款渠道" values={channels}/><Select name="legalEntity" label="实际持款主体" values={entities}/><Select name="customerId" label="核实客户" values={customers} required={false}/><Input name="note" label="渠道及代收归属依据"/><SharedButton variant="outline">保存渠道归属</SharedButton><SharedButton type="button" onClick={() => setRoute(null)} variant="outline">取消</SharedButton></fieldset></form></CustomerProjectRecordDialog>}</>}
 {tab === 'summary' && <><h4>全客户应收、实收与对账</h4><></><Grid headers={['原客户代码', '币种依据', '应收明细行数', '原表DEBIT合计', '原表截至日', '香港来源行数', 'PayPal来源行数', '金额口径', '待核对']} rows={historicalCustomerRows(batch)}/><h4>新增发票应收与已确认分配</h4><></><Grid headers={['客户', '销售主体', '币种', '新增应收', '已确认分配实收', '未收']} rows={Object.values(feed.invoices.filter((i: Row) => i.relation === 'new').reduce((a: Row, i: Row) => { const k = [i.customerId, i.seller, i.currency].join('|'), r = a[k] || (a[k] = [customers[i.customerId], entities[i.seller], i.currency, 0, 0, 0]); r[3] += i.amountCents; r[4] += i.receivedCents; r[5] += i.balanceCents; return a; }, {})).map((r: any) => r.map((v: any, i: number) => i >= 3 ? money(v) : v))}/>
 {feed.canWrite && <><SharedButton variant="outline" disabled={busy} onClick={() => openAction('collection-allocate')}>分配历史实收</SharedButton>{action === "collection-allocate" && <CustomerProjectRecordDialog title="分配历史实收" description="" busy={busy} onClose={closeAction}><form onSubmit={e => { e.preventDefault(); const f = new FormData(e.currentTarget), [receiptId, index] = String(f.get('receipt')).split('|'); void act('collection-allocate', { invoiceId: String(f.get('invoiceId')), receiptId, lineIndex: Number(index), amount: String(f.get('amount')), reason: String(f.get('reason')) }); }}><fieldset disabled={busy}><legend>逐笔分配核对</legend><Select name="invoiceId" label="应收发票" values={Object.fromEntries(feed.invoices.filter((i: Row) => i.relation === 'new').map((i: Row) => [i.id, `${customers[i.customerId]} ${i.invoiceNo} ${i.currency} 未收${money(i.balanceCents)}`]))}/><Select name="receipt" label="已确认实收" values={Object.fromEntries(receipts.filter((r: Row) => r.finalStatus === 'confirmed' && r.category === 'receipt' && !r.duplicateOf).map((r: Row) => [`${r.id}|${r.lineIndex}`, `${r.line.payer} ${r.line.currency} ${r.line.amount} 第${r.lineIndex + 1}笔`]))}/><Input name="amount" label="本次分配金额"/><Input name="reason" label="分配及排重依据"/><SharedButton variant="outline">登记分配，交 Ivy / 管理员确认</SharedButton></fieldset></form></CustomerProjectRecordDialog>}</>}
 <Grid headers={['发票编号', '实收来源', '笔次', '金额', '分配依据', '状态', '最终确认']} rows={feed.allocations.map((a: Row) => [feed.invoices.find((i: Row) => i.id === a.invoiceId)?.invoiceNo, a.receiptId, a.lineIndex + 1, money(a.amountCents), a.reason, a.status === 'confirmed' ? '已确认' : '待 Ivy / 管理员确认', feed.canConfirm && a.status === 'pending' ? <SharedButton key={a.id} disabled={busy} onClick={() => void act('collection-allocation-confirm', { id: a.id, version: a.version })} variant="outline">确认分配</SharedButton> : ''])}/></>}
 {tab === 'internal' && <><h4>公司销售、资金往来与出口退税资料</h4><></>{feed.canWrite && <><SharedButton variant="outline" disabled={busy} onClick={() => openAction('collection-intercompany')}>登记公司往来</SharedButton>{action === "collection-intercompany" && <CustomerProjectRecordDialog title="登记公司往来" description="" busy={busy} onClose={closeAction}><form onSubmit={e => metaForm(e, 'collection-intercompany')}><fieldset disabled={busy}><Select name="type" label="往来资料类型" values={{ sale: '公司间销售单据', transfer: '已发生转款凭证', refund_material: '魔你出口退税资料' }}/><Select name="from" label="销售方或付款方" values={entities}/><Select name="to" label="采购方或收款方" values={entities}/><Input name="date" label="资料日期" type="date"/><Select name="currency" label="往来原币" values={currencies}/><Input name="amount" label="往来原币金额"/><Input name="reference" label="唯一往来单据号"/><Input name="kingdeeOrder" label="金蝶魔你订单号" required={false}/><Input name="exportDeclaration" label="报关单号" required={false}/><Input name="taxRefundReference" label="退税资料或申报编号" required={false}/><Input name="note" label="往来核对说明" required={false}/><FormField label={"\u5F80\u6765\u539F\u4EF6"}><SharedInput name="file" aria-label="往来原件" type="file" accept=".xlsx,.pdf,.png,.jpg,.jpeg" required/></FormField><SharedButton variant="outline">归档公司往来资料</SharedButton></fieldset></form></CustomerProjectRecordDialog>}</>}<Grid headers={['资料类型', '销售/付款方', '采购/收款方', '日期', '币种', '金额', '单据号', '金蝶魔你订单', '报关单', '退税资料号', '状态', '说明', '原件']} rows={feed.intercompany.map((r: Row) => [r.type, entities[r.from], entities[r.to], r.date, r.currency, money(r.amountCents), r.reference, r.kingdeeOrder, r.exportDeclaration, r.taxRefundReference, r.status, r.note, <a key={r.id} href={'/api/workspace/collection-file?id=' + r.id}>原件</a>])}/></>}
 </>}
 {inspection && (<CustomerProjectRecordDialog title="对账记录详情" description="" busy={false} onClose={()=>setInspection(null)}>
 <dl className="form-grid">{inspection.headers.map((h,i)=><div key={i}><dt>{h}</dt><dd>{String(cellValue(inspection.row[i]))}</dd></div>)}</dl>{inspection.fileUrl&&<SharedButton variant="outline" onClick={()=>void downloadBusinessTeamFile(inspection.fileUrl!,inspection.filename||'原件')}>下载完整原件</SharedButton>}
 </CustomerProjectRecordDialog>)}
 {preview&&preview.scope===teamId&&<ArOrderPiProofPreview attachment={preview as any} fileUrl={preview.fileUrl} scopeKey={teamId} onClose={()=>setPreview(null)} onDenied={()=>{setPreview(null);void load();}}/>}
 </section></FormValues.Provider>;
}
