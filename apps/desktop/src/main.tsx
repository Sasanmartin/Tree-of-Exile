import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { PlannerApp } from '@poe2/planner';
import { browserDevPlatform } from './browserDevPlatform';
import './styles.css';

const rootElement = document.getElementById('root');
if (!rootElement) {
  throw new Error('Root element #root not found in document');
}

createRoot(rootElement).render(
  <StrictMode>
    <PlannerApp platform={browserDevPlatform} />
  </StrictMode>,
);
