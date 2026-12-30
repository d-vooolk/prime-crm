import React, { useEffect, useRef, useState } from 'react';
import cn from 'classnames';
import { ReloadOutlined } from '@ant-design/icons';
import { pageRequests } from '@/api/http';
import { refreshPage } from '@/utils/pullRefresh';
import { pullIntent, pullOffset, TRIGGER_PULL } from '@/utils/pullRefresh.logic';
import { hasUnsavedWork } from '@/utils/unsavedInput';
import styles from './PullToRefresh.module.scss';

interface Props {
  /** Область страницы: жест работает только внутри неё, окна и меню не задевает */
  containerRef: React.RefObject<HTMLElement | null>;
}

const NO_PULL = 'input, textarea, [contenteditable="true"], .ant-slider, [draggable="true"]';

/** Всё, что прокручивается под пальцем, уже в самом верху */
function atTop(target: Element, container: Element): boolean {
  for (let el: Element | null = target; el; el = el.parentElement) {
    if (el.scrollTop > 0) return false;
    if (el === container) return true;
  }
  return false;
}

/**
 * Потянули страницу вниз — приложение перезапускается целиком. Есть несохранённый ввод или сохранение
 * ещё в пути — вместо этого обновляются только данные страницы (utils/pullRefresh), чтобы ничего не потерять
 */
export const PullToRefresh: React.FC<Props> = ({ containerRef }) => {
  const indicatorRef = useRef<HTMLDivElement>(null);
  const [refreshing, setRefreshing] = useState(false);
  const refreshingRef = useRef(false);

  useEffect(() => {
    const container = containerRef.current;
    const indicator = indicatorRef.current;
    if (!container || !indicator) return;

    let start: { x: number; y: number } | null = null;
    let pulling = false;
    let offset = 0;

    const show = (px: number) => {
      offset = px;
      indicator.style.setProperty('--pull', `${px}px`);
      indicator.toggleAttribute('data-ready', px >= TRIGGER_PULL);
    };

    const finish = () => {
      start = null;
      pulling = false;
      indicator.removeAttribute('data-pulling');
      show(0);
    };

    const refresh = async () => {
      const unsaved = hasUnsavedWork();
      // Второй жест, пока крутится спиннер, перезапускает и при зависшем сохранении: иначе из него не выйти
      if (!unsaved && (refreshingRef.current || !pageRequests.isSaving())) {
        setRefreshing(true);
        window.location.reload();
        return;
      }
      if (refreshingRef.current) return;
      refreshingRef.current = true;
      setRefreshing(true);
      try {
        await refreshPage();
      } finally {
        refreshingRef.current = false;
        setRefreshing(false);
      }
    };

    const onStart = (e: TouchEvent) => {
      if (pulling) finish();
      const target = e.target;
      start = e.touches.length === 1 && target instanceof Element && !target.closest(NO_PULL) && atTop(target, container)
        ? { x: e.touches[0].clientX, y: e.touches[0].clientY }
        : null;
    };

    const onMove = (e: TouchEvent) => {
      if (!start) return;
      const dx = e.touches[0].clientX - start.x;
      const dy = e.touches[0].clientY - start.y;
      if (!pulling) {
        const intent = pullIntent(dx, dy);
        if (intent === 'wait') return;
        // Браузер уже начал прокрутку — жест его
        if (intent === 'other' || !e.cancelable) {
          start = null;
          return;
        }
        pulling = true;
        indicator.setAttribute('data-pulling', '');
      }
      if (e.cancelable) e.preventDefault();
      show(pullOffset(dy));
    };

    const onEnd = () => {
      const triggered = pulling && offset >= TRIGGER_PULL;
      finish();
      if (triggered) void refresh();
    };

    container.addEventListener('touchstart', onStart, { passive: true });
    container.addEventListener('touchmove', onMove, { passive: false });
    container.addEventListener('touchend', onEnd);
    container.addEventListener('touchcancel', finish);
    return () => {
      container.removeEventListener('touchstart', onStart);
      container.removeEventListener('touchmove', onMove);
      container.removeEventListener('touchend', onEnd);
      container.removeEventListener('touchcancel', finish);
    };
  }, [containerRef]);

  return (
    <div
      ref={indicatorRef}
      className={cn(styles.indicator, { [styles.refreshing]: refreshing })}
      role="status"
      aria-label={refreshing ? 'Обновляем страницу' : undefined}
    >
      <ReloadOutlined className={styles.icon} />
    </div>
  );
};
