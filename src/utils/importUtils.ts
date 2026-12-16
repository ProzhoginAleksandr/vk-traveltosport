// src/utils/importUtils.ts
import { SavedTrack, TrackPoint } from './trackStorage';

// 📏 Формула гаверсинусов
const haversine = (lat1: number, lon1: number, lat2: number, lon2: number): number => {
  const R = 6371000;
  const dLat = ((lat2 - lat1) * Math.PI) / 180;
  const dLon = ((lon2 - lon1) * Math.PI) / 180;
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos((lat1 * Math.PI) / 180) *
      Math.cos((lat2 * Math.PI) / 180) *
      Math.sin(dLon / 2) *
      Math.sin(dLon / 2);
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return R * c;
};

// ============================================================
// 🌊 Сглаживание трека перед подсчётом дистанции
// ============================================================
/**
 * Сумма расстояний между соседними точками GPS всегда больше пройденного
 * пути: приёмник «дрожит», и каждая точка уходит в сторону от траектории на
 * несколько метров. На реальной пробежке Mi Fitness это давало +21 %
 * (11.31 км на часах против 13.69 км в приложении), причём тем сильнее, чем
 * хуже приём: на шумной записи перебег достигает десятков процентов.
 *
 * Скользящее среднее по соседним во времени точкам гасит дрожание: шум
 * симметричен и в среднем сокращается, а сама траектория сохраняется. Окно
 * ограничено и по времени (±2 с), и по числу точек (±2) — на редкой записи
 * оно не захватывает ничего лишнего. Крайние точки остаются нетронутыми:
 * у краёв окно укорачивается, соседние сглаженные точки сливаются и трек
 * терял бы первые и последние метры.
 */
export const SMOOTH_WINDOW_MS = 2000;
export const SMOOTH_MAX_PER_SIDE = 2;

export const smoothTrackPoints = (
  points: TrackPoint[],
  windowMs: number = SMOOTH_WINDOW_MS,
  maxPerSide: number = SMOOTH_MAX_PER_SIDE
): TrackPoint[] => {
  if (points.length < 3) return points;
  // Без меток времени плотность записи неизвестна — окно построить нечем
  if (!points.some((p) => p.timestamp > 0)) return points;

  return points.map((center, i) => {
    // Точку без времени не сглаживаем и не подмешиваем к соседям: иначе
    // единственная точка с нулевой меткой тянет на себя всё своё окружение.
    if (center.timestamp <= 0) return center;
    // Крайние точки оставляем как есть, чтобы не потерять концы трека
    if (i < maxPerSide || i >= points.length - maxPerSide) return center;

    let latSum = 0;
    let lonSum = 0;
    let count = 0;
    for (let j = i - maxPerSide; j <= i + maxPerSide; j++) {
      const p = points[j];
      if (p.timestamp <= 0) continue;
      if (Math.abs(p.timestamp - center.timestamp) > windowMs) continue;
      latSum += p.lat;
      lonSum += p.lon;
      count++;
    }
    if (count === 0) return center;

    return {
      lat: latSum / count,
      lon: lonSum / count,
      timestamp: center.timestamp,
      isPaused: center.isPaused,
    };
  });
};

// ============================================================
// 📊 Расчёт метрик из массива точек с учётом пауз
// ============================================================
interface Metrics {
  distance: number;   // метры
  duration: number;   // секунды (активное время)
  pace: number;       // сек/км
  speed: number;      // км/ч
}

export const calculateMetrics = (points: TrackPoint[]): Metrics => {
  if (points.length < 2) {
    return { distance: 0, duration: 0, pace: 0, speed: 0 };
  }

  const PAUSE_TIME_THRESHOLD = 30;      // сек — если между точками >30 сек, считаем паузой
  const PAUSE_SPEED_THRESHOLD = 1.0;    // км/ч — если скорость <1 км/ч, считаем паузой

  let distance = 0;
  let activeDuration = 0;
  let totalDuration = 0;

  for (let i = 1; i < points.length; i++) {
    const prev = points[i - 1];
    const curr = points[i];

    const segmentDistance = haversine(prev.lat, prev.lon, curr.lat, curr.lon);

    // Расстояние считаем по координатам и не зависим от времени:
    // в GPX-«туда-обратно» время второй половины может идти назад или
    // отсутствовать, но километры при этом реальные.
    distance += segmentDistance;

    if (!prev.timestamp || !curr.timestamp) continue;

    // abs — на случай немонотонных меток времени в файле
    const segmentTime = Math.abs((curr.timestamp - prev.timestamp) / 1000);
    if (segmentTime <= 0) continue;

    const speedKmh = (segmentDistance / 1000) / (segmentTime / 3600);

    totalDuration += segmentTime;

    const isPause =
      segmentTime > PAUSE_TIME_THRESHOLD ||
      speedKmh < PAUSE_SPEED_THRESHOLD;

    if (!isPause) {
      activeDuration += segmentTime;
    }
  }

  const duration = activeDuration > 60 ? activeDuration : totalDuration;

  const pace = distance > 0 && duration > 0 ? duration / (distance / 1000) : 0;
  const speed = duration > 0 ? (distance / 1000) / (duration / 3600) : 0;

  console.log(
    `📊 Расчёт: дистанция ${(distance / 1000).toFixed(2)} км, ` +
    `активное ${Math.round(activeDuration)} сек, ` +
    `полное ${Math.round(totalDuration)} сек, ` +
    `темп ${Math.round(pace)} сек/км`
  );

  return { distance, duration, pace, speed };
};

