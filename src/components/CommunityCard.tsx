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
//
// Видеоинструкций в сообществе несколько, а не одна, поэтому они собраны в
// сворачиваемый список: в закрытом виде это одна строка с числом роликов и
// длительностью — столько же места, сколько занимала прежняя ссылка, а в
// раскрытом видно каждый ролик отдельно. По умолчанию список закрыт: карточка
// сообщества не должна растягивать профиль на четыре строки чужого содержания.

import { useEffect, useState } from 'react';
import { Cell, Group, Header, Text } from '@vkontakte/vkui';

import {
  COMMUNITY_GUIDES,
  COMMUNITY_NAME,
  COMMUNITY_URL,
  communityWallUrl,
} from '../config/community';
import { formatGuideDuration } from '../utils/guideFormat';
import { plural } from '../utils/planProgress';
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

/** «4 ролика · от 0:49 до 1:22» — что человек получит, раскрыв список. */
const guidesSummary = (): string => {
  const count = COMMUNITY_GUIDES.length;
  const seconds = COMMUNITY_GUIDES.map((guide) => guide.seconds);
  const shortest = formatGuideDuration(Math.min(...seconds));
  const longest = formatGuideDuration(Math.max(...seconds));
  const word = plural(count, 'ролик', 'ролика', 'роликов');
  return `${count} ${word} · от ${shortest} до ${longest}`;
};

const GuidesStyles = () => (
  <style>{`
    .guidesToggle {
      display: flex;
      align-items: center;
      gap: 10px;
      width: 100%;
      padding: 12px 16px;
      box-sizing: border-box;
      cursor: pointer;
      background: transparent;
    }
    .guidesToggle:active { background: rgba(255, 255, 255, 0.06); }
    .guidesArrow {
      flex-shrink: 0;
      width: 14px;
      color: rgba(255, 255, 255, 0.7);
      font-size: 14px;
      line-height: 1;
      transition: transform 0.15s ease;
    }
    .guidesList { padding: 0 8px 6px; }
    .guidesItem {
      display: flex;
      align-items: center;
      gap: 10px;
      padding: 9px 8px;
      border-radius: 10px;
      text-decoration: none;
    }
    .guidesItem:active { background: rgba(255, 255, 255, 0.08); }
    .guidesIndex {
      flex-shrink: 0;
      width: 20px;
      height: 20px;
      border-radius: 50%;
      background: rgba(255, 255, 255, 0.14);
      color: #FFFFFF;
      font-size: 12px;
      line-height: 20px;
      text-align: center;
    }
    .guidesTitle {
      flex: 1;
      min-width: 0;
      color: #FFFFFF;
      font-size: 14px;
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
    }
    .guidesTime {
      flex-shrink: 0;
      color: rgba(255, 255, 255, 0.65);
      font-size: 13px;
      font-variant-numeric: tabular-nums;
    }
  `}</style>
);

export const CommunityCard = () => {
  // null — ответа ещё нет. Пока его нет, показываем только ссылки: они верны при
  // любом ответе, поэтому карточка не мигает кнопкой подписки.
  const [membership, setMembership] = useState<CommunityMembership | null>(null);
  const [busy, setBusy] = useState(false);
  const [guidesOpen, setGuidesOpen] = useState(false);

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

  const toggleGuides = () => setGuidesOpen((open) => !open);

  return (
    <Group
      header={
        <Header style={{ color: '#FFFFFF', fontFamily: HEADER_FONT }}>
          🏃 Сообщество {COMMUNITY_NAME}
        </Header>
      }
      style={GROUP_STYLE}
    >
      <GuidesStyles />

      {membership === 'guest' && (
        <Cell onClick={join} style={{ background: 'transparent' }}>
          {rowContent(
            'Вступить в сообщество',
            'Анонсы забегов, разборы тренировок и инструкции по приложению.'
          )}
        </Cell>
      )}

      {COMMUNITY_GUIDES.length > 0 && (
        <>
          {/* VKUI Cell не слушает клавиатуру, поэтому заголовок списка — свой
              div с role/aria: раскрывается и мышью, и с Enter. */}
          <div
            className="guidesToggle"
            role="button"
            tabIndex={0}
            aria-expanded={guidesOpen}
            onClick={toggleGuides}
            onKeyDown={(event) => {
              if (event.key === 'Enter' || event.key === ' ') {
                event.preventDefault();
                toggleGuides();
              }
            }}
          >
            <div style={{ flex: 1, minWidth: 0 }}>
              <Text weight="2" style={{ color: '#FFFFFF', marginBottom: 4 }}>
                Видеоинструкции
              </Text>
              <Text style={{ color: 'rgba(255,255,255,0.7)', fontSize: '13px' }}>
                {guidesSummary()}
              </Text>
            </div>
            <span
              className="guidesArrow"
              style={guidesOpen ? { transform: 'rotate(90deg)' } : undefined}
            >
              ▸
            </span>
          </div>

          {guidesOpen && (
            <div className="guidesList">
              {COMMUNITY_GUIDES.map((guide, index) => (
                <a
                  key={guide.postId}
                  className="guidesItem"
                  href={communityWallUrl(guide.postId)}
                  target="_blank"
                  rel="noopener noreferrer"
                >
                  <span className="guidesIndex">{index + 1}</span>
                  <span className="guidesTitle">{guide.title}</span>
                  <span className="guidesTime">{formatGuideDuration(guide.seconds)}</span>
                </a>
              ))}
            </div>
          )}
        </>
      )}

      <Cell
        href={COMMUNITY_URL}
        target="_blank"
        rel="noopener noreferrer"
        style={{ background: 'transparent' }}
      >
        {rowContent('Открыть сообщество', 'Новости, анонсы и обсуждения в ВК.')}
      </Cell>
    </Group>
  );
};

export default CommunityCard;
