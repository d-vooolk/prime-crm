import React, { useCallback, useEffect, useState } from 'react';
import { Button, Checkbox, Col, Form, Input, Modal, Row, Select } from 'antd';
import MaskedInput from 'antd-mask-input';
import { CompanySettings } from '@/types';
import { useCompanySettings } from '@/hooks/useReferenceData';
import { RecordFormData } from '../../types';
import { signatoryFields } from '../../legal';
import { Block } from '../Block';
import styles from './LegalDetailsModal.module.scss';

interface Props {
  data: RecordFormData;
  onChange: (data: Partial<RecordFormData>) => void;
}

const ADDRESS_PLACEHOLDER = '220000, г. Минск, ул. Примерная, д. 1';

/** Реквизиты юр. лица, его представитель и наш подписант */
const LegalDetails: React.FC<Props> = ({ data, onChange }) => {
  const { data: companySettings } = useCompanySettings();
  const [actualSameAsLegal, setActualSameAsLegal] = useState(!!data.legalAddress && data.legalActualAddress === data.legalAddress);
  const [postalSameAsLegal, setPostalSameAsLegal] = useState(!!data.legalAddress && data.legalPostalAddress === data.legalAddress);
  const [signatoryKey, setSignatoryKey] = useState<string | undefined>(undefined);
  // ФИО не склоняется — в договор идёт именительный падеж (хранится копией в поле «в склонении»)
  const sameRepresentativeName = !!data.legalRepresentative
    && data.legalRepresentative === data.legalRepresentativeGenitive;
  const [keepNominative, setKeepNominative] = useState(sameRepresentativeName);
  // Запись или организация подгрузились позже — узнаём галочку по сохранённым ФИО
  useEffect(() => {
    if (sameRepresentativeName) setKeepNominative(true);
  }, [sameRepresentativeName]);

  const applySignatory = useCallback((key: string, settings: CompanySettings) => {
    setSignatoryKey(key);
    const fields = signatoryFields(key, settings);
    if (fields) onChange(fields);
  }, [onChange]);

  // Узнаём выбранного подписанта по ФИО, сохранённому в записи
  useEffect(() => {
    if (!companySettings || signatoryKey !== undefined) return;
    if (data.executorSignatoryName) {
      if (data.executorSignatoryName === companySettings.directorName) {
        setSignatoryKey('director');
      } else {
        const idx = (companySettings.authorizedPersons || []).findIndex(
          p => p.nameNominative === data.executorSignatoryName
        );
        setSignatoryKey(idx >= 0 ? `person_${idx}` : 'director');
      }
    }
  }, [companySettings]); // eslint-disable-line react-hooks/exhaustive-deps

  const signatoryOptions = companySettings
    ? [
        { value: 'director', label: companySettings.directorName || 'Директор' },
        ...(companySettings.authorizedPersons || []).map((p, i) => ({
          value: `person_${i}`,
          label: p.nameNominative,
        })),
      ]
    : [];

  const field = (key: keyof RecordFormData) => ({
    value: (data[key] as string | undefined),
    onChange: (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => onChange({ [key]: e.target.value }),
  });

  return (
    <div className={styles.blocks}>
      <Block title="Организация">
      <Row gutter={16}>
        <Col xs={24} sm={12}>
          <Form.Item label="Телефон организации">
            <MaskedInput
              mask="+375 (00) 000-00-00"
              value={data.legalPhone}
              onChange={e => onChange({ legalPhone: e.target.value })}
              inputMode="tel"
              placeholder="+375 (17) 000-00-00"
            />
          </Form.Item>
        </Col>
        <Col xs={24} sm={12}>
          <Form.Item label="Email организации">
            <Input type="email" {...field('legalEmail')} placeholder="info@company.by" />
          </Form.Item>
        </Col>
      </Row>

      <Form.Item label="Юридический адрес">
        <Input
          value={data.legalAddress}
          // Отмеченные «Совпадает с юридическим» адреса меняются вместе с ним
          onChange={e => onChange({
            legalAddress: e.target.value,
            ...(actualSameAsLegal && { legalActualAddress: e.target.value }),
            ...(postalSameAsLegal && { legalPostalAddress: e.target.value }),
          })}
          placeholder={ADDRESS_PLACEHOLDER}
        />
      </Form.Item>

      <Form.Item label="Фактический адрес">
        <div className={styles.addressBlock}>
          <Checkbox
            checked={actualSameAsLegal}
            onChange={e => {
              setActualSameAsLegal(e.target.checked);
              if (e.target.checked) onChange({ legalActualAddress: data.legalAddress });
            }}
          >
            Совпадает с юридическим
          </Checkbox>
          {!actualSameAsLegal && <Input {...field('legalActualAddress')} placeholder={ADDRESS_PLACEHOLDER} />}
        </div>
      </Form.Item>

      <Form.Item label="Почтовый адрес">
        <div className={styles.addressBlock}>
          <Checkbox
            checked={postalSameAsLegal}
            onChange={e => {
              setPostalSameAsLegal(e.target.checked);
              if (e.target.checked) onChange({ legalPostalAddress: data.legalAddress });
            }}
          >
            Совпадает с юридическим
          </Checkbox>
          {!postalSameAsLegal && <Input {...field('legalPostalAddress')} placeholder={ADDRESS_PLACEHOLDER} />}
        </div>
      </Form.Item>

      <Form.Item label="Реквизиты банка">
        <Input.TextArea
          {...field('legalBankDetails')}
          rows={3}
          placeholder="р/с 3012000000000&#10;в ОАО «Беларусбанк»"
          className={styles.preWrap}
        />
      </Form.Item>

      <Row gutter={16}>
        <Col xs={24} sm={12}>
          <Form.Item label="БИК">
            <Input {...field('legalBic')} placeholder="BLBBBY2X" />
          </Form.Item>
        </Col>
        <Col xs={24} sm={12}>
          <Form.Item label="ОКПО">
            <Input {...field('legalOkpo')} placeholder="00000000" />
          </Form.Item>
        </Col>
      </Row>

      </Block>

      <Block
        title="Представитель заказчика"
        extra={!data.legalRepresentative && data.clientName && (
          <Button
            size="small"
            onClick={() => onChange({
              legalRepresentative: data.clientName,
              ...(keepNominative && { legalRepresentativeGenitive: data.clientName }),
            })}
          >
            Взять ФИО клиента
          </Button>
        )}
      >

      <Row gutter={16}>
        <Col xs={24} sm={12}>
          <Form.Item label="ФИО (именительный падеж)">
            <Input
              value={data.legalRepresentative}
              onChange={e => onChange(keepNominative
                ? { legalRepresentative: e.target.value, legalRepresentativeGenitive: e.target.value }
                : { legalRepresentative: e.target.value })}
              placeholder="Иванов Иван Иванович"
            />
          </Form.Item>
        </Col>
        <Col xs={24} sm={12}>
          <Form.Item label="ФИО (в склонении)">
            <Input
              {...field('legalRepresentativeGenitive')}
              disabled={keepNominative}
              placeholder="Иванова Ивана Ивановича"
            />
          </Form.Item>
        </Col>
      </Row>

      <Form.Item>
        <Checkbox
          checked={keepNominative}
          onChange={e => {
            setKeepNominative(e.target.checked);
            onChange({ legalRepresentativeGenitive: e.target.checked ? data.legalRepresentative : '' });
          }}
        >
          Не склонять ФИО в документах
        </Checkbox>
      </Form.Item>

      <Row gutter={16}>
        <Col xs={24} sm={12}>
          <Form.Item label="Должность (именительный)">
            <Input {...field('legalRepresentativePosition')} placeholder="Директор" />
          </Form.Item>
        </Col>
        <Col xs={24} sm={12}>
          <Form.Item label="Должность (в склонении)">
            <Input {...field('legalRepresentativePositionGenitive')} placeholder="директора" />
          </Form.Item>
        </Col>
      </Row>

      <Row gutter={16}>
        <Col xs={24} sm={12}>
          <Form.Item label="Основание">
            <Input {...field('legalBasis')} placeholder="устава" />
          </Form.Item>
        </Col>
      </Row>

      </Block>

      <Block title="Подписант с нашей стороны">

      <Form.Item label="Подписант (исполнитель)">
        <Select
          value={signatoryKey}
          onChange={key => companySettings && applySignatory(key, companySettings)}
          placeholder="Выберите подписанта"
          options={signatoryOptions}
        />
      </Form.Item>
      </Block>
    </div>
  );
};

/** Остальные реквизиты юр. лица для договора, счёта и акта — отдельным окном, чтобы не загромождать запись */
export const LegalDetailsModal: React.FC<Props & { open: boolean; onClose: () => void }> = ({ open, onClose, ...props }) => (
  <Modal
    open={open}
    onCancel={onClose}
    title={props.data.legalCompanyName || 'Реквизиты и подписанты'}
    width={720}
    maskClosable={false}
    footer={<Button type="primary" onClick={onClose}>Готово</Button>}
    destroyOnHidden
  >
    <Form layout="vertical"><LegalDetails {...props} /></Form>
  </Modal>
);
