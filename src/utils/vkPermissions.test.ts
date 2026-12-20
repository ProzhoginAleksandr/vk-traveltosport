import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { COMMUNITY_ID } from '../config/community';

const bridge = vi.hoisted(() => ({
  isEmbedded: vi.fn(() => true),
  isWebView: vi.fn(() => true),
  // По умолчанию мост умеет всё, что у него спрашивают; отдельные тесты
  // сужают список поддержанных методов через mockImplementation.
  supports: vi.fn((method: string) => Boolean(method)),
  send: vi.fn(),
}));

vi.mock('@vkontakte/vk-bridge', () => ({ default: bridge }));

const local = new Map<string, string>();

/** Обещание, которое никогда не завершается: так ведёт себя мост без ответа. */
const never = (): Promise<never> => new Promise<never>(() => {});

/** Свежий модуль на каждый тест: инициализация моста кэшируется в userUtils. */
const load = async () => {
  vi.resetModules();
  return await import('./vkPermissions');
};

const callsTo = (method: string) => bridge.send.mock.calls.filter((call) => call[0] === method);

beforeEach(() => {
  local.clear();
  bridge.isEmbedded.mockReturnValue(true);
  bridge.isWebView.mockReturnValue(true);
  bridge.supports.mockReturnValue(true);
  bridge.send.mockReset();
  bridge.send.mockImplementation((method: string) =>
    method === 'VKWebAppInit' ? Promise.resolve({}) : Promise.resolve({ result: true })
  );
  vi.stubGlobal('localStorage', {
    getItem: (key: string) => local.get(key) ?? null,
    setItem: (key: string, value: string) => local.set(key, value),
    removeItem: (key: string) => local.delete(key),
  });
  vi.stubGlobal('window', { location: { search: '' } });
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

describe('requestNotifications', () => {
  it('спрашивает разрешение и запоминает его', async () => {
    const { requestNotifications, getNotificationsState } = await load();

    await expect(requestNotifications('plan_created')).resolves.toBe(true);
    expect(getNotificationsState()).toBe('granted');
    expect(callsTo('VKWebAppAllowNotifications')).toHaveLength(1);
  });

  it('после выданного разрешения диалог повторно не показывается', async () => {
    const { requestNotifications, offerReturnAccess } = await load();

    await requestNotifications('plan_created');
    await offerReturnAccess('plan_created');

    // Второй вызов уже знает ответ: спрашивать VK снова не нужно.
    expect(callsTo('VKWebAppAllowNotifications')).toHaveLength(1);
  });

  it('отказ запоминается: автоматически больше не спрашиваем', async () => {
    const { requestNotifications, getNotificationsState } = await load();
    bridge.send.mockImplementation((method: string) => {
      if (method === 'VKWebAppInit') return Promise.resolve({});
      if (method === 'VKWebAppAllowNotifications') return Promise.reject(new Error('denied'));
      return Promise.resolve({ result: true });
    });

    await expect(requestNotifications('plan_created')).resolves.toBe(false);
    expect(getNotificationsState()).toBe('denied');

    await expect(requestNotifications('plan_created')).resolves.toBe(false);
    expect(callsTo('VKWebAppAllowNotifications')).toHaveLength(1);
  });

  it('кнопка в профиле может спросить повторно после отказа (force)', async () => {
    const { requestNotifications } = await load();
    bridge.send.mockImplementation((method: string) => {
      if (method === 'VKWebAppInit') return Promise.resolve({});
      if (method === 'VKWebAppAllowNotifications') {
        return callsTo('VKWebAppAllowNotifications').length > 1
          ? Promise.resolve({ result: true })
          : Promise.reject(new Error('denied'));
      }
      return Promise.resolve({ result: true });
    });

    await expect(requestNotifications('plan_created')).resolves.toBe(false);
    await expect(requestNotifications('profile', { force: true })).resolves.toBe(true);
    expect(callsTo('VKWebAppAllowNotifications')).toHaveLength(2);
  });

  it('молчание моста не считается отказом', async () => {
    const { requestNotifications, getNotificationsState } = await load();
    bridge.send.mockImplementation((method: string) =>
      method === 'VKWebAppInit' ? Promise.resolve({}) : never()
    );
    vi.useFakeTimers();

    const pending = requestNotifications('plan_created');
    await vi.advanceTimersByTimeAsync(20000);

    await expect(pending).resolves.toBe(false);
    // Таймаут — не отказ: при следующем заходе спросить снова уместно.
    expect(getNotificationsState()).toBe('unknown');
  });

  it('вне VK мост не дёргается', async () => {
    bridge.isEmbedded.mockReturnValue(false);
    bridge.isWebView.mockReturnValue(false);
    const { requestNotifications, canAskNotifications } = await load();

    await expect(requestNotifications('plan_created')).resolves.toBe(false);
    expect(canAskNotifications()).toBe(false);
    expect(bridge.send).not.toHaveBeenCalled();
  });

  it('на платформе без поддержки запроса не показываем кнопку', async () => {
    bridge.supports.mockReturnValue(false);
    const { canAskNotifications } = await load();

    expect(canAskNotifications()).toBe(false);
  });

  it('после молчания моста повторный диалог — не раньше недели', async () => {
    const { requestNotifications } = await load();
    bridge.send.mockImplementation((method: string) =>
      method === 'VKWebAppInit' ? Promise.resolve({}) : never()
    );
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-12-18T08:00:00Z'));

    const first = requestNotifications('plan_created');
    await vi.advanceTimersByTimeAsync(20000);
    await expect(first).resolves.toBe(false);
    expect(callsTo('VKWebAppAllowNotifications')).toHaveLength(1);

    // На следующий день — ещё нельзя: иначе диалог всплывал бы каждый заход.
    vi.setSystemTime(new Date('2026-12-19T08:00:00Z'));
    await expect(requestNotifications('plan_created')).resolves.toBe(false);
    expect(callsTo('VKWebAppAllowNotifications')).toHaveLength(1);

    // Через неделю — можно: прошлый раз ответа не было, состояние неизвестно.
    bridge.send.mockImplementation((method: string) =>
      method === 'VKWebAppInit' ? Promise.resolve({}) : Promise.resolve({ result: true })
    );
    vi.setSystemTime(new Date('2026-12-26T08:00:00Z'));
    await expect(requestNotifications('plan_created')).resolves.toBe(true);
    expect(callsTo('VKWebAppAllowNotifications')).toHaveLength(2);
  });
});

describe('addToFavorites', () => {
  it('добавляет один раз и больше не предлагает', async () => {
    const { addToFavorites, canAddToFavorites } = await load();

    await expect(addToFavorites('plan_created')).resolves.toBe(true);
    expect(canAddToFavorites()).toBe(false);

    await expect(addToFavorites('profile')).resolves.toBe(true);
    expect(callsTo('VKWebAppAddToFavorites')).toHaveLength(1);
  });
});

describe('getHomeScreenState', () => {
  it('сообщает доступность ярлыка', async () => {
    const { getHomeScreenState } = await load();
    bridge.send.mockImplementation((method: string) => {
      if (method === 'VKWebAppAddToHomeScreenInfo') {
        return Promise.resolve({ is_feature_supported: true, is_added_to_home_screen: false });
      }
      return Promise.resolve({});
    });

    await expect(getHomeScreenState()).resolves.toBe('available');
  });

  it('iOS без поддержки ярлыка не получает кнопку', async () => {
    const { getHomeScreenState } = await load();
    bridge.send.mockImplementation((method: string) => {
      if (method === 'VKWebAppAddToHomeScreenInfo') {
        return Promise.resolve({ is_feature_supported: false, is_added_to_home_screen: false });
      }
      return Promise.resolve({});
    });

    await expect(getHomeScreenState()).resolves.toBe('unsupported');
  });

  it('уже добавленный ярлык не предлагается повторно', async () => {
    const { getHomeScreenState, addToHomeScreen } = await load();
    bridge.send.mockImplementation((method: string) => {
      if (method === 'VKWebAppAddToHomeScreenInfo') {
        return Promise.resolve({ is_feature_supported: true, is_added_to_home_screen: false });
      }
      return Promise.resolve({ result: true });
    });

    await expect(addToHomeScreen('profile')).resolves.toBe(true);
    await expect(getHomeScreenState()).resolves.toBe('added');
    expect(callsTo('VKWebAppAddToHomeScreenInfo')).toHaveLength(0);
  });

  it('там, где ярлыка нет, кнопка не показывается', async () => {
    const { getHomeScreenState } = await load();
    bridge.supports.mockImplementation(
      (method: string) => method !== 'VKWebAppAddToHomeScreen'
    );

    await expect(getHomeScreenState()).resolves.toBe('unsupported');
    expect(callsTo('VKWebAppAddToHomeScreenInfo')).toHaveLength(0);
  });

  it('клиент без метода Info всё равно получает кнопку', async () => {
    const { getHomeScreenState } = await load();
    // VKWebAppAddToHomeScreenInfo появился позже самого ярлыка: на старых
    // клиентах спрашивать состояние не у кого, но добавить ярлык можно.
    bridge.supports.mockImplementation(
      (method: string) => method !== 'VKWebAppAddToHomeScreenInfo'
    );

    await expect(getHomeScreenState()).resolves.toBe('available');
    expect(callsTo('VKWebAppAddToHomeScreenInfo')).toHaveLength(0);
  });

  it('молчание моста не отменяет предложение ярлыка', async () => {
    const { getHomeScreenState } = await load();
    bridge.send.mockImplementation((method: string) =>
      method === 'VKWebAppInit' ? Promise.resolve({}) : never()
    );
    vi.useFakeTimers();

    const pending = getHomeScreenState();
    await vi.advanceTimersByTimeAsync(20000);

    await expect(pending).resolves.toBe('available');
  });
});

describe('getCommunityMembership', () => {
  it('подписанного узнаёт и запоминает', async () => {
    const { getCommunityMembership, isCommunityJoined } = await load();
    bridge.send.mockImplementation((method: string) =>
      method === 'VKWebAppGetGroupInfo'
        ? Promise.resolve({ is_member: 1 })
        : Promise.resolve({})
    );

    await expect(getCommunityMembership()).resolves.toBe('member');
    expect(isCommunityJoined()).toBe(true);
    expect(callsTo('VKWebAppGetGroupInfo')[0][1]).toEqual({ group_id: COMMUNITY_ID });

    // Ответ уже известен: второй раз VK не спрашиваем.
    await expect(getCommunityMembership()).resolves.toBe('member');
    expect(callsTo('VKWebAppGetGroupInfo')).toHaveLength(1);
  });

  it('неподписанного отличает от неизвестного', async () => {
    const { getCommunityMembership } = await load();
    bridge.send.mockImplementation((method: string) =>
      method === 'VKWebAppGetGroupInfo'
        ? Promise.resolve({ is_member: 0 })
        : Promise.resolve({})
    );

    await expect(getCommunityMembership()).resolves.toBe('guest');
  });

  it('без ответа моста членство неизвестно, а не «не подписан»', async () => {
    const { getCommunityMembership } = await load();
    bridge.send.mockImplementation((method: string) =>
      method === 'VKWebAppGetGroupInfo'
        ? Promise.reject(new Error('failed'))
        : Promise.resolve({})
    );

    await expect(getCommunityMembership()).resolves.toBe('unknown');
  });

  it('вне VK членство не выясняем', async () => {
    bridge.isEmbedded.mockReturnValue(false);
    bridge.isWebView.mockReturnValue(false);
    const { getCommunityMembership } = await load();

    await expect(getCommunityMembership()).resolves.toBe('unknown');
    expect(bridge.send).not.toHaveBeenCalled();
  });
});

describe('joinCommunity', () => {
  it('подписывает и больше не предлагает', async () => {
    const { joinCommunity, canJoinCommunity } = await load();

    await expect(joinCommunity('profile')).resolves.toBe(true);
    expect(callsTo('VKWebAppJoinGroup')[0][1]).toEqual({ group_id: COMMUNITY_ID });
    expect(canJoinCommunity()).toBe(false);

    await expect(joinCommunity('profile')).resolves.toBe(true);
    expect(callsTo('VKWebAppJoinGroup')).toHaveLength(1);
  });

  it('закрытое окно подписки не считается подпиской', async () => {
    const { joinCommunity, canJoinCommunity } = await load();
    bridge.send.mockImplementation((method: string) =>
      method === 'VKWebAppJoinGroup' ? Promise.resolve({ result: false }) : Promise.resolve({})
    );

    await expect(joinCommunity('profile')).resolves.toBe(false);
    // Отказ не запоминаем: человек может передумать и нажать снова.
    expect(canJoinCommunity()).toBe(true);
  });

  it('вне VK диалог подписки не показываем', async () => {
    bridge.isEmbedded.mockReturnValue(false);
    bridge.isWebView.mockReturnValue(false);
    const { joinCommunity } = await load();

    await expect(joinCommunity('profile')).resolves.toBe(false);
    expect(bridge.send).not.toHaveBeenCalled();
  });
});

describe('offerReturnAccess', () => {
  it('после разрешения предлагает ещё и «в избранное»', async () => {
    const { offerReturnAccess } = await load();

    await offerReturnAccess('plan_created');

    expect(callsTo('VKWebAppAllowNotifications')).toHaveLength(1);
    expect(callsTo('VKWebAppAddToFavorites')).toHaveLength(1);
  });

  it('после отказа в уведомлениях «в избранное» не навязывает', async () => {
    const { offerReturnAccess } = await load();
    bridge.send.mockImplementation((method: string) => {
      if (method === 'VKWebAppAllowNotifications') return Promise.reject(new Error('denied'));
      return Promise.resolve({});
    });

    await offerReturnAccess('plan_created');

    expect(callsTo('VKWebAppAddToFavorites')).toHaveLength(0);
  });
});
