import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from '../ui/index';
import { createEditor } from '../runtime';
import { createBrowserTimerPort } from '../adapters/browser-timers';
import { createBrowserFilePort } from '../adapters/browser-files';
import { decodeProject, encodeProject } from '../adapters/project-json';
import { exportMidi, importMidi } from '../adapters/smf';
import { createWebAudioPort } from '../adapters/web-audio';
import { createSoundFontPort } from '../adapters/soundfont';
import {
  createWebMidiInputPort,
  createWebMidiOutputPort,
} from '../adapters/web-midi';
import { createBrowserSettingsPort } from '../adapters/browser-settings';
import { createBrowserAutosavePort } from '../adapters/browser-autosave';
import { resolveAppearance, resolveConfig } from '../application/config';
import type { AutosaveRecord } from '../ports';
import { startupConfigNotices } from './startup-notices';
import {
  createDefaultAudioConfig,
  createDefaultAppConfig,
  createDefaultProject,
  createDefaultInteractionConfig,
  createDefaultSession,
  createThemePresets,
  createDefaultTimelineDefaults,
  createDefaultViewConfig,
  DEFAULT_MIDI_REFERENCE,
  DEFAULT_PITCH_SYSTEM_DEFINITION,
  DEFAULT_PITCH_CLASS_PRESET,
  DEFAULT_PITCH_CLASS_PRESET_PARAMS,
  DEFAULT_APPEARANCE_UI_RANGES,
  createAppearanceProfiles,
  DEFAULT_AUTOSAVE_DELAY_MS,
  DEFAULT_WHEEL_LINE_PX,
  createDefaultKeymap,
  createDefaultMousePreferences,
  createDefaultClickLengthVariants,
  createDefaultLayoutPreferences,
  DEFAULT_TONNETZ_SHAPE,
  DEFAULT_TONNETZ_SHAPE_PRESETS,
  DEFAULT_TONNETZ_DEFORMATION,
  DEFAULT_TONNETZ_CONTROL_RANGES,
  DEFAULT_SOUNDFONT_LOAD_TIMEOUT_MS,
} from './defaults';
import './styles.css';

const rootElement = document.getElementById('root');

if (rootElement === null) {
  throw new Error('ルート要素が見つかりません。');
}
const root = createRoot(rootElement);

async function startApplication(): Promise<void> {
  const settings = createBrowserSettingsPort();
  const autosave = createBrowserAutosavePort();
  const defaultConfig = createDefaultAppConfig();
  const initialNotices: string[] = [];
  let recovered: AutosaveRecord | null = null;
  try {
    const loaded = await autosave.read();
    if (loaded.ok) recovered = loaded.value;
    else initialNotices.push(loaded.error.message);
  } catch {
    initialNotices.push('自動保存を読み込めませんでした。');
  }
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
  const themePresets = createThemePresets();
  initialNotices.push(...startupConfigNotices(resolution.diagnostics));
  if (config.sound.output === 'soundfont') {
    initialNotices.push(
      config.sound.soundFontName === null
        ? 'SoundFont を選び直してください。読み込むまでは内蔵音源で鳴らします。'
        : `SoundFont「${config.sound.soundFontName}」を選び直してください。読み込むまでは内蔵音源で鳴らします。`,
    );
  }

  const project = createDefaultProject(
    resolveAppearance(config.appearance, themePresets).theme.trackPalette,
  );
  const timelineDefaults = createDefaultTimelineDefaults();
  const session = Object.freeze({
    ...createDefaultSession(project),
    ...config.preferences,
  });
  const view = createDefaultViewConfig();
  const interaction = createDefaultInteractionConfig();
  const audio = createDefaultAudioConfig();
  const audioPort = createWebAudioPort(audio);
  const soundFontPort = createSoundFontPort(
    async () => {
      try {
        const ready = await audioPort.ensureReady();
        if (!ready.ok) return ready;
        const contextResult = audioPort.getContext();
        if (!contextResult.ok) return contextResult;
        const outputResult = audioPort.getOutput();
        if (!outputResult.ok) return outputResult;
        return {
          ok: true as const,
          value: Object.freeze({
            context: contextResult.value,
            output: outputResult.value,
          }),
        };
      } catch {
        return {
          ok: false as const,
          error: {
            code: 'AudioUnavailable' as const,
            message: '音声出力を準備できませんでした。',
          },
        };
      }
    },
    { loadTimeoutMs: DEFAULT_SOUNDFONT_LOAD_TIMEOUT_MS },
  );
  const controller = createEditor(
    {
      project,
      timelineDefaults,
      themePresets,
      createNewProject: createDefaultProject,
      session,
      view,
      interaction,
      audio,
      midiReference: DEFAULT_MIDI_REFERENCE,
      pitchSystemDefinition: DEFAULT_PITCH_SYSTEM_DEFINITION,
      size: { width: 0, height: 0 },
      config,
      initialNotices: Object.freeze(initialNotices),
      autosaveDelayMs: DEFAULT_AUTOSAVE_DELAY_MS,
      recovered,
    },
    {
      nextNoteId: () => crypto.randomUUID(),
      nextTrackId: () => crypto.randomUUID(),
      nextRunId: () => crypto.randomUUID(),
      audio: audioPort,
      timers: createBrowserTimerPort(),
      files: createBrowserFilePort(),
      decodeMidi: importMidi,
      encodeMidi: exportMidi,
      decodeProject,
      encodeProject,
      config: settings,
      autosave,
      midiInput: createWebMidiInputPort(audioPort),
      midiOutput: createWebMidiOutputPort(audioPort),
      soundFont: soundFontPort,
    },
  );

  root.render(
    <StrictMode>
      <App
        controller={controller}
        settings={{
          viewConfig: view,
          wheelLinePx: DEFAULT_WHEEL_LINE_PX,
          pitchClassPresetParams: DEFAULT_PITCH_CLASS_PRESET_PARAMS,
          defaultPitchClassPreset: DEFAULT_PITCH_CLASS_PRESET,
          appearancePresets: createAppearanceProfiles(),
          themePresets,
          appearanceUiRanges: DEFAULT_APPEARANCE_UI_RANGES,
          meterDenominators: interaction.meterDenominators,
          defaultKeymap: createDefaultKeymap(),
          defaultMouse: createDefaultMousePreferences(),
          defaultClickLengths: createDefaultClickLengthVariants(),
          defaultLayout: createDefaultLayoutPreferences(),
          defaultTonnetzShape: DEFAULT_TONNETZ_SHAPE,
          tonnetzShapePresets: DEFAULT_TONNETZ_SHAPE_PRESETS,
          defaultTonnetzDeformation: DEFAULT_TONNETZ_DEFORMATION,
          tonnetzControlRanges: DEFAULT_TONNETZ_CONTROL_RANGES,
          defaultSound: defaultConfig.sound,
        }}
      />
    </StrictMode>,
  );
}

void startApplication();
