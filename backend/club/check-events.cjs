// Проверка backend/club/events.js без сети: хранилище подменяется заглушкой,
// потому что настоящий storage.js ходит в Object Storage.
//
// Запуск: npm run check:backend
const path = require('path');

const clubDir = __dirname;
const storage = require(path.join(clubDir, 'storage.js'));

const saved = [];
storage.saveEvent = async (date, name, device) => {
  saved.push({ date, name, device });
};

const dayData = {};
storage.getDayEvents = async (date) => dayData[date] || {};

// events.js забирает функции из storage при загрузке — поэтому патчим раньше
const events = require(path.join(clubDir, 'events.js'));

const moscowToday = () =>
  new Date(Date.now() + 3 * 3600 * 1000).toISOString().slice(0, 10);

const checks = [];
const check = (name, ok, detail) => checks.push({ name, ok: Boolean(ok), detail });

(async () => {
  /* 1. Обычная пачка: мусор отбрасывается, остальное сохраняется */
  saved.length = 0;
  let result = await events.ingestEvents({
    uid: 'a'.repeat(32),
    events: [
      { n: 'app_open', t: new Date().toISOString() },
      { n: 'screen_home' },
      { n: 'BAD NAME' },
      { n: 'UPPER' },
      { n: 'x' },
      { n: 'app_open' },
      null,
      'строка',
    ],
  });
  check(
    'валидные события сохранены, дубли внутри пачки сняты, мусор отброшен',
    result.saved === 2 && saved.length === 2,
    result
  );
  check(
    'дубль в пачке оставил один объект на имя и день',
    saved.filter((item) => item.name === 'app_open').length === 1,
    saved.map((s) => s.name)
  );
  check('имена только из шаблона', saved.every((item) => /^[a-z][a-z0-9_]{1,39}$/.test(item.name)), saved.map((s) => s.name));

  /* 2. Устройство хешируется: в хранилище не попадает то, что прислал клиент */
  check(
    'устройство хешировано и коротко',
    saved.every((item) => /^[0-9a-f]{24}$/.test(item.device)),
    saved[0] && saved[0].device
  );
  check(
    'один и тот же uid даёт один и тот же хеш',
    new Set(saved.map((item) => item.device)).size === 1
  );

  /* 3. Пустой и битый uid — отказ */
  check('пустой uid отклонён', (await events.ingestEvents({ uid: '', events: [{ n: 'app_open' }] })).error === 'uid');
  check('короткий uid отклонён', (await events.ingestEvents({ uid: 'abc', events: [{ n: 'app_open' }] })).error === 'uid');
  check(
    'uid с запрещёнными символами отклонён',
    (await events.ingestEvents({ uid: 'a b c d e f g', events: [{ n: 'app_open' }] })).error === 'uid'
  );

  /* 4. Пустой список событий — отказ */
  check(
    'пустая пачка отклонена',
    (await events.ingestEvents({ uid: 'b'.repeat(32), events: [] })).error === 'events'
  );

  /* 5. Больше 20 событий за запрос не принимаем */
  saved.length = 0;
  // Имена разные: одинаковые схлопнулись бы в один объект, и граница пачки
  // стала бы невидимой.
  const many = Array.from({ length: 35 }, (_, index) => ({ n: `bulk_event_${index}` }));
  result = await events.ingestEvents({ uid: 'c'.repeat(32), events: many });
  check('не больше 20 событий за запрос', result.saved === 20 && saved.length === 20, result);

  /* 6. Даты: будущее прижимается к сегодня, глубокая ретроспектива — к 7 дням */
  saved.length = 0;
  await events.ingestEvents({
    uid: 'd'.repeat(32),
    events: [
      { n: 'app_open', t: new Date(Date.now() + 5 * 86400000).toISOString() },
      { n: 'screen_home', t: '2020-01-01T00:00:00.000Z' },
      { n: 'share_done', t: 'не дата' },
    ],
  });
  const today = moscowToday();
  check('будущее событие записано сегодня', saved[0].date === today, saved[0].date);
  check('очень старое событие прижато к границе 7 дней', saved[1].date >= '2026-12-14', saved[1].date);
  check('битая дата — сегодня', saved[2].date === today, saved[2].date);

  /* 7. Сводка: уникальные устройства по дням и итоги */
  dayData['2026-12-20'] = { app_open: 3, screen_home: 2 };
  dayData['2026-12-21'] = { app_open: 5, import_done: 1 };
  const stats = await events.readEventStats(2);
  check('сводка за два дня', stats.days.length === 2, stats.days.map((d) => d.date));
  check('последний день — сегодня', stats.to === today, stats.to);
  check('итоги складываются', stats.totals.app_open === 8 && stats.totals.screen_home === 2, stats.totals);

  /* 8. Границы окна: 0 дней → 1, запредельное → 31 */
  check('0 дней сводится к одному', (await events.readEventStats(0)).days.length === 1);
  check('999 дней сводится к 31', (await events.readEventStats(999)).days.length === 31);
  check('мусор вместо days → неделя', (await events.readEventStats('abc')).days.length === 7);

  const failed = checks.filter((item) => !item.ok);
  checks.forEach((item) => {
    console.log(`${item.ok ? 'OK  ' : 'FAIL'}  ${item.name}${item.ok ? '' : ` → ${JSON.stringify(item.detail)}`}`);
  });
  console.log(`\n${checks.length - failed.length}/${checks.length} проверок пройдено`);
  process.exitCode = failed.length ? 1 : 0;
})();
