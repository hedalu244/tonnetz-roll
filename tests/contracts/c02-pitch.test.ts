import { describe, expect, test } from 'vitest';
import {
  makeMidiNote,
  type ScaleDefinition,
  type MusicalSpace,
  type RepresentativeProjection,
} from '../../src/core/model';
import {
  buildTonnetzTransform,
  resolveTonnetzShape,
} from '../../src/core/geometry';
import {
  DEFAULT_TONNETZ_DEFORMATION,
  DEFAULT_TONNETZ_SHAPE_PRESETS,
} from '../../src/composition/defaults';
import {
  inspectPitchSpace,
  monzoLog2Sizes,
  representGridStep,
  resolvePitch,
  samePitchPeriod,
  fifthChainRange,
  closeFifthChain,
  formatPythagoreanPitchClass,
  scalePitchClasses,
  buildPitchSystem,
  describeStep,
  spellPitchClass,
  standardPitchClassInfo,
  standardScaleName,
  stepOffset,
  intervalFromName,
  isPerfectIntervalNumber,
  nameInterval,
} from '../../src/core/pitch';
import {
  pitchFromMidi,
  pitchToMidi,
  type MidiPitchReference,
} from '../../src/core/midi';
import {
  createDefaultPitchSystem,
  createDefaultSpace,
  DEFAULT_PITCH_SYSTEM_DEFINITION,
} from '../../src/composition/defaults';
import { createPitchSystemFixture } from '../fixtures/pitch';
import { createProject, deepFreeze } from '../fixtures/project';
import {
  SPELLED_ORTHOGONAL_SHAPE,
  SPELLED_TRIANGULAR_SHAPE,
} from '../fixtures/tonnetz-shapes';

const initialSpace: MusicalSpace = {
  tuning: {
    kind: 'equal-step',
    originHz: 440,
    periodRatio: { numerator: 2, denominator: 1 },
    stepsPerPeriod: 12,
    generatorSteps: [12, 19],
  },
};

const initialProjection: RepresentativeProjection = {
  horizontalForm: { two: 3.5, three: 4.5 },
};

const midiReference: MidiPitchReference = {
  note: 69,
  hz: 440,
  toleranceSemitones: 1e-9,
};

const knownIntervals = [
  [
    { two: 0, three: 0 },
    { direction: 'up', number: 1, alteration: 0 },
  ],
  [
    { two: -3, three: 2 },
    { direction: 'up', number: 2, alteration: 0 },
  ],
  [
    { two: 8, three: -5 },
    { direction: 'up', number: 2, alteration: -1 },
  ],
  [
    { two: 5, three: -3 },
    { direction: 'up', number: 3, alteration: -1 },
  ],
  [
    { two: -6, three: 4 },
    { direction: 'up', number: 3, alteration: 0 },
  ],
  [
    { two: 13, three: -8 },
    { direction: 'up', number: 4, alteration: -1 },
  ],
  [
    { two: 2, three: -1 },
    { direction: 'up', number: 4, alteration: 0 },
  ],
  [
    { two: -9, three: 6 },
    { direction: 'up', number: 4, alteration: 1 },
  ],
  [
    { two: 10, three: -6 },
    { direction: 'up', number: 5, alteration: -1 },
  ],
  [
    { two: -1, three: 1 },
    { direction: 'up', number: 5, alteration: 0 },
  ],
  [
    { two: 18, three: -11 },
    { direction: 'up', number: 6, alteration: -2 },
  ],
  [
    { two: 1, three: 0 },
    { direction: 'up', number: 8, alteration: 0 },
  ],
  [
    { two: 6, three: -3 },
    { direction: 'up', number: 10, alteration: -1 },
  ],
  [
    { two: -11, three: 7 },
    { direction: 'up', number: 1, alteration: 1 },
  ],
  [
    { two: 11, three: -7 },
    { direction: 'up', number: 1, alteration: -1 },
  ],
  [
    { two: -22, three: 14 },
    { direction: 'up', number: 1, alteration: 2 },
  ],
  [
    { two: -19, three: 12 },
    { direction: 'down', number: 2, alteration: -2 },
  ],
  [
    { two: 19, three: -12 },
    { direction: 'up', number: 2, alteration: -2 },
  ],
] as const;

