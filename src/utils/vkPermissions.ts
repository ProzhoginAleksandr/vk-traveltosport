// src/utils/vkPermissions.ts
// Разрешения VK, которые возвращают пользователя: уведомления, «в избранное»,
// ярлык на главном экране и подписка на сообщество приложения.
//
// Зачем отдельный модуль. У каждого запроса своё состояние — поддерживается ли
// он вообще, выдано ли уже разрешение, спрашивали ли раньше, отказался ли
// пользователь, — а дёргать их нужно из разных мест: после первого полезного
// действия и из профиля. Здесь это состояние собрано в одном месте, а экраны
// вызывают готовые функции.
//
// Все функции завершаются всегда: вне VK, при отказе пользователя и при
// молчании моста (таймаут). Ни одна не бросает исключение — случайный отказ VK
// не должен ломать экран, на котором человек только что получил результат.

import bridge from '@vkontakte/vk-bridge';

import { COMMUNITY_ID } from '../config/community';
import { track } from './analytics';
import { ensureBridgeReady, isVkEnvironment } from './userUtils';

const TIMEOUT_MS = 8000;

const NOTIFICATIONS_KEY = 'traveltosport_notifications_state';
const NOTIFICATIONS_ASKED_AT_KEY = 'traveltosport_notifications_asked_at';
const FAVORITES_KEY = 'traveltosport_favorites_added';
const HOME_SCREEN_KEY = 'traveltosport_home_screen_added';
const COMMUNITY_JOINED_KEY = 'traveltosport_community_joined';

/**
 * Как часто можно показывать диалог разрешения автоматически.
 *
 * Если мост не ответил (таймаут), ответа мы не знаем и состояние остаётся
 * «не спрашивали» — без этого ограничения диалог всплывал бы при каждом
 * создании плана. Неделя — компромисс: не навязчиво и не навсегда.
 */
const ASK_COOLDOWN_MS = 7 * 24 * 60 * 60 * 1000;

/**
 * Состояние разрешения на уведомления.
 *
 * `unknown` — ещё не спрашивали. `denied` — VK ответил отказом: диалог
 * повторно не показываем, иначе приложение начинает выпрашивать. Таймаут
 * отказом не считается: мост мог просто не ответить в этот раз.
 */
export type NotificationsState = 'unknown' | 'granted' | 'denied';

/** Доступность ярлыка на главном экране. */
export type HomeScreenState = 'unsupported' | 'added' | 'available';

/**
 * Состоит ли пользователь в сообществе приложения.
 *
 * `unknown` — платформа не ответила или не сообщает членство (для частных
 * сообществ поле не приходит). В этом случае кнопку «Вступить» не показываем:
 * нативный диалог на повторное вступление отвечает ошибкой.
 */
export type CommunityMembership = 'member' | 'guest' | 'unknown';

const readState = (key: string): string | null => {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
};

const readNumber = (key: string): number => {
  const raw = readState(key);
  const value = raw ? Number(raw) : NaN;
  return Number.isFinite(value) ? value : 0;
};

const writeState = (key: string, value: string | null): void => {
  try {
    if (value === null) localStorage.removeItem(key);
    else localStorage.setItem(key, value);
  } catch {
    /* приватный режим и переполненное хранилище не должны ломать вызов */
  }
};

/** Методы моста, которыми пользуется этот модуль. */
type PermissionMethod =
  | 'VKWebAppAllowNotifications'
  | 'VKWebAppAddToFavorites'
  | 'VKWebAppAddToHomeScreen'
  | 'VKWebAppAddToHomeScreenInfo'
  | 'VKWebAppGetGroupInfo'
  | 'VKWebAppJoinGroup';

const supports = (method: PermissionMethod): boolean => {
  try {
    return bridge.supports(method);
  } catch {
    return false;
  }
};

const withTimeout = <T,>(promise: Promise<T>, ms: number): Promise<T> =>
  Promise.race([
    promise,
    new Promise<T>((_, reject) => {
      setTimeout(() => reject(new Error('timeout')), ms);
    }),
  ]);

const isTimeout = (error: unknown): boolean => error instanceof Error && error.message === 'timeout';

export const getNotificationsState = (): NotificationsState => {
  const raw = readState(NOTIFICATIONS_KEY);
  return raw === 'granted' || raw === 'denied' ? raw : 'unknown';
};

