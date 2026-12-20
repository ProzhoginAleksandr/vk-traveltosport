// src/config/backend.ts
// Адрес нашей функции в Yandex Cloud.
//
// Функция называется club-stats исторически, но обслуживает два дела: клубный
// пробег и приём продуктовых событий. Адрес живёт здесь под нейтральным
// именем, чтобы клиент клуба и аналитика не тянули друг друга.
//
// Переопределяется при сборке через VITE_CLUB_API_URL (имя переменной
// оставлено прежним: оно уже прописано в сборке VK и в переменных GitHub).
// Пустое значение тоже означает «взять адрес по умолчанию», а off/none/false/0
// выключают обращения к бэкенду целиком.
const DEFAULT_BACKEND_URL = 'https://functions.yandexcloud.net/d4egbl61em35u2olafva';

const DISABLED_VALUES = new Set(['off', 'none', 'false', '0']);

export const resolveBackendUrl = (configured: string | undefined): string => {
  const value = (configured ?? '').trim();
  if (DISABLED_VALUES.has(value.toLowerCase())) return '';
  return (value || DEFAULT_BACKEND_URL).replace(/\/+$/, '');
};

export const BACKEND_URL = resolveBackendUrl(import.meta.env.VITE_CLUB_API_URL);

export const BACKEND_ENABLED = BACKEND_URL.length > 0;
