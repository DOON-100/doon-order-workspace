'use client';
import {Button as SharedButton} from '@/components/ui/button';
import {Input as SharedInput} from '@/components/ui/input';
import {Textarea as SharedTextarea} from '@/components/ui/textarea';
import {Field as FormField} from './ui';
import { useEffect, useState } from 'react';
import { ExcelTable, useExcelColumnFilters } from './excel-table';
type Line = {
    date: string;
    payer: string;
    customer: string;
    currency: string;
    amount: string;
    reference: string;
};
type Entry = {
    id: string;
    version: number;
    proofId: string;
    category: string;
    duplicateOf: string;
    lines: Line[];
    businessReviewed: boolean;
    businessReviewBasis: string;
    financeStatus: string;
    finalStatus: string;
    confirmedName?: string;
    confirmedAt?: string;
    note: string;
    source: {
        id: string;
        filename: string;
        sender: string;
        messageTime: string;
        caption: string;
        group: string;
        hash: string;
    } | null;
};
type Feed = {
    items: Entry[];
    unregistered: {
        id: string;
        filename: string;
    }[];
    canWrite: boolean;
    canConfirm: boolean;
    confirmer: {
        name: string;
        resolved: boolean;
    };
    totalsCents: Record<string, number>;
};
const blank = (): Line => ({ date: '', payer: '', customer: '', currency: '', amount: '', reference: '' });
async function call(action: string, body?: unknown) { const r = await fetch('/api/workspace/' + action, body ? { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) } : undefined); const d = await r.json() as Feed & {
    error?: string;
}; if (!r.ok)
    throw Error(d.error || '操作失败'); return d; }
