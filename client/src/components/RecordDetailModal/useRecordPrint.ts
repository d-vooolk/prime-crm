import { useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import type { CompanySettings, DocumentTemplate, Record } from '@/types';
import {
  printWorkOrder, printCompletionAct, printServiceContract, printInvoice, printBlankCompletionAct, printLegalAct,
} from '@/utils/print';
import { useNotify } from '@/hooks/useNotify';
import { loadPrintData } from './printData';
import { actTemplatesOf, defaultActTemplate, pickActTemplate, pickWorkOrderTemplate, recordCategoryIds } from './documentTemplates';

/** Выбор шаблона акта, когда в записи услуги разных категорий */
export interface ActTemplateChoice {
  templates: DocumentTemplate[];
  settings: CompanySettings | undefined;
  record: Record;
  selectedId: string | null;
}

export type DocumentKind = 'workOrder' | 'act' | 'contract' | 'invoice';

/** Документы записи: у физлица — заявка и акт, у юрлица — договор, счёт и акт. До закрытия сделки акт — бланк */
export const documentsOf = (isLegalEntity: boolean): { kind: DocumentKind; label: string }[] => (isLegalEntity
  ? [{ kind: 'contract', label: 'Договор' }, { kind: 'invoice', label: 'Счёт' }, { kind: 'act', label: 'Акт' }]
  : [{ kind: 'workOrder', label: 'Заявка' }, { kind: 'act', label: 'Акт' }]);

/** Акт закрытой сделки без выбора шаблона: у юрлица — свой, у физлица — по категории первой услуги */
export function printDealAct(rec: Record, { settings, templates }: Awaited<ReturnType<typeof loadPrintData>>) {
  if (rec.isLegalEntity) printLegalAct(rec, settings);
  else printCompletionAct(rec, settings, pickActTemplate(rec, actTemplatesOf(templates))?.content);
}

/** Печать документов по записи: заявка, акт, договор, счёт */
export function useRecordPrint(record: Record | null) {
  const queryClient = useQueryClient();
  const notify = useNotify();
  const [printing, setPrinting] = useState(false);
  const [templateChoice, setTemplateChoice] = useState<ActTemplateChoice | null>(null);

  // Общая обёртка: индикатор, загрузка реквизитов/шаблонов и сообщение, если печать не удалась
  const run = async (rec: Record | null, action: (rec: Record, data: Awaited<ReturnType<typeof loadPrintData>>) => void) => {
    if (!rec) return;
    setPrinting(true);
    try {
      action(rec, await loadPrintData(queryClient));
    } catch (e) {
      notify.error(e, 'Не удалось подготовить документ');
    } finally {
      setPrinting(false);
    }
  };

  const printActWith = (rec: Record, settings: CompanySettings | undefined, content: string | undefined) => {
    if (rec.deal) printCompletionAct(rec, settings, content);
    else printBlankCompletionAct(rec, settings, content);
  };

  const actions: { [K in DocumentKind]: (rec: Record, data: Awaited<ReturnType<typeof loadPrintData>>) => void } = {
    workOrder: (rec, { settings, templates }) => {
      printWorkOrder(rec, settings, pickWorkOrderTemplate(rec, templates)?.content);
    },
    act: (rec, { settings, templates }) => {
      if (rec.isLegalEntity) {
        printLegalAct(rec, settings);
        return;
      }
      const actTemplates = actTemplatesOf(templates);
      // Услуги разных категорий и несколько шаблонов — пусть выберут вручную
      if (recordCategoryIds(rec).length > 1 && actTemplates.length > 1) {
        setTemplateChoice({ templates: actTemplates, settings, record: rec, selectedId: defaultActTemplate(actTemplates)?.id ?? null });
        return;
      }
      printActWith(rec, settings, pickActTemplate(rec, actTemplates)?.content);
    },
    contract: (rec, { settings }) => printServiceContract(rec, settings),
    invoice: (rec, { settings }) => printInvoice(rec, settings),
  };

  /** rec — только что сохранённая запись, которой ещё нет в пропсах */
  const print = (kind: DocumentKind, rec: Record | null = record) => run(rec, actions[kind]);

  const printChosenAct = () => {
    if (!templateChoice) return;
    const template = templateChoice.templates.find(t => t.id === templateChoice.selectedId);
    try {
      printActWith(templateChoice.record, templateChoice.settings, template?.content);
    } catch (e) {
      notify.error(e, 'Не удалось подготовить документ');
    }
    setTemplateChoice(null);
  };

  return { printing, print, templateChoice, setTemplateChoice, printChosenAct };
}
