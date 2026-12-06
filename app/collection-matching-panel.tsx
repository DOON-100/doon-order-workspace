'use client';
import { Button as SharedButton } from '@/components/ui/button';
import { Input as SharedInput } from '@/components/ui/input';
import { Textarea as SharedTextarea } from '@/components/ui/textarea';
import { Field as FormField } from './ui';
import { useEffect, useState } from 'react';
import { CustomerProjectRecordDialog } from './customer-project-record-dialog';
import { ExcelTable, useExcelColumnFilters } from './excel-table';
type Row = Record<string, any>;
const decisionLabels: Record<string, string> = { accept_link: '已接受证据关联', reject_link: '已否决关联', needs_evidence: '待补充依据' };
const labels: Record<string, string> = { linked: '明确对应，已建证据关联', conflict: '金额/客户/来源冲突', duplicate: '疑似重复，待排重', unmatched: '未找到明确应收', support: '非收款核对资料', refund: '退款相关，不能计实收' };
async function call(action: string, body?: unknown) {
    const r = await fetch('/api/workspace/' + action, body ? { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) } : undefined), d = await r.json() as Row;
    if (!r.ok)
        throw Error(d.error || '操作失败');
    return d;
}
function sourceText(t: Row) {
    const c = t.snapshot, invoice = c.B?.value, code = c.A?.value;
    if (t.sheet === 'paypal收款记录')
        return `${t.sheet} 第${t.sourceRow}行 · 客户${c.A?.value || '未知'} · 发票${c.C?.value || '未列'} · 付款${c.E?.value ?? '未知'} · 净额${c.G?.value ?? '未知'}`;
    if (t.sheet === '按客户汇总应收款')
        return `${t.sheet} 第${t.sourceRow}行 · ${c.B?.value || ''} · ${c.E?.value || ''} · DEBIT ${c.F?.value ?? '未知'}`;
    return `${t.sheet} 第${t.sourceRow}行 · ${code || ''} · ${invoice || '无票号'} · 发票${c.G?.value ?? '未知'} / 付款${c.H?.value ?? '未知'} / 净额${c.I?.value ?? '未知'} / 费${c.J?.value ?? '未知'}`;
}
export function CollectionMatchingPanel({ onOpenSource }: {
    onOpenSource: (workbookId: string, sheet: string) => void;
}) {
    const [importOpen, setImportOpen] = useState(false);
    const [feed, setFeed] = useState<Row | null>(null), [error, setError] = useState(''), [notice, setNotice] = useState(''), [busy, setBusy] = useState(false), [manifest, setManifest] = useState<Row | null>(null), [review, setReview] = useState<Row | null>(null), [view, setView] = useState('exceptions');
    const load = async () => {
        try {
            setFeed(await call('collection-matching-data'));
        }
        catch (e) {
            setError(String(e));
        }
    };
    useEffect(() => { void load(); }, []);
    const act = async (action: string, body: unknown) => {
        setBusy(true);
        setError('');
        try {
            const r = await call(action, body);
            setNotice(action === 'collection-matching-register' ? `本次覆盖${r.coveredLines}行，新增关联/待确认${r.registeredCount}行，已登记跳过${r.duplicateCount}行` : '核对意见已保存');
            setReview(null);
            setImportOpen(false);
            setManifest(null);
            await load();
        }
        catch (e) {
            setError(String(e));
        }
        finally {
            setBusy(false);
        }
    };
    const sourceName = (id: string) => feed?.items.find((r: Row) => r.receiptId === id)?.filename || id;
    const model = useExcelColumnFilters<Row>((feed?.items || []).filter((r: Row) => view === 'all' || view === 'linked' && r.status === 'linked' || view === 'exceptions' && r.status !== 'linked' && r.reviewStatus !== 'reviewed'), r => [r.filename, r.lineIndex + 1, r.sender, r.messageTime, r.expectedLine.customer, r.expectedLine.payer, r.expectedLine.date, r.expectedLine.currency, r.expectedLine.amount, r.expectedLine.reference, labels[r.status], r.targets.map(sourceText).join('；'), r.basis, r.issue, r.related.map((x: Row) => sourceName(x.receiptId) + ' 第' + (x.lineIndex + 1) + '笔').join('；'), r.assignedName, r.decision ? decisionLabels[r.decision] : r.status === 'linked' ? '已关联，最终确认待本人' : '待 Ivy / 管理员确认', r.reviewReason || '', r.current ? '来源版本一致' : '来源已变化，须重新核对']);
    return <section aria-label="全部凭证逐笔匹配"><h4>逐笔匹配与Ivy / 管理员确认清单</h4><></>{error && <p role="alert">{error}</p>}{notice && <p role="status">{notice}</p>}{feed && <><p>已核对 {feed.items.length} 行 · 明确关联 {feed.items.filter((r: Row) => r.status === 'linked').length} 行 · 待核对/排重/退款资料 {feed.items.filter((r: Row) => r.status !== 'linked').length} 行</p><nav aria-label="匹配结果分类"><SharedButton onClick={() => setView('all')} variant="outline">全部已扫描记录</SharedButton><SharedButton onClick={() => setView('linked')} variant="outline">明确关联</SharedButton><SharedButton onClick={() => setView('exceptions')} variant="outline">待核对异常</SharedButton><SharedButton disabled={busy} onClick={() => void load()} variant="outline">刷新逐笔匹配</SharedButton></nav>{feed.canWrite && <><SharedButton variant="outline" onClick={() => setImportOpen(true)}>导入匹配清单</SharedButton>{importOpen && <CustomerProjectRecordDialog title="导入已核对匹配清单" description="" busy={busy} onClose={() => setImportOpen(false)}><fieldset disabled={busy}><legend>登记已逐笔核对的匹配清单</legend><FormField label={"\u5339\u914D\u6E05\u5355\u6587\u4EF6"}><SharedInput aria-label="匹配清单文件" type="file" accept=".json" onChange={async (e) => {
                    try {
                        const file = e.target.files?.[0];
                        if (!file || file.size > 2 * 1024 * 1024)
                            throw Error('请选择2MB以内的匹配清单');
                        setManifest(JSON.parse(await file.text()));
                        setError('');
                    }
                    catch (x) {
                        setError(String(x));
                    }
                }}/></FormField>{manifest && <p>待登记 {manifest.items?.length || 0} 行 · 包含 {manifest.proofIds?.length || 0} 份原凭证。提交时重新核验原件、版本及范围完整性。</p>}<SharedButton disabled={!manifest} onClick={() => void act('collection-matching-register', manifest)} variant="outline">登记关联并交朱了青核对异常</SharedButton></fieldset></CustomerProjectRecordDialog>}</>}
 <div><div className="relative w-full min-w-0 overflow-x-auto"><ExcelTable className="w-full min-w-full" filterModel={model}><thead><tr>{['凭证原件', '笔次', '群发送人', '消息时间', '原客户备注', '付款人', '凭证收款日期', '币种', '凭证金额', '交易/订单参考', '匹配分类', '关联原表行/发票/金额', '匹配依据', '冲突及待确认事项', '相关/疑似同笔凭证', '确认人', '核对状态', '本人核对意见', '来源版本', '原件/操作'].map(h => <th key={h}>{h}</th>)}</tr></thead><tbody>{model.rows.map(r => <tr key={r.id}>{[r.filename, r.lineIndex + 1, r.sender, r.messageTime, r.expectedLine.customer, r.expectedLine.payer, r.expectedLine.date || '未知', r.expectedLine.currency || '未知', r.expectedLine.amount || '未知', r.expectedLine.reference, labels[r.status], r.targets.map(sourceText).join('；') || '未明确', r.basis, r.issue, r.related.map((x: Row) => sourceName(x.receiptId) + ' 第' + (x.lineIndex + 1) + '笔').join('；'), r.assignedName, r.decision ? decisionLabels[r.decision] : r.status === 'linked' ? '已关联，待本人最终确认' : '待 Ivy / 管理员确认', r.reviewReason || '', r.current ? '一致' : '已变化'].map((c, i) => <td key={i}>{c}</td>)}<td><a href={'/api/workspace/payment-proof-file?id=' + r.proofId}>原件</a>{r.targets.map((t: Row) => <SharedButton key={t.sheet + t.sourceRow} onClick={() => onOpenSource(r.workbookId, t.sheet)} variant="outline">原表第{t.sourceRow}行</SharedButton>)}{feed.canConfirm && r.reviewStatus !== 'reviewed' && r.current && <SharedButton disabled={busy} onClick={() => setReview(r)} variant="outline">本人核对 {r.filename} 第{r.lineIndex + 1}笔</SharedButton>}</td></tr>)}</tbody></ExcelTable></div></div>
 {review && <CustomerProjectRecordDialog title="核对匹配资料" description="" busy={busy} onClose={() => setReview(null)}><form onSubmit={e => { e.preventDefault(); const f = new FormData(e.currentTarget); void act('collection-matching-review', { id: review.id, version: review.version, decision: String(f.get('decision')), reason: String(f.get('reason')) }); }}><fieldset disabled={busy}><legend>Ivy / 管理员核对匹配资料</legend><p>{review.filename} 第{review.lineIndex + 1}笔：{review.issue || review.basis}</p><FormField label={"\u5904\u7406\u610F\u89C1"}><select name="decision" aria-label={"\u5904\u7406\u610F\u89C1"}><option value="needs_evidence">继续补证</option><option value="accept_link">接受当前证据关联</option><option value="reject_link">否决当前关联</option></select></FormField><FormField label={"\u6838\u5BF9\u4F9D\u636E"}><SharedTextarea name="reason" required minLength={4} aria-label={"\u6838\u5BF9\u4F9D\u636E"}/></FormField><></><SharedButton variant="outline">Ivy / 管理员保存核对意见</SharedButton><SharedButton type="button" onClick={() => setReview(null)} variant="outline">取消</SharedButton></fieldset></form></CustomerProjectRecordDialog>}
 </>}</section>;
}
