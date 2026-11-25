import { http, HttpResponse, delay } from 'msw';
import { config } from '../config';
import {
  LEADS,
  MEMBERS,
  DEMO_TAGS,
  PRODUCT_TYPES,
  QUOTES,
  ROOM_UNITS,
  type Member,
  type Quote,
  type QuoteRow,
  type RoomUnit,
  type TagNode,
} from './data';
import { moveNode } from '../lib/treeUtils';
import { canSelectUnit } from '../lib/quote';
import type { MockScenario } from './scenario';

/**
 * MSW 请求处理器。场景（success/empty/error/slow）由初始化方注入：
 * - 浏览器端：启动时按 URL ?mock= 参数解析（见 src/mocks/browser.ts）
 * - Vitest 端：默认 success，需要其它场景时用 server.use 覆盖（见各测试文件）
 */
export interface HandlerOptions {
  scenario: MockScenario;
  slowDelayMs?: number;
}

/** 标签树的可变副本：拖拽保存接口演示"改动被持久化"（仅在当前页面会话内） */
let tagStore: TagNode[] = DEMO_TAGS;

function fail() {
  return HttpResponse.json({ code: 1, message: '服务异常（mock 演示）' }, { status: 500 });
}

export function createHandlers(handlerOptions: HandlerOptions) {
  const { scenario, slowDelayMs = 3000 } = handlerOptions;
  const maybeSlow = async () => {
    if (scenario === 'slow') await delay(slowDelayMs);
  };

  return [
    http.get(`${config.apiBaseUrl}/members`, async ({ request }) => {
      await maybeSlow();
      if (scenario === 'error') return fail();
      const url = new URL(request.url);
      const keyword = (url.searchParams.get('keyword') ?? '').trim();
      const status = url.searchParams.get('status') ?? '';
      const page = Math.max(1, Number(url.searchParams.get('page') ?? 1));
      const pageSize = Math.max(1, Number(url.searchParams.get('pageSize') ?? 10));
      let list = MEMBERS;
      if (keyword) list = list.filter((m) => m.name.includes(keyword) || m.phone.includes(keyword));
      if (status) list = list.filter((m) => m.status === status);
      const total = scenario === 'empty' ? 0 : list.length;
      const paged = scenario === 'empty' ? [] : list.slice((page - 1) * pageSize, page * pageSize);
      return HttpResponse.json({ code: 0, data: { list: paged, total } });
    }),

    http.post(`${config.apiBaseUrl}/members`, async ({ request }) => {
      await maybeSlow();
      if (scenario === 'error') return fail();
      const body = (await request.json()) as Partial<Member>;
      if (!body?.name || typeof body.balance_cents !== 'number') {
        return HttpResponse.json({ code: 1, message: '参数缺失（mock 演示）' }, { status: 400 });
      }
      return HttpResponse.json(
        { code: 0, data: { id: `m-${Date.now()}`, ...body, org_id: 'org-demo-001', created_at: '2026-11-18 00:00:00' } },
        { status: 201 },
      );
    }),

    http.get(`${config.apiBaseUrl}/tags`, async () => {
      await maybeSlow();
      if (scenario === 'error') return fail();
      return HttpResponse.json({ code: 0, data: scenario === 'empty' ? [] : tagStore });
    }),

    http.post(`${config.apiBaseUrl}/tags/move`, async ({ request }) => {
      await maybeSlow();
      if (scenario === 'error') return fail();
      const body = (await request.json()) as { id?: string; targetId?: string; position?: 'before' | 'after' | 'inside' };
      if (!body?.id || !body?.targetId || !body?.position) {
        return HttpResponse.json({ code: 1, message: '参数缺失（mock 演示）' }, { status: 400 });
      }
      tagStore = moveNode(tagStore, body.id, body.targetId, body.position);
      return HttpResponse.json({ code: 0, data: tagStore });
    }),
    ...quoteHandlers(handlerOptions),
  ];
}

export const handlers = createHandlers({ scenario: 'success' });

/* ===================== #2410 报价单编辑页 mock 接口 ===================== */

export type ApprovalTier = 'consultant' | 'supervisor' | 'director' | 'exceeds_max';

export interface ApprovalChainStep {
  order: number;
  role: string;
  name: string;
  action: string;
}

export interface PreviewRowResult {
  row_index: number;
  product_label: string;
  standard_monthly_rent_cents: number;
  rule_discount_cents: number;
  final_monthly_rent_cents: number;
}

export interface PreviewResponse {
  rows: PreviewRowResult[];
  rent_free_days: number;
  total_contract_value_cents: number;
  first_year_amount_cents: number;
  deposit_cents: number;
  concession_rate_bp: number;
  rule_version: string;
  approval_tier: ApprovalTier;
  tier_label: string;
  routing_description: string;
  approval_chain: ApprovalChainStep[];
  below_floor_price: boolean;
  floor_price_cents: number;
}

export interface PreviewRequest {
  lead_id?: string;
  rows?: QuoteRow[];
  lease_term_months?: number;
  payment_cycle?: string;
  lease_start_date?: string;
  discount_bp?: number;
  rent_free_days?: number;
  remarks?: string;
}