// ============================================================
// 🔍 Извлечение метрик из <extensions> (Garmin/Polar/Huawei)
// ============================================================
interface ExtensionMetrics {
  distance?: number;   // метры
  duration?: number;   // секунды
  totalTime?: number;  // общее время, включая паузы
}

const extractExtensionMetrics = (doc: Document): ExtensionMetrics => {
  const result: ExtensionMetrics = {};

  try {
    // Ищем элементы в любом пространстве имён: Garmin/Health пишут Distance/TotalTime,
    // а некоторые экспортеры — totalDistance/totalTime внутри <trk><extensions>
    const findFirstByLocalName = (names: string[]): string | null => {
      for (const name of names) {
        // Ищем по всем узлам, проверяя localName (без namespace)
        const allElements = doc.getElementsByTagName('*');
        for (let i = 0; i < allElements.length; i++) {
          const el = allElements[i];
          if (el.localName === name && el.textContent && el.textContent.trim()) {
            return el.textContent.trim();
          }
        }
      }
      return null;
    };

    // 1. Дистанция (в метрах)
    const distanceStr = findFirstByLocalName([
      'DistanceMeters',
      'Distance',
      'distanceMeters',
      'distance',
      'totalDistance',
    ]);
    if (distanceStr) {
      const d = parseFloat(distanceStr);
      if (!isNaN(d) && d > 0) {
        result.distance = d;
        console.log(`🔍 Из extensions: дистанция = ${d} м`);
      }
    }

    // 2. Общее время (в секундах)
    const totalTimeStr = findFirstByLocalName([
      'TotalTimeSeconds',
      'TotalTime',
      'totalTimeSeconds',
      'totalTime',
    ]);
    if (totalTimeStr) {
      const t = parseFloat(totalTimeStr);
      if (!isNaN(t) && t > 0) {
        result.totalTime = t;
        console.log(`🔍 Из extensions: общее время = ${t} сек`);
      }
    }

    // 3. Активное время (может называться по-разному)
    const durationStr = findFirstByLocalName([
      'Duration',
      'ActiveTime',
      'MovingTime',
    ]);
    if (durationStr) {
      const t = parseFloat(durationStr);
      if (!isNaN(t) && t > 0) {
        result.duration = t;
        console.log(`🔍 Из extensions: активное время = ${t} сек`);
      }
    }

    // 4. Читаем TrackPointExtension — пульс, каденс (опционально)
    // Только для информации, в SavedTrack не сохраняем
    const hrElements = doc.getElementsByTagName('*');
    let hrCount = 0;
    for (let i = 0; i < hrElements.length; i++) {
      if (hrElements[i].localName === 'hr' || hrElements[i].localName === 'HeartRateBpm') {
        hrCount++;
      }
    }
    if (hrCount > 0) {
      console.log(`🔍 Из extensions: найдено ${hrCount} значений пульса (не используется)`);
    }
  } catch (error) {
    console.warn('⚠️ Ошибка чтения extensions:', error);
  }

  return result;
};

// ============================================================
// 🎯 Дистанция устройства против посчитанной по точкам
// ============================================================
export const EXT_DISTANCE_MIN_RATIO = 0.7;
export const EXT_DISTANCE_MAX_RATIO = 3;

/**
 * Дистанция из <extensions> — авторитет устройства: именно её человек видит
 * на часах, и именно её он ждёт в приложении. Берём её, если она похожа на
 * правду относительно трека.
 *
 * Нижняя граница нужна не для «примерно равно», а как страховка от чужого
 * lap: если устройство заявило меньше 70 % пройденного, скорее всего запись
 * обрезана или в файле несколько кругов. Раньше граница была 0.95, и
 * на дрожащем GPS она выбрасывала верное значение устройства (11.31 против
 * 13.69 — это x0.83), оставляя завышенную сумму отрезков. Верхняя граница
 * отсекает значения «в разы» — это похоже на чужой круг или другую запись.
 */
