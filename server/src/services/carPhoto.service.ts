import { BytesCache } from '../utils/bytesCache';

export interface CarPhoto { contentType: string; body: Buffer }

/** Фото поколений почти не меняются, а показываются в каждой карточке: ~100 КБ на фото, около 400 штук в памяти */
const CACHE_MAX_BYTES = 40 * 1024 * 1024;
const PHOTO_MAX_BYTES = 5 * 1024 * 1024;
const TIMEOUT_MS = 8_000;

const cache = new BytesCache<CarPhoto>(CACHE_MAX_BYTES);
/** Одно фото просят сразу несколько карточек — на CDN уходит один запрос */
const loading = new Map<string, Promise<CarPhoto | null>>();

async function download(url: string): Promise<CarPhoto | null> {
  const res = await fetch(url, { signal: AbortSignal.timeout(TIMEOUT_MS) });
  const contentType = res.headers.get('content-type') || 'image/jpeg';
  if (!res.ok || !contentType.startsWith('image/')) return null;
  const photo = { contentType, body: Buffer.from(await res.arrayBuffer()) };
  if (photo.body.length <= PHOTO_MAX_BYTES) cache.set(url, photo, photo.body.length);
  return photo;
}

/** Фото с CDN Яндекса по адресу из справочника; null — фото нет. Сбой и таймаут — исключение */
export function loadCarPhoto(address: string): Promise<CarPhoto | null> {
  const url = address.startsWith('http') ? address : `https://${address}`;
  const cached = cache.get(url);
  if (cached) return Promise.resolve(cached);
  let request = loading.get(url);
  if (!request) {
    request = download(url).finally(() => loading.delete(url));
    loading.set(url, request);
  }
  return request;
}
