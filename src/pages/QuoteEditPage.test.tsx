import { describe, expect, it, afterEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { http, HttpResponse } from 'msw';
import QuoteEditPage, { ROOM_UNIT_STATUS_TEXT } from './QuoteEditPage';
import { server } from '../setupTests';
import { formatCents } from '../lib/quote';
import type { PreviewResponse } from '../mocks/handlers';
import type { PreviewRequest } from '../mocks/handlers';

/** 必须用 Routes 包页面组件，否则 useParams 拿不到 id（jsdom 下无真实 URL 段） */
function renderAt(path: string) {
  return render(
    <MemoryRouter initialEntries={[path]}>
      <Routes>
        <Route path="/sales/quotes/new" element={<QuoteEditPage />} />
        <Route path="/sales/quotes/:id/edit" element={<QuoteEditPage />} />
      </Routes>
    </MemoryRouter>,
  );
}

/** 测试用固定 preview 响应（验收1：渲染值必须等于 mock 响应值） */
const FIXED_PREVIEW: PreviewResponse = {
  rows: [
    {
      row_index: 0,
      product_label: '空间单元 A-101 · 私享办公室（8 工位）',
      standard_monthly_rent_cents: 1280000,
      rule_discount_cents: 64000,
      final_monthly_rent_cents: 1216000,
    },
  ],
  rent_free_days: 30,
  total_contract_value_cents: 14592000,
  first_year_amount_cents: 14592000,
  deposit_cents: 3648000,
  concession_rate_bp: 575,
  rule_version: 'RULE-TEST-v1',
  approval_tier: 'consultant',
  tier_label: '顾问权限内',
  routing_description: '让利率在顾问权限范围内，无需审批，保存后可直接发送',
  approval_chain: [{ order: 1, role: '销售顾问', name: '苏珊（虚构）', action: '提交并直接生效' }],
  below_floor_price: false,
  floor_price_cents: 1024000,
};

/** 覆盖 preview 接口：固定响应 + 记录请求次数与请求体 */
function interceptPreview(responses?: Partial<PreviewResponse>) {
  const calls: { count: number; bodies: PreviewRequest[] } = { count: 0, bodies: [] };
  server.use(
    http.post('*/api/sales/quotes/preview', async ({ request }) => {
      calls.count += 1;
      calls.bodies.push((await request.json()) as PreviewRequest);
      return HttpResponse.json({ code: 0, data: { ...FIXED_PREVIEW, ...responses } });
    }),
  );
  return calls;
}

function setInputValue(testId: string, value: string) {
  const wrapper = screen.getByTestId(testId);
  const input = wrapper.querySelector('input') as HTMLInputElement;
  fireEvent.change(input, { target: { value } });
}

/** 输入控件是否禁用：TDesign 的 data-testid 落在包装元素上，按内部 input 的 disabled
 *  属性或包装元素（自身/后代/祖先）的 t-is-disabled 类判断。 */
function expectInputDisabled(testId: string) {
  const wrapper = screen.getByTestId(testId);
  const input = wrapper.querySelector('input') as HTMLInputElement | null;
  const disabled =
    input?.disabled === true ||
    wrapper.classList.contains('t-is-disabled') ||
    wrapper.querySelector('.t-is-disabled') !== null ||
    wrapper.closest('.t-is-disabled') !== null;
  expect(disabled).toBe(true);
}

/** 按钮是否禁用：TDesign Button 的 data-testid 可能落在包装元素上，
 *  按（内部）button 的 disabled 属性或 t-is-disabled 类判断。 */
function expectBtnDisabled(testId: string, disabled: boolean) {
  const el = screen.getByTestId(testId);
  const native = (el.tagName === 'BUTTON' ? el : el.querySelector('button')) as HTMLButtonElement | null;
  const actually =
    native?.disabled === true ||
    el.classList.contains('t-is-disabled') ||
    el.querySelector('.t-is-disabled') !== null ||
    el.closest('.t-is-disabled') !== null;
  expect(actually).toBe(disabled);
}

afterEach(() => {
  window.history.replaceState(null, '', '/');
});

describe('验收1：结果区所有数值都来自 preview 接口响应，前端不做金额计算', () => {
  it('渲染的每个数值与 mock 响应值逐项相等（分 → 千位分隔货币串，不做计算）', async () => {
    interceptPreview();
    renderAt('/sales/quotes/new?lead_id=lead-1001');
    await waitFor(() => expect(screen.getByTestId('pv-total')).toBeInTheDocument());
    // 逐项断言：渲染值 = formatCents(响应里的分值)，不是前端算出来的
    expect(screen.getByTestId('pv-row-0-standard').textContent).toBe(`¥${formatCents(1280000)}`);
    expect(screen.getByTestId('pv-row-0-standard').textContent).toBe('¥12,800.00');
    expect(screen.getByTestId('pv-row-0-discount').textContent).toBe(`-¥${formatCents(64000)}`);
    expect(screen.getByTestId('pv-row-0-final').textContent).toBe('¥12,160.00');
    expect(screen.getByText('成交月租')).toBeInTheDocument();
    expect(screen.getByTestId('pv-rent-free').textContent).toBe('30 天');
    expect(screen.getByTestId('pv-total').textContent).toBe('¥145,920.00');
    expect(screen.getByTestId('pv-first-year').textContent).toBe('¥145,920.00');
    expect(screen.getByTestId('pv-deposit').textContent).toBe('¥36,480.00');
    expect(screen.getByTestId('pv-concession').textContent).toBe('5.75%（575bp）');
    expect(screen.getByTestId('pv-rule-version').textContent).toBe('RULE-TEST-v1');
    // 行标题用响应里的 product_label
    expect(screen.getByText(/空间单元 A-101 · 私享办公室（8 工位）/)).toBeInTheDocument();
  });

  it('修改折扣后渲染值随之变为新响应值（不做本地计算）', async () => {
    interceptPreview({
      total_contract_value_cents: 9800000,
      concession_rate_bp: 3000,
      approval_tier: 'director',
      tier_label: '需会长审批',
    });
    renderAt('/sales/quotes/new?lead_id=lead-1001');
    await waitFor(() => expect(screen.getByTestId('pv-total')).toBeInTheDocument());
    setInputValue('quote-remarks', '第二版');
    await waitFor(() => expect(screen.getByTestId('pv-total').textContent).toBe('¥98,000.00'));
    expect(screen.getByTestId('pv-concession').textContent).toBe('30.00%（3000bp）');
    expect(screen.getByTestId('tier-badge').textContent).toBe('需会长审批');
  });
});

describe('验收2：连续输入时 400ms 防抖窗口内只发 1 次 preview 请求', () => {
  it('初始 1 次；窗口内连续改 3 次备注只再发 1 次', async () => {
    const calls = interceptPreview();
    renderAt('/sales/quotes/new?lead_id=lead-1001');
    // 初始加载后的第一次 preview
    await waitFor(() => expect(calls.count).toBe(1));
    // 400ms 防抖窗口内连续输入 3 次
    setInputValue('quote-remarks', 'a');
    setInputValue('quote-remarks', 'ab');
    setInputValue('quote-remarks', 'abc');
    await waitFor(() => expect(calls.count).toBe(2), { timeout: 3000 });
    // 再等一小段时间，确认没有额外的请求
    await new Promise((r) => setTimeout(r, 300));
    expect(calls.count).toBe(2);
    // 最后一次请求体携带最后一次输入
    expect(calls.bodies[1].remarks).toBe('abc');
  });

  it('折扣百分比以 bp 整数进请求体：5.25% → 525bp；默认行取第一个可选单元 A-101', async () => {
    const calls = interceptPreview();
    renderAt('/sales/quotes/new?lead_id=lead-1001');
    await waitFor(() => expect(calls.count).toBe(1));
    setInputValue('quote-discount', '5.25');
    await waitFor(() => expect(calls.count).toBe(2));
    expect(calls.bodies[1].discount_bp).toBe(525);
    expect(calls.bodies[0].rows?.[0]).toMatchObject({ mode: 'unit', unit_id: 'A-101' });
  });

  it('reserved_by_me 的房态选项文案为本人预留', () => {
    expect(ROOM_UNIT_STATUS_TEXT.reserved_by_me).toBe('本人预留');
  });

  it('折扣三位小数非法时显示校验错误且不发 preview', async () => {
    const calls = interceptPreview();
    renderAt('/sales/quotes/new?lead_id=lead-1001');
    await waitFor(() => expect(calls.count).toBe(1));
    setInputValue('quote-discount', '5.256');
    await waitFor(() => expect(screen.getByTestId('quote-discount-error')).toBeInTheDocument());
    await new Promise((r) => setTimeout(r, 600));
    expect(calls.count).toBe(1);
  });
});

describe('验收3：超过最大权限时提交按钮禁用', () => {
  it('preview 返回 exceeds_max：徽章灰色文案 + 提交按钮 disabled + 路由说明可见', async () => {
    window.history.replaceState(null, '', '?tier=exceeds_max');
    interceptPreview({ approval_tier: 'exceeds_max', tier_label: '超出最大权限', routing_description: '让利率超出最大权限，不允许提交，请调整折扣、免租或产品组合', approval_chain: [] });
    renderAt('/sales/quotes/new?lead_id=lead-1001');
    await waitFor(() => expect(screen.getByTestId('pv-total')).toBeInTheDocument());
    expect(screen.getByTestId('tier-badge').textContent).toBe('超出最大权限');
    expect(screen.getByTestId('tier-routing').textContent).toContain('不允许提交');
    expectBtnDisabled('submit-approval-btn', true);
  });

  it('顾问权限内提交按钮可用（对照）', async () => {
    window.history.replaceState(null, '', '?tier=consultant');
    interceptPreview();
    renderAt('/sales/quotes/new?lead_id=lead-1001');
    await waitFor(() => expect(screen.getByTestId('pv-total')).toBeInTheDocument());
    expectBtnDisabled('submit-approval-btn', false);
    expect(screen.getByTestId('tier-badge').textContent).toBe('顾问权限内');
  });

  it('主管层级：橙色徽章文案与路由说明', async () => {
    window.history.replaceState(null, '', '?tier=supervisor');
    interceptPreview({ approval_tier: 'supervisor', tier_label: '需主管审批', routing_description: '让利率超过顾问权限，需销售主管审批后生效' });
    renderAt('/sales/quotes/new?lead_id=lead-1001');
    await waitFor(() => expect(screen.getByTestId('pv-total')).toBeInTheDocument());
    expect(screen.getByTestId('tier-badge').textContent).toBe('需主管审批');
    expect(screen.getByTestId('tier-routing').textContent).toContain('销售主管');
  });
});

describe('验收4：只读模式所有输入控件禁用并显示「改版」按钮', () => {
  it('pending_approval 的报价单：横幅 + 全部输入禁用 + 改版按钮', async () => {
    renderAt('/sales/quotes/q-2002/edit');
    await waitFor(() => expect(screen.getByTestId('quote-readonly-banner')).toBeInTheDocument());
    expect(screen.getByTestId('quote-readonly-banner').textContent).toContain('pending_approval');
    expect(screen.getByTestId('quote-readonly-banner').textContent).toContain('只读');
    expectInputDisabled('quote-lease-term');
    expectInputDisabled('quote-payment-cycle');
    expectInputDisabled('quote-discount');
    expectInputDisabled('quote-rent-free');
    expectInputDisabled('quote-remarks');
    // q-2002 的产品行是「按产品类型」模式
    expectInputDisabled('row-mode-0');
    expectInputDisabled('row-product-type-0');
    expectInputDisabled('row-quantity-0');
    // 只读态没有保存/提交按钮，有改版按钮
    expect(screen.queryByTestId('save-draft-btn')).not.toBeInTheDocument();
    expect(screen.queryByTestId('submit-approval-btn')).not.toBeInTheDocument();
    expect(screen.getByTestId('revise-btn')).toBeInTheDocument();
    expect(screen.getByTestId('revise-btn').textContent).toBe('改版');
  });

  it('草稿状态（q-2001）可编辑：加载已有折扣 5.00% 且无只读横幅', async () => {
    interceptPreview();
    renderAt('/sales/quotes/q-2001/edit');
    await waitFor(() => expect(screen.getByTestId('pv-total')).toBeInTheDocument());
    expect(screen.queryByTestId('quote-readonly-banner')).not.toBeInTheDocument();
    const discountInput = screen.getByTestId('quote-discount').querySelector('input') as HTMLInputElement;
    expect(discountInput.value).toBe('5.00');
    expect(screen.getByTestId('save-draft-btn')).toBeInTheDocument();
  });
});

describe('其他范围项：底价告警、审批链弹窗、保存草稿', () => {
  it('低于底价时显示告警（响应 below_floor_price=true）', async () => {
    window.history.replaceState(null, '', '?floor=1');
    interceptPreview({ below_floor_price: true, floor_price_cents: 1024000 });
    renderAt('/sales/quotes/new?lead_id=lead-1001');
    await waitFor(() => expect(screen.getByTestId('floor-alert')).toBeInTheDocument());
    expect(screen.getByTestId('floor-alert').textContent).toContain('低于底价');
    expect(screen.getByTestId('floor-alert').textContent).toContain('¥10,240.00');
  });

  it('提交审批前弹窗展示后端返回的审批链，确认后提交成功', async () => {
    window.history.replaceState(null, '', '?tier=director');
    interceptPreview({
      approval_tier: 'director',
      tier_label: '需会长审批',
      approval_chain: [
        { order: 1, role: '销售顾问', name: '苏珊（虚构）', action: '提交审批' },
        { order: 2, role: '销售主管', name: '何桐（虚构）', action: '初审折扣与免租' },
        { order: 3, role: '空间会长', name: '聂川（虚构）', action: '终审让利率' },
      ],
    });
    renderAt('/sales/quotes/new?lead_id=lead-1001');
    await waitFor(() => expect(screen.getByTestId('pv-total')).toBeInTheDocument());
    fireEvent.click(screen.getByTestId('submit-approval-btn'));
    await waitFor(() => expect(screen.getByTestId('approval-chain-modal')).toBeInTheDocument());
    const items = screen.getAllByTestId('approval-chain-item');
    expect(items).toHaveLength(3);
    expect(items[2].textContent).toContain('聂川（虚构）');
    fireEvent.click(screen.getByText('确认提交'));
    await waitFor(() => expect(screen.getByTestId('quote-submit-success')).toBeInTheDocument());
  });

  it('保存草稿成功显示「草稿已保存」', async () => {
    interceptPreview();
    renderAt('/sales/quotes/new?lead_id=lead-1001');
    await waitFor(() => expect(screen.getByTestId('pv-total')).toBeInTheDocument());
    fireEvent.click(screen.getByTestId('save-draft-btn'));
    await waitFor(() => expect(screen.getByTestId('quote-save-success')).toBeInTheDocument());
    expect(screen.getByTestId('quote-save-success').textContent).toBe('草稿已保存');
  });
});
