// src/utils/userUtils.ts
import bridge from '@vkontakte/vk-bridge';

export interface VKUser {
  id: number;
  first_name: string;
  last_name: string;
  photo_100: string;
}

const BRIDGE_TIMEOUT_MS = 4000;
const LOCAL_USER_KEY = 'traveltosport_local_user_id';

const withTimeout = <T>(promise: Promise<T>, ms: number): Promise<T> =>
  Promise.race([
    promise,
    new Promise<T>((_, reject) => setTimeout(() => reject(new Error('timeout')), ms)),
  ]);

/**
 * Запущено ли приложение внутри VK (мобильный клиент или iframe на сайте).
 *
 * Вне VK мост некому ответить, и его запросы не завершаются никогда — поэтому
 * такие запросы нужно вообще не отправлять, а работать по параметрам адреса
 * или по локальному идентификатору.
 */
export const isVkEnvironment = (): boolean => {
  try {
    if (typeof bridge.isEmbedded === 'function') return bridge.isEmbedded();
    if (typeof bridge.isWebView === 'function') return bridge.isWebView();
  } catch {
    /* мост недоступен — считаем, что мы вне VK */
  }
  return false;
};

let bridgeReady: Promise<void> | null = null;

/**
 * Дождаться VKWebAppInit.
 *
 * Клиент VK отвечает ошибкой на запросы, отправленные до инициализации, —
 * именно из-за этого профиль и импорт не получали пользователя. Завершается
 * всегда: вне VK сразу, внутри VK не позже таймаута.
 */
export const ensureBridgeReady = (): Promise<void> => {
  if (!isVkEnvironment()) return Promise.resolve();
  if (!bridgeReady) {
    bridgeReady = withTimeout(bridge.send('VKWebAppInit'), BRIDGE_TIMEOUT_MS)
      .then(() => undefined)
      .catch((error) => {
        console.error('❌ Bridge init error:', error);
      });
  }
  return bridgeReady;
};

export const getCurrentUser = async (): Promise<VKUser | null> => {
  if (!isVkEnvironment()) return null;
  // Спрашивать профиль до инициализации нельзя: клиент отвечает ошибкой.
  await ensureBridgeReady();
  try {
    const user = await withTimeout(bridge.send('VKWebAppGetUserInfo'), BRIDGE_TIMEOUT_MS);
    return user as VKUser;
  } catch (error) {
    console.error('Ошибка получения пользователя:', error);
    return null;
  }
};

/** Идентификатор пользователя из параметров запуска (мост или адресная строка). */
const launchUserId = (): number | null => {
  try {
    const params = new URLSearchParams(window.location.search);
    const raw = params.get('vk_user_id');
    const id = raw ? Number(raw) : NaN;
    return Number.isFinite(id) && id > 0 ? id : null;
  } catch {
    return null;
  }
};

const launchUserIdFromBridge = async (): Promise<number | null> => {
  try {
    const params = await withTimeout(bridge.send('VKWebAppGetLaunchParams'), BRIDGE_TIMEOUT_MS);
    const id = Number((params as { vk_user_id?: string | number }).vk_user_id);
    return Number.isFinite(id) && id > 0 ? id : null;
  } catch {
    return null;
  }
};

/**
 * Локальный идентификатор для запуска вне VK.
 *
 * Отрицательный, чтобы никогда не совпасть с настоящим id пользователя VK:
 * иначе треки гостя и пользователя перемешались бы в одном хранилище.
 */
const localUserId = (): number => {
  try {
    const stored = Number(localStorage.getItem(LOCAL_USER_KEY));
    if (Number.isFinite(stored) && stored < 0) return stored;
    const created = -Date.now();
    localStorage.setItem(LOCAL_USER_KEY, String(created));
    return created;
  } catch {
    return -1;
  }
};

/**
 * Идентификатор пользователя для хранения тренировок.
 *
 * Всегда завершается: если VK не ответил, берётся vk_user_id из адреса, а вне
 * VK — постоянный локальный идентификатор. Без этого профиль и импорт GPX
 * навсегда оставались в состоянии загрузки там, где мост молчит.
 */
export const getCurrentUserId = async (): Promise<number> => {
  // VK передаёт id уже в адресе запуска: он есть сразу, и ждать мост не нужно.
  const fromUrl = launchUserId();
  if (fromUrl) return fromUrl;

  if (isVkEnvironment()) {
    const user = await getCurrentUser();
    if (user?.id) return user.id;

    const fromBridge = await launchUserIdFromBridge();
    if (fromBridge) return fromBridge;
  }

  return localUserId();
};
