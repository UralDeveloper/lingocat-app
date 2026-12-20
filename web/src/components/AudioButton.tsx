import { useRef } from 'react';
import { assetUrl } from '../api';

// Воспроизведение только по нажатию; без audio_url — речь браузера (en-US)
export function AudioButton({ url, text, label = '🔊' }: { url?: string | null; text: string; label?: string }) {
  const ref = useRef<HTMLAudioElement | null>(null);
  const play = () => {
    if (url) {
      ref.current?.pause();
      ref.current = new Audio(assetUrl(url));
      ref.current.play().catch(() => speak(text));
    } else speak(text);
  };
  return <button className="ghost" type="button" onClick={play} aria-label="Прослушать">{label}</button>;
}

function speak(text: string) {
  if (!('speechSynthesis' in window)) return;
  speechSynthesis.cancel();
  const u = new SpeechSynthesisUtterance(text);
  u.lang = 'en-US';
  speechSynthesis.speak(u);
}
