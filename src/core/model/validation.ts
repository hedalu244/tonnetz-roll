import {
  MIDI_CHANNEL_MAX,
  SMF_MAX_PPQ,
  VELOCITY_MAX,
  VELOCITY_MIN,
  err,
  ok,
} from './values';
import { makeOklchColor } from './color';
import type {
  BasisDefinition,
  BasisId,
  LatticeCoord,
  LatticePitch,
  MeterPoint,
  MusicalSpace,
  Note,
  NoteError,
  NoteErrorCode,
  NoteInput,
  NoteId,
  PassthroughEvent,
  Project,
  PythagoreanMonzo,
  Ratio,
  Result,
  ScaleDefinition,
  ScalePoint,
  TempoPoint,
  Tick,
  TickDuration,
  Track,
  TrackId,
  Tuning,
  ValidationIssue,
  ValidationIssueCode,
  Velocity,
} from './types';

type ObjectRecord = Record<string, unknown>;

export const SCALE_FIFTHS_MIN = -7;
export const SCALE_FIFTHS_MAX = 7;

function isRecord(value: unknown): value is ObjectRecord {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function addIssue(
  issues: ValidationIssue[],
  path: string,
  code: ValidationIssueCode,
  message: string,
): void {
  issues.push({ path, code, message });
}

function issueResult(
  issues: readonly ValidationIssue[],
): Result<never, readonly ValidationIssue[]> {
  return err(Object.freeze(issues.map((issue) => Object.freeze(issue))));
}

function readRecord(
  value: unknown,
  path: string,
  code: ValidationIssueCode,
  message: string,
  issues: ValidationIssue[],
): ObjectRecord {
  if (!isRecord(value)) {
    addIssue(issues, path, code, message);
    return {};
  }

  return value;
}

function readArray(
  value: unknown,
  path: string,
  code: ValidationIssueCode,
  message: string,
  issues: ValidationIssue[],
): readonly unknown[] {
  if (!Array.isArray(value)) {
    addIssue(issues, path, code, message);
    return [];
  }

  return value;
}

function readString(
  value: unknown,
  path: string,
  invalidCode: ValidationIssueCode,
  emptyCode: ValidationIssueCode,
  label: string,
  issues: ValidationIssue[],
): string {
  if (typeof value !== 'string') {
    addIssue(
      issues,
      path,
      invalidCode,
      `${label} は文字列である必要があります。`,
    );
    return '';
  }
  if (value.length === 0) {
    addIssue(issues, path, emptyCode, `${label} は空にできません。`);
  }

  return value;
}

function readSafeInteger(
  value: unknown,
  path: string,
  code: ValidationIssueCode,
  label: string,
  issues: ValidationIssue[],
): number {
  if (typeof value !== 'number' || !Number.isSafeInteger(value)) {
    addIssue(issues, path, code, `${label} は安全な整数である必要があります。`);
    return 0;
  }

  return value;
}

function readRatio(
  value: unknown,
  path: string,
  issues: ValidationIssue[],
): Ratio {
  const record = readRecord(
    value,
    path,
    'invalid-ratio',
    'ratio はオブジェクトである必要があります。',
    issues,
  );
  const numerator = record.numerator;
  const denominator = record.denominator;
  let valid = true;

  if (
    typeof numerator !== 'number' ||
    !Number.isSafeInteger(numerator) ||
    numerator < 1
  ) {
    addIssue(
      issues,
      `${path}.numerator`,
      'invalid-ratio-numerator',
      'ratio の分子は正の安全な整数である必要があります。',
    );
    valid = false;
  }
  if (
    typeof denominator !== 'number' ||
    !Number.isSafeInteger(denominator) ||
    denominator < 1
  ) {
    addIssue(
      issues,
      `${path}.denominator`,
      'invalid-ratio-denominator',
      'ratio の分母は正の安全な整数である必要があります。',
    );
    valid = false;
  }

  if (!valid) {
    return { numerator: 1, denominator: 1 };
  }

  const safeNumerator = numerator as number;
  const safeDenominator = denominator as number;
  if (greatestCommonDivisor(safeNumerator, safeDenominator) !== 1) {
    addIssue(
      issues,
      path,
      'ratio-not-reduced',
      '保存する ratio は既約である必要があります。',
    );
  }

  return { numerator: safeNumerator, denominator: safeDenominator };
}

function greatestCommonDivisor(left: number, right: number): number {
  let a = left;
  let b = right;
  while (b !== 0) {
    const remainder = a % b;
    a = b;
    b = remainder;
  }
  return a;
}

function readMonzo(
  value: unknown,
  path: string,
  issues: ValidationIssue[],
): Readonly<{ value: PythagoreanMonzo; valid: boolean }> {
  const record = readRecord(
    value,
    path,
    'invalid-generator',
    '基底の生成元はオブジェクトである必要があります。',
    issues,
  );
  const before = issues.length;
  const two = readSafeInteger(
    record.two,
    `${path}.two`,
    'invalid-generator-exponent',
    '2 の指数',
    issues,
  );
  const three = readSafeInteger(
    record.three,
    `${path}.three`,
    'invalid-generator-exponent',
    '3 の指数',
    issues,
  );

  return {
    value: { two, three },
    valid: issues.length === before,
  };
}

function readBasis(value: unknown, issues: ValidationIssue[]): BasisDefinition {
  const record = readRecord(
    value,
    'space.basis',
    'invalid-basis',
    'basis はオブジェクトである必要があります。',
    issues,
  );
  const rawId = record.id;
  const id = readString(
    rawId,
    'space.basis.id',
    'invalid-basis-id',
    'empty-basis-id',
    'basis ID',
    issues,
  ) as BasisId;
  const rawGenerators = record.generators;
  const generatorValues = readArray(
    rawGenerators,
    'space.basis.generators',
    'invalid-basis-generators',
    '基底には 2 個の生成元が必要です。',
    issues,
  );
  if (generatorValues.length !== 2) {
    addIssue(
      issues,
      'space.basis.generators',
      'invalid-basis-generators',
      '基底には 2 個の生成元が必要です。',
    );
  }

  const first = readMonzo(
    generatorValues[0],
    'space.basis.generators[0]',
    issues,
  );
  const second = readMonzo(
    generatorValues[1],
    'space.basis.generators[1]',
    issues,
  );
  if (
    generatorValues.length === 2 &&
    first.valid &&
    second.valid &&
    BigInt(first.value.two) * BigInt(second.value.three) -
      BigInt(second.value.two) * BigInt(first.value.three) ===
      0n
  ) {
    addIssue(
      issues,
      'space.basis.generators',
      'degenerate-basis',
      '基底の 2 つの生成元は一次独立である必要があります。',
    );
  }

  return {
    id,
    generators: [first.value, second.value],
  };
}

function readTuning(value: unknown, issues: ValidationIssue[]): Tuning {
  const record = readRecord(
    value,
    'space.tuning',
    'invalid-tuning',
    'tuning はオブジェクトである必要があります。',
    issues,
  );
  const originHz = record.originHz;
  if (
    typeof originHz !== 'number' ||
    !Number.isFinite(originHz) ||
    originHz <= 0
  ) {
    addIssue(
      issues,
      'space.tuning.originHz',
      'invalid-origin-hz',
      'originHz は有限の正数である必要があります。',
    );
  }
  const validOriginHz =
    typeof originHz === 'number' && Number.isFinite(originHz) && originHz > 0
      ? originHz
      : 440;

  if (record.kind === 'equal-step') {
    const periodRatio = readRatio(
      record.periodRatio,
      'space.tuning.periodRatio',
      issues,
    );
    if (periodRatio.numerator <= periodRatio.denominator) {
      addIssue(
        issues,
        'space.tuning.periodRatio',
        'period-ratio-not-greater-than-one',
        'periodRatio は 1 より大きい必要があります。',
      );
    }

    const stepsPerPeriod = record.stepsPerPeriod;
    if (
      typeof stepsPerPeriod !== 'number' ||
      !Number.isInteger(stepsPerPeriod) ||
      stepsPerPeriod <= 0
    ) {
      addIssue(
        issues,
        'space.tuning.stepsPerPeriod',
        'invalid-steps-per-period',
        'stepsPerPeriod は正の整数である必要があります。',
      );
    }

    const rawGeneratorSteps = readArray(
      record.generatorSteps,
      'space.tuning.generatorSteps',
      'invalid-generator-steps',
      'generatorSteps は 2 個の整数である必要があります。',
      issues,
    );
    if (rawGeneratorSteps.length !== 2) {
      addIssue(
        issues,
        'space.tuning.generatorSteps',
        'invalid-generator-steps',
        'generatorSteps は 2 個の整数である必要があります。',
      );
    }
    const generatorSteps = Array.from(
      rawGeneratorSteps.slice(0, 2),
      (step, index) => {
        if (typeof step !== 'number' || !Number.isInteger(step)) {
          addIssue(
            issues,
            `space.tuning.generatorSteps[${index}]`,
            'invalid-generator-steps',
            'generator step は整数である必要があります。',
          );
          return 0;
        }
        return step;
      },
    );
    const firstStep = generatorSteps[0] ?? 0;
    const secondStep = generatorSteps[1] ?? 0;
    if (rawGeneratorSteps.length === 2 && firstStep === 0 && secondStep === 0) {
      addIssue(
        issues,
        'space.tuning.generatorSteps',
        'zero-generator-steps',
        'generatorSteps を両方 0 にはできません。',
      );
    }

    return {
      kind: 'equal-step',
      originHz: validOriginHz,
      periodRatio,
      stepsPerPeriod:
        typeof stepsPerPeriod === 'number' && Number.isInteger(stepsPerPeriod)
          ? stepsPerPeriod
          : 1,
      generatorSteps: [firstStep, secondStep],
    };
  }

  if (record.kind === 'generator-ratios') {
    const rawGenerators = readArray(
      record.generators,
      'space.tuning.generators',
      'invalid-generator-ratios',
      'generator-ratios tuning には 2 個の比が必要です。',
      issues,
    );
    if (rawGenerators.length !== 2) {
      addIssue(
        issues,
        'space.tuning.generators',
        'invalid-generator-ratios',
        'generator-ratios tuning には 2 個の比が必要です。',
      );
    }
    const generators = [
      readRatio(rawGenerators[0], 'space.tuning.generators[0]', issues),
      readRatio(rawGenerators[1], 'space.tuning.generators[1]', issues),
    ] as const;
    generators.forEach((ratio, index) => {
      if (ratio.numerator === ratio.denominator) {
        addIssue(
          issues,
          `space.tuning.generators[${index}]`,
          'unit-generator-ratio',
          '生成元の比は 1 以外である必要があります。',
        );
      }
    });
    return {
      kind: 'generator-ratios',
      originHz: validOriginHz,
      generators,
    };
  }

  addIssue(
    issues,
    'space.tuning.kind',
    'invalid-tuning-kind',
    'tuning kind が認識できません。',
  );
  return {
    kind: 'equal-step',
    originHz: validOriginHz,
    periodRatio: { numerator: 2, denominator: 1 },
    stepsPerPeriod: 12,
    generatorSteps: [7, 4],
  };
}

function readSpace(value: unknown, issues: ValidationIssue[]): MusicalSpace {
  const record = readRecord(
    value,
    'space',
    'invalid-space',
    'space はオブジェクトである必要があります。',
    issues,
  );
  return {
    basis: readBasis(record.basis, issues),
    tuning: readTuning(record.tuning, issues),
  };
}

function readTracks(
  value: unknown,
  issues: ValidationIssue[],
  ids: Set<string>,
): readonly Track[] {
  const tracks = readArray(
    value,
    'tracks',
    'invalid-tracks',
    'tracks は配列である必要があります。',
    issues,
  );
  const result: Track[] = [];

  Array.from(tracks).forEach((rawTrack, index) => {
    const path = `tracks[${index}]`;
    const record = readRecord(
      rawTrack,
      path,
      'invalid-track',
      'track はオブジェクトである必要があります。',
      issues,
    );
    const rawId = record.id;
    const id = readString(
      rawId,
      `${path}.id`,
      'invalid-track-id',
      'empty-track-id',
      'track ID',
      issues,
    );
    if (id.length > 0) {
      if (ids.has(id)) {
        addIssue(
          issues,
          `${path}.id`,
          'duplicate-track-id',
          'track ID が重複しています。',
        );
      }
      ids.add(id);
    }

    const name = record.name;
    if (typeof name !== 'string') {
      addIssue(
        issues,
        `${path}.name`,
        'invalid-track-name',
        'track name は文字列である必要があります。',
      );
    }
    const midiChannel = record.midiChannel;
    if (
      typeof midiChannel !== 'number' ||
      !Number.isInteger(midiChannel) ||
      midiChannel < 0 ||
      midiChannel > MIDI_CHANNEL_MAX
    ) {
      addIssue(
        issues,
        `${path}.midiChannel`,
        'invalid-midi-channel',
        'midiChannel は 0..15 の整数である必要があります。',
      );
    }
    const colorIndex = record.colorIndex;
    if (
      typeof colorIndex !== 'number' ||
      !Number.isSafeInteger(colorIndex) ||
      colorIndex < 0
    ) {
      addIssue(
        issues,
        `${path}.colorIndex`,
        'invalid-track',
        'colorIndex は 0 以上の安全な整数である必要があります。',
      );
    }
    const rawColor = record.color;
    let color = null;
    if (rawColor !== null) {
      const parsedColor = makeOklchColor(rawColor);
      if (!parsedColor.ok) {
        addIssue(
          issues,
          `${path}.color`,
          'invalid-track-color',
          parsedColor.error.message,
        );
      } else {
        color = parsedColor.value;
      }
    }

    const passthrough = readPassthroughEvents(
      record.passthrough,
      `${path}.passthrough`,
      issues,
    );

    result.push({
      id: id as TrackId,
      name: typeof name === 'string' ? name : '',
      midiChannel:
        typeof midiChannel === 'number' && Number.isInteger(midiChannel)
          ? midiChannel
          : 0,
      colorIndex:
        typeof colorIndex === 'number' && Number.isSafeInteger(colorIndex)
          ? colorIndex
          : 0,
      color,
      passthrough,
    });
  });

  return result;
}

function cloneImmutable(
  value: unknown,
  seen = new WeakMap<object, unknown>(),
): unknown {
  if (typeof value !== 'object' || value === null) return value;
  const previous = seen.get(value);
  if (previous !== undefined) return previous;
  if (Array.isArray(value)) {
    const copy: unknown[] = [];
    seen.set(value, copy);
    value.forEach((item) => copy.push(cloneImmutable(item, seen)));
    return Object.freeze(copy);
  }
  const copy: Record<string, unknown> = {};
  seen.set(value, copy);
  Object.entries(value).forEach(([key, item]) => {
    copy[key] = cloneImmutable(item, seen);
  });
  return Object.freeze(copy);
}

function readPassthroughEvents(
  value: unknown,
  path: string,
  issues: ValidationIssue[],
): readonly PassthroughEvent[] {
  const events = readArray(
    value,
    path,
    'invalid-passthrough-events',
    'passthrough は配列である必要があります。',
    issues,
  );
  return events.map((rawEvent, index) => {
    const eventPath = `${path}[${index}]`;
    const record = readRecord(
      rawEvent,
      eventPath,
      'invalid-passthrough-event',
      'passthrough event はオブジェクトである必要があります。',
      issues,
    );
    const tick = record.tick;
    if (typeof tick !== 'number' || !Number.isSafeInteger(tick) || tick < 0) {
      addIssue(
        issues,
        `${eventPath}.tick`,
        'invalid-passthrough-tick',
        'passthrough event の tick は非負の安全な整数である必要があります。',
      );
    }
    const rawMidiEvent = record.event;
    const midiEvent = readRecord(
      rawMidiEvent,
      `${eventPath}.event`,
      'invalid-passthrough-event',
      'passthrough event の event はオブジェクトである必要があります。',
      issues,
    );
    if (typeof midiEvent.type !== 'string') {
      addIssue(
        issues,
        `${eventPath}.event.type`,
        'invalid-passthrough-event-type',
        'passthrough event の type は文字列である必要があります。',
      );
    }
    const immutableEvent = cloneImmutable(midiEvent) as Readonly<
      { type: string } & Record<string, unknown>
    >;
    const safeTick =
      typeof tick === 'number' && Number.isSafeInteger(tick) && tick >= 0
        ? tick
        : 0;
    return {
      tick: safeTick as Tick,
      event: immutableEvent,
    };
  });
}

function readNotes(
  value: unknown,
  issues: ValidationIssue[],
  trackIds: ReadonlySet<string>,
  projectBasisId: string | undefined,
): readonly Note[] {
  const notes = readArray(
    value,
    'notes',
    'invalid-notes',
    'notes は配列である必要があります。',
    issues,
  );
  const seenIds = new Set<string>();
  const result: Note[] = [];

  Array.from(notes).forEach((rawNote, index) => {
    const path = `notes[${index}]`;
    const record = readRecord(
      rawNote,
      path,
      'invalid-note',
      'note はオブジェクトである必要があります。',
      issues,
    );
    const id = readString(
      record.id,
      `${path}.id`,
      'invalid-note-id',
      'empty-note-id',
      'note ID',
      issues,
    );
    if (id.length > 0) {
      if (seenIds.has(id)) {
        addIssue(
          issues,
          `${path}.id`,
          'duplicate-note-id',
          'note ID が重複しています。',
        );
      }
      seenIds.add(id);
    }

    const trackIdValue = record.trackId;
    let trackId = '';
    if (typeof trackIdValue !== 'string') {
      addIssue(
        issues,
        `${path}.trackId`,
        'invalid-note-track-id',
        'note trackId は文字列である必要があります。',
      );
    } else if (trackIdValue.length === 0) {
      addIssue(
        issues,
        `${path}.trackId`,
        'empty-note-track-id',
        'note trackId は空にできません。',
      );
    } else {
      trackId = trackIdValue;
      if (!trackIds.has(trackIdValue)) {
        addIssue(
          issues,
          `${path}.trackId`,
          'unknown-track-id',
          '参照先の track がありません。',
        );
      }
    }

    const pitchRecord = readRecord(
      record.pitch,
      `${path}.pitch`,
      'invalid-pitch',
      'pitch はオブジェクトである必要があります。',
      issues,
    );
    const basisIdValue = pitchRecord.basisId;
    let basisId = '';
    if (typeof basisIdValue !== 'string') {
      addIssue(
        issues,
        `${path}.pitch.basisId`,
        'invalid-pitch-basis-id',
        'pitch basisId は文字列である必要があります。',
      );
    } else if (basisIdValue.length === 0) {
      addIssue(
        issues,
        `${path}.pitch.basisId`,
        'empty-basis-id',
        'pitch basisId は空にできません。',
      );
    } else {
      basisId = basisIdValue;
      if (projectBasisId !== undefined && basisIdValue !== projectBasisId) {
        addIssue(
          issues,
          `${path}.pitch.basisId`,
          'basis-mismatch',
          'note basisId が space の basis ID と一致しません。',
        );
      }
    }
    const coordRecord = readRecord(
      pitchRecord.coord,
      `${path}.pitch.coord`,
      'invalid-coordinate',
      'coord はオブジェクトである必要があります。',
      issues,
    );
    const u = readSafeInteger(
      coordRecord.u,
      `${path}.pitch.coord.u`,
      'invalid-coordinate',
      '座標 u',
      issues,
    );
    const v = readSafeInteger(
      coordRecord.v,
      `${path}.pitch.coord.v`,
      'invalid-coordinate',
      '座標 v',
      issues,
    );

    const startValue = record.start;
    if (
      typeof startValue !== 'number' ||
      !Number.isSafeInteger(startValue) ||
      startValue < 0
    ) {
      addIssue(
        issues,
        `${path}.start`,
        'invalid-start',
        'start は非負の安全な整数である必要があります。',
      );
    }
    const durationValue = record.duration;
    if (
      typeof durationValue !== 'number' ||
      !Number.isSafeInteger(durationValue) ||
      durationValue < 1
    ) {
      addIssue(
        issues,
        `${path}.duration`,
        'invalid-duration',
        'duration は正の安全な整数である必要があります。',
      );
    }
    if (
      typeof startValue === 'number' &&
      Number.isSafeInteger(startValue) &&
      startValue >= 0 &&
      typeof durationValue === 'number' &&
      Number.isSafeInteger(durationValue) &&
      durationValue > 0 &&
      !Number.isSafeInteger(startValue + durationValue)
    ) {
      addIssue(
        issues,
        `${path}.duration`,
        'unsafe-note-end',
        'start + duration は安全な整数である必要があります。',
      );
    }
    const velocityValue = record.velocity;
    if (
      typeof velocityValue !== 'number' ||
      !Number.isInteger(velocityValue) ||
      velocityValue < VELOCITY_MIN ||
      velocityValue > VELOCITY_MAX
    ) {
      addIssue(
        issues,
        `${path}.velocity`,
        'invalid-velocity',
        'velocity は 1..127 の整数である必要があります。',
      );
    }

    result.push({
      id: id as NoteId,
      trackId: trackId as TrackId,
      pitch: {
        basisId: basisId as BasisId,
        coord: { u, v } satisfies LatticeCoord,
      } satisfies LatticePitch,
      start:
        typeof startValue === 'number' && Number.isSafeInteger(startValue)
          ? (startValue as Tick)
          : (0 as Tick),
      duration:
        typeof durationValue === 'number' && Number.isSafeInteger(durationValue)
          ? (durationValue as TickDuration)
          : (1 as TickDuration),
      velocity:
        typeof velocityValue === 'number' && Number.isInteger(velocityValue)
          ? (velocityValue as Velocity)
          : (VELOCITY_MIN as Velocity),
    });
  });

  return result;
}

function readMapTick(
  value: unknown,
  path: string,
  previous: number | undefined,
  index: number,
  issues: ValidationIssue[],
): Tick {
  if (typeof value !== 'number' || !Number.isSafeInteger(value) || value < 0) {
    addIssue(
      issues,
      path,
      'invalid-map-tick',
      'map tick は非負の安全な整数である必要があります。',
    );
    return 0 as Tick;
  }

  if (previous !== undefined && value <= previous) {
    addIssue(
      issues,
      path,
      value === previous ? 'duplicate-map-tick' : 'map-not-increasing',
      'map tick は重複せず昇順である必要があります。',
    );
  }

  return value as Tick;
}

function readTempoMap(
  value: unknown,
  issues: ValidationIssue[],
): readonly TempoPoint[] {
  const points = readArray(
    value,
    'tempoMap',
    'invalid-tempo-map',
    'tempoMap は配列である必要があります。',
    issues,
  );
  let previous: number | undefined;

  return Array.from(points, (rawPoint, index) => {
    const path = `tempoMap[${index}]`;
    const record = readRecord(
      rawPoint,
      path,
      'invalid-map-point',
      'tempo point はオブジェクトである必要があります。',
      issues,
    );
    const at = readMapTick(record.at, `${path}.at`, previous, index, issues);
    if (
      typeof record.at === 'number' &&
      Number.isSafeInteger(record.at) &&
      record.at >= 0
    ) {
      previous = record.at;
    }
    const tempo = record.microsecondsPerQuarter;
    if (typeof tempo !== 'number' || !Number.isFinite(tempo) || tempo <= 0) {
      addIssue(
        issues,
        `${path}.microsecondsPerQuarter`,
        'invalid-tempo',
        'microsecondsPerQuarter は有限の正数である必要があります。',
      );
    }
    return {
      at,
      microsecondsPerQuarter:
        typeof tempo === 'number' && Number.isFinite(tempo) && tempo > 0
          ? tempo
          : 500000,
    };
  });
}

function isPositivePowerOfTwo(value: number): boolean {
  if (!Number.isInteger(value) || value <= 0 || !Number.isFinite(value)) {
    return false;
  }

  const exponent = Math.log2(value);
  return Number.isInteger(exponent) && 2 ** exponent === value;
}

function readMeterMap(
  value: unknown,
  issues: ValidationIssue[],
): readonly MeterPoint[] {
  const points = readArray(
    value,
    'meterMap',
    'invalid-meter-map',
    'meterMap は配列である必要があります。',
    issues,
  );
  let previous: number | undefined;

  return Array.from(points, (rawPoint, index) => {
    const path = `meterMap[${index}]`;
    const record = readRecord(
      rawPoint,
      path,
      'invalid-map-point',
      'meter point はオブジェクトである必要があります。',
      issues,
    );
    const at = readMapTick(record.at, `${path}.at`, previous, index, issues);
    if (
      typeof record.at === 'number' &&
      Number.isSafeInteger(record.at) &&
      record.at >= 0
    ) {
      previous = record.at;
    }

    const numerator = record.numerator;
    if (
      typeof numerator !== 'number' ||
      !Number.isInteger(numerator) ||
      numerator <= 0
    ) {
      addIssue(
        issues,
        `${path}.numerator`,
        'invalid-meter-numerator',
        'meter numerator は正の整数である必要があります。',
      );
    }
    const denominator = record.denominator;
    if (typeof denominator !== 'number' || !isPositivePowerOfTwo(denominator)) {
      addIssue(
        issues,
        `${path}.denominator`,
        'invalid-meter-denominator',
        'meter denominator は正の 2 のべき乗である必要があります。',
      );
    }
    return {
      at,
      numerator:
        typeof numerator === 'number' &&
        Number.isInteger(numerator) &&
        numerator > 0
          ? numerator
          : 4,
      denominator:
        typeof denominator === 'number' && isPositivePowerOfTwo(denominator)
          ? denominator
          : 4,
    };
  });
}

function readScale(
  value: unknown,
  path: string,
  issues: ValidationIssue[],
): ScaleDefinition {
  if (!isRecord(value)) {
    addIssue(
      issues,
      path,
      'invalid-scale',
      'scale はオブジェクトである必要があります。',
    );
    return { fifths: 0, mode: 'major' };
  }
  const keys = Reflect.ownKeys(value);
  if (keys.length !== 2 || !keys.includes('fifths') || !keys.includes('mode')) {
    addIssue(
      issues,
      path,
      'invalid-scale',
      'scale は fifths と mode だけを持つ必要があります。',
    );
    return { fifths: 0, mode: 'major' };
  }

  const fifths = value.fifths;
  if (
    typeof fifths !== 'number' ||
    !Number.isSafeInteger(fifths) ||
    fifths < SCALE_FIFTHS_MIN ||
    fifths > SCALE_FIFTHS_MAX
  ) {
    addIssue(
      issues,
      `${path}.fifths`,
      'invalid-scale-fifths',
      `fifths は ${SCALE_FIFTHS_MIN}..${SCALE_FIFTHS_MAX} の整数である必要があります。`,
    );
  }
  const mode = value.mode;
  if (mode !== 'major' && mode !== 'minor') {
    addIssue(
      issues,
      `${path}.mode`,
      'invalid-scale-mode',
      "mode は 'major' または 'minor' である必要があります。",
    );
  }
  return {
    fifths:
      typeof fifths === 'number' &&
      Number.isSafeInteger(fifths) &&
      fifths >= SCALE_FIFTHS_MIN &&
      fifths <= SCALE_FIFTHS_MAX
        ? fifths
        : 0,
    mode: mode === 'minor' ? 'minor' : 'major',
  };
}

export function isValidScale(value: unknown): value is ScaleDefinition {
  const issues: ValidationIssue[] = [];
  readScale(value, 'scale', issues);
  return issues.length === 0;
}

export function scaleFromKeySignature(
  key: unknown,
  scale: unknown,
): ScaleDefinition | null {
  if (
    typeof key !== 'number' ||
    !Number.isSafeInteger(key) ||
    key < SCALE_FIFTHS_MIN ||
    key > SCALE_FIFTHS_MAX ||
    (scale !== 0 && scale !== 1)
  ) {
    return null;
  }
  const definition = Object.freeze({
    fifths: key,
    mode: scale === 1 ? 'minor' : 'major',
  });
  return isValidScale(definition) ? definition : null;
}

function readScaleMap(
  value: unknown,
  issues: ValidationIssue[],
): readonly ScalePoint[] {
  const points = readArray(
    value,
    'scaleMap',
    'invalid-scale-map',
    'scaleMap は配列である必要があります。',
    issues,
  );
  let previous: number | undefined;
  return Array.from(points, (rawPoint, index) => {
    const path = `scaleMap[${index}]`;
    const record = readRecord(
      rawPoint,
      path,
      'invalid-scale',
      'scale point は at と scale だけを持つオブジェクトである必要があります。',
      issues,
    );
    const keys = Reflect.ownKeys(record);
    if (keys.length !== 2 || !keys.includes('at') || !keys.includes('scale')) {
      addIssue(
        issues,
        path,
        'invalid-scale',
        'scale point は at と scale だけを持つ必要があります。',
      );
    }
    const at = readMapTick(record.at, `${path}.at`, previous, index, issues);
    if (
      typeof record.at === 'number' &&
      Number.isSafeInteger(record.at) &&
      record.at >= 0
    ) {
      previous = record.at;
    }
    const scale = readScale(record.scale, `${path}.scale`, issues);
    return { at, scale };
  });
}

export function validateProject(
  input: unknown,
): Result<Project, readonly ValidationIssue[]> {
  const issues: ValidationIssue[] = [];
  if (!isRecord(input)) {
    addIssue(
      issues,
      '$',
      'invalid-project',
      'Project はオブジェクトである必要があります。',
    );
    return issueResult(issues);
  }

  if (input.schemaVersion !== 0) {
    addIssue(
      issues,
      'schemaVersion',
      'unsupported-schema-version',
      'schemaVersion は 0 である必要があります。',
    );
  }
  const title = input.title;
  if (typeof title !== 'string') {
    addIssue(
      issues,
      'title',
      'invalid-title',
      'title は文字列である必要があります。',
    );
  }
  const ppq = input.ppq;
  if (
    typeof ppq !== 'number' ||
    !Number.isInteger(ppq) ||
    ppq < 1 ||
    ppq > SMF_MAX_PPQ
  ) {
    addIssue(
      issues,
      'ppq',
      'invalid-ppq',
      `ppq は 1..${SMF_MAX_PPQ} の整数である必要があります。`,
    );
  }

  const space = readSpace(input.space, issues);
  const trackIds = new Set<string>();
  const tracks = readTracks(input.tracks, issues, trackIds);
  const conductorEvents = readPassthroughEvents(
    input.conductorEvents,
    'conductorEvents',
    issues,
  );
  const rawSpace = isRecord(input.space) ? input.space : undefined;
  const rawBasis =
    rawSpace !== undefined && isRecord(rawSpace.basis)
      ? rawSpace.basis
      : undefined;
  const rawBasisId = rawBasis?.id;
  const notes = readNotes(
    input.notes,
    issues,
    trackIds,
    typeof rawBasisId === 'string' ? rawBasisId : undefined,
  );
  const tempoMap = readTempoMap(input.tempoMap, issues);
  const meterMap = readMeterMap(input.meterMap, issues);
  const scaleMap = readScaleMap(input.scaleMap, issues);

  if (issues.length > 0) {
    return issueResult(issues);
  }

  return ok({
    schemaVersion: 0,
    title: title as string,
    ppq: ppq as number,
    space,
    tracks,
    conductorEvents,
    notes,
    tempoMap,
    meterMap,
    scaleMap,
  });
}

function noteError(code: NoteErrorCode, message: string): NoteError {
  return Object.freeze({ code, message });
}

export function makeNote(
  input: NoteInput,
  project: Project,
): Result<Note, NoteError> {
  if (!isRecord(input)) {
    return err(
      noteError(
        'invalid-note-id',
        'note input はオブジェクトである必要があります。',
      ),
    );
  }

  const id = input.id;
  if (typeof id !== 'string') {
    return err(
      noteError('invalid-note-id', 'note ID は文字列である必要があります。'),
    );
  }
  if (id.length === 0) {
    return err(noteError('empty-note-id', 'note ID は空にできません。'));
  }
  const trackId = input.trackId;
  if (typeof trackId !== 'string') {
    return err(
      noteError('invalid-track-id', 'track ID は文字列である必要があります。'),
    );
  }
  if (trackId.length === 0) {
    return err(noteError('empty-track-id', 'track ID は空にできません。'));
  }
  if (!project.tracks.some((track) => track.id === trackId)) {
    return err(noteError('track-not-found', '参照先の track がありません。'));
  }

  const pitch = input.pitch;
  if (!isRecord(pitch)) {
    return err(
      noteError(
        'invalid-basis-id',
        'pitch はオブジェクトである必要があります。',
      ),
    );
  }
  const basisId = pitch.basisId;
  if (typeof basisId !== 'string') {
    return err(
      noteError('invalid-basis-id', 'basis ID は文字列である必要があります。'),
    );
  }
  if (basisId.length === 0) {
    return err(noteError('empty-basis-id', 'basis ID は空にできません。'));
  }
  if (basisId !== project.space.basis.id) {
    return err(
      noteError('basis-mismatch', 'pitch basis ID が Project と一致しません。'),
    );
  }
  const coord = pitch.coord;
  if (
    !isRecord(coord) ||
    !Number.isSafeInteger(coord.u) ||
    !Number.isSafeInteger(coord.v)
  ) {
    return err(
      noteError('invalid-coordinate', '座標は安全な整数である必要があります。'),
    );
  }

  const start = input.start;
  if (typeof start !== 'number' || !Number.isSafeInteger(start) || start < 0) {
    return err(
      noteError(
        'invalid-start',
        'start は非負の安全な整数である必要があります。',
      ),
    );
  }
  const duration = input.duration;
  if (
    typeof duration !== 'number' ||
    !Number.isSafeInteger(duration) ||
    duration < 1
  ) {
    return err(
      noteError(
        'invalid-duration',
        'duration は正の安全な整数である必要があります。',
      ),
    );
  }
  if (!Number.isSafeInteger(start + duration)) {
    return err(
      noteError(
        'unsafe-note-end',
        'start + duration は安全な整数である必要があります。',
      ),
    );
  }
  const velocity = input.velocity;
  if (
    typeof velocity !== 'number' ||
    !Number.isInteger(velocity) ||
    velocity < VELOCITY_MIN ||
    velocity > VELOCITY_MAX
  ) {
    return err(
      noteError(
        'invalid-velocity',
        'velocity は 1..127 の整数である必要があります。',
      ),
    );
  }

  return ok({
    id: id as NoteId,
    trackId: trackId as TrackId,
    pitch: {
      basisId: basisId as BasisId,
      coord: { u: coord.u as number, v: coord.v as number },
    },
    start: start as Tick,
    duration: duration as TickDuration,
    velocity: velocity as Velocity,
  });
}
