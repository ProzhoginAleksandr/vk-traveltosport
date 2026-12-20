// src/components/CommunityCard.tsx
// Карточка сообщества приложения.
//
// Зачем она в приложении. Сообщество — единственное место, где выходят новости,
// видеоинструкции и анонсы забегов, но из приложения туда не вело ни одной
// ссылки: человеку приходилось искать сообщество поиском. Здесь два действия:
// ссылки (работают всегда и на любой платформе) и подписка через нативный диалог
// VK (только внутри VK и только тем, кто ещё не подписан).
//
// Кнопку «Вступить» показываем лишь когда точно знаем, что человек не подписан:
// для большинства пользователей приложения ответ обратный, а нативный диалог на
// повторное вступление отвечает ошибкой.

import { useEffect, useState } from 'react';
import { Cell, Group, Header, Text } from '@vkontakte/vkui';

import { COMMUNITY_GUIDE_URL, COMMUNITY_NAME, COMMUNITY_URL } from '../config/community';
import {
  getCommunityMembership,
  joinCommunity,
  type CommunityMembership,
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

export const CommunityCard = () => {
  // null — ответа ещё нет. Пока его нет, показываем только ссылки: они верны при
  // любом ответе, поэтому карточка не мигает кнопкой подписки.
  const [membership, setMembership] = useState<CommunityMembership | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let alive = true;
    void getCommunityMembership().then((value) => {
      if (alive) setMembership(value);
    });
    return () => {
      alive = false;
    };
  }, []);

  const join = async () => {
    if (busy) return;
    setBusy(true);
    const joined = await joinCommunity('profile');
    setBusy(false);
    // Отказ оставляем как есть: предлагать второй раз в том же заходе — это уже
    // выпрашивание.
    if (joined) setMembership('member');
  };

  return (
    <Group
      header={
        <Header style={{ color: '#FFFFFF', fontFamily: HEADER_FONT }}>
          🏃 Сообщество {COMMUNITY_NAME}
        </Header>
      }
      style={GROUP_STYLE}
    >
      {membership === 'guest' && (
        <Cell onClick={join} style={{ background: 'transparent' }}>
          {rowContent(
            'Вступить в сообщество',
            'Анонсы забегов, разборы тренировок и инструкции по приложению.'
          )}
        </Cell>
      )}

      <Cell
        href={COMMUNITY_URL}
        target="_blank"
        rel="noopener noreferrer"
        style={{ background: 'transparent' }}
      >
        {rowContent('Открыть сообщество', 'Новости, анонсы и обсуждения в ВК.')}
      </Cell>

      <Cell
        href={COMMUNITY_GUIDE_URL}
        target="_blank"
        rel="noopener noreferrer"
        style={{ background: 'transparent' }}
      >
        {rowContent('Видеоинструкции', 'Как пользоваться приложением — короткие ролики.')}
      </Cell>
    </Group>
  );
};

export default CommunityCard;
