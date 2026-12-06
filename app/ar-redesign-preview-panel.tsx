'use client';

import {useEffect,useMemo,useState} from 'react';
import {useQuery,useQueryClient} from '@tanstack/react-query';
import {AlertCircle,CheckCircle2,Clock3,FileText,Plus,RefreshCw,Search,Upload,Wallet,X} from 'lucide-react';
import {Button} from '@/components/ui/button';
import {ExcelTable} from './excel-table';
import {useBusinessTeamScope} from './business-team-context';
import {request} from './ui';
import {notify} from './ui-feedback';
import {clientId} from '@/lib/client-id';
import type {WorkspaceNavigate} from '@/lib/handoff-navigation';

type Row = Record<string, any>;
type ArTab = 'board' | 'pi' | 'ivy' | 'recon';
type AgingKey = 'all' | 'pending_start' | 'due_soon' | 'late_1_7' | 'late_8_30' | 'late_31';

const ENTITY_MAP: Record<string, string> = {
  doon_cn: '深圳度昂',
  moni_cn: '魔你',
  doon_hk: '香港度昂',
  doon_jp: '日本公司',
};

const DEFAULT_ENTITY_ACCOUNTS: Record<string, string[]> = {
  doon_cn: ['深圳度昂 · 招商银行（CNY）', '深圳度昂 · 招商银行离岸（USD）'],
  moni_cn: ['魔你 · 招商银行（CNY）', '魔你 · 工商银行（CNY）'],
  doon_hk: ['香港度昂 · 汇丰银行 HSBC（USD）', '香港度昂 · 汇丰银行 HSBC（EUR）', '香港度昂 · 汇丰银行 HSBC（HKD）'],
  doon_jp: ['日本公司 · 三菱日联 MUFG（JPY）'],
};

function fmtFileSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

function fmtMoney(cents: unknown, currency = ''): string {
  if (typeof cents !== 'number' || !Number.isFinite(cents)) return '—';
  const num = (cents / 100).toLocaleString('zh-CN', {minimumFractionDigits: 2, maximumFractionDigits: 2});
  return currency ? `${currency} ${num}` : num;
}

function todayIso(): string {
  return new Intl.DateTimeFormat('sv-SE', {timeZone: 'Asia/Shanghai', year: 'numeric', month: '2-digit', day: '2-digit'}).format(new Date());
}

function overdueDaysOf(dueDate: string, today: string): number {
  if (!dueDate || !/^\d{4}-\d{2}-\d{2}$/.test(dueDate)) return 0;
  return Math.round((Date.parse(`${today}T12:00:00Z`) - Date.parse(`${dueDate}T12:00:00Z`)) / 86400000);
}

function agingOf(r: Row, today: string): AgingKey | 'not_due' | 'settled' {
  if (r.balanceCents <= 0) return 'settled';
  if (!r.dueDate) return 'pending_start';
  const days = overdueDaysOf(r.dueDate, today);
  if (days >= 31) return 'late_31';
  if (days >= 8) return 'late_8_30';
  if (days >= 1) return 'late_1_7';
  if (days >= -7) return 'due_soon';
  return 'not_due';
}

