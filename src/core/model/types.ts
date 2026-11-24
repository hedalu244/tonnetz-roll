export type Brand<T, Name extends string> = T & {
  readonly __brand: Name;
};

export type OklchColor = Readonly<{
  l: number;
  c: number;
  h: number;
  alpha: number;
}>;

export type Tick = Brand<number, 'Tick'>;
export type TickDuration = Brand<number, 'TickDuration'>;
export type NoteId = Brand<string, 'NoteId'>;
export type TrackId = Brand<string, 'TrackId'>;
export type VoiceId = Brand<string, 'VoiceId'>;
export type RunId = Brand<string, 'RunId'>;
export type AudioSeconds = Brand<number, 'AudioSeconds'>;
export type Velocity = Brand<number, 'Velocity'>;
export type MidiNote = Brand<number, 'MidiNote'>;

export type PitchClass = 0 | 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9 | 10 | 11;
export type ScaleDefinition = Readonly<{
  fifths: number;
  mode: 'major' | 'minor';
}>;
export type ScalePoint = Readonly<{ at: Tick; scale: ScaleDefinition }>;
export type ScaleError = Readonly<{
  code: 'InvalidScale' | 'InvalidScaleMap' | 'InvalidTick';
  message: string;
}>;

export type Result<T, E> =
  Readonly<{ ok: true; value: T }> | Readonly<{ ok: false; error: E }>;

export type Diagnostic = Readonly<{
  code: string;
  severity: 'info' | 'warning';
  message: string;
  noteIds: readonly NoteId[];
}>;

export type Ratio = Readonly<{ numerator: number; denominator: number }>;
export type PythagoreanMonzo = Readonly<{ two: number; three: number }>;
export type MonzoForm = Readonly<{ two: number; three: number }>;
export type RepresentativeProjection = Readonly<{
  horizontalForm: MonzoForm;
}>;
// 音律の生成元は常に2と3ごとに定義する。
export type Tuning =
  | Readonly<{
      kind: 'equal-step';
      originHz: number;
      periodRatio: Ratio;
      stepsPerPeriod: number;
      generatorSteps: readonly [number, number];
    }>
  | Readonly<{
      kind: 'generator-ratios';
      originHz: number;
      generators: readonly [Ratio, Ratio];
    }>;
export type MusicalSpace = Readonly<{
  tuning: Tuning;
}>;
export type Note = Readonly<{
  id: NoteId;
  trackId: TrackId;
  pitch: PythagoreanMonzo;
  start: Tick;
  duration: TickDuration;
  velocity: Velocity;
}>;
export type PassthroughEvent = Readonly<{
  tick: Tick;
  event: Readonly<{ type: string } & Record<string, unknown>>;
}>;
export type Track = Readonly<{
  id: TrackId;
  name: string;
  midiChannel: number;
  color: OklchColor;
  passthrough: readonly PassthroughEvent[];
}>;
export type TrackView = Readonly<{
  visible: boolean;
  locked: boolean;
  muted: boolean;
  soloed: boolean;
}>;
export type TempoPoint = Readonly<{
  at: Tick;
  microsecondsPerQuarter: number;
}>;
export type MeterPoint = Readonly<{
  at: Tick;
  numerator: number;
  denominator: number;
}>;
export type Project = Readonly<{
  schemaVersion: 0;
  title: string;
  ppq: number;
  space: MusicalSpace;
  tracks: readonly Track[];
  conductorEvents: readonly PassthroughEvent[];
  notes: readonly Note[];
  tempoMap: readonly TempoPoint[];
  meterMap: readonly MeterPoint[];
  scaleMap: readonly ScalePoint[];
}>;

export type ValueErrorCode =
  | 'invalid-tick'
  | 'invalid-duration'
  | 'invalid-velocity'
  | 'invalid-midi-note'
  | 'empty-note-id'
  | 'empty-track-id'
  | 'empty-voice-id'
  | 'empty-run-id'
  | 'invalid-audio-seconds'
  | 'invalid-ratio';

export type ValueError = Readonly<{
  code: ValueErrorCode;
  message: string;
}>;

export type NoteErrorCode =
  | 'invalid-note-id'
  | 'empty-note-id'
  | 'invalid-track-id'
  | 'empty-track-id'
  | 'track-not-found'
  | 'invalid-coordinate'
  | 'invalid-start'
  | 'invalid-duration'
  | 'unsafe-note-end'
  | 'invalid-velocity';

export type NoteError = Readonly<{
  code: NoteErrorCode;
  message: string;
}>;

export type ValidationIssueCode =
  | 'invalid-project'
  | 'unsupported-schema-version'
  | 'invalid-title'
  | 'invalid-ppq'
  | 'invalid-space'
  | 'invalid-tuning'
  | 'invalid-tuning-kind'
  | 'invalid-origin-hz'
  | 'invalid-ratio'
  | 'invalid-ratio-numerator'
  | 'invalid-ratio-denominator'
  | 'ratio-not-reduced'
  | 'period-ratio-not-greater-than-one'
  | 'invalid-steps-per-period'
  | 'invalid-generator-steps'
  | 'zero-generator-steps'
  | 'invalid-generator-ratios'
  | 'unit-generator-ratio'
  | 'invalid-tracks'
  | 'invalid-track'
  | 'invalid-track-id'
  | 'empty-track-id'
  | 'duplicate-track-id'
  | 'invalid-track-name'
  | 'invalid-midi-channel'
  | 'invalid-track-color'
  | 'invalid-passthrough-events'
  | 'invalid-passthrough-event'
  | 'invalid-passthrough-tick'
  | 'invalid-passthrough-event-type'
  | 'invalid-notes'
  | 'invalid-note'
  | 'invalid-note-id'
  | 'empty-note-id'
  | 'duplicate-note-id'
  | 'invalid-note-track-id'
  | 'empty-note-track-id'
  | 'unknown-track-id'
  | 'invalid-pitch'
  | 'invalid-coordinate'
  | 'invalid-start'
  | 'invalid-duration'
  | 'unsafe-note-end'
  | 'invalid-velocity'
  | 'invalid-tempo-map'
  | 'invalid-meter-map'
  | 'invalid-map-point'
  | 'invalid-map-tick'
  | 'duplicate-map-tick'
  | 'map-not-increasing'
  | 'invalid-scale-map'
  | 'invalid-scale'
  | 'invalid-scale-fifths'
  | 'invalid-scale-mode'
  | 'invalid-tempo'
  | 'invalid-meter-numerator'
  | 'invalid-meter-denominator';

export type ValidationIssue = Readonly<{
  path: string;
  code: ValidationIssueCode;
  message: string;
}>;

export type NoteInput = Readonly<{
  id: string;
  trackId: string;
  pitch: Readonly<{ two: number; three: number }>;
  start: number;
  duration: number;
  velocity: number;
}>;
