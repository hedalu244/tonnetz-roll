import type { EditorSession, EditorState } from '../application/editor';
import type { Notice } from '../application/interaction';
import type { Project } from '../core/model';
import type {
  AppConfig,
  AudioConfig,
  InteractionConfig,
  ViewConfig,
} from '../application/config';
import type { SceneSize } from '../application/scene';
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
  isPlaybackLocked(): boolean;
  isGestureActive(): boolean;
};
