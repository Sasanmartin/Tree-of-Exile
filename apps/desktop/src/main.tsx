import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { decodePob2Build } from '@poe2/pob2';
import { PlannerApp, useBuildStore } from '@poe2/planner';
import {
  browserDevPlatform,
  extractBuildCodeFromHash,
} from './browserDevPlatform';
import { createTauriPlatform, isTauriRuntime } from './tauriPlatform';
import './styles.css';

const rootElement = document.getElementById('root');
if (!rootElement) {
  throw new Error('Root element #root not found in document');
}

if (typeof window !== 'undefined' && window.location.hash) {
  const sharedCode = extractBuildCodeFromHash(window.location.hash);
  if (sharedCode) {
    try {
      const decoded = decodePob2Build(sharedCode);
      useBuildStore.getState().setBuild(decoded, 'shared-link');
      useBuildStore.temporal.getState().clear();
    } catch {
      // Ignore malformed URL hash build codes cleanly on startup
    }
  }
}

const platform = isTauriRuntime() ? createTauriPlatform() : browserDevPlatform;

createRoot(rootElement).render(
  <StrictMode>
    <PlannerApp platform={platform} />
  </StrictMode>,
);
