import { describe, expect, test } from 'vitest';
import {
  err,
  makeBasisId,
  makeDuration,
  makeMidiNote,
  makeNote,
  makeNoteId,
  makeRatio,
  makeTick,
  makeTrackId,
  makeVelocity,
  MIDI_CHANNEL_MAX,
  MIDI_NOTE_MAX,
  ok,
  SMF_MAX_PPQ,
  validateProject,
  VELOCITY_MAX,
  VELOCITY_MIN,
} from '../../src/core/model';
import type { NoteInput, ValidationIssueCode } from '../../src/core/model';
import { createProject, deepFreeze } from '../fixtures/project';

type RawRatio = { numerator: number; denominator: number };
type RawTuning =
  | {
      kind: 'equal-step';
      originHz: number;
      periodRatio: RawRatio;
      stepsPerPeriod: number;
      generatorSteps: [number, number];
    }
  | {
      kind: 'generator-ratios';
      originHz: number;
      generators: [RawRatio, RawRatio];
    };

type RawProject = {
  schemaVersion: number;
  title: string;
  ppq: number;
  space: {
    basis: {
      id: string;
      generators: [
        { two: number; three: number },
        { two: number; three: number },
      ];
    };
    tuning: RawTuning;
  };
  tracks: {
    id: string;
    name: string;
    midiChannel: number;
    colorIndex: number;
    passthrough: { tick: number; event: unknown }[];
  }[];
  conductorEvents: { tick: number; event: unknown }[];
  notes: {
    id: string;
    trackId: string;
    pitch: { basisId: string; coord: { u: number; v: number } };
    start: number;
    duration: number;
    velocity: number;
  }[];
  tempoMap: { at: number; microsecondsPerQuarter: number }[];
  meterMap: { at: number; numerator: number; denominator: number }[];
};

function mutableProject(): RawProject {
  return structuredClone(createProject()) as unknown as RawProject;
}

function frozenInput(
  change: (project: RawProject) => void = () => undefined,
): RawProject {
  const project = mutableProject();
  change(project);
  return deepFreeze(project);
}

function expectIssue(
  input: unknown,
  path: string,
  code: ValidationIssueCode,
): void {
  const result = validateProject(deepFreeze(input));
  expect(result.ok).toBe(false);
  if (!result.ok) {
    expect(result.error).toContainEqual(
      expect.objectContaining({ path, code }),
    );
  }
}

