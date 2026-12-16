// src/config/club.ts
// Клубный пробег: общая статистика по импортированным тренировкам.
//
// Адрес бэкенда можно переопределить при сборке через VITE_CLUB_API_URL
// (например, на локальный мок). Если переменная не задана или пуста,
// используется рабочий адрес функции.
//
// Раньше пустая переменная означала «блок скрыт», и клуб молча пропадал из
// каждой сборки, где её забыли передать: деплой в VK (ci.yml и локальный
// npm run deploy:prod) переменную не передавал, поэтому клубный пробег был
// виден только на GitHub Pages. Чтобы выключить блок явно, задайте
// VITE_CLUB_API_URL=off (или none/false/0).
const DEFAULT_CLUB_API_URL = 'https://functions.yandexcloud.net/d4egbl61em35u2olafva';

const DISABLED_VALUES = new Set(['off', 'none', 'false', '0']);

/** Адрес бэкенда по значению переменной сборки. Пустая строка — блок скрыт. */
export const resolveClubApiUrl = (configured: string | undefined): string => {
  const value = (configured ?? '').trim();
  if (DISABLED_VALUES.has(value.toLowerCase())) return '';
  return (value || DEFAULT_CLUB_API_URL).replace(/\/+$/, '');
};

export const CLUB_API_URL = resolveClubApiUrl(import.meta.env.VITE_CLUB_API_URL);

/** Месячная цель клуба, км */
export const CLUB_MONTH_GOAL_KM = 1000;

export const CLUB_ENABLED = CLUB_API_URL.length > 0;
