import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App, themeToCssVariables } from '../ui/index';
import {
  createDefaultProject,
  createDefaultSession,
  createDefaultTheme,
  createDefaultViewConfig,
  DEFAULT_MIDI_REFERENCE,
} from './defaults';
import './styles.css';

const rootElement = document.getElementById('root');

if (rootElement === null) {
  throw new Error('ルート要素が見つかりません。');
}

const themeVariables = themeToCssVariables(createDefaultTheme());
for (const [name, value] of Object.entries(themeVariables)) {
  document.documentElement.style.setProperty(name, value);
}

const project = createDefaultProject();
const session = createDefaultSession(project);

createRoot(rootElement).render(
  <StrictMode>
    <App
      project={project}
      session={session}
      view={createDefaultViewConfig()}
      midiReference={DEFAULT_MIDI_REFERENCE}
    />
  </StrictMode>,
);
