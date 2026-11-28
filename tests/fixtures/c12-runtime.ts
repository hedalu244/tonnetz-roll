import type {
  PythagoreanMonzo,
  Note,
  NoteId,
  Project,
  Tick,
  TickDuration,
  Velocity,
} from '../../src/core/model';
import { makeAudioSeconds, ok } from '../../src/core/model';
import type { EditorController } from '../../src/application/interaction';
import type {
  AudioPort,
  AutosavePort,
  ConfigStoragePort,
  MidiInputEvent,
  MidiInputPort,
  MidiOutputPort,
  SoundFontPort,
  FilePort,
  TimerPort,
  MidiDecoder,
  ProjectEncoder,
  ProjectDecoder,
} from '../../src/ports';
import { dispatchEditorIntent, type EditorIntentInput } from './editor-intent';
import { createEditor, type EditorInitialState } from '../../src/runtime';
import {
  createDefaultInteractionConfig,
  createDefaultAudioConfig,
  createDefaultProject,
  createDefaultSession,
  createDefaultViewConfig,
  DEFAULT_MIDI_REFERENCE,
  DEFAULT_PITCH_SYSTEM_DEFINITION,
} from '../../src/composition/defaults';
import { deepFreeze } from './project';
import { NOOP_AUTOSAVE_PORT, TEST_AUTOSAVE_DELAY_MS } from './autosave';
import {
  DEFAULT_APP_CONFIG,
  DEFAULT_THEME_PRESETS,
  NOOP_CONFIG_STORAGE,
} from './settings';
import { NOOP_MIDI_INPUT_PORT, NOOP_MIDI_OUTPUT_PORT } from './midi-input';
import {
  DEFAULT_TEST_FILE_PORT,
  UNUSED_PROJECT_DECODER,
  UNUSED_PROJECT_ENCODER,
  UNUSED_MIDI_ENCODER,
} from './project-file';
import { timelineDefaults } from './timeline';

function idleAudioPort(): AudioPort {
  const initialTime = makeAudioSeconds(0);
  if (!initialTime.ok) throw new Error('zero is a valid audio time');
  return {
    ensureReady: async () => ok(undefined),
    now: () => initialTime.value,
    schedule: () => ok(undefined),
    cancelRun: () => undefined,
    cancelVoices: () => undefined,
    stopAll: () => undefined,
    dispose: () => undefined,
  };
}

const IDLE_TIMERS: TimerPort = Object.freeze({
  every: () => () => undefined,
  after: () => () => undefined,
  onFrame: () => () => undefined,
});

const SIZE = Object.freeze({ width: 1100, height: 640 });

export class FakeMidiInputPort implements MidiInputPort {
  readonly listeners = new Set<(event: MidiInputEvent) => void>();
  time = 0;

  async listDevices() {
    return ok(
      Object.freeze([Object.freeze({ id: 'device-a', name: 'Keyboard A' })]),
    );
  }

  async connect() {
    return ok(undefined);
  }

  audioNow() {
    const current = makeAudioSeconds(this.time);
    if (!current.ok) throw new Error('fake MIDI audio clock is valid');
    return current.value;
  }

  subscribe(listener: (event: MidiInputEvent) => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  disconnect(): void {}

  emit(event: MidiInputEvent): void {
    for (const listener of [...this.listeners]) listener(deepFreeze(event));
  }
}

export function createRuntime(
  overrides: Partial<EditorInitialState> = {},
  idFactory: () => string = (() => {
    let next = 0;
    return () => `runtime-note-${++next}`;
  })(),
  ports: Readonly<{
    audio?: AudioPort;
    config?: ConfigStoragePort;
    midiInput?: MidiInputPort;
    midiOutput?: MidiOutputPort;
    timers?: TimerPort;
    soundFont?: SoundFontPort;
    files?: FilePort;
    nextRunId?: () => string;
    autosave?: AutosavePort;
    decodeMidi?: MidiDecoder;
    encodeProject?: ProjectEncoder;
    decodeProject?: ProjectDecoder;
  }> = {},
): EditorController {
  const project = overrides.project ?? createDefaultProject();
  const initial: EditorInitialState = deepFreeze({
    project,
    timelineDefaults,
    themePresets: DEFAULT_THEME_PRESETS,
    createNewProject: createDefaultProject,
    session: overrides.session ?? createDefaultSession(project),
    view: overrides.view ?? createDefaultViewConfig(),
    interaction: overrides.interaction ?? createDefaultInteractionConfig(),
    audio: overrides.audio ?? createDefaultAudioConfig(),
    midiReference: overrides.midiReference ?? DEFAULT_MIDI_REFERENCE,
    pitchSystemDefinition:
      overrides.pitchSystemDefinition ?? DEFAULT_PITCH_SYSTEM_DEFINITION,
    size: overrides.size ?? SIZE,
    config: overrides.config ?? DEFAULT_APP_CONFIG,
    initialNotices: overrides.initialNotices ?? [],
    autosaveDelayMs: TEST_AUTOSAVE_DELAY_MS,
    recovered: overrides.recovered ?? null,
    initialFile: overrides.initialFile ?? null,
  });
  return createEditor(initial, {
    nextNoteId: idFactory,
    nextTrackId: () => 'unused-track-id',
    nextRunId: ports.nextRunId ?? (() => 'runtime-run'),
    audio: ports.audio ?? idleAudioPort(),
    timers: ports.timers ?? IDLE_TIMERS,
    autosave: ports.autosave ?? NOOP_AUTOSAVE_PORT,
    files: ports.files ?? DEFAULT_TEST_FILE_PORT,
    decodeMidi:
      ports.decodeMidi ??
      (() => ({
        ok: false,
        error: { code: 'InvalidFile', message: 'unused decoder' },
      })),
    decodeProject: ports.decodeProject ?? UNUSED_PROJECT_DECODER,
    encodeProject: ports.encodeProject ?? UNUSED_PROJECT_ENCODER,
    encodeMidi: UNUSED_MIDI_ENCODER,
    config: ports.config ?? NOOP_CONFIG_STORAGE,
    midiInput: ports.midiInput ?? NOOP_MIDI_INPUT_PORT,
    midiOutput: ports.midiOutput ?? NOOP_MIDI_OUTPUT_PORT,
    ...(ports.soundFont === undefined ? {} : { soundFont: ports.soundFont }),
  });
}

export function noteFor(
  project: Project,
  id: string,
  pitch: PythagoreanMonzo,
  overrides: Partial<Note> = {},
): Note {
  return {
    id: id as NoteId,
    trackId: project.tracks[0]!.id,
    pitch,
    start: 0 as Tick,
    duration: 240 as TickDuration,
    velocity: 96 as Velocity,
    ...overrides,
  };
}

export function dispatch(
  editor: EditorController,
  intent: EditorIntentInput,
): void {
  dispatchEditorIntent(editor, intent);
}
