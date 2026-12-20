import { afterEach, describe, expect, it, vi } from 'vitest';

import { applyDeepLinkHash, normalizeDeepLinkHash } from './deepLink';

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('normalizeDeepLinkHash', () => {
  it('добавляет слэш к фрагменту уведомления', () => {
    expect(normalizeDeepLinkHash('#race_plan')).toBe('#/race_plan');
  });

  it('не трогает уже правильный путь', () => {
    expect(normalizeDeepLinkHash('#/race_plan')).toBeNull();
  });

  it('сохраняет параметры фрагмента', () => {
    expect(normalizeDeepLinkHash('#race_plan?week=3')).toBe('#/race_plan?week=3');
  });

  it('на пустом хеше ничего не делает', () => {
    expect(normalizeDeepLinkHash('')).toBeNull();
    expect(normalizeDeepLinkHash('#')).toBeNull();
  });

  it('служебные хеши не трогает', () => {
    expect(normalizeDeepLinkHash('#!vk_app')).toBeNull();
  });
});

describe('applyDeepLinkHash', () => {
  it('правит адрес через replaceState, не добавляя запись в историю', () => {
    const replaceState = vi.fn();
    vi.stubGlobal('window', {
      location: { hash: '#race_plan' },
      history: { replaceState },
    });

    applyDeepLinkHash();

    expect(replaceState).toHaveBeenCalledWith(null, '', '#/race_plan');
  });

  it('ничего не делает, если адрес уже правильный', () => {
    const replaceState = vi.fn();
    vi.stubGlobal('window', {
      location: { hash: '#/race_plan' },
      history: { replaceState },
    });

    applyDeepLinkHash();

    expect(replaceState).not.toHaveBeenCalled();
  });

  it('не падает, если адрес недоступен', () => {
    vi.stubGlobal('window', {
      get location(): Location {
        throw new Error('нет доступа');
      },
    });

    expect(() => applyDeepLinkHash()).not.toThrow();
  });
});
