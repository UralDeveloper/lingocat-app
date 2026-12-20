import { createRoot } from 'react-dom/client';
import { initTelegram } from './tg';
import { App } from './App';
import './styles.css';

// Пользовательское приложение; админка — отдельная страница (admin.html) со своим бандлом
initTelegram();
createRoot(document.getElementById('root')!).render(<App />);
