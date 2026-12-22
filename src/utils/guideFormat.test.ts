import { describe, expect, it } from 'vitest';

import { formatGuideDuration } from './guideFormat';

describe('formatGuideDuration', () => {
  it('показывает минуты и секунды', () => {
    expect(formatGuideDuration(82)).toBe('1:22');
    expect(formatGuideDuration(56)).toBe('0:56');
    expect(formatGuideDuration(49)).toBe('0:49');
  });

  it('добивает секунды нулём', () => {
    expect(formatGuideDuration(60)).toBe('1:00');
    expect(formatGuideDuration(5)).toBe('0:05');
    expect(formatGuideDuration(0)).toBe('0:00');
  });

  it('переводит часы в минуты, а не в отдельное поле', () => {
    expect(formatGuideDuration(3661)).toBe('61:01');
  });

  it('округляет дробные секунды', () => {
    expect(formatGuideDuration(82.4)).toBe('1:22');
    expect(formatGuideDuration(82.6)).toBe('1:23');
  });

  it('не показывает мусор вместо времени', () => {
    expect(formatGuideDuration(-3)).toBe('0:00');
    expect(formatGuideDuration(Number.NaN)).toBe('0:00');
    expect(formatGuideDuration(Number.POSITIVE_INFINITY)).toBe('0:00');
  });
});
