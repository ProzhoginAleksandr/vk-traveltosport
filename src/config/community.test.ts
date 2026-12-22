import { describe, expect, it } from 'vitest';

import { COMMUNITY_GUIDES, COMMUNITY_ID, COMMUNITY_URL, communityWallUrl } from './community';

describe('communityWallUrl', () => {
  it('ведёт на запись стены сообщества', () => {
    expect(communityWallUrl(4702)).toBe('https://vk.ru/wall-222064877_4702');
  });

  it('собирает ссылку из id сообщества, а не из отдельной константы', () => {
    // Адрес и id не должны разъезжаться: кнопка «Вступить» ведёт в одно место,
    // а ссылки на ролики — в то же самое сообщество.
    expect(communityWallUrl(4776)).toBe(`https://vk.ru/wall-${COMMUNITY_ID}_4776`);
    expect(communityWallUrl(1).startsWith('https://vk.ru/wall-222064877_')).toBe(true);
  });

  it('указывает на то же сообщество, что и ссылка в интерфейсе', () => {
    expect(COMMUNITY_URL).toBe('https://vk.ru/traveltosports');
    for (const guide of COMMUNITY_GUIDES) {
      expect(communityWallUrl(guide.postId)).toContain(`-${COMMUNITY_ID}_`);
    }
  });
});

describe('COMMUNITY_GUIDES', () => {
  it('содержит все четыре ролика-инструкции', () => {
    expect(COMMUNITY_GUIDES.map((guide) => guide.postId)).toEqual([4702, 4721, 4735, 4776]);
  });

  it('не повторяет записи', () => {
    const ids = COMMUNITY_GUIDES.map((guide) => guide.postId);
    expect(new Set(ids).size).toBe(ids.length);
  });

  it('у каждого ролика есть название и правдоподобная длительность', () => {
    for (const guide of COMMUNITY_GUIDES) {
      expect(guide.title.trim().length).toBeGreaterThan(2);
      // Название должно помещаться в одну строку компактного списка.
      expect(guide.title.length).toBeLessThanOrEqual(34);
      expect(Number.isInteger(guide.seconds)).toBe(true);
      expect(guide.seconds).toBeGreaterThan(10);
      expect(guide.seconds).toBeLessThan(20 * 60);
      expect(Number.isInteger(guide.postId)).toBe(true);
      expect(guide.postId).toBeGreaterThan(0);
    }
  });
});
