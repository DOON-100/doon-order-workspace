'use client';

import {useEffect, useRef, useState} from 'react';
import {useQuery, useQueryClient} from '@tanstack/react-query';
import {Download, FileText, Upload} from 'lucide-react';
import {Button} from '@/components/ui/button';
import {Textarea} from '@/components/ui/textarea';
import {CustomerProjectRecordDialog} from './customer-project-record-dialog';
import {ExcelTable, useExcelColumnFilters} from './excel-table';
import {MoneyInput} from './money-input';
import {ServiceSearchSelect} from './service-search-select';
import {Field, Input, request, dateTime} from './ui';
import {useBusinessTeamScope} from './business-team-context';
import {clientId} from '@/lib/client-id';
import {notify} from './ui-feedback';
import {downloadCustomerStatementPdf} from './ar-statement-pdf-export';
import {LocalFilePickedCard, RemoteArFilePreviewDialog, renameFileToDocNumber, type RemoteArAttachmentRef} from './ar-file-preview';

type Row = Record<string, any>;

const STATUS_LABELS: Row = {
  draft: '待客户打款',
  pending_review: '已传水单 · 待 Ivy 查账',
  approved: '已核对完成',
  cancelled: '已解绑',
};

const ISSUER_NAMES: Row = {
  doon_hk: 'DOON EYEWEAR (HK) LIMITED',
  doon_cn: '深圳度昂',
  moni_cn: '魔你',
  doon_jp: '日本公司',
};

const CURRENCY_SYMBOLS: Record<string, string> = {
  USD: '$',
  CNY: '¥',
  RMB: '¥',
  HKD: '$',
  EUR: '€',
  GBP: '£',
  JPY: '¥',
  AUD: '$',
  CAD: '$',
};

function fmtMoney(cents: number, currency = ''): string {
  const num = ((cents || 0) / 100).toLocaleString('en-US', {minimumFractionDigits: 2, maximumFractionDigits: 2});
  if (!currency) return num;
  const code = currency.toUpperCase();
  const sym = CURRENCY_SYMBOLS[code] || '';
  return sym ? `${code} ${sym}${num}` : `${code} ${num}`;
}

const amount = (n: number) => (n / 100).toLocaleString('en-US', {minimumFractionDigits: 2, maximumFractionDigits: 2});
const values = (r: Row) => [r.number, r.customerName, r.date, r.currency, r.totalCents / 100, STATUS_LABELS[r.status] || r.status, r.createdBy, r.createdAt, r.version];
const headers = ['Statement 编号', '客户', '出单日期', '币种', '本次收款金额', '状态', '制单人', '生成时间', '版本'];

