import type { EditorSession, EditorState } from '../application/editor';
import type {
  GestureState,
  HeadScrubState,
  Notice,
  StepInputState,
} from '../application/interaction';
import type { Note, NoteId, Project, TrackId } from '../core/model';
import type { TimeAxis } from '../core/geometry';
import type {
  AppConfig,
  AudioConfig,
  InteractionConfig,
  ResolvedAppearance,
  ViewConfig,
} from '../application/config';
import type { SceneSize } from '../application/scene';
import type { TimelineDefaults } from '../core/timeline';
import type { MidiPitchReference } from '../core/pitch';
import type {
  AudioPort,
  AutosavePort,
  AutosaveRecord,
  ConfigStoragePort,
  FilePort,
  MidiDecoder,
  MidiEncoder,
  MidiInputPort,
  MidiDeviceInfo,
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
}>;

export type EditorInitialState = Readonly<{
  project: Project;
  timelineDefaults: TimelineDefaults;
  appearance: ResolvedAppearance;
  createNewProject: () => Project;
  session: EditorSession;
  view: ViewConfig;
  interaction: InteractionConfig;
  audio: AudioConfig;
  midiReference: MidiPitchReference;
  size: SceneSize;
  config: AppConfig;
  initialNotices: readonly string[];
  autosaveDelayMs: number;
  recovered: AutosaveRecord | null;
}>;

export type EditorContext = {
  readonly initial: EditorInitialState;
  readonly ports: EditorPorts;
  editor: EditorState;
  size: SceneSize;
  disposed: boolean;
  savedProject: Project;
  fileName: string;
  recoveredRecord: AutosaveRecord | null;
  addNotice(message: string, severity?: Notice['severity']): void;
  publishSnapshot(): void;
  updateSession(changes: Partial<EditorSession>): void;
  isPlaying(): boolean;
  isGestureActive(): boolean;
};

export type EditorRuntimeState = {
  gesture: GestureState;
  headScrub: HeadScrubState;
  headScrubAxis: TimeAxis | null;
  headScrubBounds: Readonly<{ left: number; right: number }> | null;
  clipboard: readonly Note[];
  pendingPasteUnlock: readonly TrackId[] | null;
  pendingPasteNotes: readonly Note[] | null;
  stepInput: StepInputState;
  midiDevices: readonly MidiDeviceInfo[];
  midiDeviceId: string | null;
  midiRefreshOperation: number;
  midiConnectionOperation: number;
  rollPresses: readonly [NoteId | null, NoteId | null];
};

export type EditorRuntimeContext = EditorContext & {
  readonly state: EditorRuntimeState;
};
