import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App, themeToCssVariables } from '../ui/index';
import { createEditor } from '../runtime';
import { createBrowserTimerPort } from '../adapters/browser-timers';
import { createBrowserFilePort } from '../adapters/browser-files';
import { decodeProject, encodeProject } from '../adapters/project-json';
import { exportMidi, importMidi } from '../adapters/smf';
import { createWebAudioPort } from '../adapters/web-audio';
import {
  createDefaultAudioConfig,
  createDefaultProject,
  createDefaultInteractionConfig,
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

const theme = createDefaultTheme();
const themeVariables = themeToCssVariables(theme);
for (const [name, value] of Object.entries(themeVariables)) {
  document.documentElement.style.setProperty(name, value);
}

const project = createDefaultProject();
const session = createDefaultSession(project);
const view = createDefaultViewConfig();
const interaction = createDefaultInteractionConfig();
const audio = createDefaultAudioConfig();
const controller = createEditor(
  {
    project,
    createNewProject: createDefaultProject,
    session,
    view,
    interaction,
    audio,
    midiReference: DEFAULT_MIDI_REFERENCE,
    size: { width: 0, height: 0 },
  },
  {
    nextNoteId: () => crypto.randomUUID(),
    nextRunId: () => crypto.randomUUID(),
    audio: createWebAudioPort(audio),
    timers: createBrowserTimerPort(),
    files: createBrowserFilePort(),
    decodeMidi: importMidi,
    encodeMidi: exportMidi,
    decodeProject,
    encodeProject,
  },
);

createRoot(rootElement).render(
  <StrictMode>
    <App
      controller={controller}
      keymap={interaction.keymap}
      viewConfig={view}
      notePaletteLength={theme.notePalette.length}
    />
  </StrictMode>,
);
