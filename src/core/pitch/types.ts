export type ResolvedPitch = Readonly<{
  frequencyHz: number;
  log2Hz: number;
  stepFromOrigin: number | null;
}>;

export type PitchCapabilities = Readonly<{
  hasDiscreteSteps: boolean;
  coversAllIntegerSteps: boolean;
  supportsStandardKeyboard: boolean;
}>;

export type MidiPitchReference = Readonly<{
  note: number;
  hz: number;
  toleranceSemitones: number;
}>;

export type PitchErrorCode = 'BasisMismatch' | 'OutOfRange';

export type PitchError = Readonly<{
  code: PitchErrorCode;
  message: string;
}>;

export type PitchMappingErrorCode =
  | 'BasisMismatch'
  | 'NoDiscreteSteps'
  | 'UnreachableStep'
  | 'DegenerateProjection'
  | 'UnsupportedTuning'
  | 'OutOfMidiRange';

export type PitchMappingError = Readonly<{
  code: PitchMappingErrorCode;
  message: string;
}>;
