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
  type MidiPitchReference,
} from '../../src/core/pitch';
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