const categoryLabel = (s: string) => ({ receipt: '收款', support: '核对资料', refund: '退款相关资料' }[s] || s);
export function ReceiptLedgerPanel() {
    const [feed, setFeed] = useState<Feed | null>(null), [error, setError] = useState(''), [busy, setBusy] = useState(false), [editing, setEditing] = useState<Entry | null>(null), [statement, setStatement] = useState(''), [reviewed, setReviewed] = useState(false), [notice, setNotice] = useState('');
    async function load() { try {
        setFeed(await call('receipt-ledger-data'));
        setError('');
    }
    catch (e) {
        setError(String(e));
    } }
    useEffect(() => { void load(); }, []);
    const model = useExcelColumnFilters((feed?.items || []).flatMap(r => r.lines.map((displayLine, lineIndex) => ({ ...r, displayLine, lineIndex }))), r => [r.source?.messageTime, r.source?.sender, r.source?.caption, r.displayLine.customer, r.displayLine.payer, r.displayLine.date, r.displayLine.currency, r.displayLine.amount, r.displayLine.reference, categoryLabel(r.category), r.duplicateOf, r.businessReviewed ? '业务/客服已审核收款' : '业务/客服待审核', r.businessReviewBasis, r.financeStatus, r.finalStatus === 'confirmed' ? '已确认' : '待 Ivy / 管理员确认', r.confirmedName || '待确认', r.confirmedAt || '', r.note, r.source?.filename, r.version]);
    async function act(action: string, body: unknown) { setBusy(true); try {
        await call(action, body);
        setNotice('记录已保存');
        setEditing(null);
        await load();
    }
    catch (e) {
        setError(String(e));
    }
    finally {
        setBusy(false);
    } }
    function patchLine(index: number, key: keyof Line, value: string) { if (editing)
        setEditing({ ...editing, lines: editing.lines.map((l, i) => i === index ? { ...l, [key]: value } : l) }); }
    return <section className="panel"><h3>实收总表</h3><p><a href="/ar-workspace?tab=collections">打开三表应收、收款渠道与公司往来对账中心</a></p><p>业务和客服审核收款；财务取资料核对；Ivy 与有权管理员可最终确认。每份来源保留原件，同笔多张凭证只汇总一次，退款资料不计实收。不自动核销应收。</p>{error && <p role="alert">{error}</p>}{notice && <p role="status">{notice}</p>}{feed && <>
 <p>已登记来源 {feed.items.length} 份 · 待最终确认 {feed.items.filter(r => r.finalStatus !== 'confirmed').length} 份 · 确认权限：Ivy / 管理员</p>
 <p>已最终确认实收：{Object.entries(feed.totalsCents).map(([currency, cents]) => `${currency} ${(cents / 100).toFixed(2)}`).join('；') || '尚无已确认金额'}。未补齐金额及币种的记录不作零金额处理。</p>
 <SharedButton disabled={busy} onClick={() => void load()} variant="outline">刷新实收总表</SharedButton>
 {feed.canWrite && feed.unregistered.length > 0 && <fieldset disabled={busy}><legend>登记已有凭证（{feed.unregistered.length}份）</legend><label><input type="checkbox" checked={reviewed} onChange={e => setReviewed(e.target.checked)}/>已获业务和客服审核收款的说明</label><FormField label={"\u5386\u53F2\u5BA1\u6838\u4F9D\u636E"}><SharedTextarea aria-label="历史审核依据" value={statement} onChange={e => setStatement(e.target.value)}/></FormField><p>仅登记已归档来源；未提供历史审核人和时间时保持未知。材料类别、同笔凭证及金额须逐项核对。</p><SharedButton disabled={!statement.trim()} onClick={() => void act('receipt-ledger-register', { proofIds: feed.unregistered.map(p => p.id), businessReviewed: reviewed, statement })} variant="outline">登记已有凭证到实收总表</SharedButton></fieldset>}
 <div><div className="relative w-full min-w-0 overflow-x-auto"><ExcelTable className="w-full min-w-full" filterModel={model}><thead><tr>{['群消息时间', '发送人', '原消息', '客户备注', '付款人', '收款日期', '币种', '原币金额', '交易/订单参考', '材料类别', '同笔主记录', '业务/客服审核', '审核依据', '财务取资料核对', '最终状态', '确认人', '确认时间', '说明', '原件', '版本', '操作'].map(h => <th key={h}>{h}</th>)}</tr></thead><tbody>{model.rows.map(r => <tr key={r.id + ":" + r.lineIndex}><td>{r.source?.messageTime}</td><td>{r.source?.sender}</td><td>{r.source?.caption}</td><td>{r.displayLine.customer || '待核对'}</td><td>{r.displayLine.payer || '待补录'}</td><td>{r.displayLine.date || '待补录'}</td><td>{r.displayLine.currency || '待补录'}</td><td>{r.displayLine.amount || '待补录'}</td><td>{r.displayLine.reference}</td><td>{categoryLabel(r.category)}</td><td>{r.duplicateOf || '—'}</td><td>{r.businessReviewed ? '业务/客服已审核收款' : '业务/客服待审核'}</td><td>{r.businessReviewBasis}</td><td>{r.financeStatus}</td><td>{r.finalStatus === 'confirmed' ? '已确认' : '待 Ivy / 管理员确认'}</td><td>{r.confirmedName || '待确认'}</td><td>{r.confirmedAt || '—'}</td><td>{r.note}</td><td>{r.source && <a href={'/api/workspace/payment-proof-file?id=' + encodeURIComponent(r.proofId)} target="_blank" rel="noreferrer">{r.source.filename}</a>}</td><td>{r.version}</td><td>{r.finalStatus !== 'confirmed' && <>{feed.canWrite && <SharedButton disabled={busy} onClick={() => setEditing(structuredClone(r))} variant="outline">补录 {r.source?.filename}</SharedButton>}{feed.canConfirm && <SharedButton disabled={busy} onClick={() => void act('receipt-ledger-confirm', { id: r.id, version: r.version })} variant="outline">本人最终确认 {r.source?.filename}</SharedButton>}</>}</td></tr>)}</tbody></ExcelTable></div></div>
 {editing && <fieldset disabled={busy}><legend>补录实收资料：{editing.source?.filename}</legend><p>原消息：{editing.source?.caption}</p><FormField label={"\u6750\u6599\u7C7B\u522B"}><select value={editing.category} onChange={e => setEditing({ ...editing, category: e.target.value })} aria-label={"\u6750\u6599\u7C7B\u522B"}><option value="receipt">收款</option><option value="support">核对资料</option><option value="refund">退款相关资料</option></select></FormField><FormField label={"\u540C\u7B14\u4E3B\u51ED\u8BC1"}><select value={editing.duplicateOf} onChange={e => setEditing({ ...editing, duplicateOf: e.target.value })} aria-label={"\u540C\u7B14\u4E3B\u51ED\u8BC1"}><option value="">独立收款 / 尚未明确</option>{feed.items.filter(r => r.id !== editing.id && !r.duplicateOf && r.category === 'receipt').map(r => <option key={r.id} value={r.id}>{r.source?.filename}</option>)}</select></FormField><label><input type="checkbox" checked={editing.businessReviewed} onChange={e => setEditing({ ...editing, businessReviewed: e.target.checked })}/>业务/客服已审核收款</label>{editing.lines.map((l, i) => <fieldset key={i}><legend>第{i + 1}笔</legend>{([['date', '收款日期'], ['payer', '付款人'], ['customer', '客户备注'], ['amount', '原币金额'], ['reference', '交易/订单参考']] as [
            keyof Line,
            string
        ][]).map(([key, label]) => <FormField label={label}><SharedInput aria-label={`第${i + 1}笔${label}`} type={key === 'date' ? 'date' : 'text'} value={l[key]} onChange={e => patchLine(i, key, e.target.value)}/></FormField>)}<FormField label={"\u5E01\u79CD"}><select value={l.currency} onChange={e => patchLine(i, 'currency', e.target.value)} aria-label={"\u5E01\u79CD"}>{['', 'USD', 'CNY', 'HKD', 'EUR', 'GBP', 'AUD', 'CAD', 'JPY'].map(c => <option key={c} value={c}>{c || '待补录'}</option>)}</select></FormField>{editing.lines.length > 1 && <SharedButton onClick={() => setEditing({ ...editing, lines: editing.lines.filter((_, n) => n !== i) })} variant="outline">移除草稿分笔</SharedButton>}</fieldset>)}<SharedButton onClick={() => setEditing({ ...editing, lines: [...editing.lines, blank()] })} variant="outline">增加一笔（银行明细拆行）</SharedButton><FormField label={"\u8BF4\u660E"}><SharedTextarea value={editing.note} onChange={e => setEditing({ ...editing, note: e.target.value })} aria-label={"\u8BF4\u660E"}/></FormField><SharedButton onClick={() => void act('receipt-ledger-save', { id: editing.id, version: editing.version, fields: { category: editing.category, duplicateOf: editing.duplicateOf, businessReviewed: editing.businessReviewed, note: editing.note, lines: editing.lines } })} variant="outline">保存实收资料</SharedButton><SharedButton onClick={() => setEditing(null)} variant="outline">取消补录</SharedButton></fieldset>}
 </>}</section>;
}
