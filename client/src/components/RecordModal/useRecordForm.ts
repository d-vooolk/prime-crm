import { useCallback, useEffect, useState } from 'react';
import { clientsApi } from '@/api/clients.api';
import { useCompanySettings } from '@/hooks/useReferenceData';
import type { Car, Client, Record as CrmRecord } from '@/types';
import type { RecordFormData } from './types';
import { carFields, carToPreselect } from './recordForm';
import { signatoryFields } from './legal';

const digitsOf = (phone: string) => phone.replace(/\D/g, '');

/** Состояние формы записи: поля, клиент и его машины. Общее для окна записи и окна сделки */
export function useRecordForm(initial: RecordFormData, editRecord?: CrmRecord) {
  const { data: companySettings } = useCompanySettings();
  const [data, setData] = useState(initial);
  // С чем сравнивать, чтобы понять, есть ли несохранённое
  const [baseline, setBaseline] = useState(initial);
  const [cars, setCars] = useState<Car[]>([]);

  const change = useCallback((patch: Partial<RecordFormData>) => setData(prev => ({ ...prev, ...patch })), []);
  // Значения по умолчанию — не ввод человека: несохранёнными не считаются
  const applyDefaults = useCallback((patch: Partial<RecordFormData>) => {
    setData(prev => ({ ...prev, ...patch }));
    setBaseline(prev => ({ ...prev, ...patch }));
  }, []);

  const selectClient = useCallback((client: Client) => {
    const clientCars = client.cars || [];
    setCars(clientCars);
    setData(prev => {
      const next = {
        ...prev,
        clientId: client.id,
        clientName: client.name,
        clientPhone: client.phone,
        // Заметка о клиенте — отдельно: примечание записи (в т.ч. от бота) она не заменяет
        clientCardNotes: client.notes,
      };
      const car = carToPreselect(next, clientCars);
      return car ? { ...next, ...carFields(car) } : next;
    });
  }, []);

  const resetClient = useCallback((phone?: string) => {
    setCars([]);
    setData(prev => ({
      ...prev,
      clientId: undefined,
      clientCardNotes: undefined,
      clientPhone: phone ?? '+375 ',
      clientName: '',
      // Машина прежнего клиента новому не подходит; введённая вручную — остаётся
      ...(prev.carId && carFields()),
    }));
  }, []);

  useEffect(() => {
    let cancelled = false;
    if (editRecord) {
      // Правка: машины клиента — чтобы выбрать другую; не загрузились — остаётся машина записи
      setCars([editRecord.car]);
      clientsApi.getById(editRecord.clientId)
        .then(client => {
          if (cancelled) return;
          setCars(client.cars?.length ? client.cars : [editRecord.car]);
          applyDefaults({ clientCardNotes: client.notes });
        })
        .catch(() => undefined);
    } else if (!initial.clientId && digitsOf(initial.clientPhone).length >= 12) {
      // Окно открыли с готовым номером (заявка, звонок): клиент с ним уже есть — выбираем его,
      // чтобы были видны его машины и не завёлся дубль. Молча: это подсказка
      clientsApi.searchByPhone(initial.clientPhone)
        .then(found => {
          const match = found.find(c => digitsOf(c.phone) === digitsOf(initial.clientPhone));
          if (match && !cancelled) selectClient(match);
        })
        .catch(() => undefined);
    }
    return () => { cancelled = true; };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  // Юрлицу сразу нужен наш подписант (директор) — он печатается в договоре. Уже оформленным записям
  // при закрытии сделки его не дописываем
  const legalSaved = !!editRecord?.deal && !!editRecord.isLegalEntity;
  useEffect(() => {
    if (!data.isLegalEntity || legalSaved) return;
    const director = companySettings && !data.executorSignatoryName && signatoryFields('director', companySettings);
    if (director) applyDefaults(director);
  }, [data.isLegalEntity, companySettings]); // eslint-disable-line react-hooks/exhaustive-deps

  /** Запись сохранили, окно осталось открытым: форма — из сохранённого */
  const reset = useCallback((fresh: RecordFormData, car: Car) => {
    setData(fresh);
    setBaseline(fresh);
    setCars(prev => (prev.some(c => c.id === car.id) ? prev.map(c => (c.id === car.id ? car : c)) : [...prev, car]));
  }, []);

  const dirty = JSON.stringify(data) !== JSON.stringify(baseline);
  return { data, cars, dirty, change, update: setData, applyDefaults, selectClient, resetClient, reset };
}