export function ArPiStatementsPanel({
  data,
  pis,
  selectedIds = [],
  onClear,
  review = false,
  onDirtyChange,
  autoCreateTick = 0,
  extraActions,
  hideList = false,
  openStatementRequest = null,
  onGoToIvy,
}: {
  data: any;
  pis: Row[];
  selectedIds?: string[];
  onClear?: () => void;
  review?: boolean;
  onDirtyChange?: (dirty: boolean) => void;
  autoCreateTick?: number;
  extraActions?: React.ReactNode;
  hideList?: boolean;
  openStatementRequest?: {id: string; tick: number; focusUpload?: boolean; editMode?: boolean} | null;
  onGoToIvy?: (statementId: string) => void;
}) {
  const team = useBusinessTeamScope()?.teamId || '';
  const scope = JSON.stringify([data.me.id, data.arModuleAccess?.scopeKey, team]);
  const cache = useQueryClient();
  const q = useQuery({
    queryKey: ['ar-pi-statements', scope, data.revision],
    queryFn: ({signal}) => request('ar-pi-statements' + (team ? '?teamId=' + encodeURIComponent(team) : ''), undefined, {signal}),
    retry: false,
  });

  const allRows: Row[] = q.data?.items || [];
  const rows = allRows.filter(r => r.status !== 'cancelled');
  const model = useExcelColumnFilters(rows, values);
  const canWrite = !data.arModuleAccess?.readOnly && !!data.arModuleAccess?.allowed;

  const [form, setForm] = useState<Row | null>(null);
  const [item, setItem] = useState<Row | null>(null);
  const [history, setHistory] = useState<Row[]>([]);
  const [loading, setLoading] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [reason, setReason] = useState('');
  const [showRejectBox, setShowRejectBox] = useState(false);
  const [windowScope, setWindowScope] = useState('');
  const [slipFile, setSlipFile] = useState<File | null>(null);
  const [slipDragOver, setSlipDragOver] = useState(false);
  const [remittanceNote, setRemittanceNote] = useState('');
  const [previewTarget, setPreviewTarget] = useState<RemoteArAttachmentRef | null>(null);
  const uploadSectionRef = useRef<HTMLDivElement>(null);

  const visiblePiIds = useRef(new Set<string>());
  visiblePiIds.current = new Set(pis.map(p => p.id));
  const root = useRef<HTMLElement>(null);
  const closeRef = useRef(() => {});
  const scopeRef = useRef(scope);
  const sequence = useRef(0);
  const controller = useRef<AbortController | null>(null);
  const pending = useRef<{key: string; token: string} | null>(null);
  const frame = useRef<HTMLIFrameElement>(null);
  const inflight = useRef(false);
  scopeRef.current = scope;

  useEffect(() => {
    controller.current?.abort();
    sequence.current++;
    setForm(null);
    setItem(null);
    setHistory([]);
    setError('');
    setPreviewTarget(null);
    pending.current = null;
    return () => {
      controller.current?.abort();
      sequence.current++;
    };
  }, [scope]);

  useEffect(() => {
    if (q.isError) {
      controller.current?.abort();
      sequence.current++;
      setItem(null);
      setForm(null);
    }
  }, [q.isError]);

  useEffect(() => {
    onDirtyChange?.(!!form || busy);
    return () => onDirtyChange?.(false);
  }, [form, busy, onDirtyChange]);

  useEffect(() => {
    if (item && item.lines.some((l: Row) => !visiblePiIds.current.has(l.piId))) {
      controller.current?.abort();
      sequence.current++;
      setItem(null);
      setForm(null);
      setLoading(false);
    }
  }, [pis, item]);

  const patch = (k: string, v: any) => setForm(f => (f ? {...f, [k]: v} : f));
  const api = (name: string) => name + (team ? '?teamId=' + encodeURIComponent(team) : '');

  async function refreshAll() {
    await Promise.all([
      cache.invalidateQueries({queryKey: ['ar-pi-statements']}),
      cache.invalidateQueries({queryKey: ['ar-order-pi-workspace']}),
      cache.invalidateQueries({queryKey: ['ar-order-pi-payments-workspace']}),
    ]);
  }

  function close() {
    if (busy) return;
    if (form && !window.confirm('放弃未保存的 Statement 草稿？')) return;
    controller.current?.abort();
    sequence.current++;
    setForm(null);
    setItem(null);
    setError('');
    setShowRejectBox(false);
    setSlipFile(null);
    setRemittanceNote('');
  }
  closeRef.current = close;

  useEffect(() => {
    if (item && !form && !busy) {
      const panel = root.current?.querySelector<HTMLElement>('[role=dialog]');
      const dialogs = document.querySelectorAll('[role=dialog][aria-modal=true]');
      if (panel && dialogs[dialogs.length - 1] === panel) panel.focus();
    }
  }, [item?.id, item?.status, form, busy]);

  useEffect(() => {
    if (!item || form || item.status !== 'draft' || !item.canWrite || busy) return;
    const onPaste = (e: ClipboardEvent) => {
      const cd = e.clipboardData;
      if (!cd) return;
      let f: File | null = cd.files && cd.files.length > 0 ? cd.files[0] : null;
      if (!f && cd.items) {
        for (const it of Array.from(cd.items)) {
          if (it.kind === 'file') {
            const got = it.getAsFile();
            if (got) {
              f = got;
              break;
            }
          }
        }
      }
      if (!f) return;
      if (!(f.type.startsWith('image/') || f.type === 'application/pdf' || /\.(pdf|png|jpe?g)$/i.test(f.name))) return;
      if (f.size > 10 * 1024 * 1024) {
        setError('客户水单文件不能超过 10 MB。');
        return;
      }
      const renamed = renameFileToDocNumber(f, `${item.number}-客水单`);
      e.preventDefault();
      setSlipFile(renamed);
      notify.success(`已粘贴客户水单：${renamed.name}`);
    };
    window.addEventListener('paste', onPaste);
    return () => window.removeEventListener('paste', onPaste);
  }, [item?.id, item?.number, item?.status, item?.canWrite, form, busy]);

  function create(existing?: Row) {
    const chosen = existing
      ? existing.lines.map((l: Row) => pis.find(p => p.id === l.piId)).filter(Boolean)
      : selectedIds.map(id => pis.find(p => p.id === id)).filter(Boolean);
    if (chosen.length !== (existing ? existing.lines.length : selectedIds.length)) {
      notify.error('所选 PI 的可见范围已变化，请重新勾选。');
      return;
    }
    if (!existing && chosen.length < 2) {
      notify.error('合并生成 Statement 请至少勾选同一客户的 2 张已生效未结清 PI；单张 PI 收款请直接在该行点击「上传客水单」。');
      return;
    }
    const first = chosen[0];
    const previousBanks = [
      ...new Map(
        allRows
          .filter(r => r.bank?.accountNumber && r.receivingEntity === first.receivingEntity && r.currency === first.currency)
          .map(r => [JSON.stringify(r.bank), r.bank]),
      ).values(),
    ];
    if (
      chosen.some(
        (p: Row) =>
          p.status !== 'registered' ||
          !(p.balanceCents > 0) ||
          p.customerId !== first.customerId ||
          p.currency !== first.currency ||
          p.receivingEntity !== first.receivingEntity,
      )
    ) {
      notify.error('请勾选同一客户、同币种、同收款主体的「已审核生效」且未结清的 PI。');
      return;
    }
    setWindowScope(scope);
    setItem(null);
    setError('');
    pending.current = null;
    setForm({
      id: existing?.id,
      version: existing?.version,
      issuerName: existing?.issuerName || ISSUER_NAMES[first.receivingEntity] || '',
      issuerAddress: existing?.issuerAddress || '',
      issuerContact: existing?.issuerContact || '',
      customerReference: existing?.customerReference || '',
      customerName: existing?.customerName || first.customer || '',
      customerAddress: existing?.customerAddress || '',
      customerNote: existing?.customerNote || '',
      bank: existing?.bank || (previousBanks.length === 1 ? previousBanks[0] : null) || {
        beneficiary: ISSUER_NAMES[first.receivingEntity] || '',
        bankName: '',
        accountNumber: first.receivingAccount || '',
        swift: '',
      },
      lines: chosen.map((p: Row) => ({
        piId: p.id,
        piVersion: p.version,
        amount: ((existing?.lines.find((l: Row) => l.piId === p.id)?.requestedCents ?? p.balanceCents) / 100).toFixed(2),
      })),
    });
  }

  async function show(id: string, focusUpload = false) {
    controller.current?.abort();
    const abort = new AbortController();
    const seq = ++sequence.current;
    const at = scope;
    controller.current = abort;
    setWindowScope(scope);
    setForm(null);
    setItem(null);
    setLoading(true);
    setError('');
    setShowRejectBox(false);
    setSlipFile(null);
    setRemittanceNote('');
    setHistory([]);
    try {
      const d = await request(api('ar-pi-statement-detail') + (team ? '&' : '?') + 'id=' + encodeURIComponent(id), undefined, {signal: abort.signal});
      if (seq === sequence.current && at === scopeRef.current && d.item.lines.every((l: Row) => visiblePiIds.current.has(l.piId))) {
        setItem(d.item);
        setHistory(d.history || []);
        if (focusUpload) {
          setTimeout(() => uploadSectionRef.current?.scrollIntoView({behavior: 'smooth', block: 'nearest'}), 80);
        }
      }
    } catch (e) {
      if ((e as Error).name !== 'AbortError' && seq === sequence.current) setError((e as Error).message);
    } finally {
      if (seq === sequence.current) setLoading(false);
    }
  }

  async function send(action: string, payload: Row) {
    const key = JSON.stringify({action, payload});
    if (pending.current?.key !== key) pending.current = {key, token: clientId()};
    const d = await request(api(action), {...payload, token: pending.current.token});
    pending.current = null;
    return d;
  }

  async function save(e: React.FormEvent) {
    e.preventDefault();
    if (!form || inflight.current) return;
    inflight.current = true;
    setBusy(true);
    setError('');
    const at = scope;
    try {
      const d = await send('ar-pi-statement-save', form);
      if (at !== scopeRef.current) return;
      setForm(null);
      setItem(d.item);
      onClear?.();
      await refreshAll();
      notify.success(`已合并生成 ${d.item.number}，可直接点击「下载 Statement」发给客户`);
    } catch (e) {
      if (at === scopeRef.current) setError((e as Error).message);
    } finally {
      inflight.current = false;
      setBusy(false);
    }
  }

  async function submitCustomerRemittance() {
    if (!item || inflight.current) return;
    inflight.current = true;
    setBusy(true);
    setError('');
    const at = scope;
    try {
      const payload: Row = {id: item.id, version: item.version, reason: ''};
      const proofIds: string[] = [];
      const firstLine = item.lines?.[0];
      if (slipFile && firstLine?.piId) {
        const livePi = pis.find(p => p.id === firstLine.piId);
        const fd = new FormData();
        fd.append('token', clientId());
        fd.append('piId', firstLine.piId);
        fd.append('piVersion', String(livePi?.version || firstLine.piVersion || 1));
        fd.append('category', 'customer_proof');
        fd.append('note', remittanceNote.trim() || `${item.number} 客户汇款水单`);
        fd.append('file', slipFile);
        const up = await request(api('ar-order-pi-attachment'), fd);
        if (up?.item?.id) proofIds.push(up.item.id);
      }
      if (proofIds.length) payload.proofIds = proofIds;
      if (remittanceNote.trim()) payload.remittanceNote = remittanceNote.trim();
      const d = await send('ar-pi-statement-submit', payload);
      if (at !== scopeRef.current) return;
      setItem(d.item);
      setSlipFile(null);
      setRemittanceNote('');
      await refreshAll();
      notify.success(proofIds.length ? '已连同客户水单提交 Ivy 审核／查账' : 'Statement 已提交审核');
    } catch (e) {
      if (at === scopeRef.current) setError((e as Error).message);
    } finally {
      inflight.current = false;
      setBusy(false);
    }
  }

  async function approveStatement() {
    if (!item || inflight.current) return;
    inflight.current = true;
    setBusy(true);
    setError('');
    const at = scope;
    try {
      const d = await send('ar-pi-statement-approve', {id: item.id, version: item.version, reason: ''});
      if (at !== scopeRef.current) return;
      setItem(d.item);
      await refreshAll();
      notify.success(`Statement ${d.item.number} 已审核通过`);
    } catch (e) {
      if (at === scopeRef.current) setError((e as Error).message);
    } finally {
      inflight.current = false;
      setBusy(false);
    }
  }

  async function rejectToDraft() {
    if (!item || inflight.current) return;
    if (reason.trim().length < 2) {
      setError('请填写退回原因（至少 2 个字）。');
      return;
    }
    inflight.current = true;
    setBusy(true);
    setError('');
    const at = scope;
    try {
      const d = await send('ar-pi-statement-reject', {id: item.id, version: item.version, reason: reason.trim()});
      if (at !== scopeRef.current) return;
      setItem(d.item);
      setReason('');
      setShowRejectBox(false);
      await refreshAll();
      notify.info('已退回待打款状态，跟单可重新上传客水单或修改草稿');
    } catch (e) {
      if (at === scopeRef.current) setError((e as Error).message);
    } finally {
      inflight.current = false;
      setBusy(false);
    }
  }

  async function cancelDraft() {
    if (!item || inflight.current) return;
    if (!window.confirm(`确定解绑 ${item.number} 吗？解绑后里面包含的 ${item.lines?.length || 0} 张 PI 将恢复可勾选状态，原 PI 金额保持不变。`)) return;
    inflight.current = true;
    setBusy(true);
    setError('');
    const at = scope;
    try {
      await send('ar-pi-statement-cancel', {id: item.id, version: item.version, reason: '解绑重选 PI'});
      if (at !== scopeRef.current) return;
      setItem(null);
      await refreshAll();
      notify.info(`已解绑 ${item.number}，关联 PI 已恢复可重新选择`);
    } catch (e) {
      if (at === scopeRef.current) setError((e as Error).message);
    } finally {
      inflight.current = false;
      setBusy(false);
    }
  }

  async function handleDownloadPdf() {
    if (!item || busy) return;
    setBusy(true);
    setError('');
    try {
      await downloadCustomerStatementPdf(item.id, team, item);
      notify.success(`已下载 ${item.number}.pdf`);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  const lastAutoTick = useRef(autoCreateTick);
  useEffect(() => {
    if (autoCreateTick > 0 && autoCreateTick !== lastAutoTick.current && selectedIds.length >= 2 && !review && canWrite) {
      lastAutoTick.current = autoCreateTick;
      create();
    }
  }, [autoCreateTick, selectedIds, review, canWrite]);

  const lastOpenTick = useRef(0);
  useEffect(() => {
    if (openStatementRequest && openStatementRequest.tick > 0 && openStatementRequest.tick !== lastOpenTick.current) {
      lastOpenTick.current = openStatementRequest.tick;
      if (openStatementRequest.editMode) {
        const targetRow = rows.find(r => r.id === openStatementRequest.id);
        if (targetRow && targetRow.status === 'draft' && targetRow.canWrite) {
          create(targetRow);
          return;
        }
      }
      void show(openStatementRequest.id, Boolean(openStatementRequest.focusUpload));
    }
  }, [openStatementRequest]);

  const isItemSettled = Boolean(
    item &&
      Array.isArray(item.lines) &&
      item.lines.length > 0 &&
      item.lines.every((l: Row) => {
        const live = pis.find(p => p.id === l.piId);
        return (live ? live.balanceCents : l.balanceCents) <= 0;
      }),
  );

  const createBtnTip =
    selectedIds.length === 0
      ? '在下方表格勾选同一客户、同币种、同收款主体的至少 2 张未绑定有效 PI，合并生成对客对账单 Statement'
      : selectedIds.length === 1
        ? '已选 1 张 PI：单张 PI 无需开 Statement，请直接在该行右侧点击「上传客水单」；如需合并对账单请再勾选至少 1 张同客户 PI'
        : `将已选的 ${selectedIds.length} 张 PI 合并绑定为一份对客 Statement`;

  return (
    <section ref={root} className="space-y-3" aria-label={review ? 'Statement 审核' : '客户版 Statement'}>
      <div className="row-actions" style={{alignItems: 'center'}}>
        {!review && canWrite && (
          <>
            {extraActions}
            <span title={createBtnTip} style={{display: 'inline-flex'}}>
              <Button disabled={selectedIds.length < 2 || busy} onClick={() => create()}>
                合并生成 Statement{selectedIds.length > 0 ? `（${selectedIds.length}）` : ''}
              </Button>
            </span>
            {selectedIds.length > 0 && (
              <Button variant="outline" onClick={onClear} title="清空当前已勾选的 PI">
                清除勾选
              </Button>
            )}
          </>
        )}
      </div>

      {q.isPending && !hideList && <p role="status">正在读取 Statement…</p>}
      {q.isError && (
        <p role="alert">
          {(q.error as Error).message}
          <Button variant="outline" onClick={() => void q.refetch()}>
            重试
          </Button>
        </p>
      )}

      {!hideList && rows.length > 0 && (
        <details open={review}>
          <summary>已生成的 Statement（{rows.length}）</summary>
          <ExcelTable filterModel={model}>
            <thead>
              <tr>
                {headers.map(h => (
                  <th key={h}>{h}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {model.rows.map(r => (
                <tr key={r.id}>
                  {values(r).map((v, i) => (
                    <td key={i}>
                      {i === 0 ? (
                        <Button variant="link" onClick={() => void show(r.id)}>
                          {r.number}
                        </Button>
                      ) : i === 4 ? (
                        amount(r.totalCents)
                      ) : (
                        String(v ?? '')
                      )}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </ExcelTable>
        </details>
      )}

      {windowScope === scope && (form || item || loading || error) && (
        <CustomerProjectRecordDialog
          title={form ? (form.id ? `修改 Statement · ${item?.number || ''}` : '合并生成客户 Statement') : `客户 Statement · ${item?.number || ''}`}
          description={form ? '仅输出对客对账与收款资料；合并制单不会改动原 PI 金额。' : ''}
          busy={busy}
          onClose={close}
        >
          {error && (
            <p className="error" role="alert">
              {error}
            </p>
          )}
          {loading && <p role="status">正在载入客户版 Statement…</p>}

          {form && (
            <form onSubmit={e => void save(e)}>
              <fieldset disabled={busy}>
                <div className="form-grid">
                  {(
                    [
                      ['issuerName', '开单公司（对客名称）'],
                      ['issuerAddress', '公司地址'],
                      ['issuerContact', '公司联系方式'],
                      ['customerReference', '客户对账账号（选填）'],
                      ['customerName', '客户名称'],
                      ['customerAddress', '客户地址'],
                    ] as const
                  ).map(([key, label]) => (
                    <Field key={key} label={label}>
                      <Input aria-label={'Statement ' + label} required={key.endsWith('Name')} value={form[key]} onChange={e => patch(key, e.target.value)} />
                    </Field>
                  ))}
                  <Field label="复用历史收款账户">
                    <ServiceSearchSelect
                      aria-label="Statement 复用收款资料"
                      value=""
                      onChange={e => {
                        const r = allRows.find(x => x.id === e.target.value);
                        if (r?.bank) patch('bank', {...r.bank});
                      }}
                    >
                      <option value="">选择已有收款资料（也可下方直接填写）</option>
                      {allRows
                        .filter(
                          r =>
                            r.bank?.accountNumber &&
                            r.currency === pis.find(p => p.id === form.lines[0]?.piId)?.currency &&
                            r.receivingEntity === pis.find(p => p.id === form.lines[0]?.piId)?.receivingEntity,
                        )
                        .map(r => (
                          <option key={r.id} value={r.id}>
                            {r.bank.bankName} · {r.bank.accountNumber} · {r.bank.beneficiary}
                          </option>
                        ))}
                    </ServiceSearchSelect>
                  </Field>
                  {(
                    [
                      ['beneficiary', '收款人 (Beneficiary)'],
                      ['bankName', '收款银行／平台 (Bank)'],
                      ['accountNumber', '收款账号 (Account No.)'],
                      ['swift', 'SWIFT／BIC（选填）'],
                    ] as const
                  ).map(([key, label]) => (
                    <Field key={key} label={label}>
                      <Input aria-label={'Statement ' + label} value={form.bank[key]} onChange={e => patch('bank', {...form.bank, [key]: e.target.value})} />
                    </Field>
                  ))}
                  <Field label="对客付款说明（选填）">
                    <Textarea aria-label="Statement 对客付款说明" value={form.customerNote} onChange={e => patch('customerNote', e.target.value)} />
                  </Field>
                </div>

                {(() => {
                  const firstFormPi = pis.find(x => x.id === form.lines[0]?.piId);
                  const boundOtherPiIds = new Set(
                    rows
                      .filter(r => r.id !== form.id && r.lines?.some((l: Row) => (pis.find(p => p.id === l.piId)?.balanceCents ?? l.balanceCents) > 0))
                      .flatMap(r => (r.lines || []).map((l: Row) => l.piId)),
                  );
                  const currentLineIds = new Set(form.lines.map((l: Row) => l.piId));
                  const addablePis = firstFormPi
                    ? pis.filter(
                        p =>
                          p.status === 'registered' &&
                          p.balanceCents > 0 &&
                          !currentLineIds.has(p.id) &&
                          !boundOtherPiIds.has(p.id) &&
                          p.customerId === firstFormPi.customerId &&
                          p.currency === firstFormPi.currency &&
                          p.receivingEntity === firstFormPi.receivingEntity,
                      )
                    : [];
                  return (
                    <>
                      <div style={{display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 10, flexWrap: 'wrap', marginTop: 14, marginBottom: 8}}>
                        <h3 style={{margin: 0, fontSize: 14, fontWeight: 700}}>本次合并请款 PI（共 {form.lines.length} 张）</h3>
                        {addablePis.length > 0 && (
                          <div style={{minWidth: 220}}>
                            <ServiceSearchSelect
                              aria-label="添加同客户未绑定 PI"
                              value=""
                              onChange={e => {
                                const target = addablePis.find(p => p.id === e.target.value);
                                if (!target) return;
                                patch('lines', [...form.lines, {piId: target.id, piVersion: target.version, amount: (target.balanceCents / 100).toFixed(2)}]);
                              }}
                            >
                              <option value="">+ 添加同客户未绑定 PI（{addablePis.length}）</option>
                              {addablePis.map(p => (
                                <option key={p.id} value={p.id}>
                                  {p.piNo} · 待收 {fmtMoney(p.balanceCents, p.currency)}
                                </option>
                              ))}
                            </ServiceSearchSelect>
                          </div>
                        )}
                      </div>
                      <div className="form-grid">
                        {form.lines.map((l: Row) => {
                          const p = pis.find(x => x.id === l.piId);
                          const canRemove = form.lines.length > 1;
                          return (
                            <Field key={l.piId} label={`${p?.piNo || l.piId} · 待收 ${fmtMoney(p?.balanceCents || 0, p?.currency || '')}`}>
                              <div style={{display: 'flex', gap: 6, alignItems: 'center'}}>
                                <div style={{flex: 1, minWidth: 0}}>
                                  <MoneyInput
                                    aria-label={'Statement 本次金额 ' + p?.piNo}
                                    currency={p?.currency}
                                    value={l.amount}
                                    onChange={e => patch('lines', form.lines.map((line: Row) => (line.piId === l.piId ? {...line, amount: e.target.value} : line)))}
                                  />
                                </div>
                                <Button
                                  type="button"
                                  size="sm"
                                  variant="outline"
                                  disabled={!canRemove}
                                  title={canRemove ? `将 ${p?.piNo || '此 PI'} 移出本 Statement，恢复为独立 PI` : '至少需保留 1 张 PI；如需整单取消请点左下角「解绑整单」'}
                                  onClick={() => patch('lines', form.lines.filter((line: Row) => line.piId !== l.piId))}
                                >
                                  移出
                                </Button>
                              </div>
                            </Field>
                          );
                        })}
                      </div>
                    </>
                  );
                })()}
                <div className="row-actions" style={{justifyContent: 'space-between', marginTop: 14}}>
                  <div>
                    {form.id && (() => {
                      const target = rows.find(r => r.id === form.id);
                      return target ? (
                        <Button
                          type="button"
                          variant="outline"
                          disabled={busy}
                          title="作废本草稿 Statement，所有包含的 PI 全部退出并恢复独立可勾选状态"
                          onClick={async () => {
                            if (!window.confirm(`确定解绑 ${target.number} 吗？所有包含的 PI 将退出并恢复独立状态。`)) return;
                            inflight.current = true;
                            setBusy(true);
                            setError('');
                            try {
                              await send('ar-pi-statement-cancel', {id: target.id, version: target.version, reason: '解绑重选 PI'});
                              setForm(null);
                              setItem(null);
                              await refreshAll();
                              notify.info(`已解绑 ${target.number}，所有 PI 已退出`);
                            } catch (err) {
                              setError((err as Error).message);
                            } finally {
                              inflight.current = false;
                              setBusy(false);
                            }
                          }}
                        >
                          解绑整单
                        </Button>
                      ) : null;
                    })()}
                  </div>
                  <div style={{display: 'flex', gap: 8}}>
                    <Button type="button" variant="outline" onClick={close}>
                      取消
                    </Button>
                    <Button type="submit">{busy ? '正在保存…' : form.id ? '保存修改' : '确认合并生成 Statement'}</Button>
                  </div>
                </div>
              </fieldset>
            </form>
          )}

          {item && !form && (
            <div className="space-y-3">
              {/* Top Action Bar: Summary on Left, Single Download + Edit/Unbind on Right */}
              <div
                style={{
                  display: 'flex',
                  justifyContent: 'space-between',
                  alignItems: 'center',
                  gap: 12,
                  flexWrap: 'wrap',
                  padding: '10px 12px',
                  borderRadius: 10,
                  background: 'var(--subtle)',
                  border: '1px solid var(--border)',
                }}
              >
                <div style={{display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap'}}>
                  <b style={{fontSize: 14}}>{item.number}</b>
                  <span className={`ar-badge ${isItemSettled ? 'is-safe' : item.status === 'pending_review' ? 'is-warn' : 'is-blue'}`}>
                    {isItemSettled ? '已结清' : STATUS_LABELS[item.status] || item.status}
                  </span>
                  <span style={{fontWeight: 700, fontVariantNumeric: 'tabular-nums'}}>{fmtMoney(item.totalCents, item.currency)}</span>
                  <span className="ar-preview-muted" style={{fontSize: 12}}>
                    含 {item.lines?.length || 0} 张 PI
                  </span>
                </div>

                <div style={{display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap'}}>
                  {item.status === 'draft' && item.canWrite && !isItemSettled && (
                    <>
                      <Button size="sm" variant="outline" disabled={busy} onClick={() => create(item)}>
                        修改收款资料
                      </Button>
                      <Button size="sm" variant="outline" disabled={busy} onClick={() => void cancelDraft()} title="解绑后这几张 PI 恢复独立可勾选状态">
                        解绑草稿
                      </Button>
                    </>
                  )}
                  {!isItemSettled && item.status === 'pending_review' && item.canReview && (
                    <Button size="sm" disabled={busy} title="审核通过该 Statement 正式版" onClick={() => void approveStatement()}>
                      审核通过
                    </Button>
                  )}
                  {!isItemSettled && item.status === 'pending_review' && onGoToIvy && (
                    <Button
                      size="sm"
                      variant="outline"
                      disabled={busy}
                      title="前往收款查账与核销台核对银行水单"
                      onClick={() => {
                        const id = item.id;
                        close();
                        onGoToIvy(id);
                      }}
                    >
                      去查账核销
                    </Button>
                  )}
                  {!isItemSettled && item.status === 'pending_review' && item.canReview && !showRejectBox && (
                    <Button size="sm" variant="outline" disabled={busy} onClick={() => setShowRejectBox(true)}>
                      退回修改
                    </Button>
                  )}
                </div>
              </div>

              {item.sourceWarning && (
                <p role="alert" className="error">
                  {item.sourceWarning}
                </p>
              )}
              {item.rejectReason && item.status === 'draft' && (
                <div className="error notice" style={{margin: 0}}>
                  <span>退回说明：{item.rejectReason}（请核对后重新上传客户水单提交）</span>
                </div>
              )}

              {showRejectBox && item.status === 'pending_review' && item.canReview && (
                <div className="ar-step-card" style={{marginTop: 0}}>
                  <div className="ar-step-title">退回跟单重新补传客水单</div>
                  <div style={{display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap'}}>
                    <div style={{flex: 1, minWidth: 220}}>
                      <Input aria-label="Statement 退回原因" value={reason} onChange={e => setReason(e.target.value)} placeholder="请填写退回原因（如：客户水单不清晰或金额不符）" />
                    </div>
                    <Button size="sm" variant="outline" disabled={busy} onClick={() => setShowRejectBox(false)}>
                      取消
                    </Button>
                    <Button size="sm" disabled={busy || reason.trim().length < 2} onClick={() => void rejectToDraft()}>
                      确认退回
                    </Button>
                  </div>
                </div>
              )}

              {/* Already uploaded customer remittance proofs */}
              {(item.remittanceProofs?.length > 0 || item.remittanceNote) && (
                <div className="ar-auto-strip" style={{marginTop: 0, justifyContent: 'space-between'}}>
                  <div style={{display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap'}}>
                    <b>已附客户汇款凭证：</b>
                    {(item.remittanceProofs || []).map((pf: Row) => (
                      <button
                        key={pf.id}
                        type="button"
                        className="pmc-wall-pill"
                        style={{cursor: 'pointer', border: '1px solid var(--border)', background: '#fff'}}
                        onClick={() => setPreviewTarget({id: pf.id, filename: pf.filename, label: '客户汇款水单'})}
                      >
                        <FileText size={13} />
                        <span>{pf.filename}</span>
                      </button>
                    ))}
                    {item.remittanceNote && <span>打款说明：{item.remittanceNote}</span>}
                  </div>
                </div>
              )}

              {/* Customer Remittance Upload & Submit Step (for Draft / Unsettled Statements) */}
              {item.status === 'draft' && item.canWrite && !isItemSettled && (
                <div ref={uploadSectionRef} className="ar-step-card" style={{marginTop: 0}}>
                  <div className="ar-step-title">提交审核 / 上传客户水单</div>
                  <div style={{display: 'grid', gap: 8}}>
                    {slipFile ? (
                      <LocalFilePickedCard
                        file={slipFile}
                        clearLabel="移除客户水单"
                        onReplace={f => setSlipFile(renameFileToDocNumber(f, `${item.number}-客水单`))}
                        onClear={() => setSlipFile(null)}
                      />
                    ) : (
                      <label
                        className={`ar-upload-dropzone${slipDragOver ? ' is-drag-over' : ''}`}
                        onDragOver={e => {
                          e.preventDefault();
                          setSlipDragOver(true);
                        }}
                        onDragLeave={() => setSlipDragOver(false)}
                        onDrop={e => {
                          e.preventDefault();
                          setSlipDragOver(false);
                          const f = e.dataTransfer.files?.[0];
                          if (f) setSlipFile(renameFileToDocNumber(f, `${item.number}-客水单`));
                        }}
                      >
                        <Upload size={18} />
                        <div>
                          <b>点击、拖拽或 Ctrl+V 粘贴客户水单（选传）</b>
                          <span>PDF / PNG / JPG，10 MB 以内；也可不传水单直接提交审核</span>
                        </div>
                        <input
                          type="file"
                          accept=".pdf,.png,.jpg,.jpeg,image/png,image/jpeg,application/pdf"
                          style={{display: 'none'}}
                          onChange={e => {
                            const f = e.target.files?.[0];
                            e.target.value = '';
                            if (f) setSlipFile(renameFileToDocNumber(f, `${item.number}-客水单`));
                          }}
                        />
                      </label>
                    )}
                    <div style={{display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap'}}>
                      <div style={{flex: 1, minWidth: 220}}>
                        <Input
                          aria-label="客户打款反馈说明"
                          value={remittanceNote}
                          onChange={e => setRemittanceNote(e.target.value)}
                          placeholder="说明或打款反馈（选填）"
                        />
                      </div>
                      <Button
                        disabled={busy || !!item.sourceWarning}
                        title="提交给 Ivy 审核或查账核销（如已上传客户水单将一并附带）"
                        onClick={() => void submitCustomerRemittance()}
                      >
                        {busy ? '提交中…' : slipFile ? '附水单提交审核' : '提交审核'}
                      </Button>
                    </div>
                  </div>
                </div>
              )}

              <div style={{display: 'grid', gap: 8}}>
                <div style={{display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 10, flexWrap: 'wrap'}}>
                  <span style={{fontSize: 13, fontWeight: 700, color: 'var(--text-1)'}}>客户版 Statement 预览</span>
                  <span
                    title={!item.canExport ? (item.sourceWarning || '当前账号无此范围的导出权限') : '下载 PDF 格式客户对账单发给客户对账与收款'}
                    style={{display: 'inline-flex'}}
                  >
                    <Button size="sm" disabled={busy || !item.canExport} onClick={() => void handleDownloadPdf()}>
                      <Download size={14} />下载 Statement
                    </Button>
                  </span>
                </div>
                <iframe
                  ref={frame}
                  onLoad={() => {
                    frame.current?.contentDocument?.addEventListener('keydown', e => {
                      if (e.key === 'Escape') {
                        e.preventDefault();
                        closeRef.current();
                      }
                    });
                  }}
                  title="客户版 Statement 对账单预览"
                  sandbox="allow-same-origin allow-modals"
                  srcDoc={item.customerHtml}
                  className="h-[62vh] w-full rounded border bg-white"
                />
              </div>

              {history.length > 0 && (
                <details>
                  <summary style={{fontSize: 12, color: 'var(--text-3)', cursor: 'pointer'}}>操作留痕（共 {history.length} 条，不进入客户文件）</summary>
                  <div style={{display: 'grid', gap: 4, marginTop: 6, fontSize: 12, color: 'var(--text-2)'}}>
                    {history.map(h => (
                      <p key={h.id} style={{margin: 0}}>
                        {h.actor} · {dateTime(h.createdAt)} · {h.action} {h.reason}
                      </p>
                    ))}
                  </div>
                </details>
              )}
            </div>
          )}
        </CustomerProjectRecordDialog>
      )}

      <RemoteArFilePreviewDialog target={previewTarget} scopeKey={scope} onClose={() => setPreviewTarget(null)} />
    </section>
  );
}
