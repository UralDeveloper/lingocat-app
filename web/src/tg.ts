import { useEffect } from 'react';

// Минимальные типы window.Telegram.WebApp
interface Btn { show(): void; hide(): void; setText(t: string): void; onClick(f: () => void): void; offClick(f: () => void): void; enable(): void; disable(): void }
export interface WebApp {
  initData: string;
  themeParams: Record<string, string>;
  colorScheme: 'light' | 'dark';
  ready(): void; expand(): void;
  onEvent(e: string, f: () => void): void;
  openInvoice(url: string, cb?: (status: 'paid' | 'cancelled' | 'failed' | 'pending') => void): void;
  MainButton: Btn; BackButton: Btn;
  HapticFeedback?: { notificationOccurred(t: 'success' | 'error'): void };
}

export const tg: WebApp | undefined = (window as any).Telegram?.WebApp;
export const inTelegram = !!tg?.initData;

const MAP: Record<string, string> = {
  '--bg': 'bg_color', '--text': 'text_color', '--hint': 'hint_color', '--link': 'link_color',
  '--btn': 'button_color', '--btn-text': 'button_text_color', '--card': 'secondary_bg_color',
};

export function applyTheme() {
  const root = document.documentElement.style;
  for (const [v, k] of Object.entries(MAP)) {
    const val = tg?.themeParams?.[k];
    if (val) root.setProperty(v, val);
  }
}

export function initTelegram() {
  if (!tg) return;
  tg.ready();
  tg.expand();
  applyTheme();
  tg.onEvent('themeChanged', applyTheme);
}

export function useBackButton(onBack: (() => void) | null) {
  useEffect(() => {
    if (!tg || !onBack) return;
    tg.BackButton.show();
    tg.BackButton.onClick(onBack);
    return () => { tg.BackButton.offClick(onBack); tg.BackButton.hide(); };
  }, [onBack]);
}

// Главная кнопка Telegram; вне Telegram вернёт false — рисуем свою кнопку
export function useMainButton(text: string | null, onClick: () => void, enabled = true): boolean {
  useEffect(() => {
    if (!inTelegram || !tg || text === null) return;
    tg.MainButton.setText(text);
    enabled ? tg.MainButton.enable() : tg.MainButton.disable();
    tg.MainButton.show();
    tg.MainButton.onClick(onClick);
    return () => { tg.MainButton.offClick(onClick); tg.MainButton.hide(); };
  }, [text, onClick, enabled]);
  return inTelegram;
}
