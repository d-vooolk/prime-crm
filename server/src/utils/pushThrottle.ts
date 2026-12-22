/**
 * «Не чаще раза в N» для уведомлений о сбоях: пока sms.by или нейросеть лежат, менеджеру хватит
 * одного пуша, а не по одному на каждое сообщение. В памяти: после перезапуска счёт заново
 */
export function createThrottle() {
  const last = new Map<string, number>();
  return {
    /** true — можно отправить (и время запомнено) */
    allow(key: string, everyMs: number, now = Date.now()): boolean {
      const prev = last.get(key);
      if (prev !== undefined && now - prev < everyMs) return false;
      if (last.size > 1000) last.clear();
      last.set(key, now);
      return true;
    },
  };
}
