'use client';

import {businessTeamFetch} from './business-team-client';
import {request} from './ui';

type Row = Record<string, any>;

function fmtNum(cents: unknown): string {
  const n = typeof cents === 'number' && Number.isFinite(cents) ? cents : 0;
  return (n / 100).toLocaleString('en-US', {minimumFractionDigits: 2, maximumFractionDigits: 2});
}

function wrapTextLines(ctx: CanvasRenderingContext2D, text: string, maxWidth: number): string[] {
  const rawParagraphs = String(text || '').split(/\r?\n/);
  const out: string[] = [];
  for (const para of rawParagraphs) {
    const trimmed = para.trimEnd();
    if (!trimmed) {
      out.push('');
      continue;
    }
    let line = '';
    for (const ch of Array.from(trimmed)) {
      const test = line + ch;
      if (line && ctx.measureText(test).width > maxWidth) {
        out.push(line);
        line = ch;
      } else {
        line = test;
      }
    }
    if (line) out.push(line);
  }
  return out.length ? out : [''];
}

function dataUrlToBytes(dataUrl: string): Uint8Array {
  const base64 = dataUrl.split(',')[1] || '';
  const bin = atob(base64);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return bytes;
}

function buildPdfFromJpegPages(pages: Array<{jpeg: Uint8Array; widthPx: number; heightPx: number}>): Blob {
  const pageW = 595.28;
  const pageH = 841.89;
  const enc = new TextEncoder();
  const chunks: Uint8Array[] = [];
  const offsets: number[] = [0];
  let cursor = 0;

  const pushStr = (s: string) => {
    const b = enc.encode(s);
    chunks.push(b);
    cursor += b.byteLength;
  };
  const pushBytes = (b: Uint8Array) => {
    chunks.push(b);
    cursor += b.byteLength;
  };

  pushStr('%PDF-1.4\n%\xFF\xFF\xFF\xFF\n');

  // Object 1: Catalog, Object 2: Pages
  // For each page i (0..N-1):
  //   pageObj = 3 + i * 3
  //   contentObj = 4 + i * 3
  //   imgObj = 5 + i * 3
  const pageObjIds = pages.map((_, i) => 3 + i * 3);

  offsets[1] = cursor;
  pushStr('1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n');

  offsets[2] = cursor;
  pushStr(`2 0 obj\n<< /Type /Pages /Count ${pages.length} /Kids [${pageObjIds.map(id => `${id} 0 R`).join(' ')}] >>\nendobj\n`);

  pages.forEach((p, idx) => {
    const pageId = 3 + idx * 3;
    const contentId = 4 + idx * 3;
    const imgId = 5 + idx * 3;
    const imgName = `/Im${idx + 1}`;
    const contentStream = `q\n${pageW.toFixed(2)} 0 0 ${pageH.toFixed(2)} 0 0 cm\n${imgName} Do\nQ\n`;
    const contentBytes = enc.encode(contentStream);

    offsets[pageId] = cursor;
    pushStr(
      `${pageId} 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${pageW.toFixed(2)} ${pageH.toFixed(2)}] /Resources << /XObject << ${imgName} ${imgId} 0 R >> >> /Contents ${contentId} 0 R >>\nendobj\n`,
    );

    offsets[contentId] = cursor;
    pushStr(`${contentId} 0 obj\n<< /Length ${contentBytes.byteLength} >>\nstream\n`);
    pushBytes(contentBytes);
    pushStr('\nendstream\nendobj\n');

    offsets[imgId] = cursor;
    pushStr(
      `${imgId} 0 obj\n<< /Type /XObject /Subtype /Image /Width ${p.widthPx} /Height ${p.heightPx} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${p.jpeg.byteLength} >>\nstream\n`,
    );
    pushBytes(p.jpeg);
    pushStr('\nendstream\nendobj\n');
  });

  const totalObjs = 2 + pages.length * 3;
  const xrefOffset = cursor;
  pushStr(`xref\n0 ${totalObjs + 1}\n0000000000 65535 f \n`);
  for (let id = 1; id <= totalObjs; id++) {
    pushStr(`${String(offsets[id] || 0).padStart(10, '0')} 00000 n \n`);
  }
  pushStr(`trailer\n<< /Size ${totalObjs + 1} /Root 1 0 R >>\nstartxref\n${xrefOffset}\n%%EOF`);

  return new Blob(chunks as BlobPart[], {type: 'application/pdf'});
}

