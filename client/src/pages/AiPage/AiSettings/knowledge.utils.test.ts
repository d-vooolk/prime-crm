import { describe, expect, it } from 'vitest';
import { mergeKnowledge } from './knowledge.utils';

describe('mergeKnowledge', () => {
  it('дописанное в конец добавляется к своему тексту', () => {
    expect(mergeKnowledge('А\n', 'А и Б', 'А\n\nНовое правило')).toBe('А и Б\n\nНовое правило');
  });
  it('изменили середину — не соединяем', () => {
    expect(mergeKnowledge('А Б', 'А Б В', 'Я Б')).toBeNull();
  });
});
