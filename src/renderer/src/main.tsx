import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import './fonts';
import './styles/app.css';
import { applyUiLang, initialUiLang } from './i18n';
import { App } from './App';

applyUiLang(initialUiLang());

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
