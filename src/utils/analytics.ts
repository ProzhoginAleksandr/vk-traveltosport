// src/utils/analytics.ts
// Продуктовые события. Основной канал — VKWebAppTrackEvent: он работает внутри
// мини-приложения без внешних SDK. Параллельно события складываются в локальный
// журнал, чтобы воронку можно было посмотреть прямо на устройстве.
//
// Третий канал — наша функция в Yandex Cloud. Он нужен, потому что панель ВК
// показывает установки и возвраты, но не отвечает на вопрос «сколько людей
// дошли до плана или импортировали тренировку»: без своих цифр это видно
// только на телефоне отдельного пользователя. Данные обезличены: уходит имя
// события и постоянный случайный id устройства, который на сервере сразу
// превращается в хеш. Ни имён, ни маршрутов, ни содержимого тренировок.
//
// AppMetrica здесь не используется: у неё нет web-SDK (только iOS, Android,
// Flutter, React Native, Unity), поэтому ключ AppMetrica из вебвью недоступен.
// Если появится веб-аналитика — канал меняется в одном месте.

import bridge from '@vkontakte/vk-bridge';

import { BACKEND_ENABLED, BACKEND_URL } from '../config/backend';

const LOG_KEY = 'traveltosport_analytics_v1';
const QUEUE_KEY = 'traveltosport_events_queue_v1';
const DEVICE_KEY = 'traveltosport_device_v1';

const MAX_EVENTS = 200; // локальный журнал
const MAX_QUEUE = 120; // очередь на отправку
const BATCH_SIZE = 20; // столько же принимает сервер за один запрос
const FLUSH_DELAY_MS = 4000; // копим пачку, чтобы не дёргать сеть на каждый тап
const RETRY_DELAY_MS = 60000;
const MAX_ATTEMPTS = 3;
const REQUEST_TIMEOUT_MS = 8000;
const DEVICE_RE = /^[A-Za-z0-9_-]{8,64}$/;

export type AnalyticsParams = Record<string, string | number | boolean>;

export interface AnalyticsEvent {
  at: string;
  name: string;
  params?: AnalyticsParams;
}

/** Событие в том виде, в каком его ждёт сервер */
interface QueuedEvent {
  n: string;
  t: string;
}

let started = false;
let flushing: Promise<void> | null = null;
let flushTimer: ReturnType<typeof setTimeout> | null = null;
let attempts = 0;

const readJsonArray = <T>(key: string): T[] => {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return [];
    const parsed: unknown = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as T[]) : [];
  } catch {
    return [];
  }
};

const writeJson = (key: string, value: unknown): void => {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    /* хранилище недоступно — журнал и очередь не критичны */
  }
};

const store = (name: string, params?: AnalyticsParams): void => {
  const events = readJsonArray<AnalyticsEvent>(LOG_KEY);
  events.unshift({ at: new Date().toISOString(), name, params });
  writeJson(LOG_KEY, events.slice(0, MAX_EVENTS));
};

const canSendToVk = (): boolean => {
  try {
    return bridge.supports('VKWebAppTrackEvent');
  } catch {
    return false;
  }
};

/* ------------------------------ сервер ------------------------------ */

const readQueue = (): QueuedEvent[] =>
  readJsonArray<QueuedEvent>(QUEUE_KEY).filter(
    (event): event is QueuedEvent =>
      Boolean(event) && typeof event.n === 'string' && typeof event.t === 'string'
  );

const writeQueue = (queue: QueuedEvent[]): void => {
  // Хвост важнее начала: при переполнении выбрасываем самые старые события,
  // а не только что случившиеся.
  writeJson(QUEUE_KEY, queue.slice(-MAX_QUEUE));
};

