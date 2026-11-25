/** 演示用虚构数据（全部自拟，不含任何真实企业/客户/个人信息）。 */

export interface Member {
  id: string;
  name: string;
  phone: string;
  level: 'basic' | 'silver' | 'gold';
  status: 'active' | 'frozen';
  /** 会员储值余额，单位：分（金额一律以分存整数） */
  balance_cents: number;
  org_id: string;
  created_at: string;
}

/** 23 条虚构会员，供分页演示（每页 10 条 → 共 3 页） */
export const MEMBERS: Member[] = Array.from({ length: 23 }, (_, i) => {
  const idx = i + 1;
  const levels: Member['level'][] = ['basic', 'silver', 'gold'];
  return {
    id: `m-${String(idx).padStart(3, '0')}`,
    name: `演示会员${idx}`,
    phone: `138${String(10000000 + idx * 137).slice(0, 8)}`,
    level: levels[idx % 3],
    status: idx % 7 === 0 ? 'frozen' : 'active',
    balance_cents: idx * 12345,
    org_id: 'org-demo-001',
    created_at: `2026-10-${String((idx % 28) + 1).padStart(2, '0')} 09:${String(idx % 60).padStart(2, '0')}:00`,
  };
});

/* ===================== #2410 报价单编辑页 mock 数据（全部虚构） ===================== */

/** 虚构线索（/sales/quotes/new?lead_id= 的上下文） */
export interface Lead {
  id: string;
  company: string;
  contact: string;
}

export const LEADS: Record<string, Lead> = {
  'lead-1001': { id: 'lead-1001', company: '星野设计工作室（虚构）', contact: '林晓（虚构）' },
  'lead-1002': { id: 'lead-1002', company: '远山咨询（虚构）', contact: '赵远（虚构）' },
};

export type RoomUnitStatus = 'vacant' | 'reserved_by_me' | 'occupied' | 'reserved_by_other';

/** 房态接口返回的空间单元（金额以分存整数） */
export interface RoomUnit {
  id: string;
  name: string;
  status: RoomUnitStatus;
  /** 标准月租（分） */
  monthly_rent_cents: number;
}

/** 虚构空间单元：覆盖 vacant / reserved_by_me / occupied / reserved_by_other 四种房态 */
export const ROOM_UNITS: RoomUnit[] = [
  { id: 'A-101', name: 'A-101 · 私享办公室（8 工位）', status: 'vacant', monthly_rent_cents: 1280000 },
  { id: 'A-102', name: 'A-102 · 私享办公室（6 工位）', status: 'vacant', monthly_rent_cents: 980000 },
  { id: 'A-103', name: 'A-103 · 私享办公室（10 工位）', status: 'reserved_by_me', monthly_rent_cents: 1580000 },
  { id: 'B-201', name: 'B-201 · 私享办公室（6 工位）', status: 'occupied', monthly_rent_cents: 880000 },
  { id: 'B-202', name: 'B-202 · 私享办公室（8 工位）', status: 'reserved_by_other', monthly_rent_cents: 920000 },
  { id: 'C-301', name: 'C-301 · 湖景办公（12 工位）', status: 'vacant', monthly_rent_cents: 2350000 },
];

/** 产品类型（按类型报价时的标准月租，分） */
export const PRODUCT_TYPES: { value: string; label: string; monthly_rent_cents: number }[] = [
  { value: 'hotdesk', label: '开放工位', monthly_rent_cents: 60000 },
  { value: 'meeting', label: '会议室时租', monthly_rent_cents: 30000 },
  { value: 'office', label: '私享办公室', monthly_rent_cents: 150000 },
];

export type QuoteRowMode = 'type' | 'unit';

export interface QuoteRow {
  mode: QuoteRowMode;
  /** mode=type 时：产品类型 value */
  product_type?: string;
  /** mode=unit 时：空间单元 id（仅 vacant / reserved_by_me 可选） */
  unit_id?: string;
  /** 数量；mode=unit 时固定为 1 */
  quantity: number;
}

export type PaymentCycle = 'monthly' | 'quarterly' | 'yearly';

export type QuoteStatus = 'draft' | 'pending_approval' | 'approved' | 'sent';

export interface Quote {
  id: string;
  status: QuoteStatus;
  lead_id: string;
  rows: QuoteRow[];
  lease_term_months: number;
  payment_cycle: PaymentCycle;
  lease_start_date: string;
  /** 附加折扣请求，bp 整数（提交前由前端把百分比换算成 bp） */
  discount_bp: number;
  rent_free_days: number;
  remarks: string;
}

/** 虚构报价单：q-2001 草稿可编辑；q-2002/q-2003/q-2004 分别为 pending_approval / approved / sent（只读） */
export const QUOTES: Quote[] = [
  {
    id: 'q-2001',
    status: 'draft',
    lead_id: 'lead-1001',
    rows: [{ mode: 'unit', unit_id: 'A-101', quantity: 1 }],
    lease_term_months: 12,
    payment_cycle: 'monthly',
    lease_start_date: '2027-01-01',
    discount_bp: 500,
    rent_free_days: 30,
    remarks: '首次入驻优惠（虚构备注）',
  },
  { id: 'q-2002', status: 'pending_approval', lead_id: 'lead-1001', rows: [{ mode: 'type', product_type: 'hotdesk', quantity: 4 }], lease_term_months: 6, payment_cycle: 'quarterly', lease_start_date: '2026-12-01', discount_bp: 800, rent_free_days: 0, remarks: '' },
  { id: 'q-2003', status: 'approved', lead_id: 'lead-1002', rows: [{ mode: 'unit', unit_id: 'C-301', quantity: 1 }], lease_term_months: 24, payment_cycle: 'yearly', lease_start_date: '2027-03-01', discount_bp: 1200, rent_free_days: 45, remarks: '年度框架（虚构）' },
  { id: 'q-2004', status: 'sent', lead_id: 'lead-1002', rows: [{ mode: 'type', product_type: 'meeting', quantity: 10 }], lease_term_months: 3, payment_cycle: 'monthly', lease_start_date: '2026-11-20', discount_bp: 0, rent_free_days: 0, remarks: '' },
];

export interface TagNode {
  id: string;
  label: string;
  disabled?: boolean;
  children?: TagNode[];
}

/** 虚构标签树（三级），用于树页演示 */
export const DEMO_TAGS: TagNode[] = [
  {
    id: 'ind',
    label: '行业分类',
    children: [
      {
        id: 'ind-mfg',
        label: '制造业',
        children: [{ id: 'ind-mfg-eq', label: '智能装备' }, { id: 'ind-mfg-auto', label: '汽车零部件' }],
      },
      { id: 'ind-trade', label: '跨境贸易' },
      { id: 'ind-edu', label: '教育培训', disabled: true },
    ],
  },
  {
    id: 'svc',
    label: '服务类目',
    children: [{ id: 'svc-design', label: '设计服务' }, { id: 'svc-dev', label: '软件开发' }],
  },
  { id: 'eco', label: '生态合作' },
];