const TIER_META: Record<ApprovalTier, { label: string; description: string; chain: ApprovalChainStep[] }> = {
  consultant: {
    label: '顾问权限内',
    description: '让利率在顾问权限范围内，无需审批，保存后可直接发送',
    chain: [{ order: 1, role: '销售顾问', name: '苏珊（虚构）', action: '提交并直接生效' }],
  },
  supervisor: {
    label: '需主管审批',
    description: '让利率超过顾问权限，需销售主管审批后生效',
    chain: [
      { order: 1, role: '销售顾问', name: '苏珊（虚构）', action: '提交审批' },
      { order: 2, role: '销售主管', name: '何桐（虚构）', action: '审批折扣与免租' },
    ],
  },
  director: {
    label: '需会长审批',
    description: '让利率超过主管权限，需空间会长审批后生效',
    chain: [
      { order: 1, role: '销售顾问', name: '苏珊（虚构）', action: '提交审批' },
      { order: 2, role: '销售主管', name: '何桐（虚构）', action: '初审折扣与免租' },
      { order: 3, role: '空间会长', name: '聂川（虚构）', action: '终审让利率' },
    ],
  },
  exceeds_max: {
    label: '超出最大权限',
    description: '让利率超出最大权限，不允许提交，请调整折扣、免租或产品组合',
    chain: [],
  },
};

/** 判定审批层级（mock 规则：按让利率 bp 分档）。真实判定在后端，这里只是 mock。 */
function tierForConcession(concessionRateBp: number): ApprovalTier {
  if (concessionRateBp <= 500) return 'consultant';
  if (concessionRateBp <= 1500) return 'supervisor';
  if (concessionRateBp <= 3000) return 'director';
  return 'exceeds_max';
}

/**
 * mock 专用覆盖参数（仅测试/截图用）：浏览器 worker 会把页面 URL 上的
 * ?tier=consultant|supervisor|director|exceeds_max 与 ?floor=1 透传给 preview 结果，
 * 用于稳定复现四种审批层级徽章与底价告警截图。真实环境不依赖此参数。
 */
export function resolvePreviewOverrides(search: string = typeof window === 'undefined' ? '' : window.location.search): {
  tier?: ApprovalTier;
  forceBelowFloor?: boolean;
} {
  const sp = new URLSearchParams(search);
  const tier = sp.get('tier');
  const floor = sp.get('floor');
  return {
    tier: tier === 'consultant' || tier === 'supervisor' || tier === 'director' || tier === 'exceeds_max' ? tier : undefined,
    forceBelowFloor: floor === '1' ? true : undefined,
  };
}

/** mock 端计算 preview 结果（真实环境由后端计算；前端不做任何金额计算）。 */
export function computePreview(body: PreviewRequest, overrides: { tier?: ApprovalTier; forceBelowFloor?: boolean }): PreviewResponse | { error: string } {
  const rows = body.rows ?? [];
  if (rows.length === 0) return { error: '至少需要一个产品行' };
  const termMonths = Math.max(1, Number(body.lease_term_months ?? 12));
  const discountBp = Number.isInteger(body.discount_bp) ? (body.discount_bp as number) : NaN;
  if (!Number.isInteger(discountBp) || discountBp < 0) {
    return { error: '折扣必须以 bp 存整数（百分比最多 2 位小数）' };
  }
  const rentFreeDays = Math.max(0, Number(body.rent_free_days ?? 0));

  const rowResults: PreviewRowResult[] = rows.map((row, i) => {
    let label = '';
    let standard = 0;
    if (row.mode === 'unit') {
      const unit = ROOM_UNITS.find((u) => u.id === row.unit_id);
      label = unit ? `空间单元 ${unit.name}` : '空间单元（未知）';
      standard = unit ? unit.monthly_rent_cents * (row.quantity || 1) : 0;
    } else {
      const type = PRODUCT_TYPES.find((t) => t.value === row.product_type);
      label = type ? `产品类型 ${type.label} × ${row.quantity}` : '产品类型（未知）';
      standard = type ? type.monthly_rent_cents * (row.quantity || 1) : 0;
    }
    const ruleDiscount = Math.floor((standard * discountBp) / 10000);
    return {
      row_index: i,
      product_label: label,
      standard_monthly_rent_cents: standard,
      rule_discount_cents: ruleDiscount,
      final_monthly_rent_cents: standard - ruleDiscount,
    };
  });

  const standardTotal = rowResults.reduce((s, r) => s + r.standard_monthly_rent_cents, 0);
  const finalMonthlyTotal = rowResults.reduce((s, r) => s + r.final_monthly_rent_cents, 0);
  const rentFreeBp = standardTotal > 0 ? Math.round(((rentFreeDays / 30) * finalMonthlyTotal * 10000) / standardTotal / Math.max(1, termMonths)) : 0;
  const concessionRateBp = discountBp + rentFreeBp;

  const tier = overrides.tier ?? tierForConcession(concessionRateBp);
  const meta = TIER_META[tier];
  const floorPriceCents = Math.floor(standardTotal * 0.8);
  const belowFloor = overrides.forceBelowFloor ?? finalMonthlyTotal < floorPriceCents;

  return {
    rows: rowResults,
    rent_free_days: rentFreeDays,
    total_contract_value_cents: finalMonthlyTotal * termMonths,
    first_year_amount_cents: finalMonthlyTotal * 12,
    deposit_cents: finalMonthlyTotal * 3,
    concession_rate_bp: concessionRateBp,
    rule_version: 'RULE-2026Q4-v3',
    approval_tier: tier,
    tier_label: meta.label,
    routing_description: meta.description,
    approval_chain: meta.chain,
    below_floor_price: belowFloor,
    floor_price_cents: floorPriceCents,
  };
}

