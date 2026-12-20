import { createRoot } from 'react-dom/client';
import { AppConfig } from './AppConfig';
import { ErrorBoundary } from './components/ErrorBoundary';
import { getBuildId } from './utils/buildInfo';
import { applyDeepLinkHash } from './utils/deepLink';
import { installGlobalErrorHandlers } from './utils/errorLog';
import { initAnalytics } from './utils/analytics';
import { syncPlanOnStart } from './utils/cloudSync';
import { syncTracksOnStart } from './utils/trackSync';
import { ensureBridgeReady, getCurrentUserId } from './utils/userUtils';

// Метка сборки в заголовке страницы: на телефоне в браузере VK заголовок виден
// в шапке, поэтому сразу понятно, какая версия открыта — старая или новая.
const buildId = getBuildId();
if (buildId) document.title = `TraveltoSport · ${buildId}`;

// Диплинк из уведомления VK приходит в хеше адреса. Приводим его к виду,
// понятному хеш-роутеру, до отрисовки — иначе открылась бы главная.
applyDeepLinkHash();

// Шрифт интерфейса грузим сразу: канвас карточки умеет рисовать только уже
// загруженными шрифтами, иначе вместо Oswald в картинку попадёт запасной.
if (typeof document.fonts?.load === 'function') {
  void document.fonts.load('400 16px Oswald');
  void document.fonts.load('600 16px Oswald');
  void document.fonts.load('700 16px Oswald');
}

// Инициализацию моста выполняет ensureBridgeReady: её же ждут профиль и
// импорт, иначе запрос профиля уходит раньше и VK отвечает ошибкой.
ensureBridgeReady().then(() => {
  console.log('✅ Bridge init OK');
  void (async () => {
    // Если локальная история пуста, поднимаем резервную копию тренировок.
    // getCurrentUserId всегда завершается (в отличие от запроса к мосту вне
    // VK), поэтому синхронизация плана ниже не ждёт ответа бесконечно.
    const userId = await getCurrentUserId();
    const restored = await syncTracksOnStart(userId);
    if (restored) window.dispatchEvent(new Event('traveltosport:tracks-restored'));
    // Подтягиваем облачную копию плана, если она свежее локальной
    await syncPlanOnStart();
  })();
});

installGlobalErrorHandlers();
initAnalytics();

createRoot(document.getElementById('root')!).render(
  <ErrorBoundary>
    <AppConfig />
  </ErrorBoundary>
);

// Прячем заставку после первого кадра и загрузки шрифта, но не ждём дольше
// 700 мс: на медленной сети лучше показать приложение в запасном шрифте.
const splash = document.getElementById('splash');
let splashHidden = false;
const hideSplash = () => {
  if (!splash || splashHidden) return;
  splashHidden = true;
  splash.classList.add('is-hidden');
  window.setTimeout(() => splash.remove(), 500);
};

const revealApp = () => window.setTimeout(hideSplash, 180);
if (document.fonts?.ready) {
  document.fonts.ready.then(revealApp).catch(revealApp);
  window.setTimeout(revealApp, 700);
} else {
  revealApp();
}

if (import.meta.env.MODE === 'development') {
  import('./eruda.ts');
}
