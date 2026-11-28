import type { NoteId, Tick, TrackId, TrackView } from '../../core/model';
import type { GridSpec } from '../../core/timeline';
import type { HeadAfterInsert } from '../config';
import type { TimelineLane } from './timeline-lanes';

export type { HeadAfterInsert } from '../config';

export type { TrackView } from '../../core/model';

export type EditorViewport = Readonly<{
  scrollTick: Tick;
  pixelsPerTick: number;
  pitchRowHeight: number;
  scrollY: number;
  tonnetzPanX: number;
}>;

export type LoopRange = Readonly<{ start: Tick; end: Tick }>;

export type TimelinePointRef = Readonly<{ lane: TimelineLane; at: Tick }>;

export type EditorSession = Readonly<{
  editHead: Tick;
  selection: readonly NoteId[];
  timelineSelection: readonly TimelinePointRef[];
  editTrackId: TrackId;
  trackViews: Readonly<Record<TrackId, TrackView>>;
  headAfterInsert: HeadAfterInsert;
  snapEnabled: boolean;
  followPlayback: boolean;
  barNavigationFromPlaybackHead: boolean;
  seekPlaybackOnHeadMove: boolean;
  playFromInsertedNotes: boolean;
  loop: LoopRange | null;
  loopEnabled: boolean;
  metronomeEnabled: boolean;
  pasteToSourceTrack: boolean;
  velocityLaneVisible: boolean;
  velocityLaneMinimized: boolean;
  grid: GridSpec;
  viewport: EditorViewport;
}>;
