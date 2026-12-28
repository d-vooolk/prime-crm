import React, { useState } from 'react';
import { Button, Tooltip } from 'antd';
import { PlusOutlined } from '@ant-design/icons';
import cn from 'classnames';
import { Car } from '@/types';
import { RecordFormData } from '../../types';
import { FormErrors, carFields, isLegacyCar } from '../../recordForm';
import { Block } from '../Block';
import { CarFields } from '../CarFields';
import styles from './CarBlock.module.scss';

interface Props {
  data: RecordFormData;
  errors: FormErrors;
  onChange: (data: Partial<RecordFormData>) => void;
  /** Машины выбранного клиента */
  cars: Car[];
}

/** Автомобиль: машины клиента — выбор в один клик, поля открываются для новой машины или по «Изменить» */
export const CarBlock: React.FC<Props> = ({ data, errors, onChange, cars }) => {
  const [editing, setEditing] = useState(false);

  const isSelected = (car: Car) => data.carId === car.id
    && data.carBrandId === car.brandId && data.carModelId === car.modelId;
  const selected = cars.some(isSelected);
  // У клиента есть из чего выбрать — пустые поля не показываем, пока не нажмут «Другая машина»
  const choosing = !editing && !data.carBrandId && cars.some(car => !isLegacyCar(car));
  const fieldsOpen = editing || (!choosing && (!selected || !data.carYear));

  return (
    <Block
      title="Автомобиль"
      extra={!fieldsOpen && !choosing && <Button size="small" onClick={() => setEditing(true)}>Изменить</Button>}
    >
      {cars.length > 0 && (
        <div className={cn(styles.cars, { [styles.withFields]: fieldsOpen })}>
          {cars.map(car => {
            const legacy = isLegacyCar(car);
            const chip = (
              <button
                key={car.id}
                type="button"
                aria-pressed={isSelected(car)}
                aria-disabled={legacy}
                className={cn(styles.car, { [styles.active]: isSelected(car), [styles.disabled]: legacy })}
                onClick={legacy ? undefined : () => { setEditing(false); onChange(carFields(car)); }}
              >
                <span className={styles.name}>{car.brand} {car.model}</span>
                <span className={styles.meta}>
                  {legacy ? 'Нет в справочнике' : [car.generationName, car.year, car.plateNumber].filter(Boolean).join(' · ')}
                </span>
              </button>
            );
            return legacy ? (
              <Tooltip
                key={car.id}
                title="Автомобиль из старой программы, его нет в справочнике. Заведите его в Настройках → «Справочник авто» и добавьте здесь"
              >
                {chip}
              </Tooltip>
            ) : chip;
          })}
          {(selected || choosing) && (
            <button
              type="button"
              className={cn(styles.car, styles.add)}
              onClick={() => { setEditing(true); onChange(carFields()); }}
            >
              <PlusOutlined /> Другая машина
            </button>
          )}
        </div>
      )}
      {choosing && errors.carBrandId && <div className={styles.error} data-invalid>Выберите машину</div>}
      {fieldsOpen && <CarFields data={data} errors={errors} onChange={onChange} />}
    </Block>
  );
};
