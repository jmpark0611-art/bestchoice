import '@fontsource/black-han-sans/400.css';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter } from 'react-router-dom';
import { App } from './App';
import { guestDeletionActions, guestDeletionEnabled } from './lib/guestDeletion';
import './styles.css';

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <BrowserRouter>
      <App guestDeletion={guestDeletionEnabled() ? guestDeletionActions() : undefined} />
    </BrowserRouter>
  </StrictMode>,
);

