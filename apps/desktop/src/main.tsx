import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { PlannerApp } from '@poe2/planner';
import { browserDevPlatform } from './browserDevPlatform';
import { createTauriPlatform, isTauriRuntime } from './tauriPlatform';
import './styles.css';

const rootElement = document.getElementById('root');
if (!rootElement) {
  throw new Error('Root element #root not found in document');
}

const platform = isTauriRuntime() ? createTauriPlatform() : browserDevPlatform;

createRoot(rootElement).render(
  <StrictMode>
    <PlannerApp platform={platform} />
  </StrictMode>,
);
