import { describe, expect, test } from 'vitest';
import {
  makeBasisId,
  makeMidiNote,
  type ScaleDefinition,
  type MusicalSpace,
  type RepresentativeProjection,
} from '../../src/core/model';
import {
  inspectPitchSpace,
  pitchFromMidi,
  pitchOffset,
  pitchToMidi,
  representGridStep,
  resolvePitch,
  scalePitchClasses,
  buildPitchSystem,
  describeStep,
  standardPitchClassInfo,
  standardScaleName,
  stepOffset,
  type MidiPitchReference,
} from '../../src/core/pitch';
import {
  createDefaultPitchSystem,
  createDefaultSpace,
  DEFAULT_PITCH_SYSTEM_DEFINITION,
} from '../../src/composition/defaults';
import { createPitchSystemFixture } from '../fixtures/pitch';
import { createProject, deepFreeze } from '../fixtures/project';

const basisId = makeBasisId('initial-basis');
const otherBasisId = makeBasisId('other-basis');
if (!basisId.ok || !otherBasisId.ok)
  throw new Error('fixture basis ID is invalid');

const initialSpace: MusicalSpace = {
  basis: {
    id: basisId.value,
    generators: [
      { two: -2, three: 1 },
      { two: 2, three: -1 },
    ],
  },
  tuning: {
    kind: 'equal-step',
    originHz: 440,
    periodRatio: { numerator: 2, denominator: 1 },
    stepsPerPeriod: 12,
    generatorSteps: [3, 4],
  },
};

const initialProjection: RepresentativeProjection = {
  basisId: basisId.value,
  horizontalForm: [4, -3],
};

const midiReference: MidiPitchReference = {
  note: 69,
  hz: 440,
  toleranceSemitones: 1e-9,
};

function expectCoordinate(step: number, u: number, v: number, x: number): void {
  const result = representGridStep(
    deepFreeze(initialSpace),
    step,
    deepFreeze(initialProjection),
  );
  expect(result.ok).toBe(true);
  if (result.ok) {
    expect(result.value.coord).toEqual({ u, v });
    expect(4 * result.value.coord.u - 3 * result.value.coord.v).toBe(x);
  }
}

function equalStepSpace(
  generatorSteps: readonly [number, number],
): MusicalSpace {
  return {
    basis: initialSpace.basis,
    tuning: {
      kind: 'equal-step',
      originHz: 440,
      periodRatio: { numerator: 2, denominator: 1 },
      stepsPerPeriod: 12,
      generatorSteps,
    },
  };
}

