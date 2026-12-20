// backend/club/stats.cjs
// Показывает накопленные события человеческим текстом.
//
// Запуск: npm run stats [дней]   (по умолчанию 7)
//
// Нужны те самые пять цифр из плана: сколько людей открыли приложение,
// дошли до главного экрана, открыли план, импортировали тренировку и
// поделились пробежкой. Отдельно — согласие на уведомления: без него
// одобренные тексты 7/30 некому отправлять.
const DEFAULT_URL = 'https://functions.yandexcloud.net/d4egbl61em35u2olafva';
const DEFAULT_DAYS = 7;

const url = (process.env.BACKEND_URL || DEFAULT_URL).replace(/\/+$/, '');

const requested = Number(process.argv[2]);
const days = Number.isFinite(requested) && requested > 0 ? Math.min(Math.trunc(requested), 31) : DEFAULT_DAYS;

/** Порядок воронки: от открытия к действию, как в плане */
const FUNNEL = [
  ['открыли приложение', 'app_open'],
  ['увидели главный экран', 'screen_home'],
  ['открыли план подготовки', 'screen_race_plan'],
  ['импортировали тренировку', 'import_done'],
  ['поделились пробежкой', 'share_done'],
];

/** Что смотрим по уведомлениям: запрос разрешения и его исход */
const CONSENT = [
  ['запросили разрешение', 'notifications_prompt'],
  ['согласились', 'notifications_granted'],
  ['отказались', 'notifications_denied'],
  ['диалог не ответил', 'notifications_timeout'],
];

const pad = (value, width) => String(value).padStart(width);
const cut = (value, width) => (value.length > width ? `${value.slice(0, width - 1)}…` : value.padEnd(width));

const percent = (part, total) => (total > 0 ? `${Math.round((part / total) * 100)}%` : '—');

const main = async () => {
  let data;
  try {
    const response = await fetch(`${url}?action=events&days=${days}`);
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    data = await response.json();
  } catch (error) {
    console.error(`Не удалось получить статистику: ${error.message}`);
    console.error(`Адрес: ${url}`);
    process.exitCode = 1;
    return;
  }

  const dates = data.days.map((day) => day.date);
  const dayNumbers = dates.map((date) => date.slice(8));
  const totals = data.totals || {};
  const names = Object.keys(totals).sort((a, b) => totals[b] - totals[a]);
  const countOf = (name) => totals[name] || 0;

  console.log('');
  console.log(`События за ${days} дн.: ${dates[0]} … ${dates[dates.length - 1]} (Москва)`);
  console.log(`Уникальных устройств в день. Адрес: ${url}`);
  console.log('');

  if (!names.length) {
    console.log('Событий пока нет.');
    console.log('Так бывает, если обновление ещё не открывали: приложение отправляет');
    console.log('первые отметки при следующем запуске, пачкой через несколько секунд.');
    return;
  }

  const nameWidth = 22;
  console.log(`${'событие'.padEnd(nameWidth)}${dayNumbers.map((value) => pad(value, 4)).join('')}${pad('всего', 7)}`);
  console.log('-'.repeat(nameWidth + dayNumbers.length * 4 + 7));

  names.forEach((name) => {
    const cells = data.days.map((day) => pad(day.events[name] || 0, 4)).join('');
    console.log(`${cut(name, nameWidth)}${cells}${pad(totals[name], 7)}`);
  });

  console.log('');
  console.log('Воронка:');
  const opened = countOf('app_open');
  FUNNEL.forEach(([label, name]) => {
    const value = countOf(name);
    const share = label === FUNNEL[0][0] ? '' : `  ${percent(value, opened)} от открывших`;
    console.log(`  ${label.padEnd(26)}${pad(value, 5)}${share}`);
  });

  if (CONSENT.some(([, name]) => countOf(name) > 0)) {
    const prompted = countOf('notifications_prompt');
    console.log('');
    console.log('Уведомления:');
    CONSENT.forEach(([label, name]) => {
      const value = countOf(name);
      const share = name === 'notifications_prompt' ? '' : `  ${percent(value, prompted)} от запросивших`;
      console.log(`  ${label.padEnd(26)}${pad(value, 5)}${share}`);
    });
  }

  const missing = FUNNEL.filter(([, name]) => !countOf(name)).map(([label]) => label);
  if (missing.length) {
    console.log('');
    console.log(`Ещё ни разу не случалось: ${missing.join(', ')}.`);
  }
};

void main();
