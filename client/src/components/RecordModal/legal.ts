import { CompanySettings } from '@/types';
import { CompanySuggestion } from '@/api/records.api';
import { RecordFormData } from './types';

/** Подписант с нашей стороны: директор или доверенное лицо из настроек компании */
export function signatoryFields(key: string, settings: CompanySettings): Partial<RecordFormData> | null {
  if (key === 'director') {
    return {
      executorSignatoryName: settings.directorName || '',
      executorSignatoryNameGenitive: settings.directorNameGenitive || '',
      executorSignatoryPosition: settings.directorPosition || '',
      executorSignatoryPositionGenitive: settings.directorPositionGenitive || '',
      executorSignatoryBasis: settings.directorBasis || '',
    };
  }
  const idx = parseInt(key.replace('person_', ''), 10);
  const person = (settings.authorizedPersons || [])[idx];
  if (!person) return null;
  return {
    executorSignatoryName: person.nameNominative,
    executorSignatoryNameGenitive: person.nameGenitive,
    executorSignatoryPosition: person.positionNominative,
    executorSignatoryPositionGenitive: person.positionGenitive,
    executorSignatoryBasis: person.basis,
  };
}

export function companyFields(company: CompanySuggestion): Partial<RecordFormData> {
  return {
    legalCompanyName: company.legalCompanyName,
    legalAddress: company.legalAddress || '',
    legalActualAddress: company.legalActualAddress || '',
    legalPostalAddress: company.legalPostalAddress || '',
    legalBankDetails: company.legalBankDetails || '',
    legalBic: company.legalBic || '',
    legalUnp: company.legalUnp || '',
    legalOkpo: company.legalOkpo || '',
    legalPhone: company.legalPhone || '',
    legalEmail: company.legalEmail || '',
    legalRepresentativePosition: company.legalRepresentativePosition || '',
    legalRepresentativePositionGenitive: company.legalRepresentativePositionGenitive || '',
    legalRepresentative: company.legalRepresentative || '',
    legalRepresentativeGenitive: company.legalRepresentativeGenitive || '',
    legalBasis: company.legalBasis || '',
    executorSignatoryName: company.executorSignatoryName || '',
    executorSignatoryNameGenitive: company.executorSignatoryNameGenitive || '',
    executorSignatoryPosition: company.executorSignatoryPosition || '',
    executorSignatoryPositionGenitive: company.executorSignatoryPositionGenitive || '',
    executorSignatoryBasis: company.executorSignatoryBasis || '',
  };
}

/** Чего не хватает в реквизитах для договора и счёта — подсказка, сохранить запись не мешает */
export function missingLegalDetails(data: RecordFormData): string[] {
  const missing: string[] = [];
  if (!data.legalAddress) missing.push('юридический адрес');
  if (!data.legalBankDetails) missing.push('банк');
  if (!data.legalBic) missing.push('БИК');
  if (!data.legalRepresentative) missing.push('представитель');
  return missing;
}
