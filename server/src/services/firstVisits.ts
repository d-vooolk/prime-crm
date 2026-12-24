import { prisma } from '../prisma/client';

/**
 * Время первой записи каждого клиента за всю историю — вместе с визитами из старой программы:
 * клиент, который раньше приезжал по ней, не новый
 */
export async function firstVisitTimes(clientIds: string[]): Promise<Map<string, number | undefined>> {
  if (!clientIds.length) return new Map();
  const rows = await prisma.record.groupBy({
    by: ['clientId'],
    where: { clientId: { in: [...new Set(clientIds)] } },
    _min: { scheduledAt: true },
  });
  return new Map(rows.map(r => [r.clientId, r._min.scheduledAt?.getTime()]));
}
