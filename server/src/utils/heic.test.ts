import { describe, expect, it } from 'vitest';
import { heicToJpeg } from './heic';

describe('heicToJpeg', () => {
  it('битый файл — ошибка вызова, а не падение процесса; следующий вызов тоже отрабатывает', async () => {
    await expect(heicToJpeg(Buffer.from('не фото'))).rejects.toThrow();
    await expect(heicToJpeg(Buffer.alloc(0))).rejects.toThrow();
  });
});
