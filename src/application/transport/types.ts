import type {
  AudioSeconds,
  Note,
  Project,
  RunId,
  Tick,
} from '../../core/model';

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
      startSeconds: number;
      project: Project;
      plan: readonly PlaybackPlanEntry[];
      transportEnd: AudioSeconds;
    }>;

export type AudioTimeRange = Readonly<{
  from: AudioSeconds;
  to: AudioSeconds;
  initial: boolean;
}>;

export type PlaybackOptions = Readonly<{
  includeSustainedAtStart: boolean;
}>;
