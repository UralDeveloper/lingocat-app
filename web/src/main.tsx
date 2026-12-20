import { createRoot } from 'react-dom/client';
import { initTelegram } from './tg';
import { App } from './App';
import './styles.css';

initTelegram();
createRoot(document.getElementById('root')!).render(<App />);
