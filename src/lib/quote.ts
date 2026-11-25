/**
 * 报价单领域工具（#2410）：
 * - 折扣百分比（最多 2 位小数）↔ bp（万分之一，整数）换算：提交给后端的一律是 bp 整数。
 * - 金额格式化：金额一律以分存整数，仅展示层格式化为带千位分隔符的货币字符串。
 *   前端不做任何金额计算（求和/折扣/押金等都由后端 preview 接口返回）。
 */

/** 折扣百分比输入（字符串）→ bp 整数；非法输入返回 NaN。
 *  规则：非负数字，最多 2 位小数，最大 100（100% = 10000bp）。 */
export function percentToBp(percent: string): number {
  if (!/^\d{1,3}(\.\d{1,2})?$/.test(percent)) return NaN;
  const n = Number(percent);
  if (!Number.isFinite(n) || n < 0 || n > 100) return NaN;
  return Math.round(n * 100);
}

/** bp 整数 → 展示用百分比字符串（保留与输入一致的 2 位小数）。 */
export function bpToPercentText(bp: number): string {
  if (!Number.isInteger(bp) || bp < 0) {
    throw new TypeError(`折扣必须以 bp 存整数，收到：${bp}`);
  }
  return (bp / 100).toFixed(2);
}

/** 分 → 带千位分隔符的货币字符串（两位小数）。不做任何金额计算，只做展示格式化。 */
export function formatCents(cents: number): string {
  if (!Number.isInteger(cents)) {
    throw new TypeError(`金额必须以分存整数，收到：${cents}`);
  }
  const negative = cents < 0;
  const abs = Math.abs(cents);
  const yuan = Math.floor(abs / 100);
  const fen = abs % 100;
  const yuanText = yuan.toLocaleString('en-US');
  const text = `${yuanText}.${String(fen).padStart(2, '0')}`;
  return negative ? `-${text}` : text;
}

export type RoomUnitStatus = 'vacant' | 'reserved_by_me' | 'occupied' | 'reserved_by_other';

/** 房态单元是否可选：只有「空置」或「当前用户预留」的单元允许选入报价单（工单范围）。 */
export function canSelectUnit(status: RoomUnitStatus): boolean {
  return status === 'vacant' || status === 'reserved_by_me';
}

/** 报价单只读状态：pending_approval / approved / sent 时页面只读（工单范围）。 */
export type QuoteStatus = 'draft' | 'pending_approval' | 'approved' | 'sent';

export function isReadOnlyStatus(status: QuoteStatus): boolean {
  return status === 'pending_approval' || status === 'approved' || status === 'sent';
}
