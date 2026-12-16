import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const bridge = vi.hoisted(() => ({
  isEmbedded: vi.fn(() => true),
  isWebView: vi.fn(() => true),
  send: vi.fn(),
}));

vi.mock('@vkontakte/vk-bridge', () => ({ default: bridge }));

const local = new Map<string, string>();
const location = { search: '' };

/** Свежий модуль на каждый тест: инициализация моста кэшируется в нём. */
const load = async () => {
  vi.resetModules();
  return await import('./userUtils');
};

/** Обещание, которое никогда не завершается: так ведёт себя мост вне VK. */
const never = (): Promise<never> => new Promise<never>(() => {});

const sentMethods = () => bridge.send.mock.calls.map((call) => call[0]);

beforeEach(() => {
  local.clear();
  location.search = '';
  bridge.isEmbedded.mockReturnValue(true);
  bridge.isWebView.mockReturnValue(true);
  bridge.send.mockReset();
  // По умолчанию мост инициализируется и молчит на все остальные запросы.
  bridge.send.mockImplementation((method: string) =>
    method === 'VKWebAppInit' ? Promise.resolve({}) : never()
  );
  vi.stubGlobal('localStorage', {
    getItem: (key: string) => local.get(key) ?? null,
    setItem: (key: string, value: string) => local.set(key, value),
    removeItem: (key: string) => local.delete(key),
  });
  vi.stubGlobal('window', {
    location: {
      get search() {
        return location.search;
      },
    },
  });
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

describe('isVkEnvironment', () => {
  it('внутри VK — true, в обычном браузере — false', async () => {
    const { isVkEnvironment } = await load();
    expect(isVkEnvironment()).toBe(true);
    bridge.isEmbedded.mockReturnValue(false);
    bridge.isWebView.mockReturnValue(false);
    expect(isVkEnvironment()).toBe(false);
  });
});

describe('ensureBridgeReady', () => {
  it('инициализирует мост один раз на всё приложение', async () => {
    const { ensureBridgeReady } = await load();

    await Promise.all([ensureBridgeReady(), ensureBridgeReady(), ensureBridgeReady()]);

    expect(sentMethods()).toEqual(['VKWebAppInit']);
  });

  it('вне VK не дёргает мост', async () => {
    bridge.isEmbedded.mockReturnValue(false);
    bridge.isWebView.mockReturnValue(false);
    const { ensureBridgeReady } = await load();

    await expect(ensureBridgeReady()).resolves.toBeUndefined();
    expect(bridge.send).not.toHaveBeenCalled();
  });
});

describe('getCurrentUser', () => {
  it('в обычном браузере не дёргает мост и сразу возвращает null', async () => {
    bridge.isEmbedded.mockReturnValue(false);
    bridge.isWebView.mockReturnValue(false);
    const { getCurrentUser } = await load();

    await expect(getCurrentUser()).resolves.toBeNull();
    expect(bridge.send).not.toHaveBeenCalled();
  });

  it('сначала инициализирует мост, и только потом спрашивает профиль', async () => {
    bridge.send.mockImplementation((method: string) =>
      method === 'VKWebAppInit'
        ? Promise.resolve({})
        : Promise.resolve({ id: 7770001, first_name: 'Александр', last_name: 'П.' })
    );
    const { getCurrentUser } = await load();

    await expect(getCurrentUser()).resolves.toMatchObject({ id: 7770001 });
    // Профиль, запрошенный до VKWebAppInit, VK отклоняет — порядок важен.
    expect(sentMethods()).toEqual(['VKWebAppInit', 'VKWebAppGetUserInfo']);
  });

  it('не зависает: по таймауту возвращает null, а не ждёт вечно', async () => {
    bridge.send.mockImplementation(never);
    vi.useFakeTimers();
    const { getCurrentUser } = await load();

    const pending = getCurrentUser();
    await vi.advanceTimersByTimeAsync(20000);

    await expect(pending).resolves.toBeNull();
  });
});

describe('getCurrentUserId', () => {
  it('берёт vk_user_id из адреса запуска, не дожидаясь моста', async () => {
    location.search = '?vk_user_id=123&sign=mock';
    const { getCurrentUserId } = await load();

    await expect(getCurrentUserId()).resolves.toBe(123);
    expect(bridge.send).not.toHaveBeenCalled();
  });

  it('берёт id из профиля VK, когда VK отвечает', async () => {
    bridge.send.mockImplementation((method: string) =>
      method === 'VKWebAppGetUserInfo' ? Promise.resolve({ id: 7770001 }) : Promise.resolve({})
    );
    const { getCurrentUserId } = await load();

    await expect(getCurrentUserId()).resolves.toBe(7770001);
  });

  it('если профиль не ответил — берёт vk_user_id из параметров запуска моста', async () => {
    bridge.send.mockImplementation((method: string) => {
      if (method === 'VKWebAppInit') return Promise.resolve({});
      if (method === 'VKWebAppGetLaunchParams') return Promise.resolve({ vk_user_id: '555' });
      return never();
    });
    vi.useFakeTimers();
    const { getCurrentUserId } = await load();

    const pending = getCurrentUserId();
    await vi.advanceTimersByTimeAsync(20000);

    await expect(pending).resolves.toBe(555);
  });

  it('вне VK выдаёт постоянный локальный id вместо зависания', async () => {
    bridge.isEmbedded.mockReturnValue(false);
    bridge.isWebView.mockReturnValue(false);
    const { getCurrentUserId } = await load();

    const first = await getCurrentUserId();
    const second = await getCurrentUserId();

    expect(first).toBeLessThan(0);
    expect(second).toBe(first);
    expect(bridge.send).not.toHaveBeenCalled();
  });
});
