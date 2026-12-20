import { beforeEach, describe, expect, it, vi } from 'vitest';

// Мост ВК в тестах выключен: проверяем наш собственный канал, а не платформу.
vi.mock('@vkontakte/vk-bridge', () => ({
  default: {
    supports: () => false,
    send: () => Promise.resolve({}),
  },
}));

const storage = new Map<string, string>();

const localStorageMock = {
  getItem: (key: string) => storage.get(key) ?? null,
  setItem: (key: string, value: string) => {
    storage.set(key, String(value));
  },
  removeItem: (key: string) => {
    storage.delete(key);
  },
  clear: () => storage.clear(),
  key: (index: number) => Array.from(storage.keys())[index] ?? null,
  get length() {
    return storage.size;
  },
};

const QUEUE_KEY = 'traveltosport_events_queue_v1';
const DEVICE_KEY = 'traveltosport_device_v1';

const readQueue = (): Array<{ n: string; t: string }> =>
  JSON.parse(localStorageMock.getItem(QUEUE_KEY) || '[]');

/** Свежий модуль на каждый тест: внутри есть счётчики повторов и таймеры */
const load = async () => {
  vi.resetModules();
  return import('./analytics');
};

const okResponse = () => ({ ok: true, json: async () => ({ saved: 1 }) });

let fetchMock: ReturnType<typeof vi.fn>;

beforeEach(() => {
  storage.clear();
  fetchMock = vi.fn(async () => okResponse());
  vi.stubGlobal('localStorage', localStorageMock);
  vi.stubGlobal('fetch', fetchMock);
});

describe('track', () => {
  it('складывает событие в локальный журнал и в очередь на отправку', async () => {
    const { track, getAnalyticsLog } = await load();

    track('app_open');

    expect(getAnalyticsLog()[0]).toMatchObject({ name: 'app_open' });
    expect(readQueue()).toHaveLength(1);
    expect(readQueue()[0].n).toBe('app_open');
    expect(Number.isFinite(Date.parse(readQueue()[0].t))).toBe(true);
  });

  it('не отправляет событие само по себе — только копит пачку', async () => {
    const { track } = await load();

    track('screen_home');

    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('обрезает очередь, чтобы она не росла бесконечно на офлайне', async () => {
    const { track } = await load();

    for (let index = 0; index < 130; index += 1) {
      track(`screen_${index}`);
    }

    expect(readQueue()).toHaveLength(120);
    // остаются последние события, самые старые уходят первыми
    expect(readQueue()[119].n).toBe('screen_129');
  });
});

describe('flushEvents', () => {
  it('отправляет пачку и снимает её с очереди только после успеха', async () => {
    const { track, flushEvents } = await load();
    for (let index = 0; index < 25; index += 1) track('app_open');

    await flushEvents();

    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toContain('action=event');
    const body = JSON.parse(String(init.body));
    expect(body.events).toHaveLength(20);
    expect(body.events[0]).toEqual({ n: 'app_open', t: expect.any(String) });
    // 25 - 20 = 5 остались до следующей отправки
    expect(readQueue()).toHaveLength(5);
  });

  it('оставляет очередь нетронутой, если сервер ответил ошибкой', async () => {
    fetchMock.mockImplementation(async () => ({ ok: false, json: async () => ({}) }));
    const { track, flushEvents } = await load();
    for (let index = 0; index < 3; index += 1) track('import_done');

    await flushEvents();

    expect(readQueue()).toHaveLength(3);
  });

  it('оставляет очередь, если сеть недоступна', async () => {
    fetchMock.mockImplementation(async () => {
      throw new Error('offline');
    });
    const { track, flushEvents } = await load();
    track('share_done');

    await flushEvents();

    expect(readQueue()).toHaveLength(1);
  });

  it('ничего не делает с пустой очередью', async () => {
    const { flushEvents } = await load();

    await flushEvents();

    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('использует постоянный id устройства и не отправляет его открытым', async () => {
    const { track, flushEvents } = await load();
    track('app_open');
    await flushEvents();
    track('screen_home');
    await flushEvents();

    const ids = fetchMock.mock.calls.map(
      (call) => (JSON.parse(String((call as [string, RequestInit])[1].body)) as { uid: string }).uid
    );
    expect(ids[0]).toBe(ids[1]);
    // 16 случайных байт в hex — 32 символа, никаких имён и id ВК
    expect(ids[0]).toMatch(/^[0-9a-f]{32}$/);
    expect(localStorageMock.getItem(DEVICE_KEY)).toBe(ids[0]);
  });

  it('повторный вызов во время отправки не дублирует запрос', async () => {
    const { track, flushEvents } = await load();
    track('app_open');

    await Promise.all([flushEvents(), flushEvents()]);

    expect(fetchMock).toHaveBeenCalledTimes(1);
  });
});
