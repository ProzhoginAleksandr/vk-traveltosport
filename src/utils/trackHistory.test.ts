import { describe, expect, it } from 'vitest';

import {
  DEFAULT_FILTERS,
  filterTracks,
  groupByMonth,
  isFiltering,
  monthGroupTitle,
  periodStart,
  sortTracks,
  trackMonth,
  trackSearchText,
  type TrackFilters,
} from './trackHistory';
import type { SavedTrack } from './trackStorage';

const track = (date: string, km: number, pace = 330): SavedTrack => ({
  id: `track-${date}-${km}`,
  date,
  distance: Math.round(km * 1000),
  duration: Math.round(km * pace),
  pace,
  speed: 3600 / pace,
  points: [],
});

const withFilters = (patch: Partial<TrackFilters>): TrackFilters => ({
  ...DEFAULT_FILTERS,
  ...patch,
});

const NOW = new Date(2026, 11, 22, 12, 0, 0); // 22 декабря 2026, местное время

describe('trackHistory', () => {
  describe('поиск по дате', () => {
    it('собирает месяц, день, дату точками и ISO', () => {
      const text = trackSearchText(track('2026-12-05T08:30:00.000Z', 10));
      expect(text).toContain('декабрь 2026');
      expect(text).toContain('05.12.2026');
      expect(text).toContain('2026-12-05');
    });

    it('находит месяц словами, дату точками и год', () => {
      const tracks = [
        track('2026-12-05T08:00:00.000Z', 5),
        track('2026-11-05T08:00:00.000Z', 5),
        track('2025-12-05T08:00:00.000Z', 5),
      ];
      const ids = (search: string) =>
        filterTracks(tracks, withFilters({ search }), NOW).map((t) => t.id);

      expect(ids('дек')).toHaveLength(2);
      expect(ids('05.12.2026')).toEqual([tracks[0].id]);
      expect(ids('2025')).toEqual([tracks[2].id]);
    });

    it('требует все слова поиска, а не любое из них', () => {
      const tracks = [
        track('2026-12-05T08:00:00.000Z', 5),
        track('2025-12-05T08:00:00.000Z', 5),
      ];
      expect(filterTracks(tracks, withFilters({ search: 'декабрь 2026' }), NOW)).toHaveLength(1);
      expect(filterTracks(tracks, withFilters({ search: 'декабрь 2019' }), NOW)).toHaveLength(0);
    });

    it('игнорирует регистр и лишние пробелы', () => {
      const tracks = [track('2026-12-05T08:00:00.000Z', 5)];
      expect(filterTracks(tracks, withFilters({ search: '  ДЕКАБРЬ  ' }), NOW)).toHaveLength(1);
    });
  });

  describe('период', () => {
    it('считает начало периода от переданного «сейчас»', () => {
      expect(periodStart('all', NOW)).toBeNull();
      expect(periodStart('30d', NOW)).toBe(NOW.getTime() - 30 * 24 * 60 * 60 * 1000);
      expect(periodStart('year', NOW)).toBe(new Date(2026, 0, 1).getTime());
    });

    it('оставляет только тренировки за 30 дней', () => {
      const tracks = [
        track('2026-12-20T08:00:00.000Z', 5),
        track('2026-11-01T08:00:00.000Z', 5),
        track('2026-01-01T08:00:00.000Z', 5),
      ];
      const ids = filterTracks(tracks, withFilters({ period: '30d' }), NOW).map((t) => t.id);
      expect(ids).toEqual([tracks[0].id]);
    });

    it('за «этот год» берёт календарный год, а не последние 12 месяцев', () => {
      const tracks = [
        track('2026-12-20T08:00:00.000Z', 5),
        track('2026-01-02T08:00:00.000Z', 5),
        track('2025-12-31T08:00:00.000Z', 5),
      ];
      expect(filterTracks(tracks, withFilters({ period: 'year' }), NOW)).toHaveLength(2);
    });

    it('выбрасывает тренировки без даты, если период задан', () => {
      const broken = { ...track('', 5), date: 'мусор' };
      expect(filterTracks([broken], withFilters({ period: '30d' }), NOW)).toHaveLength(0);
      expect(filterTracks([broken], withFilters({}), NOW)).toHaveLength(1);
    });
  });

  describe('дистанция', () => {
    const tracks = [
      track('2026-12-05T08:00:00.000Z', 3),
      track('2026-12-06T08:00:00.000Z', 7.5),
      track('2026-12-07T08:00:00.000Z', 15),
      track('2026-12-08T08:00:00.000Z', 42.2),
    ];
    const lengths = (distance: TrackFilters['distance']) =>
      filterTracks(tracks, withFilters({ distance }), NOW).map((t) => t.distance / 1000);

    it('раскладывает по границам 5, 10 и 21 км', () => {
      expect(lengths('short')).toEqual([3]);
      expect(lengths('middle')).toEqual([7.5]);
      expect(lengths('long')).toEqual([15]);
      expect(lengths('ultra')).toEqual([42.2]);
    });

    it('ровно 5 км попадает во вторую группу, а не в первую', () => {
      const edge = [track('2026-12-05T08:00:00.000Z', 5)];
      expect(filterTracks(edge, withFilters({ distance: 'short' }), NOW)).toHaveLength(0);
      expect(filterTracks(edge, withFilters({ distance: 'middle' }), NOW)).toHaveLength(1);
    });

    it('без отбора возвращает все', () => {
      expect(lengths('all')).toHaveLength(4);
    });
  });

  describe('сортировка', () => {
    const tracks = [
      track('2026-12-01T08:00:00.000Z', 5, 300),
      track('2026-12-10T08:00:00.000Z', 21, 420),
      track('2026-12-05T08:00:00.000Z', 10, 360),
    ];
    const dates = (sort: TrackFilters['sort']) =>
      sortTracks(tracks, sort).map((t) => t.date.slice(0, 10));

    it('новые сверху по умолчанию', () => {
      expect(dates('newest')).toEqual(['2026-12-10', '2026-12-05', '2026-12-01']);
    });

    it('старые первыми', () => {
      expect(dates('oldest')).toEqual(['2026-12-01', '2026-12-05', '2026-12-10']);
    });

    it('сначала длинные', () => {
      expect(sortTracks(tracks, 'longest').map((t) => t.distance / 1000)).toEqual([21, 10, 5]);
    });

    it('сначала быстрые, тренировка без темпа — в конце', () => {
      const withUnknown = [...tracks, { ...track('2026-12-20T08:00:00.000Z', 8), pace: 0 }];
      const sorted = sortTracks(withUnknown, 'fastest');
      expect(sorted.map((t) => t.pace)).toEqual([300, 360, 420, 0]);
    });

    it('битые даты остаются в конце при любом порядке', () => {
      const broken = { ...track('мусор', 8), date: 'мусор' };
      const list = [...tracks, broken];
      const last = (sorted: SavedTrack[]) => sorted[sorted.length - 1].date;
      expect(last(sortTracks(list, 'newest'))).toBe('мусор');
      expect(last(sortTracks(list, 'oldest'))).toBe('мусор');
    });

    it('не меняет исходный массив', () => {
      const source = [...tracks];
      sortTracks(source, 'oldest');
      expect(source.map((t) => t.date)).toEqual(tracks.map((t) => t.date));
    });
  });

  describe('группировка по месяцам', () => {
    it('складывает километры и считает пробежки', () => {
      const groups = groupByMonth([
        track('2026-12-20T08:00:00.000Z', 10.5),
        track('2026-12-02T08:00:00.000Z', 5),
        track('2026-11-30T08:00:00.000Z', 7),
      ]);

      expect(groups.map((g) => g.key)).toEqual(['2026-12', '2026-11']);
      expect(groups[0]).toMatchObject({ title: 'Декабрь 2026', runs: 2, km: 15.5 });
      expect(groups[1]).toMatchObject({ title: 'Ноябрь 2026', runs: 1, km: 7 });
    });

    it('округляет сумму километров до десятых', () => {
      const groups = groupByMonth([
        track('2026-12-01T08:00:00.000Z', 1.234),
        track('2026-12-02T08:00:00.000Z', 1.234),
      ]);
      expect(groups[0].km).toBe(2.5);
    });

    it('сохраняет порядок списка, а не порядок календаря', () => {
      const groups = groupByMonth([
        track('2026-11-30T08:00:00.000Z', 7),
        track('2026-12-20T08:00:00.000Z', 10),
      ]);
      expect(groups.map((g) => g.key)).toEqual(['2026-11', '2026-12']);
    });

    it('тренировки без даты собирает в отдельную группу', () => {
      const broken = { ...track('', 3), date: 'мусор' };
      const groups = groupByMonth([broken, track('2026-12-20T08:00:00.000Z', 10)]);
      expect(groups.map((g) => g.title)).toEqual(['Без даты', 'Декабрь 2026']);
      expect(trackMonth(broken)).toBe('');
    });

    it('пустой список даёт пустой результат', () => {
      expect(groupByMonth([])).toEqual([]);
    });

    it('называет месяц с заглавной буквы и терпит мусор', () => {
      expect(monthGroupTitle('2026-12')).toBe('Декабрь 2026');
      expect(monthGroupTitle('мусор')).toBe('Мусор');
    });
  });

  describe('признак активных фильтров', () => {
    it('по умолчанию фильтры не активны', () => {
      expect(isFiltering(DEFAULT_FILTERS)).toBe(false);
    });

    it('пробел в поиске не считается фильтром', () => {
      expect(isFiltering(withFilters({ search: '   ' }))).toBe(false);
    });

    it('любой выбранный отбор включается', () => {
      expect(isFiltering(withFilters({ search: 'дек' }))).toBe(true);
      expect(isFiltering(withFilters({ period: '30d' }))).toBe(true);
      expect(isFiltering(withFilters({ distance: 'long' }))).toBe(true);
      // Сортировка — это порядок, а не отбор: пустой список она не объясняет.
      expect(isFiltering(withFilters({ sort: 'oldest' }))).toBe(false);
    });
  });
});
