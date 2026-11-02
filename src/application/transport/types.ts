import type {
  AudioSeconds,
  Note,
  Project,
  RunId,
  Tick,
  TrackId,
} from '../../core/model';
import type { LoopRange } from '../editor';
import type { TimelineDefaults } from '../../core/timeline';

export type PlaybackPlanEntry = Readonly<{
  note: Note;
  frequencyHz: number;
  startSeconds: number;
  endSeconds: number;
  order: number;
}>;

export type TransportState =
  | Readonly<{ status: 'stopped' }>
  | Readonly<{
      status: 'playing';
      runId: RunId;
      startTick: Tick;
      audioStartedAt: AudioSeconds;
      firstPass: number;
      startSeconds: number;
      project: Project;
      timelineDefaults: TimelineDefaults;
      plan: readonly PlaybackPlanEntry[];
      transportEnd: AudioSeconds;
      loop: Readonly<{
        startTick: Tick;
        endTick: Tick;
        startSeconds: number;
        endSeconds: number;
      }> | null;
    }>;

export type AudioTimeRange = Readonly<{
  from: AudioSeconds;
  to: AudioSeconds;
  initial: boolean;
}>;

export type PlaybackOptions = Readonly<{
  includeSustainedAtStart: boolean;
  audibleTrackIds: ReadonlySet<TrackId>;
  metronome: boolean;
}>;

export type LoopRequest = LoopRange | 'whole-song' | null;

export type { LoopRange };

export type PlayingState = Extract<TransportState, { status: 'playing' }>;
