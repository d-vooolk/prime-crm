import React from 'react';
import { App, Button, Dropdown, Modal, Tag } from 'antd';
import type { MenuProps } from 'antd';
import dayjs from 'dayjs';
import { DeleteOutlined, EditOutlined, MoreOutlined, StopOutlined, UndoOutlined, UnlockOutlined } from '@ant-design/icons';
import { Serviceman } from '@/types';
import { ServicemanBadge } from '@/components/ServicemanBadge';
import { MessengerLinks } from '@/components/MessengerLinks';
import { WarrantyStats } from '@/components/WarrantyStats';
import { useAuthStore } from '@/store/authStore';
import { formatPrice } from '@/utils/formatters';
import { hasStaffAndCash, isEmployee, UNDISMISSABLE_ROLE } from '@/utils/roles';
import { birthdayInfo, formatPhoneMask } from '../servicesPage.utils';
import styles from './ServicemanCard.module.scss';

interface Props {
  serviceman: Serviceman | null;
  /** Может ли текущий пользователь менять этого сотрудника — без этого меню «⋯» нет */
  canEdit: boolean;
  onClose: () => void;
  onEdit: (row: Serviceman) => void;
  onDismiss: (id: string) => Promise<void>;
  onRestore: (id: string) => Promise<void>;
  onUnlockLogin: (id: string) => Promise<void>;
  onDelete: (id: string) => Promise<void>;
}

const Section: React.FC<{ title: string; children: React.ReactNode }> = ({ title, children }) => (
  <section className={styles.section}>
    <h3 className={styles.sectionTitle}>{title}</h3>
    <div className={styles.rows}>{children}</div>
  </section>
);

const Row: React.FC<{ label: string; children: React.ReactNode }> = ({ label, children }) => (
  <div className={styles.row}>
    <span className={styles.label}>{label}</span>
    <span className={styles.value}>{children}</span>
  </div>
);

const yesNo = (v: boolean | null | undefined) => (v ? 'да' : <span className={styles.muted}>нет</span>);

/**
 * Карточка сотрудника, как карточка клиента в vdf.by: просмотр, а действия (изменить, уволить,
 * восстановить, удалить) — только через меню «⋯» и с подтверждением, чтобы не нажать случайно
 */
export const ServicemanCard: React.FC<Props> = ({
  serviceman: s, canEdit, onClose, onEdit, onDismiss, onRestore, onUnlockLogin, onDelete,
}) => {
  const { modal } = App.useApp();
  const user = useAuthStore(st => st.user);
  if (!s) return null;

  const protectedRole = s.role === UNDISMISSABLE_ROLE;
  // Сотрудник видит только свои гарантии; в облегчённом режиме их нет
  const showWarranties = !!s.isPerformer && hasStaffAndCash(user) && (!isEmployee(user) || user?.name === s.name);
  const bd = birthdayInfo(s.birthday);
  const lockedUntil = s.loginLockedUntil && dayjs(s.loginLockedUntil).isAfter(dayjs()) ? dayjs(s.loginLockedUntil) : null;

  const items: MenuProps['items'] = [
    { key: 'edit', icon: <EditOutlined />, label: 'Редактировать', onClick: () => onEdit(s) },
    !!lockedUntil && { key: 'unlock', icon: <UnlockOutlined />, label: 'Разблокировать вход', onClick: () => void onUnlockLogin(s.id) },
    s.isDismissed
      ? {
        key: 'restore',
        icon: <UndoOutlined />,
        label: 'Восстановить',
        onClick: () => modal.confirm({
          title: `Восстановить сотрудника «${s.name}»?`,
          content: 'Вернётся в активный список со всей историей по зарплате',
          okText: 'Восстановить',
          cancelText: 'Отмена',
          onOk: () => onRestore(s.id),
        }),
      }
      : !protectedRole && {
        key: 'dismiss',
        icon: <StopOutlined />,
        label: 'Уволить',
        danger: true,
        onClick: () => modal.confirm({
          title: `Уволить сотрудника «${s.name}»?`,
          content: 'Сотрудник перейдёт в список уволенных и больше не сможет войти. История по зарплате сохранится',
          okText: 'Уволить',
          okButtonProps: { danger: true },
          cancelText: 'Отмена',
          onOk: () => onDismiss(s.id),
        }),
      },
    !protectedRole && {
      key: 'delete',
      icon: <DeleteOutlined />,
      label: 'Удалить',
      danger: true,
      onClick: () => modal.confirm({
        title: `Удалить сотрудника «${s.name}»?`,
        content: 'Удалить можно только сотрудника без истории записей и зарплаты. Остальных — увольнять',
        okText: 'Удалить',
        okButtonProps: { danger: true },
        cancelText: 'Отмена',
        onOk: () => onDelete(s.id),
      }),
    },
  ].filter(Boolean) as MenuProps['items'];

  return (
    <Modal open title={s.name} onCancel={onClose} footer={null} width={520} destroyOnHidden>
      <div className={styles.head}>
        <div className={styles.tags}>
          <ServicemanBadge badge={s.badge} />
          {s.role && <Tag className={styles.tag}>{s.role}</Tag>}
          {s.isDismissed && <Tag color="red" className={styles.tag}>Уволен</Tag>}
        </div>
        {canEdit && (
          <Dropdown trigger={['click']} placement="bottomRight" menu={{ items }}>
            <Button icon={<MoreOutlined />} aria-label="Действия" />
          </Dropdown>
        )}
      </div>

      <div className={styles.sections}>
        <Section title="Вход">
          <Row label="Телефон">
            {s.phone ? (
              <span className={styles.phone}>
                <a href={`tel:+${s.phone}`}>{formatPhoneMask(s.phone)}</a>
                <MessengerLinks phone={s.phone} />
              </span>
            ) : (
              <span className={styles.danger}>не указан — войти не может</span>
            )}
          </Row>
          {lockedUntil && (
            <Row label="Блокировка">
              <span className={styles.danger}>до {lockedUntil.format('DD.MM HH:mm')} — трижды введён неверный код</span>
            </Row>
          )}
        </Section>

        <Section title="Работа">
          <Row label="Должность">{s.position || <span className={styles.muted}>—</span>}</Row>
          <Row label="Роль">{s.role || <span className={styles.muted}>без доступа</span>}</Row>
          <Row label="Исполнитель работ">{yesNo(s.isPerformer)}</Row>
          <Row label="Мастер приёмщик">{yesNo(s.isReceptionist)}</Row>
          {s.isPerformer && <Row label="В дашборде">{yesNo(s.showInDashboard !== false)}</Row>}
          <Row label="В зарплатном фонде">{yesNo(s.inSalaryFund !== false)}</Row>
        </Section>

        <Section title="Зарплата">
          <Row label="Оклад">{(s.baseSalary ?? 0) > 0 ? formatPrice(s.baseSalary!) : <span className={styles.muted}>—</span>}</Row>
          <Row label="% прибыли">{s.profitPercent > 0 ? `${s.profitPercent}%` : <span className={styles.muted}>—</span>}</Row>
        </Section>

        {showWarranties && <WarrantyStats servicemanName={s.name} />}

        <Section title="Личное">
          <Row label="День рождения">
            {bd
              ? <span className={bd.isToday ? styles.today : undefined}>{bd.text}{bd.isToday && ' — сегодня!'}</span>
              : <span className={styles.muted}>—</span>}
          </Row>
        </Section>
      </div>
    </Modal>
  );
};
