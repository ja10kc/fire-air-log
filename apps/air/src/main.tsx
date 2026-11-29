import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { requestPersistentStorage } from '@fal/shared';
import App from './App';
import InstallHint from './components/InstallHint';
import './styles.css';

requestPersistentStorage();

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <InstallHint />
    <App />
  </StrictMode>,
);
