import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { configureApp } from '@app/web';
import '@app/web/src/styles.css';
import { App } from './App.tsx';

configureApp('customer');
createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
