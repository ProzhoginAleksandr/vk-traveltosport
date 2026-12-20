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
import { BACKEND_ENABLED, BACKEND_URL, resolveBackendUrl } from './backend';

/** Адрес бэкенда по значению переменной сборки. Пустая строка — блок скрыт. */
export const resolveClubApiUrl = resolveBackendUrl;

export const CLUB_API_URL = BACKEND_URL;

/** Месячная цель клуба, км */
export const CLUB_MONTH_GOAL_KM = 1000;

export const CLUB_ENABLED = BACKEND_ENABLED;
