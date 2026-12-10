import React, { useState } from 'react';
import { Link } from 'react-router-dom';
import { Button, Empty, Input, Popconfirm, Segmented, Spin, Tag } from 'antd';
import { DeleteOutlined, InstagramOutlined } from '@ant-design/icons';
import cn from 'classnames';
import { useQueryClient } from '@tanstack/react-query';
import { AiQuestion, AiQuestionStatus, instagramApi } from '@/api/instagram.api';
import { instagramKeys, useAiQuestions, useAiQuestionsCount } from '@/hooks/useInstagram';
import { useNotify } from '@/hooks/useNotify';
import { LoadError } from '@/components/Shared/LoadError';
import { formatDateTime } from '@/utils/formatters';
import styles from './AiQuestions.module.scss';

/**
 * Вопросы на разбор: нейросеть не нашла ответа в инструкции (сама, инструментом save_question) или
 * менеджер отправил диалог кнопкой «На разбор». Ответ — новое правило: «Добавить в знания» дописывает
 * его в конец «Знаний и правил», и в следующий раз бот ответит сам
 */
export const AiQuestions: React.FC = () => {
  const [status, setStatus] = useState<AiQuestionStatus>('OPEN');
  const { data: items = [], isLoading, isError, error, refetch } = useAiQuestions(status);
  const { data: openCount = 0 } = useAiQuestionsCount();

  return (
    <div className={styles.wrap}>
      <div className={styles.head}>
        <Segmented<AiQuestionStatus>
          value={status}
          onChange={setStatus}
          options={[
            { value: 'OPEN', label: openCount > 0 ? `Ждут разбора · ${openCount}` : 'Ждут разбора' },
            { value: 'RESOLVED', label: 'Разобранные' },
          ]}
        />
        <span className={styles.hint}>
          Сюда нейросеть кладёт вопросы, на которые не нашла ответа, а менеджеры — диалоги кнопкой «На разбор».
          Напишите правило и нажмите «Добавить в знания» — в следующий раз нейросеть ответит сама
        </span>
      </div>

      {isError && <LoadError title="Не удалось загрузить вопросы" error={error} onRetry={() => refetch()} />}
      {isLoading ? (
        <div className={styles.loader}><Spin /></div>
      ) : !items.length && !isError ? (
        <Empty className={styles.empty} description={status === 'OPEN' ? 'Неразобранных вопросов нет' : 'Разобранных пока нет'} />
      ) : (
        <div className={styles.list}>
          {items.map(q => <QuestionCard key={q.id} question={q} />)}
        </div>
      )}
    </div>
  );
};

const QuestionCard: React.FC<{ question: AiQuestion }> = ({ question: q }) => {
  const notify = useNotify();
  const qc = useQueryClient();
  const [answer, setAnswer] = useState(q.answer ?? '');
  const [busy, setBusy] = useState(false);
  const who = q.contactName || (q.contactUsername ? `@${q.contactUsername}` : 'Собеседник');

  const act = async (fn: () => Promise<unknown>, done: string) => {
    setBusy(true);
    try {
      await fn();
      notify.toast.success(done);
      await qc.invalidateQueries({ queryKey: ['instagram', 'aiQuestions'] });
      await qc.invalidateQueries({ queryKey: instagramKeys.aiQuestionsCount });
      await qc.invalidateQueries({ queryKey: instagramKeys.aiSettings });
    } catch (e) {
      notify.error(e, 'Не удалось сохранить');
    } finally {
      setBusy(false);
    }
  };

  return (
    <article className={cn(styles.card, q.status === 'OPEN' && styles.cardOpen)}>
      <div className={styles.cardTop}>
        <Link to={`/direct?u=${encodeURIComponent(q.igUserId)}`} className={styles.contact}>
          <InstagramOutlined /> {who}
        </Link>
        <span className={styles.muted}>{formatDateTime(q.createdAt)}</span>
      </div>
      <div>
        {q.source === 'AI'
          ? <Tag color="purple">Нейросеть не знала ответа</Tag>
          : <Tag color="blue">На разбор{q.createdByName ? ` — ${q.createdByName}` : ''}</Tag>}
      </div>
      <p className={styles.question}>{q.question}</p>

      {q.status === 'OPEN' ? (
        <>
          <Input.TextArea
            value={answer}
            onChange={e => setAnswer(e.target.value)}
            autoSize={{ minRows: 2, maxRows: 10 }}
            maxLength={5000}
            placeholder="Правило для нейросети: как отвечать на такой вопрос, цена, что уточнить"
          />
          <div className={styles.actions}>
            <Popconfirm title="Удалить вопрос?" onConfirm={() => act(() => instagramApi.aiQuestionRemove(q.id), 'Удалено')}>
              <Button type="text" icon={<DeleteOutlined />} disabled={busy} aria-label="Удалить" />
            </Popconfirm>
            <Button
              disabled={busy}
              onClick={() => act(() => instagramApi.aiQuestionUpdate(q.id, { answer, status: 'RESOLVED' }), 'Отмечено разобранным')}
            >
              Разобрано
            </Button>
            <Button
              type="primary"
              loading={busy}
              disabled={!answer.trim()}
              onClick={() => act(() => instagramApi.aiQuestionToKnowledge(q.id, answer), 'Правило добавлено в знания')}
            >
              Добавить в знания
            </Button>
          </div>
        </>
      ) : (
        <>
          {q.answer && <p className={styles.answer}>{q.answer}</p>}
          <div className={styles.actions}>
            <span className={cn(styles.muted, styles.resolved)}>
              {[q.resolvedByName, q.resolvedAt && formatDateTime(q.resolvedAt)].filter(Boolean).join(', ')}
            </span>
            <Button disabled={busy} onClick={() => act(() => instagramApi.aiQuestionUpdate(q.id, { status: 'OPEN' }), 'Вопрос возвращён')}>
              Вернуть
            </Button>
          </div>
        </>
      )}
    </article>
  );
};