/** Спрашивали ли разрешение в последнюю неделю (защита от повторных диалогов). */
export const isNotificationsAskCoolingDown = (now: number = Date.now()): boolean => {
  const askedAt = readNumber(NOTIFICATIONS_ASKED_AT_KEY);
  return askedAt > 0 && now - askedAt < ASK_COOLDOWN_MS;
};

/**
 * Можно ли спрашивать разрешение на уведомления прямо сейчас.
 *
 * false вне VK и на платформах, где запрос не поддержан: показывать кнопку,
 * которая ничего не делает, хуже, чем не показывать её вовсе.
 */
export const canAskNotifications = (): boolean =>
  isVkEnvironment() && supports('VKWebAppAllowNotifications') && getNotificationsState() !== 'granted';

export interface RequestOptions {
  /**
   * Спрашивать даже после прошлого отказа. Только для кнопки в профиле, где
   * человек нажал сам: автоматически так делать нельзя.
   */
  force?: boolean;
}

/**
 * Показать диалог разрешения на уведомления. true — пользователь разрешил.
 *
 * Без этого вызова VK не доставляет ни одного уведомления приложения, даже
 * когда тексты уже одобрены модерацией: получателей просто нет.
 */
export const requestNotifications = async (
  source: string,
  options: RequestOptions = {}
): Promise<boolean> => {
  if (!isVkEnvironment()) return false;

  const state = getNotificationsState();
  if (state === 'granted') return true;
  if (state === 'denied' && !options.force) return false;
  if (!supports('VKWebAppAllowNotifications')) return false;
  if (!options.force && isNotificationsAskCoolingDown()) return false;

  // Запрос до VKWebAppInit клиент отклоняет — порядок важен.
  await ensureBridgeReady();
  writeState(NOTIFICATIONS_ASKED_AT_KEY, String(Date.now()));
  track('notifications_prompt', { source });

  try {
    await withTimeout(bridge.send('VKWebAppAllowNotifications'), TIMEOUT_MS);
    writeState(NOTIFICATIONS_KEY, 'granted');
    track('notifications_granted', { source });
    return true;
  } catch (error) {
    if (isTimeout(error)) {
      track('notifications_timeout', { source });
      return false;
    }
    writeState(NOTIFICATIONS_KEY, 'denied');
    track('notifications_denied', { source });
    return false;
  }
};

export const canAddToFavorites = (): boolean =>
  isVkEnvironment() && supports('VKWebAppAddToFavorites') && readState(FAVORITES_KEY) !== '1';

/** Добавить приложение в «Избранное»: возврат без всякого уведомления. */
export const addToFavorites = async (source: string): Promise<boolean> => {
  if (readState(FAVORITES_KEY) === '1') return true;
  if (!canAddToFavorites()) return false;

  await ensureBridgeReady();
  try {
    await withTimeout(bridge.send('VKWebAppAddToFavorites'), TIMEOUT_MS);
    writeState(FAVORITES_KEY, '1');
    track('favorites_added', { source });
    return true;
  } catch (error) {
    track(isTimeout(error) ? 'favorites_timeout' : 'favorites_failed', { source });
    return false;
  }
};

/**
 * Доступен ли ярлык на этой платформе.
 *
 * Проверяем именно VKWebAppAddToHomeScreen, а не платформу: по документации VK
 * ярлык умеет только приложение ВКонтакте на Android, поэтому метод сам
 * отвечает за нас — и на iOS, и в десктопной версии он вернёт false.
 */
const canAddShortcut = (): boolean =>
  isVkEnvironment() && supports('VKWebAppAddToHomeScreen');

/**
 * Что сейчас с ярлыком на главном экране.
 *
 * `available` — можно предложить, `unsupported` — платформа не умеет (на iOS
 * ярлыка нет), `added` — уже добавлен. Спрашивать нужно именно состояние: без
 * него кнопка «на главный экран» на части устройств молча не работает.
 */
