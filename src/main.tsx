import './i18n';
import './styles/global.css';
import React, { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import App from './App';
import { applyBrandColors } from './config';
import { listenForInstallPrompt } from './lib/install';
import { applyTheme } from './lib/theme';

applyBrandColors();
applyTheme();
listenForInstallPrompt();

createRoot(document.getElementById('root') as HTMLElement).render(
  <StrictMode>
    <App />
  </StrictMode>
);
