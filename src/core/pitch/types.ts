export type ResolvedPitch = Readonly<{
  frequencyHz: number;
  log2Hz: number;
  stepFromOrigin: number | null;
}>;

export type PitchSystemDefinition = Readonly<{
  nameReference: Readonly<{
    frequencyHz: number;
    classInPeriod: number;
    octave: number;
  }>;
  editableFrequencyRange: Readonly<{
    minHz: number;
    maxHz: number;
  }>;
}>;

export type PitchSystem = Readonly<{
  originHz: number;
  log2HzPerStep: number | null;
  stepsPerPeriod: number | null;
  editableStepRange: Readonly<{ min: number; max: number }> | null;
  standardOrigin: Readonly<{
    classInPeriod: number;
    octave: number;
  }> | null;
  periodClasses: readonly PitchClassInfo[] | null;
  definition: PitchSystemDefinition;
}>;

export type PitchClassInfo = Readonly<{
  name: string;
  keyShape: 'white' | 'black';
  colorIndex: number;
}>;

export type StepInfo = Readonly<{
  step: number;
  periodIndex: number;
  stepInPeriod: number;
  pitchClassName: string | null;
  noteName: string | null;
  keyShape: 'white' | 'black' | null;
  colorIndex: number | null;
  inScale: boolean | null;
}>;

export type PitchSystemErrorCode =
  | 'InvalidSpace'
  | 'InvalidDefinition'
  | 'OutOfRange'
  | 'InvalidScale'
  | 'NonDiscreteSystem';

export type PitchSystemError = Readonly<{
  code: PitchSystemErrorCode;
  message: string;
}>;

export type PitchCapabilities = Readonly<{
  hasDiscreteSteps: boolean;
  coversAllIntegerSteps: boolean;
  supportsStandardKeyboard: boolean;
}>;

export type PitchErrorCode = 'NoDiscreteSteps' | 'OutOfRange';

export type PitchError = Readonly<{
  code: PitchErrorCode;
  message: string;
}>;

export type FifthChainRange = Readonly<{
  length: number;
  minStart: number;
  maxStart: number;
}>;

export type PitchMappingErrorCode =
  'NoDiscreteSteps' | 'UnreachableStep' | 'DegenerateProjection';

export type PitchMappingError = Readonly<{
  code: PitchMappingErrorCode;
  message: string;
}>;

export type IntervalName = Readonly<{
  direction: 'up' | 'down';
  number: number;
  alteration: number;
}>;

export type IntervalNameError = Readonly<{
  code: 'InvalidIntervalName' | 'OutOfRange';
  message: string;
}>;
