import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from '../ui/index';

const rootElement = document.getElementById('root');

if (rootElement === null) {
  throw new Error('ルート要素が見つかりません。');
}

createRoot(rootElement).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
