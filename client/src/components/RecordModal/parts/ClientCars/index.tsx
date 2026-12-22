import React from 'react';
import { Card, Tooltip } from 'antd';
import cn from 'classnames';
import { CarOutlined } from '@ant-design/icons';
import { Car } from '@/types';
import styles from './ClientCars.module.scss';

interface Props {
  cars: Car[];
  isSelected: (car: Car) => boolean;
  onSelect: (car: Car) => void;
}

/**
 * Машина из старой программы, которой не нашлось в справочнике (id вида legacy-*, сервер — recordCar.logic.ts).
 * Показываем, какая была, но выбрать нельзя: без справочника нет поколения и фото
 */
const isLegacyCar = (car: Car) => car.brandId.startsWith('legacy-') || car.modelId.startsWith('legacy-');

/** Автомобили найденного клиента — выбор в один клик */
export const ClientCars: React.FC<Props> = ({ cars, isSelected, onSelect }) => (
  <div className={styles.list}>
    {cars.map(car => {
      const legacy = isLegacyCar(car);
      const card = (
        <Card
          key={car.id}
          size="small"
          hoverable={!legacy}
          onClick={legacy ? undefined : () => onSelect(car)}
          className={cn(styles.card, { [styles.selected]: !legacy && isSelected(car), [styles.disabled]: legacy })}
        >
          <div className={styles.row}>
            <CarOutlined className={styles.icon} />
            <div>
              <div className={styles.name}>{car.brand} {car.model}</div>
              <div className={styles.year}>{legacy ? 'Нет в справочнике' : [car.year, car.plateNumber].filter(Boolean).join(' · ')}</div>
            </div>
          </div>
        </Card>
      );
      return legacy ? (
        <Tooltip
          key={car.id}
          title="Автомобиль из старой программы, его нет в справочнике. Заведите его в Настройках → «Справочник авто» и выберите ниже"
        >
          {card}
        </Tooltip>
      ) : card;
    })}
  </div>
);
