import type { NoteId, Tick, TrackId } from '../../core/model';
import type { GridSpec } from '../../core/timeline';

export type HeadAfterInsert = 'drag-start' | 'drag-end';

export type TrackView = Readonly<{
  visible: boolean;
  locked: boolean;
  muted: boolean;
  soloed: boolean;
}>;

export type EditorViewport = Readonly<{
  scrollTick: Tick;
  pixelsPerTick: number;
  pitchRowHeight: number;
  scrollY: number;
  tonnetzPanX: number;
}>;

export type EditorSession = Readonly<{
  editHead: Tick;
  selection: readonly NoteId[];
  editTrackId: TrackId;
  trackViews: Readonly<Record<TrackId, TrackView>>;
  headAfterInsert: HeadAfterInsert;
  snapEnabled: boolean;
  followPlayback: boolean;
  pasteToSourceTrack: boolean;
  grid: GridSpec;
  viewport: EditorViewport;
}>;
