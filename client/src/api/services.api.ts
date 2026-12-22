import type { ItemSide } from '@/utils/itemSide';
import http from './http';
import { Category, ClientSource, RepairType, RepairTypeFaqItem, RepairTypeLink, Equipment, Serviceman, ServicemanBadgeType, CompanySettings, DocumentTemplate, SmsSettings, SmsConnectionInfo } from '@/types';

export interface ServicemanPayload {
  name?: string;
  position?: string;
  /** null — убрать роль */
  role?: string | null;
  /** Телефон для входа по SMS (375XXXXXXXXX); null — убрать */
  phone?: string | null;
  isReceptionist?: boolean;
  isPerformer?: boolean;
  /** Участвует в дашборде (карточки, пьедестал, упущенная прибыль) */
  showInDashboard?: boolean;
  inSalaryFund?: boolean;
  /** Значок в списках выбора исполнителя; null — без значка */
  badge?: ServicemanBadgeType | null;
  birthday?: string | null;
  profitPercent?: number;
  /** Оклад: меняется с текущего расчётного периода, прошлые месяцы не пересчитываются */
  baseSalary?: number;
}

export interface RepairTypePayload {
  name: string;
  description?: string;
  faq?: RepairTypeFaqItem[];
  links?: RepairTypeLink[];
  sortOrder?: number | null;
}

