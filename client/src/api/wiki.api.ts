import http from './http';
import {
  VdfCatalogCategory, VdfCatalogList, VdfFrameType, WikiEntry, WikiEntrySummary, WikiKey, WikiMedia, WikiReworkItem, WikiRevision, WikiSection, WikiSettings,
} from '@/types';

export const wikiApi = {
  getEntries: () =>
    http.get<{ data: WikiEntrySummary[] }>('/wiki/entries').then(r => r.data.data),

  getEntry: (key: WikiKey) =>
    http.get<{ data: WikiEntry | null }>('/wiki/entry', { params: key }).then(r => r.data.data),

  /** sectionId: null — «Общее»; baseContent — текст, с которого начали править (раздел изменили — 409) */
  saveContent: (key: WikiKey, sectionId: string | null, content: string, baseContent: string) =>
    http.put<{ data: WikiEntry }>('/wiki/entry', { ...key, sectionId, content, baseContent }).then(r => r.data.data),

  /** Исправить ошибки и пунктуацию нейросетью; ничего не сохраняет */
  polishText: (text: string) =>
    http.post<{ data: { text: string } }>('/wiki/polish', { text }, { timeout: 60_000 }).then(r => r.data.data.text),

  uploadMedia: (key: WikiKey, sectionId: string | null, file: File, onProgress?: (percent: number) => void) => {
    const form = new FormData();
    // Поля ключа — до файла: так multer разберёт их раньше, чем начнёт писать файл
    form.append('markId', key.markId);
    form.append('modelId', key.modelId);
    form.append('generationId', key.generationId);
    if (sectionId) form.append('sectionId', sectionId);
    form.append('file', file);
    return http.post<{ data: WikiMedia }>('/wiki/media', form, {
      headers: { 'Content-Type': 'multipart/form-data' },
      timeout: 0,
      onUploadProgress: e => {
        if (onProgress && e.total) onProgress(Math.round((e.loaded / e.total) * 100));
      },
    }).then(r => r.data.data);
  },

  deleteMedia: (id: string) =>
    http.delete(`/wiki/media/${id}`),

  getCatalogCategories: () =>
    http.get<{ data: { categories: VdfCatalogCategory[] } }>('/wiki/catalog').then(r => r.data.data.categories),

  searchCatalog: (q: string, offset = 0) =>
    http.get<{ data: VdfCatalogList }>('/wiki/catalog', { params: { q, offset } }).then(r => r.data.data),

  getCatalogCategory: (category: string, offset = 0) =>
    http.get<{ data: VdfCatalogList }>('/wiki/catalog', { params: { category, offset } }).then(r => r.data.data),

  getFrameTypes: (category: string) =>
    http.get<{ data: { types: VdfFrameType[] } }>('/wiki/catalog', { params: { category, types: '1' } })
      .then(r => r.data.data.types),

  getFrameTypeProducts: (category: string, type: string) =>
    http.get<{ data: VdfCatalogList }>('/wiki/catalog', { params: { category, type } }).then(r => r.data.data),

  /** sectionId: null — «Общее» */
  addProduct: (key: WikiKey, sectionId: string | null, productId: string) =>
    http.post<{ data: WikiEntry }>('/wiki/products', { ...key, sectionId, productId }).then(r => r.data.data),

  removeProduct: (id: string) =>
    http.delete(`/wiki/products/${id}`),

  /** REWORK — возвращённые авторам на доработку */
  getRevisions: (status: 'PENDING' | 'REWORK' | 'DONE') =>
    http.get<{ data: WikiRevision[] }>('/wiki/revisions', { params: { status } }).then(r => r.data.data),

  getPendingCount: () =>
    http.get<{ data: { count: number } }>('/wiki/revisions/pending-count').then(r => r.data.data.count),

  // seenAt — updatedAt правки на экране: автор её тем временем изменил — сервер ответит 409

  /** Предложение оптовика vdf.by: дописать в карточку */
  acceptProposal: (id: string, seenAt: string) =>
    http.post(`/wiki/revisions/${id}/accept`, { seenAt }),

  /** Предложение оптовика vdf.by: отклонить, его файлы удаляются */
  rejectProposal: (id: string, seenAt: string) =>
    http.post(`/wiki/revisions/${id}/reject`, { seenAt }),

  /** Проверяющий сам правит текст правки (у оптовика — дописываемый блок) */
  editRevisionText: (id: string, text: string, seenAt: string) =>
    http.put(`/wiki/revisions/${id}/text`, { text, seenAt }),

  requestChanges: (id: string, comment: string, seenAt: string) =>
    http.post(`/wiki/revisions/${id}/request-changes`, { comment, seenAt }),

  /** Свои правки, возвращённые на доработку */
  getRework: () =>
    http.get<{ data: WikiReworkItem[] }>('/wiki/revisions/rework').then(r => r.data.data),

  resubmit: (id: string) =>
    http.post(`/wiki/revisions/${id}/resubmit`),

  markReviewed: (id: string, seenAt: string) =>
    http.post(`/wiki/revisions/${id}/review`, { seenAt }),

  /** amount — сумма премии, если отличается от настроек (частичная оплата) */
  reward: (id: string, seenAt: string, amount?: number) =>
    http.post(`/wiki/revisions/${id}/reward`, { seenAt, ...(amount !== undefined && { amount }) }),

  getSections: () =>
    http.get<{ data: WikiSection[] }>('/wiki/sections').then(r => r.data.data),

  createSection: (data: Pick<WikiSection, 'name' | 'serviceIds'>) =>
    http.post<{ data: WikiSection[] }>('/wiki/sections', data).then(r => r.data.data),

  updateSection: (id: string, data: Partial<Pick<WikiSection, 'name' | 'serviceIds'>>) =>
    http.patch<{ data: WikiSection[] }>(`/wiki/sections/${id}`, data).then(r => r.data.data),

  deleteSection: (id: string) =>
    http.delete<{ data: WikiSection[] }>(`/wiki/sections/${id}`).then(r => r.data.data),

  getSettings: () =>
    http.get<{ data: WikiSettings }>('/wiki/settings').then(r => r.data.data),

  updateSettings: (data: Pick<WikiSettings, 'bonusAmount'>) =>
    http.patch<{ data: WikiSettings }>('/wiki/settings', data).then(r => r.data.data),
};