export function ArRedesignPreviewPanel({
  data,
  onNavigate,
}: {
  data: any;
  onNavigate: WorkspaceNavigate;
}) {
  const client = useQueryClient();
  const teamId = useBusinessTeamScope()?.teamId || '';
  const today = useMemo(() => todayIso(), []);
  const isAdmin = Boolean(data.arModuleAccess?.admin);

  const piQuery = useQuery({
    queryKey: ['ar-order-pi-workspace', data.me?.id, teamId, data.revision],
    queryFn: () => request('ar-order-pi-data' + (teamId ? '?teamId=' + encodeURIComponent(teamId) : '')),
  });
  const payQuery = useQuery({
    queryKey: ['ar-order-pi-payments-workspace', data.me?.id, teamId, data.revision],
    queryFn: () => request('ar-order-pi-payments-data' + (teamId ? '?teamId=' + encodeURIComponent(teamId) : '')),
  });

  const [tab, setTab] = useState<ArTab>(() => (isAdmin && !data.arModuleAccess?.readOnly ? 'ivy' : 'board'));
  const [aging, setAging] = useState<AgingKey>('all');
  const [search, setSearch] = useState('');
  const [piTypeFilter, setPiTypeFilter] = useState<'all' | 'prepayment' | 'receivable'>('all');
  const [busy, setBusy] = useState(false);
  const [actionError, setActionError] = useState('');

  // Create / Edit Draft PI state
  const [showCreate, setShowCreate] = useState(false);
  const [editingDraft, setEditingDraft] = useState<{id: string; version: number; rejectReason?: string} | null>(null);
  const [draftType, setDraftType] = useState<'receivable' | 'prepayment'>('receivable');
  const [draftOrderId, setDraftOrderId] = useState('');
  const [draftPiNo, setDraftPiNo] = useState('');
  const [draftFace, setDraftFace] = useState('');
  const [draftIssueDate, setDraftIssueDate] = useState(today);
  const [draftSentDate, setDraftSentDate] = useState(today);
  const [draftTerm, setDraftTerm] = useState('cash');
  const [draftMethod, setDraftMethod] = useState('T/T 银行电汇');
  const [draftSeller, setDraftSeller] = useState<'doon_cn' | 'moni_cn' | 'doon_hk' | 'doon_jp'>('doon_hk');
  const [draftAccount, setDraftAccount] = useState('');
  const [draftBasis, setDraftBasis] = useState('按客户确认 PI 及双方约定付款条件执行');
  const [draftNote, setDraftNote] = useState('');
  const [draftShowAuto, setDraftShowAuto] = useState(false);
  const [pdfFile, setPdfFile] = useState<File | null>(null);
  const [pdfPreviewUrl, setPdfPreviewUrl] = useState('');
  const [sheetPreview, setSheetPreview] = useState<{name: string; rows: string[][]} | null>(null);

  // PI Detail & Registered Event Edit modal state
  const [detailPi, setDetailPi] = useState<Row | null>(null);
  const [detailFeed, setDetailFeed] = useState<Row | null>(null);
  const [detailLoading, setDetailLoading] = useState(false);
  const [evSent, setEvSent] = useState('');
  const [evShip, setEvShip] = useState('');
  const [evComplete, setEvComplete] = useState('');
  const [evPlanned, setEvPlanned] = useState('');
  const [evFixed, setEvFixed] = useState('');
  const [evNote, setEvNote] = useState('');
  const [evReason, setEvReason] = useState('');
  const [suppFile, setSuppFile] = useState<File | null>(null);
  const [suppNote, setSuppNote] = useState('');
  const [suppDragOver, setSuppDragOver] = useState(false);
  const [showRejectBox, setShowRejectBox] = useState(false);
  const [rejectReasonText, setRejectReasonText] = useState('');
  const [showHistory, setShowHistory] = useState(false);

  // Report customer remittance (客服提交客户水单)
  const [reportPi, setReportPi] = useState<Row | null>(null);
  const [claimAmount, setClaimAmount] = useState('');
  const [claimPayer, setClaimPayer] = useState('');
  const [claimDate, setClaimDate] = useState(today);
  const [claimRef, setClaimRef] = useState('');
  const [claimMissingReason, setClaimMissingReason] = useState('');
  const [claimNote, setClaimNote] = useState('');
  const [claimFile, setClaimFile] = useState<File | null>(null);

  // Ivy dual-slip confirmation state
  const [selectedClaimId, setSelectedClaimId] = useState('');
  const [ivyDate, setIvyDate] = useState(today);
  const [ivyNetAmount, setIvyNetAmount] = useState('');
  const [ivyBankRef, setIvyBankRef] = useState('');
  const [ivyAccount, setIvyAccount] = useState('');
  const [ivyCustomAccount, setIvyCustomAccount] = useState(false);
  const [ivyDiffReason, setIvyDiffReason] = useState('');
  const [ivyBankFile, setIvyBankFile] = useState<File | null>(null);
  const [ivyDragOver, setIvyDragOver] = useState(false);
  const [claimDragOver, setClaimDragOver] = useState(false);
  const [ivyExceptionReason, setIvyExceptionReason] = useState('');
  const [showExceptionBox, setShowExceptionBox] = useState(false);

  useEffect(() => () => { if (pdfPreviewUrl) URL.revokeObjectURL(pdfPreviewUrl); }, [pdfPreviewUrl]);

  const items: Row[] = piQuery.data?.items || [];
  const orders: Row[] = piQuery.data?.orders || [];
  const customers: Row[] = piQuery.data?.customers || [];
  const teams: Row[] = piQuery.data?.teams || [];
  const terms: Row[] = piQuery.data?.terms || [];
  const canWrite = Boolean(piQuery.data?.canWrite);
  const claims: Row[] = payQuery.data?.claims || [];
  const receipts: Row[] = payQuery.data?.receipts || [];
  const canConfirm = Boolean(payQuery.data?.canConfirm);

  const pendingClaims = useMemo(() => claims.filter(c => ['submitted', 'exception'].includes(c.status)), [claims]);
  const activeClaim = claims.find(c => c.id === selectedClaimId) || pendingClaims[0] || claims[0] || null;

  const ivyAccountOptions = useMemo(() => {
    const entity = activeClaim?.receivingEntity || '';
    const set = new Set<string>();
    for (const acc of activeClaim?.bankAccountPrefill?.accounts || []) if (acc) set.add(String(acc).trim());
    for (const r of receipts) if ((!entity || r.receivingEntity === entity) && r.account) set.add(String(r.account).trim());
    for (const p of items) if ((!entity || p.receivingEntity === entity) && p.receivingAccount) set.add(String(p.receivingAccount).trim());
    for (const acc of DEFAULT_ENTITY_ACCOUNTS[entity] || []) set.add(acc);
    return [...set];
  }, [activeClaim, receipts, items]);

  const draftAccountOptions = useMemo(() => {
    const set = new Set<string>();
    for (const r of receipts) if (r.receivingEntity === draftSeller && r.account) set.add(String(r.account).trim());
    for (const p of items) if (p.receivingEntity === draftSeller && p.receivingAccount) set.add(String(p.receivingAccount).trim());
    for (const acc of DEFAULT_ENTITY_ACCOUNTS[draftSeller] || []) set.add(acc);
    return [...set];
  }, [draftSeller, receipts, items]);

  useEffect(() => {
    if (!activeClaim) return;
    setIvyNetAmount(activeClaim.amountCents ? (activeClaim.amountCents / 100).toFixed(2) : '');
    setIvyBankRef(activeClaim.reference || '');
    const preferred = activeClaim.bankAccountPrefill?.account || activeClaim.bankAccountPrefill?.accounts?.[0] || activeClaim.receivingAccount || ivyAccountOptions[0] || '';
    setIvyAccount(preferred);
    setIvyCustomAccount(false);
    setIvyDiffReason('');
    setShowExceptionBox(false);
    setIvyExceptionReason('');
    setIvyBankFile(null);
  }, [activeClaim?.id, ivyAccountOptions]);

  async function refreshAll() {
    await Promise.all([
      client.invalidateQueries({queryKey: ['ar-order-pi-workspace']}),
      client.invalidateQueries({queryKey: ['ar-order-pi-payments-workspace']}),
      client.invalidateQueries({queryKey: ['workspace']}),
    ]);
  }

  // Aggregate totals by currency (SOP 08)
  const currencySummary = useMemo(() => {
    const map = new Map<string, {currency: string; receivable: number; received: number; balance: number; overdue: number}>();
    for (const r of items) {
      if (r.status === 'cancelled') continue;
      const cur = r.currency || 'USD';
      const entry = map.get(cur) || {currency: cur, receivable: 0, received: 0, balance: 0, overdue: 0};
      entry.receivable += r.chargeCents || 0;
      entry.received += r.receivedCents || 0;
      entry.balance += r.balanceCents || 0;
      if (r.balanceCents > 0 && r.dueDate && r.dueDate < today) entry.overdue += r.balanceCents;
      map.set(cur, entry);
    }
    return [...map.values()].sort((a, b) => b.balance - a.balance);
  }, [items, today]);

  const openItems = useMemo(() => items.filter(r => r.status !== 'cancelled' && r.balanceCents > 0), [items]);
  const agingCounts = useMemo(() => {
    const c = {all: openItems.length, pending_start: 0, due_soon: 0, late_1_7: 0, late_8_30: 0, late_31: 0};
    for (const r of openItems) {
      const k = agingOf(r, today);
      if (k in c) c[k as AgingKey]++;
    }
    return c;
  }, [openItems, today]);

  const boardRows = useMemo(() => {
    const q = search.trim().toLowerCase();
    return openItems.filter(r => {
      if (aging !== 'all' && agingOf(r, today) !== aging) return false;
      if (!q) return true;
      return [r.piNo, r.customer, r.customerCode, r.kingdeeOrderNo, r.teamName].join(' ').toLowerCase().includes(q);
    });
  }, [openItems, aging, search, today]);

  const piRows = useMemo(() => {
    const q = search.trim().toLowerCase();
    return items.filter(r => {
      if (piTypeFilter !== 'all' && r.piType !== piTypeFilter) return false;
      if (!q) return true;
      return [r.piNo, r.customer, r.customerCode, r.kingdeeOrderNo, r.teamName].join(' ').toLowerCase().includes(q);
    });
  }, [items, piTypeFilter, search]);

  const reconRows = useMemo(() => {
    const map = new Map<string, {customer: string; entity: string; currency: string; receivable: number; received: number; balance: number; pendingClaims: number; count: number}>();
    for (const r of items) {
      if (r.status === 'cancelled') continue;
      const key = `${r.customerId || r.customer}|${r.receivingEntity}|${r.currency}`;
      const row = map.get(key) || {
        customer: r.customerCode ? `${r.customerCode} · ${r.customer}` : r.customer || '未标注客户',
        entity: ENTITY_MAP[r.receivingEntity] || r.receivingEntity || '—',
        currency: r.currency || 'USD',
        receivable: 0,
        received: 0,
        balance: 0,
        pendingClaims: 0,
        count: 0,
      };
      row.receivable += r.chargeCents || 0;
      row.received += r.receivedCents || 0;
      row.balance += r.balanceCents || 0;
      row.pendingClaims += r.pendingClaims || 0;
      row.count += 1;
      map.set(key, row);
    }
    return [...map.values()].sort((a, b) => b.balance - a.balance);
  }, [items]);

  // Create PI auto-filled context
  const selectedOrder = useMemo(() => orders.find(o => `${o.kind}:${o.id}` === draftOrderId) || orders[0] || null, [orders, draftOrderId]);
  const selectedCustomer = useMemo(() => customers.find(c => c.id === selectedOrder?.customerId) || null, [customers, selectedOrder]);
  const selectedTeam = useMemo(() => teams.find(t => t.customerIds?.includes(selectedCustomer?.id)) || teams[0] || null, [teams, selectedCustomer]);
  const selectedTermObj = useMemo(() => terms.find(t => t.id === draftTerm) || terms[0] || null, [terms, draftTerm]);
  const matchingDeposits = useMemo(() => {
    if (draftType !== 'receivable' || !selectedOrder) return [];
    return items.filter(r => r.piType === 'prepayment' && r.status === 'registered' && r.kingdeeOrderNo === selectedOrder.orderNo && r.remainingDepositCents > 0);
  }, [draftType, selectedOrder, items]);
  const depositTotalCents = matchingDeposits.reduce((s, r) => s + (r.remainingDepositCents || 0), 0);
  const faceCents = Math.round((Number(draftFace) || 0) * 100);
  const netNewCents = Math.max(0, faceCents - (draftType === 'receivable' ? depositTotalCents : 0));

  const ivyDiff = activeClaim ? Math.round((Number(ivyNetAmount || 0) * 100) - (activeClaim.amountCents || 0)) : 0;

  function openNewPi() {
    setEditingDraft(null);
    setDraftType('receivable');
    setDraftPiNo('');
    setDraftFace('');
    setDraftIssueDate(today);
    setDraftSentDate(today);
    setDraftNote('');
    setPdfFile(null);
    setSheetPreview(null);
    if (pdfPreviewUrl) { URL.revokeObjectURL(pdfPreviewUrl); setPdfPreviewUrl(''); }
    setActionError('');
    setTab('pi');
    setShowCreate(true);
  }

  function openEditDraft(r: Row) {
    setEditingDraft({id: r.id, version: r.version, rejectReason: r.rejectReason || ''});
    setDraftType(r.piType === 'prepayment' ? 'prepayment' : 'receivable');
    setDraftOrderId(`${r.sourceKind}:${r.sourceId}`);
    setDraftPiNo(r.piNo || '');
    setDraftFace(r.faceAmountCents ? (r.faceAmountCents / 100).toFixed(2) : '');
    setDraftIssueDate(r.issueDate || today);
    setDraftSentDate(r.sentDate || '');
    setDraftTerm(r.termCode || 'cash');
    setDraftSeller((r.receivingEntity || r.seller || 'doon_hk') as any);
    setDraftAccount(r.receivingAccount || '');
    setDraftBasis(r.basis || '按客户确认 PI 及双方约定付款条件执行');
    setDraftNote(r.note || '');
    setPdfFile(null);
    setSheetPreview(null);
    if (pdfPreviewUrl) { URL.revokeObjectURL(pdfPreviewUrl); setPdfPreviewUrl(''); }
    setActionError('');
    setTab('pi');
    setShowCreate(true);
  }

  async function openPiDetail(r: Row) {
    if (r.status === 'draft' && canWrite) {
      openEditDraft(r);
      return;
    }
    setDetailPi(r);
    setDetailFeed(null);
    setDetailLoading(true);
    setEvSent(r.sentDate || '');
    setEvShip(r.shipmentDate || '');
    setEvComplete(r.completedDate || '');
    setEvPlanned(r.plannedShipmentDate || '');
    setEvFixed(r.fixedDueDate || '');
    setEvNote(r.note || '');
    setEvReason('');
    setSuppFile(null);
    setSuppNote('');
    setShowRejectBox(false);
    setRejectReasonText('');
    setShowHistory(false);
    setActionError('');
    try {
      const res = await request('ar-order-pi-detail?id=' + encodeURIComponent(r.id) + (teamId ? '&teamId=' + encodeURIComponent(teamId) : ''));
      setDetailFeed(res);
      if (res?.item) {
        setDetailPi(res.item);
        setEvSent(res.item.sentDate || '');
        setEvShip(res.item.shipmentDate || '');
        setEvComplete(res.item.completedDate || '');
        setEvPlanned(res.item.plannedShipmentDate || '');
        setEvFixed(res.item.fixedDueDate || '');
        setEvNote(res.item.note || '');
      }
    } catch (e) {
      setActionError((e as Error).message || '读取 PI 详情失败');
    } finally {
      setDetailLoading(false);
    }
  }

  async function savePiEvents() {
    if (!detailPi) return;
    const datesChanged =
      evSent !== (detailPi.sentDate || '') ||
      evShip !== (detailPi.shipmentDate || '') ||
      evComplete !== (detailPi.completedDate || '') ||
      evPlanned !== (detailPi.plannedShipmentDate || '') ||
      evFixed !== (detailPi.fixedDueDate || '');
    const effectiveReason = evReason.trim() || (!datesChanged ? '补充备注说明' : '');
    if (effectiveReason.length < 2) {
      setActionError('修改起算日期时请填写原因（至少 2 个字）。');
      return;
    }
    setBusy(true);
    setActionError('');
    try {
      const res = await request('ar-order-pi-events', {
        token: clientId(),
        id: detailPi.id,
        version: detailPi.version,
        sentDate: evSent,
        shipmentDate: evShip,
        completedDate: evComplete,
        plannedShipmentDate: evPlanned,
        fixedDueDate: evFixed,
        note: evNote,
        reason: effectiveReason,
      });
      await refreshAll();
      if (res?.item) setDetailPi(res.item);
      const refreshed = await request('ar-order-pi-detail?id=' + encodeURIComponent(detailPi.id) + (teamId ? '&teamId=' + encodeURIComponent(teamId) : ''));
      if (refreshed) setDetailFeed(refreshed);
      setEvReason('');
      notify.success(datesChanged ? '备注与起算日期已更新，到期日已自动重算' : 'PI 备注已保存');
    } catch (e) {
      setActionError((e as Error).message || '更新失败');
    } finally {
      setBusy(false);
    }
  }

  async function uploadSupplementaryDoc() {
    if (!detailPi || !suppFile) {
      setActionError('请先选择需要补充上传的资料文件。');
      return;
    }
    setBusy(true);
    setActionError('');
    try {
      const form = new FormData();
      form.append('token', clientId());
      form.append('piId', detailPi.id);
      form.append('piVersion', String(detailPi.version || 1));
      form.append('category', 'support');
      form.append('note', suppNote.trim() || '审核后补充资料');
      form.append('file', suppFile);
      await request('ar-order-pi-attachment', form);
      const refreshed = await request('ar-order-pi-detail?id=' + encodeURIComponent(detailPi.id) + (teamId ? '&teamId=' + encodeURIComponent(teamId) : ''));
      setDetailFeed(refreshed);
      if (refreshed?.item) setDetailPi(refreshed.item);
      setSuppFile(null);
      setSuppNote('');
      notify.success('补充资料已归档上传');
    } catch (e) {
      setActionError((e as Error).message || '上传补充资料失败');
    } finally {
      setBusy(false);
    }
  }

  async function submitDraftForReview(r: Row) {
    setBusy(true);
    setActionError('');
    try {
      await request('ar-order-pi-submit', {token: clientId(), id: r.id, version: r.version});
      await refreshAll();
      notify.success(`PI ${r.piNo} 已提交审核（审核前已锁定，如需修改请先撤回）`);
    } catch (e) {
      setActionError((e as Error).message || '提交审核失败');
    } finally {
      setBusy(false);
    }
  }

  async function withdrawPi(r: Row, openEditorAfter = false) {
    setBusy(true);
    setActionError('');
    try {
      const res = await request('ar-order-pi-withdraw', {token: clientId(), id: r.id, version: r.version});
      await refreshAll();
      setDetailPi(null);
      if (openEditorAfter && res?.item) {
        openEditDraft(res.item);
      }
      notify.info(`PI ${r.piNo} 已撤回为草稿，可修改后重新提交审核`);
    } catch (e) {
      setActionError((e as Error).message || '撤回提交失败');
    } finally {
      setBusy(false);
    }
  }

  async function approvePi(r: Row) {
    setBusy(true);
    setActionError('');
    try {
      const res = await request('ar-order-pi-approve', {token: clientId(), id: r.id, version: r.version});
      await refreshAll();
      if (detailPi?.id === r.id) {
        if (res?.item) setDetailPi(res.item);
        const refreshed = await request('ar-order-pi-detail?id=' + encodeURIComponent(r.id) + (teamId ? '&teamId=' + encodeURIComponent(teamId) : ''));
        if (refreshed) setDetailFeed(refreshed);
      }
      notify.success(`PI ${r.piNo} 已审核通过并正式生效入账`);
    } catch (e) {
      setActionError((e as Error).message || '审核通过失败');
    } finally {
      setBusy(false);
    }
  }

  async function rejectPi(r: Row) {
    if (rejectReasonText.trim().length < 2) {
      setActionError('请填写驳回原因（至少 2 个字）。');
      return;
    }
    setBusy(true);
    setActionError('');
    try {
      await request('ar-order-pi-reject', {token: clientId(), id: r.id, version: r.version, reason: rejectReasonText.trim()});
      await refreshAll();
      setDetailPi(null);
      setShowRejectBox(false);
      setRejectReasonText('');
      notify.info(`PI ${r.piNo} 已驳回退回草稿`);
    } catch (e) {
      setActionError((e as Error).message || '驳回失败');
    } finally {
      setBusy(false);
    }
  }

  async function submitPi(submitForReview: boolean) {
    if (!selectedOrder || !selectedCustomer || !selectedTeam) {
      setActionError('请先选择有效的关联订单（确保客户已归入授权业务组）。');
      return;
    }
    if (!draftPiNo.trim()) { setActionError('请填写 PI 编号。'); return; }
    if (!Number(draftFace) || Number(draftFace) <= 0) { setActionError('请填写大于 0 的 PI 票面金额。'); return; }
    setBusy(true);
    setActionError('');
    try {
      const currency = (selectedOrder.currency || 'USD') as string;
      const saved = await request('ar-order-pi-save', {
        token: clientId(),
        ...(editingDraft ? {id: editingDraft.id, version: editingDraft.version} : {}),
        customerId: selectedCustomer.id,
        teamId: selectedTeam.id,
        sourceKind: selectedOrder.kind,
        sourceId: selectedOrder.id,
        sourceVersion: selectedOrder.version || 1,
        kingdeeOrderNo: selectedOrder.orderNo,
        piNo: draftPiNo.trim(),
        piType: draftType,
        issueDate: draftIssueDate,
        currency,
        faceAmount: Number(draftFace).toFixed(2),
        seller: draftSeller,
        receivingEntity: draftSeller,
        receivingAccount: draftAccount.trim(),
        termCode: selectedTermObj?.id || 'cash',
        termVersion: selectedTermObj?.version || 1,
        basis: `${draftBasis.trim()}${draftMethod ? `（付款方式：${draftMethod}）` : ''}`,
        batchReference: '',
        sentDate: draftSentDate,
        shipmentDate: '',
        completedDate: '',
        plannedShipmentDate: '',
        fixedDueDate: '',
        note: draftNote.trim(),
        covers: draftType === 'receivable'
          ? matchingDeposits.map(d => ({piId: d.id, amount: (d.remainingDepositCents / 100).toFixed(2)}))
          : [],
      });
      const created = saved.item;
      if (pdfFile && created?.id) {
        const form = new FormData();
        form.append('token', clientId());
        form.append('piId', created.id);
        form.append('piVersion', String(created.version || 1));
        form.append('category', 'support');
        form.append('note', 'PI 原件');
        form.append('file', pdfFile);
        await request('ar-order-pi-attachment', form);
      }
      if (submitForReview && created?.id) {
        await request('ar-order-pi-submit', {token: clientId(), id: created.id, version: created.version});
      }
      await refreshAll();
      setShowCreate(false);
      setEditingDraft(null);
      setDraftPiNo('');
      setDraftFace('');
      setPdfFile(null);
      if (pdfPreviewUrl) { URL.revokeObjectURL(pdfPreviewUrl); setPdfPreviewUrl(''); }
      notify.success(submitForReview ? 'PI 已提交审核（审核前锁定不可修改）' : 'PI 草稿已保存（未提交前可随时修改）');
    } catch (e) {
      setActionError((e as Error).message || '保存 PI 失败');
    } finally {
      setBusy(false);
    }
  }

  function openReportDialog(pi: Row) {
    setReportPi(pi);
    setClaimAmount(pi.balanceCents ? (pi.balanceCents / 100).toFixed(2) : '');
    setClaimPayer(pi.customer || '');
    setClaimDate(today);
    setClaimRef('');
    setClaimMissingReason('');
    setClaimNote('');
    setClaimFile(null);
    setActionError('');
  }

  async function submitCustomerClaim() {
    if (!reportPi) return;
    if (!Number(claimAmount) || Number(claimAmount) <= 0) { setActionError('请填写大于 0 的报汇金额。'); return; }
    if (!claimPayer.trim()) { setActionError('请填写付款人名称。'); return; }
    if (!claimFile && !claimMissingReason.trim()) { setActionError('请上传客户水单；如暂缺请填写待补原因。'); return; }
    setBusy(true);
    setActionError('');
    try {
      const proofIds: string[] = [];
      if (claimFile) {
        const form = new FormData();
        form.append('token', clientId());
        form.append('piId', reportPi.id);
        form.append('piVersion', String(reportPi.version || 1));
        form.append('category', 'customer_proof');
        form.append('note', '客户汇款水单');
        form.append('file', claimFile);
        const uploaded = await request('ar-order-pi-attachment', form);
        if (uploaded?.item?.id) proofIds.push(uploaded.item.id);
      }
      await request('ar-order-pi-claim-submit', {
        token: clientId(),
        piIds: [reportPi.id],
        piVersions: {[reportPi.id]: reportPi.version},
        amount: Number(claimAmount).toFixed(2),
        currency: reportPi.currency,
        payer: claimPayer.trim(),
        date: claimDate,
        reference: claimRef.trim(),
        proofIds,
        missingProofReason: claimMissingReason.trim(),
        note: claimNote.trim(),
      });
      await refreshAll();
      setReportPi(null);
      notify.success('客户水单已提交，待 Ivy 核对银行确认');
    } catch (e) {
      setActionError((e as Error).message || '提交水单失败');
    } finally {
      setBusy(false);
    }
  }

  async function ivyConfirm(allocateNow: boolean) {
    if (!activeClaim) return;
    if (!ivyAccount.trim()) { setActionError('请填写收款银行账户。'); return; }
    if (!ivyBankRef.trim()) { setActionError('请填写银行流水号。'); return; }
    if (!Number(ivyNetAmount) || Number(ivyNetAmount) <= 0) { setActionError('请填写实际净入账金额。'); return; }
    if (!ivyBankFile) { setActionError('请上传度昂银行收款水单原件（PDF 或图片）。'); return; }
    setBusy(true);
    setActionError('');
    try {
      const form = new FormData();
      form.append('token', clientId());
      form.append('receivingEntity', activeClaim.receivingEntity);
      form.append('file', ivyBankFile);
      const proofRes = await request('ar-order-pi-bank-proof', form);
      const proof = proofRes.item;
      const confirmed = await request('ar-order-pi-receipt-confirm', {
        token: clientId(),
        customerId: activeClaim.customerId || '',
        receivingEntity: activeClaim.receivingEntity,
        account: ivyAccount.trim(),
        reference: ivyBankRef.trim(),
        payer: activeClaim.payer || activeClaim.customer || '待核对付款人',
        date: ivyDate,
        currency: activeClaim.currency,
        amount: Number(ivyNetAmount).toFixed(2),
        proofKind: 'ar_order_pi_bank_proof',
        proofId: proof.id,
        proofHash: proof.hash,
        sourceKind: 'manual',
        sourceId: '',
        sourceVersion: 0,
        sourceLineIndex: 0,
        claimVersions: {[activeClaim.id]: activeClaim.version},
        differenceReason: ivyDiffReason.trim(),
        note: '双水单查账台确认到账',
        bankChecked: true,
      });
      const receipt = confirmed.item;
      if (allocateNow && receipt?.id && activeClaim.piIds?.length === 1) {
        const targetPi = items.find(p => p.id === activeClaim.piIds[0]);
        if (targetPi && targetPi.balanceCents > 0) {
          const allocCents = Math.min(receipt.amountCents, targetPi.balanceCents);
          await request('ar-order-pi-allocate', {
            token: clientId(),
            receiptId: receipt.id,
            receiptVersion: receipt.version,
            expectedAvailableCents: receipt.amountCents,
            lines: [{
              piId: targetPi.id,
              piVersion: targetPi.version,
              expectedBalanceCents: targetPi.balanceCents,
              amount: (allocCents / 100).toFixed(2),
            }],
            reason: '确认到账后直接分配至对应 PI',
          });
        }
      }
      await refreshAll();
      setIvyBankFile(null);
      notify.success(allocateNow ? '已确认到账并完成 PI 分配' : '已确认银行到账');
    } catch (e) {
      setActionError((e as Error).message || '确认到账失败');
    } finally {
      setBusy(false);
    }
  }

  async function ivyMarkException() {
    if (!activeClaim) return;
    if (!ivyExceptionReason.trim()) { setActionError('请填写异常或退回原因。'); return; }
    setBusy(true);
    setActionError('');
    try {
      await request('ar-order-pi-claim-event', {
        token: clientId(),
        id: activeClaim.id,
        version: activeClaim.version,
        status: 'exception',
        reason: ivyExceptionReason.trim(),
      });
      await refreshAll();
      setShowExceptionBox(false);
      setIvyExceptionReason('');
      notify.info('已标记查账异常并退回客服');
    } catch (e) {
      setActionError((e as Error).message || '标记异常失败');
    } finally {
      setBusy(false);
    }
  }

  useEffect(() => {
    if (!actionError && !reportPi && !detailPi) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      if (actionError) {
        setActionError('');
      } else if (reportPi) {
        setReportPi(null);
      } else if (detailPi) {
        setDetailPi(null);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [actionError, reportPi, detailPi]);

  if (piQuery.isPending && !piQuery.data) {
    return <div className="workspace-loading-state" role="status" aria-label="正在加载"><span className="workspace-spinner" /></div>;
  }

  return (
    <div className="ar-preview-shell">
      {/* Clean 4-Tab Bar (no step numbers, no nested selects) */}
      <div className="ar-preview-nav">
        <div className="ar-preview-tabs" role="tablist">
          <button type="button" className={`ar-preview-tab${tab === 'board' ? ' is-active' : ''}`} onClick={() => setTab('board')}>
            应收看板与催收 <em>{openItems.length}</em>
          </button>
          <button type="button" className={`ar-preview-tab${tab === 'pi' ? ' is-active' : ''}`} onClick={() => setTab('pi')}>
            PI 台账与开单 <em>{items.length}</em>
          </button>
          <button type="button" className={`ar-preview-tab${tab === 'ivy' ? ' is-active' : ''}`} onClick={() => setTab('ivy')}>
            双水单查账与分配 <em className={pendingClaims.length ? 'is-hot' : ''}>{pendingClaims.length}</em>
          </button>
          <button type="button" className={`ar-preview-tab${tab === 'recon' ? ' is-active' : ''}`} onClick={() => setTab('recon')}>
            客户对账与核销 <em>{reconRows.length}</em>
          </button>
        </div>

        <div className="ar-preview-nav-right">
          <label className="ar-preview-search">
            <Search size={14} />
            <input placeholder="搜索 PI、客户、金蝶订单…" value={search} onChange={e => setSearch(e.target.value)} />
          </label>
          <Button size="sm" variant="outline" disabled={piQuery.isFetching || payQuery.isFetching} onClick={() => void refreshAll()}>
            <RefreshCw size={13} />刷新
          </Button>
          {isAdmin && (
            <Button size="sm" variant="outline" onClick={() => onNavigate('payment-terms')}>付款条件库</Button>
          )}
          {canWrite && (
            <Button size="sm" onClick={openNewPi}>
              <Plus size={14} />登记 PI
            </Button>
          )}
        </div>
      </div>

      {/* TAB: 应收看板与催收 */}
      {tab === 'board' && (
        <div className="ar-preview-stack">
          <div className="ar-preview-kpis">
            <div className="ar-preview-kpi is-brand">
              <div className="ar-preview-kpi-top"><span>应收总额（含订金）</span><Wallet size={16} /></div>
              <strong>{currencySummary[0] ? fmtMoney(currencySummary[0].receivable, currencySummary[0].currency) : '0.00'}</strong>
              <span className="ar-preview-kpi-sub">
                {currencySummary.slice(1).map(c => fmtMoney(c.receivable, c.currency)).join(' · ') || `共 ${items.length} 张有效 PI`}
              </span>
            </div>
            <div className="ar-preview-kpi is-safe">
              <div className="ar-preview-kpi-top"><span>实收总额（Ivy 已确认）</span><CheckCircle2 size={16} /></div>
              <strong>{currencySummary[0] ? fmtMoney(currencySummary[0].received, currencySummary[0].currency) : '0.00'}</strong>
              <span className="ar-preview-kpi-sub">
                {currencySummary.slice(1).map(c => fmtMoney(c.received, c.currency)).join(' · ') || `收款流水 ${receipts.length} 笔`}
              </span>
            </div>
            <div className="ar-preview-kpi is-danger">
              <div className="ar-preview-kpi-top"><span>待收总额（应收 − 实收）</span><AlertCircle size={16} /></div>
              <strong>{currencySummary[0] ? fmtMoney(currencySummary[0].balance, currencySummary[0].currency) : '0.00'}</strong>
              <span className="ar-preview-kpi-sub">
                其中已逾期 {currencySummary[0] ? fmtMoney(currencySummary[0].overdue, currencySummary[0].currency) : '0.00'}
              </span>
            </div>
            <div className="ar-preview-kpi is-warn" onClick={() => setTab('ivy')} style={{cursor: 'pointer'}}>
              <div className="ar-preview-kpi-top"><span>已报汇待查账</span><Clock3 size={16} /></div>
              <strong>{pendingClaims.length}<small>笔</small></strong>
              <span className="ar-preview-kpi-sub">点击进入双水单查账台 · 确认前不减待收</span>
            </div>
            <div className="ar-preview-kpi">
              <div className="ar-preview-kpi-top"><span>待起算 / 补出货凭证</span><FileText size={16} /></div>
              <strong>{agingCounts.pending_start}<small>笔</small></strong>
              <span className="ar-preview-kpi-sub">缺起算事件暂不误判逾期</span>
            </div>
          </div>

          <section className="ar-preview-card">
            <div className="ar-preview-card-head">
              <h3>催收账龄队列（命中 {boardRows.length} 笔）</h3>
              <span className="ar-preview-muted">经营应收含订金 · 同业务组共享</span>
            </div>

            <div className="ar-preview-aging">
              {([
                ['all', `全部待收 (${agingCounts.all})`, ''],
                ['pending_start', `待起算 (${agingCounts.pending_start})`, 'dot-muted'],
                ['due_soon', `7天内安全期 (${agingCounts.due_soon})`, 'dot-safe'],
                ['late_1_7', `逾期 1–7 天 (${agingCounts.late_1_7})`, 'dot-warn'],
                ['late_8_30', `逾期 8–30 天 (${agingCounts.late_8_30})`, 'dot-orange'],
                ['late_31', `逾期 31 天+ (${agingCounts.late_31})`, 'dot-danger'],
              ] as Array<[AgingKey, string, string]>).map(([k, lbl, dot]) => (
                <button key={k} type="button" className={`ar-preview-aging-pill${aging === k ? ' is-active' : ''}`} onClick={() => setAging(k)}>
                  {dot && <i className={dot} />}<span>{lbl}</span>
                </button>
              ))}
            </div>

            <div className="ar-preview-table-wrap">
              <ExcelTable>
                <thead>
                  <tr>
                    <th>PI 编号 / 类别</th>
                    <th>客户 / 金蝶订单</th>
                    <th>收款主体 / 币种</th>
                    <th>付款条件</th>
                    <th>到期日 / 账龄</th>
                    <th>应收金额</th>
                    <th>已确认实收</th>
                    <th>待收余额</th>
                    <th>状态</th>
                    <th data-excel-no-filter="">操作</th>
                  </tr>
                </thead>
                <tbody>
                  {boardRows.length ? boardRows.map(r => {
                    const days = overdueDaysOf(r.dueDate, today);
                    return (
                      <tr key={r.id}>
                        <td>
                          <button type="button" className="text-link" style={{fontWeight: 700, padding: 0}} onClick={() => void openPiDetail(r)}>{r.piNo}</button>
                          <br /><small className="ar-preview-muted">{r.piType === 'prepayment' ? '预收订金 PI' : '出货应收 PI'}</small>
                        </td>
                        <td><b>{r.customerCode ? `${r.customerCode} · ${r.customer}` : r.customer}</b><br /><small className="ar-preview-muted">{r.kingdeeOrderNo || '—'}</small></td>
                        <td>{ENTITY_MAP[r.receivingEntity] || r.receivingEntity || '—'}<br /><small className="ar-preview-muted">{r.currency}</small></td>
                        <td>{r.termSnapshot?.name || '—'}</td>
                        <td>
                          {r.dueDate || '待起算'}
                          {r.dueDate && days > 0 && <><br /><span className="ar-badge is-danger">逾期 {days} 天</span></>}
                          {r.dueDate && days <= 0 && days >= -7 && <><br /><span className="ar-badge is-safe">剩 {Math.abs(days)} 天</span></>}
                        </td>
                        <td>{fmtMoney(r.chargeCents)}</td>
                        <td>{fmtMoney(r.receivedCents)}</td>
                        <td><b style={{color: days > 0 ? 'var(--pmc-chart-late)' : undefined}}>{fmtMoney(r.balanceCents)}</b></td>
                        <td><span className={`ar-badge ${r.pendingClaims ? 'is-warn' : 'is-blue'}`}>{r.pendingClaims ? `已报汇待查 (${r.pendingClaims})` : r.paymentStatus === 'partial' ? '部分收款' : '待收款'}</span></td>
                        <td>
                          <div style={{display: 'flex', gap: 6, flexWrap: 'wrap', justifyContent: 'center', alignItems: 'center'}}>
                            <Button size="sm" variant="outline" onClick={() => void openPiDetail(r)}>{r.status === 'draft' ? '修改草稿' : '详情/补充'}</Button>
                            {r.pendingClaims ? (
                              <Button size="sm" variant="outline" onClick={() => setTab('ivy')}>查看查账</Button>
                            ) : canWrite && r.status === 'registered' ? (
                              <Button size="sm" variant="outline" onClick={() => openReportDialog(r)}>提交水单</Button>
                            ) : null}
                          </div>
                        </td>
                      </tr>
                    );
                  }) : (
                    <tr><td colSpan={10} style={{textAlign: 'center', padding: 28, color: 'var(--text-3)'}}>当前账龄范围暂无待收记录</td></tr>
                  )}
                </tbody>
              </ExcelTable>
            </div>
          </section>
        </div>
      )}

      {/* TAB: PI 台账与开单 */}
      {tab === 'pi' && (
        <div className="ar-preview-stack">
          {showCreate && canWrite && (
            <section className="ar-preview-card">
              <div className="ar-preview-card-head">
                <h3>{editingDraft ? `修改草稿 PI · ${draftPiNo}` : '登记 PI（未提交审核前可随时修改）'}</h3>
                <Button size="sm" variant="outline" onClick={() => { setShowCreate(false); setEditingDraft(null); }}>收起</Button>
              </div>
              {editingDraft?.rejectReason && (
                <div className="error notice" style={{marginBottom: 10}}>
                  <span>财务驳回原因：{editingDraft.rejectReason}（修改完成后可重新提交审核）</span>
                </div>
              )}

              <div className="ar-create-split">
                <div className="ar-pdf-pane">
                  <div className="ar-pdf-pane-head">
                    <b>当版 PI 原件预览（PDF / 表格 / 图片）</b>
                    <label className="ar-pdf-upload-btn">
                      <Upload size={13} />选择文件
                      <input
                        type="file"
                        accept=".pdf,.xlsx,.xls,image/*"
                        style={{display: 'none'}}
                        onChange={async e => {
                          const f = e.target.files?.[0];
                          if (!f) return;
                          if (pdfPreviewUrl) URL.revokeObjectURL(pdfPreviewUrl);
                          setPdfFile(f);
                          setSheetPreview(null);
                          const ext = f.name.split('.').at(-1)?.toLowerCase() || '';
                          if (ext === 'xlsx' || ext === 'xls') {
                            setPdfPreviewUrl('');
                            try {
                              const XLSX = await import('xlsx');
                              const wb = XLSX.read(await f.arrayBuffer(), {type: 'array'});
                              const sheetName = wb.SheetNames[0] || 'Sheet1';
                              const aoa = XLSX.utils.sheet_to_json(wb.Sheets[sheetName], {header: 1, raw: false}) as unknown[][];
                              const rows = aoa.slice(0, 40).map(r => (Array.isArray(r) ? r.slice(0, 10).map(v => String(v ?? '')) : []));
                              setSheetPreview({name: sheetName, rows});
                            } catch {
                              setSheetPreview({name: f.name, rows: [['表格文件已选中，保存时将保留完整原件上传']]});
                            }
                          } else {
                            setPdfPreviewUrl(URL.createObjectURL(f));
                          }
                        }}
                      />
                    </label>
                  </div>
                  {sheetPreview && pdfFile ? (
                    <div className="ar-pdf-live">
                      <div className="ar-preview-muted" style={{marginBottom: 6}}>已选表格：{pdfFile.name}（{sheetPreview.name} · 单击单元格自动复制，也可划选复制）</div>
                      <div style={{maxHeight: 410, overflow: 'auto', border: '1px solid var(--border)', borderRadius: 8, background: '#fff'}}>
                        <table style={{width: '100%', borderCollapse: 'collapse', fontSize: 11.5}}>
                          <tbody>
                            {sheetPreview.rows.map((row, ri) => (
                              <tr key={ri}>
                                {row.map((cell, ci) => {
                                  const text = cell.trim();
                                  return (
                                    <td
                                      key={ci}
                                      title={text ? `单击复制：${text}` : undefined}
                                      style={{border: '1px solid var(--border)', padding: '4px 6px', whiteSpace: 'nowrap', cursor: text ? 'pointer' : 'default'}}
                                      onClick={() => {
                                        if (!text || window.getSelection()?.toString()) return;
                                        void navigator.clipboard?.writeText(text).then(
                                          () => notify.success(`已复制：${text.length > 32 ? text.slice(0, 32) + '…' : text}`),
                                          () => notify.info('请按 Ctrl+C 复制选中内容'),
                                        );
                                      }}
                                    >
                                      {cell}
                                    </td>
                                  );
                                })}
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    </div>
                  ) : pdfPreviewUrl && pdfFile ? (
                    <div className="ar-pdf-live">
                      <div className="ar-preview-muted" style={{marginBottom: 6}}>已选文件：{pdfFile.name}</div>
                      {pdfFile.name.toLowerCase().endsWith('.pdf') ? (
                        <iframe src={pdfPreviewUrl} title="PI PDF 预览" style={{width: '100%', height: 420, border: '1px solid var(--border)', borderRadius: 8}} />
                      ) : (
                        <img src={pdfPreviewUrl} alt="PI 预览" style={{maxWidth: '100%', maxHeight: 420, borderRadius: 8}} />
                      )}
                    </div>
                  ) : (
                    <div className="ar-pdf-placeholder">
                      <FileText size={32} />
                      <b>选择当版 PI 文件（PDF / Excel 表格 / 图片）</b>
                      <p>选中后直接在左侧预览内容，保存时自动保留原件上传归档。</p>
                    </div>
                  )}
                </div>

                <div className="ar-create-steps">
                  <div className="ar-step-card">
                    <div className="ar-step-title">关联订单与 PI 类别</div>
                    <div className="ar-form-grid-3">
                      <label>
                        <span>PI 类别</span>
                        <select value={draftType} onChange={e => setDraftType(e.target.value as 'receivable' | 'prepayment')}>
                          <option value="receivable">出货应收 PI（尾款 / 结算）</option>
                          <option value="prepayment">预收款 PI（订金 / 发货前收款）</option>
                        </select>
                      </label>
                      <label style={{gridColumn: 'span 2'}}>
                        <span>关联已有订单（共 {orders.length} 笔）</span>
                        <select value={draftOrderId} onChange={e => setDraftOrderId(e.target.value)}>
                          {orders.slice(0, 80).map(o => (
                            <option key={`${o.kind}:${o.id}`} value={`${o.kind}:${o.id}`}>
                              {o.orderNo} · {o.label}{o.currency ? ` · ${o.currency}` : ''}
                            </option>
                          ))}
                          {!orders.length && <option value="">当前工作组暂无可选订单</option>}
                        </select>
                      </label>
                    </div>
                    <div className="ar-auto-strip">
                      <b>已自动带入：</b>
                      <span>客户：{selectedCustomer ? `${selectedCustomer.customerCode || ''} ${selectedCustomer.customer}` : '待匹配'}</span>
                      <span>业务组：{selectedTeam?.name || '待匹配'}</span>
                      <span>币种：{selectedOrder?.currency || 'USD'}</span>
                      <span>收款主体：{ENTITY_MAP[draftSeller]}</span>
                      <button type="button" className="text-link" onClick={() => setDraftShowAuto(v => !v)}>
                        {draftShowAuto ? '收起修改' : '修改主体/账户'}
                      </button>
                    </div>
                    {draftShowAuto && (
                      <div className="ar-form-grid-2" style={{marginTop: 8}}>
                        <label>
                          <span>开单 / 收款主体</span>
                          <select value={draftSeller} onChange={e => setDraftSeller(e.target.value as any)}>
                            {Object.entries(ENTITY_MAP).map(([id, name]) => <option key={id} value={id}>{name}</option>)}
                          </select>
                        </label>
                        <label>
                          <span>收款账户</span>
                          <select value={draftAccount} onChange={e => setDraftAccount(e.target.value)}>
                            <option value="">请选择收款账户（选填）</option>
                            {draftAccountOptions.map(acc => <option key={acc} value={acc}>{acc}</option>)}
                          </select>
                        </label>
                      </div>
                    )}
                  </div>

                  <div className="ar-step-card">
                    <div className="ar-step-title">票面金额与订金抵扣</div>
                    <div className="ar-form-grid-3">
                      <label><span>PI 编号</span><input value={draftPiNo} onChange={e => setDraftPiNo(e.target.value)} placeholder="例如 PI-2612-001" /></label>
                      <label><span>PI 票面总额（{selectedOrder?.currency || 'USD'}）</span><input value={draftFace} onChange={e => setDraftFace(e.target.value)} placeholder="0.00" /></label>
                      <label><span>开立日期</span><input type="date" value={draftIssueDate} onChange={e => setDraftIssueDate(e.target.value)} /></label>
                    </div>
                    <div className="ar-formula-bar">
                      <span>
                        {draftType === 'receivable'
                          ? matchingDeposits.length
                            ? `自动带出同单可抵扣订金 ${matchingDeposits.length} 笔（${fmtMoney(depositTotalCents)}）`
                            : '同单暂无可抵扣已登记预收订金 PI'
                          : '预收款 PI 直接按票面金额建立独立订金应收'}
                      </span>
                      <span>
                        算式：{fmtMoney(faceCents)} − {fmtMoney(draftType === 'receivable' ? depositTotalCents : 0)} = <strong>本次新增应收 {fmtMoney(netNewCents, selectedOrder?.currency || 'USD')}</strong>
                      </span>
                    </div>
                  </div>

                  <div className="ar-step-card">
                    <div className="ar-step-title">付款条件、方式与依据</div>
                    <div className="ar-form-grid-3">
                      <label>
                        <span>付款条件</span>
                        <select value={draftTerm} onChange={e => setDraftTerm(e.target.value)}>
                          {terms.map(t => <option key={t.id} value={t.id}>{t.name}</option>)}
                        </select>
                      </label>
                      <label>
                        <span>付款方式</span>
                        <select value={draftMethod} onChange={e => setDraftMethod(e.target.value)}>
                          <option>T/T 银行电汇</option>
                          <option>L/C 信用证</option>
                          <option>PayPal / 信用卡</option>
                          <option>现金 / 支票</option>
                        </select>
                      </label>
                      <label>
                        <span>发送日期</span>
                        <input type="date" value={draftSentDate} onChange={e => setDraftSentDate(e.target.value)} />
                      </label>
                    </div>
                    <div className="ar-form-grid-2" style={{marginTop: 8}}>
                      <label><span>条款依据</span><input value={draftBasis} onChange={e => setDraftBasis(e.target.value)} /></label>
                      <label><span>备注（选填）</span><input value={draftNote} onChange={e => setDraftNote(e.target.value)} placeholder="批次、特殊约定说明" /></label>
                    </div>
                  </div>

                  <div style={{display: 'flex', justifyContent: 'flex-end', gap: 8}}>
                    <Button variant="outline" disabled={busy} onClick={() => void submitPi(false)}>存为草稿</Button>
                    <Button disabled={busy} onClick={() => void submitPi(true)}>{busy ? '提交中…' : '提交审核'}</Button>
                  </div>
                </div>
              </div>
            </section>
          )}

          <section className="ar-preview-card">
            <div className="ar-preview-card-head">
              <h3>PI 台账（共 {piRows.length} 条）</h3>
              <div style={{display: 'flex', gap: 8, alignItems: 'center'}}>
                <div className="pmc-dash-seg">
                  {([['all', '全部'], ['prepayment', '预收订金 PI'], ['receivable', '出货应收 PI']] as const).map(([k, lbl]) => (
                    <button key={k} type="button" className={piTypeFilter === k ? 'is-active' : ''} onClick={() => setPiTypeFilter(k)}>{lbl}</button>
                  ))}
                </div>
              </div>
            </div>
            <div className="ar-preview-table-wrap">
              <ExcelTable>
                <thead>
                  <tr>
                    <th>PI 编号</th>
                    <th>类别</th>
                    <th>客户</th>
                    <th>金蝶订单</th>
                    <th>收款主体 / 币种</th>
                    <th>票面总额</th>
                    <th>订金抵扣</th>
                    <th>本次应收</th>
                    <th>已实收</th>
                    <th>待收余额</th>
                    <th>到期日</th>
                    <th>状态</th>
                    <th data-excel-no-filter="">操作</th>
                  </tr>
                </thead>
                <tbody>
                  {piRows.length ? piRows.map(r => (
                    <tr key={r.id}>
                      <td><button type="button" className="text-link" style={{fontWeight: 700, padding: 0}} onClick={() => void openPiDetail(r)}>{r.piNo}</button></td>
                      <td><span className={`ar-badge ${r.piType === 'prepayment' ? 'is-safe' : 'is-blue'}`}>{r.piType === 'prepayment' ? '预收订金' : '出货应收'}</span></td>
                      <td>{r.customerCode ? `${r.customerCode} · ${r.customer}` : r.customer}</td>
                      <td>{r.kingdeeOrderNo || '—'}</td>
                      <td>{ENTITY_MAP[r.receivingEntity] || r.receivingEntity} · {r.currency}</td>
                      <td>{fmtMoney(r.faceAmountCents)}</td>
                      <td>{fmtMoney(r.coveredCents)}</td>
                      <td><b>{fmtMoney(r.chargeCents)}</b></td>
                      <td>{fmtMoney(r.receivedCents)}</td>
                      <td><b>{fmtMoney(r.balanceCents)}</b></td>
                      <td>{r.dueDate || '待起算'}</td>
                      <td>
                        {r.status === 'registered' ? (
                          <span className="ar-badge is-safe">已审核生效</span>
                        ) : r.status === 'pending_review' ? (
                          <span className="ar-badge is-warn">待审核</span>
                        ) : r.rejectReason ? (
                          <span className="ar-badge is-danger" title={r.rejectReason}>已驳回 · 待修改</span>
                        ) : (
                          <span className="ar-badge is-gray">草稿</span>
                        )}
                      </td>
                      <td>
                        <div style={{display: 'flex', gap: 6, flexWrap: 'wrap', justifyContent: 'center', alignItems: 'center'}}>
                          {r.status === 'draft' && canWrite && (
                            <>
                              <Button size="sm" variant="outline" onClick={() => openEditDraft(r)}>修改</Button>
                              <Button size="sm" disabled={busy} onClick={() => void submitDraftForReview(r)}>提交审核</Button>
                            </>
                          )}
                          {r.status === 'pending_review' && (
                            <>
                              <Button size="sm" variant="outline" onClick={() => void openPiDetail(r)}>查看</Button>
                              {canWrite && (
                                <Button size="sm" variant="outline" disabled={busy} onClick={() => void withdrawPi(r, true)}>撤回修改</Button>
                              )}
                              {isAdmin && (
                                <Button size="sm" disabled={busy} onClick={() => void approvePi(r)}>审核通过</Button>
                              )}
                            </>
                          )}
                          {r.status === 'registered' && (
                            <>
                              <Button size="sm" variant="outline" onClick={() => void openPiDetail(r)}>详情/补充</Button>
                              {canWrite && r.balanceCents > 0 && (
                                <Button size="sm" variant="outline" onClick={() => openReportDialog(r)}>提交水单</Button>
                              )}
                            </>
                          )}
                          {r.status === 'draft' && !canWrite && (
                            <Button size="sm" variant="outline" onClick={() => void openPiDetail(r)}>查看</Button>
                          )}
                        </div>
                      </td>
                    </tr>
                  )) : (
                    <tr><td colSpan={13} style={{textAlign: 'center', padding: 28, color: 'var(--text-3)'}}>当前范围暂无 PI 记录</td></tr>
                  )}
                </tbody>
              </ExcelTable>
            </div>
          </section>
        </div>
      )}

      {/* TAB: 双水单查账与分配 */}
      {tab === 'ivy' && (
        <section className="ar-preview-card">
          <div className="ar-preview-card-head">
            <h3>双水单查账与 PI 分配</h3>
            <span className="ar-preview-muted">共 {claims.length} 笔报汇记录 · 其中待查账 {pendingClaims.length} 笔</span>
          </div>

          {claims.length ? (
            <div className="ar-ivy-split">
              <div className="ar-ivy-list">
                <div className="ar-ivy-list-title">报汇列表（{claims.length} 笔）</div>
                {claims.map(c => (
                  <button
                    key={c.id}
                    type="button"
                    className={`ar-ivy-item${activeClaim?.id === c.id ? ' is-active' : ''}`}
                    onClick={() => setSelectedClaimId(c.id)}
                  >
                    <div className="ar-ivy-item-top">
                      <b>{c.customer || c.payer || '未标注客户'}</b>
                      <span className={`ar-badge ${c.status === 'matched' ? 'is-safe' : c.status === 'exception' ? 'is-danger' : 'is-warn'}`}>
                        {c.status === 'matched' ? '已到账' : c.status === 'exception' ? '异常待核' : '待查账'}
                      </span>
                    </div>
                    <div className="ar-ivy-item-amt">{fmtMoney(c.amountCents, c.currency)}</div>
                    <div className="ar-preview-muted">关联 {(c.piNumbers || []).join('、') || '—'} · {c.createdBy || '客服'}</div>
                  </button>
                ))}
              </div>

              {activeClaim && (
                <div className="ar-ivy-detail">
                  <div className="ar-pipeline">
                    <span className="ar-pipe is-done">✓ 客服已报汇</span>
                    <span>→</span>
                    <span className={`ar-pipe ${activeClaim.status === 'matched' ? 'is-done' : 'is-curr'}`}>
                      {activeClaim.status === 'matched' ? '✓ 银行已确认到账' : 'Ivy 核对银行确认'}
                    </span>
                    <span>→</span>
                    <span className="ar-pipe">分配至 PI</span>
                    <span>→</span>
                    <span className="ar-pipe">金蝶已核销</span>
                  </div>

                  <div className="ar-dual-slips">
                    <div className="ar-slip-box">
                      <h4><span>客户汇款水单（客服上传）</span><span className="ar-badge is-blue">{activeClaim.status === 'matched' ? '已核对' : '待银行确认'}</span></h4>
                      <div className="ar-slip-kv"><span>付款人</span><b>{activeClaim.payer || '—'}</b></div>
                      <div className="ar-slip-kv"><span>汇出日期</span><b>{activeClaim.date || '—'}</b></div>
                      <div className="ar-slip-kv"><span>报汇金额</span><b>{fmtMoney(activeClaim.amountCents, activeClaim.currency)}</b></div>
                      <div className="ar-slip-kv"><span>汇款参考号</span><b>{activeClaim.reference || '—'}</b></div>
                      <div className="ar-slip-kv"><span>对应 PI</span><b>{(activeClaim.piNumbers || []).join('、') || '—'}</b></div>
                      {activeClaim.missingProofReason && <div className="ar-slip-kv"><span>水单待补说明</span><b>{activeClaim.missingProofReason}</b></div>}
                    </div>

                    {canConfirm && activeClaim.status !== 'matched' ? (
                      <div className="ar-slip-box is-bank">
                        <h4><span>度昂银行收款水单（Ivy 核对填写）</span><span className="ar-badge is-safe">{ENTITY_MAP[activeClaim.receivingEntity] || activeClaim.receivingEntity}</span></h4>
                        <div className="ar-form-grid-2">
                          <label><span>实际到账日期</span><input type="date" value={ivyDate} onChange={e => setIvyDate(e.target.value)} /></label>
                          <label><span>实际净入账（{activeClaim.currency}）</span><input value={ivyNetAmount} onChange={e => setIvyNetAmount(e.target.value)} /></label>
                        </div>
                        <div className="ar-form-grid-2" style={{marginTop: 8}}>
                          <label>
                            <span>收款账户</span>
                            {ivyCustomAccount ? (
                              <div style={{display: 'flex', gap: 6}}>
                                <input value={ivyAccount} onChange={e => setIvyAccount(e.target.value)} placeholder="输入新收款账户名" style={{flex: 1}} />
                                <Button size="sm" variant="outline" onClick={() => { setIvyCustomAccount(false); setIvyAccount(ivyAccountOptions[0] || ''); }}>选已有</Button>
                              </div>
                            ) : (
                              <select
                                value={ivyAccountOptions.includes(ivyAccount) ? ivyAccount : ''}
                                onChange={e => {
                                  if (e.target.value === '__custom__') { setIvyCustomAccount(true); setIvyAccount(''); }
                                  else setIvyAccount(e.target.value);
                                }}
                              >
                                <option value="">请选择收款账户</option>
                                {ivyAccountOptions.map(acc => <option key={acc} value={acc}>{acc}</option>)}
                                <option value="__custom__">+ 手动输入其他账户…</option>
                              </select>
                            )}
                          </label>
                          <label><span>银行流水号</span><input value={ivyBankRef} onChange={e => setIvyBankRef(e.target.value)} placeholder="用于自动去重" /></label>
                        </div>
                        <div style={{marginTop: 10}}>
                          <div className="ar-upload-label">度昂银行收款水单原件（必传）</div>
                          {ivyBankFile ? (
                            <div className="ar-upload-picked">
                              <FileText size={16} />
                              <div className="ar-upload-picked-info">
                                <b title={ivyBankFile.name}>{ivyBankFile.name}</b>
                                <span>{fmtFileSize(ivyBankFile.size)}</span>
                              </div>
                              <label className="ar-upload-replace">
                                更换
                                <input type="file" accept=".pdf,image/*" style={{display: 'none'}} onChange={e => { const f = e.target.files?.[0]; if (f) setIvyBankFile(f); }} />
                              </label>
                              <button type="button" className="ar-upload-clear" aria-label="移除水单" onClick={() => setIvyBankFile(null)}><X size={14} /></button>
                            </div>
                          ) : (
                            <label
                              className={`ar-upload-dropzone${ivyDragOver ? ' is-drag-over' : ''}`}
                              onDragOver={e => { e.preventDefault(); setIvyDragOver(true); }}
                              onDragLeave={() => setIvyDragOver(false)}
                              onDrop={e => {
                                e.preventDefault();
                                setIvyDragOver(false);
                                const f = e.dataTransfer.files?.[0];
                                if (f) setIvyBankFile(f);
                              }}
                            >
                              <Upload size={18} />
                              <div>
                                <b>点击或拖拽上传银行收款水单</b>
                                <span>支持 PDF、PNG、JPG 原件，10 MB 以内</span>
                              </div>
                              <input type="file" accept=".pdf,image/*" style={{display: 'none'}} onChange={e => { const f = e.target.files?.[0]; if (f) setIvyBankFile(f); }} />
                            </label>
                          )}
                        </div>
                        {Math.abs(ivyDiff) >= 1 && (
                          <div className="ar-auto-strip" style={{marginTop: 8, background: '#FFF7EB', borderColor: '#FDE68A', color: '#92400E'}}>
                            差额 <b>{fmtMoney(Math.abs(ivyDiff), activeClaim.currency)}</b>（{ivyDiff < 0 ? '少付/手续费，按净到账计实收' : '多付'}）
                            <input value={ivyDiffReason} onChange={e => setIvyDiffReason(e.target.value)} placeholder="填写差额说明" style={{height: 28, flex: '1 1 160px'}} />
                          </div>
                        )}
                      </div>
                    ) : (
                      <div className="ar-slip-box">
                        <h4><span>银行查账状态</span><span className="ar-badge is-gray">{activeClaim.status === 'matched' ? '已确认到账' : '等待 Ivy 查账'}</span></h4>
                        <p className="ar-preview-muted" style={{marginTop: 8}}>
                          {activeClaim.status === 'matched'
                            ? '该笔报汇已由 Ivy 核对银行确认到账。'
                            : '已通知 Ivy 核对公司银行流水；仅 Ivy 及管理员可上传公司银行水单并点击确认到账。'}
                        </p>
                      </div>
                    )}
                  </div>

                  {canConfirm && activeClaim.status !== 'matched' && (
                    <>
                      {showExceptionBox && (
                        <div className="ar-auto-strip" style={{background: '#FEF2F2', borderColor: '#FECACA', color: '#991B1B'}}>
                          <input
                            value={ivyExceptionReason}
                            onChange={e => setIvyExceptionReason(e.target.value)}
                            placeholder="填写退回或查账异常原因（如：银行未查到此笔入账 / 金额不符）"
                            style={{height: 32, flex: 1, padding: '0 10px', borderRadius: 7, border: '1px solid #FCA5A5', background: '#fff'}}
                          />
                          <Button size="sm" disabled={busy} onClick={() => void ivyMarkException()}>确认标异常</Button>
                          <Button size="sm" variant="outline" onClick={() => setShowExceptionBox(false)}>取消</Button>
                        </div>
                      )}
                      <div style={{display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 8}}>
                        <Button variant="outline" disabled={busy} onClick={() => setShowExceptionBox(v => !v)}>
                          未到账 / 信息不符 → 标记异常
                        </Button>
                        <div style={{display: 'flex', gap: 8}}>
                          <Button variant="outline" disabled={busy} onClick={() => void ivyConfirm(false)}>仅确认到账</Button>
                          <Button disabled={busy} onClick={() => void ivyConfirm(true)}>{busy ? '提交中…' : '✓ 确认到账并一键分配'}</Button>
                        </div>
                      </div>
                    </>
                  )}
                </div>
              )}
            </div>
          ) : (
            <p className="pmc-dash-empty">当前工作组暂无客户报汇记录；可在「应收看板与催收」或「PI 台账与开单」点击「提交水单」发起查账。</p>
          )}
        </section>
      )}

      {/* TAB: 客户对账与核销 */}
      {tab === 'recon' && (
        <section className="ar-preview-card">
          <div className="ar-preview-card-head">
            <h3>客户对账与财务核销（按客户 + 收款主体 + 原币汇总）</h3>
            <span className="ar-preview-muted">不同币种分列统计，同时涵盖未付订金与出货尾款</span>
          </div>
          <div className="ar-preview-table-wrap">
            <ExcelTable>
              <thead>
                <tr>
                  <th>客户</th>
                  <th>收款主体</th>
                  <th>币种</th>
                  <th>有效 PI 数</th>
                  <th>应收总额（含订金）</th>
                  <th>已确认实收</th>
                  <th>待收余额</th>
                  <th>待查账笔数</th>
                </tr>
              </thead>
              <tbody>
                {reconRows.length ? reconRows.map((r, i) => (
                  <tr key={i}>
                    <td><b>{r.customer}</b></td>
                    <td>{r.entity}</td>
                    <td>{r.currency}</td>
                    <td>{r.count}</td>
                    <td>{fmtMoney(r.receivable)}</td>
                    <td style={{color: 'var(--pmc-chart-safe)', fontWeight: 600}}>{fmtMoney(r.received)}</td>
                    <td style={{color: r.balance > 0 ? 'var(--pmc-chart-late)' : undefined, fontWeight: 600}}>{fmtMoney(r.balance)}</td>
                    <td>{r.pendingClaims > 0 ? <span className="ar-badge is-warn">{r.pendingClaims} 笔待查</span> : '—'}</td>
                  </tr>
                )) : (
                  <tr><td colSpan={8} style={{textAlign: 'center', padding: 28, color: 'var(--text-3)'}}>当前工作组暂无客户对账数据</td></tr>
                )}
              </tbody>
            </ExcelTable>
          </div>
        </section>
      )}

      {/* PI Detail Modal (Pending Review Lock / Approved Supplementary Docs & Notes) */}
      {detailPi && (
        <div className="doon-modal-backdrop" onClick={() => setDetailPi(null)}>
          <section role="dialog" aria-modal="true" aria-label="PI 详情" className="doon-modal" style={{width: 'min(720px, 100%)'}} onClick={e => e.stopPropagation()}>
            <div className="doon-modal-head">
              <div className="doon-modal-title-group">
                <h2>PI 详情 · {detailPi.piNo}</h2>
                {detailPi.status === 'registered' ? (
                  <span className="ar-badge is-safe">已审核生效</span>
                ) : detailPi.status === 'pending_review' ? (
                  <span className="ar-badge is-warn">待审核 · 已锁定</span>
                ) : (
                  <span className="ar-badge is-gray">草稿</span>
                )}
              </div>
              <button type="button" className="doon-modal-close" aria-label="关闭弹窗" onClick={() => setDetailPi(null)}>
                <X size={16} />
              </button>
            </div>
            <div className="doon-modal-body">
            <p className="ar-preview-muted" style={{marginTop: 0, marginBottom: 12}}>
              {detailPi.customer} · 订单 {detailPi.kingdeeOrderNo || '—'} · {ENTITY_MAP[detailPi.receivingEntity] || detailPi.receivingEntity} · {detailPi.currency} · 付款条件：{detailPi.termSnapshot?.name || '—'} · 到期日：<b>{detailPi.dueDate || '待起算'}</b>
            </p>
            <div className="ar-auto-strip" style={{marginTop: 0, marginBottom: 12}}>
              <span>票面：{fmtMoney(detailPi.faceAmountCents, detailPi.currency)}</span>
              <span>抵扣订金：{fmtMoney(detailPi.coveredCents, detailPi.currency)}</span>
              <span>本次应收：{fmtMoney(detailPi.chargeCents, detailPi.currency)}</span>
              <span>已实收：{fmtMoney(detailPi.receivedCents, detailPi.currency)}</span>
              <span>待收：{fmtMoney(detailPi.balanceCents, detailPi.currency)}</span>
            </div>

            {detailLoading ? (
              <div className="workspace-loading-state" style={{minHeight: 120}}><span className="workspace-spinner" /></div>
            ) : (
              <>
                {detailFeed && (detailFeed.attachments?.length || 0) > 0 && (
                  <div style={{marginBottom: 12}}>
                    <div className="ar-upload-label">已归档原件与补充资料（{detailFeed.attachments.length} 份）</div>
                    <div style={{display: 'flex', flexWrap: 'wrap', gap: 8}}>
                      {detailFeed.attachments.map((att: Row) => (
                        <a
                          key={att.id}
                          href={`/api/workspace/ar-order-pi-file?id=${encodeURIComponent(att.id)}&preview=1`}
                          target="_blank"
                          rel="noreferrer"
                          className="pmc-wall-pill"
                          style={{textDecoration: 'none'}}
                        >
                          <FileText size={13} /><span>{att.filename}</span>
                        </a>
                      ))}
                    </div>
                  </div>
                )}

                {detailPi.status === 'pending_review' && (
                  <div className="ar-step-card" style={{marginTop: 4}}>
                    <div className="ar-step-title">提交待审核状态（已锁定，不可修改）</div>
                    <p className="ar-preview-muted" style={{margin: '0 0 10px'}}>
                      如需修改内容或附件，请先点击「撤回修改」退回草稿；修改完成后可重新提交审核。
                    </p>
                    <div className="ar-auto-strip" style={{marginTop: 0, marginBottom: 10}}>
                      <span>开立日：{detailPi.issueDate || '—'}</span>
                      <span>发送日：{detailPi.sentDate || '—'}</span>
                      <span>收款账户：{detailPi.receivingAccount || '未填'}</span>
                      <span>备注：{detailPi.note || '无'}</span>
                    </div>
                    {showRejectBox && isAdmin && (
                      <div style={{marginBottom: 10}}>
                        <label style={{display: 'grid', gap: 4, fontSize: 12, fontWeight: 600, color: 'var(--text-2)'}}>
                          <span>驳回原因（退回草稿后展示给提交人）</span>
                          <input value={rejectReasonText} onChange={e => setRejectReasonText(e.target.value)} placeholder="如：收款主体与合同不一致，请核对修改" />
                        </label>
                      </div>
                    )}
                    <div style={{display: 'flex', justifyContent: 'flex-end', gap: 8, flexWrap: 'wrap'}}>
                      {canWrite && (
                        <Button size="sm" variant="outline" disabled={busy} onClick={() => void withdrawPi(detailPi, true)}>撤回并修改</Button>
                      )}
                      {isAdmin && !showRejectBox && (
                        <Button size="sm" variant="outline" disabled={busy} onClick={() => setShowRejectBox(true)}>驳回退回草稿</Button>
                      )}
                      {isAdmin && showRejectBox && (
                        <Button size="sm" variant="outline" disabled={busy} onClick={() => void rejectPi(detailPi)}>确认驳回</Button>
                      )}
                      {isAdmin && (
                        <Button size="sm" disabled={busy} onClick={() => void approvePi(detailPi)}>{busy ? '处理中…' : '审核通过并生效'}</Button>
                      )}
                    </div>
                  </div>
                )}

                {detailPi.status === 'registered' && canWrite && (
                  <>
                    <div className="ar-step-card" style={{marginTop: 4}}>
                      <div className="ar-step-title">补充资料附件（已审核内容不可修改，可追加归档原件）</div>
                      {suppFile ? (
                        <div className="ar-upload-picked">
                          <FileText size={16} />
                          <div className="ar-upload-picked-info">
                            <b title={suppFile.name}>{suppFile.name}</b>
                            <span>{fmtFileSize(suppFile.size)}</span>
                          </div>
                          <button type="button" className="ar-upload-clear" aria-label="移除文件" onClick={() => setSuppFile(null)}><X size={14} /></button>
                        </div>
                      ) : (
                        <label
                          className={`ar-upload-dropzone${suppDragOver ? ' is-drag-over' : ''}`}
                          onDragOver={e => { e.preventDefault(); setSuppDragOver(true); }}
                          onDragLeave={() => setSuppDragOver(false)}
                          onDrop={e => {
                            e.preventDefault();
                            setSuppDragOver(false);
                            const f = e.dataTransfer.files?.[0];
                            if (f) setSuppFile(f);
                          }}
                        >
                          <Upload size={18} />
                          <div>
                            <b>点击或拖拽上传补充资料</b>
                            <span>支持 PDF、Excel（XLSX/XLS）、PNG、JPG，10 MB 以内；追加归档不覆盖原件</span>
                          </div>
                          <input type="file" accept=".pdf,.xlsx,.xls,image/*" style={{display: 'none'}} onChange={e => { const f = e.target.files?.[0]; if (f) setSuppFile(f); }} />
                        </label>
                      )}
                      {suppFile && (
                        <div style={{display: 'flex', gap: 8, marginTop: 8, alignItems: 'center'}}>
                          <input
                            style={{flex: 1, height: 34, border: '1px solid var(--border-strong)', borderRadius: 8, padding: '0 10px', fontSize: 12.5}}
                            value={suppNote}
                            onChange={e => setSuppNote(e.target.value)}
                            placeholder="补充资料说明（选填，如：客户签回扫描件、出货单）"
                          />
                          <Button size="sm" disabled={busy} onClick={() => void uploadSupplementaryDoc()}>{busy ? '上传中…' : '上传补充资料'}</Button>
                        </div>
                      )}
                    </div>

                    <div className="ar-step-card" style={{marginTop: 8}}>
                      <div className="ar-step-title">添加备注与补填未起算日期（已审核字段已锁定）</div>
                      <label style={{display: 'grid', gap: 4, marginBottom: 8, fontSize: 11.5, fontWeight: 600, color: 'var(--text-2)'}}>
                        <span>备注</span>
                        <input value={evNote} onChange={e => setEvNote(e.target.value)} placeholder="补充沟通记录、付款承诺或财务说明" />
                      </label>
                      <div className="ar-form-grid-3">
                        <label><span>发送日期</span><input type="date" disabled={Boolean(detailPi.sentDate) && !isAdmin} value={evSent} onChange={e => setEvSent(e.target.value)} /></label>
                        <label><span>本批实际出货日</span><input type="date" disabled={Boolean(detailPi.shipmentDate) && !isAdmin} value={evShip} onChange={e => setEvShip(e.target.value)} /></label>
                        <label><span>全部出齐日</span><input type="date" disabled={Boolean(detailPi.completedDate) && !isAdmin} value={evComplete} onChange={e => setEvComplete(e.target.value)} /></label>
                        <label><span>计划出货日</span><input type="date" disabled={Boolean(detailPi.plannedShipmentDate) && !isAdmin} value={evPlanned} onChange={e => setEvPlanned(e.target.value)} /></label>
                        <label><span>固定到期日</span><input type="date" disabled={!isAdmin} value={evFixed} onChange={e => setEvFixed(e.target.value)} /></label>
                        <label><span>说明/原因</span><input value={evReason} onChange={e => setEvReason(e.target.value)} placeholder="仅改备注可留空，改日期必填" /></label>
                      </div>
                      <div style={{display: 'flex', justifyContent: 'flex-end', gap: 8, marginTop: 12}}>
                        <Button size="sm" variant="outline" disabled={busy} onClick={() => setDetailPi(null)}>关闭</Button>
                        <Button size="sm" disabled={busy} onClick={() => void savePiEvents()}>{busy ? '保存中…' : '保存备注与补充日期'}</Button>
                      </div>
                    </div>
                  </>
                )}

                {detailFeed && (detailFeed.history?.length || 0) > 0 && (() => {
                  const historyRows: Row[] = detailFeed.history || [];
                  const visibleHistory = showHistory ? historyRows : historyRows.slice(0, 1);
                  const actionMeta: Record<string, {label: string; tone: string}> = {
                    'ar-order-pi-save': {label: '保存草稿', tone: 'is-gray'},
                    'ar-order-pi-submit': {label: '提交审核', tone: 'is-warn'},
                    'ar-order-pi-withdraw': {label: '撤回修改', tone: 'is-gray'},
                    'ar-order-pi-approve': {label: '审核通过', tone: 'is-safe'},
                    'ar-order-pi-reject': {label: '财务驳回', tone: 'is-danger'},
                    'ar-order-pi-register': {label: '登记生效', tone: 'is-safe'},
                    'ar-order-pi-events': {label: '补充备注/日期', tone: 'is-blue'},
                  };
                  return (
                    <div className="ar-step-card" style={{marginTop: 8}}>
                      <div style={{display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, marginBottom: 6}}>
                        <div className="ar-step-title" style={{marginBottom: 0}}>审核与操作记录（共 {historyRows.length} 条）</div>
                        {historyRows.length > 1 && (
                          <button type="button" className="text-link" style={{fontSize: 12, padding: 0}} onClick={() => setShowHistory(v => !v)}>
                            {showHistory ? '收起历史' : `展开全部（${historyRows.length} 条）`}
                          </button>
                        )}
                      </div>
                      <div style={{display: 'grid', gap: 6}}>
                        {visibleHistory.map((h: Row) => {
                          const meta = actionMeta[h.action] || {label: h.action || '操作', tone: 'is-gray'};
                          const reason = h.action === 'ar-order-pi-reject'
                            ? h.snapshot?.rejectReason
                            : h.action === 'ar-order-pi-events'
                              ? h.snapshot?.eventReason
                              : '';
                          const when = h.createdAt ? new Date(h.createdAt).toLocaleString('zh-CN', {hour12: false}) : '';
                          return (
                            <div key={h.id} style={{display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 10, padding: '6px 8px', borderRadius: 8, background: 'var(--bg-subtle, #f5f5f7)', fontSize: 12}}>
                              <div style={{display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 6}}>
                                <span className={`ar-badge ${meta.tone}`}>{meta.label}</span>
                                <b>{h.actor || '系统'}</b>
                                <span className="ar-preview-muted">V{h.version}</span>
                                {reason && <span style={{color: 'var(--text-2)'}}>· {reason}</span>}
                              </div>
                              <span className="ar-preview-muted" style={{whiteSpace: 'nowrap', fontSize: 11.5}}>{when}</span>
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  );
                })()}
              </>
            )}
            </div>
          </section>
        </div>
      )}

      {/* Customer Payment Claim Modal (客服提交水单) */}
      {reportPi && (
        <div className="doon-modal-backdrop" onClick={() => !busy && setReportPi(null)}>
          <section role="dialog" aria-modal="true" aria-label="提交客户水单报汇" className="doon-modal" style={{width: 'min(580px, 100%)'}} onClick={e => e.stopPropagation()}>
            <div className="doon-modal-head">
              <div className="doon-modal-title-group">
                <h2>提交客户水单 · {reportPi.piNo}</h2>
              </div>
              <button type="button" className="doon-modal-close" aria-label="关闭弹窗" disabled={busy} onClick={() => setReportPi(null)}>
                <X size={16} />
              </button>
            </div>
            <div className="doon-modal-body">
            <p className="ar-preview-muted" style={{marginTop: 0}}>{reportPi.customer} · 待收余额 <b>{fmtMoney(reportPi.balanceCents, reportPi.currency)}</b>（提交后保持待收，待 Ivy 银行确认后计入实收）</p>
            <div className="ar-form-grid-2" style={{marginTop: 10}}>
              <label><span>付款人</span><input value={claimPayer} onChange={e => setClaimPayer(e.target.value)} /></label>
              <label><span>汇出日期</span><input type="date" value={claimDate} onChange={e => setClaimDate(e.target.value)} /></label>
              <label><span>报汇金额（{reportPi.currency}）</span><input value={claimAmount} onChange={e => setClaimAmount(e.target.value)} /></label>
              <label><span>汇款参考号</span><input value={claimRef} onChange={e => setClaimRef(e.target.value)} placeholder="如 TT 流水号" /></label>
            </div>
            <div style={{marginTop: 10}}>
              <div className="ar-upload-label">客户银行水单（PDF / 图片）</div>
              {claimFile ? (
                <div className="ar-upload-picked">
                  <FileText size={16} />
                  <div className="ar-upload-picked-info">
                    <b title={claimFile.name}>{claimFile.name}</b>
                    <span>{fmtFileSize(claimFile.size)}</span>
                  </div>
                  <label className="ar-upload-replace">
                    更换
                    <input type="file" accept=".pdf,image/*" style={{display: 'none'}} onChange={e => { const f = e.target.files?.[0]; if (f) setClaimFile(f); }} />
                  </label>
                  <button type="button" className="ar-upload-clear" aria-label="移除水单" onClick={() => setClaimFile(null)}><X size={14} /></button>
                </div>
              ) : (
                <label
                  className={`ar-upload-dropzone${claimDragOver ? ' is-drag-over' : ''}`}
                  onDragOver={e => { e.preventDefault(); setClaimDragOver(true); }}
                  onDragLeave={() => setClaimDragOver(false)}
                  onDrop={e => {
                    e.preventDefault();
                    setClaimDragOver(false);
                    const f = e.dataTransfer.files?.[0];
                    if (f) setClaimFile(f);
                  }}
                >
                  <Upload size={18} />
                  <div>
                    <b>点击或拖拽上传客户汇款水单</b>
                    <span>支持 PDF、PNG、JPG，10 MB 以内；暂缺可在下方填说明</span>
                  </div>
                  <input type="file" accept=".pdf,image/*" style={{display: 'none'}} onChange={e => { const f = e.target.files?.[0]; if (f) setClaimFile(f); }} />
                </label>
              )}
            </div>
            {!claimFile && (
              <label style={{display: 'grid', gap: 4, marginTop: 8, fontSize: 12, fontWeight: 600, color: 'var(--text-2)'}}>
                <span>暂缺水单时的待补说明</span>
                <input value={claimMissingReason} onChange={e => setClaimMissingReason(e.target.value)} placeholder="例如：客户已邮件确认汇出，水单明日补传" />
              </label>
            )}
            <label style={{display: 'grid', gap: 4, marginTop: 8, fontSize: 12, fontWeight: 600, color: 'var(--text-2)'}}>
              <span>备注（选填）</span>
              <input value={claimNote} onChange={e => setClaimNote(e.target.value)} />
            </label>
            </div>
            <div className="doon-modal-foot">
              <Button variant="outline" disabled={busy} onClick={() => setReportPi(null)}>取消</Button>
              <Button disabled={busy} onClick={() => void submitCustomerClaim()}>{busy ? '提交中…' : '提交待 Ivy 查账'}</Button>
            </div>
          </section>
        </div>
      )}

      {/* Error Alert Modal (Centered & Dismissible) */}
      {actionError && (
        <div className="doon-modal-backdrop is-alert" onClick={() => setActionError('')}>
          <section role="alertdialog" aria-modal="true" aria-label="操作提示" className="doon-modal doon-alert-modal" onClick={e => e.stopPropagation()}>
            <div className="doon-modal-head">
              <div className="doon-modal-title-group">
                <span className="doon-alert-icon" aria-hidden="true"><AlertCircle size={16} /></span>
                <h2>操作未能完成</h2>
              </div>
              <button type="button" className="doon-modal-close" aria-label="关闭提示" onClick={() => setActionError('')}>
                <X size={16} />
              </button>
            </div>
            <div className="doon-modal-body">
              <p className="doon-alert-message">{actionError}</p>
            </div>
            <div className="doon-modal-foot">
              <Button size="sm" onClick={() => setActionError('')}>我知道了</Button>
            </div>
          </section>
        </div>
      )}
    </div>
  );
}
