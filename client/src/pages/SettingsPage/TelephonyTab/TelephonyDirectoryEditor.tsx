import React, { useState } from 'react';
import { Button, Card, Empty, Input, Select } from 'antd';
import { useQueryClient } from '@tanstack/react-query';
import { TelephonyDirectory, telephonyApi } from '@/api/telephony.api';
import { useClientSources } from '@/hooks/useReferenceData';
import { telephonyKeys } from '@/hooks/useTelephony';
import { useNotify } from '@/hooks/useNotify';
import { formatCallPhone } from '@/utils/calls';
import styles from './TelephonyTab.module.scss';

/** Чей логин в АТС и что означает каждый номер. Списки пришли из самой АТС */
export const TelephonyDirectoryEditor: React.FC<{ directory: TelephonyDirectory }> = ({ directory }) => {
  const [staff, setStaff] = useState(directory.staff);
  const [numbers, setNumbers] = useState(directory.numbers);
  const [saving, setSaving] = useState(false);
  const { data: sources = [] } = useClientSources();
  const notify = useNotify();
  const qc = useQueryClient();

  const patchNumber = (telnum: string, patch: Partial<TelephonyDirectory['numbers'][number]>) =>
    setNumbers(list => list.map(n => (n.telnum === telnum ? { ...n, ...patch } : n)));

  const save = async () => {
    setSaving(true);
    try {
      await telephonyApi.saveDirectory({ staff, numbers });
      notify.toast.success('Сохранено');
      await qc.invalidateQueries({ queryKey: telephonyKeys.myLine });
    } catch (e) {
      notify.error(e, 'Не удалось сохранить');
    } finally {
      setSaving(false);
    }
  };

  return (
    <Card title="Сотрудники и номера" extra={<Button type="primary" loading={saving} onClick={save}>Сохранить</Button>}>
      <div className={styles.label}>Логины сотрудников</div>
      <div className={styles.hint}>На чей телефон АТС звонит по кнопке «Позвонить» и кто принял звонок. Один логин можно дать нескольким</div>
      {staff.map(s => (
        <div key={s.id} className={styles.row}>
          <span>{s.name}</span>
          <Select
            className={styles.select}
            allowClear showSearch optionFilterProp="label" placeholder="Нет логина"
            value={s.pbxLogin}
            onChange={v => setStaff(list => list.map(x => (x.id === s.id ? { ...x, pbxLogin: v ?? null } : x)))}
            options={directory.users.map(u => ({ value: u.login, label: [u.name, u.ext].filter(Boolean).join(' · ') }))}
          />
        </div>
      ))}

      <div className={styles.block}>
        <div className={styles.label}>Номера</div>
        <div className={styles.hint}>
          Источник сам подставится в запись, созданную из звонка. «Нерабочие дни» — маршрут, по которому номер работает
          в дни, закрытые в «Согласовании»; маршрут создаётся в кабинете МТС
        </div>
        {numbers.length === 0 && <Empty description="В АТС нет номеров" />}
        {numbers.map(n => (
          <div key={n.telnum} className={styles.number}>
            <span>{formatCallPhone(n.telnum)}</span>
            <Input placeholder="Название" maxLength={100} value={n.name} onChange={e => patchNumber(n.telnum, { name: e.target.value })} />
            <Select
              allowClear placeholder="Источник клиента" value={n.clientSourceId}
              onChange={v => patchNumber(n.telnum, { clientSourceId: v ?? null })}
              options={sources.map(s => ({ value: s.id, label: s.name }))}
            />
            <Select
              allowClear placeholder={n.routes.length ? 'Нерабочие дни: не менять' : 'Нет доп. маршрутов'}
              disabled={!n.routes.length && !n.closedDayRouteId} value={n.closedDayRouteId}
              onChange={v => patchNumber(n.telnum, { closedDayRouteId: v ?? null })}
              options={n.routes.map(r => ({ value: r.id, label: r.name }))}
            />
          </div>
        ))}
      </div>
    </Card>
  );
};
