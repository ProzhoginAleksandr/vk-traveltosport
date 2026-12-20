// src/panels/TrainingImport.tsx
import { useState, useRef } from 'react';
import {
  Panel,
  Group,
  Text,
  Div,
  Header,
  Button,
  Spinner,
  Card,
  CardGrid,
} from '@vkontakte/vkui';
import { Icon24Upload } from '@vkontakte/icons';

import headerImage from '../assets/images/HomeHeader.webp';
import { AppTabbar } from '../components/AppTabbar';

import { getCurrentUserId, isVkEnvironment } from '../utils/userUtils';
import { saveTrackToStorage } from '../utils/trackStorage';
import { parseTrackFile } from '../utils/importUtils';
import { pushTrackToCloud } from '../utils/trackSync';
import { simplifyTrack } from '../utils/geoMath';
import { showEventAd } from '../utils/adUtils';
import { syncClubContribution } from '../utils/club';
import { track as trackEvent } from '../utils/analytics';

import { PageBackground} from '../components/PageBackground';
import { BackButton} from '../components/BackButton';

interface TrainingImportProps {
  id: string;
}

const formatDuration = (seconds: number): string => {
  const h = Math.floor(seconds / 3600);
  const m = Math.floor((seconds % 3600) / 60);
  const s = seconds % 60;
  if (h > 0) return `${h}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
};

const formatPace = (paceSecPerKm: number): string => {
  if (!paceSecPerKm || paceSecPerKm <= 0) return '—';
  const mins = Math.floor(paceSecPerKm / 60);
  const secs = Math.round(paceSecPerKm % 60);
  return `${mins}:${String(secs).padStart(2, '0')} /км`;
};

/** Чтение файла через FileReader: у части WebView нет Blob.text(). */
const readWithFileReader = (file: File): Promise<string> =>
  new Promise((resolve, reject) => {
    if (typeof FileReader === 'undefined') {
      reject(new Error('Нет доступа к чтению файлов'));
      return;
    }
    const reader = new FileReader();
    reader.onload = () => resolve(typeof reader.result === 'string' ? reader.result : '');
    reader.onerror = () => reject(reader.error ?? new Error('Не удалось прочитать файл'));
    reader.readAsText(file);
  });

/** Читает файл любым доступным способом. */
const readFileText = (file: File): Promise<string> =>
  typeof file.text === 'function' ? file.text().catch(() => readWithFileReader(file)) : readWithFileReader(file);

export const TrainingImport = ({ id }: TrainingImportProps) => {
  const fileInputRef = useRef<HTMLInputElement>(null);

  const [isProcessing, setIsProcessing] = useState(false);
  const [message, setMessage] = useState<string>('');
  const [messageType, setMessageType] = useState<'success' | 'error' | 'info'>('info');
  const [lastImported, setLastImported] = useState<{
    distance: number;
    duration: number;
    pace: number;
    speed: number;
    date: string;
  } | null>(null);

  const handleFileClick = () => {
    fileInputRef.current?.click();
  };

  const handleFileChange = async (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    if (!file) return;

    setIsProcessing(true);
    setMessage('');
    setLastImported(null);

    try {
      // 📖 Читаем файл
      const content = await readFileText(file);

      if (!content.trim()) {
        setMessage('❌ Файл пустой. Выберите файл GPX или TCX из спортивных часов.');
        setMessageType('error');
        return;
      }

      // 📊 Парсим
      const parsedTrack = parseTrackFile(content, file.name);

      if (!parsedTrack) {
        setMessage('❌ Не удалось прочитать файл. Проверьте формат GPX или TCX.');
        setMessageType('error');
        return;
      }

      // 👤 Кому сохраняем: id пользователя VK, а вне VK — постоянный локальный.
      // Запрос всегда завершается, поэтому экран не зависает на «Обработке…».
      const userId = await getCurrentUserId();

      // 💾 Сохраняем. Если места не хватило, кладём прореженный маршрут —
      // так же поступает трекер после длинной пробежки: GPX с тысячами точек
      // иначе не влезает в localStorage и импорт падал с ошибкой.
      let track = parsedTrack;
      let success = saveTrackToStorage(userId, track);
      if (!success) {
        track = { ...parsedTrack, points: simplifyTrack(parsedTrack.points, 10, 400) };
        success = saveTrackToStorage(userId, track);
      }

      if (success) {
        setMessage(`✅ Тренировка «${file.name}» успешно импортирована`);
        setMessageType('success');
        trackEvent('import_done', { source: 'file' });
        setLastImported({
          distance: track.distance,
          duration: track.duration,
          pace: track.pace,
          speed: track.speed,
          date: track.date,
        });
        // Резервная копия в VK Storage: переживёт очистку кэша и смену устройства
        void pushTrackToCloud(track);
        // Обновляем вклад в клубном пробеге: сумма по месяцу уходит в облако
        void syncClubContribution();
        // Пауза, чтобы пользователь успел увидеть результат импорта
        window.setTimeout(() => {
          void showEventAd('import_done');
        }, 1500);
      } else {
        setMessage('❌ Не удалось сохранить тренировку: хранилище переполнено или недоступно');
        setMessageType('error');
      }
    } catch (error) {
      console.error('Ошибка импорта:', error);
      setMessage('❌ Ошибка обработки файла');
      setMessageType('error');
    } finally {
      setIsProcessing(false);
      // Сбрасываем input, чтобы можно было выбрать тот же файл снова
      if (fileInputRef.current) fileInputRef.current.value = '';
    }
  };

  return (
    <Panel id={id} style={{ background: 'transparent', padding: 0 }}>
      <style>{`
        .vkuiGroup { background: transparent !important; }
        .vkuiCard { background: transparent !important; }
      `}</style>

      <PageBackground variant="blue" pattern="footsteps">
        <BackButton to="/training_diary" />
        {/* Header с кнопкой «Назад» */}
        <div
          style={{
            paddingTop: '20px',
            display: 'flex',
            justifyContent: 'center',
            alignItems: 'center',
            width: '100%',
            position: 'relative',
          }}
        >


          <img
            src={headerImage}
            alt="Импорт тренировок"
            style={{ width: '100%', maxWidth: '380px', height: 'auto', objectFit: 'contain' }}
          />
        </div>

        {/* Информация */}
        <Group
          header={
            <Header style={{ color: '#FFFFFF', fontFamily: 'Oswald, Impact, "Arial Narrow", Arial, sans-serif' }}>
              📥 Импорт тренировок
            </Header>
          }
          style={{
            background: 'rgba(255, 255, 255, 0.08)',
            borderRadius: '16px',
            marginTop: '16px',
            border: '1px solid rgba(255, 255, 255, 0.12)',
            padding: '16px',
          }}
        >
          <Text style={{ color: 'rgba(255,255,255,0.8)', lineHeight: '1.5' }}>
            Загрузите файл тренировки из вашего носимого устройства:
          </Text>

          <Div style={{ padding: '12px 0 0 0' }}>
            <Text style={{ color: 'rgba(255,255,255,0.6)', fontSize: '13px' }}>
              🏃 <b>GPX</b> — Garmin, Polar, Suunto, Huawei, Strava{'\n'}
              🏃 <b>TCX</b> — Garmin Training Center
            </Text>
          </Div>

          {/* Вне VK нет ни профиля, ни облачной копии — честно предупреждаем,
              что тренировка останется только в этом браузере. */}
          {!isVkEnvironment() && (
            <Div style={{ padding: '8px 0 0 0' }}>
              <Text style={{ color: 'rgba(255,255,255,0.5)', fontSize: '12px' }}>
                Приложение открыто вне VK: тренировки сохранятся только в этом браузере.
              </Text>
            </Div>
          )}
        </Group>

        {/* Кнопка выбора файла */}
        <Group
          style={{
            background: 'rgba(255, 255, 255, 0.08)',
            borderRadius: '16px',
            marginTop: '16px',
            border: '1px solid rgba(255, 255, 255, 0.12)',
            padding: '16px',
          }}
        >
          <div style={{ position: 'relative', width: '100%' }}>
            <Button
              size="l"
              stretched
              onClick={handleFileClick}
              disabled={isProcessing}
              before={isProcessing ? <Spinner size="s" /> : <Icon24Upload />}
              style={{
                width: '100%',
                background: 'rgba(76, 175, 80, 0.7)',
                borderRadius: '12px',
                border: '1px solid rgba(255, 255, 255, 0.15)',
                color: '#FFFFFF',
                fontFamily: 'Oswald, Impact, "Arial Narrow", Arial, sans-serif',
                fontSize: '15px',
                height: '56px',
              }}
            >
              {isProcessing ? 'Обработка...' : '📁 Выбрать файл'}
            </Button>

            {/* На iOS программный click по скрытому input иногда игнорируется,
                поэтому прозрачный input лежит прямо поверх кнопки и получает тап. */}
            <input
              ref={fileInputRef}
              type="file"
              accept="*/*"
              onChange={handleFileChange}
              disabled={isProcessing}
              aria-label="Выбрать файл тренировки GPX или TCX"
              style={{
                position: 'absolute',
                top: 0,
                left: 0,
                width: '100%',
                height: '100%',
                opacity: 0,
                cursor: 'pointer',
                zIndex: 2,
              }}
            />
          </div>

          {message && (
            <Div style={{ marginTop: '12px' }}>
              <Text
                style={{
                  color:
                    messageType === 'success'
                      ? '#4CAF50'
                      : messageType === 'error'
                      ? '#F44336'
                      : '#FF9800',
                  textAlign: 'center',
                }}
              >
                {message}
              </Text>
            </Div>
          )}
        </Group>

        {/* Результат импорта */}
        {lastImported && (
          <Group
            header={
              <Header style={{ color: '#FFFFFF', fontFamily: 'Oswald, Impact, "Arial Narrow", Arial, sans-serif' }}>
                Импортированная тренировка
              </Header>
            }
            style={{
              background: 'rgba(255, 255, 255, 0.08)',
              borderRadius: '16px',
              marginTop: '16px',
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
                <Text style={{ color: 'rgba(255,255,255,0.6)', fontSize: '13px' }}>
                  Дистанция
                </Text>
                <Text style={{ fontSize: '20px', fontWeight: 700, color: '#FFFFFF' }}>
                  {(lastImported.distance / 1000).toFixed(2)} км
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
                  {formatDuration(lastImported.duration)}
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
                  {formatPace(lastImported.pace)}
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
                  {lastImported.speed.toFixed(2)} км/ч
                </Text>
              </Card>
            </CardGrid>

            <Div>
              <Text style={{ color: 'rgba(255,255,255,0.6)', textAlign: 'center', fontSize: '13px' }}>
                Тренировка добавлена в профиль. Откройте «Профиль», чтобы увидеть её на карте.
              </Text>
            </Div>
          </Group>
        )}
      </PageBackground>

      <AppTabbar active="diary" />
    </Panel>
  );
};
export default TrainingImport;