export const pickFinalDistance = (
  computedDistance: number,
  extDistance?: number
): number => {
  if (!extDistance || extDistance <= 0 || computedDistance <= 0) {
    return computedDistance;
  }

  const ratio = extDistance / computedDistance;
  if (ratio < EXT_DISTANCE_MIN_RATIO || ratio > EXT_DISTANCE_MAX_RATIO) {
    console.warn(`⚠️ Дистанция из extensions x${ratio.toFixed(2)} — используем вычисленную`);
    return computedDistance;
  }

  console.log(`✅ Используем дистанцию из extensions (x${ratio.toFixed(2)})`);
  return extDistance;
};

// ============================================================
// 1️⃣ Парсинг GPX
// ============================================================
export const parseGPX = (content: string): SavedTrack | null => {
  try {
    const parser = new DOMParser();
    const doc = parser.parseFromString(content, 'application/xml');

    const errorNode = doc.querySelector('parsererror');
    if (errorNode) {
      console.error('❌ Ошибка XML:', errorNode.textContent);
      return null;
    }

    // 📍 Сначала ищем метрики в <extensions>
    const extMetrics = extractExtensionMetrics(doc);

    // 📍 Извлекаем точки
    const trkpts = doc.querySelectorAll('trkpt, rtept');
    if (trkpts.length === 0) {
      console.warn('⚠️ В файле нет точек трека');
      return null;
    }

    const rawPoints: TrackPoint[] = [];
    trkpts.forEach((trkpt) => {
      const lat = parseFloat(trkpt.getAttribute('lat') || '0');
      const lon = parseFloat(trkpt.getAttribute('lon') || '0');
      const timeEl = trkpt.querySelector('time');
      const timestamp = timeEl
        ? new Date(timeEl.textContent || '').getTime()
        : 0;

      if (!isNaN(lat) && !isNaN(lon)) {
        rawPoints.push({ lat, lon, timestamp, isPaused: false });
      }
    });

    console.log(`📍 GPX: точек ${rawPoints.length}`);

    if (rawPoints.length < 2) {
      console.warn('⚠️ Слишком мало точек в треке');
      return null;
    }

    // 🌊 Гасим GPS-дрожание до подсчёта дистанции
    const points = smoothTrackPoints(rawPoints);

    // 📊 Считаем метрики из сглаженных точек
    const computedMetrics = calculateMetrics(points);

    // 🎯 Финальные метрики: приоритет у extensions, но с разумной проверкой
    const finalDistance = pickFinalDistance(computedMetrics.distance, extMetrics.distance);
    let finalDuration = computedMetrics.duration;

    // Время из extensions: если оно заметно больше вычисленного, значит
    // парсер потерял часть точек — доверяем устройству. Иначе оставляем
    // активное время, вычитая паузы.
    if (extMetrics.duration && extMetrics.duration > 0) {
      finalDuration = extMetrics.duration;
      console.log('✅ Используем активное время из extensions');
    } else if (extMetrics.totalTime && extMetrics.totalTime > 0) {
      const ratio =
        computedMetrics.duration > 0 ? extMetrics.totalTime / computedMetrics.duration : 2;
      finalDuration =
        computedMetrics.duration > 0 && ratio <= 1.5
          ? computedMetrics.duration
          : extMetrics.totalTime;
      console.log(`✅ Используем totalTime из extensions (x${ratio.toFixed(2)})`);
    }

    const finalPace = finalDistance > 0 && finalDuration > 0
      ? finalDuration / (finalDistance / 1000)
      : 0;
    const finalSpeed = finalDuration > 0
      ? (finalDistance / 1000) / (finalDuration / 3600)
      : 0;

    console.log(
      `📊 Финал: дистанция ${(finalDistance / 1000).toFixed(2)} км, ` +
      `время ${Math.round(finalDuration)} сек, ` +
      `темп ${Math.round(finalPace)} сек/км`
    );

    const date = points[0].timestamp > 0
      ? new Date(points[0].timestamp).toISOString()
      : new Date().toISOString();

    return {
      id: `imported_gpx_${Date.now()}`,
      date,
      distance: Math.round(finalDistance),
      duration: Math.round(finalDuration),
      pace: finalPace,
      speed: finalSpeed,
      points,
    };
  } catch (error) {
    console.error('❌ Ошибка парсинга GPX:', error);
    return null;
  }
};

