export interface FileInfo { path: string; mtimeMs: number }

/**
 * Что изменить в зашифрованной копии папки: новые и изменённые файлы — зашифровать, лишние — удалить.
 * У копии время изменения как у исходного файла (сравнение по секундам: файловые системы округляют)
 */
export function planMirror(source: FileInfo[], copy: FileInfo[]): { encrypt: FileInfo[]; remove: string[] } {
  const seconds = (ms: number) => Math.floor(ms / 1000);
  const copied = new Map(copy.map(f => [f.path, seconds(f.mtimeMs)]));
  const wanted = new Set(source.map(f => `${f.path}.enc`));
  return {
    encrypt: source.filter(f => copied.get(`${f.path}.enc`) !== seconds(f.mtimeMs)),
    remove: copy.filter(f => !wanted.has(f.path)).map(f => f.path),
  };
}
