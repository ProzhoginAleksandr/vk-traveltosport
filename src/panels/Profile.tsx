// src/panels/Profile.tsx
import { useState, useEffect, useMemo } from 'react';
import {
  Panel,
  Group,
  Div,
  Text,
  Avatar,
  Title,
  Cell,
  Button,
  Header,
  Card,
  CardGrid,
  Spinner,
  Select,
} from '@vkontakte/vkui';
import profileHeaderImage from '../assets/images/ProfileHeader.webp';
import { AppTabbar } from '../components/AppTabbar';
import { RankBadge } from '../components/RankBadge';
import { ShareRunModal } from '../components/ShareRunModal';
import { trackToGpx } from '../utils/gpx';
import { saveFile, textToFile } from '../utils/fileExport';
import { PageBackground } from '../components/PageBackground';
import { BackButton } from '../components/BackButton';
import { ReturnAccessCard } from '../components/ReturnAccessCard';
import { CommunityCard } from '../components/CommunityCard';
import { getCurrentUser, getCurrentUserId, VKUser } from '../utils/userUtils';
import {
  loadUserTracks,
  clearUserTracks,
  deleteUserTrack,
  SavedTrack,
} from '../utils/trackStorage';
import { getBuildId } from '../utils/buildInfo';
import { syncClubContribution } from '../utils/club';
import { clearCloudTracks, removeTrackFromCloud } from '../utils/trackSync';
import { formatClubNumber } from '../utils/clubFormat';
import { plural } from '../utils/planProgress';
import {
  DEFAULT_FILTERS,
  DISTANCE_OPTIONS,
  PERIOD_OPTIONS,
  SORT_OPTIONS,
  filterTracks,
  groupByMonth,
  isFiltering,
  type DistanceId,
  type PeriodId,
  type SortId,
  type TrackFilters,
} from '../utils/trackHistory';
import { useRouteNavigator } from '@vkontakte/vk-mini-apps-router';

interface ProfileProps {
  id: string;
}