function renderStatementPages(d: Row): Array<{jpeg: Uint8Array; widthPx: number; heightPx: number}> {
  const W = 1488;
  const H = 2105;
  const M = 96;
  const contentW = W - M * 2;
  const bottomLimit = H - 110;
  const fontSans = '"Segoe UI", "PingFang SC", "Microsoft YaHei", Arial, sans-serif';

  const canvases: HTMLCanvasElement[] = [];
  let canvas = document.createElement('canvas');
  let ctx = canvas.getContext('2d')!;
  let y = M;

  const newPage = (isContinuation: boolean) => {
    canvas = document.createElement('canvas');
    canvas.width = W;
    canvas.height = H;
    ctx = canvas.getContext('2d')!;
    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(0, 0, W, H);
    ctx.textBaseline = 'top';
    canvases.push(canvas);
    y = M;
    if (isContinuation) {
      ctx.font = `600 22px ${fontSans}`;
      ctx.fillStyle = '#475569';
      ctx.fillText(`STATEMENT OF ACCOUNT — ${d.number || ''} (Continued)`, M, y);
      y += 42;
      ctx.strokeStyle = '#CBD5E1';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(M, y);
      ctx.lineTo(W - M, y);
      ctx.stroke();
      y += 28;
    }
  };

  newPage(false);

  // Header: Issuer & Title
  ctx.font = `700 38px ${fontSans}`;
  ctx.fillStyle = '#0F172A';
  const issuerLines = wrapTextLines(ctx, d.issuerName || 'STATEMENT OF ACCOUNT', contentW - 380);
  for (const line of issuerLines) {
    ctx.fillText(line, M, y);
    y += 48;
  }

  // Right-aligned badge title
  ctx.font = `700 32px ${fontSans}`;
  ctx.fillStyle = '#0071E3';
  ctx.textAlign = 'right';
  ctx.fillText('STATEMENT OF ACCOUNT', W - M, M + 4);
  ctx.textAlign = 'left';

  if (d.issuerAddress || d.issuerContact) {
    ctx.font = `400 21px ${fontSans}`;
    ctx.fillStyle = '#475569';
    const sub = [d.issuerAddress, d.issuerContact].filter(Boolean).join('\n');
    for (const line of wrapTextLines(ctx, sub, contentW - 260)) {
      if (!line) continue;
      ctx.fillText(line, M, y);
      y += 30;
    }
  }

  y = Math.max(y + 18, M + 96);
  ctx.strokeStyle = '#0F172A';
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.moveTo(M, y);
  ctx.lineTo(W - M, y);
  ctx.stroke();
  y += 28;

  // Two-column metadata: Bill To (left) | Statement Info (right)
  const metaStartY = y;
  const leftW = Math.floor(contentW * 0.56);
  const rightX = M + leftW + 36;
  const rightW = contentW - leftW - 36;

  ctx.font = `700 20px ${fontSans}`;
  ctx.fillStyle = '#64748B';
  ctx.fillText('BILL TO', M, y);
  let leftY = y + 32;
  ctx.font = `700 26px ${fontSans}`;
  ctx.fillStyle = '#0F172A';
  for (const line of wrapTextLines(ctx, d.customerName || '—', leftW)) {
    ctx.fillText(line, M, leftY);
    leftY += 36;
  }
  if (d.customerReference) {
    ctx.font = `400 21px ${fontSans}`;
    ctx.fillStyle = '#334155';
    ctx.fillText(`Account Ref: ${d.customerReference}`, M, leftY);
    leftY += 30;
  }
  if (d.customerAddress) {
    ctx.font = `400 21px ${fontSans}`;
    ctx.fillStyle = '#475569';
    for (const line of wrapTextLines(ctx, d.customerAddress, leftW)) {
      if (!line) continue;
      ctx.fillText(line, M, leftY);
      leftY += 30;
    }
  }

  let rightY = metaStartY;
  const metaRows: Array<[string, string]> = [
    ['Statement No.:', String(d.number || '—')],
    ['Statement Date:', String(d.date || '—')],
    ['Currency:', String(d.currency || 'USD')],
  ];
  for (const [k, v] of metaRows) {
    ctx.font = `600 21px ${fontSans}`;
    ctx.fillStyle = '#64748B';
    ctx.fillText(k, rightX, rightY);
    ctx.font = `700 22px ${fontSans}`;
    ctx.fillStyle = '#0F172A';
    ctx.textAlign = 'right';
    ctx.fillText(v, rightX + rightW, rightY);
    ctx.textAlign = 'left';
    rightY += 36;
  }

  y = Math.max(leftY, rightY) + 28;

  // Table columns
  const cols: Array<{label: string; w: number; align: 'left' | 'right'}> = [
    {label: 'Date', w: 145, align: 'left'},
    {label: 'PI / Invoice No.', w: 255, align: 'left'},
    {label: 'PO / Order Ref', w: 250, align: 'left'},
    {label: 'Due Date', w: 145, align: 'left'},
    {label: 'Amount', w: 165, align: 'right'},
    {label: 'Paid', w: 155, align: 'right'},
    {label: 'Requested', w: contentW - (145 + 255 + 250 + 145 + 165 + 155), align: 'right'},
  ];

  const drawTableHeader = () => {
    const h = 52;
    ctx.fillStyle = '#F1F5F9';
    ctx.fillRect(M, y, contentW, h);
    ctx.strokeStyle = '#CBD5E1';
    ctx.lineWidth = 1.5;
    ctx.strokeRect(M, y, contentW, h);
    let cx = M;
    ctx.font = `700 20px ${fontSans}`;
    ctx.fillStyle = '#1E293B';
    for (const col of cols) {
      if (col.align === 'right') {
        ctx.textAlign = 'right';
        ctx.fillText(col.label, cx + col.w - 14, y + 15);
        ctx.textAlign = 'left';
      } else {
        ctx.fillText(col.label, cx + 14, y + 15);
      }
      cx += col.w;
    }
    y += h;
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

    if (idx % 2 === 1) {
      ctx.fillStyle = '#FAFCFF';
      ctx.fillRect(M, y, contentW, rowH);
    }
    ctx.strokeStyle = '#E2E8F0';
    ctx.lineWidth = 1.5;
    ctx.strokeRect(M, y, contentW, rowH);

    let cx = M;
    const cellValues = [
      [String(l.issueDate || '—')],
      piWrapped,
      refWrapped,
      [String(l.dueDate || 'As agreed')],
      [fmtNum(charge)],
      [fmtNum(paid)],
      [fmtNum(req)],
    ];

    cols.forEach((col, ci) => {
      ctx.font = ci === 1 || ci === 6 ? `600 20px ${fontSans}` : `400 20px ${fontSans}`;
      ctx.fillStyle = '#0F172A';
      const arr = cellValues[ci];
      arr.forEach((txt, li) => {
        const ty = y + 14 + li * 28;
        if (col.align === 'right') {
          ctx.textAlign = 'right';
          ctx.fillText(txt, cx + col.w - 14, ty);
          ctx.textAlign = 'left';
        } else {
          ctx.fillText(txt, cx + 14, ty);
        }
      });
      cx += col.w;
    });

    y += rowH;
  }

  // Total Footer Row
  if (y + 120 > bottomLimit) newPage(true);
  const totalRowH = 58;
  ctx.fillStyle = '#EFF6FF';
  ctx.fillRect(M, y, contentW, totalRowH);
  ctx.strokeStyle = '#93C5FD';
  ctx.lineWidth = 2;
  ctx.strokeRect(M, y, contentW, totalRowH);

  ctx.font = `700 22px ${fontSans}`;
  ctx.fillStyle = '#0F172A';
  ctx.fillText(`TOTAL (${d.currency || 'USD'})`, M + 16, y + 17);

  let tx = M + cols[0].w + cols[1].w + cols[2].w + cols[3].w;
  ctx.textAlign = 'right';
  ctx.fillText(fmtNum(sumCharge), tx + cols[4].w - 14, y + 17);
  tx += cols[4].w;
  ctx.fillText(fmtNum(sumPaid), tx + cols[5].w - 14, y + 17);
  tx += cols[5].w;
  ctx.fillStyle = '#0071E3';
  ctx.font = `700 24px ${fontSans}`;
  ctx.fillText(`${d.currency || ''} ${fmtNum(d.totalCents ?? sumReq)}`.trim(), tx + cols[6].w - 14, y + 16);
  ctx.textAlign = 'left';
  y += totalRowH + 36;

  // Payment Instructions Block
  const bank = d.bank || {};
  const bankPairs = [
    ['Beneficiary', bank.beneficiary],
    ['Bank / Payment Provider', bank.bankName],
    ['Account No.', bank.accountNumber],
    ['SWIFT / BIC', bank.swift],
  ].filter(([, v]) => Boolean(String(v || '').trim())) as Array<[string, string]>;

  const estBankHeight = 160 + bankPairs.length * 36 + (d.customerNote ? 90 : 0);
  if (y + estBankHeight > bottomLimit) newPage(true);

  ctx.font = `700 24px ${fontSans}`;
  ctx.fillStyle = '#0F172A';
  ctx.fillText('Payment Instructions', M, y);
  y += 38;

  if (bankPairs.length > 0) {
    const boxPad = 22;
    const boxLinesHeight = bankPairs.length * 36 + boxPad * 2 - 6;
    ctx.fillStyle = '#F8FAFC';
    ctx.fillRect(M, y, contentW, boxLinesHeight);
    ctx.strokeStyle = '#CBD5E1';
    ctx.lineWidth = 1.5;
    ctx.strokeRect(M, y, contentW, boxLinesHeight);

    let by = y + boxPad;
    for (const [label, val] of bankPairs) {
      ctx.font = `600 21px ${fontSans}`;
      ctx.fillStyle = '#475569';
      ctx.fillText(`${label}:`, M + 24, by);
      ctx.font = `700 21px ${fontSans}`;
      ctx.fillStyle = '#0F172A';
      ctx.fillText(val, M + 310, by);
      by += 36;
    }
    y += boxLinesHeight + 24;
  }

  if (d.customerNote) {
    ctx.font = `600 20px ${fontSans}`;
    ctx.fillStyle = '#334155';
    ctx.fillText('Remarks / Notes:', M, y);
    y += 30;
    ctx.font = `400 20px ${fontSans}`;
    ctx.fillStyle = '#475569';
    for (const line of wrapTextLines(ctx, String(d.customerNote), contentW)) {
      if (y + 32 > bottomLimit) newPage(true);
      ctx.fillText(line, M, y);
      y += 28;
    }
    y += 16;
  }

  if (y + 70 > bottomLimit) newPage(true);
  ctx.font = `600 20px ${fontSans}`;
  ctx.fillStyle = '#334155';
  for (const line of wrapTextLines(
    ctx,
    `Please quote ${d.number || 'this Statement No.'} with your payment and send the remittance advice. Thank you.`,
    contentW,
  )) {
    ctx.fillText(line, M, y);
    y += 28;
  }

  // Page numbers at bottom
  canvases.forEach((c, idx) => {
    const pctx = c.getContext('2d')!;
    pctx.font = `400 18px ${fontSans}`;
    pctx.fillStyle = '#94A3B8';
    pctx.textAlign = 'right';
    pctx.fillText(`Page ${idx + 1} of ${canvases.length}`, W - M, H - 64);
    pctx.textAlign = 'left';
  });

  return canvases.map(c => ({
    jpeg: dataUrlToBytes(c.toDataURL('image/jpeg', 0.92)),
    widthPx: c.width,
    heightPx: c.height,
  }));
}

export async function downloadCustomerStatementPdf(statementId: string, teamId = '', preloadedItem?: Row | null): Promise<void> {
  const qs = new URLSearchParams({id: statementId});
  if (teamId) qs.set('teamId', teamId);

  // Enforce server-side export permission & source validation first
  const checkRes = await businessTeamFetch(`/api/workspace/ar-pi-statement-file?${qs.toString()}`);
  if (!checkRes.ok) {
    let errMsg = '对账单暂不可导出。';
    try {
      const errJson = (await checkRes.json()) as any;
      if (errJson?.error) errMsg = errJson.error;
    } catch {
      // ignore json parse failure
    }
    throw new Error(errMsg);
  }

  let item = preloadedItem;
  if (!item || !Array.isArray(item.lines) || !item.issuerName) {
    const detail = await request(`ar-pi-statement-detail?${qs.toString()}`);
    item = detail?.item;
  }
  if (!item) throw new Error('未读取到 Statement 内容。');

  const pages = renderStatementPages(item);
  const pdfBlob = buildPdfFromJpegPages(pages);
  const url = URL.createObjectURL(pdfBlob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `${item.number || 'Statement'}.pdf`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1500);
}
