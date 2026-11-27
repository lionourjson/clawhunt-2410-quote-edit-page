/**
 * #2410 报价单编辑页（/sales/quotes/new?lead_id= 与 /sales/quotes/:id/edit）。
 *
 * 左侧输入区：产品行（产品类型+数量，或从房态选择空间单元——仅 vacant / reserved_by_me 可选）、
 * 租期月数、付款周期、租期起始日、附加折扣请求（百分比最多 2 位小数，提交换算 bp）、
 * 免租天数、备注。
 *
 * 右侧结果区：输入变化 400ms 防抖后调用 POST /api/sales/quotes/preview，
 * 展示后端返回的每行标准月租 / 规则折扣 / 成交月租 / 免租天数 / 合同总额 / 首年金额 /
 * 押金 / 让利率 / 规则版本号。前端不做任何金额计算——只把分值格式化为千位分隔货币字符串。
 *
 * 审批层级徽章：顾问权限内（绿）/ 需主管审批（橙）/ 需会长审批（红）/ 超出最大权限（灰，
 * 提交按钮禁用），徽章下方显示后端返回的路由说明；低于底价时额外显示告警。
 *
 * 按钮：保存草稿、提交审批（提交前弹窗展示审批链）。
 * 报价单状态为 pending_approval / approved / sent 时页面只读并显示「改版」按钮。
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { Alert, Button, Card, Dialog, DatePicker, Input, InputNumber, Select, Tag } from 'tdesign-react';
import PageState from '../components/PageState';
import { apiGet, apiPost } from '../api/client';
import { bpToPercentText, canSelectUnit, formatCents, isReadOnlyStatus, percentToBp, type QuoteStatus } from '../lib/quote';
import type { ApprovalChainStep, ApprovalTier, PreviewResponse } from '../mocks/handlers';
import type { Lead, PaymentCycle, Quote, QuoteRow, QuoteRowMode, RoomUnit, RoomUnitStatus } from '../mocks/data';

const { Option } = Select;

export const ROOM_UNIT_STATUS_TEXT: Record<RoomUnitStatus, string> = {
  vacant: '空置',
  reserved_by_me: '本人预留',
  occupied: '已入驻',
  reserved_by_other: '他客预留',
};

/** 徽章样式映射（纯展示映射；层级判定在后端）。TDesign Tag 的 theme 值域为 default/primary/success/warning/danger。 */
const TIER_THEME: Record<ApprovalTier, { theme: 'success' | 'warning' | 'danger' | 'default'; color: string }> = {
  consultant: { theme: 'success', color: 'var(--td-success-color, #2ba471)' },
  supervisor: { theme: 'warning', color: 'var(--td-warning-color, #e37318)' },
  director: { theme: 'danger', color: 'var(--td-error-color, #d54941)' },
  exceeds_max: { theme: 'default', color: 'var(--td-text-color-disabled, #a0a0a0)' },
};

const PAYMENT_CYCLE_OPTIONS: { value: PaymentCycle; label: string }[] = [
  { value: 'monthly', label: '月付' },
  { value: 'quarterly', label: '季付' },
  { value: 'yearly', label: '年付' },
];

const PRODUCT_TYPE_OPTIONS = [
  { value: 'hotdesk', label: '开放工位' },
  { value: 'meeting', label: '会议室时租' },
  { value: 'office', label: '私享办公室' },
];

interface QuoteForm {
  rows: QuoteRow[];
  lease_term_months: number;
  payment_cycle: PaymentCycle;
  lease_start_date: string;
  /** 折扣百分比原文（最多 2 位小数）；提交给 preview 前换算成 bp */
  discount_percent: string;
  rent_free_days: number;
  remarks: string;
}

const DEFAULT_FORM: QuoteForm = {
  rows: [{ mode: 'unit', unit_id: undefined, quantity: 1 }],
  lease_term_months: 12,
  payment_cycle: 'monthly',
  lease_start_date: '2027-01-01',
  discount_percent: '0',
  rent_free_days: 0,
  remarks: '',
};

const READONLY_STATUS_TEXT: Record<Exclude<QuoteStatus, 'draft'>, string> = {
  pending_approval: '待审批',
  approved: '已审批',
  sent: '已发送',
};

