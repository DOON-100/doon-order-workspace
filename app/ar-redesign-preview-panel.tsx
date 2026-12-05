'use client';

import {useEffect,useMemo,useState} from 'react';
import {useQuery} from '@tanstack/react-query';
import {AlertCircle,ArrowLeft,CheckCircle2,Clock3,FileText,Plus,RefreshCw,Search,Upload,Wallet} from 'lucide-react';
import {Button} from '@/components/ui/button';
import {ExcelTable} from './excel-table';
import {useBusinessTeamScope} from './business-team-context';
import {request} from './ui';
import {notify} from './ui-feedback';
import type {WorkspaceNavigate} from '@/lib/handoff-navigation';

type Row = Record<string, any>;
type PreviewTab = 'board' | 'pi' | 'ivy' | 'recon';
type AgingKey = 'all' | 'pending_start' | 'due_soon' | 'late_1_7' | 'late_8_30' | 'late_31';

const ENTITY_MAP: Record<string, string> = {
  doon_cn: '深圳度昂',
  moni_cn: '魔你',
  doon_hk: '香港度昂',
  doon_jp: '日本公司',
};

const DEMO_CLAIMS: Row[] = [
  {
    id: 'demo-claim-1',
    isDemo: true,
    customer: 'C155 · Nordic Optics（示例）',
    currency: 'USD',
    amountCents: 2200000,
    payer: 'NORDIC OPTICS AB',
    paidDate: '2026-12-04',
    reference: 'TT20261204-8891',
    piNumbers: ['PI-2611-089'],
    receivingEntity: 'doon_hk',
    receivingAccount: '香港度昂 · HSBC',
    status: 'submitted',
    actor: '张妮妮',
    createdAt: '2026-12-05 14:20',
  },
  {
    id: 'demo-claim-2',
    isDemo: true,
    customer: 'C091 · Vista Europe（示例）',
    currency: 'EUR',
    amountCents: 1450000,
    payer: 'VISTA EUROPE GMBH',
    paidDate: '2026-12-05',
    reference: 'SEPA-20261205-332',
    piNumbers: ['PI-2611-076', 'PI-2611-082'],
    receivingEntity: 'doon_hk',
    receivingAccount: '香港度昂 · HSBC EUR',
    status: 'submitted',
    actor: '朱了青',
    createdAt: '2026-12-05 11:05',
  },
];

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
  onBack,
  onNavigate,
}: {
  data: any;
  onBack: () => void;
  onNavigate: WorkspaceNavigate;
}) {
  const teamId = useBusinessTeamScope()?.teamId || '';
  const today = useMemo(() => todayIso(), []);

  const piQuery = useQuery({
    queryKey: ['ar-order-pi-preview', data.me?.id, teamId, data.revision],
    queryFn: () => request('ar-order-pi-data' + (teamId ? '?teamId=' + encodeURIComponent(teamId) : '')),
  });
  const payQuery = useQuery({
    queryKey: ['ar-order-pi-payments-preview', data.me?.id, teamId, data.revision],
    queryFn: () => request('ar-order-pi-payments-data' + (teamId ? '?teamId=' + encodeURIComponent(teamId) : '')),
  });

  const [tab, setTab] = useState<PreviewTab>('board');
  const [aging, setAging] = useState<AgingKey>('all');
  const [search, setSearch] = useState('');
  const [piTypeFilter, setPiTypeFilter] = useState<'all' | 'prepayment' | 'receivable'>('all');

  // Interactive 3-step Create PI drawer state (read-only preview)
  const [showCreate, setShowCreate] = useState(false);
  const [draftType, setDraftType] = useState<'receivable' | 'prepayment'>('receivable');
  const [draftOrderId, setDraftOrderId] = useState('');
  const [draftPiNo, setDraftPiNo] = useState('PI-2612-NEW');
  const [draftFace, setDraftFace] = useState('10000.00');
  const [draftTerm, setDraftTerm] = useState('complete30');
  const [draftMethod, setDraftMethod] = useState('T/T 银行电汇');
  const [draftSeller, setDraftSeller] = useState('doon_hk');
  const [draftShowAuto, setDraftShowAuto] = useState(false);
  const [draftAddTerm, setDraftAddTerm] = useState(false);
  const [pdfPreviewUrl, setPdfPreviewUrl] = useState('');
  const [pdfFileName, setPdfFileName] = useState('');

  // Ivy dual-slip workbench state
  const [selectedClaimId, setSelectedClaimId] = useState('');
  const [ivyDate, setIvyDate] = useState(today);
  const [ivyNetAmount, setIvyNetAmount] = useState('');
  const [ivyBankRef, setIvyBankRef] = useState('');

  useEffect(() => () => { if (pdfPreviewUrl) URL.revokeObjectURL(pdfPreviewUrl); }, [pdfPreviewUrl]);

  const items: Row[] = piQuery.data?.items || [];
  const orders: Row[] = piQuery.data?.orders || [];
  const customers: Row[] = piQuery.data?.customers || [];
  const teams: Row[] = piQuery.data?.teams || [];
  const terms: Row[] = piQuery.data?.terms || [];
  const realClaims: Row[] = payQuery.data?.claims || [];
  const receipts: Row[] = payQuery.data?.receipts || [];

  const displayClaims = realClaims.length ? realClaims : DEMO_CLAIMS;
  const activeClaim = displayClaims.find(c => c.id === selectedClaimId) || displayClaims[0] || null;

  useEffect(() => {
    if (activeClaim) {
      setIvyNetAmount(activeClaim.amountCents ? (activeClaim.amountCents / 100).toFixed(2) : '');
      setIvyBankRef(activeClaim.reference ? `BANK-${activeClaim.reference}` : '');
    }
  }, [activeClaim?.id]);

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

  // Customer reconciliation summary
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

  // Selected order in Create PI drawer
  const selectedOrder = useMemo(() => orders.find(o => `${o.kind}:${o.id}` === draftOrderId) || orders[0] || null, [orders, draftOrderId]);
  const selectedCustomer = useMemo(() => customers.find(c => c.id === selectedOrder?.customerId) || null, [customers, selectedOrder]);
  const selectedTeam = useMemo(() => teams.find(t => t.customerIds?.includes(selectedCustomer?.id)) || teams[0] || null, [teams, selectedCustomer]);
  const matchingDeposits = useMemo(() => {
    if (draftType !== 'receivable' || !selectedOrder) return [];
    return items.filter(r => r.piType === 'prepayment' && r.status === 'registered' && r.kingdeeOrderNo === selectedOrder.orderNo && r.remainingDepositCents > 0);
  }, [draftType, selectedOrder, items]);
  const depositTotalCents = matchingDeposits.reduce((s, r) => s + (r.remainingDepositCents || 0), 0);
  const faceCents = Math.round((Number(draftFace) || 0) * 100);
  const netNewCents = Math.max(0, faceCents - (draftType === 'receivable' ? depositTotalCents : 0));

  const ivyDiff = activeClaim ? (Number(ivyNetAmount || 0) * 100) - (activeClaim.amountCents || 0) : 0;

  return (
    <div className="ar-preview-shell">
      {/* Top Preview Banner */}
      <div className="ar-preview-banner">
        <div className="ar-preview-banner-left">
          <span className="ar-preview-pill">新版界面 · 临时预览</span>
          <span>已接入 8797 真实应收数据（只读预览，不写入数据库），按 SOP V1.0 将 13 个旧页面收敛为 4 个岗位化视图</span>
        </div>
        <div className="ar-preview-banner-right">
          <Button size="sm" variant="outline" onClick={() => { void piQuery.refetch(); void payQuery.refetch(); }}>
            <RefreshCw size={13} />刷新数据
          </Button>
          <Button size="sm" variant="outline" onClick={onBack}>
            <ArrowLeft size={13} />返回旧版界面
          </Button>
          <Button size="sm" onClick={() => { setTab('pi'); setShowCreate(true); }}>
            <Plus size={14} />极速登记 PI
          </Button>
        </div>
      </div>

      {/* 4 Primary Role-based Tabs */}
      <div className="ar-preview-nav">
        <div className="ar-preview-tabs" role="tablist">
          <button type="button" className={`ar-preview-tab${tab === 'board' ? ' is-active' : ''}`} onClick={() => setTab('board')}>
            ① 应收看板与催收 <em>{openItems.length}</em>
          </button>
          <button type="button" className={`ar-preview-tab${tab === 'pi' ? ' is-active' : ''}`} onClick={() => setTab('pi')}>
            ② PI 台账与极速开单 <em>{items.length}</em>
          </button>
          <button type="button" className={`ar-preview-tab${tab === 'ivy' ? ' is-active' : ''}`} onClick={() => setTab('ivy')}>
            ③ 双水单查账与分配 <em className={displayClaims.length ? 'is-hot' : ''}>{displayClaims.length}</em>
          </button>
          <button type="button" className={`ar-preview-tab${tab === 'recon' ? ' is-active' : ''}`} onClick={() => setTab('recon')}>
            ④ 客户对账与财务核销 <em>{reconRows.length}</em>
          </button>
        </div>

        <div className="ar-preview-nav-right">
          <label className="ar-preview-search">
            <Search size={14} />
            <input placeholder="搜索 PI、客户、金蝶订单…" value={search} onChange={e => setSearch(e.target.value)} />
          </label>
          <Button size="sm" variant="outline" onClick={() => onNavigate('payment-terms')}>付款条件库</Button>
        </div>
      </div>

      {/* TAB 1: 应收看板与催收 (SOP 08-09) */}
      {tab === 'board' && (
        <div className="ar-preview-stack">
          <div className="ar-preview-kpis">
            <div className="ar-preview-kpi is-brand">
              <div className="ar-preview-kpi-top"><span>应收总额（含订金）</span><Wallet size={16} /></div>
              <strong>{currencySummary[0] ? fmtMoney(currencySummary[0].receivable, currencySummary[0].currency) : '暂无已登记 PI'}</strong>
              <span className="ar-preview-kpi-sub">
                {currencySummary.slice(1).map(c => fmtMoney(c.receivable, c.currency)).join(' · ') || `共 ${items.length} 张 PI · 同口径汇总`}
              </span>
            </div>
            <div className="ar-preview-kpi is-safe">
              <div className="ar-preview-kpi-top"><span>实收总额（Ivy 已确认）</span><CheckCircle2 size={16} /></div>
              <strong>{currencySummary[0] ? fmtMoney(currencySummary[0].received, currencySummary[0].currency) : '0.00'}</strong>
              <span className="ar-preview-kpi-sub">
                {currencySummary.slice(1).map(c => fmtMoney(c.received, c.currency)).join(' · ') || `公司收款流水 ${receipts.length} 笔`}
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
              <div className="ar-preview-kpi-top"><span>已报汇待 Ivy 查账</span><Clock3 size={16} /></div>
              <strong>{realClaims.filter(c => ['submitted', 'exception'].includes(c.status)).length}<small>笔</small></strong>
              <span className="ar-preview-kpi-sub">点击进入双水单查账台 · 确认前不减待收</span>
            </div>
            <div className="ar-preview-kpi">
              <div className="ar-preview-kpi-top"><span>待起算 / 补出货凭证</span><FileText size={16} /></div>
              <strong>{agingCounts.pending_start}<small>笔</small></strong>
              <span className="ar-preview-kpi-sub">SOP 03：缺起算事件不误判逾期</span>
            </div>
          </div>

          <section className="ar-preview-card">
            <div className="ar-preview-card-head">
              <h3>催收账龄队列（SOP 09 升级规则 · 命中 {boardRows.length} 笔）</h3>
              <span className="ar-preview-muted">点选账龄胶囊即可实时筛选下方待收明细</span>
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
                        <td><b>{r.piNo}</b><br /><small className="ar-preview-muted">{r.piType === 'prepayment' ? '预收订金 PI' : '出货应收 PI'}</small></td>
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
                        <td><Button size="sm" variant="outline" onClick={() => setTab('ivy')}>提交/查水单</Button></td>
                      </tr>
                    );
                  }) : (
                    <tr><td colSpan={10} style={{textAlign: 'center', padding: 28, color: 'var(--text-3)'}}>当前账龄范围暂无待收记录（点「极速登记 PI」可体验新版开单流程）</td></tr>
                  )}
                </tbody>
              </ExcelTable>
            </div>
          </section>
        </div>
      )}

      {/* TAB 2: PI 台账与左单右表极速开单 (SOP 02-04) */}
      {tab === 'pi' && (
        <div className="ar-preview-stack">
          {showCreate && (
            <section className="ar-preview-card">
              <div className="ar-preview-card-head">
                <h3>极速登记 PI（左 PDF 预览 + 右 3 步引导 · 自动带出基础字段）</h3>
                <Button size="sm" variant="outline" onClick={() => setShowCreate(false)}>收起开单区</Button>
              </div>

              <div className="ar-create-split">
                {/* Left: Real local PDF / Image preview */}
                <div className="ar-pdf-pane">
                  <div className="ar-pdf-pane-head">
                    <b>当版 PI PDF 预览（边看边核对）</b>
                    <label className="ar-pdf-upload-btn">
                      <Upload size={13} />选择本地 PDF/图片
                      <input
                        type="file"
                        accept=".pdf,image/*"
                        style={{display: 'none'}}
                        onChange={e => {
                          const f = e.target.files?.[0];
                          if (!f) return;
                          if (pdfPreviewUrl) URL.revokeObjectURL(pdfPreviewUrl);
                          setPdfPreviewUrl(URL.createObjectURL(f));
                          setPdfFileName(f.name);
                        }}
                      />
                    </label>
                  </div>
                  {pdfPreviewUrl ? (
                    <div className="ar-pdf-live">
                      <div className="ar-preview-muted" style={{marginBottom: 6}}>已加载：{pdfFileName}</div>
                      {pdfFileName.toLowerCase().endsWith('.pdf') ? (
                        <iframe src={pdfPreviewUrl} title="PI PDF 预览" style={{width: '100%', height: 420, border: '1px solid var(--border)', borderRadius: 8}} />
                      ) : (
                        <img src={pdfPreviewUrl} alt="PI 预览" style={{maxWidth: '100%', maxHeight: 420, borderRadius: 8}} />
                      )}
                    </div>
                  ) : (
                    <div className="ar-pdf-placeholder">
                      <FileText size={32} />
                      <b>拖入或点击右上角选择当版 PI PDF</b>
                      <p>选中文件后会直接固定在左侧实时预览，右侧只需 3 步核对金额与付款条款，不再来回切窗口盲打。</p>
                    </div>
                  )}
                </div>

                {/* Right: 3-step guided form connected to real 8797 orders/customers/terms */}
                <div className="ar-create-steps">
                  <div className="ar-step-card">
                    <div className="ar-step-title"><i>1</i>选择关联订单与 PI 类别（选完自动带出客户 / 业务组 / 币种 / 主体）</div>
                    <div className="ar-form-grid-3">
                      <label>
                        <span>PI 类别</span>
                        <select value={draftType} onChange={e => setDraftType(e.target.value as 'receivable' | 'prepayment')}>
                          <option value="receivable">出货应收 PI（尾款/结算）</option>
                          <option value="prepayment">预收款 PI（订金/发货前收款）</option>
                        </select>
                      </label>
                      <label style={{gridColumn: 'span 2'}}>
                        <span>关联已有订单（读取 8797 真实订单，共 {orders.length} 笔）</span>
                        <select value={draftOrderId} onChange={e => setDraftOrderId(e.target.value)}>
                          {orders.slice(0, 60).map(o => (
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
                      <span>客户：{selectedCustomer ? `${selectedCustomer.customerCode || ''} ${selectedCustomer.customer}` : '自动匹配'}</span>
                      <span>业务组：{selectedTeam?.name || '自动匹配'}</span>
                      <span>币种：{selectedOrder?.currency || 'USD'}</span>
                      <span>收款主体：{ENTITY_MAP[draftSeller]}</span>
                      <button type="button" className="text-link" onClick={() => setDraftShowAuto(v => !v)}>
                        {draftShowAuto ? '收起修改' : '需要修改默认项？'}
                      </button>
                    </div>
                    {draftShowAuto && (
                      <div className="ar-form-grid-3" style={{marginTop: 8}}>
                        <label>
                          <span>收款主体</span>
                          <select value={draftSeller} onChange={e => setDraftSeller(e.target.value)}>
                            {Object.entries(ENTITY_MAP).map(([id, name]) => <option key={id} value={id}>{name}</option>)}
                          </select>
                        </label>
                        <label><span>收款账户</span><input placeholder="按主体自动带入常用账户" /></label>
                        <label><span>客户 PO 号</span><input defaultValue={selectedOrder?.customerPO || ''} placeholder="自动带入或补充" /></label>
                      </div>
                    )}
                  </div>

                  <div className="ar-step-card">
                    <div className="ar-step-title"><i>2</i>核对票面金额与订金抵扣（SOP 02 防重复建账）</div>
                    <div className="ar-form-grid-3">
                      <label><span>PI 编号</span><input value={draftPiNo} onChange={e => setDraftPiNo(e.target.value)} /></label>
                      <label><span>PI 票面总额（{selectedOrder?.currency || 'USD'}）</span><input value={draftFace} onChange={e => setDraftFace(e.target.value)} /></label>
                      <label><span>开立 / 发送日期</span><input type="date" defaultValue={today} /></label>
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
                    <div className="ar-step-title" style={{justifyContent: 'space-between'}}>
                      <span style={{display: 'inline-flex', alignItems: 'center', gap: 8}}><i>3</i>付款条件、付款方式与自动到期日（SOP 03–04）</span>
                      <Button size="sm" variant="outline" onClick={() => setDraftAddTerm(v => !v)}>
                        {draftAddTerm ? '取消新增' : '+ 客服新增条款'}
                      </Button>
                    </div>
                    <div className="ar-form-grid-3">
                      <label>
                        <span>付款条件（读取真实条款库）</span>
                        <select value={draftTerm} onChange={e => setDraftTerm(e.target.value)}>
                          {terms.map(t => <option key={t.id} value={t.id}>{t.name}</option>)}
                        </select>
                      </label>
                      <label>
                        <span>付款方式（SOP 03 独立字段）</span>
                        <select value={draftMethod} onChange={e => setDraftMethod(e.target.value)}>
                          <option>T/T 银行电汇</option>
                          <option>L/C 信用证</option>
                          <option>PayPal / 信用卡</option>
                          <option>现金 / 支票</option>
                        </select>
                      </label>
                      <label>
                        <span>到期日（按起算事件自动算）</span>
                        <input readOnly value={draftTerm === 'cash' ? today : '待出货/出齐后自动起算'} style={{background: 'var(--subtle)'}} />
                      </label>
                    </div>
                    {draftAddTerm && (
                      <div className="ar-auto-strip" style={{marginTop: 8, background: '#FFF7EB', borderColor: '#FDE68A', color: '#92400E'}}>
                        SOP 04：客服可在此内联新增付款条款（中英文名 / 起算事件 / 天数 / 是否分期），标准规则直接复用，延长账期或质保条款提交财务与业务审批后生效。
                      </div>
                    )}
                  </div>

                  <div style={{display: 'flex', justifyContent: 'flex-end', gap: 8}}>
                    <Button variant="outline" onClick={() => setShowCreate(false)}>取消</Button>
                    <Button onClick={() => notify.success('当前为新版临时预览，确认设计后再接入正式保存接口')}>
                      确认登记并生效（演示）
                    </Button>
                  </div>
                </div>
              </div>
            </section>
          )}

          <section className="ar-preview-card">
            <div className="ar-preview-card-head">
              <h3>PI 台账（共 {piRows.length} 条真实记录）</h3>
              <div style={{display: 'flex', gap: 8, alignItems: 'center'}}>
                <div className="pmc-dash-seg">
                  {([['all', '全部'], ['prepayment', '预收订金 PI'], ['receivable', '出货应收 PI']] as const).map(([k, lbl]) => (
                    <button key={k} type="button" className={piTypeFilter === k ? 'is-active' : ''} onClick={() => setPiTypeFilter(k)}>{lbl}</button>
                  ))}
                </div>
                {!showCreate && <Button size="sm" onClick={() => setShowCreate(true)}><Plus size={14} />极速登记 PI</Button>}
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
                  </tr>
                </thead>
                <tbody>
                  {piRows.length ? piRows.map(r => (
                    <tr key={r.id}>
                      <td><b>{r.piNo}</b></td>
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
                      <td><span className="ar-badge is-gray">{r.status === 'registered' ? '已生效' : r.status === 'draft' ? '草稿' : r.status}</span></td>
                    </tr>
                  )) : (
                    <tr><td colSpan={12} style={{textAlign: 'center', padding: 28, color: 'var(--text-3)'}}>当前范围暂无 PI 记录，可点击上方「+ 极速登记 PI」预览左单右表开单体验</td></tr>
                  )}
                </tbody>
              </ExcelTable>
            </div>
          </section>
        </div>
      )}

      {/* TAB 3: 双水单查账与分配（Ivy 专属分屏台 SOP 05-07） */}
      {tab === 'ivy' && (
        <section className="ar-preview-card">
          <div className="ar-preview-card-head">
            <h3>双水单查账与 PI 分配（Ivy / 财务左右对照分屏）</h3>
            <span className="ar-preview-muted">
              {realClaims.length ? `已读取 ${realClaims.length} 笔真实报汇记录` : '当前 8797 暂无待查账报汇，以下展示 2 笔 SOP 演示样例供预览操作流'}
            </span>
          </div>

          <div className="ar-ivy-split">
            <div className="ar-ivy-list">
              <div className="ar-ivy-list-title">待查账队列（{displayClaims.length} 笔）</div>
              {displayClaims.map(c => (
                <button
                  key={c.id}
                  type="button"
                  className={`ar-ivy-item${activeClaim?.id === c.id ? ' is-active' : ''}`}
                  onClick={() => setSelectedClaimId(c.id)}
                >
                  <div className="ar-ivy-item-top">
                    <b>{c.customer || c.payer || '未标注客户'}</b>
                    <span className="ar-badge is-warn">{c.status === 'matched' ? '已确认' : '待查账'}</span>
                  </div>
                  <div className="ar-ivy-item-amt">{fmtMoney(c.amountCents, c.currency)}</div>
                  <div className="ar-preview-muted">关联 {(c.piNumbers || []).join('、') || '—'} · {c.actor || '客服'}</div>
                </button>
              ))}
            </div>

            {activeClaim && (
              <div className="ar-ivy-detail">
                <div className="ar-pipeline">
                  <span className="ar-pipe is-done">✓ 1. 客服已报汇</span>
                  <span>→</span>
                  <span className="ar-pipe is-curr">2. Ivy 核对银行确认</span>
                  <span>→</span>
                  <span className="ar-pipe">3. 分配至 PI</span>
                  <span>→</span>
                  <span className="ar-pipe">4. 金蝶已核销</span>
                </div>

                <div className="ar-dual-slips">
                  <div className="ar-slip-box">
                    <h4><span>客户汇款水单（客服上传）</span><span className="ar-badge is-blue">已提交查账</span></h4>
                    <div className="ar-slip-kv"><span>付款人</span><b>{activeClaim.payer || '—'}</b></div>
                    <div className="ar-slip-kv"><span>汇出日期</span><b>{activeClaim.paidDate || '—'}</b></div>
                    <div className="ar-slip-kv"><span>报汇金额</span><b>{fmtMoney(activeClaim.amountCents, activeClaim.currency)}</b></div>
                    <div className="ar-slip-kv"><span>汇款参考号</span><b>{activeClaim.reference || '—'}</b></div>
                    <div className="ar-slip-kv"><span>对应 PI</span><b>{(activeClaim.piNumbers || []).join('、') || '—'}</b></div>
                  </div>

                  <div className="ar-slip-box is-bank">
                    <h4><span>度昂银行收款水单（Ivy 核对填写）</span><span className="ar-badge is-safe">{ENTITY_MAP[activeClaim.receivingEntity] || activeClaim.receivingAccount || '收款主体'}</span></h4>
                    <div className="ar-form-grid-2">
                      <label><span>实际到账日期</span><input type="date" value={ivyDate} onChange={e => setIvyDate(e.target.value)} /></label>
                      <label><span>实际净入账（{activeClaim.currency}）</span><input value={ivyNetAmount} onChange={e => setIvyNetAmount(e.target.value)} /></label>
                    </div>
                    <label style={{display: 'grid', gap: 4, marginTop: 8, fontSize: 12}}>
                      <span>银行流水号（按主体 + 账户自动去重）</span>
                      <input value={ivyBankRef} onChange={e => setIvyBankRef(e.target.value)} />
                    </label>
                    {Math.abs(ivyDiff) >= 1 && (
                      <div className="ar-auto-strip" style={{marginTop: 8, background: '#FFF7EB', borderColor: '#FDE68A', color: '#92400E'}}>
                        实收与报汇存在差额 <b>{fmtMoney(Math.abs(ivyDiff), activeClaim.currency)}</b>（{ivyDiff < 0 ? '少付/疑似银行手续费，按净到账计实收，差额暂留待收' : '多付，超出部分暂挂余额'}）
                      </div>
                    )}
                  </div>
                </div>

                <div style={{display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 8}}>
                  <Button variant="outline" onClick={() => notify.info('预览模式：标记异常并退回客服补证')}>
                    信息不符 / 未到账 → 标记异常
                  </Button>
                  <div style={{display: 'flex', gap: 8}}>
                    <Button variant="outline" onClick={() => notify.success('预览模式：仅确认银行到账，稍后手动分配')}>
                      仅确认到账
                    </Button>
                    <Button onClick={() => notify.success('预览模式：已确认到账并直接分配至对应 PI')}>
                      ✓ 确认到账并一键分配
                    </Button>
                  </div>
                </div>
              </div>
            )}
          </div>
        </section>
      )}

      {/* TAB 4: 客户对账与财务核销 */}
      {tab === 'recon' && (
        <section className="ar-preview-card">
          <div className="ar-preview-card-head">
            <h3>客户对账与金蝶三方核销（按客户 + 主体 + 原币汇总）</h3>
            <span className="ar-preview-muted">SOP 08：不同币种分列统计，确保客户对账单同时列清未付订金与出货尾款</span>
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
    </div>
  );
}
