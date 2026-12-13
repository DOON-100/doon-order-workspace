'use client';

import {lazy,Suspense,useEffect,useMemo,useRef,useState} from 'react';
import {useQuery,useQueryClient} from '@tanstack/react-query';
import {AlertCircle,ChevronDown,Download,FileText,Plus,RefreshCw,Search,Upload,X} from 'lucide-react';
import {Button} from '@/components/ui/button';
import {DropdownMenu,DropdownMenuContent,DropdownMenuItem,DropdownMenuTrigger} from '@/components/ui/dropdown-menu';
import {ExcelTable} from './excel-table';
import {useBusinessTeamScope} from './business-team-context';
import {request} from './ui';
import {notify} from './ui-feedback';
import {clientId} from '@/lib/client-id';
import type {WorkspaceNavigate} from '@/lib/handoff-navigation';
import {ArLedgerPanel} from './ar-ledger-panel';
import {ArLegacyPiFields} from './ar-legacy-pi-fields';
import {ArPiStatementsPanel} from './ar-pi-statements-panel';
import {ArDashboardBoard} from './ar-dashboard-board';
import {Checkbox} from '@/components/ui/checkbox';
import {ArOrderPiPaymentsPanel} from './ar-order-pi-payments-panel';
import {arPaymentMethodLabels} from '@/lib/ar-ledger-money';
import {MoneyInput} from './money-input';
import {ExchangeRateInput} from './exchange-rate-input';
import {ArSuggestInput} from './ar-suggest-input';
import {ServiceSearchSelect} from './service-search-select';
import {downloadCustomerStatementPdf} from './ar-statement-pdf-export';
import {LocalFilePickedCard,RemoteArFilePreviewDialog,renameFileToDocNumber,type RemoteArAttachmentRef} from './ar-file-preview';

type Row = Record<string, any>;
type ArTab = 'board' | 'pi' | 'ivy' | 'recon' | 'history-maintenance';
type AgingKey = 'all' | 'pending_start' | 'due_soon' | 'late_1_7' | 'late_8_30' | 'late_31';
const ArInvoiceLedgerPanel = lazy(() => import('./ar-invoice-ledger-panel').then(module => ({default:module.ArInvoiceLedgerPanel})));
const ArHistoryMaintenancePanel = lazy(() => import('./ar-history-maintenance-panel').then(module => ({default:module.ArHistoryMaintenancePanel})));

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

function extractPastedFile(cd: DataTransfer | null | undefined, prefix: string): File | null {
  if (!cd) return null;
  let raw: File | null = cd.files && cd.files.length > 0 ? cd.files[0] : null;
  if (!raw && cd.items) {
    for (const item of Array.from(cd.items)) {
      if (item.kind === 'file') {
        const f = item.getAsFile();
        if (f) { raw = f; break; }
      }
    }
  }
  if (!raw) return null;
  const orig = (raw.name || '').trim();
  if (!orig || orig === 'image.png' || orig === 'blob') {
    const ext = raw.type === 'application/pdf' ? 'pdf' : raw.type === 'image/jpeg' ? 'jpg' : raw.type === 'image/webp' ? 'webp' : 'png';
    const stamp = new Date().toISOString().replace(/[-:T]/g, '').slice(0, 14);
    return new File([raw], `${prefix}-${stamp}.${ext}`, {type: raw.type || 'image/png', lastModified: Date.now()});
  }
  return raw;
}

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

