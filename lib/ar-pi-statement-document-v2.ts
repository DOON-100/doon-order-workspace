import {customerDocumentStyles} from './customer-document-styles';
import type {Entity} from './domain';
const esc=(v:unknown)=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]!));
const money=(n:number)=>(n/100).toLocaleString('en-US',{minimumFractionDigits:2,maximumFractionDigits:2});
/** Open-item structure: Sage Accounting Settings, page 16.
 * https://www.sage.com/en-ca/-/media/files/sagedotcom/canada/documents/pdf/module4sagebusinesscloudaccountingsettingscad.pdf#page=16
 * Selected PI scope and partial requests are labelled DOON extensions, not full-account balances.
 */
export function arPiStatementDocumentV2(d:Entity,approved:boolean){
 const bank=d.bank,lines=d.lines as Entity[],totals=lines.reduce((t,l)=>({amount:t.amount+l.chargeCents,paid:t.paid+l.receivedCents,balance:t.balance+l.balanceCents}),{amount:0,paid:0,balance:0});
 const ageing=[0,0,0,0,0,0],asAt=Date.parse(d.date+'T00:00:00Z');
 for(const l of lines){const due=l.dueDate?Date.parse(l.dueDate+'T00:00:00Z'):NaN,days=Math.round((asAt-due)/86400000),bucket=!Number.isFinite(days)?5:days<=0?0:days<=30?1:days<=60?2:days<=90?3:4;ageing[bucket]+=l.balanceCents;}
 const ageLabels=['Current','1–30 days overdue','31–60 days overdue','61–90 days overdue','90+ days overdue'];if(ageing[5])ageLabels.push('No due date');
 return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${esc(d.number)}</title><style>${customerDocumentStyles}</style></head><body>
<header><h1>${esc(d.issuerName)}</h1>${d.issuerAddress?`<pre>${esc(d.issuerAddress)}</pre>`:''}${d.issuerContact?`<p>${esc(d.issuerContact)}</p>`:''}<h2>STATEMENT OF ACCOUNT</h2></header>
${approved?'':'<p class="draft">DRAFT</p>'}
<p><strong>Statement date:</strong> ${esc(d.date)} &nbsp; <strong>Statement No.:</strong> ${esc(d.number)} &nbsp; <strong>Currency:</strong> ${esc(d.currency)}</p>
<p><strong>Customer:</strong> ${esc(d.customerName)}${d.customerReference?`<br><strong>Account reference:</strong> ${esc(d.customerReference)}`:''}${d.customerAddress?`<br>${esc(d.customerAddress).replaceAll('\n','<br>')}`:''}</p>
<p><strong>Outstanding items — selected PI / invoices</strong></p>
<table><thead><tr><th>Date</th><th>PI / Invoice No.</th><th>Reference / PO</th><th>Due Date</th><th class="amount">Amount</th><th class="amount">Paid</th><th class="amount">Balance</th></tr></thead><tbody>
${lines.map(l=>`<tr><td>${esc(l.issueDate||'—')}</td><td>${esc(l.piNo)}</td><td>${esc(l.reference||'—')}</td><td>${esc(l.dueDate||'—')}</td><td class="amount">${money(l.chargeCents)}</td><td class="amount">${money(l.receivedCents)}</td><td class="amount">${money(l.balanceCents)}</td></tr>`).join('')}
</tbody><tfoot><tr><th colspan="4">TOTAL (${esc(d.currency)})</th><th class="amount">${money(totals.amount)}</th><th class="amount">${money(totals.paid)}</th><th class="amount">${money(totals.balance)}</th></tr></tfoot></table>
<p class="amount"><strong>BALANCE DUE — SELECTED ITEMS: ${esc(d.currency)} ${money(totals.balance)}</strong></p>
${d.totalCents!==totals.balance?`<p class="amount"><strong>PAYMENT REQUESTED THIS TIME: ${esc(d.currency)} ${money(d.totalCents)}</strong><br>This is a partial payment request. The outstanding balance above remains unchanged.</p>`:''}
<h3>Ageing summary (${esc(d.currency)})</h3><table><thead><tr>${ageLabels.map(label=>`<th class="amount">${label}</th>`).join('')}</tr></thead><tbody><tr>${ageLabels.map((_,i)=>`<td class="amount">${money(ageing[i])}</td>`).join('')}</tr></tbody></table>
<h3>Payment instructions</h3>${bank.beneficiary||bank.bankName||bank.accountNumber?`<p>${[['Beneficiary',bank.beneficiary],['Bank / Payment provider',bank.bankName],['Account No.',bank.accountNumber],['SWIFT / BIC',bank.swift]].filter(([,v])=>v).map(([label,value])=>`<strong>${label}:</strong> ${esc(value)}`).join('<br>')}</p>`:'<p>Payment details to be confirmed.</p>'}
${d.customerNote?`<pre>${esc(d.customerNote)}</pre>`:''}
<p>Please quote <strong>${esc(d.number)}</strong> with your payment and send the remittance advice. This statement covers the selected items only, as at the statement date. Thank you.</p>
</body></html>`;
}
