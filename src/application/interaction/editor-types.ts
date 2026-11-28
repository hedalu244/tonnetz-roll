import type { GridSpec } from '../../core/timeline';
import type { OklchColor, Tick, TrackId } from '../../core/model';
import type {
  AppearancePatch,
  ConfigPatch,
  Keymap,
  LayoutPreferences,
  MousePreferences,
  PointerButton as ConfigPointerButton,
  PointerContext,
  PointerModifiers,
  ResolvedAppearance,
  SoundOutput,
  SoundPreferences,
  ShortcutCommand,
  TonnetzDeformation,
  TonnetzDisplayPreferences,
  TonnetzShape,
} from '../config';
import type {
  EditorState,
  HeadAfterInsert,
  TrackRow,
  TrackView,
  TimelinePointValue,
} from '../editor';
import type { EditorArea, EditorScene, SceneSize } from '../scene';
import type { MidiDeviceInfo } from '../../ports';
import type { Point } from '../../core/geometry';
import type { TimelineLane } from '../editor';

export type TimelineEditorSnapshot = Readonly<{
  mode: 'edit' | 'add';
  at: Tick;
  value: TimelinePointValue;
}>;

export type CancelReason =
  'escape' | 'pointer-cancel' | 'capture-lost' | 'window-blur' | 'right-button';

export type GestureModifiers = PointerModifiers;
export type PointerButton = ConfigPointerButton;
export type TrackPointerContext = Extract<
  PointerContext,
  'track-row' | 'track-visibility' | 'track-solo'
>;

export type EditorIntent =
  | Readonly<{ type: 'update-appearance'; patch: AppearancePatch }>
  | Readonly<{
      type: 'update-tonnetz-shape';
      patch: NonNullable<ConfigPatch['tonnetzShape']>;
    }>
  | Readonly<{
      type: 'update-tonnetz-deformation';
      patch: NonNullable<ConfigPatch['tonnetzDeformation']>;
    }>
  | Readonly<{
      type: 'update-tonnetz-display';
      patch: NonNullable<ConfigPatch['tonnetzDisplay']>;
    }>
  | Readonly<{
      type: 'update-sound';
      patch: Partial<SoundPreferences>;
    }>
  | Readonly<{ type: 'load-soundfont' }>
  | Readonly<{ type: 'unload-soundfont' }>
  | Readonly<{ type: 'update-keymap'; patch: Partial<Keymap> }>
  | Readonly<{ type: 'update-mouse'; patch: NonNullable<ConfigPatch['mouse']> }>
  | Readonly<{
      type: 'preview-layout';
      patch: Partial<LayoutPreferences>;
    }>
  | Readonly<{
      type: 'update-layout';
      patch: Partial<LayoutPreferences>;
    }>
  | Readonly<{ type: 'cancel-layout-preview' }>
  | Readonly<{
      type: 'add-timeline-point';
      at: Tick;
      value: TimelinePointValue;
    }>
  | Readonly<{
      type: 'set-timeline-point';
      at: Tick;
      value: TimelinePointValue;
    }>
  | Readonly<{ type: 'delete-timeline-point'; lane: TimelineLane; at: Tick }>
  | Readonly<{
      type: 'pointer-down';
      area: EditorArea;
      point: Point;
      pointerId: number;
      button: PointerButton;
      buttons: number;
      modifiers: GestureModifiers;
    }>
  | Readonly<{
      type: 'pointer-move';
      pointerId: number;
      point: Point;
      buttons: number;
      modifiers: GestureModifiers;
    }>
  | Readonly<{
      type: 'pointer-up';
      pointerId: number;
      point: Point;
      buttons: number;
      modifiers: GestureModifiers;
    }>
  | Readonly<{
      type: 'pointer-modifiers';
      modifiers: GestureModifiers;
    }>
  | Readonly<{
      type: 'pointer-wheel';
      area: EditorArea;
      point: Point;
      deltaX: number;
      deltaY: number;
      modifiers: GestureModifiers;
    }>
  | Readonly<{
      type: 'pointer-click-count';
      area: EditorArea;
      point: Point;
      pointerId: number;
      button: PointerButton;
      detail: number;
      modifiers: GestureModifiers;
    }>
  | Readonly<{
      type: 'track-pointer-down';
      trackId: TrackId;
      context: TrackPointerContext;
      point: Point;
      pointerId: number;
      button: PointerButton;
      buttons: number;
      modifiers: PointerModifiers;
    }>
  | Readonly<{
      type: 'track-pointer-move';
      pointerId: number;
      point: Point;
      buttons: number;
      modifiers: PointerModifiers;
      toIndex: number;
    }>
  | Readonly<{
      type: 'track-pointer-up';
      pointerId: number;
      point: Point;
      buttons: number;
      modifiers: PointerModifiers;
      toIndex: number;
    }>
  | Readonly<{ type: 'track-pointer-cancel'; pointerId: number }>
  | Readonly<{
      type: 'track-click-count';
      trackId: TrackId;
      context: TrackPointerContext;
      pointerId: number;
      button: PointerButton;
      detail: number;
    }>
  | Readonly<{ type: 'cancel-track-rename' }>
  | Readonly<{ type: 'close-context-menu' }>
  | Readonly<{ type: 'close-timeline-editor' }>
  | Readonly<{ type: 'cancel-gesture'; reason: CancelReason }>
  | Readonly<{ type: 'app-blurred' }>
  | Readonly<{ type: 'refresh-midi-devices' }>
  | Readonly<{ type: 'connect-midi-device'; deviceId: string }>
  | Readonly<{ type: 'disconnect-midi-device' }>
  | Readonly<{ type: 'connect-midi-output'; deviceId: string }>
  | Readonly<{ type: 'disconnect-midi-output' }>
  | Readonly<{ type: 'new-project' }>
  | Readonly<{ type: 'open-file' }>
  | Readonly<{ type: 'save-project' }>
  | Readonly<{ type: 'save-project-as' }>
  | Readonly<{ type: 'open-dropped-file'; name: string; bytes: Uint8Array }>
  | Readonly<{ type: 'export-midi' }>
  | Readonly<{ type: 'confirm-replace' }>
  | Readonly<{ type: 'cancel-replace' }>
  | Readonly<{ type: 'set-edit-track'; trackId: TrackId }>
  | Readonly<{ type: 'add-track' }>
  | Readonly<{ type: 'delete-track'; trackId: TrackId }>
  | Readonly<{ type: 'rename-track'; trackId: TrackId; name: string }>
  | Readonly<{ type: 'move-track'; trackId: TrackId; toIndex: number }>
  | Readonly<{
      type: 'set-track-channel';
      trackId: TrackId;
      channel: number;
    }>
  | Readonly<{
      type: 'set-track-color';
      trackId: TrackId;
      color: OklchColor;
    }>
  | Readonly<{
      type: 'set-track-view';
      trackId: TrackId;
      changes: Partial<TrackView>;
    }>
  | Readonly<{ type: 'set-track-solo-exclusive'; trackId: TrackId }>
  | Readonly<{ type: 'show-only-track'; trackId: TrackId }>
  | Readonly<{ type: 'show-all-tracks' }>
  | Readonly<{ type: 'shortcut'; command: ShortcutCommand }>
  | Readonly<{ type: 'set-head-after-insert'; value: HeadAfterInsert }>
  | Readonly<{
      type: 'update-playback-navigation';
      patch: Readonly<{
        barNavigationFromPlaybackHead?: boolean;
        seekPlaybackOnHeadMove?: boolean;
        playFromInsertedNotes?: boolean;
      }>;
    }>
  | Readonly<{ type: 'set-paste-to-source-track'; value: boolean }>
  | Readonly<{ type: 'confirm-paste-unlock' }>
  | Readonly<{ type: 'cancel-paste-unlock' }>
  | Readonly<{ type: 'set-snap-enabled'; value: boolean }>
  | Readonly<{ type: 'set-follow-playback'; value: boolean }>
  | Readonly<{ type: 'resume-follow-playback' }>
  | Readonly<{ type: 'set-velocity-lane-visible'; value: boolean }>
  | Readonly<{ type: 'set-velocity-lane-minimized'; value: boolean }>
  | Readonly<{ type: 'zoom-time'; factor: number; anchorX: number }>
  | Readonly<{ type: 'zoom-pitch'; factor: number; anchorY: number }>
  | Readonly<{ type: 'scroll-to'; axis: 'time' | 'pitch'; ratio: number }>
  | Readonly<{ type: 'scroll-pitch'; deltaY: number }>
  | Readonly<{ type: 'scroll-time'; deltaX: number }>
  | Readonly<{ type: 'pan-tonnetz'; deltaX: number }>
  | Readonly<{ type: 'set-grid'; value: GridSpec }>
  | Readonly<{ type: 'dismiss-notice'; id: string }>
  | Readonly<{ type: 'dismiss-all-notices' }>
  | Readonly<{ type: 'resize'; size: SceneSize }>;

