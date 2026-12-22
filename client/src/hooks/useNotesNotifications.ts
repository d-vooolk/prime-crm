import {useEffect, useRef} from 'react';
import dayjs from 'dayjs';
import {notesApi} from '@/api/notes.api';
import {Note} from '@/types';
import {isPushEnabledHere} from '@/pwa';
import {noteMatchesDay} from '@/utils/noteRepeat';

function getNotificationKey(note: Note): string {
  const today = dayjs().format('YYYY-MM-DD');
  if (!note.repeat) return `note-${note.id}`;
  if (note.repeat === 'DAILY') return `note-${note.id}-${today}`;
  if (note.repeat === 'WEEKLY') return `note-${note.id}-w${dayjs().day()}-${today.slice(0, 7)}`;
  if (note.repeat === 'MONTHLY') return `note-${note.id}-m${dayjs().date()}-${today.slice(0, 7)}`;
  return `note-${note.id}`;
}

function wasNotified(key: string): boolean {
  try {
    const raw = sessionStorage.getItem('prime-crm-notified') || '{}';
    return JSON.parse(raw)[key] === true;
  } catch { return false; }
}

function markNotified(key: string): void {
  try {
    const raw = sessionStorage.getItem('prime-crm-notified') || '{}';
    const map = JSON.parse(raw);
    map[key] = true;
    sessionStorage.setItem('prime-crm-notified', JSON.stringify(map));
  } catch {
    // Намеренно молча: sessionStorage недоступен (приватный режим) — максимум повторное уведомление
  }
}

function shouldFireNow(note: Note): boolean {
  if (!note.date) return false;
  const now = dayjs();
  const noteDate = dayjs(note.date);

  if (!noteMatchesDay(noteDate, note.repeat ?? null, now)) return false;
  if (!note.allDay && !note.time) return false;
  const [h, m] = note.allDay ? [9, 0] : note.time!.split(':').map(Number);
  const target = now.hour(h).minute(m).second(0);
  return Math.abs(now.diff(target, 'minute')) <= 1;
}

export function useNotesNotifications(enabled: boolean) {
  const notesRef = useRef<Note[]>([]);

  useEffect(() => {
    if (!enabled) return;
    if ('Notification' in window && Notification.permission === 'default') {
      // Намеренно молча: отказ в разрешении — выбор пользователя, напоминания просто не придут
      Notification.requestPermission().catch(() => {});
    }

    const fetchNotes = async () => {
      try {
        notesRef.current = await notesApi.getAll(undefined, false);
      } catch {
        // Намеренно молча: фоновый опрос раз в 5 минут, ошибку увидят на странице заметок
      }
    };

    fetchNotes();
    const fetchInterval = setInterval(fetchNotes, 5 * 60 * 1000);

    const checkInterval = setInterval(() => {
      if (!('Notification' in window) || Notification.permission !== 'granted') return;
      // На устройстве включены пуши — напоминание пришлёт сервер, даже при закрытой CRM
      if (isPushEnabledHere()) return;
      for (const note of notesRef.current) {
        if (note.isDone) continue;
        if (!shouldFireNow(note)) continue;
        const key = getNotificationKey(note);
        if (wasNotified(key)) continue;
        markNotified(key);
        try {
          const projectEmoji = { CRM: '🔵', PRIME: '🟡', VDF: '🔴' }[note.project] || '';
          new Notification(`${projectEmoji} Напоминание`, {
            body: note.text,
            icon: '/icons/icon-192.png',
          });
        } catch {
          // Намеренно молча: часть браузеров (iOS Safari) не умеет new Notification вне service worker
        }
      }
    }, 60 * 1000);

    return () => {
      clearInterval(fetchInterval);
      clearInterval(checkInterval);
    };
  }, [enabled]);
}

