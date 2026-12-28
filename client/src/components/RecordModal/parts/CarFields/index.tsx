import React from 'react';
import { Input, Select } from 'antd';
import { CarBrand } from '@/types';
import { useCarBrands } from '@/hooks/useReferenceData';
import { RecordFormData } from '../../types';
import { formatMileage, formatPlateNumber, generationYears, modelYears } from '../../calc';
import { FormErrors } from '../../recordForm';
import { Field, Fields } from '../Block';
import { useCarCatalog } from './useCarCatalog';
import styles from './CarFields.module.scss';

interface Props {
  data: RecordFormData;
  errors: FormErrors;
  onChange: (data: Partial<RecordFormData>) => void;
}

const EMPTY_BRANDS: CarBrand[] = [];

const BrandLabel: React.FC<{ brand?: CarBrand; large?: boolean }> = ({ brand, large }) => (
  <span className={styles.brand}>
    {brand?.logo && (
      <img src={`https://${brand.logo}`} alt="" className={large ? styles.logoLarge : styles.logo} />
    )}
    {brand?.name}
  </span>
);

const generationLabel = (g: { name: string; year_from?: number | null; year_to?: number | null }) =>
  // годы могут отсутствовать у записей, заведённых руками
  (g.year_from ? `${g.name} (${g.year_from}–${g.year_to || '...'})` : g.name);

/** Марка, модель, поколение, год, номер и пробег */
export const CarFields: React.FC<Props> = ({ data, errors, onChange }) => {
  const { data: brands = EMPTY_BRANDS } = useCarBrands();
  const { models, generations, loadingModels, loadingGenerations } = useCarCatalog(data.carBrandId, data.carModelId);

  const handleBrandChange = (brandId: string) => {
    const brand = brands.find(b => b.id === brandId);
    onChange({
      carBrandId: brandId, carBrand: brand?.name || '',
      carModelId: '', carModel: '',
      carGenerationId: '', carGenerationName: '',
      carYear: '',
    });
  };

  const handleModelChange = (modelId: string) => {
    const model = models.find(m => m.id === modelId);
    onChange({
      carModelId: modelId, carModel: model?.name || '',
      carGenerationId: '', carGenerationName: '',
      carYear: '',
    });
  };

  const handleGenerationChange = (genId: string) => {
    const gen = generations.find(g => g.id === genId);
    // Год остаётся, если подходит и новому поколению; год в поколении один — ставится сам
    const years = generationYears(gen);
    const carYear = years.includes(data.carYear) ? data.carYear : years.length === 1 ? years[0] : '';
    onChange({ carGenerationId: genId || '', carGenerationName: gen?.name || '', carYear });
  };

  const hasGenerations = generations.length > 0;
  const needGeneration = hasGenerations && !data.carGenerationId && !data.carYear;
  const yearOptions = hasGenerations
    ? generationYears(generations.find(g => g.id === data.carGenerationId))
    : modelYears();

  return (
    <Fields>
      <Field label="Марка" required error={errors.carBrandId}>
        <Select
          showSearch
          value={data.carBrandId || undefined}
          onChange={handleBrandChange}
          placeholder="Выберите марку"
          optionFilterProp="label"
          labelRender={({ value, label }) => {
            const brand = brands.find(b => b.id === value);
            return brand ? <BrandLabel brand={brand} /> : label ?? data.carBrand;
          }}
        >
          {brands.map(b => (
            <Select.Option key={b.id} value={b.id} label={b.name}>
              <BrandLabel brand={b} large />
            </Select.Option>
          ))}
        </Select>
      </Field>
      <Field label="Модель" required error={errors.carModelId}>
        <Select
          showSearch
          value={data.carModelId || undefined}
          onChange={handleModelChange}
          placeholder="Выберите модель"
          disabled={!data.carBrandId}
          loading={loadingModels}
          optionFilterProp="label"
          options={models.map(m => ({ value: m.id, label: m.name }))}
        />
      </Field>
      {/* От поколения зависят годы: без него год не выбрать, поэтому оно обязательно, пока есть в справочнике */}
      <Field label="Поколение" required={hasGenerations} error={needGeneration && errors.carYear ? 'Выберите поколение' : undefined}>
        <Select
          showSearch
          value={data.carGenerationId || undefined}
          onChange={handleGenerationChange}
          placeholder={data.carModelId && !loadingGenerations && !hasGenerations ? 'Нет в справочнике' : 'Поколение'}
          disabled={!data.carModelId || !hasGenerations}
          loading={loadingGenerations}
          allowClear
          optionFilterProp="label"
          options={generations.map(g => ({ value: g.id, label: generationLabel(g) }))}
        />
      </Field>
      <Field label="Год выпуска" required error={needGeneration ? undefined : errors.carYear}>
        <Select
          showSearch
          value={data.carYear || undefined}
          onChange={v => onChange({ carYear: v })}
          placeholder={needGeneration ? 'Сначала поколение' : 'Выберите год'}
          disabled={!data.carModelId || loadingGenerations || (hasGenerations && !data.carGenerationId)}
          options={yearOptions.map(y => ({ value: y, label: y }))}
        />
      </Field>
      <Field label="Гос. номер">
        <Input
          value={data.carPlateNumber || ''}
          onChange={e => onChange({ carPlateNumber: formatPlateNumber(e.target.value) })}
          placeholder="1234 АА-7"
          maxLength={9}
        />
      </Field>
      <Field label="Пробег">
        <Input
          value={data.carMileage || ''}
          onChange={e => onChange({ carMileage: formatMileage(e.target.value) })}
          placeholder="150 000"
          inputMode="numeric"
          suffix="км"
        />
      </Field>
    </Fields>
  );
};