export type Notice = Readonly<{
  id: string;
  severity: 'info' | 'warning';
  message: string;
}>;

export type MidiDeviceSnapshot = Readonly<{
  devices: readonly MidiDeviceInfo[];
}> &
  (
    | Readonly<{ status: 'off'; deviceId: null }>
    | Readonly<{ status: 'connected'; deviceId: string }>
  );

export type MidiInputSnapshot = MidiDeviceSnapshot;
export type MidiOutputSnapshot = MidiDeviceSnapshot;

export type SoundFontSnapshot = Readonly<{
  status: 'empty' | 'loading' | 'ready';
  name: string | null;
  error: string | null;
}>;

export type AppSnapshot = Readonly<{
  tonnetzShape: TonnetzShape;
  tonnetzDisplay: TonnetzDisplayPreferences;
  tonnetzDeformation: TonnetzDeformation;
  sound: SoundPreferences;
  soundDestination: SoundOutput;
  soundFont: SoundFontSnapshot;
  editor: EditorState;
  scene: EditorScene;
  appearance: ResolvedAppearance;
  keymap: Keymap;
  mouse: MousePreferences;
  layoutPreferences: LayoutPreferences;
  contextMenu: Readonly<{
    point: Point;
    targetId: import('../../core/model').NoteId | null;
  }> | null;
  timelineEditor: TimelineEditorSnapshot | null;
  gestureActive: boolean;
  trackDrag: Readonly<{ trackId: TrackId; toIndex: number }> | null;
  renamingTrackId: TrackId | null;
  playing: boolean;
  recording: boolean;
  followPlayback: 'on' | 'suspended' | 'off';
  canUndo: boolean;
  canRedo: boolean;
  pendingReplace: boolean;
  dirty: boolean;
  fileName: string;
  canPaste: boolean;
  pendingPasteUnlock: readonly string[] | null;
  loading: boolean;
  notices: readonly Notice[];
  midiInput: MidiInputSnapshot;
  midiOutput: MidiOutputSnapshot;
  trackRows: readonly TrackRow[];
}>;

export interface EditorController {
  getSnapshot(): AppSnapshot;
  subscribe(listener: () => void): () => void;
  dispatch(intent: EditorIntent): void;
  dispose(): void;
}
