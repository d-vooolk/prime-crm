import React from 'react';
import { useSearchParams } from 'react-router-dom';
import { Segmented } from 'antd';
import { RobotOutlined } from '@ant-design/icons';
import { useAiQuestionsCount } from '@/hooks/useInstagram';
import { AiQuestions } from './AiQuestions';
import { AiSettings } from './AiSettings';
import { GlassPrices } from './GlassPrices';
import styles from './AiPage.module.scss';

type Tab = 'questions' | 'settings' | 'glass';
const TABS: Tab[] = ['questions', 'settings', 'glass'];

/**
 * «Нейросеть» (менеджер и выше, в облегчённом режиме нет) — всё про ответы бота в Instagram: вопросы
 * на разбор, настройки (режим, модель, цены, знания и правила) и прайс стёкол. Вкладка — ?tab=
 */
export const AiPage: React.FC = () => {
  const [searchParams, setSearchParams] = useSearchParams();
  const raw = searchParams.get('tab') as Tab | null;
  const tab: Tab = raw && TABS.includes(raw) ? raw : 'questions';
  const { data: openCount = 0 } = useAiQuestionsCount();

  const setTab = (next: Tab) => {
    const params = new URLSearchParams(searchParams);
    params.set('tab', next);
    setSearchParams(params, { replace: true });
  };

  return (
    <div className={styles.page}>
      <div className={styles.header}>
        <h1 className={styles.title}><RobotOutlined /> Нейросеть</h1>
        <Segmented<Tab>
          value={tab}
          onChange={setTab}
          options={[
            { value: 'questions', label: openCount > 0 ? `Вопросы · ${openCount}` : 'Вопросы' },
            { value: 'settings', label: 'Настройки' },
            { value: 'glass', label: 'Стёкла' },
          ]}
        />
      </div>
      {tab === 'questions' && <AiQuestions />}
      {tab === 'settings' && <AiSettings />}
      {tab === 'glass' && <GlassPrices />}
    </div>
  );
};
