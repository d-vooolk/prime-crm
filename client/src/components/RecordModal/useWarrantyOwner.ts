import { useEffect, useRef } from 'react';
import { useQuery } from '@tanstack/react-query';
import { clientsApi } from '@/api/clients.api';
import { useAllServicemen, useClientSources } from '@/hooks/useReferenceData';
import type { RecordFormData } from './types';
import { isWarrantyVisit, lastCarServiceman, withWarrantyOwner } from './warrantyOwner';

/** Новая запись по гарантии: сотрудником сразу становится тот, кто делал эту машину в прошлый раз */
export function useWarrantyOwner(
  data: RecordFormData,
  update: (fn: (prev: RecordFormData) => RecordFormData) => void,
  enabled: boolean,
) {
  const { data: servicemen } = useAllServicemen();
  const { data: sources } = useClientSources();
  const filled = useRef<string | null>(null);

  const { clientId, carId } = data;
  const warranty = isWarrantyVisit(data.services, sources?.find(s => s.id === data.clientSourceId)?.name);
  const active = enabled && warranty && !!clientId && !!carId;
  const { data: client } = useQuery({
    queryKey: ['clientHistory', clientId],
    queryFn: () => clientsApi.getById(clientId!),
    enabled: active,
    // Прошлую запись могли закрыть только что
    staleTime: 0,
    meta: { errorTitle: 'Не удалось узнать, кто делал авто в прошлый раз' },
  });

  const name = active && client && servicemen ? lastCarServiceman(client.records, carId) : null;
  const available = !!servicemen?.some(s => s.name === name && s.isPerformer && !s.isDismissed);
  // Добавили ещё одну гарантийную услугу — подставить и в неё
  const warrantyRows = data.services.filter(s => s.isWarranty).map(s => s.key).join();

  useEffect(() => {
    const prev = filled.current;
    if (!enabled || (!name && !prev)) return;
    filled.current = name;
    update(form => withWarrantyOwner(form, prev, name ? { name, available } : null));
  }, [enabled, name, available, warrantyRows]); // eslint-disable-line react-hooks/exhaustive-deps
}