describe('C02 pitch', () => {
  test('resolves equal-step pitches and selects the expected grid representatives', () => {
    expectCoordinate(0, 0, 0, 0);
    expectCoordinate(1, -1, 1, -7);
    expectCoordinate(-1, 1, -1, 7);
    expectCoordinate(3, 1, 0, 4);
    expectCoordinate(4, 0, 1, -3);
    expectCoordinate(7, 1, 1, 1);
    expectCoordinate(12, 0, 3, -9);
    expectCoordinate(24, 4, 3, 7);

    const sameSound = resolvePitch(
      deepFreeze(initialSpace),
      deepFreeze({ basisId: basisId.value, coord: { u: 4, v: -3 } }),
    );
    expect(sameSound.ok).toBe(true);
    if (sameSound.ok) expect(sameSound.value.stepFromOrigin).toBe(0);
  });

  test('rejects a step not covered by the generator gcd', () => {
    const restrictedSpace: MusicalSpace = {
      ...initialSpace,
      tuning: {
        kind: 'equal-step',
        originHz: 440,
        periodRatio: { numerator: 2, denominator: 1 },
        stepsPerPeriod: 12,
        generatorSteps: [5, 10],
      },
    };
    const reachable = representGridStep(
      deepFreeze(restrictedSpace),
      5,
      deepFreeze(initialProjection),
    );
    const unreachable = representGridStep(
      deepFreeze(restrictedSpace),
      7,
      deepFreeze(initialProjection),
    );

    expect(reachable.ok).toBe(true);
    expect(unreachable).toMatchObject({
      ok: false,
      error: { code: 'UnreachableStep' },
    });
    expect(inspectPitchSpace(deepFreeze(restrictedSpace))).toMatchObject({
      ok: true,
      value: {
        hasDiscreteSteps: true,
        coversAllIntegerSteps: false,
        supportsStandardKeyboard: false,
      },
    });
  });

  test('moves a pitch by the requested MIDI interval and keeps offset symmetry', () => {
    const base = representGridStep(
      deepFreeze(initialSpace),
      5,
      deepFreeze(initialProjection),
    );
    const offset = pitchOffset(
      deepFreeze(initialSpace),
      7,
      deepFreeze(initialProjection),
    );
    const reverse = pitchOffset(
      deepFreeze(initialSpace),
      -7,
      deepFreeze(initialProjection),
    );
    expect(base.ok && offset.ok && reverse.ok).toBe(true);
    if (!base.ok || !offset.ok || !reverse.ok) return;

    const originalMidi = pitchToMidi(
      deepFreeze(initialSpace),
      base.value,
      midiReference,
    );
    const movedMidi = pitchToMidi(
      deepFreeze(initialSpace),
      {
        basisId: base.value.basisId,
        coord: {
          u: base.value.coord.u + offset.value.u,
          v: base.value.coord.v + offset.value.v,
        },
      },
      midiReference,
    );

    expect(originalMidi.ok && movedMidi.ok).toBe(true);
    if (originalMidi.ok && movedMidi.ok)
      expect(movedMidi.value - originalMidi.value).toBe(7);
    expect(reverse.value).toEqual({ u: -offset.value.u, v: -offset.value.v });
    expect(pitchOffset(initialSpace, 0, initialProjection)).toMatchObject({
      ok: true,
      value: { u: 0, v: 0 },
    });
    expect(pitchOffset(initialSpace, 1.5, initialProjection)).toMatchObject({
      ok: false,
      error: { code: 'UnreachableStep' },
    });
  });

  test('describes C-based 12-tone pitch labels around the origin', () => {
    const system = createDefaultPitchSystem();
    const c4 = describeStep(system, 0, null);
    const e4 = describeStep(system, 4, null);
    const b3 = describeStep(system, -1, null);
    const c3 = describeStep(system, -12, null);

    expect(c4).toMatchObject({
      ok: true,
      value: {
        step: 0,
        periodIndex: 4,
        stepInPeriod: 0,
        pitchClassName: 'C',
        noteName: 'C4',
        keyShape: 'white',
        colorIndex: 0,
      },
    });
    expect(e4).toMatchObject({
      ok: true,
      value: {
        step: 4,
        periodIndex: 4,
        stepInPeriod: 4,
        pitchClassName: 'E',
        noteName: 'E4',
        keyShape: 'white',
        colorIndex: 4,
      },
    });
    expect(b3).toMatchObject({
      ok: true,
      value: {
        periodIndex: 3,
        stepInPeriod: 11,
        noteName: 'B3',
      },
    });
    expect(c3).toMatchObject({
      ok: true,
      value: {
        periodIndex: 3,
        stepInPeriod: 0,
        noteName: 'C3',
      },
    });

    const cMajor = describeStep(
      system,
      4,
      deepFreeze({ fifths: 0, mode: 'major' }),
    );
    expect(cMajor).toMatchObject({ ok: true, value: { inScale: true } });
    const cSharp = describeStep(
      system,
      1,
      deepFreeze({ fifths: 0, mode: 'major' }),
    );
    expect(cSharp).toMatchObject({
      ok: true,
      value: { keyShape: 'black', inScale: false },
    });
    expect(describeStep(system, Number.MAX_SAFE_INTEGER)).toMatchObject({
      ok: false,
      error: { code: 'OutOfRange' },
    });
  });

  test('provides periodic steps without 12-tone labels for 19 equal steps', () => {
    const fixture = createPitchSystemFixture({ stepsPerPeriod: 19 });
    const system = buildPitchSystem(
      deepFreeze(fixture.space),
      DEFAULT_PITCH_SYSTEM_DEFINITION,
    );
    expect(system).toMatchObject({
      ok: true,
      value: {
        stepsPerPeriod: 19,
        periodClasses: null,
        standardOrigin: null,
      },
    });
    if (system.ok) {
      expect(
        describeStep(
          system.value,
          -1,
          deepFreeze({ fifths: 0, mode: 'major' }),
        ),
      ).toMatchObject({
        ok: true,
        value: {
          step: -1,
          periodIndex: -1,
          stepInPeriod: 18,
          pitchClassName: null,
          noteName: null,
          keyShape: null,
          colorIndex: null,
          inScale: null,
        },
      });
    }
  });

  test('does not provide discrete labels for a ratio-based tuning', () => {
    const space: MusicalSpace = {
      ...createDefaultSpace(),
      tuning: {
        kind: 'generator-ratios',
        originHz: 440,
        generators: [
          { numerator: 2, denominator: 1 },
          { numerator: 3, denominator: 2 },
        ],
      },
    };
    const built = buildPitchSystem(
      deepFreeze(space),
      DEFAULT_PITCH_SYSTEM_DEFINITION,
    );
    expect(built).toMatchObject({
      ok: true,
      value: {
        log2HzPerStep: null,
        stepsPerPeriod: null,
        editableStepRange: null,
      },
    });
    if (built.ok)
      expect(describeStep(built.value, 0)).toMatchObject({
        ok: false,
        error: { code: 'NonDiscreteSystem' },
      });
  });

  test('keeps generic steps when a 12-tone origin does not align with a name', () => {
    const defaultSpace = deepFreeze(createDefaultSpace());
    const space: MusicalSpace = {
      basis: defaultSpace.basis,
      tuning: {
        kind: 'equal-step',
        originHz: defaultSpace.tuning.originHz * 2 ** (0.1 / 12),
        periodRatio: { numerator: 2, denominator: 1 },
        stepsPerPeriod: 12,
        generatorSteps: [3, 4],
      },
    };
    const system = buildPitchSystem(
      deepFreeze(space),
      DEFAULT_PITCH_SYSTEM_DEFINITION,
    );
    expect(system).toMatchObject({
      ok: true,
      value: { stepsPerPeriod: 12, standardOrigin: null, periodClasses: null },
    });
    if (system.ok)
      expect(describeStep(system.value, 0)).toMatchObject({
        ok: true,
        value: {
          step: 0,
          stepInPeriod: 0,
          pitchClassName: null,
          noteName: null,
          keyShape: null,
          colorIndex: null,
          inScale: null,
        },
      });
  });

  test('exposes the standard class and scale names through the pitch system', () => {
    expect(standardPitchClassInfo(1)).toEqual({
      ok: true,
      value: { name: 'C#', keyShape: 'black', colorIndex: 1 },
    });
    expect(standardPitchClassInfo(12)).toMatchObject({
      ok: false,
      error: { code: 'OutOfRange' },
    });
    expect(standardScaleName(deepFreeze({ fifths: 0, mode: 'major' }))).toEqual(
      {
        ok: true,
        value: 'Cメジャー',
      },
    );
    expect(
      standardScaleName(deepFreeze({ fifths: -7, mode: 'minor' })),
    ).toEqual({
      ok: true,
      value: 'A♭マイナー',
    });
  });

  test('derives the editable step range from configured frequency bounds', () => {
    const system = createDefaultPitchSystem();
    expect(system.editableStepRange).toEqual({ min: -60, max: 67 });
  });

  test('preserves editable boundary steps for rounded origins without admitting detuned steps', () => {
    const roundedSpace = deepFreeze(createProject().space);
    expect(createDefaultPitchSystem(roundedSpace).editableStepRange).toEqual({
      min: -60,
      max: 67,
    });

    const detunedSpace = deepFreeze({
      ...roundedSpace,
      tuning: {
        ...roundedSpace.tuning,
        originHz: roundedSpace.tuning.originHz * 2 ** (0.1 / 12),
      },
    });
    expect(createDefaultPitchSystem(detunedSpace).editableStepRange).toEqual({
      min: -60,
      max: 66,
    });
  });

  test('normalizes a zero frequency bound to positive step zero', () => {
    const space = deepFreeze(createDefaultSpace());
    const definition = deepFreeze({
      nameReference: { frequencyHz: 440, classInPeriod: 9, octave: 4 },
      editableFrequencyRange: {
        minHz: space.tuning.originHz,
        maxHz: space.tuning.originHz * 2,
      },
    });
    const built = buildPitchSystem(space, definition);
    expect(built).toMatchObject({
      ok: true,
      value: { editableStepRange: { min: 0, max: 12 } },
    });
    if (built.ok && built.value.editableStepRange)
      expect(Object.is(built.value.editableStepRange.min, -0)).toBe(false);
  });

  test('rejects malformed definitions and owns frozen copies of valid inputs', () => {
    const space = createDefaultSpace();
    const badDefinition = {
      ...DEFAULT_PITCH_SYSTEM_DEFINITION,
      editableFrequencyRange: { minHz: 440, maxHz: 100 },
    };
    expect(
      buildPitchSystem(deepFreeze(space), deepFreeze(badDefinition)),
    ).toMatchObject({ ok: false, error: { code: 'InvalidDefinition' } });
    const unknownDefinition = {
      ...DEFAULT_PITCH_SYSTEM_DEFINITION,
      unexpected: true,
    };
    expect(
      buildPitchSystem(deepFreeze(space), deepFreeze(unknownDefinition)),
    ).toMatchObject({
      ok: false,
      error: { code: 'InvalidDefinition' },
    });

    const malformedSpace = {
      basis: space.basis,
      tuning: { kind: 'equal-step', originHz: 440 },
    } as unknown as MusicalSpace;
    expect(
      buildPitchSystem(
        deepFreeze(malformedSpace),
        DEFAULT_PITCH_SYSTEM_DEFINITION,
      ),
    ).toMatchObject({ ok: false, error: { code: 'InvalidSpace' } });

    const mutableDefinition = {
      nameReference: { frequencyHz: 440, classInPeriod: 9, octave: 4 },
      editableFrequencyRange: { minHz: 8, maxHz: 13000 },
    };
    const built = buildPitchSystem(deepFreeze(space), mutableDefinition);
    expect(built.ok).toBe(true);
    mutableDefinition.nameReference.frequencyHz = 1;
    if (built.ok) {
      expect(built.value.definition.nameReference.frequencyHz).toBe(440);
      expect(Object.isFrozen(built.value)).toBe(true);
      expect(Object.isFrozen(built.value.definition)).toBe(true);
      expect(Object.isFrozen(built.value.definition.nameReference)).toBe(true);
      expect(Object.isFrozen(built.value.editableStepRange)).toBe(true);
      expect(Object.isFrozen(built.value.periodClasses)).toBe(true);
      expect(Object.isFrozen(built.value.periodClasses?.[0])).toBe(true);
    }
  });

  test('moves by exact lattice steps for 12-tone and 19-tone systems', () => {
    const projection = deepFreeze({
      basisId: createDefaultSpace().basis.id,
      horizontalForm: [4, -3] as const,
    });
    const space12 = deepFreeze(createDefaultSpace());
    const legacy = pitchOffset(space12, 12, projection);
    const offset12 = stepOffset(space12, 12, projection);
    expect(offset12).toEqual(legacy);
    expect(offset12).toEqual({ ok: true, value: { u: 0, v: 3 } });
    const reverse12 = stepOffset(space12, -12, projection);
    expect(reverse12.ok && reverse12.value.u === 0).toBe(true);
    expect(reverse12.ok && reverse12.value.v).toBe(-3);

    const fixture = createPitchSystemFixture({ stepsPerPeriod: 19 });
    const offset19 = stepOffset(
      deepFreeze(fixture.space),
      19,
      deepFreeze(fixture.projection),
    );
    expect(offset19.ok).toBe(true);
    if (offset19.ok) {
      const pitch = {
        basisId: fixture.space.basis.id,
        coord: offset19.value,
      };
      expect(
        resolvePitch(deepFreeze(fixture.space), deepFreeze(pitch)),
      ).toMatchObject({
        ok: true,
        value: { stepFromOrigin: 19 },
      });
    }
  });

  test('supports negative and one-sided generator steps', () => {
    const negativeA = representGridStep(
      deepFreeze(equalStepSpace([-3, 4])),
      1,
      deepFreeze(initialProjection),
    );
    const negativeB = representGridStep(
      deepFreeze(equalStepSpace([3, -4])),
      1,
      deepFreeze(initialProjection),
    );
    const zeroA = representGridStep(
      deepFreeze(equalStepSpace([0, 4])),
      4,
      deepFreeze(initialProjection),
    );
    const zeroB = representGridStep(
      deepFreeze(equalStepSpace([3, 0])),
      3,
      deepFreeze(initialProjection),
    );

    expect(negativeA).toMatchObject({
      ok: true,
      value: { coord: { u: 1, v: 1 } },
    });
    expect(negativeB).toMatchObject({
      ok: true,
      value: { coord: { u: -1, v: -1 } },
    });
    expect(zeroA).toMatchObject({
      ok: true,
      value: { coord: { u: 1, v: 1 } },
    });
    expect(zeroB).toMatchObject({
      ok: true,
      value: { coord: { u: 1, v: 1 } },
    });
  });

  test('resolves generator ratios continuously without inventing discrete steps', () => {
    const justSpace: MusicalSpace = {
      ...initialSpace,
      tuning: {
        kind: 'generator-ratios',
        originHz: 100,
        generators: [
          { numerator: 2, denominator: 1 },
          { numerator: 3, denominator: 1 },
        ],
      },
    };
    const octave = resolvePitch(
      deepFreeze(justSpace),
      deepFreeze({ basisId: basisId.value, coord: { u: 1, v: 0 } }),
    );
    const fifthRatio = resolvePitch(
      deepFreeze(justSpace),
      deepFreeze({ basisId: basisId.value, coord: { u: 0, v: 1 } }),
    );

    expect(octave.ok).toBe(true);
    expect(fifthRatio.ok).toBe(true);
    if (octave.ok) {
      expect(octave.value.frequencyHz).toBeCloseTo(200);
      expect(octave.value.stepFromOrigin).toBeNull();
    }
    if (fifthRatio.ok) {
      expect(fifthRatio.value.frequencyHz).toBeCloseTo(300);
      expect(fifthRatio.value.stepFromOrigin).toBeNull();
    }
    expect(inspectPitchSpace(deepFreeze(justSpace))).toMatchObject({
      ok: true,
      value: {
        hasDiscreteSteps: false,
        coversAllIntegerSteps: false,
        supportsStandardKeyboard: false,
      },
    });
    expect(
      representGridStep(
        deepFreeze(justSpace),
        1,
        deepFreeze(initialProjection),
      ),
    ).toMatchObject({ ok: false, error: { code: 'NoDiscreteSteps' } });
  });

  test('keeps the 19-EDO and pure-ratio reference differences exact', () => {
    const difference = { u: 19, v: -12 };
    const samePitch19 = resolvePitch(
      deepFreeze(equalStepSpace([12, 19])),
      deepFreeze({ basisId: basisId.value, coord: difference }),
    );
    const adjacentPitch19 = resolvePitch(
      deepFreeze(equalStepSpace([19, 30])),
      deepFreeze({ basisId: basisId.value, coord: difference }),
    );
    const justRatio = resolvePitch(
      deepFreeze({
        ...initialSpace,
        tuning: {
          kind: 'generator-ratios' as const,
          originHz: 1,
          generators: [
            { numerator: 2, denominator: 1 },
            { numerator: 3, denominator: 1 },
          ] as const,
        },
      }),
      deepFreeze({ basisId: basisId.value, coord: difference }),
    );

    expect(samePitch19).toMatchObject({
      ok: true,
      value: { stepFromOrigin: 0 },
    });
    expect(adjacentPitch19).toMatchObject({
      ok: true,
      value: { stepFromOrigin: 1 },
    });
    expect(justRatio.ok).toBe(true);
    if (justRatio.ok) {
      expect(justRatio.value.frequencyHz).toBeCloseTo(2 ** 19 / 3 ** 12, 10);
    }
  });

  test('reports basis mismatch and degenerate cycle projections', () => {
    const mismatch = resolvePitch(
      deepFreeze(initialSpace),
      deepFreeze({ basisId: otherBasisId.value, coord: { u: 0, v: 0 } }),
    );
    const degenerate = representGridStep(
      deepFreeze(initialSpace),
      1,
      deepFreeze({ basisId: basisId.value, horizontalForm: [3, 4] as const }),
    );

    expect(mismatch).toMatchObject({
      ok: false,
      error: { code: 'BasisMismatch' },
    });
    expect(degenerate).toMatchObject({
      ok: false,
      error: { code: 'DegenerateProjection' },
    });
  });

  test('reports unsafe resolved steps as OutOfRange', () => {
    const result = resolvePitch(
      deepFreeze(initialSpace),
      deepFreeze({
        basisId: basisId.value,
        coord: { u: Number.MAX_SAFE_INTEGER, v: Number.MAX_SAFE_INTEGER },
      }),
    );
    expect(result).toMatchObject({
      ok: false,
      error: { code: 'OutOfRange' },
    });
  });

  test('maps A4 and all tested pitches through the standard MIDI reference', () => {
    const note = makeMidiNote(69);
    expect(note.ok).toBe(true);
    if (!note.ok) return;

    const pitch = pitchFromMidi(
      deepFreeze(initialSpace),
      note.value,
      deepFreeze(midiReference),
      deepFreeze(initialProjection),
    );
    expect(pitch.ok).toBe(true);
    if (!pitch.ok) return;

    const resolved = resolvePitch(deepFreeze(initialSpace), pitch.value);
    const roundTrip = pitchToMidi(
      deepFreeze(initialSpace),
      pitch.value,
      deepFreeze(midiReference),
    );
    expect(resolved.ok).toBe(true);
    if (resolved.ok) {
      expect(resolved.value.frequencyHz).toBeCloseTo(440, 10);
      expect(resolved.value.stepFromOrigin).toBe(0);
    }
    expect(roundTrip).toEqual({ ok: true, value: note.value });
  });

  test('uses the lower X candidate when representatives are equally distant', () => {
    const result = representGridStep(
      deepFreeze(initialSpace),
      6,
      deepFreeze({ basisId: basisId.value, horizontalForm: [2, 0] as const }),
    );
    expect(result).toMatchObject({
      ok: true,
      value: { coord: { u: -2, v: 3 } },
    });
  });

  test('maps an origin at A4 to MIDI 69 and rejects nonstandard tunings', () => {
    const note = makeMidiNote(69);
    expect(note.ok).toBe(true);
    if (!note.ok) return;
    const mapped = pitchFromMidi(
      deepFreeze(initialSpace),
      note.value,
      deepFreeze(midiReference),
      deepFreeze(initialProjection),
    );
    expect(mapped).toMatchObject({ ok: true });

    const unsupported = pitchFromMidi(
      deepFreeze({
        ...initialSpace,
        tuning: {
          ...initialSpace.tuning,
          stepsPerPeriod: 19,
        },
      }),
      note.value,
      deepFreeze(midiReference),
      deepFreeze(initialProjection),
    );
    expect(unsupported).toMatchObject({
      ok: false,
      error: { code: 'UnsupportedTuning' },
    });
  });

  test('rejects MIDI references whose origin does not land on a standard note', () => {
    const space = deepFreeze({
      ...initialSpace,
      tuning: {
        ...initialSpace.tuning,
        originHz: 440 * 2 ** (0.25 / 12),
      },
    });
    const originPitch = deepFreeze({
      basisId: basisId.value,
      coord: { u: 0, v: 0 },
    });
    const note = makeMidiNote(69);
    expect(note.ok).toBe(true);
    if (!note.ok) return;
    const fromMidi = pitchFromMidi(
      space,
      note.value,
      deepFreeze(midiReference),
      deepFreeze(initialProjection),
    );
    const toMidi = pitchToMidi(space, originPitch, deepFreeze(midiReference));
    expect(fromMidi).toMatchObject({
      ok: false,
      error: { code: 'UnsupportedTuning' },
    });
    expect(toMidi).toMatchObject({
      ok: false,
      error: { code: 'UnsupportedTuning' },
    });
  });

  test('rejects pitches outside the MIDI note range', () => {
    const result = pitchToMidi(
      deepFreeze(initialSpace),
      deepFreeze({ basisId: basisId.value, coord: { u: 25, v: 0 } }),
      deepFreeze(midiReference),
    );
    expect(result).toMatchObject({
      ok: false,
      error: { code: 'OutOfMidiRange' },
    });
  });

  test.each([
    [-7, [1, 3, 4, 6, 8, 10, 11]],
    [-6, [1, 3, 5, 6, 8, 10, 11]],
    [-5, [0, 1, 3, 5, 6, 8, 10]],
    [-4, [0, 1, 3, 5, 7, 8, 10]],
    [-3, [0, 2, 3, 5, 7, 8, 10]],
    [-2, [0, 2, 3, 5, 7, 9, 10]],
    [-1, [0, 2, 4, 5, 7, 9, 10]],
    [0, [0, 2, 4, 5, 7, 9, 11]],
    [1, [0, 2, 4, 6, 7, 9, 11]],
    [2, [1, 2, 4, 6, 7, 9, 11]],
    [3, [1, 2, 4, 6, 8, 9, 11]],
    [4, [1, 3, 4, 6, 8, 9, 11]],
    [5, [1, 3, 4, 6, 8, 10, 11]],
    [6, [1, 3, 5, 6, 8, 10, 11]],
    [7, [0, 1, 3, 5, 6, 8, 10]],
  ] as const)(
    'derives the pitch classes for %i fifths',
    (fifths, pitchClasses) => {
      const result = scalePitchClasses(deepFreeze({ fifths, mode: 'major' }));
      expect(result).toEqual({ ok: true, value: pitchClasses });
    },
  );

  test('derives the C minor pitch classes from the C major pitch classes', () => {
    const result = scalePitchClasses(
      deepFreeze({ fifths: 0, mode: 'minor' as const }),
    );
    expect(result).toEqual({ ok: true, value: [0, 2, 4, 5, 7, 9, 11] });
  });

  test('treats enharmonic key signatures and modes as the same pitch-class set', () => {
    const pitchClasses = (
      fifths: number,
      mode: 'major' | 'minor' = 'major',
    ) => {
      const result = scalePitchClasses(deepFreeze({ fifths, mode }));
      if (!result.ok) throw new Error('fixture scale is invalid');
      return result.value;
    };

    expect(pitchClasses(7)).toEqual(pitchClasses(-5));
    expect(pitchClasses(6)).toEqual(pitchClasses(-6));
    expect(pitchClasses(-7)).toEqual(pitchClasses(5));
    for (let fifths = -7; fifths <= 7; fifths += 1)
      expect(pitchClasses(fifths, 'major')).toEqual(
        pitchClasses(fifths, 'minor'),
      );
  });

  test('returns sorted unique pitch classes and rejects invalid scale definitions', () => {
    const result = scalePitchClasses(deepFreeze({ fifths: 3, mode: 'major' }));
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.value).toEqual(
        [...result.value].sort((left, right) => left - right),
      );
      expect(new Set(result.value).size).toBe(7);
      expect(result.value).toHaveLength(7);
      expect(Object.isFrozen(result.value)).toBe(true);
    }

    const invalidScales = [
      { fifths: 8, mode: 'major' },
      { fifths: 0.5, mode: 'major' },
      { fifths: 0, mode: 'dorian' },
      { fifths: 0, mode: 'major', extra: true },
    ];
    for (const scale of invalidScales)
      expect(
        scalePitchClasses(deepFreeze(scale as unknown as ScaleDefinition)),
      ).toMatchObject({ ok: false, error: { code: 'InvalidScale' } });
  });

  test('derives a negatively transposed key signature without negative zero', () => {
    const result = scalePitchClasses(
      deepFreeze({ fifths: -1, mode: 'major' as const }),
    );
    expect(result).toEqual({
      ok: true,
      value: [0, 2, 4, 5, 7, 9, 10],
    });
    if (!result.ok) return;
    for (const pitchClass of result.value)
      expect(Object.is(pitchClass, -0)).toBe(false);
  });

  test('scale-map differences do not affect MIDI representative coordinates', () => {
    const base = createProject();
    const projection = deepFreeze({
      basisId: base.space.basis.id,
      horizontalForm: initialProjection.horizontalForm,
    });
    const reference = deepFreeze({
      note: 60,
      hz: base.space.tuning.originHz,
      toleranceSemitones: 1e-9,
    });
    const projects = [
      deepFreeze({ ...base, scaleMap: [] }),
      deepFreeze({
        ...base,
        scaleMap: [
          {
            at: 0 as (typeof base.notes)[number]['start'],
            scale: { fifths: 4, mode: 'minor' as const },
          },
        ],
      }),
    ];

    for (let midiValue = 0; midiValue <= 127; midiValue += 1) {
      const midi = makeMidiNote(midiValue);
      if (!midi.ok) throw new Error('fixture MIDI note is invalid');
      const coordinates = projects.map((project) => {
        const mapped = pitchFromMidi(
          deepFreeze(project.space),
          midi.value,
          reference,
          projection,
        );
        if (!mapped.ok)
          throw new Error(
            `fixture MIDI pitch ${midiValue}: ${mapped.error.code}`,
          );
        return mapped.value.coord;
      });
      expect(coordinates[0]).toEqual(coordinates[1]);
    }
  });
});
