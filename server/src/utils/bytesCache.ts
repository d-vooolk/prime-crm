/** Кеш в памяти с пределом по объёму: место кончилось — уходит то, к чему дольше всего не обращались */
export class BytesCache<T> {
  private readonly items = new Map<string, { value: T; bytes: number }>();
  private total = 0;

  constructor(private readonly maxBytes: number) {}

  get(key: string): T | undefined {
    const item = this.items.get(key);
    if (!item) return undefined;
    // Map хранит порядок вставки — использованное переставляем в конец
    this.items.delete(key);
    this.items.set(key, item);
    return item.value;
  }

  set(key: string, value: T, bytes: number) {
    this.remove(key);
    if (bytes > this.maxBytes) return;
    this.items.set(key, { value, bytes });
    this.total += bytes;
    for (const oldest of this.items.keys()) {
      if (this.total <= this.maxBytes) break;
      this.remove(oldest);
    }
  }

  private remove(key: string) {
    const item = this.items.get(key);
    if (!item) return;
    this.items.delete(key);
    this.total -= item.bytes;
  }
}
