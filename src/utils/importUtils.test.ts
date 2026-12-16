import { describe, expect, it } from 'vitest';

import { calculateMetrics, pickFinalDistance, smoothTrackPoints } from './importUtils';
import type { TrackPoint } from './trackStorage';

const point = (lat: number, lon: number, timestamp: number): TrackPoint => ({
  lat,
  lon,
  timestamp,
  isPaused: false,
});

const M_PER_DEG_LAT = 111320;
const M_PER_DEG_LON = 111320 * Math.cos((55.75 * Math.PI) / 180);

/** Прямая пробежка с записью раз в секунду — без шума. */
const cleanRun = (meters: number, speed = 2.5): TrackPoint[] =>
  Array.from({ length: Math.round(meters / speed) + 1 }, (_, i) =>
    point(55.75, 37.62 + (i * speed) / M_PER_DEG_LON, i * 1000)
  );

/** Детерминированный «шум приёмника»: одинаковый на каждом запуске. */
const lcg = (seed: number): (() => number) => {
  let state = seed;
  return () => {
    state = (state * 1103515245 + 12345) % 2147483648;
    return state / 2147483648;
  };
};

const gaussian = (rnd: () => number): (() => number) => () => {
  const u = Math.max(rnd(), 1e-9);
  const v = rnd();
  return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v);
};

/**
 * Прямой бег 2000 м с дрожанием координат: каждая точка уходит от
 * траектории на sigma метров.
 */
const noisyRun = (sigma: number, seconds = 800, speed = 2.5): TrackPoint[] => {
  const next = gaussian(lcg(42));
  return Array.from({ length: seconds }, (_, i) =>
    point(
      55.75 + (next() * sigma) / M_PER_DEG_LAT,
      37.62 + (i * speed + next() * sigma) / M_PER_DEG_LON,
      i * 1000
    )
  );
};

const forward = (): TrackPoint[] =>
  Array.from({ length: 61 }, (_, i) => point(55.75 + i * 0.0008, 37.62, i * 30000));

const outAndBack = (mirroredTime: boolean): TrackPoint[] => {
  const outbound = forward();
  const back = outbound
    .slice(0, -1)
    .reverse()
    .map((p) => point(p.lat, p.lon, mirroredTime ? p.timestamp : p.timestamp + 1800000));
  return [...outbound, ...back];
};

describe('calculateMetrics', () => {
  it('считает полную дистанцию в маршруте «туда-обратно»', () => {
    const metrics = calculateMetrics(outAndBack(false));

    expect(metrics.distance).toBeGreaterThan(10000);
    expect(metrics.distance).toBeLessThan(11000);
    expect(metrics.duration).toBeGreaterThan(3400);
    expect(metrics.duration).toBeLessThanOrEqual(3600);
  });

  it('не теряет вторую половину, если время идёт назад', () => {
    const metrics = calculateMetrics(outAndBack(true));

    expect(metrics.distance).toBeGreaterThan(10000);
    expect(metrics.distance).toBeLessThan(11000);
  });

  it('считает дистанцию без меток времени', () => {
    const points = outAndBack(false).map((p) => point(p.lat, p.lon, 0));
    const metrics = calculateMetrics(points);

    expect(metrics.distance).toBeGreaterThan(10000);
    expect(metrics.duration).toBe(0);
    expect(metrics.pace).toBe(0);
  });

  it('учитывает километры на сегменте без времени', () => {
    const metrics = calculateMetrics([point(55.75, 37.62, 0), point(55.751, 37.62, 0)]);
    expect(metrics.distance).toBeGreaterThan(100);
    expect(metrics.duration).toBe(0);
  });
});

describe('smoothTrackPoints', () => {
  it('гасит дрожание GPS и возвращает реальную дистанцию', () => {
    // Истина — 2000 м. Сырая сумма отрезков на дрожащих точках сильно больше.
    const raw = calculateMetrics(noisyRun(2)).distance;
    const smoothed = calculateMetrics(smoothTrackPoints(noisyRun(2))).distance;

    expect(raw).toBeGreaterThan(2600);   // завышение минимум на 30 %
    expect(smoothed).toBeGreaterThan(1950); // и не занижаем
    expect(smoothed).toBeLessThan(2100);    // и не завышаем больше чем на 5 %
  });

  it('не срезает дистанцию на чистом треке', () => {
    const clean = cleanRun(1000);
    const raw = calculateMetrics(clean).distance;
    const smoothed = calculateMetrics(smoothTrackPoints(clean)).distance;

    expect(Math.abs(smoothed - raw)).toBeLessThan(1);
  });

  it('оставляет нетронутыми первую и последнюю точки', () => {
    const clean = cleanRun(1000);
    const smoothed = smoothTrackPoints(clean);

    expect(smoothed[0]).toBe(clean[0]);
    expect(smoothed[smoothed.length - 1]).toBe(clean[clean.length - 1]);
  });

  it('не трогает редкую запись: между точками 10 секунд', () => {
    const sparse = Array.from({ length: 60 }, (_, i) =>
      point(55.75 + (i % 2 ? 4 : -4) / M_PER_DEG_LAT, 37.62 + (i * 25) / M_PER_DEG_LON, i * 10000)
    );

    expect(calculateMetrics(smoothTrackPoints(sparse)).distance).toBeCloseTo(
      calculateMetrics(sparse).distance,
      6
    );
  });

  it('не трогает трек без меток времени', () => {
    const noTime = cleanRun(500).map((p) => point(p.lat, p.lon, 0));

    expect(calculateMetrics(smoothTrackPoints(noTime)).distance).toBeCloseTo(
      calculateMetrics(noTime).distance,
      6
    );
  });

  it('точка без метки времени не подтягивает к себе соседей', () => {
    const dense = cleanRun(500);
    const outlier = { ...dense[100], lat: dense[100].lat + 0.0005, timestamp: 0 }; // 55 м в сторону
    const holed = dense.map((p, i) => (i === 100 ? outlier : p));
    const smoothed = smoothTrackPoints(holed);

    expect(smoothed[100].lat).toBe(outlier.lat);   // сама точка осталась как есть
    expect(smoothed[99].lat).toBe(dense[99].lat);  // а соседи не съехали к выбросу
    expect(smoothed[101].lat).toBe(dense[101].lat);
  });
});

describe('pickFinalDistance', () => {
  it('берёт дистанцию устройства, когда сырая сумма завышена дрожанием GPS', () => {
    // Реальный случай Mi Fitness: 11.31 км на часах против 13.69 км по точкам
    expect(pickFinalDistance(13688, 11306)).toBe(11306);
  });

  it('игнорирует значение устройства, если оно в разы меньше трека', () => {
    expect(pickFinalDistance(10000, 3000)).toBe(10000);
  });

  it('игнорирует «чужой круг» — значение в разы больше трека', () => {
    expect(pickFinalDistance(5000, 20000)).toBe(5000);
  });

  it('без extensions оставляет вычисленную дистанцию', () => {
    expect(pickFinalDistance(5000)).toBe(5000);
    expect(pickFinalDistance(5000, 0)).toBe(5000);
  });
});