export const servicesApi = {
  /** Ровно эти услуги не предлагаются в «Открытых возможностях» карточки записи */
  setOpportunityExclusions: (serviceIds: string[]) =>
    http.put<{ data: { serviceIds: string[] } }>('/services/opportunity-exclusions', { serviceIds }).then(r => r.data.data),

  getCategories: () =>
    http.get<{ data: Category[] }>('/services/categories').then(r => r.data.data),

  createCategory: (name: string, color?: string | null) =>
    http.post<{ data: Category }>('/services/categories', { name, color }).then(r => r.data.data),

  updateCategory: (id: string, data: { name?: string; color?: string | null; customPercent?: number | null }) =>
    http.patch<{ data: Category }>(`/services/categories/${id}`, data).then(r => r.data.data),

  deleteCategory: (id: string) =>
    http.delete(`/services/categories/${id}`),

  createService: (data: { name: string; categoryId: string; standardPrice: number; estimatedTime: number; hasEquipment?: boolean; isProduct?: boolean; bySides?: boolean; defaultSide?: ItemSide; repairTypeId?: string | null }) =>
    http.post('/services', data).then(r => r.data),

  updateService: (id: string, data: Partial<{ name: string; categoryId: string; standardPrice: number; estimatedTime: number; hasEquipment: boolean; isProduct: boolean; bySides: boolean; defaultSide: ItemSide; customPercent: number | null; repairTypeId: string | null }>) =>
    http.patch(`/services/${id}`, data).then(r => r.data),

  deleteService: (id: string) =>
    http.delete(`/services/${id}`),

  // Типы ремонта — блоки страницы записи для клиента
  getRepairTypes: () =>
    http.get<{ data: RepairType[] }>('/services/repair-types').then(r => r.data.data),

  createRepairType: (data: RepairTypePayload) =>
    http.post<{ data: RepairType }>('/services/repair-types', data).then(r => r.data.data),

  updateRepairType: (id: string, data: Partial<RepairTypePayload>) =>
    http.patch<{ data: RepairType }>(`/services/repair-types/${id}`, data).then(r => r.data.data),

  deleteRepairType: (id: string) =>
    http.delete(`/services/repair-types/${id}`),

  uploadRepairTypePhoto: (id: string, file: File) => {
    const form = new FormData();
    form.append('file', file);
    return http.post<{ data: { id: string; url: string } }>(`/services/repair-types/${id}/photos`, form, {
      headers: { 'Content-Type': 'multipart/form-data' },
    }).then(r => r.data.data);
  },

  deleteRepairTypePhoto: (id: string, photoId: string) =>
    http.delete(`/services/repair-types/${id}/photos/${photoId}`),

  getEquipment: () =>
    http.get<{ data: Equipment[] }>('/services/equipment').then(r => r.data.data),

  createEquipment: (data: { name: string; warranty?: string | null; wholesalePrice?: number | null; retailPrice?: number | null }) =>
    http.post<{ data: Equipment }>('/services/equipment', data).then(r => r.data.data),

  updateEquipment: (id: string, data: { name?: string; warranty?: string | null; wholesalePrice?: number | null; retailPrice?: number | null }) =>
    http.patch<{ data: Equipment }>(`/services/equipment/${id}`, data).then(r => r.data.data),

  deleteEquipment: (id: string) =>
    http.delete(`/services/equipment/${id}`),

  // Источники клиента
  getClientSources: () =>
    http.get<{ data: ClientSource[] }>('/services/client-sources').then(r => r.data.data),

  createClientSource: (name: string) =>
    http.post<{ data: ClientSource }>('/services/client-sources', { name }).then(r => r.data.data),

  updateClientSource: (id: string, name: string) =>
    http.patch<{ data: ClientSource }>(`/services/client-sources/${id}`, { name }).then(r => r.data.data),

  moveClientSource: (id: string, direction: -1 | 1) =>
    http.post(`/services/client-sources/${id}/move`, { direction }),

  // Уже стоит в записях — скрывается из списка, иначе удаляется
  deleteClientSource: (id: string) =>
    http.delete(`/services/client-sources/${id}`),

  getServicemen: () =>
    http.get<{ data: Serviceman[] }>('/services/servicemen').then(r => r.data.data),

  getAllServicemen: () =>
    http.get<{ data: Serviceman[] }>('/services/servicemen/all').then(r => r.data.data),

  createServiceman: (data: ServicemanPayload & { name: string }) =>
    http.post<{ data: Serviceman }>('/services/servicemen', data).then(r => r.data.data),

  updateServiceman: (id: string, data: ServicemanPayload) =>
    http.patch<{ data: Serviceman }>(`/services/servicemen/${id}`, data).then(r => r.data.data),

  getTodayBirthdays: () =>
    http.get<{ data: { id: string; name: string; position?: string; birthday: string }[] }>('/services/servicemen/today-birthdays').then(r => r.data.data),

  dismissServiceman: (id: string) =>
    http.post<{ data: Serviceman }>(`/services/servicemen/${id}/dismiss`).then(r => r.data.data),

  restoreServiceman: (id: string) =>
    http.post<{ data: Serviceman }>(`/services/servicemen/${id}/restore`).then(r => r.data.data),

  /** Снять суточную блокировку входа (3 неверных кода) */
  unlockServicemanLogin: (id: string) =>
    http.post(`/services/servicemen/${id}/unlock-login`),

  setDefaultReceptionist: (id: string) =>
    http.post<{ data: Serviceman }>(`/services/servicemen/${id}/set-default`).then(r => r.data.data),

  deleteServiceman: (id: string) =>
    http.delete(`/services/servicemen/${id}`),

  getSettings: () =>
    http.get<{ data: CompanySettings }>('/services/settings').then(r => r.data.data),

  updateSettings: (data: Partial<CompanySettings>) =>
    http.patch<{ data: CompanySettings }>('/services/settings', data).then(r => r.data.data),

  getSmsSettings: () =>
    http.get<{ data: SmsSettings | null }>('/services/sms-settings').then(r => r.data.data),

  updateSmsSettings: (data: Partial<SmsSettings>) =>
    http.patch<{ data: SmsSettings }>('/services/sms-settings', data).then(r => r.data.data),

  checkSmsConnection: (token?: string) =>
    http.get<{ data: SmsConnectionInfo }>('/services/sms-settings/check', { params: token ? { token } : undefined })
      .then(r => r.data.data),

  sendTestSms: (phone: string, message?: string) =>
    http.post<{ data: { smsId: string } }>('/services/sms-settings/test', { phone, message }).then(r => r.data.data),

  getDocTemplates: () =>
    http.get<{ data: DocumentTemplate[] }>('/services/doc-templates').then(r => r.data.data),

  createDocTemplate: (data: { name: string; type?: string; content: string; isDefault?: boolean; categoryId?: string | null }) =>
    http.post<{ data: DocumentTemplate }>('/services/doc-templates', data).then(r => r.data.data),

  updateDocTemplate: (id: string, data: { name?: string; content?: string; isDefault?: boolean; categoryId?: string | null }) =>
    http.patch<{ data: DocumentTemplate }>(`/services/doc-templates/${id}`, data).then(r => r.data.data),

  deleteDocTemplate: (id: string) =>
    http.delete(`/services/doc-templates/${id}`),
};