// 🕐 Форматирование времени
const formatDuration = (seconds: number): string => {
  const h = Math.floor(seconds / 3600);
  const m = Math.floor((seconds % 3600) / 60);
  const s = seconds % 60;
  if (h > 0) return `${h}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
};

// 🏃 Форматирование темпа
const formatPace = (paceSecPerKm: number): string => {
  if (!paceSecPerKm || paceSecPerKm <= 0) return '—';
  const mins = Math.floor(paceSecPerKm / 60);
  const secs = Math.round(paceSecPerKm % 60);
  return `${mins}:${String(secs).padStart(2, '0')} /км`;
};

// 📅 Форматирование даты
const formatDate = (iso: string): string => {
  const d = new Date(iso);
  return d.toLocaleDateString('ru-RU', {
    day: 'numeric',
    month: 'long',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
};

const OSWALD = 'Oswald, Impact, "Arial Narrow", Arial, sans-serif';

const headerStyle = { color: '#FFFFFF', fontFamily: OSWALD };
const labelStyle = { color: 'rgba(255, 255, 255, 0.7)', fontSize: '13px', marginBottom: '6px' };

/** «1 пробежка», «2 пробежки», «5 пробежек» */
const runsWord = (count: number): string => plural(count, 'пробежка', 'пробежки', 'пробежек');

export const Profile = ({ id }: ProfileProps) => {
  const routeNavigator = useRouteNavigator();
  const [user, setUser] = useState<VKUser | null>(null);
  // Идентификатор для хранилища: у VK-пользователя это его id, вне VK —
  // постоянный локальный. Треки грузятся по нему, а не по карточке профиля,
  // иначе без ответа моста список оставался пустым.
  const [userId, setUserId] = useState<number | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [tracks, setTracks] = useState<SavedTrack[]>([]);
  const [selectedTrack, setSelectedTrack] = useState<SavedTrack | null>(null);
  const [shareOpen, setShareOpen] = useState(false);
  const [exportInfo, setExportInfo] = useState('');
  const [filters, setFilters] = useState<TrackFilters>(DEFAULT_FILTERS);
  // null — «авто»: без отбора раскрыт только последний месяц, с отбором —
  // все месяцы с находками. Так список не растягивается на сотни строк,
  // а поиск сразу показывает результат.
  const [expandedKeys, setExpandedKeys] = useState<string[] | null>(null);

  // Загрузка пользователя и его треков
  useEffect(() => {
    let isMounted = true;
    let currentUserId: number | null = null;

    const refreshTracks = () => {
      if (!isMounted || !currentUserId) return;
      const saved = loadUserTracks(currentUserId);
      saved.sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime());
      setTracks(saved);
    };

    const loadUserData = async () => {
      setIsLoading(true);
      // Оба запроса завершаются всегда: у моста есть таймаут, а вне VK
      // идентификатор берётся из адреса или из локального хранилища.
      const [userData, resolvedId] = await Promise.all([getCurrentUser(), getCurrentUserId()]);

      if (!isMounted) return;
      setUser(userData);
      setUserId(resolvedId);
      currentUserId = resolvedId;

      const saved = loadUserTracks(resolvedId);
      saved.sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime());
      setTracks(saved);
      setIsLoading(false);
    };

    loadUserData();
    window.addEventListener('traveltosport:tracks-restored', refreshTracks);

    return () => {
      isMounted = false;
      window.removeEventListener('traveltosport:tracks-restored', refreshTracks);
    };
  }, []);

  // 🗑️ Удаление одного трека
  const handleDeleteTrack = (trackId: string) => {
    if (!userId) return;
    if (!confirm('Удалить эту пробежку?')) return;
    deleteUserTrack(userId, trackId);
    const updated = tracks.filter((t) => t.id !== trackId);
    setTracks(updated);
    setSelectedTrack(null);
    setShareOpen(false);
    // Убираем и облачную копию, иначе она вернётся после очистки кэша
    void removeTrackFromCloud(trackId);
    // Удалённая тренировка больше не должна входить в клубный пробег
    void syncClubContribution({ allowDecrease: true });
  };

  // 🗑️ Очистка всех треков
  const handleClearAll = () => {
    if (!userId) return;
    if (!confirm('Удалить ВСЕ пробежки? Это действие нельзя отменить.')) return;
    clearUserTracks(userId);
    setTracks([]);
    setSelectedTrack(null);
    setShareOpen(false);
    void clearCloudTracks();
    void syncClubContribution({ allowDecrease: true });
  };

  // 🔙 Возврат к списку из детального просмотра
  const handleBack = () => {
    setSelectedTrack(null);
    setShareOpen(false);
    setExportInfo('');
  };

  // ⬇️ Экспорт выбранной пробежки в GPX (резервная копия и перенос в другие приложения)
  const handleExportGpx = async () => {
    if (!selectedTrack) return;
    const file = textToFile(
      trackToGpx(selectedTrack),
      `traveltosport_${selectedTrack.id}.gpx`,
      'application/gpx+xml'
    );
    const result = await saveFile(file);
    if (result === 'failed') {
      setExportInfo('Не удалось сохранить файл.');
    } else if (result === 'download-attempted') {
      setExportInfo('Если файл не появился в «Загрузках», попробуйте открыть приложение в браузере.');
    } else {
      setExportInfo('');
    }
  };

  // Общая статистика
  const totalDistance = tracks.reduce((sum, t) => sum + t.distance, 0);
  const totalTime = tracks.reduce((sum, t) => sum + t.duration, 0);
  const totalRuns = tracks.length;

  // История: отбор и группировка считаются один раз на изменение списка и фильтров.
  const visibleTracks = useMemo(() => filterTracks(tracks, filters), [tracks, filters]);
  const groups = useMemo(() => groupByMonth(visibleTracks), [visibleTracks]);
  const filtering = isFiltering(filters);

  const autoExpanded = useMemo(
    () => (filtering ? groups.map((group) => group.key) : groups.length ? [groups[0].key] : []),
    [filtering, groups]
  );
  const openKeys = expandedKeys ?? autoExpanded;

  // Ручные раскрытия сбрасываются при смене отбора: иначе после поиска
  // список остался бы свёрнутым и находку пришлось бы искать руками.
  useEffect(() => {
    setExpandedKeys(null);
  }, [filters.search, filters.period, filters.distance]);

  const patchFilters = (patch: Partial<TrackFilters>) =>
    setFilters((prev) => ({ ...prev, ...patch }));

  const toggleMonth = (key: string) => {
    const next = new Set(openKeys);
    if (next.has(key)) next.delete(key);
    else next.add(key);
    setExpandedKeys([...next]);
  };

  const allOpen = groups.length > 0 && groups.every((group) => openKeys.includes(group.key));
  const toggleAllMonths = () => setExpandedKeys(allOpen ? [] : groups.map((group) => group.key));

  // Если мост не отдал карточку, но id известен (VK передал его в адресе
  // запуска), показываем настоящий id, а не прочерк: треки привязаны к нему.
  const vkId = user?.id ?? (userId && userId > 0 ? userId : null);
  const displayName = user
    ? `${user.first_name} ${user.last_name}`
    : vkId
      ? 'Пользователь VK'
      : 'Гость';

  return (
    <Panel id={id} style={{ background: 'transparent', padding: 0 }}>
      <style>{`
        .vkuiGroup { background: transparent !important; }
        .vkuiCard { background: transparent !important; }
        .vkuiCell { background: transparent !important; }

        /* Поиск по истории: своё поле, чтобы не зависеть от внутренних отступов VKUI Search */
        .historySearch {
          display: flex;
          align-items: center;
          gap: 8px;
          width: 100%;
          height: 44px;
          padding: 0 12px;
          box-sizing: border-box;
          border-radius: 12px;
          background: rgba(255, 255, 255, 0.12);
        }
        .historySearch:focus-within { box-shadow: 0 0 0 2px rgba(255, 255, 255, 0.35); }
        .historySearchInput {
          flex: 1;
          min-width: 0;
          height: 100%;
          padding: 0;
          margin: 0;
          border: 0;
          outline: 0;
          background: transparent;
          color: #FFFFFF;
          font: 16px Arial, sans-serif; /* 16px — чтобы iOS не увеличивал страницу при фокусе */
        }
        .historySearchInput::placeholder { color: rgba(255, 255, 255, 0.5); }
        .historySearchClear {
          flex-shrink: 0;
          width: 24px;
          height: 24px;
          padding: 0;
          border: 0;
          border-radius: 50%;
          background: rgba(255, 255, 255, 0.2);
          color: #FFFFFF;
          font-size: 12px;
          line-height: 1;
          cursor: pointer;
        }

        /* Списки отбора: компактнее стандартных 56px, чтобы блок фильтров
           не занимал пол-экрана. */
        .historyFilters .vkuiSelect__el {
          color: #FFFFFF !important;
          background: rgba(255, 255, 255, 0.05) !important;
          border: 1px solid rgba(255, 255, 255, 0.1) !important;
          border-radius: 12px !important;
          height: 44px !important;
          padding: 0 12px !important;
          font-family: ${OSWALD};
        }
        .historyFilters .vkuiSelect__el option {
          background: #1c1c2e !important;
          color: #FFFFFF !important;
        }

        /* Заголовок месяца — кнопка раскрытия группы */
        .historyMonth {
          display: flex;
          align-items: center;
          gap: 10px;
          width: 100%;
          padding: 12px 16px;
          box-sizing: border-box;
          cursor: pointer;
          background: transparent;
        }
        .historyMonth:active { background: rgba(255, 255, 255, 0.06); }
        .historyMonthArrow {
          flex-shrink: 0;
          width: 14px;
          color: rgba(255, 255, 255, 0.7);
          font-size: 14px;
          line-height: 1;
          transition: transform 0.15s ease;
        }
      `}</style>

      
        <PageBackground variant="amber" pattern="ridge">
          <BackButton to="/" />

        {/* Header */}
        <div
          style={{
            paddingTop: '20px',
            display: 'flex',
            justifyContent: 'center',
            alignItems: 'center',
            width: '100%',
          }}
        >
          <img
            src={profileHeaderImage}
            alt="Профиль"
            style={{ width: '100%', maxWidth: '380px', height: 'auto', objectFit: 'contain' }}
          />
        </div>

        {/* Карточка пользователя */}
        <Group
          style={{
            background: 'rgba(255, 255, 255, 0.08)',
            borderRadius: '16px',
            marginTop: '16px',
            marginBottom: '12px',
            border: '1px solid rgba(255, 255, 255, 0.12)',
            padding: '4px 0',
          }}
        >
          <Div style={{ display: 'flex', alignItems: 'center', gap: '16px', padding: '16px' }}>
            {isLoading ? (
              <Spinner size="m" />
            ) : (
              <>
                <Avatar src={user?.photo_100} size={72} />
                <div>
                  <Title
                    level="2"
                    style={{ marginBottom: 4, color: '#FFFFFF', fontFamily: 'Oswald, Impact, "Arial Narrow", Arial, sans-serif' }}
                  >
                    {displayName}
                  </Title>
                  <Text style={{ color: 'rgba(255, 255, 255, 0.6)', marginBottom: 8 }}>
                    ID: {vkId ?? '—'}
                  </Text>
                  <RankBadge runsCount={totalRuns} />
                </div>
              </>
            )}
          </Div>
        </Group>

        {/* Возврат в приложение: напоминания, избранное, ярлык на экран.
            Нужна для тех, кто уже пользуется: автоматический запрос
            показывается один раз после первого полезного действия. */}
        <ReturnAccessCard />

        {/* Сообщество: ссылка на новости и видеоинструкции, подписка для тех,
            кто пришёл из каталога и ещё не в сообществе. */}
        <CommunityCard />

        {/* Детальный просмотр трека */}
        {selectedTrack ? (
          <>
            

            <Group
              style={{
                background: 'rgba(255, 255, 255, 0.08)',
                borderRadius: '16px',
                marginBottom: '12px',
                border: '1px solid rgba(255, 255, 255, 0.12)',
                padding: '16px',
              }}
            >
              <Text style={{ color: 'rgba(255,255,255,0.6)', marginBottom: '8px' }}>
                📅 {formatDate(selectedTrack.date)}
              </Text>

              <CardGrid size="l">
                <Card
                  style={{
                    padding: '12px',
                    textAlign: 'center',
                    background: 'rgba(255,255,255,0.05)',
                    borderRadius: '12px',
                  }}
                >
                  <Text style={{ color: 'rgba(255,255,255,0.6)', fontSize: '13px' }}>Дистанция</Text>
                  <Text style={{ fontSize: '20px', fontWeight: 700, color: '#FFFFFF' }}>
                    {(selectedTrack.distance / 1000).toFixed(2)} км
                  </Text>
                </Card>
                <Card
                  style={{
                    padding: '12px',
                    textAlign: 'center',
                    background: 'rgba(255,255,255,0.05)',
                    borderRadius: '12px',
                  }}
                >
                  <Text style={{ color: 'rgba(255,255,255,0.6)', fontSize: '13px' }}>Время</Text>
                  <Text style={{ fontSize: '20px', fontWeight: 700, color: '#FFFFFF' }}>
                    {formatDuration(selectedTrack.duration)}
                  </Text>
                </Card>
                <Card
                  style={{
                    padding: '12px',
                    textAlign: 'center',
                    background: 'rgba(255,255,255,0.05)',
                    borderRadius: '12px',
                  }}
                >
                  <Text style={{ color: 'rgba(255,255,255,0.6)', fontSize: '13px' }}>Темп</Text>
                  <Text style={{ fontSize: '20px', fontWeight: 700, color: '#FFFFFF' }}>
                    {formatPace(selectedTrack.pace)}
                  </Text>
                </Card>
                <Card
                  style={{
                    padding: '12px',
                    textAlign: 'center',
                    background: 'rgba(255,255,255,0.05)',
                    borderRadius: '12px',
                  }}
                >
                  <Text style={{ color: 'rgba(255,255,255,0.6)', fontSize: '13px' }}>Скорость</Text>
                  <Text style={{ fontSize: '20px', fontWeight: 700, color: '#FFFFFF' }}>
                    {selectedTrack.speed.toFixed(2)} км/ч
                  </Text>
                </Card>
              </CardGrid>
            </Group>

            <Group
              style={{
                background: 'rgba(255, 255, 255, 0.08)',
                borderRadius: '16px',
                border: '1px solid rgba(255, 255, 255, 0.12)',
                padding: '16px',
              }}
            >
              <Button
                size="l"
                stretched
                mode="secondary"
                onClick={() => setShareOpen(true)}
                style={{
                  width: '100%',
                  background: 'rgba(76, 175, 80, 0.6)',
                  borderRadius: '12px',
                  border: '1px solid rgba(255, 255, 255, 0.15)',
                  color: '#FFFFFF',
                  fontFamily: 'Oswald, Impact, "Arial Narrow", Arial, sans-serif',
                  fontSize: '15px',
                  height: '56px',
                  marginBottom: '12px',
                }}
              >
                📤 Поделиться пробежкой
              </Button>
              <Button
                size="l"
                stretched
                mode="secondary"
                onClick={handleExportGpx}
                style={{
                  width: '100%',
                  background: 'rgba(255, 255, 255, 0.18)',
                  borderRadius: '12px',
                  border: '1px solid rgba(255, 255, 255, 0.15)',
                  color: '#FFFFFF',
                  fontFamily: 'Oswald, Impact, "Arial Narrow", Arial, sans-serif',
                  fontSize: '15px',
                  height: '56px',
                  marginBottom: exportInfo ? '8px' : '12px',
                }}
              >
                ⬇ Экспорт GPX
              </Button>
              {exportInfo && (
                <Text
                  style={{
                    color: '#FF9800',
                    fontSize: '13px',
                    textAlign: 'center',
                    marginBottom: '12px',
                    whiteSpace: 'normal',
                  }}
                >
                  {exportInfo}
                </Text>
              )}
              <Button
                size="l"
                stretched
                mode="secondary"
                onClick={handleBack}
                style={{
                  width: '100%',
                  background: 'rgba(255, 255, 255, 0.25)',
                  borderRadius: '12px',
                  border: '1px solid rgba(255, 255, 255, 0.15)',
                  color: '#FFFFFF',
                  fontFamily: 'Oswald, Impact, "Arial Narrow", Arial, sans-serif',
                  fontSize: '15px',
                  height: '56px',
                  marginBottom: '12px',
                }}
              >
                ← К списку пробежек
              </Button>
              <Button
                size="l"
                stretched
                mode="secondary"
                onClick={() => handleDeleteTrack(selectedTrack.id)}
                style={{
                  width: '100%',
                  background: 'rgba(244, 67, 54, 0.5)',
                  borderRadius: '12px',
                  border: '1px solid rgba(244, 67, 54, 0.7)',
                  color: '#FFFFFF',
                  fontFamily: 'Oswald, Impact, "Arial Narrow", Arial, sans-serif',
                  fontSize: '15px',
                  height: '56px',
                }}
              >
                Удалить пробежку
              </Button>
            </Group>
          </>
        ) : (
          <>
            {/* Общая статистика */}
            <Group
              header={
                <Header style={{ color: '#FFFFFF', fontFamily: 'Oswald, Impact, "Arial Narrow", Arial, sans-serif' }}>
                  Общая статистика
                </Header>
              }
              style={{
                background: 'rgba(255, 255, 255, 0.08)',
                borderRadius: '16px',
                marginBottom: '12px',
                border: '1px solid rgba(255, 255, 255, 0.12)',
                padding: '16px',
              }}
            >
              <CardGrid size="l">
                <Card
                  style={{
                    padding: '12px',
                    textAlign: 'center',
                    background: 'rgba(255,255,255,0.05)',
                    borderRadius: '12px',
                  }}
                >
                  <Text style={{ color: 'rgba(255,255,255,0.6)', fontSize: '13px' }}>Пробежек</Text>
                  <Text style={{ fontSize: '22px', fontWeight: 700, color: '#FFFFFF' }}>
                    {totalRuns}
                  </Text>
                </Card>
                <Card
                  style={{
                    padding: '12px',
                    textAlign: 'center',
                    background: 'rgba(255,255,255,0.05)',
                    borderRadius: '12px',
                  }}
                >
                  <Text style={{ color: 'rgba(255,255,255,0.6)', fontSize: '13px' }}>Всего км</Text>
                  <Text style={{ fontSize: '22px', fontWeight: 700, color: '#FFFFFF' }}>
                    {(totalDistance / 1000).toFixed(1)}
                  </Text>
                </Card>
                <Card
                  style={{
                    padding: '12px',
                    textAlign: 'center',
                    background: 'rgba(255,255,255,0.05)',
                    borderRadius: '12px',
                  }}
                >
                  <Text style={{ color: 'rgba(255,255,255,0.6)', fontSize: '13px' }}>
                    Всего времени
                  </Text>
                  <Text style={{ fontSize: '22px', fontWeight: 700, color: '#FFFFFF' }}>
                    {formatDuration(totalTime)}
                  </Text>
                </Card>
              </CardGrid>
            </Group>

            {/* Поиск и отбор: история растёт, и без фильтров нужную пробежку
                приходилось искать долгим скроллом. Пустой истории фильтры
                не нужны — там только подсказка загрузить первую пробежку. */}
            {tracks.length > 0 && (
            <Group
              header={<Header style={headerStyle}>🔎 Поиск по истории</Header>}
              style={{
                background: 'rgba(255, 255, 255, 0.08)',
                borderRadius: '16px',
                marginBottom: '12px',
                border: '1px solid rgba(255, 255, 255, 0.12)',
                padding: '4px 0',
              }}
            >
              <div className="historyFilters" style={{ padding: '16px' }}>
                <label className="historySearch">
                  <svg
                    width="20"
                    height="20"
                    viewBox="0 0 20 20"
                    fill="none"
                    aria-hidden="true"
                    style={{ flexShrink: 0 }}
                  >
                    <circle cx="8.5" cy="8.5" r="5.5" stroke="rgba(255,255,255,0.6)" strokeWidth="1.8" />
                    <path
                      d="M13 13L17 17"
                      stroke="rgba(255,255,255,0.6)"
                      strokeWidth="1.8"
                      strokeLinecap="round"
                    />
                  </svg>
                  <input
                    className="historySearchInput"
                    type="text"
                    inputMode="search"
                    enterKeyHint="search"
                    autoComplete="off"
                    value={filters.search}
                    onChange={(e) => patchFilters({ search: e.target.value })}
                    placeholder="Декабрь, 12.12 или 2026"
                    aria-label="Поиск пробежек по дате"
                  />
                  {filters.search && (
                    <button
                      type="button"
                      className="historySearchClear"
                      aria-label="Очистить поиск"
                      onClick={() => patchFilters({ search: '' })}
                    >
                      ✕
                    </button>
                  )}
                </label>

                <Text
                  style={{
                    color: filtering ? '#FFD54F' : 'rgba(255, 255, 255, 0.6)',
                    fontSize: '13px',
                    margin: '8px 0 12px',
                  }}
                >
                  {filtering
                    ? `Найдено ${visibleTracks.length} из ${totalRuns} ${runsWord(totalRuns)}`
                    : `Всего ${totalRuns} ${runsWord(totalRuns)}`}
                </Text>

                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '12px' }}>
                  <div>
                    <Text style={labelStyle}>Период</Text>
                    <Select
                      style={{ width: '100%' }}
                      options={PERIOD_OPTIONS}
                      value={filters.period}
                      onChange={(e) => patchFilters({ period: e.target.value as PeriodId })}
                    />
                  </div>
                  <div>
                    <Text style={labelStyle}>Дистанция</Text>
                    <Select
                      style={{ width: '100%' }}
                      options={DISTANCE_OPTIONS}
                      value={filters.distance}
                      onChange={(e) => patchFilters({ distance: e.target.value as DistanceId })}
                    />
                  </div>
                  <div>
                    <Text style={labelStyle}>Сортировка</Text>
                    <Select
                      style={{ width: '100%' }}
                      options={SORT_OPTIONS}
                      value={filters.sort}
                      onChange={(e) => patchFilters({ sort: e.target.value as SortId })}
                    />
                  </div>
                  <div style={{ display: 'flex', alignItems: 'flex-end' }}>
                    <Button
                      stretched
                      mode="secondary"
                      disabled={!filtering && filters.sort === 'newest'}
                      onClick={() => setFilters(DEFAULT_FILTERS)}
                      style={{
                        width: '100%',
                        height: '44px',
                        background: 'rgba(255, 255, 255, 0.15)',
                        borderRadius: '12px',
                        border: '1px solid rgba(255, 255, 255, 0.15)',
                        color: '#FFFFFF',
                        fontFamily: OSWALD,
                        fontSize: '15px',
                      }}
                    >
                      Сбросить
                    </Button>
                  </div>
                </div>
              </div>
            </Group>
            )}

            {/* История: месяцы свёрнуты в выпадающие группы */}
            <Group
              header={<Header style={headerStyle}>🏃 Мои пробежки</Header>}
              style={{
                background: 'rgba(255, 255, 255, 0.08)',
                borderRadius: '16px',
                marginBottom: '12px',
                border: '1px solid rgba(255, 255, 255, 0.12)',
                padding: '4px 0',
              }}
            >
              {tracks.length === 0 ? (
                <Div>
                  <Text style={{ color: 'rgba(255, 255, 255, 0.6)', textAlign: 'center' }}>
                    История пуста. Загрузите первую пробежку!
                  </Text>
                </Div>
              ) : visibleTracks.length === 0 ? (
                <Div>
                  <Text
                    style={{
                      color: 'rgba(255, 255, 255, 0.7)',
                      textAlign: 'center',
                      marginBottom: '12px',
                    }}
                  >
                    Ничего не нашлось. Измените период, дистанцию или запрос.
                  </Text>
                  <Button
                    stretched
                    mode="secondary"
                    onClick={() => setFilters(DEFAULT_FILTERS)}
                    style={{
                      width: '100%',
                      height: '48px',
                      background: 'rgba(255, 255, 255, 0.15)',
                      borderRadius: '12px',
                      border: '1px solid rgba(255, 255, 255, 0.15)',
                      color: '#FFFFFF',
                      fontFamily: OSWALD,
                      fontSize: '15px',
                    }}
                  >
                    Сбросить фильтры
                  </Button>
                </Div>
              ) : (
                <>
                  {groups.length > 1 && (
                    <Div style={{ paddingTop: '12px', paddingBottom: 0, textAlign: 'right' }}>
                      <button
                        type="button"
                        onClick={toggleAllMonths}
                        style={{
                          padding: '6px 12px',
                          border: '1px solid rgba(255, 255, 255, 0.15)',
                          borderRadius: '10px',
                          background: 'rgba(255, 255, 255, 0.12)',
                          color: '#FFFFFF',
                          fontFamily: OSWALD,
                          fontSize: '13px',
                          cursor: 'pointer',
                        }}
                      >
                        {allOpen ? 'Свернуть все' : 'Развернуть все'}
                      </button>
                    </Div>
                  )}

                  {groups.map((group, index) => {
                    const open = openKeys.includes(group.key);
                    return (
                      <div key={group.key || 'without-date'}>
                        <div
                          className="historyMonth"
                          role="button"
                          tabIndex={0}
                          aria-expanded={open}
                          style={
                            index > 0 || groups.length > 1
                              ? { borderTop: '1px solid rgba(255, 255, 255, 0.08)' }
                              : undefined
                          }
                          onClick={() => toggleMonth(group.key)}
                          onKeyDown={(event) => {
                            if (event.key === 'Enter' || event.key === ' ') {
                              event.preventDefault();
                              toggleMonth(group.key);
                            }
                          }}
                        >
                          <span
                            className="historyMonthArrow"
                            style={open ? { transform: 'rotate(90deg)' } : undefined}
                          >
                            ▸
                          </span>
                          <div style={{ flex: 1, minWidth: 0 }}>
                            <Text weight="2" style={{ color: '#FFFFFF', fontFamily: OSWALD }}>
                              {group.title}
                            </Text>
                            <Text style={{ color: 'rgba(255,255,255,0.7)', fontSize: '13px' }}>
                              {group.runs} {runsWord(group.runs)} &nbsp;·&nbsp;{' '}
                              {formatClubNumber(group.km)} км
                            </Text>
                          </div>
                        </div>

                        {open &&
                          group.tracks.map((track) => (
                            <Cell
                              key={track.id}
                              onClick={() => setSelectedTrack(track)}
                              style={{ background: 'transparent' }}
                            >
                              <div style={{ width: '100%' }}>
                                <Text weight="2" style={{ color: '#FFFFFF', marginBottom: 4 }}>
                                  {formatDate(track.date)}
                                </Text>
                                <Text style={{ color: 'rgba(255,255,255,0.7)', fontSize: '13px' }}>
                                  {(track.distance / 1000).toFixed(2)} км &nbsp;·&nbsp;{' '}
                                  {formatDuration(track.duration)} &nbsp;·&nbsp; {formatPace(track.pace)}
                                </Text>
                              </div>
                            </Cell>
                          ))}
                      </div>
                    );
                  })}
                </>
              )}
            </Group>

            {/* Кнопка очистки */}
            {tracks.length > 0 && (
              <Group
                style={{
                  background: 'rgba(255, 255, 255, 0.08)',
                  borderRadius: '16px',
                  border: '1px solid rgba(255, 255, 255, 0.12)',
                  padding: '16px',
                }}
              >
                <Button
                  size="l"
                  stretched
                  mode="secondary"
                  onClick={handleClearAll}
                  style={{
                    width: '100%',
                    background: 'rgba(244, 67, 54, 0.4)',
                    borderRadius: '12px',
                    border: '1px solid rgba(244, 67, 54, 0.6)',
                    color: '#FFFFFF',
                    fontFamily: 'Oswald, Impact, "Arial Narrow", Arial, sans-serif',
                    fontSize: '15px',
                    height: '56px',
                  }}
                >
                  Очистить всё
                </Button>
              </Group>
            )}
          </>
        )}

      <Group
        style={{
          background: 'rgba(255, 255, 255, 0.08)',
          borderRadius: '16px',
          border: '1px solid rgba(255, 255, 255, 0.12)',
          marginTop: '16px',
          padding: '4px 0',
        }}
      >
        <Cell onClick={() => routeNavigator.push('/privacy')} style={{ color: '#FFFFFF' }}>
          <div>
            <Text
              weight="2"
              style={{
                color: '#FFFFFF',
                fontFamily: 'Oswald, Impact, "Arial Narrow", Arial, sans-serif',
              }}
            >
              Данные и конфиденциальность
            </Text>
            <Text
              style={{
                color: 'rgba(255, 255, 255, 0.7)',
                fontSize: '13px',
                fontFamily: 'Oswald, Impact, "Arial Narrow", Arial, sans-serif',
              }}
            >
              Что хранится, резервная копия и удаление
            </Text>
          </div>
        </Cell>
      </Group>

      {/* Метка сборки: сразу видно, какой бандл исполняется на устройстве */}
      <Div style={{ textAlign: 'center', paddingTop: 0, paddingBottom: 4 }}>
        <Text style={{ color: 'rgba(255, 255, 255, 0.6)', fontSize: 13 }}>
          сборка {getBuildId() || 'dev'}
        </Text>
      </Div>
      </PageBackground>

      {/* Окно «Поделиться пробежкой» */}
      {shareOpen && selectedTrack && (
        <ShareRunModal track={selectedTrack} onClose={() => setShareOpen(false)} />
      )}

      <AppTabbar active="profile" />
    </Panel>
  );
};
export default Profile;
