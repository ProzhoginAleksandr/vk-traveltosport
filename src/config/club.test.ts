import { describe, expect, it } from 'vitest';

import { resolveClubApiUrl } from './club';

const DEFAULT_URL = 'https://functions.yandexcloud.net/d4egbl61em35u2olafva';

describe('resolveClubApiUrl', () => {
  it('без переменной сборки берёт рабочий адрес', () => {
    expect(resolveClubApiUrl(undefined)).toBe(DEFAULT_URL);
  });

  it('пустую переменную тоже считает незаданной', () => {
    // GitHub Actions отдаёт пустую строку, если переменная репозитория не
    // заведена: раньше это молча выключало клубный блок.
    expect(resolveClubApiUrl('')).toBe(DEFAULT_URL);
    expect(resolveClubApiUrl('   ')).toBe(DEFAULT_URL);
  });

  it('явный адрес переопределяет значение по умолчанию', () => {
    expect(resolveClubApiUrl('http://127.0.0.1:5198/club')).toBe('http://127.0.0.1:5198/club');
  });

  it('срезает хвостовые слэши', () => {
    expect(resolveClubApiUrl('https://example.com/club///')).toBe('https://example.com/club');
  });

  it('выключается явным off', () => {
    expect(resolveClubApiUrl('off')).toBe('');
    expect(resolveClubApiUrl('OFF')).toBe('');
    expect(resolveClubApiUrl(' none ')).toBe('');
    expect(resolveClubApiUrl('false')).toBe('');
    expect(resolveClubApiUrl('0')).toBe('');
  });

  it('не путает off с настоящим адресом', () => {
    expect(resolveClubApiUrl('https://example.com/off')).toBe('https://example.com/off');
  });
});
