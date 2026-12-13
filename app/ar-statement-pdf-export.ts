'use client';

import {businessTeamFetch} from './business-team-client';
import {request} from './ui';

type Row = Record<string, any>;

const decimals = new Intl.NumberFormat('en-US', {minimumFractionDigits: 2, maximumFractionDigits: 2});
function fmtNum(cents: number) {
  return decimals.format(Number.isFinite(cents) ? cents / 100 : 0);
}

function wrapTextLines(ctx: CanvasRenderingContext2D, text: string, maxWidth: number) {
  const out: string[] = [];
  for (const paragraph of String(text).split(/\r?\n/)) {
    let line = '';
    for (const ch of paragraph.trimEnd()) {
      if (line && ctx.measureText(line + ch).width > maxWidth) {
        out.push(line);
        line = '';
      }
      line += ch;
    }
    out.push(line);
  }
  return out;
}

async function buildPdfFromJpegPages(canvases: HTMLCanvasElement[]): Promise<Blob> {
  const chunks: BlobPart[] = [];
  const offsets = [0];
  const encoder = new TextEncoder();
  let cursor = 0;
  function push(part: string | Blob) {
    const bytes = typeof part === 'string' ? encoder.encode(part) : part;
    chunks.push(bytes);
    cursor += bytes instanceof Blob ? bytes.size : bytes.byteLength;
  }
  function object(id: number, dictionary: string, stream?: Blob) {
    offsets[id] = cursor;
    push(`${id} 0 obj\n<<${dictionary ? ' ' + dictionary : ''}`);
    if (stream) {
      push(` /Length ${stream.size} >>\nstream\n`);
      push(stream);
      push('\nendstream');
    } else {
      push(' >>');
    }
    push('\nendobj\n');
  }

  push('%PDF-1.4\n%\xFF\xFF\xFF\xFF\n');
  const pageIds = canvases.map((_, i) => 3 + i * 3);
  object(1, '/Type /Catalog /Pages 2 0 R');
  object(2, `/Type /Pages /Count ${pageIds.length} /Kids [${pageIds.map(id => id + ' 0 R').join(' ')}]`);
  const width = 595.28, height = 841.89;
  for (const [idx, canvas] of canvases.entries()) {
    const id = pageIds[idx];
    const image = `/Im${idx + 1}`;
    const jpeg = await new Promise<Blob>((resolve, reject) => {
      canvas.toBlob(blob => blob ? resolve(blob) : reject(new Error('对账单图片生成失败。')), 'image/jpeg', 0.92);
    });
    object(id, `/Type /Page /Parent 2 0 R /MediaBox [0 0 ${width} ${height}] /Resources << /XObject << ${image} ${id + 2} 0 R >> >> /Contents ${id + 1} 0 R`);
    object(id + 1, '', new Blob([`q\n${width} 0 0 ${height} 0 0 cm\n${image} Do\nQ\n`]));
    object(id + 2, `/Type /XObject /Subtype /Image /Width ${canvas.width} /Height ${canvas.height} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode`, jpeg);
  }
  const xref = cursor;
  push(`xref\n0 ${offsets.length}\n0000000000 65535 f \n`);
  for (const offset of offsets.slice(1)) push(`${String(offset).padStart(10, '0')} 00000 n \n`);
  push(`trailer\n<< /Size ${offsets.length} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF`);
  return new Blob(chunks, {type: 'application/pdf'});
}

