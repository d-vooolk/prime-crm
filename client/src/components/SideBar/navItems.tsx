import React from 'react';
import {
  CalendarOutlined,
  DashboardOutlined,
  BookOutlined,
  SettingOutlined,
  AccountBookOutlined,
  FileTextOutlined,
  MailOutlined,
  InboxOutlined,
  CheckSquareOutlined,
  ContactsOutlined,
  ScheduleOutlined,
  InstagramOutlined,
  RobotOutlined,
} from '@ant-design/icons';

export interface NavItem {
  path: string;
  label: string;
  icon: React.ReactNode;
}

/**
 * Разделы меню в порядке показа. На компьютере — все доступные в боковом меню, на телефоне —
 * до пяти в нижней панели (свой набор в настройках, utils/bottomNav.ts), остальные — в «Ещё»
 */
export const NAV_ITEMS: NavItem[] = [
  { path: '/schedule', label: 'Расписание', icon: <CalendarOutlined /> },
  { path: '/leads', label: 'Заявки', icon: <InboxOutlined /> },
  { path: '/bookings', label: 'Согласование', icon: <ScheduleOutlined /> },
  { path: '/direct', label: 'Директ', icon: <InstagramOutlined /> },
  { path: '/ai', label: 'Нейросеть', icon: <RobotOutlined /> },
  { path: '/dashboard', label: 'Дашборд', icon: <DashboardOutlined /> },
  { path: '/wiki', label: 'Wiki', icon: <BookOutlined /> },
  { path: '/accounting', label: 'Бухгалтерия', icon: <AccountBookOutlined /> },
  { path: '/notes', label: 'Заметки', icon: <FileTextOutlined /> },
  { path: '/tasks', label: 'Задания', icon: <CheckSquareOutlined /> },
  { path: '/contacts', label: 'Контакты', icon: <ContactsOutlined /> },
  { path: '/mail', label: 'Почта', icon: <MailOutlined /> },
  { path: '/settings', label: 'Настройки', icon: <SettingOutlined /> },
];
