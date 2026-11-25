import { describe, expect, it } from 'vitest';
import { bpToPercentText, canSelectUnit, formatCents, isReadOnlyStatus, percentToBp } from './quote';

describe('percentToBp（折扣百分比 → bp 整数，最多 2 位小数）', () => {
  it('两位小数正确换算：5.25% → 525bp', () => {
    expect(percentToBp('5.25')).toBe(525);
  });
  it('一位小数：3.5% → 350bp', () => {
    expect(percentToBp('3.5')).toBe(350);
  });
  it('整数：10% → 1000bp；0% → 0bp', () => {
    expect(percentToBp('10')).toBe(1000);
    expect(percentToBp('0')).toBe(0);
  });
  it('三位小数非法 → NaN（工单：最多 2 位小数）', () => {
    expect(percentToBp('5.256')).toBeNaN();
  });
  it('负数与非数字非法 → NaN', () => {
    expect(percentToBp('-1')).toBeNaN();
    expect(percentToBp('abc')).toBeNaN();
    expect(percentToBp('')).toBeNaN();
  });
  it('上限 100% → 10000bp；101 → NaN', () => {
    expect(percentToBp('100')).toBe(10000);
    expect(percentToBp('101')).toBeNaN();
  });
});

describe('bpToPercentText（bp → 展示百分比）', () => {
  it('525bp → 5.25%', () => {
    expect(bpToPercentText(525)).toBe('5.25');
  });
  it('非整数 bp 抛 TypeError（bp 一律存整数）', () => {
    expect(() => bpToPercentText(12.5)).toThrow(TypeError);
  });
});

describe('formatCents（分 → 千位分隔符货币字符串，只格式化不计算）', () => {
  it('千位分隔：1280000 分 → "12,800.00"', () => {
    expect(formatCents(1280000)).toBe('12,800.00');
  });
  it('七位数：12345678 分 → "123,456.78"', () => {
    expect(formatCents(12345678)).toBe('123,456.78');
  });
  it('零与个位分：0 → "0.00"；5 → "0.05"', () => {
    expect(formatCents(0)).toBe('0.00');
    expect(formatCents(5)).toBe('0.05');
  });
  it('负数：-980000 → "-9,800.00"', () => {
    expect(formatCents(-980000)).toBe('-9,800.00');
  });
  it('非整数分抛 TypeError（金额一律以分存整数）', () => {
    expect(() => formatCents(12.5)).toThrow(TypeError);
  });
});

describe('canSelectUnit（房态可选规则：仅 vacant / reserved_by_me）', () => {
  it('vacant 可选', () => {
    expect(canSelectUnit('vacant')).toBe(true);
  });
  it('reserved_by_me 可选', () => {
    expect(canSelectUnit('reserved_by_me')).toBe(true);
  });
  it('occupied 不可选', () => {
    expect(canSelectUnit('occupied')).toBe(false);
  });
  it('reserved_by_other 不可选', () => {
    expect(canSelectUnit('reserved_by_other')).toBe(false);
  });
});

describe('isReadOnlyStatus（pending_approval / approved / sent 只读）', () => {
  it('draft 可编辑', () => {
    expect(isReadOnlyStatus('draft')).toBe(false);
  });
  it('pending_approval 只读', () => {
    expect(isReadOnlyStatus('pending_approval')).toBe(true);
  });
  it('approved 只读', () => {
    expect(isReadOnlyStatus('approved')).toBe(true);
  });
  it('sent 只读', () => {
    expect(isReadOnlyStatus('sent')).toBe(true);
  });
});