function renderStatementPages(d: Row) {
  const W = 1488;
  const H = 2105;
  const M = 96;
  const contentW = W - M * 2;
  const bottomLimit = H - 110;
  const fontSans = '"Segoe UI", "PingFang SC", "Microsoft YaHei", Arial, sans-serif';

  const canvases: HTMLCanvasElement[] = [];
  let ctx!: CanvasRenderingContext2D;
  let y = M;

  function font(spec: string, color: string) {
    ctx.font = spec + 'px ' + fontSans;
    ctx.fillStyle = color;
  }
  function lineRule(color: string, width: number) {
    ctx.strokeStyle = color;
    ctx.lineWidth = width;
    ctx.beginPath();
    ctx.moveTo(M, y);
    ctx.lineTo(W - M, y);
    ctx.stroke();
    y += 28;
  }
  function box(height: number, background: string, border: string, width = 1.5) {
    if (background) {
      ctx.fillStyle = background;
      ctx.fillRect(M, y, contentW, height);
    }
    ctx.strokeStyle = border;
    ctx.lineWidth = width;
    ctx.strokeRect(M, y, contentW, height);
  }
  function paragraph(text: string, width: number, lineHeight: number, omitEmpty = false) {
    for (const line of wrapTextLines(ctx, text, width)) {
      if (!line && omitEmpty) continue;
      ctx.fillText(line, M, y);
      y += lineHeight;
    }
  }
  const newPage = (isContinuation: boolean) => {
    const canvas = document.createElement('canvas');
    canvas.width = W;
    canvas.height = H;
    ctx = canvas.getContext('2d')!;
    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(0, 0, W, H);
    ctx.textBaseline = 'top';
    canvases.push(canvas);
    y = M;
    if (isContinuation) {
      font('600 22', '#475569');
      ctx.fillText(`STATEMENT OF ACCOUNT — ${d.number || ''} (Continued)`, M, y);
      y += 42;
      lineRule('#CBD5E1', 2);
    }
  };

  newPage(false);

  font('700 38', '#0F172A');
  paragraph(d.issuerName || 'STATEMENT OF ACCOUNT', contentW - 380, 48);

  font('700 32', '#0071E3');
  ctx.textAlign = 'right';
  ctx.fillText('STATEMENT OF ACCOUNT', W - M, M + 4);
  ctx.textAlign = 'left';

  if (d.issuerAddress || d.issuerContact) {
    font('400 21', '#475569');
    const sub = [d.issuerAddress, d.issuerContact].filter(Boolean).join('\n');
    paragraph(sub, contentW - 260, 30, true);
  }

  y = Math.max(y + 18, M + 96);
  lineRule('#0F172A', 3);

  const metaStartY = y;
  const leftW = Math.floor(contentW * 0.56);
  const rightX = M + leftW + 36;
  const rightW = contentW - leftW - 36;

  font('700 20', '#64748B');
  ctx.fillText('BILL TO', M, y);
  y += 32;
  font('700 26', '#0F172A');
  paragraph(d.customerName || '—', leftW, 36);
  if (d.customerReference) {
    font('400 21', '#334155');
    ctx.fillText(`Account Ref: ${d.customerReference}`, M, y);
    y += 30;
  }
  if (d.customerAddress) {
    font('400 21', '#475569');
    paragraph(d.customerAddress, leftW, 30, true);
  }

  let rightY = metaStartY;
  const metaRows: Array<[string, string]> = [
    ['Statement No.:', String(d.number || '—')],
    ['Statement Date:', String(d.date || '—')],
    ['Currency:', String(d.currency || 'USD')],
  ];
  for (const [k, v] of metaRows) {
    font('600 21', '#64748B');
    ctx.fillText(k, rightX, rightY);
    font('700 22', '#0F172A');
    ctx.textAlign = 'right';
    ctx.fillText(v, rightX + rightW, rightY);
    ctx.textAlign = 'left';
    rightY += 36;
  }

  y = Math.max(y, rightY) + 28;

  const cols: Array<{label: string; w: number; align: 'left' | 'right'}> = [
    {label: 'Date', w: 145, align: 'left'},
    {label: 'PI / Invoice No.', w: 255, align: 'left'},
    {label: 'PO / Order Ref', w: 250, align: 'left'},
    {label: 'Due Date', w: 145, align: 'left'},
    {label: 'Amount', w: 165, align: 'right'},
    {label: 'Paid', w: 155, align: 'right'},
    {label: 'Requested', w: contentW - (145 + 255 + 250 + 145 + 165 + 155), align: 'right'},
  ];

  let columnX = M;
  const anchors = cols.map(col => {
    const x = columnX + (col.align === 'right' ? col.w - 14 : 14);
    columnX += col.w;
    return x;
  });
  function drawCells(cells: string[][], header = false) {
    cols.forEach(({align}, index) => {
      ctx.textAlign = align;
      if (!header) font(index === 1 || index === 6 ? '600 20' : '400 20', '#0F172A');
      cells[index].forEach((line, i) => ctx.fillText(line, anchors[index], y + (header ? 15 : 14) + i * 28));
    });
    ctx.textAlign = 'left';
  }
  const drawTableHeader = () => {
    box(52, '#F1F5F9', '#CBD5E1');
    font('700 20', '#1E293B');
    drawCells(cols.map(col => [col.label]), true);
    y += 52;
  };

  drawTableHeader();

  const lines: Row[] = Array.isArray(d.lines) ? d.lines : [];
  let sumCharge = 0;
  let sumPaid = 0;
  let sumReq = 0;

  for (let idx = 0; idx < lines.length; idx++) {
    const l = lines[idx];
    const charge = Number(l.chargeCents) || 0;
    const paid = Number(l.receivedCents) || 0;
    const req = Number(l.requestedCents ?? l.balanceCents) || 0;
    sumCharge += charge;
    sumPaid += paid;
    sumReq += req;

    ctx.font = `600 20px ${fontSans}`;
    const piWrapped = wrapTextLines(ctx, String(l.piNo || '—'), cols[1].w - 28);
    ctx.font = `400 19px ${fontSans}`;
    const refWrapped = wrapTextLines(ctx, String(l.reference || '—'), cols[2].w - 28);
    const lineCount = Math.max(1, piWrapped.length, refWrapped.length);
    const rowH = Math.max(52, lineCount * 28 + 22);

    if (y + rowH > bottomLimit) {
      newPage(true);
      drawTableHeader();
    }

    box(rowH, idx % 2 ? '#FAFCFF' : '', '#E2E8F0');
    drawCells([
      [String(l.issueDate || '—')],
      piWrapped,
      refWrapped,
      [String(l.dueDate || 'As agreed')],
      [fmtNum(charge)],
      [fmtNum(paid)],
      [fmtNum(req)],
    ]);

    y += rowH;
  }

  if (y + 120 > bottomLimit) newPage(true);
  box(58, '#EFF6FF', '#93C5FD', 2);
  font('700 22', '#0F172A');
  ctx.fillText(`TOTAL (${d.currency || 'USD'})`, M + 16, y + 17);

  ctx.textAlign = 'right';
  ctx.fillText(fmtNum(sumCharge), anchors[4], y + 17);
  ctx.fillText(fmtNum(sumPaid), anchors[5], y + 17);
  ctx.fillStyle = '#0071E3';
  ctx.font = `700 24px ${fontSans}`;
  ctx.fillText(`${d.currency || ''} ${fmtNum(d.totalCents ?? sumReq)}`.trim(), anchors[6], y + 16);
  ctx.textAlign = 'left';
  y += 94;

  const bank = d.bank || {};
  const bankPairs = [
    ['Beneficiary', bank.beneficiary],
    ['Bank / Payment Provider', bank.bankName],
    ['Account No.', bank.accountNumber],
    ['SWIFT / BIC', bank.swift],
  ].filter(([, v]) => Boolean(String(v || '').trim())) as Array<[string, string]>;

  const estBankHeight = 160 + bankPairs.length * 36 + (d.customerNote ? 90 : 0);
  if (y + estBankHeight > bottomLimit) newPage(true);

  font('700 24', '#0F172A');
  ctx.fillText('Payment Instructions', M, y);
  y += 38;

  if (bankPairs.length > 0) {
    const boxPad = 22;
    const boxLinesHeight = bankPairs.length * 36 + boxPad * 2 - 6;
    box(boxLinesHeight, '#F8FAFC', '#CBD5E1');

    let by = y + boxPad;
    for (const [label, val] of bankPairs) {
      font('600 21', '#475569');
      ctx.fillText(`${label}:`, M + 24, by);
      font('700 21', '#0F172A');
      ctx.fillText(val, M + 310, by);
      by += 36;
    }
    y += boxLinesHeight + 24;
  }

  if (d.customerNote) {
    font('600 20', '#334155');
    ctx.fillText('Remarks / Notes:', M, y);
    y += 30;
    font('400 20', '#475569');
    for (const line of wrapTextLines(ctx, String(d.customerNote), contentW)) {
      if (y + 32 > bottomLimit) newPage(true);
      ctx.fillText(line, M, y);
      y += 28;
    }
    y += 16;
  }

  if (y + 70 > bottomLimit) newPage(true);
  font('600 20', '#334155');
  paragraph(`Please quote ${d.number || 'this Statement No.'} with your payment and send the remittance advice. Thank you.`, contentW, 28);

  canvases.forEach((c, idx) => {
    const pctx = c.getContext('2d')!;
    pctx.font = `400 18px ${fontSans}`;
    pctx.fillStyle = '#94A3B8';
    pctx.textAlign = 'right';
    pctx.fillText(`Page ${idx + 1} of ${canvases.length}`, W - M, H - 64);
    pctx.textAlign = 'left';
  });
  return canvases;
}

export async function downloadCustomerStatementPdf(statementId: string, teamId = '', preloadedItem?: Row | null): Promise<void> {
  const qs = new URLSearchParams({id: statementId});
  if (teamId) qs.set('teamId', teamId);

  const checkRes = await businessTeamFetch(`/api/workspace/ar-pi-statement-file?${qs.toString()}`);
  if (!checkRes.ok) {
    const error = await checkRes.json().catch(() => null) as {error?: string} | null;
    throw new Error(error?.error || '对账单暂不可导出。');
  }

  let item = preloadedItem;
  if (!item || !Array.isArray(item.lines) || !item.issuerName) {
    const detail = await request(`ar-pi-statement-detail?${qs.toString()}`);
    item = detail?.item;
  }
  if (!item) throw new Error('未读取到 Statement 内容。');

  const pdfBlob = await buildPdfFromJpegPages(renderStatementPages(item));
  const url = URL.createObjectURL(pdfBlob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `${item.number || 'Statement'}.pdf`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1500);
}
