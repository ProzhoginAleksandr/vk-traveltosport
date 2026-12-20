// src/utils/deepLink.ts
// Диплинки из уведомлений VK.
//
// В параметрах `notifications.sendMessage` есть поле `fragment` — содержимое
// хеша адреса. VK подставляет его в адрес запуска приложения, но ведущий слэш
// не гарантирует: приходит и `#race_plan`, и `#/race_plan`. Хеш-роутер
// (createHashRouter в routes.ts) понимает только второй вид, поэтому без
// нормализации уведомление «план на эту неделю» открывало бы главную.
//
// Нормализация делается до отрисовки приложения: незнакомый путь роутер сам
// уведёт на главную через notFoundRedirectPath, поэтому список панелей здесь
// дублировать не нужно.

/** Вернуть исправленный хеш или null, если менять нечего. */
export const normalizeDeepLinkHash = (hash: string): string | null => {
  const raw = hash.replace(/^#/, '');
  if (!raw) return null;
  // Уже путь роутера (`/race_plan`) или служебный хеш (`#!`) — не трогаем.
  if (raw.startsWith('/') || raw.startsWith('!')) return null;

  const [path, query] = raw.split('?');
  if (!path) return null;

  return `#/${path}${query ? `?${query}` : ''}`;
};

/** Привести текущий адрес к виду, понятному хеш-роутеру. Никогда не бросает. */
export const applyDeepLinkHash = (): void => {
  try {
    const next = normalizeDeepLinkHash(window.location.hash);
    if (!next) return;
    // replaceState, а не присваивание location.hash: присваивание добавило бы
    // запись в историю, и кнопка «назад» вернула бы человека на адрес без
    // слэша, откуда роутер увёл бы его на главную — то есть из приложения.
    //
    // Ссылка относительная (только хеш), поэтому параметры запуска VK —
    // vk_user_id и подпись — в адресе остаются: по ним приложение находит
    // тренировки пользователя. Абсолютный адрес здесь был бы опасен.
    if (typeof window.history?.replaceState === 'function') {
      window.history.replaceState(null, '', next);
      return;
    }
    window.location.hash = next;
  } catch {
    /* адрес недоступен — работаем как обычно, с главной */
  }
};
