import React from 'react';
import cn from 'classnames';
import { Skeleton } from 'antd';
import styles from './Podium.module.scss';

export interface PodiumPerson {
  name: string;
  place: number;
  /** Показатели под именем */
  result: React.ReactNode;
}

interface Props {
  title: string;
  /** Справа от заголовка: период или его переключатель */
  extra: React.ReactNode;
  people: PodiumPerson[];
  /** Значок над первым местом */
  icon: React.ReactNode;
  /** Антирейтинг — в красных тонах */
  anti?: boolean;
  loading?: boolean;
  /** Вместо ступеней: никого нет или не загрузилось */
  message?: React.ReactNode;
}

/** Порядок на пьедестале: второе место слева, первое в центре, третье справа */
const PODIUM_ORDER = [2, 1, 3];

/** Пьедестал из трёх мест: лидеры периода и антирейтинг по гарантиям */
export const Podium: React.FC<Props> = ({ title, extra, people, icon, anti, loading, message }) => {
  const renderStage = () => {
    if (loading) return <Skeleton active paragraph={{ rows: 3 }} />;
    if (message) return <div className={styles.message}>{message}</div>;
    return (
      <div className={styles.stage}>
        {PODIUM_ORDER.map(place => {
          const person = people.find(p => p.place === place);
          return (
            <div key={place} className={cn(styles.step, styles[`place${place}`], { [styles.empty]: !person })}>
              <div className={styles.person}>
                {place === 1 && person && <span className={styles.crown}>{icon}</span>}
                <div className={styles.avatar}>{person ? person.name.charAt(0).toUpperCase() : '?'}</div>
                <div className={styles.name}>{person?.name ?? 'Свободно'}</div>
                {person && <div className={styles.result}>{person.result}</div>}
              </div>
              <div className={styles.block}>
                <span className={styles.placeNumber}>{place}</span>
              </div>
            </div>
          );
        })}
      </div>
    );
  };

  return (
    <section className={cn(styles.podium, { [styles.anti]: anti })}>
      <div className={styles.head}>
        <div className={styles.kicker}>{title}</div>
        <div className={styles.extra}>{extra}</div>
      </div>
      {renderStage()}
    </section>
  );
};
