import React, { useEffect, useState } from 'react';
import { clientsApi } from '@/api/clients.api';
import { Car, Client } from '@/types';
import { RecordFormData } from '../../types';
import { SectionDivider } from '../../parts/SectionDivider';
import { ClientFields } from '../../parts/ClientFields';
import { LegalEntityFields } from '../../parts/LegalEntityFields';
import { ClientCars } from '../../parts/ClientCars';
import { CarFields } from '../../parts/CarFields';
import { ScheduleFields } from '../../parts/ScheduleFields';

interface Props {
  data: RecordFormData;
  onChange: (data: Partial<RecordFormData>) => void;
  /** Правка записи: телефон — это правка номера её клиента, а не выбор другого */
  editing?: boolean;
}

/** Шаг 1: клиент, юр. лицо, автомобиль и время записи */
export const Step1Client: React.FC<Props> = ({ data, onChange, editing }) => {
  const [selectedClientCars, setSelectedClientCars] = useState<Car[]>([]);

  const handleSelectClient = (client: Client) => {
    onChange({
      clientId: client.id,
      clientName: client.name,
      clientPhone: client.phone,
      // Заметка о клиенте — отдельно: примечание записи (в т.ч. от бота) она не заменяет
      clientCardNotes: client.notes,
    });
    setSelectedClientCars(client.cars || []);
  };

  // Номер выбранного клиента исправили — это уже другой человек: без сброса запись и SMS ушли бы прежнему
  const handleClientReset = () => {
    onChange({ clientId: undefined, clientCardNotes: undefined, carId: undefined });
    setSelectedClientCars([]);
  };

  /**
   * Окно открыли с машиной (предложение ИИ-бота), а у клиента такая уже есть — берём его машину:
   * с ней номер и пробег, и запись не заводит дубль. Совпадение — марка, модель и поколение
   */
  const selectSameCar = (cars: Car[]) => {
    if (data.carId || !data.carBrandId || !data.carModelId) return;
    const same = cars.filter(car => car.brandId === data.carBrandId && car.modelId === data.carModelId
      && (!data.carGenerationId || car.generationId === data.carGenerationId));
    // Одинаковых машин несколько — выбирает администратор
    if (same.length === 1) handleSelectExistingCar(same[0]);
  };

  // Окно открыли с готовым номером (заявка с сайта): клиент с таким номером уже есть —
  // выбираем его, чтобы были видны его машины и не завёлся дубль. Молча: это подсказка
  useEffect(() => {
    const digits = data.clientPhone.replace(/\D/g, '');
    if (data.clientId || digits.length < 12) return;
    let cancelled = false;
    clientsApi.searchByPhone(data.clientPhone)
      .then(found => {
        const match = found.find(c => c.phone.replace(/\D/g, '') === digits);
        if (match && !cancelled) {
          handleSelectClient(match);
          selectSameCar(match.cars || []);
        }
      })
      .catch(() => undefined);
    return () => { cancelled = true; };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  // Модели и поколения подгрузит CarFields по выбранным id
  const handleSelectExistingCar = (car: Car) => {
    onChange({
      carId: car.id,
      carBrandId: car.brandId,
      carBrand: car.brand,
      carModelId: car.modelId,
      carModel: car.model,
      carGenerationId: car.generationId || '',
      carGenerationName: car.generationName || '',
      carYear: car.year,
      carPlateNumber: car.plateNumber || '',
      carMileage: car.mileage || '',
    });
  };

  const isCarSelected = (car: Car) =>
    (!data.carId || data.carId === car.id) &&
    data.carBrandId === car.brandId &&
    data.carModelId === car.modelId &&
    data.carYear === car.year;

  return (
    <div>
      <SectionDivider>Данные клиента</SectionDivider>
      <ClientFields data={data} onChange={onChange} onSelectClient={handleSelectClient} onResetClient={editing ? undefined : handleClientReset} />

      {data.isLegalEntity && <LegalEntityFields data={data} onChange={onChange} />}

      {selectedClientCars.length > 0 && (
        <>
          <SectionDivider>Автомобили клиента</SectionDivider>
          <ClientCars cars={selectedClientCars} isSelected={isCarSelected} onSelect={handleSelectExistingCar} />
        </>
      )}

      <SectionDivider>Автомобиль</SectionDivider>
      <CarFields data={data} onChange={onChange} />

      <SectionDivider>Запись</SectionDivider>
      <ScheduleFields data={data} onChange={onChange} />
    </div>
  );
};
