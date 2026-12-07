import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { requestPersistentStorage } from '@fal/shared';
import 'leaflet/dist/leaflet.css';
import App from './App';
import ViewerApp from './ViewerApp';
import './styles.css';

requestPersistentStorage();

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    {import.meta.env.VITE_VIEWER === '1' ? <ViewerApp /> : <App />}
  </StrictMode>,
);
