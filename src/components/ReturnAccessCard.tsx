// src/components/ReturnAccessCard.tsx
// Карточка «Напоминания и быстрый доступ» в профиле.
//
// Нужна для тех, кто уже пользуется приложением: автоматический запрос
// разрешения показывается один раз после первого полезного действия, и если
// человек тогда отказался или не дошёл до диалога, вернуться к вопросу ему
// больше негде. Здесь он решает это сам — поэтому повторный запрос после
// отказа уместен: нажатие кнопки и есть явное согласие.

import { useEffect, useState } from 'react';
import { Cell, Group, Header, Text } from '@vkontakte/vkui';

import {
  addToFavorites,
  addToHomeScreen,
  canAddToFavorites,
  canAskNotifications,
  getHomeScreenState,
  getNotificationsState,
  requestNotifications,
  type HomeScreenState,
  type NotificationsState,
} from '../utils/vkPermissions';

const HEADER_FONT = 'Oswald, Impact, "Arial Narrow", Arial, sans-serif';

const GROUP_STYLE = {
  background: 'rgba(255, 255, 255, 0.08)',
  borderRadius: '16px',
  marginBottom: '12px',
  border: '1px solid rgba(255, 255, 255, 0.12)',
  padding: '4px 0',
} as const;

const rowContent = (title: string, subtitle: string) => (
  <div style={{ width: '100%' }}>
    <Text weight="2" style={{ color: '#FFFFFF', marginBottom: 4 }}>
      {title}
    </Text>
    <Text style={{ color: 'rgba(255,255,255,0.7)', fontSize: '13px' }}>{subtitle}</Text>
  </div>
);

export const ReturnAccessCard = () => {
  const [notifications, setNotifications] = useState<NotificationsState>(() =>
    getNotificationsState()
  );
  const [canAsk, setCanAsk] = useState<boolean>(() => canAskNotifications());
  const [favorites, setFavorites] = useState<boolean>(() => canAddToFavorites());
  // null — ответа ещё нет: до него строку про ярлык не показываем.
  const [homeScreen, setHomeScreen] = useState<HomeScreenState | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let alive = true;
    void getHomeScreenState().then((state) => {
      if (alive) setHomeScreen(state);
    });
    return () => {
      alive = false;
    };
  }, []);

  const askNotifications = async () => {
    if (busy) return;
    setBusy(true);
    // force: человек нажал кнопку сам — после прежнего отказа спросить уместно.
    const granted = await requestNotifications('profile', { force: true });
    setBusy(false);
    if (granted) {
      setNotifications('granted');
      setCanAsk(false);
    }
  };

  const addFavorites = async () => {
    if (busy) return;
    setBusy(true);
    await addToFavorites('profile');
    setBusy(false);
    setFavorites(canAddToFavorites());
  };

  const pinToHomeScreen = async () => {
    if (busy) return;
    setBusy(true);
    const added = await addToHomeScreen('profile');
    setBusy(false);
    if (added) setHomeScreen('added');
  };

  const showNotifications = canAsk && notifications !== 'granted';
  const showHomeScreen = homeScreen === 'available';
  if (!showNotifications && !favorites && !showHomeScreen) return null;

  return (
    <Group
      header={<Header style={{ color: '#FFFFFF', fontFamily: HEADER_FONT }}>🔔 Возврат в приложение</Header>}
      style={GROUP_STYLE}
    >
      {showNotifications && (
        <Cell onClick={askNotifications} style={{ background: 'transparent' }}>
          {rowContent(
            'Разрешить напоминания',
            'Напомним о тренировке по плану и о закрытии недели. Без разрешения VK не доставит ни одного уведомления.'
          )}
        </Cell>
      )}

      {favorites && (
        <Cell onClick={addFavorites} style={{ background: 'transparent' }}>
          {rowContent(
            'Добавить в избранное',
            'Приложение останется под рукой в списке сервисов.'
          )}
        </Cell>
      )}

      {showHomeScreen && (
        <Cell onClick={pinToHomeScreen} style={{ background: 'transparent' }}>
          {rowContent('Ярлык на главный экран', 'Запуск в один тап, без поиска в VK.')}
        </Cell>
      )}
    </Group>
  );
};

export default ReturnAccessCard;