const rejectedProjects: ReadonlyArray<{
  name: string;
  change: (project: RawProject) => void;
  path: string;
  code: ValidationIssueCode;
}> = [
  {
    name: 'rejects schema versions other than 3',
    change: (project) => {
      project.schemaVersion = 1;
    },
    path: 'schemaVersion',
    code: 'unsupported-schema-version',
  },
  {
    name: 'rejects ppq below the supported range',
    change: (project) => {
      project.ppq = 0;
    },
    path: 'ppq',
    code: 'invalid-ppq',
  },
  {
    name: 'rejects ppq above the SMF limit',
    change: (project) => {
      project.ppq = SMF_MAX_PPQ + 1;
    },
    path: 'ppq',
    code: 'invalid-ppq',
  },
  {
    name: 'rejects negative track color indexes',
    change: (project) => {
      project.tracks[0]!.colorIndex = -1;
    },
    path: 'tracks[0].colorIndex',
    code: 'invalid-track',
  },
  {
    name: 'rejects fractional track color indexes',
    change: (project) => {
      project.tracks[0]!.colorIndex = 0.5;
    },
    path: 'tracks[0].colorIndex',
    code: 'invalid-track',
  },
  {
    name: 'rejects negative note starts',
    change: (project) => {
      project.notes[0]!.start = -1;
    },
    path: 'notes[0].start',
    code: 'invalid-start',
  },
  {
    name: 'rejects unsafe note starts',
    change: (project) => {
      project.notes[0]!.start = Number.MAX_SAFE_INTEGER + 1;
    },
    path: 'notes[0].start',
    code: 'invalid-start',
  },
  {
    name: 'rejects zero note durations',
    change: (project) => {
      project.notes[0]!.duration = 0;
    },
    path: 'notes[0].duration',
    code: 'invalid-duration',
  },
  {
    name: 'rejects unsafe note durations',
    change: (project) => {
      project.notes[0]!.duration = Number.MAX_SAFE_INTEGER + 1;
    },
    path: 'notes[0].duration',
    code: 'invalid-duration',
  },
  {
    name: 'rejects note ends outside the safe integer range',
    change: (project) => {
      project.notes[0]!.start = Number.MAX_SAFE_INTEGER;
      project.notes[0]!.duration = 1;
    },
    path: 'notes[0].duration',
    code: 'unsafe-note-end',
  },
  {
    name: 'rejects out-of-range velocities',
    change: (project) => {
      project.notes[0]!.velocity = VELOCITY_MAX + 1;
    },
    path: 'notes[0].velocity',
    code: 'invalid-velocity',
  },
  {
    name: 'rejects non-integer lattice coordinates',
    change: (project) => {
      project.notes[0]!.pitch.coord.u = 0.5;
    },
    path: 'notes[0].pitch.coord.u',
    code: 'invalid-coordinate',
  },
  {
    name: 'rejects unsafe lattice coordinates',
    change: (project) => {
      project.notes[0]!.pitch.coord.v = Number.MAX_SAFE_INTEGER + 1;
    },
    path: 'notes[0].pitch.coord.v',
    code: 'invalid-coordinate',
  },
  {
    name: 'rejects duplicate note IDs',
    change: (project) => {
      project.notes.push({ ...project.notes[0]!, id: 'note-1' });
    },
    path: 'notes[1].id',
    code: 'duplicate-note-id',
  },
  {
    name: 'rejects empty note IDs',
    change: (project) => {
      project.notes[0]!.id = '';
    },
    path: 'notes[0].id',
    code: 'empty-note-id',
  },
  {
    name: 'rejects duplicate track IDs',
    change: (project) => {
      project.tracks.push({ ...project.tracks[0]!, name: 'Duplicate' });
    },
    path: 'tracks[1].id',
    code: 'duplicate-track-id',
  },
  {
    name: 'rejects empty track IDs',
    change: (project) => {
      project.tracks[0]!.id = '';
    },
    path: 'tracks[0].id',
    code: 'empty-track-id',
  },
  {
    name: 'rejects empty basis IDs',
    change: (project) => {
      project.space.basis.id = '';
    },
    path: 'space.basis.id',
    code: 'empty-basis-id',
  },
  {
    name: 'rejects references to missing tracks',
    change: (project) => {
      project.notes[0]!.trackId = 'missing';
    },
    path: 'notes[0].trackId',
    code: 'unknown-track-id',
  },
  {
    name: 'rejects empty note track IDs',
    change: (project) => {
      project.notes[0]!.trackId = '';
    },
    path: 'notes[0].trackId',
    code: 'empty-note-track-id',
  },
  {
    name: 'rejects notes with a different basis ID',
    change: (project) => {
      project.notes[0]!.pitch.basisId = 'other-basis';
    },
    path: 'notes[0].pitch.basisId',
    code: 'basis-mismatch',
  },
  {
    name: 'rejects channels outside 0..15',
    change: (project) => {
      project.tracks[0]!.midiChannel = MIDI_CHANNEL_MAX + 1;
    },
    path: 'tracks[0].midiChannel',
    code: 'invalid-midi-channel',
  },
  {
    name: 'rejects fractional MIDI channels',
    change: (project) => {
      project.tracks[0]!.midiChannel = 1.5;
    },
    path: 'tracks[0].midiChannel',
    code: 'invalid-midi-channel',
  },
  {
    name: 'rejects invalid passthrough ticks',
    change: (project) => {
      project.tracks[0]!.passthrough = [{ tick: -1, event: { type: 'text' } }];
    },
    path: 'tracks[0].passthrough[0].tick',
    code: 'invalid-passthrough-tick',
  },
  {
    name: 'rejects passthrough events without an object payload',
    change: (project) => {
      project.conductorEvents = [{ tick: 0, event: null }];
    },
    path: 'conductorEvents[0].event',
    code: 'invalid-passthrough-event',
  },
  {
    name: 'rejects passthrough events without a string type',
    change: (project) => {
      project.conductorEvents = [{ tick: 0, event: { type: 1 } }];
    },
    path: 'conductorEvents[0].event.type',
    code: 'invalid-passthrough-event-type',
  },
  {
    name: 'rejects a degenerate basis',
    change: (project) => {
      project.space.basis.generators[1] = { two: 10, three: -6 };
    },
    path: 'space.basis.generators',
    code: 'degenerate-basis',
  },
  {
    name: 'rejects non-positive or non-finite origin frequencies',
    change: (project) => {
      project.space.tuning.originHz = Number.POSITIVE_INFINITY;
    },
    path: 'space.tuning.originHz',
    code: 'invalid-origin-hz',
  },
  {
    name: 'rejects equal-step counts that are not positive integers',
    change: (project) => {
      if (project.space.tuning.kind === 'equal-step') {
        project.space.tuning.stepsPerPeriod = 0;
      }
    },
    path: 'space.tuning.stepsPerPeriod',
    code: 'invalid-steps-per-period',
  },
  {
    name: 'rejects fractional equal-step counts',
    change: (project) => {
      if (project.space.tuning.kind === 'equal-step') {
        project.space.tuning.stepsPerPeriod = 12.5;
      }
    },
    path: 'space.tuning.stepsPerPeriod',
    code: 'invalid-steps-per-period',
  },
  {
    name: 'rejects a period ratio at or below one',
    change: (project) => {
      if (project.space.tuning.kind === 'equal-step') {
        project.space.tuning.periodRatio = { numerator: 1, denominator: 1 };
      }
    },
    path: 'space.tuning.periodRatio',
    code: 'period-ratio-not-greater-than-one',
  },
  {
    name: 'rejects non-integer generator steps',
    change: (project) => {
      if (project.space.tuning.kind === 'equal-step') {
        project.space.tuning.generatorSteps[0] = 1.5;
      }
    },
    path: 'space.tuning.generatorSteps[0]',
    code: 'invalid-generator-steps',
  },
  {
    name: 'rejects two zero generator steps',
    change: (project) => {
      if (project.space.tuning.kind === 'equal-step') {
        project.space.tuning.generatorSteps = [0, 0];
      }
    },
    path: 'space.tuning.generatorSteps',
    code: 'zero-generator-steps',
  },
  {
    name: 'rejects invalid ratio numerators',
    change: (project) => {
      if (project.space.tuning.kind === 'equal-step') {
        project.space.tuning.periodRatio.numerator = 0;
      }
    },
    path: 'space.tuning.periodRatio.numerator',
    code: 'invalid-ratio-numerator',
  },
  {
    name: 'rejects invalid ratio denominators',
    change: (project) => {
      if (project.space.tuning.kind === 'equal-step') {
        project.space.tuning.periodRatio.denominator =
          Number.MAX_SAFE_INTEGER + 1;
      }
    },
    path: 'space.tuning.periodRatio.denominator',
    code: 'invalid-ratio-denominator',
  },
  {
    name: 'rejects non-reduced ratios',
    change: (project) => {
      if (project.space.tuning.kind === 'equal-step') {
        project.space.tuning.periodRatio = { numerator: 4, denominator: 2 };
      }
    },
    path: 'space.tuning.periodRatio',
    code: 'ratio-not-reduced',
  },
  {
    name: 'rejects empty tempo maps',
    change: (project) => {
      project.tempoMap = [];
    },
    path: 'tempoMap',
    code: 'invalid-tempo-map',
  },
  {
    name: 'requires the tempo map to start at tick zero',
    change: (project) => {
      project.tempoMap[0]!.at = 1;
    },
    path: 'tempoMap[0].at',
    code: 'map-must-start-at-zero',
  },
  {
    name: 'rejects non-integer tempo ticks',
    change: (project) => {
      project.tempoMap[0]!.at = 0.5;
    },
    path: 'tempoMap[0].at',
    code: 'invalid-map-tick',
  },
  {
    name: 'rejects duplicate tempo ticks',
    change: (project) => {
      project.tempoMap.push({ at: 0, microsecondsPerQuarter: 400000 });
    },
    path: 'tempoMap[1].at',
    code: 'duplicate-map-tick',
  },
  {
    name: 'rejects tempo ticks that are not increasing',
    change: (project) => {
      project.tempoMap.push({ at: 10, microsecondsPerQuarter: 400000 });
      project.tempoMap.push({ at: 5, microsecondsPerQuarter: 300000 });
    },
    path: 'tempoMap[2].at',
    code: 'map-not-increasing',
  },
  {
    name: 'rejects invalid tempos',
    change: (project) => {
      project.tempoMap[0]!.microsecondsPerQuarter = Number.NaN;
    },
    path: 'tempoMap[0].microsecondsPerQuarter',
    code: 'invalid-tempo',
  },
  {
    name: 'rejects empty meter maps',
    change: (project) => {
      project.meterMap = [];
    },
    path: 'meterMap',
    code: 'invalid-meter-map',
  },
  {
    name: 'requires the meter map to start at tick zero',
    change: (project) => {
      project.meterMap[0]!.at = 1;
    },
    path: 'meterMap[0].at',
    code: 'map-must-start-at-zero',
  },
  {
    name: 'rejects duplicate meter ticks',
    change: (project) => {
      project.meterMap.push({ at: 0, numerator: 3, denominator: 4 });
    },
    path: 'meterMap[1].at',
    code: 'duplicate-map-tick',
  },
  {
    name: 'rejects meter ticks that are not increasing',
    change: (project) => {
      project.meterMap.push({ at: 10, numerator: 3, denominator: 4 });
      project.meterMap.push({ at: 5, numerator: 5, denominator: 4 });
    },
    path: 'meterMap[2].at',
    code: 'map-not-increasing',
  },
  {
    name: 'rejects non-positive meter numerators',
    change: (project) => {
      project.meterMap[0]!.numerator = 0;
    },
    path: 'meterMap[0].numerator',
    code: 'invalid-meter-numerator',
  },
  {
    name: 'rejects meter denominators that are not powers of two',
    change: (project) => {
      project.meterMap[0]!.denominator = 3;
    },
    path: 'meterMap[0].denominator',
    code: 'invalid-meter-denominator',
  },
];

