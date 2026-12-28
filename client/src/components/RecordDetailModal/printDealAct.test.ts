import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { DocumentTemplate, Record } from '@/types';
import { printCompletionAct, printLegalAct } from '@/utils/print';
import { printDealAct } from './useRecordPrint';

vi.mock('@/utils/print', () => ({ printCompletionAct: vi.fn(), printLegalAct: vi.fn() }));

describe('printDealAct', () => {
  beforeEach(() => vi.clearAllMocks());
  const templates = [{ id: 't', type: 'completion_act', isDefault: true, content: 'текст' }] as DocumentTemplate[];

  it('юрлицу — акт юрлица, физлицу — акт выполненных работ с шаблоном', () => {
    const person = { items: [], isLegalEntity: false } as unknown as Record;
    printDealAct({ ...person, isLegalEntity: true }, { settings: undefined, templates });
    expect(printLegalAct).toHaveBeenCalledOnce();
    expect(printCompletionAct).not.toHaveBeenCalled();
    printDealAct(person, { settings: undefined, templates });
    expect(printCompletionAct).toHaveBeenCalledWith(person, undefined, 'текст');
  });
});