// ============================================================
// 2️⃣ Парсинг TCX
// ============================================================
export const parseTCX = (content: string): SavedTrack | null => {
  try {
    const parser = new DOMParser();
    const doc = parser.parseFromString(content, 'application/xml');

    const errorNode = doc.querySelector('parsererror');
    if (errorNode) {
      console.error('❌ Ошибка XML:', errorNode.textContent);
      return null;
    }

    // 📍 TCX часто содержит готовые метрики в <Lap>
    const getElementValue = (parent: Element, tagName: string): string | null => {
      const el = parent.getElementsByTagName(tagName)[0];
      return el ? el.textContent : null;
    };

    const lapEl = doc.getElementsByTagName('Lap')[0];
    let extDistance = 0;
    let extDuration = 0;

    if (lapEl) {
      const distanceStr = getElementValue(lapEl, 'DistanceMeters');
      const timeStr = getElementValue(lapEl, 'TotalTimeSeconds');

      if (distanceStr) {
        const d = parseFloat(distanceStr);
        if (!isNaN(d) && d > 0) {
          extDistance = d;
          console.log(`🔍 Из TCX Lap: дистанция = ${d} м`);
        }
      }

      if (timeStr) {
        const t = parseFloat(timeStr);
        if (!isNaN(t) && t > 0) {
          extDuration = t;
          console.log(`🔍 Из TCX Lap: время = ${t} сек`);
        }
      }
    }

    // 📍 Извлекаем точки
    const trackpoints = doc.querySelectorAll('Trackpoint');
    if (trackpoints.length === 0) {
      console.warn('⚠️ В файле нет Trackpoint');
      return null;
    }

    const rawPoints: TrackPoint[] = [];
    trackpoints.forEach((tp) => {
      const latEl = tp.querySelector('LatitudeDegrees');
      const lonEl = tp.querySelector('LongitudeDegrees');
      const timeEl = tp.querySelector('Time');

      if (latEl && lonEl) {
        const lat = parseFloat(latEl.textContent || '0');
        const lon = parseFloat(lonEl.textContent || '0');
        const timestamp = timeEl
          ? new Date(timeEl.textContent || '').getTime()
          : 0;

        if (!isNaN(lat) && !isNaN(lon)) {
          rawPoints.push({ lat, lon, timestamp, isPaused: false });
        }
      }
    });

    if (rawPoints.length < 2) {
      console.warn('⚠️ Слишком мало точек в TCX');
      return null;
    }

    // 🌊 Гасим GPS-дрожание до подсчёта дистанции
    const points = smoothTrackPoints(rawPoints);

    const computedMetrics = calculateMetrics(points);

    // 🎯 Приоритет у метрик из Lap
    const finalDistance = extDistance > 0 ? extDistance : computedMetrics.distance;
    // Lap в TCX — итог всей тренировки, он точнее суммы по точкам
    const finalDuration = extDuration > 0 ? extDuration : computedMetrics.duration;

    const finalPace = finalDistance > 0 && finalDuration > 0
      ? finalDuration / (finalDistance / 1000)
      : 0;
    const finalSpeed = finalDuration > 0
      ? (finalDistance / 1000) / (finalDuration / 3600)
      : 0;

    console.log(
      `📊 Финал TCX: дистанция ${(finalDistance / 1000).toFixed(2)} км, ` +
      `время ${Math.round(finalDuration)} сек`
    );

    const date = points[0].timestamp > 0
      ? new Date(points[0].timestamp).toISOString()
      : new Date().toISOString();

    return {
      id: `imported_tcx_${Date.now()}`,
      date,
      distance: Math.round(finalDistance),
      duration: Math.round(finalDuration),
      pace: finalPace,
      speed: finalSpeed,
      points,
    };
  } catch (error) {
    console.error('❌ Ошибка парсинга TCX:', error);
    return null;
  }
};

// ============================================================
// 3️⃣ Универсальный парсер
// ============================================================
export const parseTrackFile = (content: string, filename: string): SavedTrack | null => {
  const lowerName = filename.toLowerCase();

  if (lowerName.endsWith('.gpx')) {
    return parseGPX(content);
  }
  if (lowerName.endsWith('.tcx')) {
    return parseTCX(content);
  }

  // Определяем по содержимому
  if (content.includes('<gpx')) {
    return parseGPX(content);
  }
  if (content.includes('<TrainingCenterDatabase')) {
    return parseTCX(content);
  }

  console.error('❌ Неизвестный формат файла');
  return null;
};