describe('core/model C01', () => {
  test('constructors enforce primitive value ranges and reduce ratios', () => {
    expect(makeTick(0)).toMatchObject({ ok: true, value: 0 });
    expect(makeTick(-1)).toMatchObject({
      ok: false,
      error: { code: 'invalid-tick' },
    });
    expect(makeTick(Number.POSITIVE_INFINITY).ok).toBe(false);
    expect(makeTick(Number.MAX_SAFE_INTEGER + 1).ok).toBe(false);

    expect(makeDuration(1)).toMatchObject({ ok: true, value: 1 });
    expect(makeDuration(0)).toMatchObject({
      ok: false,
      error: { code: 'invalid-duration' },
    });
    expect(makeDuration(1.5).ok).toBe(false);

    expect(makeVelocity(VELOCITY_MIN)).toMatchObject({ ok: true, value: 1 });
    expect(makeVelocity(VELOCITY_MAX)).toMatchObject({ ok: true, value: 127 });
    expect(makeVelocity(0)).toMatchObject({
      ok: false,
      error: { code: 'invalid-velocity' },
    });
    expect(makeMidiNote(0)).toMatchObject({ ok: true, value: 0 });
    expect(makeMidiNote(MIDI_NOTE_MAX)).toMatchObject({
      ok: true,
      value: MIDI_NOTE_MAX,
    });
    expect(makeMidiNote(128).ok).toBe(false);

    expect(makeNoteId('note')).toMatchObject({ ok: true, value: 'note' });
    expect(makeNoteId('')).toMatchObject({
      ok: false,
      error: { code: 'empty-note-id' },
    });
    expect(makeTrackId('')).toMatchObject({
      ok: false,
      error: { code: 'empty-track-id' },
    });
    expect(makeBasisId('')).toMatchObject({
      ok: false,
      error: { code: 'empty-basis-id' },
    });
    expect(makeRatio(12, 8)).toEqual({
      ok: true,
      value: { numerator: 3, denominator: 2 },
    });
    expect(makeRatio(0, 2)).toMatchObject({
      ok: false,
      error: { code: 'invalid-ratio' },
    });
    expect(ok('value')).toEqual({ ok: true, value: 'value' });
    expect(err('problem')).toEqual({ ok: false, error: 'problem' });
  });

  test.each(rejectedProjects)('$name', ({ change, path, code }) => {
    expectIssue(frozenInput(change), path, code);
  });

  test('accepts valid projects without sharing input objects', () => {
    const input = deepFreeze(createProject());
    const result = validateProject(input);

    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.value).toEqual(input);
      expect(result.value).not.toBe(input);
      expect(result.value.space).not.toBe(input.space);
      expect(result.value.space.basis).not.toBe(input.space.basis);
      expect(result.value.space.tuning).not.toBe(input.space.tuning);
      expect(result.value.tracks).not.toBe(input.tracks);
      expect(result.value.tracks[0]).not.toBe(input.tracks[0]);
      expect(result.value.conductorEvents).not.toBe(input.conductorEvents);
      expect(result.value.notes).not.toBe(input.notes);
      expect(result.value.notes[0]).not.toBe(input.notes[0]);
      expect(result.value.notes[0]?.pitch).not.toBe(input.notes[0]?.pitch);
      expect(result.value.tempoMap).not.toBe(input.tempoMap);
      expect(result.value.meterMap).not.toBe(input.meterMap);
    }
  });

  test('copies and preserves passthrough event order and payloads', () => {
    const input = mutableProject();
    input.tracks[0]!.passthrough = [
      {
        tick: 20,
        event: { type: 'text', payload: { values: [1, 2] } },
      },
      {
        tick: 10,
        event: { type: 'marker', text: 'earlier tick stays second' },
      },
    ];
    input.conductorEvents = [
      { tick: 7, event: { type: 'keySignature', key: 2 } },
      { tick: 7, event: { type: 'marker', text: 'same tick' } },
    ];
    const result = validateProject(deepFreeze(input));

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.value.tracks[0]?.passthrough.map(({ tick }) => tick)).toEqual(
      [20, 10],
    );
    expect(result.value.conductorEvents.map(({ event }) => event.type)).toEqual(
      ['keySignature', 'marker'],
    );
    expect(result.value.tracks[0]?.passthrough[0]?.event).not.toBe(
      input.tracks[0]?.passthrough[0]?.event,
    );
    const sourceEvent = input.tracks[0]?.passthrough[0]?.event;
    const sourcePayload =
      typeof sourceEvent === 'object' && sourceEvent !== null
        ? (sourceEvent as Record<string, unknown>).payload
        : undefined;
    expect(result.value.tracks[0]?.passthrough[0]?.event.payload).not.toBe(
      sourcePayload,
    );
  });

  test('copies known project fields and drops unknown fields', () => {
    const input = mutableProject();
    Object.assign(input, { ignored: 'project extension' });
    Object.assign(input.space.basis, { ignored: 'basis extension' });
    Object.assign(input.tracks[0]!, { ignored: 'track extension' });
    Object.assign(input.notes[0]!, { ignored: 'note extension' });
    const frozen = deepFreeze(input);
    const result = validateProject(frozen);

    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.value).not.toHaveProperty('ignored');
      expect(result.value.space.basis).not.toHaveProperty('ignored');
      expect(result.value.tracks[0]).not.toHaveProperty('ignored');
      expect(result.value.notes[0]).not.toHaveProperty('ignored');
    }
  });

  test('collects multiple issues in one pass', () => {
    const input = frozenInput((project) => {
      project.schemaVersion = 2;
      project.ppq = 0;
      project.notes[0]!.velocity = 0;
    });
    const result = validateProject(input);

    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.error).toEqual(
        expect.arrayContaining([
          expect.objectContaining({
            path: 'schemaVersion',
            code: 'unsupported-schema-version',
          }),
          expect.objectContaining({ path: 'ppq', code: 'invalid-ppq' }),
          expect.objectContaining({
            path: 'notes[0].velocity',
            code: 'invalid-velocity',
          }),
        ]),
      );
    }
  });

  test('accepts 19 equal steps per period', () => {
    const input = frozenInput((project) => {
      if (project.space.tuning.kind === 'equal-step') {
        project.space.tuning.stepsPerPeriod = 19;
        project.space.tuning.generatorSteps = [5, 7];
      }
    });

    expect(validateProject(input).ok).toBe(true);
  });

  test('accepts non-unit generator ratios', () => {
    const project = mutableProject();
    project.space.tuning = {
      kind: 'generator-ratios',
      originHz: 440,
      generators: [
        { numerator: 3, denominator: 2 },
        { numerator: 5, denominator: 4 },
      ],
    };

    expect(validateProject(deepFreeze(project)).ok).toBe(true);
  });

  test('rejects unit ratios in generator-ratios tunings', () => {
    const project = mutableProject();
    project.space.tuning = {
      kind: 'generator-ratios',
      originHz: 440,
      generators: [
        { numerator: 1, denominator: 1 },
        { numerator: 5, denominator: 4 },
      ],
    };

    expectIssue(project, 'space.tuning.generators[0]', 'unit-generator-ratio');
  });

  test('makeNote validates fields and references without checking duplicate IDs', () => {
    const project = deepFreeze(createProject());
    const note: NoteInput = {
      id: 'note-1',
      trackId: 'track-1',
      pitch: { basisId: 'basis-1', coord: { u: 2, v: -3 } },
      start: 10,
      duration: 20,
      velocity: 100,
    };
    const frozenNote = deepFreeze(note);
    const result = makeNote(frozenNote, project);

    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.value).toEqual(frozenNote);
      expect(result.value).not.toBe(frozenNote);
      expect(result.value.pitch).not.toBe(frozenNote.pitch);
    }
  });

  test.each([
    {
      name: 'rejects empty note IDs',
      input: { id: '' },
      code: 'empty-note-id',
    },
    {
      name: 'rejects empty track IDs',
      input: { trackId: '' },
      code: 'empty-track-id',
    },
    {
      name: 'rejects missing tracks',
      input: { trackId: 'missing' },
      code: 'track-not-found',
    },
    {
      name: 'rejects mismatched bases',
      input: {
        pitch: { basisId: 'other', coord: { u: 0, v: 0 } },
      },
      code: 'basis-mismatch',
    },
    {
      name: 'rejects invalid starts',
      input: { start: -1 },
      code: 'invalid-start',
    },
    {
      name: 'rejects invalid durations',
      input: { duration: 0 },
      code: 'invalid-duration',
    },
    {
      name: 'rejects invalid coordinates',
      input: { pitch: { basisId: 'basis-1', coord: { u: 0.5, v: 0 } } },
      code: 'invalid-coordinate',
    },
    {
      name: 'rejects unsafe note ends',
      input: { start: Number.MAX_SAFE_INTEGER },
      code: 'unsafe-note-end',
    },
    {
      name: 'rejects invalid velocities',
      input: { velocity: 0 },
      code: 'invalid-velocity',
    },
  ])('$name', ({ input, code }) => {
    const note = {
      id: 'new-note',
      trackId: 'track-1',
      pitch: { basisId: 'basis-1', coord: { u: 0, v: 0 } },
      start: 0,
      duration: 1,
      velocity: 96,
      ...input,
    } as NoteInput;
    const result = makeNote(deepFreeze(note), deepFreeze(createProject()));

    expect(result).toMatchObject({
      ok: false,
      error: { code },
    });
  });

  test('exports protocol constants', () => {
    expect(MIDI_NOTE_MAX).toBe(127);
    expect(MIDI_CHANNEL_MAX).toBe(15);
    expect(VELOCITY_MIN).toBe(1);
    expect(VELOCITY_MAX).toBe(127);
    expect(SMF_MAX_PPQ).toBe(32767);
  });
});
