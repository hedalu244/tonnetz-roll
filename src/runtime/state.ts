import type { EditorSession, EditorState } from '../application/editor';
import { createEditorState } from '../application/editor';
import type { GestureState } from '../application/interaction';
import type { AppSnapshot } from '../application/interaction';
import type { Project, Tick } from '../core/model';
import type { SceneSize } from '../application/scene';
import type { TimelineDefaults } from '../core/timeline';
import type { TimelineLane } from '../application/editor';
import type { MidiPitchReference } from '../core/midi';
import type { PitchSystemDefinition } from '../core/pitch';
import type {
  AppConfig,
  AudioConfig,
  InteractionConfig,
  TrackPalette,
  ThemePresets,
  ViewConfig,
} from '../application/config';
import type { InputMemory } from './input-memory';
import { createInputMemory } from './input-memory';
import type {
  AutosavePort,
  AutosaveRecord,
  AudioPort,
  ConfigStoragePort,
  FilePort,
  MidiDecoder,
  MidiEncoder,
  MidiInputPort,
  MidiOutputPort,
  OpenedFile,
  SoundFontPort,
  ProjectDecoder,
  ProjectEncoder,
  TimerPort,
} from '../ports';

export type EditorPorts = Readonly<{
  nextNoteId: () => string;
  nextTrackId: () => string;
  audio: AudioPort;
  timers: TimerPort;
  nextRunId: () => string;
  files: FilePort;
  autosave: AutosavePort;
  decodeMidi: MidiDecoder;
  decodeProject: ProjectDecoder;
  encodeProject: ProjectEncoder;
  encodeMidi: MidiEncoder;
  config: ConfigStoragePort;
  midiInput: MidiInputPort;
  midiOutput: MidiOutputPort;
  soundFont?: SoundFontPort;
}>;

export type EditorInitialState = Readonly<{
  project: Project;
  timelineDefaults: TimelineDefaults;
  themePresets: ThemePresets;
  createNewProject: (trackPalette: TrackPalette) => Project;
  session: EditorSession;
  view: ViewConfig;
  interaction: InteractionConfig;
  audio: AudioConfig;
  midiReference: MidiPitchReference;
  pitchSystemDefinition: PitchSystemDefinition;
  size: SceneSize;
  config: AppConfig;
  initialNotices: readonly string[];
  autosaveDelayMs: number;
  recovered: AutosaveRecord | null;
  initialFile: OpenedFile | null;
}>;

export type TimelineEditorTarget = Readonly<{
  lane: TimelineLane;
  at: Tick;
  mode: 'edit' | 'add';
}>;

export type EditorRuntimeState = {
  editor: EditorState;
  size: SceneSize;
  disposed: boolean;
  savedProject: Project;
  fileName: string;
  recoveredRecord: AutosaveRecord | null;
  gesture: GestureState;
  contextMenu: AppSnapshot['contextMenu'];
  timelineEditor: TimelineEditorTarget | null;
  inputMemory: InputMemory;
};

export function createEditorRuntimeState(
  initial: EditorInitialState,
): EditorRuntimeState {
  return {
    editor: createEditorState(initial.project, initial.session),
    size: Object.freeze({ ...initial.size }),
    disposed: false,
    savedProject: initial.project,
    fileName: initial.project.title,
    recoveredRecord: initial.recovered,
    gesture: Object.freeze({ status: 'idle' }),
    contextMenu: null,
    timelineEditor: null,
    inputMemory: createInputMemory(),
  };
}
