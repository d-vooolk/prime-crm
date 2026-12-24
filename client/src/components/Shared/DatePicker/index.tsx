import React from 'react';
import { DatePicker as AntDatePicker, TimePicker as AntTimePicker } from 'antd';
import type { DatePickerProps, TimePickerProps } from 'antd';
import type { RangePickerProps } from 'antd/es/date-picker';

/**
 * Выбор даты и времени для всего приложения — вместо DatePicker и TimePicker из antd.
 * На сенсорном экране поле только открывает календарь: клавиатура закрывала бы его.
 * С мышью дату по-прежнему можно ввести с клавиатуры.
 */
const isTouch = () => window.matchMedia('(pointer: coarse)').matches;

const RangePicker: React.FC<RangePickerProps> = props => <AntDatePicker.RangePicker inputReadOnly={isTouch()} {...props} />;

const BaseDatePicker: React.FC<DatePickerProps> = props => <AntDatePicker inputReadOnly={isTouch()} {...props} />;

export const DatePicker = Object.assign(BaseDatePicker, { RangePicker });

export const TimePicker: React.FC<TimePickerProps> = props => <AntTimePicker inputReadOnly={isTouch()} {...props} />;