const STATUS_TEXT: Record<QuoteStatus, string> = {
  draft: '草稿',
  ...READONLY_STATUS_TEXT,
};

const DEBOUNCE_MS = 400;

export default function QuoteEditPage() {
  const { id } = useParams();
  const [searchParams] = useSearchParams();
  const leadId = searchParams.get('lead_id') ?? '';
  const navigate = useNavigate();

  const isNew = !id;
  const [loading, setLoading] = useState(isNew);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [lead, setLead] = useState<Lead | null>(null);
  const [units, setUnits] = useState<RoomUnit[]>([]);
  const [status, setStatus] = useState<QuoteStatus>('draft');

  const [form, setForm] = useState<QuoteForm>(DEFAULT_FORM);
  const [preview, setPreview] = useState<PreviewResponse | null>(null);
  const [previewError, setPreviewError] = useState<string | null>(null);
  const [previewing, setPreviewing] = useState(false);

  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [saveSuccess, setSaveSuccess] = useState(false);
  const [chainOpen, setChainOpen] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [submitSuccess, setSubmitSuccess] = useState(false);
  const [revising, setRevising] = useState(false);

  const previewTimer = useRef<number | null>(null);
  const previewSeq = useRef(0);

  const readOnly = isReadOnlyStatus(status);

  /* ---- 初始加载：房态（新建）或报价单详情（编辑） ---- */
  useEffect(() => {
    if (isNew) {
      apiGet<{ lead: Lead | null; units: RoomUnit[] }>(`/sales/rooms?lead_id=${encodeURIComponent(leadId)}`)
        .then((d) => {
          setLead(d.lead);
          setUnits(d.units);
          setForm((f) => ({ ...f, rows: [defaultRowFor(d.units)] }));
        })
        .catch((e: Error) => setLoadError(e.message))
        .finally(() => setLoading(false));
      return;
    }
    apiGet<{ quote: Quote; lead: Lead | null }>(`/sales/quotes/${encodeURIComponent(id)}`)
      .then((d) => {
        setLead(d.lead);
        setStatus(d.quote.status);
        setForm({
          rows: d.quote.rows,
          lease_term_months: d.quote.lease_term_months,
          payment_cycle: d.quote.payment_cycle,
          lease_start_date: d.quote.lease_start_date,
          discount_percent: bpToPercentText(d.quote.discount_bp),
          rent_free_days: d.quote.rent_free_days,
          remarks: d.quote.remarks,
        });
        return apiGet<{ lead: Lead | null; units: RoomUnit[] }>(`/sales/rooms?lead_id=${encodeURIComponent(d.quote.lead_id)}`).then((r) => {
          setLead(r.lead ?? d.lead);
          setUnits(r.units);
        });
      })
      .catch((e: Error) => setLoadError(e.message))
      .finally(() => setLoading(false));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id]);

  const defaultRowFor = (roomUnits: RoomUnit[]): QuoteRow => {
    const firstSelectable = roomUnits.find((u) => canSelectUnit(u.status as RoomUnitStatus));
    return firstSelectable ? { mode: 'unit', unit_id: firstSelectable.id, quantity: 1 } : { mode: 'type', product_type: 'hotdesk', quantity: 1 };
  };

  /* ---- 折扣校验：非负数字、最多 2 位小数；提交给后端前换算 bp ---- */
  const discountBp = useMemo(() => percentToBp(form.discount_percent), [form.discount_percent]);
  const discountInvalid = Number.isNaN(discountBp);

  /* ---- 预览请求（防抖 400ms）。前端只组装请求，不做金额计算。 ---- */
  const firePreview = useCallback(
    (current: QuoteForm) => {
      const seq = ++previewSeq.current;
      const bp = percentToBp(current.discount_percent);
      if (Number.isNaN(bp)) return;
      setPreviewing(true);
      setPreviewError(null);
      apiPost<Record<string, unknown>, PreviewResponse>('/sales/quotes/preview', {
        lead_id: leadId || undefined,
        rows: current.rows,
        lease_term_months: current.lease_term_months,
        payment_cycle: current.payment_cycle,
        lease_start_date: current.lease_start_date,
        discount_bp: bp,
        rent_free_days: current.rent_free_days,
        remarks: current.remarks,
      })
        .then((d) => {
          if (seq === previewSeq.current) setPreview(d);
        })
        .catch((e: Error) => {
          if (seq === previewSeq.current) setPreviewError(e.message);
        })
        .finally(() => {
          if (seq === previewSeq.current) setPreviewing(false);
        });
    },
    [leadId],
  );

  useEffect(() => {
    if (loading || loadError || readOnly || discountInvalid) return;
    if (previewTimer.current !== null) window.clearTimeout(previewTimer.current);
    previewTimer.current = window.setTimeout(() => firePreview(form), DEBOUNCE_MS);
    return () => {
      if (previewTimer.current !== null) window.clearTimeout(previewTimer.current);
    };
  }, [form, loading, loadError, readOnly, discountInvalid, firePreview]);

  /* ---- 表单更新 ---- */
  const updateRow = (index: number, patch: Partial<QuoteRow>) => {
    setForm((f) => ({ ...f, rows: f.rows.map((row, i) => (i === index ? { ...row, ...patch } : row)) }));
  };
  const addRow = () => setForm((f) => ({ ...f, rows: [...f.rows, defaultRowFor(units)] }));
  const removeRow = (index: number) =>
    setForm((f) => ({ ...f, rows: f.rows.length > 1 ? f.rows.filter((_, i) => i !== index) : f.rows }));

  /* ---- 保存草稿 ---- */
  const onSaveDraft = () => {
    if (discountInvalid) return;
    setSaving(true);
    setSaveError(null);
    setSaveSuccess(false);
    apiPost<Record<string, unknown>, { id: string }>('/sales/quotes/save', {
      id: isNew ? undefined : id,
      lead_id: leadId || undefined,
      rows: form.rows,
      lease_term_months: form.lease_term_months,
      payment_cycle: form.payment_cycle,
      lease_start_date: form.lease_start_date,
      discount_bp: discountBp,
      rent_free_days: form.rent_free_days,
      remarks: form.remarks,
    })
      .then(() => setSaveSuccess(true))
      .catch((e: Error) => setSaveError(e.message))
      .finally(() => setSaving(false));
  };

  /* ---- 提交审批：先弹窗展示后端返回的审批链 ---- */
  const onSubmitApproval = () => {
    setSubmitError(null);
    setSubmitSuccess(false);
    setChainOpen(true);
  };
  const confirmSubmit = () => {
    if (!preview) return;
    setSubmitting(true);
    apiPost<Record<string, unknown>, { id: string; status: QuoteStatus }>(`/sales/quotes/${encodeURIComponent(id ?? 'new')}/submit`, {
      rows: form.rows,
      lease_term_months: form.lease_term_months,
      payment_cycle: form.payment_cycle,
      lease_start_date: form.lease_start_date,
      discount_bp: discountBp,
      rent_free_days: form.rent_free_days,
      remarks: form.remarks,
    })
      .then(() => {
        setChainOpen(false);
        setSubmitSuccess(true);
      })
      .catch((e: Error) => {
        setChainOpen(false);
        setSubmitError(e.message);
      })
      .finally(() => setSubmitting(false));
  };

  /* ---- 只读态的「改版」：调 mock 修订接口生成新草稿并跳转 ---- */
  const onRevise = () => {
    setRevising(true);
    apiPost<Record<string, never>, { id: string }>(`/sales/quotes/${encodeURIComponent(id ?? '')}/revise`, {})
      .then((d) => navigate(`/sales/quotes/${encodeURIComponent(d.id)}/edit`))
      .catch(() => setRevising(false));
  };

  if (loading) {
    return <PageState loading error={null} isEmpty={false} />;
  }
  if (loadError) {
    return <PageState loading={false} error={loadError} isEmpty={false} onRetry={() => window.location.reload()} />;
  }

  const exceeded = preview?.approval_tier === 'exceeds_max';

  return (
    <div>
      <Card
        title={
          isNew ? '新建报价单' : `报价单 ${id}（${STATUS_TEXT[status]}）`
        }
        style={{ marginBottom: 16 }}
      >
        {lead && (
          <p data-testid="quote-lead" style={{ marginTop: 0 }}>
            线索：{lead.company} · 联系人：{lead.contact}（以上为虚构数据）
          </p>
        )}
        {readOnly && (
          <Alert
            theme="warning"
            message={`报价单状态为 ${status}（${READONLY_STATUS_TEXT[status as Exclude<QuoteStatus, 'draft'>]}），页面只读`}
            data-testid="quote-readonly-banner"
          />
        )}
        {!readOnly && discountInvalid && (
          <p role="alert" data-testid="quote-discount-error" style={{ color: 'var(--td-error-color, #d54941)' }}>
            附加折扣须为非负数字且最多 2 位小数（提交时换算为 bp 整数）
          </p>
        )}
      </Card>

      <div style={{ display: 'flex', gap: 16, alignItems: 'flex-start' }}>
        {/* 左侧输入区 */}
        <Card title="报价输入" style={{ flex: 1, minWidth: 0 }}>
          {form.rows.map((row, i) => (
            <div
              key={i}
              data-testid={`quote-row-${i}`}
              style={{ display: 'flex', gap: 8, marginBottom: 8, flexWrap: 'wrap', alignItems: 'center' }}
            >
              <span data-testid={`row-mode-${i}`}>
                <Select
                  value={row.mode}
                  disabled={readOnly}
                  style={{ width: 130 }}
                  onChange={(v) => {
                    const mode = v as QuoteRowMode;
                    updateRow(i, mode === 'unit' ? { mode, unit_id: defaultRowFor(units).unit_id, quantity: 1 } : { mode, product_type: 'hotdesk', quantity: 1 });
                  }}
                >
                  <Option value="type" label="按产品类型" />
                  <Option value="unit" label="按空间单元" />
                </Select>
              </span>
              {row.mode === 'type' ? (
                <>
                  <span data-testid={`row-product-type-${i}`}>
                    <Select
                      value={row.product_type}
                      disabled={readOnly}
                      style={{ width: 150 }}
                      onChange={(v) => updateRow(i, { product_type: v as string })}
                    >
                      {PRODUCT_TYPE_OPTIONS.map((t) => (
                        <Option key={t.value} value={t.value} label={t.label} />
                      ))}
                    </Select>
                  </span>
                  <span data-testid={`row-quantity-${i}`}>
                    <InputNumber
                      value={row.quantity}
                      min={1}
                      max={99}
                      disabled={readOnly}
                      style={{ width: 110 }}
                      onChange={(v) => updateRow(i, { quantity: Number(v) || 1 })}
                    />
                  </span>
                </>
              ) : (
                <>
                  <span data-testid={`row-unit-${i}`}>
                    <Select
                      value={row.unit_id}
                      disabled={readOnly}
                      style={{ width: 320 }}
                      filterable
                      onChange={(v) => updateRow(i, { unit_id: v as string, quantity: 1 })}
                    >
                      {units.map((u) => {
                        const selectable = canSelectUnit(u.status);
                        return (
                          <Option
                            key={u.id}
                            value={u.id}
                            label={`${u.name}（${ROOM_UNIT_STATUS_TEXT[u.status]} · ¥${formatCents(u.monthly_rent_cents)}/月）`}
                            disabled={!selectable}
                          >
                            <span>
                              {u.name}（{ROOM_UNIT_STATUS_TEXT[u.status]} · ¥{formatCents(u.monthly_rent_cents)}/月）{!selectable && ' —— 不可选'}
                            </span>
                          </Option>
                        );
                      })}
                    </Select>
                  </span>
                  <span data-testid={`row-unit-qty-${i}`}>
                    <InputNumber value={1} disabled style={{ width: 90 }} />
                  </span>
                </>
              )}
              {!readOnly && form.rows.length > 1 && (
                <Button variant="outline" theme="danger" disabled={readOnly} onClick={() => removeRow(i)} data-testid={`row-remove-${i}`}>
                  移除
                </Button>
              )}
            </div>
          ))}
          {!readOnly && (
            <Button variant="outline" theme="default" onClick={addRow} data-testid="quote-add-row" style={{ marginBottom: 12 }}>
              添加产品行
            </Button>
          )}

          <div style={{ display: 'flex', gap: 12, flexWrap: 'wrap', alignItems: 'flex-end' }}>
            <div>
              <div style={{ marginBottom: 4 }}>租期（月）</div>
              <span data-testid="quote-lease-term">
                <InputNumber
                  value={form.lease_term_months}
                  min={1}
                  max={60}
                  disabled={readOnly}
                  style={{ width: 140 }}
                  onChange={(v) => setForm((f) => ({ ...f, lease_term_months: Number(v) || 1 }))}
                />
              </span>
            </div>
            <div>
              <div style={{ marginBottom: 4 }}>付款周期</div>
              <span data-testid="quote-payment-cycle">
                <Select
                  value={form.payment_cycle}
                  disabled={readOnly}
                  style={{ width: 140 }}
                  onChange={(v) => setForm((f) => ({ ...f, payment_cycle: v as PaymentCycle }))}
                >
                  {PAYMENT_CYCLE_OPTIONS.map((o) => (
                    <Option key={o.value} value={o.value} label={o.label} />
                  ))}
                </Select>
              </span>
            </div>
            <div>
              <div style={{ marginBottom: 4 }}>租期起始日</div>
              <span data-testid="quote-lease-start">
                <DatePicker
                  value={form.lease_start_date}
                  disabled={readOnly}
                  style={{ width: 160 }}
                  disableDate={() => false}
                  onChange={(v: unknown) => setForm((f) => ({ ...f, lease_start_date: String(v ?? '') }))}
                />
              </span>
            </div>
            <div>
              <div style={{ marginBottom: 4 }}>附加折扣请求（%，最多 2 位小数）</div>
              <span data-testid="quote-discount">
                <Input
                  value={form.discount_percent}
                  disabled={readOnly}
                  style={{ width: 180 }}
                  placeholder="如 5.25 → 提交 525bp"
                  status={discountInvalid ? 'error' : undefined}
                  onChange={(v) => setForm((f) => ({ ...f, discount_percent: v }))}
                />
              </span>
            </div>
            <div>
              <div style={{ marginBottom: 4 }}>附加免租天数</div>
              <span data-testid="quote-rent-free">
                <InputNumber
                  value={form.rent_free_days}
                  min={0}
                  max={365}
                  disabled={readOnly}
                  style={{ width: 140 }}
                  onChange={(v) => setForm((f) => ({ ...f, rent_free_days: Number(v) || 0 }))}
                />
              </span>
            </div>
            <div style={{ flex: '1 1 200px' }}>
              <div style={{ marginBottom: 4 }}>备注</div>
              <span data-testid="quote-remarks">
                <Input
                  value={form.remarks}
                  disabled={readOnly}
                  placeholder="备注（虚构）"
                  onChange={(v) => setForm((f) => ({ ...f, remarks: v }))}
                />
              </span>
            </div>
          </div>

          {!readOnly && (
            <div style={{ marginTop: 16, display: 'flex', gap: 12, alignItems: 'center' }}>
              <Button variant="outline" onClick={onSaveDraft} disabled={saving || discountInvalid} data-testid="save-draft-btn">
                {saving ? '保存中...' : '保存草稿'}
              </Button>
              <Button theme="primary" onClick={onSubmitApproval} disabled={exceeded || discountInvalid || !preview} data-testid="submit-approval-btn">
                提交审批
              </Button>
              {saveSuccess && (
                <span data-testid="quote-save-success" style={{ color: 'var(--td-success-color, #2ba471)' }}>
                  草稿已保存
                </span>
              )}
              {saveError && (
                <span role="alert" data-testid="quote-save-error" style={{ color: 'var(--td-error-color, #d54941)' }}>
                  {saveError}
                </span>
              )}
              {submitSuccess && (
                <span data-testid="quote-submit-success" style={{ color: 'var(--td-success-color, #2ba471)' }}>
                  已提交审批
                </span>
              )}
              {submitError && (
                <span role="alert" data-testid="quote-submit-error" style={{ color: 'var(--td-error-color, #d54941)' }}>
                  {submitError}
                </span>
              )}
            </div>
          )}
          {readOnly && (
            <div style={{ marginTop: 16 }}>
              <Button theme="primary" onClick={onRevise} disabled={revising} data-testid="revise-btn">
                改版
              </Button>
            </div>
          )}
        </Card>

        {/* 右侧结果区：所有数值都来自 preview 接口响应 */}
        <Card title="试算结果（后端 preview 返回）" style={{ width: 460, flexShrink: 0 }} data-testid="preview-panel">
          <PageState loading={previewing && !preview} error={previewError} isEmpty={false} />
          {preview && (
            <div data-testid="preview-body">
              {preview.below_floor_price && (
                <Alert
                  theme="error"
                  message={`报价低于底价（底价 ¥${formatCents(preview.floor_price_cents)}/月），请调整后重新提交`}
                  data-testid="floor-alert"
                  style={{ marginBottom: 12 }}
                />
              )}
              <div style={{ marginBottom: 12 }} data-testid="tier-badge-wrap">
                <Tag theme={TIER_THEME[preview.approval_tier].theme} data-testid="tier-badge" size="large">
                  {preview.tier_label}
                </Tag>
                <p data-testid="tier-routing" style={{ margin: '8px 0 0', color: TIER_THEME[preview.approval_tier].color }}>
                  {preview.routing_description}
                </p>
              </div>
              <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 13 }}>
                <tbody>
                  {preview.rows.map((r) => (
                    <RowBlock key={r.row_index} index={r.row_index} label={r.product_label} standard={r.standard_monthly_rent_cents} discount={r.rule_discount_cents} final={r.final_monthly_rent_cents} />
                  ))}
                  <ValueRow label="免租天数" testId="pv-rent-free" text={`${preview.rent_free_days} 天`} />
                  <ValueRow label="合同总额" testId="pv-total" text={`¥${formatCents(preview.total_contract_value_cents)}`} />
                  <ValueRow label="首年金额" testId="pv-first-year" text={`¥${formatCents(preview.first_year_amount_cents)}`} />
                  <ValueRow label="押金（押三月）" testId="pv-deposit" text={`¥${formatCents(preview.deposit_cents)}`} />
                  <ValueRow label="让利率" testId="pv-concession" text={`${bpToPercentText(preview.concession_rate_bp)}%（${preview.concession_rate_bp}bp）`} />
                  <ValueRow label="规则版本号" testId="pv-rule-version" text={preview.rule_version} />
                </tbody>
              </table>
            </div>
          )}
        </Card>
      </div>

      {/* 提交审批弹窗：展示后端返回的审批链 */}
      <Dialog
        visible={chainOpen}
        header="提交审批"
        width={420}
        data-testid="approval-chain-modal"
        onCancel={() => setChainOpen(false)}
        onConfirm={confirmSubmit}
        confirmBtn={submitting ? '提交中...' : '确认提交'}
      >
        <div>
          <p style={{ marginTop: 0 }}>提交后按以下审批链流转：</p>
          {(preview?.approval_chain ?? []).length === 0 ? (
            <p data-testid="approval-chain-empty">当前让利率超出最大权限，无法提交。</p>
          ) : (
            (preview?.approval_chain ?? []).map((step: ApprovalChainStep) => (
              <p key={step.order} data-testid="approval-chain-item" style={{ margin: '6px 0' }}>
                {step.order}. {step.role} {step.name} —— {step.action}
              </p>
            ))
          )}
        </div>
      </Dialog>
    </div>
  );
}

function RowBlock(props: { index: number; label: string; standard: number; discount: number; final: number }) {
  return (
    <>
      <tr>
        <td colSpan={2} style={{ paddingTop: 8, fontWeight: 600 }}>
          第 {props.index + 1} 行：{props.label}
        </td>
      </tr>
      <ValueRow label="标准月租" testId={`pv-row-${props.index}-standard`} text={`¥${formatCents(props.standard)}`} />
      <ValueRow label="规则折扣" testId={`pv-row-${props.index}-discount`} text={`-¥${formatCents(props.discount)}`} />
      <ValueRow label="成交月租" testId={`pv-row-${props.index}-final`} text={`¥${formatCents(props.final)}`} />
    </>
  );
}

function ValueRow(props: { label: string; testId: string; text: string }) {
  return (
    <tr>
      <td style={{ padding: '4px 0', color: 'var(--td-text-color-secondary, #666)', width: '45%' }}>{props.label}</td>
      <td style={{ padding: '4px 0', textAlign: 'right' }} data-testid={props.testId}>
        {props.text}
      </td>
    </tr>
  );
}