function expectMonzo(
  step: number,
  two: number,
  three: number,
  x: number,
): void {
  const result = representGridStep(
    deepFreeze(initialSpace),
    step,
    deepFreeze(initialProjection),
  );
  expect(result.ok).toBe(true);
  if (result.ok) {
    expect(result.value).toEqual({ two, three });
    expect(3.5 * result.value.two + 4.5 * result.value.three).toBe(x);
  }
}

function equalStepSpace(
  generatorSteps: readonly [number, number],
  stepsPerPeriod = 12,
): MusicalSpace {
  return {
    tuning: {
      kind: 'equal-step',
      originHz: 440,
      periodRatio: { numerator: 2, denominator: 1 },
      stepsPerPeriod,
      generatorSteps,
    },
  };
}

describe('C02 pitch', () => {
  test.each(knownIntervals)(
    'converts known interval %j to its name and back',
    (monzo, name) => {
      const frozenMonzo = deepFreeze(monzo);
      const frozenName = deepFreeze(name);
      expect(nameInterval(frozenMonzo)).toEqual({
        ok: true,
        value: frozenName,
      });
      expect(intervalFromName(frozenName)).toEqual({
        ok: true,
        value: frozenMonzo,
      });
      expect(isPerfectIntervalNumber(name.number)).toBe(
        [1, 4, 5].includes(((name.number - 1) % 7) + 1),
      );
    },
  );

  test('rejects invalid interval names and unsafe monzos', () => {
    for (const name of [
      { direction: 'up', number: 0, alteration: 0 },
      { direction: 'up', number: 1.5, alteration: 0 },
      { direction: 'up', number: Number.MAX_SAFE_INTEGER + 1, alteration: 0 },
      { direction: 'up', number: 2, alteration: Number.MAX_SAFE_INTEGER + 1 },
    ] as const) {
      expect(intervalFromName(deepFreeze(name))).toMatchObject({
        ok: false,
        error: { code: 'InvalidIntervalName' },
      });
    }
    expect(
      nameInterval(deepFreeze({ two: Number.MAX_SAFE_INTEGER + 1, three: 0 })),
    ).toMatchObject({ ok: false, error: { code: 'OutOfRange' } });
  });

  test('resolves equal-step pitches and selects the expected grid representatives', () => {
    expectMonzo(0, 0, 0, 0);
    expectMonzo(1, 8, -5, 5.5);
    expectMonzo(-1, -8, 5, -5.5);
    expectMonzo(3, 5, -3, 4);
    expectMonzo(4, -6, 4, -3);
    expectMonzo(7, -1, 1, 1);
    expectMonzo(12, 1, 0, 3.5);
    expectMonzo(24, -17, 12, -5.5);

    const sameSound = resolvePitch(
      deepFreeze(initialSpace),
      deepFreeze({ two: 19, three: -12 }),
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
    const offset = stepOffset(
      deepFreeze(initialSpace),
      7,
      deepFreeze(initialProjection),
    );
    const reverse = stepOffset(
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
        two: base.value.two + offset.value.two,
        three: base.value.three + offset.value.three,
      },
      midiReference,
    );

    expect(originalMidi.ok && movedMidi.ok).toBe(true);
    if (originalMidi.ok && movedMidi.ok)
      expect(movedMidi.value - originalMidi.value).toBe(7);
    expect(reverse.value).toEqual({
      two: -offset.value.two,
      three: -offset.value.three,
    });
    expect(stepOffset(initialSpace, 0, initialProjection)).toMatchObject({
      ok: true,
      value: { two: 0, three: 0 },
    });
    expect(stepOffset(initialSpace, 1.5, initialProjection)).toMatchObject({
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

  test('spells pitch classes from their fifths position in a C-based system', () => {
    const system = createDefaultPitchSystem();
    const examples = [
      [{ two: 0, three: 0 }, 'C'],
      [{ two: -1, three: 1 }, 'G'],
      [{ two: 2, three: -1 }, 'F'],
      [{ two: -9, three: 6 }, 'F♯'],
      [{ two: 10, three: -6 }, 'G♭'],
      [{ two: 8, three: -5 }, 'D♭'],
      [{ two: -3, three: 2 }, 'D'],
      [{ two: 16, three: -10 }, 'E♭♭'],
      [{ two: -17, three: 11 }, 'E♯'],
      [{ two: -18, three: 12 }, 'B♯'],
      [{ two: 19, three: -12 }, 'D♭♭'],
      [{ two: 13, three: -8 }, 'F♭'],
    ] as const;

    for (const [pitch, expected] of examples) {
      expect(spellPitchClass(system, deepFreeze(pitch))).toBe(expected);
    }
    for (let octave = -20; octave <= 20; octave += 1) {
      expect(
        spellPitchClass(system, deepFreeze({ two: -1 + octave, three: 1 })),
      ).toBe('G');
    }
    expect(spellPitchClass(system, deepFreeze({ two: 0, three: 40 }))).toBe(
      'B♯×5',
    );
    expect(spellPitchClass(system, deepFreeze({ two: 0, three: 34 }))).toBe(
      'F♯×5',
    );
    expect(spellPitchClass(system, deepFreeze({ two: 0, three: -36 }))).toBe(
      'F♭×5',
    );
    expect(spellPitchClass(system, deepFreeze({ two: 0, three: 27 }))).toBe(
      'F♯♯♯♯',
    );
    expect(
      spellPitchClass(system, deepFreeze({ two: 0, three: 1.5 })),
    ).toBeNull();

    const shifted = buildPitchSystem(
      deepFreeze(createDefaultSpace()),
      deepFreeze({
        ...DEFAULT_PITCH_SYSTEM_DEFINITION,
        nameReference: {
          ...DEFAULT_PITCH_SYSTEM_DEFINITION.nameReference,
          classInPeriod: 8,
        },
      }),
    );
    expect(shifted.ok).toBe(true);
    if (shifted.ok)
      expect(
        spellPitchClass(shifted.value, deepFreeze({ two: 0, three: 0 })),
      ).toBeNull();

    const fixture19 = createPitchSystemFixture({ stepsPerPeriod: 19 });
    const system19 = buildPitchSystem(
      deepFreeze(fixture19.space),
      DEFAULT_PITCH_SYSTEM_DEFINITION,
    );
    expect(system19.ok).toBe(true);
    if (system19.ok)
      expect(
        spellPitchClass(system19.value, deepFreeze({ two: 0, three: 0 })),
      ).toBeNull();
  });

  test('selects fifth-chain spellings from the same-pitch period', () => {
    expect(fifthChainRange(deepFreeze(initialSpace))).toEqual({
      ok: true,
      value: { length: 12, minStart: -6, maxStart: -1 },
    });
    expect(fifthChainRange(deepFreeze(equalStepSpace([17, 27], 17)))).toEqual({
      ok: true,
      value: { length: 17, minStart: -11, maxStart: -1 },
    });
    expect(fifthChainRange(deepFreeze(equalStepSpace([19, 30], 19)))).toEqual({
      ok: true,
      value: { length: 19, minStart: -13, maxStart: -1 },
    });
    expect(fifthChainRange(deepFreeze(equalStepSpace([31, 49], 31)))).toEqual({
      ok: true,
      value: { length: 31, minStart: -25, maxStart: -1 },
    });
    expect(fifthChainRange(deepFreeze(equalStepSpace([0, 4])))).toMatchObject({
      ok: false,
      error: { code: 'OutOfRange' },
    });
    expect(
      fifthChainRange(
        deepFreeze({
          ...initialSpace,
          tuning: {
            kind: 'generator-ratios' as const,
            originHz: 440,
            generators: [
              { numerator: 2, denominator: 1 },
              { numerator: 3, denominator: 1 },
            ] as const,
          },
        }),
      ),
    ).toMatchObject({ ok: false, error: { code: 'NoDiscreteSteps' } });
  });

  test('closes fifth chains without changing pitch and formats independently of tuning', () => {
    const range = fifthChainRange(deepFreeze(initialSpace));
    expect(range.ok).toBe(true);
    if (!range.ok) return;

    const original = deepFreeze({ two: 7, three: 23 });
    const closed = closeFifthChain(deepFreeze(initialSpace), original, -6);
    expect(closed).toEqual({ ok: true, value: { two: 45, three: -1 } });
    if (!closed.ok) return;
    const period = samePitchPeriod(deepFreeze(initialSpace));
    expect(period.ok).toBe(true);
    if (!period.ok) return;
    expect(
      resolvePitch(deepFreeze(initialSpace), deepFreeze(closed.value)),
    ).toMatchObject({
      ok: true,
      value: { stepFromOrigin: 45 * 12 - 19 },
    });
    expect(
      closeFifthChain(
        deepFreeze(initialSpace),
        deepFreeze({
          two: original.two + period.value.two,
          three: original.three + period.value.three,
        }),
        -6,
      ),
    ).toEqual(closed);
    expect(
      formatPythagoreanPitchClass(deepFreeze({ two: 123, three: -6 })),
    ).toEqual({
      ok: true,
      value: 'G♭',
    });
    expect(
      formatPythagoreanPitchClass(deepFreeze({ two: 0, three: 40 })),
    ).toEqual({
      ok: true,
      value: 'B♯×5',
    });
    expect(Object.isFrozen(closed.value)).toBe(true);
  });

  test.each([
    [-6, ['G♭', 'D♭', 'A♭', 'E♭', 'B♭']],
    [-5, ['F♯', 'D♭', 'A♭', 'E♭', 'B♭']],
    [-4, ['F♯', 'C♯', 'A♭', 'E♭', 'B♭']],
    [-3, ['F♯', 'C♯', 'G♯', 'E♭', 'B♭']],
    [-2, ['F♯', 'C♯', 'G♯', 'D♯', 'B♭']],
    [-1, ['F♯', 'C♯', 'G♯', 'D♯', 'A♯']],
  ] as const)(
    'closes five enharmonic pitches into the chain starting at %i',
    (start, expected) => {
      const inputThree = [-6, -5, -4, -3, -2];
      const spellings = inputThree.map((three) => {
        const closed = closeFifthChain(
          deepFreeze(initialSpace),
          deepFreeze({ two: 0, three }),
          start,
        );
        expect(closed.ok).toBe(true);
        if (!closed.ok) return null;
        const formatted = formatPythagoreanPitchClass(deepFreeze(closed.value));
        expect(formatted.ok).toBe(true);
        return formatted.ok ? formatted.value : null;
      });
      expect(spellings).toEqual(expected);
    },
  );

  test.each([
    [
      equalStepSpace([17, 27], 17),
      -11,
      { two: 0, three: -12 },
      { two: -27, three: 5 },
      'B',
    ],
    [
      equalStepSpace([19, 30], 19),
      -13,
      { two: 0, three: 0 },
      { two: 0, three: 0 },
      'C',
    ],
    [
      equalStepSpace([31, 49], 31),
      -25,
      { two: 0, three: -30 },
      { two: -49, three: 1 },
      'G',
    ],
  ] as const)(
    'closes and formats a non-12-period chain from %i',
    (space, start, pitch, expected, spelling) => {
      const closed = closeFifthChain(
        deepFreeze(space),
        deepFreeze(pitch),
        start,
      );
      expect(closed).toEqual({ ok: true, value: expected });
      expect(
        closed.ok
          ? formatPythagoreanPitchClass(deepFreeze(closed.value))
          : closed,
      ).toEqual({ ok: true, value: spelling });
    },
  );

  test('handles positive and reduced fifth periods, short chains, and arbitrary starts', () => {
    expect(fifthChainRange(deepFreeze(equalStepSpace([-17, 27])))).toEqual({
      ok: true,
      value: { length: 17, minStart: -11, maxStart: -1 },
    });
    expect(fifthChainRange(deepFreeze(equalStepSpace([24, 38])))).toEqual({
      ok: true,
      value: { length: 12, minStart: -6, maxStart: -1 },
    });
    expect(fifthChainRange(deepFreeze(equalStepSpace([5, 7])))).toEqual({
      ok: true,
      value: { length: 5, minStart: -1, maxStart: -1 },
    });
    expect(
      closeFifthChain(
        deepFreeze(equalStepSpace([12, 19])),
        deepFreeze({ two: 0, three: Number.MAX_SAFE_INTEGER }),
        Number.MAX_SAFE_INTEGER,
      ),
    ).toEqual({
      ok: true,
      value: { two: 0, three: Number.MAX_SAFE_INTEGER },
    });
  });

  test('rejects invalid fifth-chain coordinates and unsafe translated exponents', () => {
    expect(
      closeFifthChain(
        deepFreeze(initialSpace),
        deepFreeze({ two: 0, three: 0 }),
        0.5,
      ),
    ).toMatchObject({ ok: false, error: { code: 'OutOfRange' } });
    expect(
      closeFifthChain(
        deepFreeze(initialSpace),
        deepFreeze({ two: Number.MAX_SAFE_INTEGER, three: 0 }),
        Number.MAX_SAFE_INTEGER,
      ),
    ).toMatchObject({ ok: false, error: { code: 'OutOfRange' } });
    expect(
      formatPythagoreanPitchClass(
        deepFreeze({ two: 0, three: Number.MAX_SAFE_INTEGER + 1 }),
      ),
    ).toMatchObject({ ok: false, error: { code: 'OutOfRange' } });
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
      tuning: {
        kind: 'equal-step',
        originHz: defaultSpace.tuning.originHz * 2 ** (0.1 / 12),
        periodRatio: { numerator: 2, denominator: 1 },
        stepsPerPeriod: 12,
        generatorSteps: [12, 19],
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
      horizontalForm: { two: 3.5, three: 4.5 },
    });
    const space12 = deepFreeze(createDefaultSpace());
    const offset12 = stepOffset(space12, 12, projection);
    expect(offset12).toEqual({ ok: true, value: { two: 1, three: 0 } });
    const reverse12 = stepOffset(space12, -12, projection);
    expect(reverse12).toEqual({ ok: true, value: { two: -1, three: 0 } });

    const fixture = createPitchSystemFixture({ stepsPerPeriod: 19 });
    const offset19 = stepOffset(
      deepFreeze(fixture.space),
      19,
      deepFreeze(fixture.projection),
    );
    expect(offset19.ok).toBe(true);
    if (offset19.ok) {
      expect(
        resolvePitch(deepFreeze(fixture.space), deepFreeze(offset19.value)),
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
      value: { two: 1, three: 1 },
    });
    expect(negativeB).toMatchObject({
      ok: true,
      value: { two: -1, three: -1 },
    });
    expect(zeroA).toMatchObject({
      ok: true,
      value: { two: -1, three: 1 },
    });
    expect(zeroB).toMatchObject({
      ok: true,
      value: { two: 1, three: -1 },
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
      deepFreeze({ two: 1, three: 0 }),
    );
    const threeRatio = resolvePitch(
      deepFreeze(justSpace),
      deepFreeze({ two: 0, three: 1 }),
    );
    const pureFifth = resolvePitch(
      deepFreeze(justSpace),
      deepFreeze({ two: -1, three: 1 }),
    );

    expect(octave.ok).toBe(true);
    expect(threeRatio.ok).toBe(true);
    expect(pureFifth.ok).toBe(true);
    if (octave.ok) {
      expect(octave.value.frequencyHz).toBeCloseTo(200);
      expect(octave.value.stepFromOrigin).toBeNull();
    }
    if (threeRatio.ok) {
      expect(threeRatio.value.frequencyHz).toBeCloseTo(300);
      expect(threeRatio.value.stepFromOrigin).toBeNull();
    }
    if (pureFifth.ok) {
      expect(pureFifth.value.frequencyHz).toBeCloseTo(150);
      expect(pureFifth.value.stepFromOrigin).toBeNull();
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
    const difference = { two: 19, three: -12 };
    const samePitch19 = resolvePitch(
      deepFreeze(equalStepSpace([12, 19])),
      deepFreeze(difference),
    );
    const adjacentPitch19 = resolvePitch(
      deepFreeze(equalStepSpace([19, 30])),
      deepFreeze(difference),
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
      deepFreeze(difference),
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

  test('uses 19-average generator steps directly for monzo pitches', () => {
    const space19 = deepFreeze(equalStepSpace([19, 30], 19));
    for (const [pitch, step] of [
      [{ two: -1, three: 1 }, 11],
      [{ two: -6, three: 4 }, 6],
      [{ two: 5, three: -3 }, 5],
    ] as const) {
      expect(resolvePitch(space19, deepFreeze(pitch))).toMatchObject({
        ok: true,
        value: { stepFromOrigin: step },
      });
    }
  });

  test('reports degenerate cycle projections', () => {
    const degenerate = representGridStep(
      deepFreeze(initialSpace),
      1,
      deepFreeze({ horizontalForm: { two: 12, three: 19 } }),
    );

    expect(degenerate).toMatchObject({
      ok: false,
      error: { code: 'DegenerateProjection' },
    });
  });

  test('reports unsafe resolved steps as OutOfRange', () => {
    const result = resolvePitch(
      deepFreeze(initialSpace),
      deepFreeze({
        two: Number.MAX_SAFE_INTEGER,
        three: Number.MAX_SAFE_INTEGER,
      }),
    );
    expect(result).toMatchObject({
      ok: false,
      error: { code: 'OutOfRange' },
    });
    expect(
      resolvePitch(deepFreeze(initialSpace), {
        two: Number.MAX_SAFE_INTEGER + 1,
        three: 0,
      }),
    ).toMatchObject({
      ok: false,
      error: {
        code: 'OutOfRange',
        message: '2 と 3 の指数が安全な整数ではありません。',
      },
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
      deepFreeze({ horizontalForm: { two: 8, three: 13 } }),
    );
    expect(result).toMatchObject({
      ok: true,
      value: { two: 29, three: -18 },
    });
  });

  test('uses deformed projections for representatives while positive stretch preserves them', () => {
    const shape = resolveTonnetzShape(
      deepFreeze(initialSpace),
      deepFreeze(SPELLED_ORTHOGONAL_SHAPE),
      DEFAULT_TONNETZ_DEFORMATION,
    );
    if (!shape.ok) throw new Error('default Tonnetz shape is invalid');
    const transformFor = (
      deformation: Readonly<{
        mirrored: boolean;
        stretch: number;
        shear: number;
      }>,
      horizontalScale = 1,
    ) => {
      const result = buildTonnetzTransform(
        deepFreeze(initialSpace),
        deepFreeze({
          horizontalForm: shape.value.horizontalForm,
          horizontalScale,
          originX: 0,
          deformation,
        }),
        deepFreeze({ referenceHz: 440, referenceY: 0, pixelsPerOctave: 12 }),
      );
      if (!result.ok) throw new Error(result.error.code);
      return result.value;
    };
    const baseline = transformFor({ mirrored: false, stretch: 1, shear: 0 });
    const stretched = transformFor(
      { mirrored: false, stretch: 2, shear: 0 },
      2,
    );
    const baselinePitch = representGridStep(
      deepFreeze(initialSpace),
      7,
      baseline.projection,
    );
    const stretchedPitch = representGridStep(
      deepFreeze(initialSpace),
      7,
      stretched.projection,
    );
    expect(stretchedPitch).toEqual(baselinePitch);

    const sheared = transformFor({ mirrored: false, stretch: 1, shear: 1 });
    const stretchedAndSheared = transformFor({
      mirrored: false,
      stretch: 2,
      shear: 1,
    });
    expect(sheared.projection.horizontalForm).toEqual({
      two: 15.5,
      three: 23.5,
    });
    expect(stretchedAndSheared.projection.horizontalForm).toEqual({
      two: 31,
      three: 47,
    });
    expect(
      representGridStep(deepFreeze(initialSpace), 7, sheared.projection),
    ).toEqual({ ok: true, value: { two: -20, three: 13 } });
    expect(
      representGridStep(
        deepFreeze(initialSpace),
        7,
        stretchedAndSheared.projection,
      ),
    ).toEqual({ ok: true, value: { two: -20, three: 13 } });
  });

  test('mirroring swaps the selected side of an equal-distance representative pair', () => {
    const normal = representGridStep(
      deepFreeze(initialSpace),
      6,
      deepFreeze({ horizontalForm: { two: 8, three: 13 } }),
    );
    const mirrored = representGridStep(
      deepFreeze(initialSpace),
      6,
      deepFreeze({ horizontalForm: { two: -8, three: -13 } }),
    );
    expect(normal).toEqual({ ok: true, value: { two: 29, three: -18 } });
    expect(mirrored).toEqual({ ok: true, value: { two: 10, three: -6 } });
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
    const originPitch = deepFreeze({ two: 0, three: 0 });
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
      deepFreeze({ two: 10, three: 0 }),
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
        return mapped.value;
      });
      expect(coordinates[0]).toEqual(coordinates[1]);
    }
  });

  test.each([
    ['spelled-orthogonal', SPELLED_ORTHOGONAL_SHAPE],
    ['spelled-triangular', SPELLED_TRIANGULAR_SHAPE],
    ['wicki-hayden', DEFAULT_TONNETZ_SHAPE_PRESETS['wicki-hayden']],
    [
      'wicki-hayden-vertical',
      DEFAULT_TONNETZ_SHAPE_PRESETS['wicki-hayden-vertical'],
    ],
    ['janko', DEFAULT_TONNETZ_SHAPE_PRESETS.janko],
  ] as const)(
    'selects the specified monzo representatives for %s',
    (preset, definition) => {
      const shape = resolveTonnetzShape(
        deepFreeze(initialSpace),
        deepFreeze(definition),
        DEFAULT_TONNETZ_DEFORMATION,
      );
      expect(shape.ok).toBe(true);
      if (!shape.ok) return;

      const cases = [
        {
          step: -12,
          defaultPitch: { two: -1, three: 0 },
          janko: { two: 18, three: -12 },
        },
        {
          step: -1,
          defaultPitch: { two: -8, three: 5 },
          janko: { two: 11, three: -7 },
        },
        {
          step: 0,
          defaultPitch: { two: 0, three: 0 },
          janko: { two: 0, three: 0 },
        },
        {
          step: 1,
          defaultPitch: { two: 8, three: -5 },
          janko: { two: 8, three: -5 },
        },
        {
          step: 2,
          defaultPitch: { two: -3, three: 2 },
          janko: { two: -3, three: 2 },
        },
        {
          step: 4,
          defaultPitch: { two: -6, three: 4 },
          janko: { two: -6, three: 4 },
        },
        {
          step: 5,
          defaultPitch: { two: 2, three: -1 },
          janko: { two: 2, three: -1 },
        },
        {
          step: 7,
          defaultPitch: { two: -1, three: 1 },
          janko: { two: -1, three: 1 },
        },
        {
          step: 9,
          defaultPitch: { two: -4, three: 3 },
          janko: { two: -4, three: 3 },
        },
        {
          step: 12,
          defaultPitch: { two: 1, three: 0 },
          janko: { two: -18, three: 12 },
        },
      ] as const;
      for (const row of cases) {
        const result = representGridStep(
          deepFreeze(initialSpace),
          row.step,
          deepFreeze({ horizontalForm: shape.value.horizontalForm }),
        );
        expect(result).toEqual({
          ok: true,
          value: preset === 'janko' ? row.janko : row.defaultPitch,
        });
      }
    },
  );

  test.each(['orthogonal', 'triangular'] as const)(
    'selects the specified compact monzo representatives for %s',
    (preset) => {
      const shape = resolveTonnetzShape(
        deepFreeze(initialSpace),
        deepFreeze(DEFAULT_TONNETZ_SHAPE_PRESETS[preset]),
        DEFAULT_TONNETZ_DEFORMATION,
      );
      expect(shape.ok).toBe(true);
      if (!shape.ok) return;

      const cases = [
        [-12, { two: -39, three: 24 }],
        [-1, { two: -8, three: 5 }],
        [0, { two: 0, three: 0 }],
        [1, { two: 8, three: -5 }],
        [2, { two: -3, three: 2 }],
        [4, { two: 13, three: -8 }],
        [5, { two: 21, three: -13 }],
        [7, { two: 18, three: -11 }],
        [9, { two: 15, three: -9 }],
        [12, { two: 39, three: -24 }],
      ] as const;
      for (const [step, pitch] of cases)
        expect(
          representGridStep(
            deepFreeze(initialSpace),
            step,
            deepFreeze({ horizontalForm: shape.value.horizontalForm }),
          ),
        ).toEqual({ ok: true, value: pitch });
    },
  );

  test('derives same-pitch periods and rejects tunings without a discrete period', () => {
    expect(samePitchPeriod(deepFreeze(initialSpace))).toEqual({
      ok: true,
      value: { two: 19, three: -12 },
    });
    expect(samePitchPeriod(deepFreeze(equalStepSpace([5, 10])))).toEqual({
      ok: true,
      value: { two: 2, three: -1 },
    });
    expect(
      samePitchPeriod(
        deepFreeze({
          ...initialSpace,
          tuning: {
            kind: 'generator-ratios' as const,
            originHz: 440,
            generators: [
              { numerator: 2, denominator: 1 },
              { numerator: 3, denominator: 1 },
            ] as const,
          },
        }),
      ),
    ).toMatchObject({ ok: false, error: { code: 'NoDiscreteSteps' } });
    expect(
      samePitchPeriod(
        deepFreeze({
          ...initialSpace,
          tuning: { ...initialSpace.tuning, originHz: 0 },
        }),
      ),
    ).toMatchObject({ ok: false, error: { code: 'OutOfRange' } });
  });

  test('reports the logarithmic sizes for equal-step and generator-ratio tunings', () => {
    expect(monzoLog2Sizes(deepFreeze(initialSpace))).toEqual({
      ok: true,
      value: { two: 1, three: 19 / 12 },
    });
    expect(monzoLog2Sizes(deepFreeze(equalStepSpace([19, 30], 19)))).toEqual({
      ok: true,
      value: { two: 1, three: 30 / 19 },
    });
    const justSpace: MusicalSpace = {
      tuning: {
        kind: 'generator-ratios',
        originHz: 100,
        generators: [
          { numerator: 2, denominator: 1 },
          { numerator: 3, denominator: 1 },
        ],
      },
    };
    const sizes = monzoLog2Sizes(deepFreeze(justSpace));
    expect(sizes.ok).toBe(true);
    if (sizes.ok) {
      expect(sizes.value.two).toBeCloseTo(1, 12);
      expect(sizes.value.three).toBeCloseTo(Math.log2(3), 12);
    }
  });
});