export const getHomeScreenState = async (): Promise<HomeScreenState> => {
  if (readState(HOME_SCREEN_KEY) === '1') return 'added';
  if (!canAddShortcut()) return 'unsupported';
  // Клиент умеет добавить ярлык, но не умеет рассказать о нём: метод
  // VKWebAppAddToHomeScreenInfo появился позже. Предлагаем — повторный вызов
  // ярлыка безвреден.
  if (!supports('VKWebAppAddToHomeScreenInfo')) return 'available';

  await ensureBridgeReady();
  try {
    const info = (await withTimeout(bridge.send('VKWebAppAddToHomeScreenInfo'), TIMEOUT_MS)) as {
      is_feature_supported?: boolean;
      is_added_to_home_screen?: boolean;
    };
    if (info?.is_added_to_home_screen) {
      writeState(HOME_SCREEN_KEY, '1');
      return 'added';
    }
    // Поле обязательно в ответе платформы; если его нет, верим проверке
    // поддержки выше, а не догадке.
    if (info?.is_feature_supported === false) return 'unsupported';
    return 'available';
  } catch {
    // Мост не ответил. Ярлык при этом доступен: если добавить его нельзя,
    // VKWebAppAddToHomeScreen сам вернёт ошибку, и мы ничего не покажем.
    return 'available';
  }
};

export const addToHomeScreen = async (source: string): Promise<boolean> => {
  if (!isVkEnvironment() || !supports('VKWebAppAddToHomeScreen')) return false;

  await ensureBridgeReady();
  try {
    await withTimeout(bridge.send('VKWebAppAddToHomeScreen'), TIMEOUT_MS);
    writeState(HOME_SCREEN_KEY, '1');
    track('home_screen_added', { source });
    return true;
  } catch (error) {
    track(isTimeout(error) ? 'home_screen_timeout' : 'home_screen_failed', { source });
    return false;
  }
};

/** Подписан ли пользователь на сообщество (по нашим прошлым ответам). */
export const isCommunityJoined = (): boolean => readState(COMMUNITY_JOINED_KEY) === '1';

/**
 * Состоит ли пользователь в сообществе приложения.
 *
 * Нужно, чтобы не предлагать «Вступить» тому, кто уже подписан: нативный диалог
 * на повторное вступление отвечает ошибкой, а для аудитории приложения это
 * большинство — оно и пришло из сообщества. Поле `is_member` платформа не
 * возвращает для частных сообществ, поэтому у ответа три состояния, а не два.
 */
export const getCommunityMembership = async (): Promise<CommunityMembership> => {
  if (isCommunityJoined()) return 'member';
  if (!isVkEnvironment() || !supports('VKWebAppGetGroupInfo')) return 'unknown';

  await ensureBridgeReady();
  try {
    const info = (await withTimeout(
      bridge.send('VKWebAppGetGroupInfo', { group_id: COMMUNITY_ID }),
      TIMEOUT_MS
    )) as { is_member?: number };
    if (info?.is_member === 1) {
      writeState(COMMUNITY_JOINED_KEY, '1');
      return 'member';
    }
    return info?.is_member === 0 ? 'guest' : 'unknown';
  } catch {
    return 'unknown';
  }
};

export const canJoinCommunity = (): boolean =>
  !isCommunityJoined() && isVkEnvironment() && supports('VKWebAppJoinGroup');

/**
 * Показать нативный диалог подписки на сообщество приложения.
 * true — пользователь подписался.
 */
export const joinCommunity = async (source: string): Promise<boolean> => {
  if (isCommunityJoined()) return true;
  if (!canJoinCommunity()) return false;

  await ensureBridgeReady();
  try {
    const data = (await withTimeout(
      bridge.send('VKWebAppJoinGroup', { group_id: COMMUNITY_ID }),
      TIMEOUT_MS
    )) as { result?: boolean };
    if (!data?.result) {
      // Человек закрыл окно предложения: это не ошибка, но и не подписка.
      track('community_join_denied', { source });
      return false;
    }
    writeState(COMMUNITY_JOINED_KEY, '1');
    track('community_joined', { source });
    return true;
  } catch (error) {
    track(isTimeout(error) ? 'community_join_timeout' : 'community_join_failed', { source });
    return false;
  }
};

/**
 * Единая точка входа после первого полезного действия: спросить уведомления, а
 * если разрешили — предложить «в избранное».
 *
 * Диалоги нативные, поэтому за один заход не больше двух, и каждый — по разу за
 * всё время. Ярлык на главный экран здесь не трогаем: он стоит в профиле, где
 * человек выбирает его сам. Вызывать эту функцию безопасно сколько угодно раз:
 * повторные вызовы ничего не показывают.
 */
export const offerReturnAccess = async (source: string): Promise<void> => {
  const granted = await requestNotifications(source);
  if (granted) await addToFavorites(source);
};
