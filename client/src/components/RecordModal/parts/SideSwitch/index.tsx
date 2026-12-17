import React from 'react';
import { Segmented } from 'antd';
import cn from 'classnames';
import { SIDE_OPTIONS, ItemSide } from '@/utils/itemSide';
import { SelectedService, ServiceRowContext } from '../../types';
import styles from './SideSwitch.module.scss';

interface Props {
  row: SelectedService;
  ctx: ServiceRowContext;
}

/** Лево / Право / Пара — у услуги «по сторонам». Пара ставит количество 2 */
export const SideSwitch: React.FC<Props> = ({ row, ctx }) => {
  if (!row.bySides) return null;
  return (
    <Segmented<ItemSide>
      size="small"
      // Сторона обязательна: без неё сделку не закрыть — пустой переключатель подсвечен
      className={cn(styles.switch, { [styles.missing]: !row.side && !ctx.sidesOptional })}
      options={SIDE_OPTIONS}
      // У старых позиций сторона не задана — ничего не выделено
      value={row.side ?? ('' as ItemSide)}
      onChange={side => ctx.update(row.serviceId, { side })}
    />
  );
};
