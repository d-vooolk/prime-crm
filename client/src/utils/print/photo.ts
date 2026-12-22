import { printBlocked } from './blocked';
import { escapeHtml } from './shared';

/**
 * Печать одного фото на весь лист. Печать — когда фото загрузилось:
 * у общего окна печати пауза 500 мс, большое фото за неё не успевает.
 */
export function printPhoto(url: string, title = 'Фото'): void {
  const win = window.open('', '_blank');
  if (!win) {
    printBlocked(() => printPhoto(url, title));
    return;
  }
  const src = new URL(url, window.location.href).href;
  win.document.write(`<!DOCTYPE html>
<html lang="ru"><head><meta charset="utf-8"><title>${escapeHtml(title)}</title>
<style>
  @page { margin: 10mm; }
  html, body { margin: 0; height: 100%; }
  body { display: flex; align-items: center; justify-content: center; }
  img { max-width: 100%; max-height: 100vh; object-fit: contain; }
</style></head>
<body><img src="${escapeHtml(src)}" alt="" onload="setTimeout(function(){window.print();window.close();},100)" onerror="window.close()"></body></html>`);
  win.document.close();
  win.focus();
}
