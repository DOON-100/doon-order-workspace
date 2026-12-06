import type {Entity} from './domain';
const esc=(v:unknown)=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]!));
const money=(n:unknown)=>typeof n==='number'?(n/100).toFixed(2):'待核对 / Unknown';
/** Only frozen statement data is rendered. No live profiles, receipts or business rows. */
export function arAccountStatementHtml(d:Entity){
 if(!d.accountSummary)return '';
 const summary=d.accountSummary,totals=summary.totalsByCurrency?.[d.currency];
 return `<section><h2>统一客户余额 / Customer account balance</h2><p>${esc(summary.basis)}</p><p>应收余额（已知部分） ${money(totals?.knownReceivableBalanceCents)} · 未分配预收 ${money(totals?.knownAdvanceCents)} · 净余额 ${money(totals?.netBalanceCents)} ${esc(d.currency)}</p><p>正数为应收，负数为预收／贷方余额。口径不一致或存在未知项时完整净余额保持未知。</p><table><thead><tr><th>来源 / Source</th><th>单号 / Document</th><th>主体 / Entity</th><th>所属组 / Team</th><th>截至日 / As of</th><th>余额 / Balance</th><th>本位币余额 CNY</th><th>依据 / Basis</th></tr></thead><tbody>${(d.accountLines||[]).map((r:Entity)=>`<tr><td>${esc(r.sourceKind)}</td><td>${esc(r.invoiceNo||r.title)}</td><td>${esc(r.receivingEntity||'待核对')}</td><td>${esc(r.teamName)}</td><td>${esc(r.asOf||r.date)}</td><td>${money(r.balanceCents)}</td><td>${money(r.baseBalanceCents)}</td><td>${esc([r.statementIssue,...(r.issues||[])].filter(Boolean).join('；'))}</td></tr>`).join('')}</tbody></table></section>`;
}
