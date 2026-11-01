import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App, themeToCssVariables } from '../ui/index';
import { createEditor } from '../runtime';
import { createBrowserTimerPort } from '../adapters/browser-timers';
import { createBrowserFilePort } from '../adapters/browser-files';
import { decodeProject, encodeProject } from '../adapters/project-json';
import { exportMidi, importMidi } from '../adapters/smf';
import { createWebAudioPort } from '../adapters/web-audio';
import { createBrowserSettingsPort } from '../adapters/browser-settings';
import { resolveConfig } from '../application/config';
import {
  createDefaultAudioConfig,
  createDefaultAppConfig,
  createDefaultProject,
  createDefaultInteractionConfig,
  createDefaultSession,
  createDefaultTheme,
  createDefaultViewConfig,
  DEFAULT_MIDI_REFERENCE,
  DEFAULT_METER_DENOMINATORS,
} from './defaults';
import './styles.css';

const rootElement = document.getElementById('root');

if (rootElement === null) {
  throw new Error('ルート要素が見つかりません。');
}
const root = createRoot(rootElement);

const theme = createDefaultTheme();
const themeVariables = themeToCssVariables(theme);
for (const [name, value] of Object.entries(themeVariables)) {
  document.documentElement.style.setProperty(name, value);
}

async function startApplication(): Promise<void> {
  const settings = createBrowserSettingsPort();
  const defaultConfig = createDefaultAppConfig();
  const initialNotices: string[] = [];
  let storedConfig: unknown = undefined;
  try {
    const loaded = await settings.read();
    if (loaded.ok) storedConfig = loaded.value;
    else initialNotices.push(loaded.error.message);
  } catch {
    initialNotices.push('設定を読み込めませんでした。既定値で起動します。');
  }
  const resolution = resolveConfig(defaultConfig, storedConfig);
  const config = resolution.config;
  initialNotices.push(
    ...resolution.diagnostics.map(({ path, message }) =>
      path.length === 0 ? message : `${path}: ${message}`,
    ),
  );

  const project = createDefaultProject();
  const session = Object.freeze({
    ...createDefaultSession(project),
    ...config.preferences,
  });
  const view = createDefaultViewConfig();
  const interaction = Object.freeze({
    ...createDefaultInteractionConfig(),
    keymap: config.keymap,
  });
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
      config,
      initialNotices: Object.freeze(initialNotices),
    },
    {
      nextNoteId: () => crypto.randomUUID(),
      nextTrackId: () => crypto.randomUUID(),
      nextRunId: () => crypto.randomUUID(),
      audio: createWebAudioPort(audio),
      timers: createBrowserTimerPort(),
      files: createBrowserFilePort(),
      decodeMidi: importMidi,
      encodeMidi: exportMidi,
      decodeProject,
      encodeProject,
      config: settings,
    },
  );

  root.render(
    <StrictMode>
      <App
        controller={controller}
        keymap={config.keymap}
        viewConfig={view}
        dragThresholdPx={interaction.dragThresholdPx}
        notePaletteLength={theme.notePalette.length}
        meterDenominators={DEFAULT_METER_DENOMINATORS}
      />
    </StrictMode>,
  );
}

void startApplication();