function quoteRequestBody(request: Request): Promise<PreviewRequest> {
  return request.json() as Promise<PreviewRequest>;
}

/** 额外的报价单 handlers（appendQuoteHandlers 返回，方便复用与测试覆盖）。 */
export function quoteHandlers(options: HandlerOptions) {
  const { scenario } = options;
  const maybeSlow = async () => {
    if (scenario === 'slow') await delay(options.slowDelayMs ?? 3000);
  };
  const fail = () => HttpResponse.json({ code: 1, message: '服务异常（mock 演示）' }, { status: 500 });

  return [
    http.get(`${config.apiBaseUrl}/sales/rooms`, async ({ request }) => {
      await maybeSlow();
      if (scenario === 'error') return fail();
      const url = new URL(request.url);
      const leadId = url.searchParams.get('lead_id') ?? '';
      if (leadId && !LEADS[leadId]) {
        return HttpResponse.json({ code: 1, message: '线索不存在（mock 演示）' }, { status: 404 });
      }
      return HttpResponse.json({
        code: 0,
        data: { lead: LEADS[leadId] ?? null, units: scenario === 'empty' ? [] : ROOM_UNITS },
      });
    }),

    http.post(`${config.apiBaseUrl}/sales/quotes/preview`, async ({ request }) => {
      await maybeSlow();
      if (scenario === 'error') return fail();
      const body = await quoteRequestBody(request);
      const result = computePreview(body, resolvePreviewOverrides());
      if ('error' in result) {
        return HttpResponse.json({ code: 1, message: result.error }, { status: 400 });
      }
      return HttpResponse.json({ code: 0, data: result });
    }),

    http.get(`${config.apiBaseUrl}/sales/quotes/:id`, async ({ params }) => {
      await maybeSlow();
      if (scenario === 'error') return fail();
      const id = params.id as string;
      const quote = QUOTES.find((q) => q.id === id);
      if (!quote) {
        return HttpResponse.json({ code: 1, message: '报价单不存在（mock 演示）' }, { status: 404 });
      }
      return HttpResponse.json({ code: 0, data: { quote, lead: LEADS[quote.lead_id] ?? null } });
    }),

    http.post(`${config.apiBaseUrl}/sales/quotes/save`, async ({ request }) => {
      await maybeSlow();
      if (scenario === 'error') return fail();
      const body = await quoteRequestBody(request);
      if (!body.rows || body.rows.length === 0) {
        return HttpResponse.json({ code: 1, message: '至少需要一个产品行（mock 演示）' }, { status: 400 });
      }
      return HttpResponse.json({ code: 0, data: { id: (body as { id?: string }).id ?? `q-${Date.now()}`, status: 'draft' } });
    }),

    http.post(`${config.apiBaseUrl}/sales/quotes/:id/submit`, async ({ params }) => {
      await maybeSlow();
      if (scenario === 'error') return fail();
      const id = params.id as string;
      return HttpResponse.json({ code: 0, data: { id, status: 'pending_approval' } });
    }),

    http.post(`${config.apiBaseUrl}/sales/quotes/:id/revise`, async ({ params }) => {
      await maybeSlow();
      if (scenario === 'error') return fail();
      const id = params.id as string;
      return HttpResponse.json({ code: 0, data: { id: `q-rev-${id}`, status: 'draft' } });
    }),
  ];
}

/** 校验产品行：单元行的单元必须存在且房态允许选择（mock 侧兜底校验）。 */
export function validateQuoteRows(rows: QuoteRow[]): string | null {
  for (const row of rows) {
    if (row.mode === 'unit') {
      const unit = ROOM_UNITS.find((u: RoomUnit) => u.id === row.unit_id);
      if (!unit) return `空间单元 ${row.unit_id ?? ''} 不存在`;
      if (!canSelectUnit(unit.status)) return `空间单元 ${unit.name} 房态为 ${unit.status}，不可选入报价单`;
    } else if (row.mode === 'type') {
      if (!PRODUCT_TYPES.find((t) => t.value === row.product_type)) return '产品类型无效';
      if (!row.quantity || row.quantity < 1) return '数量至少为 1';
    }
  }
  return null;
}

export function findQuote(id: string): Quote | undefined {
  return QUOTES.find((q) => q.id === id);
}