/** Постоянный id устройства. Случайный, не связан ни с VK, ни с телефоном. */
const getDeviceId = (): string => {
  try {
    const existing = localStorage.getItem(DEVICE_KEY);
    if (existing && DEVICE_RE.test(existing)) return existing;
  } catch {
    /* ниже создадим новый */
  }

  const bytes = new Uint8Array(16);
  try {
    crypto.getRandomValues(bytes);
  } catch {
    for (let index = 0; index < bytes.length; index += 1) {
      bytes[index] = Math.floor(Math.random() * 256);
    }
  }
  const id = Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join('');

  try {
    localStorage.setItem(DEVICE_KEY, id);
  } catch {
    /* без хранилища id будет новым при каждом запуске — не страшно */
  }
  return id;
};

const postEvents = async (batch: QueuedEvent[]): Promise<boolean> => {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
  try {
    const response = await fetch(`${BACKEND_URL}?action=event`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ uid: getDeviceId(), events: batch }),
      signal: controller.signal,
      // keepalive позволяет дослать пачку, когда вкладку уже закрывают
      keepalive: true,
    });
    return response.ok;
  } catch {
    return false;
  } finally {
    clearTimeout(timer);
  }
};

const scheduleFlush = (delay: number = FLUSH_DELAY_MS): void => {
  if (typeof window === 'undefined') return;
  if (flushTimer !== null) return;
  flushTimer = setTimeout(() => {
    flushTimer = null;
    void flushEvents().then(() => {
      if (readQueue().length && attempts < MAX_ATTEMPTS) {
        scheduleFlush(RETRY_DELAY_MS);
      }
    });
  }, delay);
};

/**
 * Отправить накопленные события. Никогда не бросает: аналитика не имеет права
 * мешать человеку бегать. Пачка снимается с очереди только после успешного
 * ответа, поэтому при потере сети события не теряются.
 */
export const flushEvents = (): Promise<void> => {
  if (!BACKEND_ENABLED) return Promise.resolve();
  if (flushing) return flushing;

  const queue = readQueue();
  if (!queue.length) return Promise.resolve();

  const batch = queue.slice(0, BATCH_SIZE);

  flushing = (async () => {
    const ok = await postEvents(batch);
    if (!ok) {
      attempts += 1;
      return;
    }
    attempts = 0;
    writeQueue(readQueue().slice(batch.length));
  })().finally(() => {
    flushing = null;
  });

  return flushing;
};

const enqueue = (name: string): void => {
  if (!BACKEND_ENABLED) return;
  const queue = readQueue();
  queue.push({ n: name, t: new Date().toISOString() });
  writeQueue(queue);
};

/* ------------------------------ публичное ------------------------------ */

/** Отправить событие. Никогда не бросает и не блокирует интерфейс */
export const track = (name: string, params?: AnalyticsParams): void => {
  store(name, params);
  enqueue(name);
  attempts = 0;
  scheduleFlush();

  if (!canSendToVk()) return;
  try {
    void bridge
      .send('VKWebAppTrackEvent', {
        event_name: name,
        event_params: params ?? {},
      })
      .catch(() => null);
  } catch {
    /* вне VK моста нет — остаёмся с локальным журналом */
  }
};

const installLifecycle = (): void => {
  if (typeof document === 'undefined' || typeof window === 'undefined') return;

  // Уход со страницы — последняя возможность дослать пачку
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') void flushEvents();
  });
  window.addEventListener('pagehide', () => {
    void flushEvents();
  });
};

/** Отметить открытие приложения один раз за сессию */
export const initAnalytics = (): void => {
  if (started) return;
  started = true;
  installLifecycle();
  // Хвост прошлой сессии — отправляем до нового события
  void flushEvents();
  track('app_open');
};

export const getAnalyticsLog = (): AnalyticsEvent[] =>
  readJsonArray<AnalyticsEvent>(LOG_KEY).filter(
    (item): item is AnalyticsEvent =>
      Boolean(item) && typeof item === 'object' && typeof item.name === 'string'
  );

export const clearAnalyticsLog = (): void => {
  try {
    localStorage.removeItem(LOG_KEY);
  } catch {
    /* ничего */
  }
};
