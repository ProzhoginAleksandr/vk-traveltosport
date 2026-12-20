// backend/club/events.js
// Приём продуктовых событий и сводка по дням.
//
// Клиент присылает пачкой имена событий и постоянный анонимный идентификатор
// устройства. Идентификатор хешируется, поэтому в хранилище нет ничего, что
// можно привязать к человеку: только «столько-то устройств сделали это».
//
// Считаются уникальные устройства за день — это и есть нужная цифра. Отдельно
// повторные события того же устройства за день не размножаются: ключ объекта
// содержит день, имя события и хеш устройства.
const crypto = require('crypto');
const { saveEvent, getDayEvents } = require('./storage');

const EVENT_NAME_RE = /^[a-z][a-z0-9_]{1,39}$/;
const DEVICE_RE = /^[A-Za-z0-9_-]{8,64}$/;
const MAX_EVENTS_PER_REQUEST = 20;
const MAX_DAYS = 31;
const MAX_BACKDATE_DAYS = 7;
const DAY_MS = 24 * 3600 * 1000;

// Москва — UTC+3 без перехода на летнее время
const MOSCOW_OFFSET_MS = 3 * 3600 * 1000;

const moscowDate = (ms) => new Date(ms + MOSCOW_OFFSET_MS).toISOString().slice(0, 10);

const today = () => moscowDate(Date.now());

/** День события: будущее прижимаем к сегодня, глубокое прошлое — к границе */
const eventDate = (value) => {
  const now = Date.now();
  const ms = typeof value === 'string' ? Date.parse(value) : NaN;
  if (!Number.isFinite(ms)) return today();

  const date = moscowDate(ms);
  if (date > today()) return today();

  const oldest = moscowDate(now - MAX_BACKDATE_DAYS * DAY_MS);
  return date < oldest ? oldest : date;
};

/** Хеш устройства: стабильный, короткий и необратимый */
const hashDevice = (device) =>
  crypto.createHash('sha256').update(String(device)).digest('hex').slice(0, 24);

const isValidEvent = (event) =>
  Boolean(event) &&
  typeof event === 'object' &&
  typeof event.n === 'string' &&
  EVENT_NAME_RE.test(event.n);

/**
 * Принимает пачку событий. Никогда не бросает наружу: одно испорченное
 * событие не должно отменять остальные.
 * → { saved: number } либо { saved: 0, error: 'uid' | 'events' }
 */
const ingestEvents = async (body) => {
  const device = typeof body?.uid === 'string' ? body.uid : '';
  if (!DEVICE_RE.test(device)) return { saved: 0, error: 'uid' };

  const list = Array.isArray(body?.events) ? body.events.slice(0, MAX_EVENTS_PER_REQUEST) : [];
  if (!list.length) return { saved: 0, error: 'events' };

  const hashed = hashDevice(device);

  // Два одинаковых события в одной пачке — это один и тот же объект ключа.
  // Параллельные записи одного ключа в Object Storage могут конфликтовать,
  // поэтому дубли снимаем до обращения к хранилищу: остаётся по одному
  // событию на имя и день. Повторная отправка того же события с устройства
  // по-прежнему просто перезаписывает тот же объект.
  const unique = new Map();
  list.filter(isValidEvent).forEach((event) => {
    const date = eventDate(event.t);
    const key = `${date}/${event.n}`;
    if (!unique.has(key)) unique.set(key, { date, name: event.n });
  });

  const results = await Promise.all(
    Array.from(unique.values()).map((event) =>
      saveEvent(event.date, event.name, hashed).then(
        () => true,
        () => false
      )
    )
  );

  return { saved: results.filter(Boolean).length };
};

/**
 * Сводка за последние дни, включая сегодня.
 * → { from, to, days: [{ date, events: { имя: устройств } }], totals }
 */
const readEventStats = async (days) => {
  const requested = Number(days);
  const span = Math.min(Math.max(Number.isFinite(requested) ? Math.trunc(requested) : 7, 1), MAX_DAYS);

  const now = Date.now();
  const dates = [];
  for (let offset = span - 1; offset >= 0; offset -= 1) {
    dates.push(moscowDate(now - offset * DAY_MS));
  }

  const days_ = await Promise.all(dates.map((date) => getDayEvents(date)));
  const rows = dates.map((date, index) => ({ date, events: days_[index] }));

  const totals = {};
  rows.forEach((row) => {
    Object.entries(row.events).forEach(([name, count]) => {
      totals[name] = (totals[name] || 0) + count;
    });
  });

  return { from: dates[0], to: dates[dates.length - 1], days: rows, totals };
};

module.exports = { ingestEvents, readEventStats };