function fmtMoney(cents: unknown, currency = ''): string {
  if (typeof cents !== 'number' || !Number.isFinite(cents)) return '—';
  const num = (cents / 100).toLocaleString('zh-CN', {minimumFractionDigits: 2, maximumFractionDigits: 2});
  if (!currency) return num;
  const code = currency.toUpperCase();
  const sym = CURRENCY_SYMBOLS[code] || '';
  return sym ? `${code} ${sym}${num}` : `${code} ${num}`;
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
  onDirtyChange,
}: {
  data: any;
  onNavigate: WorkspaceNavigate;
  onDirtyChange?:(dirty:boolean)=>void;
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
  const statementsQuery = useQuery({
    queryKey: ['ar-pi-statements', data.me?.id, teamId, data.revision],
    queryFn: () => request('ar-pi-statements' + (teamId ? '?teamId=' + encodeURIComponent(teamId) : '')),
    retry: false,
  });

  const [tab, setTab] = useState<ArTab>(() => {
    if (typeof window !== 'undefined' && new URLSearchParams(window.location.search).get('tab') === 'history-maintenance') return 'history-maintenance';
    return isAdmin && !data.arModuleAccess?.readOnly ? 'ivy' : 'board';
  });
  useEffect(() => {
    const url = new URL(window.location.href);
    if (tab === 'history-maintenance') url.searchParams.set('tab', tab);
    else if (url.searchParams.get('tab') === 'history-maintenance') url.searchParams.delete('tab');
    if (url.href !== window.location.href) window.history.replaceState(window.history.state, '', url);
  }, [tab]);
  const [invoiceHistoryOpen, setInvoiceHistoryOpen] = useState(false);
  const [aging, setAging] = useState<AgingKey>('all');
  const [search, setSearch] = useState('');
  const [statementPiIds,setStatementPiIds]=useState<string[]>([]);
  const [statementCreateTick,setStatementCreateTick]=useState(0);
  const piTableRef=useRef<HTMLTableElement|null>(null);
  const [piFilterTick,setPiFilterTick]=useState(0);
  useEffect(()=>setStatementPiIds([]),[data.me?.id,data.arModuleAccess?.scopeKey,teamId]);
  useEffect(()=>{
    const tbl=piTableRef.current;
    if(!tbl||tab!=='pi')return;
    let frame=0;
    const obs=new MutationObserver(()=>{
      if(!frame)frame=window.requestAnimationFrame(()=>{frame=0;setPiFilterTick(t=>t+1);});
    });
    obs.observe(tbl,{attributes:true,subtree:true,attributeFilter:['class'],childList:true});
    return()=>{obs.disconnect();if(frame)window.cancelAnimationFrame(frame);};
  },[tab,piQuery.data]);
  const [piTypeFilter, setPiTypeFilter] = useState<'all' | 'prepayment' | 'receivable' | 'mixed' | 'unclassified'>('all');
  const [busy, setBusy] = useState(false);
  const [actionError, setActionError] = useState('');

  // Create / Edit Draft PI state
  const [showCreate, setShowCreate] = useState(false);
  const [editingDraft, setEditingDraft] = useState<{id: string; version: number; rejectReason?: string} | null>(null);
  const [draftType, setDraftType] = useState<'receivable' | 'prepayment'>('receivable');
  const [draftOrderId, setDraftOrderId] = useState('');
  const [draftPrepayId,setDraftPrepayId]=useState('');
  const [draftPiNo, setDraftPiNo] = useState('');
  const [draftFace, setDraftFace] = useState('');
  const [draftCurrency,setDraftCurrency]=useState('USD');
  const [draftIssueDate, setDraftIssueDate] = useState(today);
  const [draftSentDate, setDraftSentDate] = useState(today);
  const [draftTerm, setDraftTerm] = useState('cash');
  const [draftMethod, setDraftMethod] = useState('bank_transfer');
  const [draftRate,setDraftRate]=useState('');
  const [ivyRate,setIvyRate]=useState(''),[ivyMethod,setIvyMethod]=useState(''),[ivyGross,setIvyGross]=useState(''),[ivyFee,setIvyFee]=useState(''),[ivyBearer,setIvyBearer]=useState('unknown');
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
  const [ivyMode, setIvyMode] = useState<'statement' | 'claim'>('statement');
  const [ivyQueueFilter, setIvyQueueFilter] = useState<'all' | 'pending' | 'waiting' | 'done'>('all');
  const [selectedStatementId, setSelectedStatementId] = useState('');
  const [stmtAllocDraft, setStmtAllocDraft] = useState<Record<string, string>>({});
  const [selectedClaimId, setSelectedClaimId] = useState('');
  const [allocationReceiptId,setAllocationReceiptId]=useState('');
  const [showBankReceipts,setShowBankReceipts]=useState(false);
  const [remotePreview, setRemotePreview] = useState<RemoteArAttachmentRef | null>(null);
  const [downloadingStmtId, setDownloadingStmtId] = useState('');
  const scopeKey = JSON.stringify([data.me?.id, data.arModuleAccess?.scopeKey, teamId]);
  useEffect(()=>{setAllocationReceiptId('');setShowBankReceipts(false);setRemotePreview(null);},[scopeKey]);
  const [ivyDate, setIvyDate] = useState(today);
  const [ivyNetAmount, setIvyNetAmount] = useState('');
  const [ivyBankRef, setIvyBankRef] = useState('');
  const [ivyAccount, setIvyAccount] = useState('');
  const [ivyCustomAccount, setIvyCustomAccount] = useState(false);
  const [ivyDiffReason, setIvyDiffReason] = useState('');
  const [ivyBankFile, setIvyBankFile] = useState<File | null>(null);
  const [showPiAllocDetail, setShowPiAllocDetail] = useState(false);
  const [openStatementReq, setOpenStatementReq] = useState<{id: string; tick: number; focusUpload?: boolean; editMode?: boolean} | null>(null);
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
  const customerProofs: Row[] = payQuery.data?.customerProofs || [];
  const receipts: Row[] = payQuery.data?.receipts || [];
  const statements: Row[] = statementsQuery.data?.items || [];
  const canConfirm = Boolean(payQuery.data?.canConfirm);

  const customerProofMap = useMemo(() => {
    const map = new Map<string, Row>();
    for (const p of customerProofs) {
      if (p?.id) map.set(p.id, p);
    }
    return map;
  }, [customerProofs]);

  const statementCards: Row[] = useMemo(() => {
    const piMap = new Map(items.map(p => [p.id, p]));
    return statements
      .filter(st => st.status !== 'cancelled')
      .map(st => {
        const liveLines = (st.lines || []).map((l: Row) => {
          const livePi = piMap.get(l.piId) || null;
          return {
            ...l,
            livePi,
            liveBalanceCents: livePi ? livePi.balanceCents : l.balanceCents,
            liveStatus: livePi?.status || '',
            liveVersion: livePi?.version || l.piVersion,
          };
        });
        const openBalanceCents = liveLines.reduce((sum: number, l: Row) => sum + Math.max(0, Number(l.liveBalanceCents) || 0), 0);
        return {
          ...st,
          liveLines,
          openBalanceCents,
          isSettled: liveLines.length > 0 && openBalanceCents <= 0,
        };
      })
      .sort((a, b) => {
        const rank = (x: Row) => (x.isSettled ? 3 : x.status === 'pending_review' ? 0 : x.status === 'approved' ? 1 : 2);
        return rank(a) - rank(b);
      });
  }, [statements, items]);

  const openStatements = useMemo(() => statementCards.filter(s => !s.isSettled), [statementCards]);
  const pendingStatementCount = useMemo(() => statementCards.filter(s => s.status === 'pending_review' && !s.isSettled).length, [statementCards]);

  const visibleClaims = useMemo(() => claims.filter(c => c.status !== 'withdrawn'), [claims]);
  const pendingClaims = useMemo(() => visibleClaims.filter(c => ['submitted', 'exception'].includes(c.status)), [visibleClaims]);
  const pendingVerifyCount = pendingStatementCount + pendingClaims.length;

  const activeClaimByPiId = useMemo(() => {
    const map = new Map<string, Row>();
    for (const c of pendingClaims) {
      for (const pid of c.piIds || []) {
        if (pid && !map.has(pid)) map.set(pid, c);
      }
    }
    return map;
  }, [pendingClaims]);

  const ivyQueueItems = useMemo(() => {
    const list: Array<{
      key: string;
      kind: 'statement' | 'claim';
      bucket: 'pending' | 'waiting' | 'done';
      sortRank: number;
      sortTime: string;
      item: Row;
    }> = [];
    for (const st of statementCards) {
      const bucket = st.isSettled ? 'done' : st.status === 'pending_review' ? 'pending' : 'waiting';
      const sortRank = bucket === 'pending' ? 0 : bucket === 'waiting' ? 2 : 3;
      list.push({
        key: `statement:${st.id}`,
        kind: 'statement',
        bucket,
        sortRank,
        sortTime: String(st.updatedAt || st.createdAt || ''),
        item: st,
      });
    }
    for (const c of visibleClaims) {
      const bucket = c.status === 'matched' ? 'done' : 'pending';
      const sortRank = c.status === 'submitted' ? 0 : c.status === 'exception' ? 1 : 3;
      list.push({
        key: `claim:${c.id}`,
        kind: 'claim',
        bucket,
        sortRank,
        sortTime: String(c.createdAt || ''),
        item: c,
      });
    }
    return list.sort((a, b) => a.sortRank - b.sortRank || b.sortTime.localeCompare(a.sortTime));
  }, [statementCards, visibleClaims]);

  const filteredIvyQueue = useMemo(
    () => (ivyQueueFilter === 'all' ? ivyQueueItems : ivyQueueItems.filter(q => q.bucket === ivyQueueFilter)),
    [ivyQueueItems, ivyQueueFilter],
  );

  const activeStatement = statementCards.find(s => s.id === selectedStatementId) || openStatements[0] || statementCards[0] || null;
  const activeClaim = visibleClaims.find(c => c.id === selectedClaimId) || pendingClaims[0] || visibleClaims[0] || null;
  const activeReceipt=receipts.find(r=>r.id===activeClaim?.receiptId);
  const activeAllocations:Row[]=(payQuery.data?.allocations||[]).filter((a:Row)=>a.receiptId===activeReceipt?.id&&a.remainingCents>0);

  // Auto-select first available queue entry if current mode has no matching item
  useEffect(() => {
    if (!filteredIvyQueue.length) return;
    const currentExists =
      ivyMode === 'statement'
        ? Boolean(activeStatement && filteredIvyQueue.some(q => q.kind === 'statement' && q.item.id === activeStatement.id))
        : Boolean(activeClaim && filteredIvyQueue.some(q => q.kind === 'claim' && q.item.id === activeClaim.id));
    if (!currentExists) {
      const first = filteredIvyQueue[0];
      setIvyMode(first.kind);
      if (first.kind === 'statement') setSelectedStatementId(first.item.id);
      else setSelectedClaimId(first.item.id);
    }
  }, [filteredIvyQueue, ivyMode, activeStatement?.id, activeClaim?.id]);

  const ivyAccountOptions = useMemo(() => {
    const entity = activeClaim?.receivingEntity || '';
    const set = new Set<string>();
    for (const acc of activeClaim?.bankPrefill?.accounts || activeClaim?.bankAccountPrefill?.accounts || []) if (acc) set.add(String(acc).trim());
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
    if (ivyMode !== 'claim' || !activeClaim) return;
    setIvyNetAmount(activeClaim.amountCents ? (activeClaim.amountCents / 100).toFixed(2) : '');
    setIvyBankRef(activeClaim.reference || '');
    const preferred =
      activeClaim.bankPrefill?.account ||
      activeClaim.bankPrefill?.accounts?.[0] ||
      activeClaim.bankAccountPrefill?.account ||
      activeClaim.bankAccountPrefill?.accounts?.[0] ||
      activeClaim.receivingAccount ||
      ivyAccountOptions[0] ||
      '';
    setIvyAccount(preferred);
    setIvyCustomAccount(false);
    setIvyDiffReason('');
    setShowExceptionBox(false);
    setIvyExceptionReason('');
    setIvyBankFile(null);
    setIvyRate('');setIvyMethod('');setIvyGross('');setIvyFee('');setIvyBearer('unknown');
  }, [ivyMode, activeClaim?.id, ivyAccountOptions]);

  useEffect(() => {
    if (ivyMode !== 'statement' || !activeStatement) return;
    const nextAlloc: Record<string, string> = {};
    let defaultNet = 0;
    for (const l of activeStatement.liveLines || []) {
      const cap = Math.min(Number(l.requestedCents) || 0, Math.max(0, Number(l.liveBalanceCents) || 0));
      if (l.liveStatus === 'registered' && cap > 0) {
        nextAlloc[l.piId] = (cap / 100).toFixed(2);
        defaultNet += cap;
      } else {
        nextAlloc[l.piId] = '';
      }
    }
    setStmtAllocDraft(nextAlloc);
    const totalToShow = defaultNet > 0 ? defaultNet : Number(activeStatement.openBalanceCents || activeStatement.totalCents || 0);
    setIvyNetAmount(totalToShow > 0 ? (totalToShow / 100).toFixed(2) : '');
    setIvyBankRef('');
    const bankHint = activeStatement.bank?.accountNumber || activeStatement.bank?.bankName || '';
    setIvyAccount(bankHint);
    setIvyDiffReason('');
    setIvyBankFile(null);
    setIvyRate('');setIvyMethod('');setIvyGross('');setIvyFee('');setIvyBearer('unknown');
  }, [ivyMode, activeStatement?.id]);

  async function refreshAll() {
    await Promise.all([
      client.invalidateQueries({queryKey: ['ar-order-pi-workspace']}),
      client.invalidateQueries({queryKey: ['ar-order-pi-payments-workspace']}),
      client.invalidateQueries({queryKey: ['ar-pi-statements']}),
      client.invalidateQueries({queryKey: ['workspace']}),
    ]);
  }

  // Aggregate totals by currency (SOP 08)
  const currencySummary = useMemo(() => {
    const map = new Map<string, {currency: string; receivable: number; received: number; balance: number; overdue: number}>();
    for (const r of items) {
      if (r.status !== 'registered') continue;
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

  const openItems = useMemo(() => items.filter(r => r.status === 'registered' && r.balanceCents > 0), [items]);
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
      if (aging !== 'all') {
        if (r.status === 'cancelled' || !(r.balanceCents > 0)) return false;
        if (agingOf(r, today) !== aging) return false;
      }
      if (!q) return true;
      return [r.piNo, r.customer, r.customerCode, r.kingdeeOrderNo, r.poNo, r.teamName].join(' ').toLowerCase().includes(q);
    });
  }, [items, piTypeFilter, aging, search, today]);

  const piStatementMap = useMemo(() => {
    const map = new Map<string, Row>();
    for (const st of statementCards) {
      for (const l of st.liveLines || []) {
        if (l.piId && !map.has(l.piId)) map.set(l.piId, st);
      }
    }
    return map;
  }, [statementCards]);

  const groupedPiRows = useMemo(() => {
    const byStmt = new Map<string, Row[]>();
    const ungrouped: Row[] = [];
    for (const r of piRows) {
      const st = piStatementMap.get(r.id);
      if (st) {
        const list = byStmt.get(st.id) || [];
        list.push(r);
        byStmt.set(st.id, list);
      } else {
        ungrouped.push(r);
      }
    }
    const ordered: Array<{row: Row; statement: Row | null; isFirst: boolean; isLast: boolean; groupIndex: number; groupSize: number}> = [];
    for (const st of statementCards) {
      const list = byStmt.get(st.id);
      if (!list?.length) continue;
      list.forEach((row, idx) => {
        ordered.push({row, statement: st, isFirst: idx === 0, isLast: idx === list.length - 1, groupIndex: idx, groupSize: list.length});
      });
    }
    for (const row of ungrouped) {
      ordered.push({row, statement: null, isFirst: true, isLast: true, groupIndex: 0, groupSize: 1});
    }
    return ordered;
  }, [piRows, piStatementMap, statementCards]);

  const boardTopCustomers = useMemo(() => {
    const map = new Map<string, {key: string; code: string; name: string; currency: string; balanceCents: number; overdueCents: number; count: number; overdueCount: number}>();
    for (const r of openItems) {
      const key = `${r.customerId || r.customer}|${r.currency}`;
      const row = map.get(key) || {
        key,
        code: r.customerCode || '',
        name: r.customer || '未标注客户',
        currency: r.currency || 'USD',
        balanceCents: 0,
        overdueCents: 0,
        count: 0,
        overdueCount: 0,
      };
      row.balanceCents += r.balanceCents || 0;
      row.count += 1;
      if (overdueDaysOf(r.dueDate, today) > 0) {
        row.overdueCents += r.balanceCents || 0;
        row.overdueCount += 1;
      }
      map.set(key, row);
    }
    return [...map.values()].sort((a, b) => b.balanceCents - a.balanceCents).slice(0, 8);
  }, [openItems, today]);

  const agingBuckets = useMemo(() => {
    const defs: Array<{key: AgingKey; label: string; color: string}> = [
      {key: 'late_31', label: '逾期 31 天+', color: '#D70015'},
      {key: 'late_8_30', label: '逾期 8–30 天', color: '#E85D04'},
      {key: 'late_1_7', label: '逾期 1–7 天', color: '#D97706'},
      {key: 'due_soon', label: '7 天内安全期', color: '#16A34A'},
      {key: 'pending_start', label: '待起算 / 补出货日', color: '#86868B'},
    ];
    return defs.map(d => {
      const matched = openItems.filter(r => agingOf(r, today) === d.key);
      const primaryCurrency = currencySummary[0]?.currency || 'USD';
      const primaryCents = matched.filter(r => r.currency === primaryCurrency).reduce((s, r) => s + (r.balanceCents || 0), 0);
      return {...d, count: matched.length, primaryCents, primaryCurrency};
    });
  }, [openItems, today, currencySummary]);

  const statementBoardStats = useMemo(() => {
    const draft = statementCards.filter(s => !s.isSettled && s.status === 'draft');
    const pending = statementCards.filter(s => !s.isSettled && s.status === 'pending_review');
    const settled = statementCards.filter(s => s.isSettled || s.status === 'approved');
    return {draft, pending, settled};
  }, [statementCards]);

  function drillToPiLedger(opts: {agingKey?: AgingKey; query?: string}) {
    if (opts.agingKey !== undefined) setAging(opts.agingKey);
    if (opts.query !== undefined) setSearch(opts.query);
    setTab('pi');
  }

  const reconRows = useMemo(() => {
    const map = new Map<string, {customer: string; entity: string; currency: string; receivable: number; received: number; balance: number; pendingClaims: number; count: number}>();
    for (const r of items) {
      if (r.status !== 'registered') continue;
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
  const selectedPrepayment=items.find(r=>r.id===draftPrepayId&&selectedOrder?.prepaymentPiIds?.includes(r.id));
  const selectedTeam = useMemo(() => teams.find(t=>t.id===(selectedOrder?.sourceTeamId||selectedPrepayment?.teamId||selectedOrder?.prepaymentPrefill?.teamId)&&t.customerIds?.includes(selectedCustomer?.id))||teams.find(t => t.customerIds?.includes(selectedCustomer?.id)) || teams[0] || null, [teams, selectedCustomer,selectedOrder,selectedPrepayment]);
  const selectedTermObj = useMemo(() => terms.find(t => t.id === draftTerm) || terms[0] || null, [terms, draftTerm]);
  const matchingDeposits = useMemo(() => {
    if (draftType !== 'receivable' || !selectedOrder||selectedOrder.prepaymentMatchConflict&&!selectedPrepayment) return [];
    return items.filter(r => r.piType === 'prepayment' && r.status === 'registered' && selectedOrder.prepaymentPiIds?.includes(r.id)&&(!draftPrepayId||r.id===draftPrepayId)&&r.customerId===selectedOrder.customerId&&r.teamId===selectedTeam?.id&&r.currency===draftCurrency&&r.receivingEntity===draftSeller&&r.seller===draftSeller&&r.remainingDepositCents > 0);
  }, [draftType, selectedOrder,selectedTeam,selectedPrepayment,draftPrepayId, items,draftCurrency,draftSeller]);
  const depositAvailableTotalCents = matchingDeposits.reduce((s, r) => s + (r.remainingDepositCents || 0), 0);
  const faceCents = Math.round((Number(draftFace) || 0) * 100);
  const depositCoverLines=useMemo(()=>{let left=Math.max(0,faceCents);return matchingDeposits.map(r=>{const amountCents=Math.min(left,r.remainingDepositCents||0);left-=amountCents;return {piId:r.id,amountCents};}).filter(r=>r.amountCents>0);},[matchingDeposits,faceCents]);
  const depositTotalCents=depositCoverLines.reduce((n,r)=>n+r.amountCents,0);
  useEffect(()=>{if(!showCreate||editingDraft||draftType!=='receivable')return;const p=selectedOrder?.prepaymentPrefill;if(!p)return;setDraftCurrency(p.currency);setDraftSeller(p.receivingEntity);setDraftAccount(p.receivingAccount);setDraftRate(p.currency==='CNY'?'1':'');if(p.basis)setDraftBasis(p.basis);if(p.termCode)setDraftTerm(p.termCode);},[showCreate,editingDraft?.id,draftType,selectedOrder?.id,selectedOrder?.kind]);
  const netNewCents = Math.max(0, faceCents - (draftType === 'receivable' ? depositTotalCents : 0));

  const ivyDiff = activeClaim ? Math.round((Number(ivyNetAmount || 0) * 100) - (activeClaim.amountCents || 0)) : 0;

  function openNewPi() {
    setDraftPrepayId('');setDraftAccount('');setDraftSeller('doon_hk');
    setDraftCurrency(selectedOrder?.currency||'USD');
    setEditingDraft(null);
    setDraftType('receivable');
    setDraftPiNo('');
    setDraftFace('');
    setDraftIssueDate(today);
    setDraftSentDate(today);
    setDraftNote('');
    setDraftRate('');setDraftMethod('bank_transfer');
    setPdfFile(null);
    setSheetPreview(null);
    if (pdfPreviewUrl) { URL.revokeObjectURL(pdfPreviewUrl); setPdfPreviewUrl(''); }
    setActionError('');
    setTab('pi');
    setShowCreate(true);
  }

  function openEditDraft(r: Row) {
    setDraftPrepayId(r.covers?.length===1?r.covers[0].piId:'');
    setDraftCurrency(r.currency||'USD');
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
    setDraftMethod(r.paymentMethod||'');setDraftRate(r.exchangeRate||'');
    setDraftNote(r.note || '');
    setPdfFile(null);
    setSheetPreview(null);
    if (pdfPreviewUrl) { URL.revokeObjectURL(pdfPreviewUrl); setPdfPreviewUrl(''); }
    setActionError('');
    setTab('pi');
    setShowCreate(true);
  }

  async function openPiDetail(r: Row) {
    if (r.status === 'draft' && canWrite && r.sourceKind !== 'legacy_workbook') {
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
      const currency = draftCurrency;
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
        faceAmount: draftFace.trim(),
        seller: draftSeller,
        receivingEntity: draftSeller,
        receivingAccount: draftAccount.trim(),
        exchangeRate:draftRate.trim(),paymentMethod:draftMethod,
        termCode: selectedTermObj?.id || 'cash',
        termVersion: selectedTermObj?.version || 1,
        basis: `${draftBasis.trim()}${draftMethod ? `（付款方式：${arPaymentMethodLabels[draftMethod]}）` : ''}`,
        batchReference: '',
        sentDate: draftSentDate,
        shipmentDate: '',
        completedDate: '',
        plannedShipmentDate: '',
        fixedDueDate: '',
        note: draftNote.trim(),
        covers: draftType === 'receivable'
          ? depositCoverLines.map(d => ({piId: d.piId, amount: (d.amountCents / 100).toFixed(2)}))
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

  async function quickDownloadStatement(st: Row) {
    if (!st?.id || downloadingStmtId) return;
    setDownloadingStmtId(st.id);
    setActionError('');
    try {
      await downloadCustomerStatementPdf(st.id, teamId, st);
      notify.success(`已下载 ${st.number}.pdf`);
    } catch (e) {
      setActionError((e as Error).message || '下载 Statement 失败');
    } finally {
      setDownloadingStmtId('');
    }
  }

  function jumpToIvyForStatement(statementId: string) {
    setIvyMode('statement');
    setSelectedStatementId(statementId);
    setShowPiAllocDetail(false);
    setShowBankReceipts(false);
    setIvyQueueFilter('all');
    setTab('ivy');
  }

  function jumpToIvyForClaim(claimId: string) {
    setIvyMode('claim');
    setSelectedClaimId(claimId);
    setShowBankReceipts(false);
    setIvyQueueFilter('all');
    setTab('ivy');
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

  async function ivyConfirmStatement(allocateNow: boolean) {
    if (!activeStatement) return;
    if (!ivyAccount.trim()) { setActionError('请填写收款银行账户。'); return; }
    if (!ivyBankRef.trim()) { setActionError('请填写银行流水号。'); return; }
    const netCents = Math.round((Number(ivyNetAmount) || 0) * 100);
    if (!Number.isSafeInteger(netCents) || netCents <= 0) { setActionError('请填写大于 0 的实际净入账金额。'); return; }
    if (!ivyBankFile) { setActionError('请上传度昂银行收款水单原件（PDF 或图片）。'); return; }

    const allocLines: Array<{piId: string; piVersion: number; expectedBalanceCents: number; amount: string}> = [];
    let allocSumCents = 0;
    if (allocateNow) {
      for (const l of activeStatement.liveLines || []) {
        const raw = (stmtAllocDraft[l.piId] || '').trim();
        if (!raw) continue;
        const cents = Math.round(Number(raw) * 100);
        if (!Number.isSafeInteger(cents) || cents <= 0) { setActionError(`PI ${l.piNo} 的核销金额无效，请填写大于 0 的数字或留空。`); return; }
        if (!l.livePi || l.liveStatus !== 'registered') { setActionError(`PI ${l.piNo} 尚未审核生效，不能直接核销；请先审核该 PI，或留空后仅确认银行到账。`); return; }
        if (cents > l.liveBalanceCents) { setActionError(`PI ${l.piNo} 本次核销金额超过当前待收余额（${fmtMoney(l.liveBalanceCents, activeStatement.currency)}）。`); return; }
        allocSumCents += cents;
        allocLines.push({
          piId: l.piId,
          piVersion: l.liveVersion,
          expectedBalanceCents: l.liveBalanceCents,
          amount: (cents / 100).toFixed(2),
        });
      }
      if (!allocLines.length) { setActionError('请至少为一张已生效 PI 填写本次核销金额，或点击「仅确认银行到账」。'); return; }
      if (allocSumCents > netCents) { setActionError(`本次分摊合计（${fmtMoney(allocSumCents, activeStatement.currency)}）不能超过银行实际净入账（${fmtMoney(netCents, activeStatement.currency)}）。`); return; }
    }

    setBusy(true);
    setActionError('');
    let savedReceipt: Row | null = null;
    try {
      const form = new FormData();
      form.append('token', clientId());
      form.append('receivingEntity', activeStatement.receivingEntity);
      form.append('file', ivyBankFile);
      const proofRes = await request('ar-order-pi-bank-proof', form);
      const proof = proofRes.item;
      const confirmed = await request('ar-order-pi-receipt-confirm', {
        token: clientId(),
        customerId: activeStatement.customerId || '',
        receivingEntity: activeStatement.receivingEntity,
        account: ivyAccount.trim(),
        reference: ivyBankRef.trim(),
        payer: activeStatement.customerName || '客户',
        date: ivyDate,
        currency: activeStatement.currency,
        amount: (netCents / 100).toFixed(2),
        exchangeRate: ivyRate.trim(),
        paymentMethod: ivyMethod,
        grossAmount: ivyGross.trim(),
        feeAmount: ivyFee.trim(),
        feeBearer: ivyBearer,
        proofKind: 'ar_order_pi_bank_proof',
        proofId: proof.id,
        proofHash: proof.hash,
        sourceKind: 'manual',
        sourceId: '',
        sourceVersion: 0,
        sourceLineIndex: 0,
        claimVersions: {},
        differenceReason: ivyDiffReason.trim(),
        note: `按 Statement ${activeStatement.number} 确认银行到账`,
        bankChecked: true,
      });
      const receipt = confirmed.item;
      savedReceipt = receipt;
      if (allocateNow && receipt?.id && allocLines.length > 0) {
        await request('ar-order-pi-allocate', {
          token: clientId(),
          receiptId: receipt.id,
          receiptVersion: receipt.version,
          expectedAvailableCents: receipt.amountCents,
          lines: allocLines,
          reason: `按 Statement ${activeStatement.number} 合并核销 ${allocLines.length} 张 PI${ivyDiffReason.trim() ? '（' + ivyDiffReason.trim() + '）' : ''}`,
        });
      }
      await refreshAll().catch(() => notify.warning('到账结果已保存，列表刷新失败，请刷新资料，无需重复确认。'));
      setIvyBankFile(null);
      setIvyBankRef('');
      notify.success(allocateNow ? `已确认银行到账并按 ${activeStatement.number} 完成 ${allocLines.length} 张 PI 核销` : `已按 ${activeStatement.number} 确认银行到账`);
    } catch (e) {
      if (savedReceipt) {
        setIvyBankFile(null);
        await refreshAll().catch(() => {});
        setAllocationReceiptId(savedReceipt.id);
        setActionError('银行已确认到账，但 PI 分摊未完成：' + (e as Error).message + '。无需再次确认到账，可直接在「银行到账／待分配」继续分配。');
      } else {
        setActionError((e as Error).message || '确认到账失败');
      }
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
    let savedReceipt:Row|null=null,allocationDone=false;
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
        amount: ivyNetAmount.trim(),
        exchangeRate:ivyRate.trim(),paymentMethod:ivyMethod,grossAmount:ivyGross.trim(),feeAmount:ivyFee.trim(),feeBearer:ivyBearer,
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
      const receipt = confirmed.item;savedReceipt=receipt;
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
          allocationDone=true;
        }
      }
      await refreshAll().catch(()=>notify.warning('到账结果已保存，列表刷新失败，请刷新资料，无需重复确认。'));
      setIvyBankFile(null);
      if(allocateNow&&!allocationDone&&receipt?.id)setAllocationReceiptId(receipt.id);
      notify.success(allocationDone?'已确认到账并完成 PI 分配':allocateNow?'已确认到账，请核对 PI 分配':'已确认银行到账');
    } catch (e) {
      if(savedReceipt){setIvyBankFile(null);await refreshAll().catch(()=>{});setAllocationReceiptId(savedReceipt.id);setActionError('银行已确认到账，请核对 PI 分配结果：'+(e as Error).message+'。无需再次确认到账。');}else setActionError((e as Error).message || '确认到账失败');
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
    const onPaste = (e: ClipboardEvent) => {
      if (busy) return;
      const isReportOpen = Boolean(reportPi);
      const isDetailSuppOpen = Boolean(detailPi && detailPi.status === 'registered' && canWrite);
      const isIvyBankOpen = tab === 'ivy' && canConfirm && !showBankReceipts && !isReportOpen && !detailPi;
      if (!isReportOpen && !isDetailSuppOpen && !isIvyBankOpen) return;
      const pasted = extractPastedFile(e.clipboardData, isReportOpen ? 'customer-slip' : isDetailSuppOpen ? 'pi-doc' : 'bank-slip');
      if (!pasted) return;
      const okType = pasted.type.startsWith('image/') || pasted.type === 'application/pdf' || /\.(pdf|png|jpe?g|webp|gif|bmp)$/i.test(pasted.name) || (isDetailSuppOpen && /\.xlsx?$/i.test(pasted.name));
      if (!okType) return;
      if (pasted.size > 10 * 1024 * 1024) {
        setActionError('粘贴的文件超过 10 MB 限制，请压缩后再上传。');
        return;
      }
      e.preventDefault();
      if (isReportOpen) {
        const renamed = renameFileToDocNumber(pasted, `${reportPi?.piNo || 'PI'}-客水单`);
        setClaimFile(renamed);
        notify.success(`已粘贴客户水单：${renamed.name}`);
      } else if (isDetailSuppOpen) {
        setSuppFile(pasted);
        notify.success(`已粘贴补充资料：${pasted.name}`);
      } else if (isIvyBankOpen) {
        const targetNo = ivyMode === 'statement' ? activeStatement?.number : activeClaim?.piNumbers?.[0] || activeClaim?.reference;
        const renamed = renameFileToDocNumber(pasted, targetNo);
        setIvyBankFile(renamed);
        notify.success(`已粘贴银行收款水单：${renamed.name}`);
      }
    };
    window.addEventListener('paste', onPaste);
    return () => window.removeEventListener('paste', onPaste);
  }, [busy, tab, canConfirm, showBankReceipts, reportPi, detailPi, canWrite, ivyMode, activeStatement?.number, activeClaim?.piNumbers, activeClaim?.reference]);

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

  if (tab !== 'history-maintenance' && piQuery.isPending && !piQuery.data) {
    return <div className="workspace-loading-state" role="status" aria-label="正在加载"><span className="workspace-spinner" /></div>;
  }

  return (
    <div className="ar-preview-shell">
      <div className="ar-preview-nav">
        <div className="ar-preview-tabs" role="tablist">
          <button type="button" className={`ar-preview-tab${tab === 'board' ? ' is-active' : ''}`} onClick={() => setTab('board')}>
            应收看板与催收
          </button>
          <button type="button" className={`ar-preview-tab${tab === 'pi' ? ' is-active' : ''}`} onClick={() => setTab('pi')}>
            PI 台账与开单
          </button>
          <button type="button" className={`ar-preview-tab${tab === 'ivy' ? ' is-active' : ''}`} onClick={() => setTab('ivy')}>
            收款查账与核销 <em className={pendingVerifyCount ? 'is-hot' : ''}>{pendingVerifyCount}</em>
          </button>
          <button type="button" className={`ar-preview-tab${tab === 'recon' ? ' is-active' : ''}`} onClick={() => setTab('recon')}>
            客户对账与核销
          </button>
          <button type="button" className={`ar-preview-tab${tab === 'history-maintenance' ? ' is-active' : ''}`} aria-pressed={tab === 'history-maintenance'} aria-controls="ar-history-maintenance" onClick={() => setTab('history-maintenance')}>
            历史应收维护
          </button>
        </div>

        {tab !== 'history-maintenance' && <div className="ar-preview-nav-right">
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
        </div>}
      </div>

      {/* TAB: 应收看板与催收（全站统一 PMC 可拖拽/可调大小看板风格） */}
      {tab === 'board' && (
        <ArDashboardBoard
          userId={data.me?.id || ''}
          today={today}
          items={items}
          openItems={openItems}
          statements={statementCards}
          receiptsCount={receipts.length}
          onDrillToPi={drillToPiLedger}
          onGoToIvy={() => setTab('ivy')}
        />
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
                        <ServiceSearchSelect aria-label="PI 关联订单" value={draftOrderId} onChange={e => {setDraftOrderId(e.target.value);setDraftPrepayId('');const order=orders.find(o=>`${o.kind}:${o.id}`===e.target.value);setDraftCurrency(order?.currency||'USD');setDraftRate('');}}>
                          {orders.map(o => (
                            <option key={`${o.kind}:${o.id}`} value={`${o.kind}:${o.id}`}>
                              {o.orderNo} · {o.label}{o.currency ? ` · ${o.currency}` : ''}
                            </option>
                          ))}
                          {!orders.length && <option value="">当前工作组暂无可选订单</option>}
                        </ServiceSearchSelect>
                      </label>
                    </div>
                    {selectedOrder?.prepaymentMatchConflict&&draftType==='receivable'&&<label><span>关联预收PI（资料不同，请选择）</span><ServiceSearchSelect aria-label="关联预收PI" value={draftPrepayId} onChange={e=>{setDraftPrepayId(e.target.value);const p=items.find(r=>r.id===e.target.value);if(p){setDraftCurrency(p.currency);setDraftSeller(p.receivingEntity);setDraftAccount(p.receivingAccount||'');setDraftRate(p.currency==='CNY'?'1':'');}}}><option value="">请选择预收PI</option>{items.filter(r=>selectedOrder.prepaymentPiIds.includes(r.id)).map(p=><option key={p.id} value={p.id}>{p.piNo} · {p.currency} · {ENTITY_MAP[p.receivingEntity]} · {p.receivingAccount||'账户待补'}</option>)}</ServiceSearchSelect></label>}<div className="ar-auto-strip">
                      <b>已自动带入：</b>
                      <span>客户：{selectedCustomer ? `${selectedCustomer.customerCode || ''} ${selectedCustomer.customer}` : '待匹配'}</span>
                      <span>业务组：{selectedTeam?.name || '待匹配'}</span>
                      <span>币种：{draftCurrency}</span>
                      <span>收款主体：{ENTITY_MAP[draftSeller]}</span>{selectedOrder?.prepaymentPrefill&&draftType==='receivable'&&<span>已关联预收PI：{selectedOrder.prepaymentPrefill.piNumbers.join('、')}</span>}{selectedOrder?.prepaymentMatchConflict&&<span>同订单预收PI资料不一致，请核对币种、主体及账户后选用。</span>}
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
                          <ArSuggestInput field="account" scopeKey={JSON.stringify([data.me.id,data.arModuleAccess?.scopeKey])} customerId={selectedCustomer?.id||''} label="PI 收款账户" value={draftAccount} onChange={e=>setDraftAccount(e.target.value)}/>
                        </label>
                      </div>
                    )}
                  </div>

                  <div className="ar-step-card">
                    <div className="ar-step-title">票面金额与订金抵扣</div>
                    <div className="ar-form-grid-3">
                      <label><span>PI 编号</span><input value={draftPiNo} onChange={e => setDraftPiNo(e.target.value)} placeholder="例如 PI-2612-001" /></label>
                      <label><span>币种</span><ServiceSearchSelect aria-label="PI 币种" required value={draftCurrency} onChange={e=>{setDraftCurrency(e.target.value);setDraftRate(e.target.value==='CNY'?'1':'');}}>{(piQuery.data?.currencies||['USD','CNY','HKD','EUR','GBP','JPY','AUD','CAD']).map((c:string)=><option key={c} value={c}>{c} · {({USD:'美元',CNY:'人民币',HKD:'港币',EUR:'欧元',GBP:'英镑',JPY:'日元',AUD:'澳元',CAD:'加元'} as Row)[c]}</option>)}</ServiceSearchSelect></label><label><span>PI 票面总额（{draftCurrency}）</span><MoneyInput aria-label="PI 票面金额" currency={draftCurrency} value={draftFace} onChange={e => setDraftFace(e.target.value)} placeholder="0.00" /></label>
                      <label><span>开立日期</span><input type="date" value={draftIssueDate} onChange={e => setDraftIssueDate(e.target.value)} /></label>
                    </div>
                    <div className="ar-formula-bar">
                      <span>
                        {draftType === 'receivable'
                          ? matchingDeposits.length
                            ? `自动带出同单可抵扣订金 ${matchingDeposits.length} 笔（${fmtMoney(depositAvailableTotalCents)}）`
                            : '同单暂无可抵扣已登记预收订金 PI'
                          : '预收款 PI 直接按票面金额建立独立订金应收'}
                      </span>
                      <span>
                        算式：{fmtMoney(faceCents)} − {fmtMoney(draftType === 'receivable' ? depositTotalCents : 0)} = <strong>本次新增应收 {fmtMoney(netNewCents, draftCurrency)}</strong>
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
                        <ServiceSearchSelect aria-label="PI 付款方式" value={draftMethod} onChange={e => setDraftMethod(e.target.value)}>
                          <option value="">未知／待核对</option>
                          {Object.entries(arPaymentMethodLabels).map(([k,v])=><option key={k} value={k}>{v}</option>)}
                        </ServiceSearchSelect>
                      </label>
                      <label>
                        <span>发送日期</span>
                        <input type="date" value={draftSentDate} onChange={e => setDraftSentDate(e.target.value)} />
                      </label>
                    </div>
                    <div className="ar-form-grid-2" style={{marginTop: 8}}>
                      <label><span>条款依据</span><input value={draftBasis} onChange={e => setDraftBasis(e.target.value)} /></label>
                      <label><span>单据汇率（原币折 CNY）</span><ExchangeRateInput aria-label="PI 单据汇率" value={draftRate} onChange={e=>setDraftRate(e.target.value)} placeholder="未知留空，不按零折算" /></label>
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

          <ArPiStatementsPanel
            data={data}
            pis={items}
            selectedIds={statementPiIds}
            onClear={()=>setStatementPiIds([])}
            onDirtyChange={onDirtyChange}
            autoCreateTick={statementCreateTick}
            hideList
            openStatementRequest={openStatementReq}
            onGoToIvy={canConfirm ? jumpToIvyForStatement : undefined}
            extraActions={canWrite ? <Button variant="outline" onClick={openNewPi}><Plus size={14} />登记 PI</Button> : null}
          />
          <section className="ar-preview-card">
            <div className="ar-preview-card-head">
              <h3>PI 总表（共 {piRows.length} 条）</h3>
              <div style={{display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap'}}>
                <div className="pmc-dash-seg">
                  {([['all', '全部'], ['prepayment', '预收订金 PI'], ['receivable', '出货应收 PI'], ['mixed', '混合阶段'], ['unclassified', '待分类']] as const).map(([k, lbl]) => (
                    <button key={k} type="button" className={piTypeFilter === k ? 'is-active' : ''} onClick={() => setPiTypeFilter(k)}>{lbl}</button>
                  ))}
                </div>
              </div>
            </div>
            <div className="ar-preview-aging" style={{marginBottom: 10}}>
              {([
                ['all', `全部账龄 (${items.length})`, ''],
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
              <ExcelTable ref={piTableRef}>
                <thead>
                  <tr>
                    <th data-excel-no-filter="true" style={{width: 44, textAlign: 'center'}}>
                      {(() => {
                        void piFilterTick;
                        const getVisibleSelectableIds = () => {
                          const tbl = piTableRef.current;
                          if (!tbl) {
                            return piRows
                              .filter(r => {
                                const st = piStatementMap.get(r.id);
                                const bound = Boolean(st && !st.isSettled);
                                return canWrite && r.status === 'registered' && Number.isSafeInteger(r.balanceCents) && r.balanceCents > 0 && !bound && !activeClaimByPiId.has(r.id);
                              })
                              .map(r => r.id);
                          }
                          return Array.from(tbl.querySelectorAll('tbody > tr[data-pi-id][data-pi-selectable="1"]'))
                            .filter(tr => !tr.classList.contains('excel-filtered-row'))
                            .map(tr => tr.getAttribute('data-pi-id') || '')
                            .filter(Boolean);
                        };
                        const selectableIds = getVisibleSelectableIds();
                        const allChecked = selectableIds.length > 0 && selectableIds.every(id => statementPiIds.includes(id));
                        return (
                          <Checkbox
                            aria-label="全选当前筛选可见的可勾选 PI"
                            title={selectableIds.length ? `全选当前可见的 ${selectableIds.length} 条未结清 PI` : '当前可见行无可勾选 PI'}
                            checked={allChecked}
                            disabled={!selectableIds.length}
                            onCheckedChange={checked => {
                              const currentVisible = getVisibleSelectableIds();
                              setStatementPiIds(ids => checked ? [...new Set([...ids, ...currentVisible])] : ids.filter(id => !currentVisible.includes(id)));
                            }}
                          />
                        );
                      })()}
                    </th>
                    <th>所属 Statement</th>
                    <th>PI 编号</th>
                    <th>类别</th>
                    <th>客户</th>
                    <th>金蝶订单</th>
                    <th>客户 PO</th>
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
                  {groupedPiRows.length ? groupedPiRows.map(({row: r, statement: st, isFirst, isLast, groupIndex, groupSize}) => {
                    const boundActiveStmt = st && !st.isSettled ? st : null;
                    const pendingClaim = activeClaimByPiId.get(r.id) || null;
                    const canPick =
                      canWrite &&
                      r.status === 'registered' &&
                      Number.isSafeInteger(r.balanceCents) &&
                      r.balanceCents > 0 &&
                      !boundActiveStmt &&
                      !pendingClaim;
                    const pickTip = !canWrite
                      ? '仅只读权限'
                      : boundActiveStmt
                        ? `已绑入 ${boundActiveStmt.number}，不可重复勾选（如需重选请点击单号解绑草稿）`
                        : pendingClaim
                          ? '该 PI 已单独提交客水单待查账，不可再合并生成 Statement'
                          : r.status !== 'registered'
                            ? '仅已审核生效的 PI 可合并生成 Statement'
                            : !Number.isSafeInteger(r.balanceCents)
                              ? '待收金额待核对'
                              : r.balanceCents <= 0
                                ? '该 PI 已结清'
                                : '勾选至少 2 张同客户未结清 PI 合并生成 Statement';
                    const isCenterRow = groupIndex === Math.floor((groupSize - 1) / 2);
                    const mergedCheckStyle = st
                      ? {
                          textAlign: 'center' as const,
                          verticalAlign: 'middle' as const,
                          ...(isLast ? {} : {borderBottomColor: 'transparent'}),
                        }
                      : {textAlign: 'center' as const, verticalAlign: 'middle' as const};
                    const mergedCellStyle = st
                      ? {
                          background: 'rgba(0, 113, 227, 0.035)',
                          borderLeft: '3px solid var(--brand)',
                          ...(isLast ? {} : {borderBottomColor: 'transparent'}),
                          verticalAlign: 'middle' as const,
                          textAlign: 'center' as const,
                          position: 'relative' as const,
                          ...(groupSize > 1 ? {height: 46, padding: '0 10px'} : {}),
                        }
                      : {color: 'var(--text-3)', verticalAlign: 'middle' as const, textAlign: 'center' as const};
                    const stmtBlock = st ? (
                      <div
                        style={
                          groupSize > 1
                            ? {
                                position: 'absolute',
                                top: 0,
                                left: 0,
                                right: 0,
                                height: `calc(100% * ${groupSize})`,
                                display: 'flex',
                                flexDirection: 'column',
                                gap: 5,
                                alignItems: 'center',
                                justifyContent: 'center',
                                textAlign: 'center',
                                padding: '6px 10px',
                                zIndex: 1,
                                boxSizing: 'border-box',
                              }
                            : {
                                display: 'flex',
                                flexDirection: 'column',
                                gap: 5,
                                alignItems: 'center',
                                justifyContent: 'center',
                                textAlign: 'center',
                              }
                        }
                      >
                        <button
                          type="button"
                          className="text-link"
                          style={{fontWeight: 700, padding: 0, textAlign: 'center', maxWidth: '100%', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap'}}
                          title={`点击预览或下载 ${st.number}`}
                          onClick={() => setOpenStatementReq({id: st.id, tick: Date.now()})}
                        >
                          {st.number}
                        </button>
                        <div style={{display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 5, flexWrap: 'wrap'}}>
                          <span className={`ar-badge ${st.isSettled ? 'is-safe' : st.status === 'pending_review' ? 'is-warn' : 'is-blue'}`}>
                            {st.isSettled ? '已结清' : st.status === 'pending_review' ? '待查账' : '待打款'}
                          </span>
                          <span className="ar-preview-muted" style={{fontSize: 11, fontVariantNumeric: 'tabular-nums'}}>
                            {groupSize} 单 · {fmtMoney(st.totalCents, st.currency)}
                          </span>
                        </div>
                        <div style={{display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 5, flexWrap: 'wrap'}}>
                          {!st.isSettled && st.status === 'draft' && canWrite && (
                            <>
                              <Button
                                type="button"
                                size="sm"
                                variant="outline"
                                title="修改该 Statement 的抬头、收款账号、移出/添加 PI 或解绑整单"
                                onClick={() => setOpenStatementReq({id: st.id, tick: Date.now(), editMode: true})}
                                style={{height: 24, paddingInline: 8, fontSize: 11.5}}
                              >
                                修改
                              </Button>
                              <Button
                                type="button"
                                size="sm"
                                title="提交该 Statement 给 Ivy 审核，或附带客户水单一起提交查账"
                                onClick={() => setOpenStatementReq({id: st.id, tick: Date.now(), focusUpload: true})}
                                style={{height: 24, paddingInline: 8, fontSize: 11.5}}
                              >
                                提交审核
                              </Button>
                            </>
                          )}
                          {!st.isSettled && st.status === 'pending_review' && canConfirm && (
                            <Button
                              type="button"
                              size="sm"
                              title="前往收款查账与核销台核对度昂银行水单"
                              onClick={() => jumpToIvyForStatement(st.id)}
                              style={{height: 24, paddingInline: 8, fontSize: 11.5}}
                            >
                              去查账
                            </Button>
                          )}
                        </div>
                      </div>
                    ) : null;
                    return (
                    <tr key={r.id} data-pi-id={r.id} data-pi-selectable={canPick ? '1' : '0'}>
                      <td style={mergedCheckStyle} title={pickTip}>
                        {canPick ? (
                          <Checkbox
                            aria-label={'选择 Statement PI ' + r.piNo}
                            checked={statementPiIds.includes(r.id)}
                            onCheckedChange={checked => setStatementPiIds(ids => (checked ? [...new Set([...ids, r.id])] : ids.filter(id => id !== r.id)))}
                          />
                        ) : !st || isCenterRow ? (
                          <span style={{color: 'var(--text-3)', fontSize: 12, userSelect: 'none'}}>—</span>
                        ) : null}
                      </td>
                      <td data-filter-value={st ? st.number : '—'} data-excel-merged={st ? '1' : undefined} style={mergedCellStyle}>
                        {st ? (isFirst ? stmtBlock : null) : '—'}
                      </td>
                      <td><button type="button" className="text-link" style={{fontWeight: 700, padding: 0}} title="点击查看 PI 详情、原件与补充资料" onClick={() => void openPiDetail(r)}>{r.piNo}</button></td>
                      <td><span className={`ar-badge ${r.piType === 'prepayment' ? 'is-safe' : 'is-blue'}`}>{r.piType === 'prepayment' ? '预收订金' : r.piType==='receivable'?'出货应收':r.piType==='mixed'?'混合阶段':'待分类'}</span></td>
                      <td>{r.customerCode ? `${r.customerCode} · ${r.customer}` : r.customer}</td>
                      <td>{r.kingdeeOrderNo || '—'}</td>
                      <td>{r.poNo || '—'}</td>
                      <td>{ENTITY_MAP[r.receivingEntity] || r.receivingEntity} · {r.currency}</td>
                      <td>{fmtMoney(r.faceAmountCents, r.currency)}</td>
                      <td>{fmtMoney(r.coveredCents, r.currency)}</td>
                      <td><b>{fmtMoney(r.chargeCents, r.currency)}</b></td>
                      <td>{fmtMoney(r.receivedCents, r.currency)}{r.historicalBankConfirmed&&r.receivedCents===0&&<span className="ar-badge is-warn">已到账待分配</span>}</td>
                      <td><b>{fmtMoney(r.balanceCents, r.currency)}</b></td>
                      <td>{r.dueDate || '待起算'}</td>
                      <td>
                        {r.sourceKind==='legacy_workbook'?<span className={'ar-badge '+(r.historicalBankConfirmed?'is-safe':'is-gray')}>{r.historicalBankConfirmed?'已到账':r.status==='draft'?'资料待补':'待到账'}</span>:r.status === 'registered' ? (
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
                          {r.status === 'draft' && canWrite && r.sourceKind !== 'legacy_workbook' && (
                            <>
                              <Button size="sm" variant="outline" onClick={() => openEditDraft(r)}>修改</Button>
                              <Button size="sm" disabled={busy} onClick={() => void submitDraftForReview(r)}>提交审核</Button>
                            </>
                          )}
                          {r.status === 'pending_review' && (
                            <>
                              {canWrite && (
                                <Button size="sm" variant="outline" disabled={busy} onClick={() => void withdrawPi(r, true)}>撤回修改</Button>
                              )}
                              {isAdmin && (
                                <Button size="sm" disabled={busy} onClick={() => void approvePi(r)}>审核通过</Button>
                              )}
                              {!canWrite && !isAdmin && <span className="ar-preview-muted">—</span>}
                            </>
                          )}
                          {r.status === 'registered' && (
                            !boundActiveStmt && r.balanceCents > 0 ? (
                              pendingClaim ? (
                                canConfirm ? (
                                  <Button size="sm" title="该单张 PI 已上传客户水单，点击前往查账核销" onClick={() => jumpToIvyForClaim(pendingClaim.id)}>去查账</Button>
                                ) : pendingClaim.status === 'exception' && canWrite ? (
                                  <Button size="sm" variant="outline" title={pendingClaim.reason || 'Ivy 标记异常，请核对后补传水单'} onClick={() => openReportDialog(r)}>补传水单</Button>
                                ) : (
                                  <span className="ar-badge is-warn" title="已提交客户水单，等待 Ivy 核对银行到账">待查账</span>
                                )
                              ) : canWrite ? (
                                <Button size="sm" variant="outline" title="单张 PI 独立收款：客户打款后直接上传客户水单报汇，无需生成 Statement" onClick={() => openReportDialog(r)}>上传客水单</Button>
                              ) : (
                                <span className="ar-preview-muted">—</span>
                              )
                            ) : (
                              <span className="ar-preview-muted" title={boundActiveStmt ? `已归入 ${boundActiveStmt.number} 统一管理，点左侧 PI 编号可看详情` : '点击左侧 PI 编号查看详情'}>—</span>
                            )
                          )}
                          {r.status === 'draft' && canWrite && r.sourceKind === 'legacy_workbook' && (
                            <Button size="sm" variant="outline" onClick={() => void openPiDetail(r)}>完善 PI</Button>
                          )}
                          {r.status === 'draft' && !canWrite && (
                            <span className="ar-preview-muted" title="点击左侧 PI 编号查看详情">—</span>
                          )}
                        </div>
                      </td>
                    </tr>
                    );
                  }) : (
                    <tr><td colSpan={16} style={{textAlign: 'center', padding: 28, color: 'var(--text-3)'}}>当前范围暂无 PI 记录</td></tr>
                  )}
                </tbody>
              </ExcelTable>
            </div>
          </section>
        </div>
      )}

      {/* TAB: 收款查账与核销（单张 PI + 合并 Statement 统一收口） */}
      {tab === 'ivy' && (
        <section className="ar-preview-card">
          <div className="ar-preview-card-head">
            <div style={{display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap'}}>
              <h3>收款查账与核销</h3>
              <span className="ar-preview-muted">待查账 {pendingVerifyCount} 笔</span>
            </div>
            {canConfirm && (
              <Button
                variant="outline"
                size="sm"
                disabled={busy}
                title="登记无对应 PI/Statement 的盲打预收款，或管理暂挂的未分配银行流水"
                onClick={() => setShowBankReceipts(v => !v)}
              >
                {showBankReceipts ? '返回查账台' : '无单据到账／待分配'}
              </Button>
            )}
          </div>

          {showBankReceipts && canConfirm ? (
            <ArOrderPiPaymentsPanel data={data} initialTab="receipts" onDirtyChange={onDirtyChange} />
          ) : (
            ivyQueueItems.length ? (
              <div className="ar-ivy-split">
                <div className="ar-ivy-list">
                  <div style={{display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 6, flexWrap: 'wrap', marginBottom: 4}}>
                    <div className="ar-ivy-list-title" style={{margin: 0}}>查账队列（{filteredIvyQueue.length}）</div>
                    <div className="pmc-dash-seg" style={{padding: 2}}>
                      {(
                        [
                          ['all', '全部'],
                          ['pending', `待查账(${pendingVerifyCount})`],
                          ['waiting', '待打款'],
                          ['done', '已核销'],
                        ] as const
                      ).map(([k, lbl]) => (
                        <button
                          key={k}
                          type="button"
                          className={ivyQueueFilter === k ? 'is-active' : ''}
                          style={{padding: '2px 7px', fontSize: 11}}
                          onClick={() => setIvyQueueFilter(k)}
                        >
                          {lbl}
                        </button>
                      ))}
                    </div>
                  </div>

                  <div className="ar-ivy-list-scroll">
                  {filteredIvyQueue.length ? filteredIvyQueue.map(entry => {
                    if (entry.kind === 'statement') {
                      const st = entry.item;
                      const isActive = ivyMode === 'statement' && activeStatement?.id === st.id;
                      return (
                        <button
                          key={entry.key}
                          type="button"
                          className={`ar-ivy-item${isActive ? ' is-active' : ''}`}
                          title={`${st.number} · ${st.customerName || '—'} · ${fmtMoney(st.totalCents, st.currency)}`}
                          onClick={() => {
                            setIvyMode('statement');
                            setSelectedStatementId(st.id);
                            setShowPiAllocDetail(false);
                          }}
                        >
                          <div className="ar-ivy-item-top">
                            <b>{st.number}</b>
                            <span className={`ar-badge ${st.isSettled ? 'is-safe' : st.status === 'pending_review' ? 'is-warn' : 'is-gray'}`}>
                              {st.isSettled ? '已结清' : st.status === 'pending_review' ? '待查账' : '待打款'}
                            </span>
                          </div>
                          <div className="ar-ivy-item-amt">{fmtMoney(st.totalCents, st.currency)}</div>
                          <div className="ar-preview-muted">Statement · {st.liveLines.length} 单 · {st.customerName || '—'}</div>
                        </button>
                      );
                    }
                    const c = entry.item;
                    const isActive = ivyMode === 'claim' && activeClaim?.id === c.id;
                    const piTitle = (c.piNumbers || []).join('、') || c.reference || '单张 PI';
                    return (
                      <button
                        key={entry.key}
                        type="button"
                        className={`ar-ivy-item${isActive ? ' is-active' : ''}`}
                        title={`${piTitle} · ${c.customer || c.payer || '—'} · ${fmtMoney(c.amountCents, c.currency)}`}
                        onClick={() => {
                          setIvyMode('claim');
                          setSelectedClaimId(c.id);
                        }}
                      >
                        <div className="ar-ivy-item-top">
                          <b>{piTitle}</b>
                          <span className={`ar-badge ${c.status === 'matched' ? 'is-safe' : c.status === 'exception' ? 'is-danger' : 'is-warn'}`}>
                            {c.status === 'matched' ? '已确认' : c.status === 'exception' ? '查账异常' : '待查账'}
                          </span>
                        </div>
                        <div className="ar-ivy-item-amt">{fmtMoney(c.amountCents, c.currency)}</div>
                        <div className="ar-preview-muted">单张 PI · {c.customer || c.payer || '—'} · {c.date || '—'}</div>
                      </button>
                    );
                  }) : (
                    <div className="ar-preview-muted" style={{padding: '18px 8px', textAlign: 'center', fontSize: 12}}>当前筛选暂无记录</div>
                  )}
                  </div>
                </div>

                {ivyMode === 'statement' && activeStatement && (() => {
                  const netCents = Math.round((Number(ivyNetAmount) || 0) * 100);
                  const allocSumCents = (activeStatement.liveLines || []).reduce((sum: number, l: Row) => {
                    const v = Math.round((Number((stmtAllocDraft[l.piId] || '').trim()) || 0) * 100);
                    return sum + (v > 0 ? v : 0);
                  }, 0);
                  const unallocatedCents = netCents - allocSumCents;
                  const stmtDiffCents = netCents - Number(activeStatement.totalCents || 0);
                  return (
                    <div className="ar-ivy-detail">
                      <div className="ar-dual-slips" style={{alignItems: 'stretch'}}>
                        <div className="ar-slip-box" style={{minWidth: 0, overflow: 'hidden', display: 'flex', flexDirection: 'column'}}>
                          <h4>
                            <span>客户对账单 Statement</span>
                            <div style={{display: 'flex', alignItems: 'center', gap: 6}}>
                              {activeStatement.canExport && (
                                <button
                                  type="button"
                                  className="text-link"
                                  style={{fontSize: 12, padding: 0, display: 'inline-flex', alignItems: 'center', gap: 3}}
                                  title="下载 PDF 对账单"
                                  onClick={() => void quickDownloadStatement(activeStatement)}
                                >
                                  <Download size={12} />下载
                                </button>
                              )}
                              <span className={`ar-badge ${activeStatement.isSettled ? 'is-safe' : activeStatement.status === 'pending_review' ? 'is-warn' : 'is-blue'}`}>
                                {activeStatement.isSettled ? '已结清' : activeStatement.status === 'pending_review' ? '已传水单 · 待查账' : `含 ${activeStatement.liveLines.length} 张 PI`}
                              </span>
                            </div>
                          </h4>
                          <div className="ar-slip-kv"><span>对账单号</span><b>{activeStatement.number}</b></div>
                          <div className="ar-slip-kv"><span>客户名称</span><b>{activeStatement.customerName || '—'}</b></div>
                          <div className="ar-slip-kv"><span>收款主体</span><b>{ENTITY_MAP[activeStatement.receivingEntity] || activeStatement.receivingEntity} · {activeStatement.currency}</b></div>
                          <div className="ar-slip-kv"><span>出单日期</span><b>{activeStatement.date || '—'}</b></div>
                          <div className="ar-slip-kv"><span>对账单请款</span><b>{fmtMoney(activeStatement.totalCents, activeStatement.currency)}</b></div>
                          {activeStatement.openBalanceCents !== activeStatement.totalCents && (
                            <div className="ar-slip-kv"><span>当前未收</span><b style={{color: activeStatement.openBalanceCents > 0 ? 'var(--pmc-chart-late)' : 'var(--pmc-chart-safe)'}}>{fmtMoney(activeStatement.openBalanceCents, activeStatement.currency)}</b></div>
                          )}
                          {activeStatement.remittanceNote && (
                            <div className="ar-slip-kv"><span>打款反馈</span><b>{activeStatement.remittanceNote}</b></div>
                          )}
                          {(activeStatement.remittanceProofs?.length || 0) > 0 && (
                            <div className="ar-slip-kv">
                              <span>客户水单</span>
                              <div style={{display: 'flex', flexWrap: 'wrap', gap: 6}}>
                                {activeStatement.remittanceProofs.map((pf: Row) => (
                                  <button
                                    key={pf.id}
                                    type="button"
                                    className="text-link"
                                    style={{fontWeight: 600, padding: 0}}
                                    title="点击放大预览客户汇款水单"
                                    onClick={() => setRemotePreview({id: pf.id, filename: pf.filename, label: `${activeStatement.number} 客户水单`})}
                                  >
                                    {pf.filename}
                                  </button>
                                ))}
                              </div>
                            </div>
                          )}
                          {activeStatement.liveLines.length > 0 && (
                            <div style={{marginTop: 10, paddingTop: 10, borderTop: '1px solid var(--border)', minWidth: 0, overflow: 'hidden', flex: 1}}>
                              <div className="ar-preview-muted" style={{fontSize: 11, fontWeight: 600, marginBottom: 6}}>
                                包含 PI 概览（{activeStatement.liveLines.length} 张）
                              </div>
                              <div style={{display: 'flex', flexDirection: 'column', gap: 5, minWidth: 0}}>
                                {activeStatement.liveLines.map((l: Row) => (
                                  <div key={l.piId} style={{display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 10, fontSize: 12, padding: '5px 8px', borderRadius: 6, background: 'var(--surface)', border: '1px solid var(--border)', minWidth: 0, overflow: 'hidden'}}>
                                    <span style={{flex: '1 1 0', minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap'}} title={l.reference ? `${l.piNo} · ${l.reference}` : l.piNo}>
                                      <b style={{fontWeight: 600}}>{l.piNo}</b>
                                      {l.reference && <span className="ar-preview-muted"> · {l.reference}</span>}
                                    </span>
                                    <span style={{flex: 'none', whiteSpace: 'nowrap', fontVariantNumeric: 'tabular-nums', fontWeight: 600}}>
                                      {fmtMoney(l.requestedCents, activeStatement.currency)}
                                    </span>
                                  </div>
                                ))}
                              </div>
                            </div>
                          )}
                        </div>

                        {canConfirm && !activeStatement.isSettled ? (
                          <div className="ar-slip-box is-bank">
                            <h4><span>度昂银行收款水单</span><span className="ar-badge is-safe">{ENTITY_MAP[activeStatement.receivingEntity] || activeStatement.receivingEntity}</span></h4>
                            <div className="ar-form-grid-2">
                              <label><span>实际到账日期</span><input type="date" value={ivyDate} onChange={e => setIvyDate(e.target.value)} /></label>
                              <label><span>实际净入账（{activeStatement.currency}）</span><MoneyInput aria-label="银行净到账金额" currency={activeStatement.currency} value={ivyNetAmount} onChange={e => setIvyNetAmount(e.target.value)} /></label>
                            </div>
                            <div className="ar-form-grid-2" style={{marginTop: 8}}>
                              <label><span>收款方式</span><select aria-label="银行收款方式" value={ivyMethod} onChange={e=>setIvyMethod(e.target.value)}><option value="">未知／待核对</option>{Object.entries(arPaymentMethodLabels).map(([k,v])=><option key={k} value={k}>{v}</option>)}</select></label>
                              <label><span>到账汇率（原币折 CNY）</span><ExchangeRateInput aria-label="银行到账汇率" value={ivyRate} onChange={e=>setIvyRate(e.target.value)}/></label>
                            </div>
                            <div className="ar-form-grid-3" style={{marginTop: 8}}>
                              <label><span>付款总额（可空）</span><MoneyInput currency={activeStatement.currency} aria-label="银行付款总额" value={ivyGross} onChange={e=>setIvyGross(e.target.value)}/></label>
                              <label><span>银行手续费（可空）</span><MoneyInput currency={activeStatement.currency} aria-label="银行手续费" value={ivyFee} onChange={e=>setIvyFee(e.target.value)}/></label>
                              <label><span>手续费承担方</span><select aria-label="手续费承担方" value={ivyBearer} onChange={e=>setIvyBearer(e.target.value)}><option value="unknown">待核对</option><option value="customer">客户</option><option value="company">公司</option></select></label>
                            </div>
                            <div className="ar-form-grid-2" style={{marginTop: 8}}>
                              <label>
                                <span>收款账户</span>
                                <ArSuggestInput field="account" scopeKey={JSON.stringify([data.me.id,data.arModuleAccess?.scopeKey])} customerId={activeStatement.customerId||''} label="银行收款账户" value={ivyAccount} onChange={e=>setIvyAccount(e.target.value)}/>
                              </label>
                              <label><span>银行流水号</span><input value={ivyBankRef} onChange={e => setIvyBankRef(e.target.value)} placeholder="用于自动去重" /></label>
                            </div>
                            <div style={{marginTop: 10}}>
                              <div className="ar-upload-label">度昂银行收款水单原件（必传）</div>
                              {ivyBankFile ? (
                                <LocalFilePickedCard
                                  file={ivyBankFile}
                                  clearLabel="移除水单"
                                  onReplace={f => setIvyBankFile(renameFileToDocNumber(f, activeStatement?.number))}
                                  onClear={() => setIvyBankFile(null)}
                                />
                              ) : (
                                <label
                                  className={`ar-upload-dropzone${ivyDragOver ? ' is-drag-over' : ''}`}
                                  onDragOver={e => { e.preventDefault(); setIvyDragOver(true); }}
                                  onDragLeave={() => setIvyDragOver(false)}
                                  onDrop={e => {
                                    e.preventDefault();
                                    setIvyDragOver(false);
                                    const f = e.dataTransfer.files?.[0];
                                    if (f) setIvyBankFile(renameFileToDocNumber(f, activeStatement?.number));
                                  }}
                                >
                                  <Upload size={18} />
                                  <div>
                                    <b>点击、拖拽或 Ctrl+V 粘贴银行水单</b>
                                    <span>PDF / PNG / JPG，10 MB 以内（自动按单号命名）</span>
                                  </div>
                                  <input type="file" accept=".pdf,.png,.jpg,.jpeg,image/png,image/jpeg,application/pdf" style={{display: 'none'}} onChange={e => { const f = e.target.files?.[0]; e.target.value = ''; if (f) setIvyBankFile(renameFileToDocNumber(f, activeStatement?.number)); }} />
                                </label>
                              )}
                            </div>
                          </div>
                        ) : (
                          <div className="ar-slip-box">
                            <h4><span>银行查账状态</span><span className="ar-badge is-safe">{activeStatement.isSettled ? '已全部核销结清' : '等待财务查账'}</span></h4>
                            <p className="ar-preview-muted" style={{marginTop: 8}}>
                              {activeStatement.isSettled
                                ? '该 Statement 关联的所有 PI 已全部收齐核销。'
                                : '仅 Ivy 及应收管理员可确认度昂银行水单入账。'}
                            </p>
                          </div>
                        )}
                      </div>

                      {canConfirm && !activeStatement.isSettled && (
                        <div className="ar-step-card" style={{marginTop: 4}}>
                          <div className="ar-auto-strip" style={{justifyContent: 'space-between', gap: 10}}>
                            <div style={{display: 'flex', flexWrap: 'wrap', gap: 12, alignItems: 'center'}}>
                              <span>银行净入账：<b>{fmtMoney(netCents, activeStatement.currency)}</b></span>
                              <span>自动核销合计：<b>{fmtMoney(allocSumCents, activeStatement.currency)}</b></span>
                              <span style={{color: unallocatedCents < 0 ? 'var(--pmc-chart-late)' : undefined}}>
                                {unallocatedCents < 0 ? `超出净入账 ${fmtMoney(Math.abs(unallocatedCents), activeStatement.currency)}` : `未分配余款：${fmtMoney(unallocatedCents, activeStatement.currency)}`}
                              </span>
                            </div>
                            <div style={{display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap'}}>
                              {Math.abs(stmtDiffCents) >= 1 && (
                                <input
                                  value={ivyDiffReason}
                                  onChange={e => setIvyDiffReason(e.target.value)}
                                  placeholder={stmtDiffCents < 0 ? '少付/手续费说明（选填）' : '多付说明（选填）'}
                                  style={{height: 28, width: 200, flex: '0 1 200px'}}
                                />
                              )}
                              <Button type="button" size="sm" variant="ghost" onClick={() => setShowPiAllocDetail(v => !v)}>
                                {showPiAllocDetail ? '收起 PI 分摊' : `微调 PI 分摊（${activeStatement.liveLines.length}）`}
                              </Button>
                            </div>
                          </div>

                          {showPiAllocDetail && (
                            <div style={{display: 'grid', gap: 6, marginTop: 10}}>
                              {activeStatement.liveLines.map((l: Row) => {
                                const ready = l.liveStatus === 'registered' && l.liveBalanceCents > 0;
                                return (
                                  <div key={l.piId} style={{display: 'grid', gridTemplateColumns: 'minmax(0, 1.3fr) 140px 140px 150px', gap: 8, alignItems: 'center', fontSize: 12, padding: '6px 8px', borderRadius: 8, background: 'var(--subtle)', border: '1px solid var(--border)'}}>
                                    <div style={{minWidth: 0}}>
                                      <b>{l.piNo}</b>
                                      {l.liveStatus !== 'registered' && <span className="ar-badge is-warn" style={{marginLeft: 6}}>待先审核生效</span>}
                                      {l.liveBalanceCents <= 0 && <span className="ar-badge is-safe" style={{marginLeft: 6}}>已结清</span>}
                                      {l.reference && <div className="ar-preview-muted">{l.reference}</div>}
                                    </div>
                                    <div style={{fontVariantNumeric: 'tabular-nums'}}><span className="ar-preview-muted">请款 </span><b>{fmtMoney(l.requestedCents, activeStatement.currency)}</b></div>
                                    <div style={{fontVariantNumeric: 'tabular-nums'}}><span className="ar-preview-muted">待收 </span><b>{fmtMoney(l.liveBalanceCents, activeStatement.currency)}</b></div>
                                    <input
                                      type="text"
                                      inputMode="decimal"
                                      disabled={!ready || busy}
                                      value={stmtAllocDraft[l.piId] ?? ''}
                                      onChange={e => setStmtAllocDraft(prev => ({...prev, [l.piId]: e.target.value}))}
                                      placeholder={ready ? '本次核销额' : '暂不可核销'}
                                      aria-label={`PI ${l.piNo} 本次核销金额`}
                                    />
                                  </div>
                                );
                              })}
                            </div>
                          )}

                          <div style={{display: 'flex', justifyContent: 'flex-end', alignItems: 'center', marginTop: 12}}>
                            <div style={{display: 'inline-flex', alignItems: 'stretch'}}>
                              <Button
                                size="sm"
                                disabled={busy || unallocatedCents < 0 || allocSumCents <= 0}
                                title="一步到位：登记银行实收流水、归档水单原件，并立刻按本 Statement 的分摊金额冲减对应 PI 的待收余额"
                                onClick={() => void ivyConfirmStatement(true)}
                                style={{borderTopRightRadius: 0, borderBottomRightRadius: 0, paddingRight: 12}}
                              >
                                {busy ? '处理中…' : '确认到账并按 Statement 核销'}
                              </Button>
                              <DropdownMenu>
                                <DropdownMenuTrigger asChild>
                                  <Button
                                    type="button"
                                    size="sm"
                                    disabled={busy}
                                    title="更多到账确认选项（如仅登记银行到账、暂不核销 PI）"
                                    aria-label="更多到账确认选项"
                                    style={{borderTopLeftRadius: 0, borderBottomLeftRadius: 0, borderLeft: '1px solid rgba(255,255,255,.28)', paddingInline: 9}}
                                  >
                                    <ChevronDown size={14} />
                                  </Button>
                                </DropdownMenuTrigger>
                                <DropdownMenuContent align="end" style={{width: 280}}>
                                  <DropdownMenuItem
                                    disabled={busy}
                                    title="只登记银行实收流水和归档水单，暂不冲减任何 PI 的待收余额，款项先挂在「待分配」"
                                    onSelect={() => void ivyConfirmStatement(false)}
                                    style={{display: 'flex', flexDirection: 'column', alignItems: 'flex-start', gap: 2, padding: '8px 10px', cursor: 'pointer'}}
                                  >
                                    <span style={{fontWeight: 600, fontSize: 13}}>仅确认银行到账（暂不核销 PI）</span>
                                    <span style={{fontSize: 11, color: 'var(--text-3)', lineHeight: 1.45, whiteSpace: 'normal'}}>
                                      先登记实收流水挂在待分配，适合少付/多付或稍后手动分摊。
                                    </span>
                                  </DropdownMenuItem>
                                </DropdownMenuContent>
                              </DropdownMenu>
                            </div>
                          </div>
                        </div>
                      )}
                    </div>
                  );
                })()}

                {ivyMode === 'claim' && activeClaim && (() => {
                  const claimPi = items.find(p => p.id === activeClaim.piIds?.[0]) || null;
                  const claimProofs = (activeClaim.proofIds || []).map((pid: string) => customerProofMap.get(pid)).filter(Boolean);
                  const piLabel = (activeClaim.piNumbers || []).join('、') || claimPi?.piNo || '单张 PI';
                  const docTag = activeClaim.piNumbers?.[0] || claimPi?.piNo || activeClaim.reference || 'PI';
                  return (
                    <div className="ar-ivy-detail">
                      <div className="ar-dual-slips" style={{alignItems: 'stretch'}}>
                        <div className="ar-slip-box" style={{minWidth: 0, overflow: 'hidden', display: 'flex', flexDirection: 'column'}}>
                          <h4>
                            <span>单张 PI 客户报汇</span>
                            <span className={`ar-badge ${activeClaim.status === 'matched' ? 'is-safe' : activeClaim.status === 'exception' ? 'is-danger' : 'is-warn'}`}>
                              {activeClaim.status === 'matched' ? '银行已确认' : activeClaim.status === 'exception' ? '已退回异常' : '待查账'}
                            </span>
                          </h4>
                          <div className="ar-slip-kv">
                            <span>关联 PI</span>
                            <b>
                              {claimPi ? (
                                <button type="button" className="text-link" style={{fontWeight: 700, padding: 0}} onClick={() => void openPiDetail(claimPi)}>
                                  {piLabel}
                                </button>
                              ) : piLabel}
                            </b>
                          </div>
                          <div className="ar-slip-kv"><span>客户名称</span><b>{activeClaim.customer || '—'}</b></div>
                          <div className="ar-slip-kv"><span>付款人</span><b>{activeClaim.payer || '—'}</b></div>
                          <div className="ar-slip-kv"><span>收款主体</span><b>{ENTITY_MAP[activeClaim.receivingEntity] || activeClaim.receivingEntity} · {activeClaim.currency}</b></div>
                          <div className="ar-slip-kv"><span>汇出日期</span><b>{activeClaim.date || '—'}</b></div>
                          <div className="ar-slip-kv"><span>客户报汇</span><b>{fmtMoney(activeClaim.amountCents, activeClaim.currency)}</b></div>
                          {claimPi && claimPi.balanceCents !== activeClaim.amountCents && (
                            <div className="ar-slip-kv"><span>PI 当前待收</span><b style={{color: claimPi.balanceCents > 0 ? 'var(--pmc-chart-late)' : 'var(--pmc-chart-safe)'}}>{fmtMoney(claimPi.balanceCents, activeClaim.currency)}</b></div>
                          )}
                          {activeClaim.reference && <div className="ar-slip-kv"><span>汇款参考号</span><b>{activeClaim.reference}</b></div>}
                          {activeClaim.missingProofReason && <div className="ar-slip-kv"><span>暂缺说明</span><b>{activeClaim.missingProofReason}</b></div>}
                          {activeClaim.note && <div className="ar-slip-kv"><span>备注</span><b>{activeClaim.note}</b></div>}
                          {claimProofs.length > 0 && (
                            <div className="ar-slip-kv">
                              <span>客户水单</span>
                              <div style={{display: 'flex', flexWrap: 'wrap', gap: 6}}>
                                {claimProofs.map((pf: Row) => (
                                  <button
                                    key={pf.id}
                                    type="button"
                                    className="text-link"
                                    style={{fontWeight: 600, padding: 0}}
                                    title="点击放大预览客户汇款水单"
                                    onClick={() => setRemotePreview({id: pf.id, filename: pf.filename, label: `${piLabel} 客户水单`})}
                                  >
                                    {pf.filename}
                                  </button>
                                ))}
                              </div>
                            </div>
                          )}
                          {activeClaim.status === 'exception' && activeClaim.reason && (
                            <div className="ar-slip-kv"><span>异常原因</span><b style={{color: 'var(--pmc-chart-late)'}}>{activeClaim.reason}</b></div>
                          )}
                        </div>

                        {canConfirm && activeClaim.status !== 'matched' ? (
                          <div className="ar-slip-box is-bank">
                            <h4><span>度昂银行收款水单</span><span className="ar-badge is-safe">{ENTITY_MAP[activeClaim.receivingEntity] || activeClaim.receivingEntity}</span></h4>
                            <div className="ar-form-grid-2">
                              <label><span>实际到账日期</span><input type="date" value={ivyDate} onChange={e => setIvyDate(e.target.value)} /></label>
                              <label><span>实际净入账（{activeClaim.currency}）</span><MoneyInput aria-label="银行净到账金额" currency={activeClaim.currency} value={ivyNetAmount} onChange={e => setIvyNetAmount(e.target.value)} /></label>
                            </div>
                            <div className="ar-form-grid-2" style={{marginTop: 8}}>
                              <label><span>收款方式</span><select aria-label="银行收款方式" value={ivyMethod} onChange={e=>setIvyMethod(e.target.value)}><option value="">未知／待核对</option>{Object.entries(arPaymentMethodLabels).map(([k,v])=><option key={k} value={k}>{v}</option>)}</select></label>
                              <label><span>到账汇率（原币折 CNY）</span><ExchangeRateInput aria-label="银行到账汇率" value={ivyRate} onChange={e=>setIvyRate(e.target.value)}/></label>
                            </div>
                            <div className="ar-form-grid-3" style={{marginTop: 8}}>
                              <label><span>付款总额（可空）</span><MoneyInput currency={activeClaim.currency} aria-label="银行付款总额" value={ivyGross} onChange={e=>setIvyGross(e.target.value)}/></label>
                              <label><span>银行手续费（可空）</span><MoneyInput currency={activeClaim.currency} aria-label="银行手续费" value={ivyFee} onChange={e=>setIvyFee(e.target.value)}/></label>
                              <label><span>手续费承担方</span><select aria-label="手续费承担方" value={ivyBearer} onChange={e=>setIvyBearer(e.target.value)}><option value="unknown">待核对</option><option value="customer">客户</option><option value="company">公司</option></select></label>
                            </div>
                            <div className="ar-form-grid-2" style={{marginTop: 8}}>
                              <label>
                                <span>收款账户</span>
                                <ArSuggestInput field="account" scopeKey={JSON.stringify([data.me.id,data.arModuleAccess?.scopeKey])} customerId={activeClaim.customerId||''} label="银行收款账户" value={ivyAccount} onChange={e=>setIvyAccount(e.target.value)}/>
                              </label>
                              <label><span>银行流水号</span><input value={ivyBankRef} onChange={e => setIvyBankRef(e.target.value)} placeholder="用于自动去重" /></label>
                            </div>
                            <div style={{marginTop: 10}}>
                              <div className="ar-upload-label">度昂银行收款水单原件（必传）</div>
                              {ivyBankFile ? (
                                <LocalFilePickedCard
                                  file={ivyBankFile}
                                  clearLabel="移除水单"
                                  onReplace={f => setIvyBankFile(renameFileToDocNumber(f, docTag))}
                                  onClear={() => setIvyBankFile(null)}
                                />
                              ) : (
                                <label
                                  className={`ar-upload-dropzone${ivyDragOver ? ' is-drag-over' : ''}`}
                                  onDragOver={e => { e.preventDefault(); setIvyDragOver(true); }}
                                  onDragLeave={() => setIvyDragOver(false)}
                                  onDrop={e => {
                                    e.preventDefault();
                                    setIvyDragOver(false);
                                    const f = e.dataTransfer.files?.[0];
                                    if (f) setIvyBankFile(renameFileToDocNumber(f, docTag));
                                  }}
                                >
                                  <Upload size={18} />
                                  <div>
                                    <b>点击、拖拽或 Ctrl+V 粘贴银行水单</b>
                                    <span>PDF / PNG / JPG，10 MB 以内（自动按单号命名）</span>
                                  </div>
                                  <input type="file" accept=".pdf,.png,.jpg,.jpeg,image/png,image/jpeg,application/pdf" style={{display: 'none'}} onChange={e => { const f = e.target.files?.[0]; e.target.value = ''; if (f) setIvyBankFile(renameFileToDocNumber(f, docTag)); }} />
                                </label>
                              )}
                            </div>
                          </div>
                        ) : (
                          <div className="ar-slip-box">
                            <h4><span>银行查账状态</span><span className="ar-badge is-safe">{activeClaim.status === 'matched' ? '已确认到账' : '等待财务查账'}</span></h4>
                            {activeReceipt && (
                              <>
                                <div className="ar-slip-kv"><span>实收金额</span><b>{fmtMoney(activeReceipt.amountCents, activeReceipt.currency)}</b></div>
                                <div className="ar-slip-kv"><span>到账日期</span><b>{activeReceipt.date || '—'}</b></div>
                                <div className="ar-slip-kv"><span>银行流水号</span><b>{activeReceipt.reference || '—'}</b></div>
                                <div className="ar-slip-kv"><span>已分配笔数</span><b>{activeAllocations.length} 笔</b></div>
                              </>
                            )}
                            {!activeReceipt && (
                              <p className="ar-preview-muted" style={{marginTop: 8}}>仅 Ivy 及应收管理员可确认度昂银行水单入账。</p>
                            )}
                          </div>
                        )}
                      </div>

                      {canConfirm && activeClaim.status !== 'matched' && (
                        <div className="ar-step-card" style={{marginTop: 4}}>
                          {Math.abs(ivyDiff) >= 1 && (
                            <div className="ar-auto-strip" style={{justifyContent: 'space-between', marginBottom: 10}}>
                              <span style={{color: 'var(--pmc-chart-late)'}}>
                                实到与报汇差额：{fmtMoney(Math.abs(ivyDiff), activeClaim.currency)}（{ivyDiff < 0 ? '少付/扣手续费' : '多付'}）
                              </span>
                              <input
                                value={ivyDiffReason}
                                onChange={e => setIvyDiffReason(e.target.value)}
                                placeholder="请填写差额或手续费说明（有差额必填）"
                                style={{height: 28, width: 260, flex: '0 1 260px'}}
                              />
                            </div>
                          )}

                          {showExceptionBox && (
                            <div style={{display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap', marginBottom: 10}}>
                              <input
                                style={{flex: 1, minWidth: 220, height: 32, border: '1px solid var(--border-strong)', borderRadius: 8, padding: '0 10px', fontSize: 12.5}}
                                value={ivyExceptionReason}
                                onChange={e => setIvyExceptionReason(e.target.value)}
                                placeholder="填写异常退回原因（如：银行未见该笔入账或金额不符）"
                              />
                              <Button size="sm" variant="outline" disabled={busy} onClick={() => setShowExceptionBox(false)}>取消</Button>
                              <Button size="sm" variant="outline" disabled={busy} onClick={() => void ivyMarkException()}>确认退回</Button>
                            </div>
                          )}

                          <div style={{display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, flexWrap: 'wrap'}}>
                            <div>
                              {!showExceptionBox && (
                                <Button
                                  type="button"
                                  size="sm"
                                  variant="outline"
                                  disabled={busy}
                                  title="银行未查到该笔入账或资料有误时，标记异常退回跟单补查"
                                  onClick={() => setShowExceptionBox(true)}
                                >
                                  标记异常退回
                                </Button>
                              )}
                            </div>

                            <div style={{display: 'inline-flex', alignItems: 'stretch'}}>
                              <Button
                                size="sm"
                                disabled={busy}
                                title="一步到位：登记银行实收流水、归档水单原件，并立刻核销该单张 PI 的待收余额"
                                onClick={() => void ivyConfirm(true)}
                                style={{borderTopRightRadius: 0, borderBottomRightRadius: 0, paddingRight: 12}}
                              >
                                {busy ? '处理中…' : '确认到账并核销该 PI'}
                              </Button>
                              <DropdownMenu>
                                <DropdownMenuTrigger asChild>
                                  <Button
                                    type="button"
                                    size="sm"
                                    disabled={busy}
                                    title="更多到账确认选项（如仅登记银行到账、暂不核销 PI）"
                                    aria-label="更多到账确认选项"
                                    style={{borderTopLeftRadius: 0, borderBottomLeftRadius: 0, borderLeft: '1px solid rgba(255,255,255,.28)', paddingInline: 9}}
                                  >
                                    <ChevronDown size={14} />
                                  </Button>
                                </DropdownMenuTrigger>
                                <DropdownMenuContent align="end" style={{width: 280}}>
                                  <DropdownMenuItem
                                    disabled={busy}
                                    title="只登记银行实收流水和归档水单，暂不冲减 PI 余额"
                                    onSelect={() => void ivyConfirm(false)}
                                    style={{display: 'flex', flexDirection: 'column', alignItems: 'flex-start', gap: 2, padding: '8px 10px', cursor: 'pointer'}}
                                  >
                                    <span style={{fontWeight: 600, fontSize: 13}}>仅确认银行到账（暂不核销 PI）</span>
                                    <span style={{fontSize: 11, color: 'var(--text-3)', lineHeight: 1.45, whiteSpace: 'normal'}}>
                                      先登记实收流水挂在待分配，适合多付或需跨多张 PI 手动分配时使用。
                                    </span>
                                  </DropdownMenuItem>
                                </DropdownMenuContent>
                              </DropdownMenu>
                            </div>
                          </div>
                        </div>
                      )}
                    </div>
                  );
                })()}
              </div>
            ) : (
              <div style={{textAlign: 'center', padding: 36, color: 'var(--text-3)'}}>
                暂无待查账收款记录
              </div>
            )
          )}
        </section>
      )}

      {/* TAB: 客户对账与核销 */}
      {tab === 'recon' && (
        <>
        <section className="ar-preview-card">
          <div className="ar-preview-card-head">
            <Button type="button" variant="outline" aria-expanded={invoiceHistoryOpen} aria-controls="ar-historical-invoice-ledger" onClick={() => setInvoiceHistoryOpen(open => !open)}>
              历史发票与对账单
            </Button>
          </div>
          <div id="ar-historical-invoice-ledger" hidden={!invoiceHistoryOpen}>
            {invoiceHistoryOpen && <Suspense fallback={<p role="status">正在加载历史发票…</p>}>
              <ArInvoiceLedgerPanel key={scopeKey} data={data} readOnly/>
            </Suspense>}
          </div>
        </section>
        <ArLedgerPanel data={data} onDirtyChange={onDirtyChange}/>
        <section className="ar-preview-card">
          <div className="ar-preview-card-head">
            <h3>新 PI 汇总（历史快照与未分配款见上方统一余额）</h3>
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
                    <td>{fmtMoney(r.receivable, r.currency)}</td>
                    <td style={{color: 'var(--pmc-chart-safe)', fontWeight: 600}}>{fmtMoney(r.received, r.currency)}</td>
                    <td style={{color: r.balance > 0 ? 'var(--pmc-chart-late)' : undefined, fontWeight: 600}}>{fmtMoney(r.balance, r.currency)}</td>
                    <td>{r.pendingClaims > 0 ? <span className="ar-badge is-warn">{r.pendingClaims} 笔待查</span> : '—'}</td>
                  </tr>
                )) : (
                  <tr><td colSpan={8} style={{textAlign: 'center', padding: 28, color: 'var(--text-3)'}}>当前工作组暂无客户对账数据</td></tr>
                )}
              </tbody>
            </ExcelTable>
          </div>
        </section></>
      )}

      {tab === 'history-maintenance' && (
        <Suspense fallback={<p role="status">正在加载历史应收维护…</p>}>
          <ArHistoryMaintenancePanel key={scopeKey} scopeKey={scopeKey} teamId={teamId} companyAccess={isAdmin} revision={data.revision}/>
        </Suspense>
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
                {detailPi.sourceKind==='legacy_workbook'&&<ArLegacyPiFields item={detailPi} payments={detailFeed?.payments||{}} customers={customers} teams={teams} scopeKey={JSON.stringify([data.me.id,data.arModuleAccess?.scopeKey,teamId])} canWrite={canWrite} onSaved={async r=>{setDetailPi(r);setEvNote(r.note||'');setEvFixed(r.fixedDueDate||'');await refreshAll();const feed=await request('ar-order-pi-detail?id='+encodeURIComponent(r.id)+(teamId?'&teamId='+encodeURIComponent(teamId):''));setDetailFeed(feed);}}/>}
                {detailFeed && (detailFeed.attachments?.length || 0) > 0 && (
                  <div style={{marginBottom: 12}}>
                    <div className="ar-upload-label">已归档原件与补充资料（{detailFeed.attachments.length} 份）</div>
                    <div style={{display: 'flex', flexWrap: 'wrap', gap: 8}}>
                      {detailFeed.attachments.map((att: Row) => (
                        <button
                          key={att.id}
                          type="button"
                          className="pmc-wall-pill"
                          style={{cursor: 'pointer', border: '1px solid var(--border)', background: '#fff'}}
                          title={`点击预览 ${att.filename}`}
                          onClick={() => setRemotePreview({id: att.id, filename: att.filename, label: detailPi.piNo})}
                        >
                          <FileText size={13} /><span>{att.filename}</span>
                        </button>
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
                        <LocalFilePickedCard
                          file={suppFile}
                          clearLabel="移除文件"
                          onClear={() => setSuppFile(null)}
                        />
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
                        <input readOnly={!!detailPi.historicalBankConfirmed} value={evNote} onChange={e => setEvNote(e.target.value)} placeholder="补充沟通记录、付款承诺或财务说明" />
                      </label>
                      <div className="ar-form-grid-3">
                        <label><span>发送日期</span><input type="date" disabled={Boolean(detailPi.sentDate)&&(!isAdmin||detailPi.historicalBankConfirmed)} value={evSent} onChange={e => setEvSent(e.target.value)} /></label>
                        <label><span>本批实际出货日</span><input type="date" disabled={Boolean(detailPi.shipmentDate)&&(!isAdmin||detailPi.historicalBankConfirmed)} value={evShip} onChange={e => setEvShip(e.target.value)} /></label>
                        <label><span>全部出齐日</span><input type="date" disabled={Boolean(detailPi.completedDate)&&(!isAdmin||detailPi.historicalBankConfirmed)} value={evComplete} onChange={e => setEvComplete(e.target.value)} /></label>
                        <label><span>计划出货日</span><input type="date" disabled={Boolean(detailPi.plannedShipmentDate) && !isAdmin} readOnly={!!detailPi.historicalBankConfirmed&&!!detailPi.plannedShipmentDate} value={evPlanned} onChange={e => setEvPlanned(e.target.value)} /></label>
                        <label><span>固定到期日</span><input type="date" disabled={!isAdmin||!!detailPi.historicalBankConfirmed&&!!detailPi.fixedDueDate} value={evFixed} onChange={e => setEvFixed(e.target.value)} /></label>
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
                <LocalFilePickedCard
                  file={claimFile}
                  clearLabel="移除水单"
                  onReplace={f => setClaimFile(renameFileToDocNumber(f, `${reportPi.piNo}-客水单`))}
                  onClear={() => setClaimFile(null)}
                />
              ) : (
                <label
                  className={`ar-upload-dropzone${claimDragOver ? ' is-drag-over' : ''}`}
                  onDragOver={e => { e.preventDefault(); setClaimDragOver(true); }}
                  onDragLeave={() => setClaimDragOver(false)}
                  onDrop={e => {
                    e.preventDefault();
                    setClaimDragOver(false);
                    const f = e.dataTransfer.files?.[0];
                    if (f) setClaimFile(renameFileToDocNumber(f, `${reportPi.piNo}-客水单`));
                  }}
                >
                  <Upload size={18} />
                  <div>
                    <b>点击、拖拽或 Ctrl+V 粘贴客户汇款水单</b>
                    <span>PDF / PNG / JPG，10 MB 以内；暂缺可在下方填说明</span>
                  </div>
                  <input type="file" accept=".pdf,.png,.jpg,.jpeg,image/png,image/jpeg,application/pdf" style={{display: 'none'}} onChange={e => { const f = e.target.files?.[0]; e.target.value = ''; if (f) setClaimFile(renameFileToDocNumber(f, `${reportPi.piNo}-客水单`)); }} />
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

      {allocationReceiptId&&canConfirm&&<ArOrderPiPaymentsPanel key={allocationReceiptId} data={data} initialReceiptId={allocationReceiptId} initialAction="allocate" dialogOnly onDirtyChange={onDirtyChange} onDialogClose={()=>{setAllocationReceiptId('');void refreshAll();}}/>}

      <RemoteArFilePreviewDialog target={remotePreview} scopeKey={scopeKey} onClose={() => setRemotePreview(null)} />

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
