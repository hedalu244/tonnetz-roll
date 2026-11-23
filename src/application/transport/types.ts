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

export type LoopSeconds = Readonly<{
  startTick: Tick;
  endTick: Tick;
  startSeconds: number;
  endSeconds: number;
}>;

type PlayingTransportFields = Readonly<{
  status: 'playing';
  mode: TransportEndMode;
  runId: RunId;
  startTick: Tick;
  audioStartedAt: AudioSeconds;
  firstPass: number;
  startSeconds: number;
  project: Project;
  timelineDefaults: TimelineDefaults;
  plan: readonly PlaybackPlanEntry[];
}>;

export type TransportState =
  | Readonly<{ status: 'stopped' }>
  | (PlayingTransportFields &
      (
        | Readonly<{
            mode: 'song';
            loop: null;
            transportEnd: AudioSeconds;
          }>
        | Readonly<{ loop: LoopSeconds; transportEnd: null }>
        | Readonly<{
            mode: 'manual';
            loop: null;
            transportEnd: null;
          }>
      ));

export type TransportEndMode = 'song' | 'manual';

export type PlaybackPosition = Readonly<{ tick: number; pass: number }>;

export type PlaybackPositionError = Readonly<{
  code: 'InvalidAudioTime' | 'OutOfRange';
  message: string;
}>;

export type AudioTimeRange = Readonly<{
  from: AudioSeconds;
  to: AudioSeconds;
  initial: boolean;
}>;

export type PlaybackOptions = Readonly<{
  includeSustainedAtStart: boolean;
  audibleTrackIds: ReadonlySet<TrackId>;
}>;

export type LoopRequest = LoopRange | 'whole-song' | null;

export type { LoopRange };

export type PlayingState = Extract<TransportState, { status: 'playing' }>;
