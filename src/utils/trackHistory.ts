// src/utils/trackHistory.ts
// Отбор, сортировка и группировка истории пробежек для профиля.
// Чистые функции без DOM и без VK Bridge: интерфейс только рисует результат,
// а правила отбора можно проверить тестами.
import { monthTitle } from './clubFormat';
import type { SavedTrack } from './trackStorage';

export type PeriodId = 'all' | '30d' | '90d' | 'year';
export type DistanceId = 'all' | 'short' | 'middle' | 'long' | 'ultra';
export type SortId = 'newest' | 'oldest' | 'longest' | 'fastest';

export interface TrackFilters {
  /** Строка поиска по дате: «декабрь», «12.12», «2026» */
  search: string;
  period: PeriodId;
  distance: DistanceId;
  sort: SortId;
}

export const DEFAULT_FILTERS: TrackFilters = {
  search: '',
  period: 'all',
  distance: 'all',
  sort: 'newest',
};

// Подписи короткие: три списка стоят в две колонки на узком экране телефона.
export const PERIOD_OPTIONS: { value: PeriodId; label: string }[] = [
  { value: 'all', label: 'Всё время' },
  { value: '30d', label: '30 дней' },
  { value: '90d', label: '3 месяца' },
  { value: 'year', label: 'Этот год' },
];

export const DISTANCE_OPTIONS: { value: DistanceId; label: string }[] = [
  { value: 'all', label: 'Любая' },
  { value: 'short', label: 'До 5 км' },
  { value: 'middle', label: '5–10 км' },
  { value: 'long', label: '10–21 км' },
  { value: 'ultra', label: 'Больше 21 км' },
];

export const SORT_OPTIONS: { value: SortId; label: string }[] = [
  { value: 'newest', label: 'Новые' },
  { value: 'oldest', label: 'Старые' },
  { value: 'longest', label: 'Длинные' },
  { value: 'fastest', label: 'Быстрые' },
];

const DAY_MS = 24 * 60 * 60 * 1000;

/** Время тренировки в миллисекундах; NaN, если дата битая. */
export const trackTime = (track: SavedTrack): number => {
  const value = Date.parse(track.date);
  return Number.isFinite(value) ? value : NaN;
};

/** Месяц тренировки в формате YYYY-MM; пустая строка, если дата битая. */
export const trackMonth = (track: SavedTrack): string => {
  const key = typeof track.date === 'string' ? track.date.slice(0, 7) : '';
  return /^\d{4}-\d{2}$/.test(key) ? key : '';
};

/** «декабрь 2026» → «Декабрь 2026»: заголовку группы нужна заглавная буква. */
export const monthGroupTitle = (month: string): string => {
  const title = monthTitle(month);
  return title.charAt(0).toUpperCase() + title.slice(1);
};

/**
 * По чему ищем: месяц словами, день, дата точками и дата по ISO.
 * Благодаря этому подходят и «декабрь», и «12.12», и «2026».
 */
export const trackSearchText = (track: SavedTrack): string => {
  const iso = typeof track.date === 'string' ? track.date.slice(0, 10) : '';
  const parts = iso.split('-');
  const month = trackMonth(track);
  const displayed = month ? monthGroupTitle(month).toLowerCase() : '';
  if (parts.length !== 3) return displayed;
  const [year, monthIndex, day] = parts;
  return `${displayed} ${day} ${day}.${monthIndex}.${year} ${iso}`.toLowerCase();
};

const searchTokens = (search: string): string[] =>
  search.trim().toLowerCase().split(/\s+/).filter(Boolean);

/** Нижняя граница периода; null — ограничения нет. */
export const periodStart = (period: PeriodId, now: Date = new Date()): number | null => {
  switch (period) {
    case '30d':
      return now.getTime() - 30 * DAY_MS;
    case '90d':
      return now.getTime() - 90 * DAY_MS;
    case 'year':
      return new Date(now.getFullYear(), 0, 1).getTime();
    default:
      return null;
  }
};

const matchesDistance = (meters: number, distance: DistanceId): boolean => {
  const value = Number.isFinite(meters) && meters > 0 ? meters : 0;
  switch (distance) {
    case 'short':
      return value < 5000;
    case 'middle':
      return value >= 5000 && value < 10000;
    case 'long':
      return value >= 10000 && value < 21000;
    case 'ultra':
      return value >= 21000;
    default:
      return true;
  }
};

/** Сортировка без опоры на порядок ключей: битые даты всегда в конце списка. */
export const sortTracks = (tracks: SavedTrack[], sort: SortId): SavedTrack[] => {
  const entries = tracks.map((track, index) => ({ track, index, time: trackTime(track) }));
  const dated = entries.filter((entry) => Number.isFinite(entry.time));
  const undated = entries.filter((entry) => !Number.isFinite(entry.time));

  dated.sort((a, b) => {
    switch (sort) {
      case 'oldest':
        return a.time - b.time || a.index - b.index;
      case 'longest':
        return b.track.distance - a.track.distance || b.time - a.time;
      case 'fastest': {
        // Тренировка без темпа не может быть «быстрой» — уходит в конец.
        const paceA = a.track.pace > 0 ? a.track.pace : Number.POSITIVE_INFINITY;
        const paceB = b.track.pace > 0 ? b.track.pace : Number.POSITIVE_INFINITY;
        if (paceA !== paceB) return paceA - paceB;
        return b.time - a.time;
      }
      default:
        return b.time - a.time || a.index - b.index;
    }
  });

  return [...dated, ...undated].map((entry) => entry.track);
};

export const filterTracks = (
  tracks: SavedTrack[],
  filters: TrackFilters,
  now: Date = new Date()
): SavedTrack[] => {
  const since = periodStart(filters.period, now);
  const tokens = searchTokens(filters.search);

  const matched = tracks.filter((track) => {
    if (since !== null) {
      const time = trackTime(track);
      // Без даты нельзя понять, попадает тренировка в период или нет.
      if (!Number.isFinite(time) || time < since) return false;
    }
    if (!matchesDistance(track.distance, filters.distance)) return false;
    if (tokens.length > 0) {
      const haystack = trackSearchText(track);
      if (!tokens.every((token) => haystack.includes(token))) return false;
    }
    return true;
  });

  return sortTracks(matched, filters.sort);
};

export interface MonthGroup {
  /** Ключ месяца YYYY-MM; пустая строка — «Без даты» */
  key: string;
  title: string;
  tracks: SavedTrack[];
  runs: number;
  km: number;
}

/** Группы по месяцам в порядке следования списка, с суммой километров. */
export const groupByMonth = (tracks: SavedTrack[]): MonthGroup[] => {
  const buckets = new Map<string, SavedTrack[]>();

  for (const track of tracks) {
    const key = trackMonth(track);
    const bucket = buckets.get(key);
    if (bucket) bucket.push(track);
    else buckets.set(key, [track]);
  }

  return [...buckets].map(([key, list]) => {
    const meters = list.reduce(
      (sum, track) => sum + (Number.isFinite(track.distance) ? track.distance : 0),
      0
    );
    return {
      key,
      title: key ? monthGroupTitle(key) : 'Без даты',
      tracks: list,
      runs: list.length,
      km: Math.round(meters / 100) / 10,
    };
  });
};

/** Активен ли хотя бы один отбор — от этого зависит текст и вид списка. */
export const isFiltering = (filters: TrackFilters): boolean =>
  filters.search.trim() !== '' || filters.period !== 'all' || filters.distance !== 'all';
