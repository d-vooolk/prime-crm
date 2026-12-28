import React, { useCallback, useState } from 'react';
import { Button, Radio } from 'antd';
import type { CurrencyPart } from '@/types';
import { formatMoney, formatPrice, roundMoney } from '@/utils/formatters';
import type { DealErrors, DealForm, DealPayment, PaymentMethod } from '../../deal';
import { CurrencySection } from '../CurrencySection';
import { PaymentSplitModal } from '../PaymentSplitModal';
import styles from './PaymentFields.module.scss';

interface Props {
  payment: DealPayment;
  deal: DealForm;
  onChange: (patch: Partial<DealForm>) => void;
  errors: DealErrors;
  /** Исправленный акт при раздельной оплате */
  onCorrectAct: () => void;
}

const METHODS: { value: PaymentMethod; label: string }[] = [
  { value: 'cash', label: 'Наличные' },
  { value: 'card', label: 'РС' },
  { value: 'split', label: 'Частями' },
];

/** Как клиент платит остаток: наличными, по РС или частями; часть — валютой */
export const PaymentFields: React.FC<Props> = ({ payment, deal, onChange, errors, onCorrectAct }) => {
  const { remaining, currencyByn, rubles, method } = payment;
  const [splitOpen, setSplitOpen] = useState(false);
  const [currencyOpen, setCurrencyOpen] = useState(deal.currencyParts.length > 0);

  const changeCurrency = useCallback((currencyParts: CurrencyPart[]) => {
    onChange({ currencyParts });
    if (currencyParts.length === 0) setCurrencyOpen(false);
  }, [onChange]);

  const pick = (next: PaymentMethod) => {
    if (next === 'split') setSplitOpen(true);
    else onChange({ method: next });
  };

  if (remaining <= 0 && deal.currencyParts.length === 0) return <div className={styles.paid}>Оплачено полностью</div>;

  return (
    <div className={styles.payment}>
      {rubles > 0 && (
        <div data-invalid={errors.payment ? true : undefined}>
          <Radio.Group
            value={method}
            buttonStyle="solid"
            aria-label="Способ оплаты"
            className={styles.methods}
            onChange={e => pick(e.target.value as PaymentMethod)}
          >
            {METHODS.map(m => (
              // «Частями» нажимают и повторно — поправить суммы, поэтому клик, а не только смена значения
              <Radio.Button key={m.value} value={m.value} onClick={m.value === 'split' ? () => setSplitOpen(true) : undefined}>
                {m.label}
              </Radio.Button>
            ))}
          </Radio.Group>
          {errors.payment && <div className={styles.error}>{errors.payment}</div>}
        </div>
      )}

      {method === 'split' && rubles > 0 && deal.split && (
        <div className={styles.lines}>
          <div className={styles.line}><span>Наличными</span><strong>{formatPrice(roundMoney(rubles - deal.split.card))}</strong></div>
          <div className={styles.line}><span>Безнал</span><strong>{formatPrice(deal.split.card)}</strong></div>
          <Button size="small" onClick={onCorrectAct}>Исправить акт</Button>
        </div>
      )}

      {currencyOpen ? (
        <div data-invalid={errors.currency ? true : undefined}>
          <CurrencySection value={deal.currencyParts} onChange={changeCurrency} remainingByn={remaining} />
          {errors.currency && <div className={styles.error}>{errors.currency}</div>}
        </div>
      ) : (
        <Button type="link" size="small" className={styles.currency} onClick={() => setCurrencyOpen(true)}>
          Часть валютой (USD, EUR)
        </Button>
      )}
      {currencyByn > 0 && (
        <div className={styles.lines}>
          <div className={styles.line}><span>Валютой</span><strong>{formatMoney(currencyByn)}</strong></div>
          {rubles >= 0
            ? <div className={styles.line}><span>Рублями</span><strong>{formatMoney(rubles)}</strong></div>
            : <div className={styles.line}><span>Сдача клиенту</span><strong>{formatMoney(-rubles)}</strong></div>}
        </div>
      )}

      <PaymentSplitModal
        open={splitOpen}
        rubleRemaining={rubles}
        initialCard={method === 'split' ? deal.split?.card ?? null : null}
        onCancel={() => setSplitOpen(false)}
        onApply={card => {
          onChange({ method: 'split', split: { card: card ?? 0, of: rubles } });
          setSplitOpen(false);
        }}
      />
    </div>
  );
};
