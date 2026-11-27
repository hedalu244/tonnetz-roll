import { describe, expect, test } from 'vitest';
import {
  compactMidiControls,
  type MidiControlMessage,
} from '../../src/core/midi';
import { deepFreeze } from '../fixtures/project';

const cc = (controller: number, value: number): MidiControlMessage => ({
  type: 'control-change',
  controller,
  value,
});

function compact(messages: readonly MidiControlMessage[]) {
  const input = deepFreeze(messages);
  const before = structuredClone(input);
  const result = compactMidiControls(input);
  expect(input).toEqual(before);
  expect(Object.isFrozen(result)).toBe(true);
  expect(result.every(Object.isFrozen)).toBe(true);
  return result;
}

describe('C07 MIDI control compaction', () => {
  test('keeps only the last value from repeated controller changes', () => {
    const messages = Array.from({ length: 5000 }, (_, value) =>
      cc(7, value % 128),
    );

    expect(compact(messages)).toEqual([cc(7, 7)]);
  });

  test('captures bank values at program changes and keeps later bank changes', () => {
    expect(
      compact([
        cc(0, 1),
        cc(32, 2),
        { type: 'program-change', program: 5 },
        cc(0, 3),
      ]),
    ).toEqual([
      cc(0, 1),
      cc(32, 2),
      { type: 'program-change', program: 5 },
      cc(0, 3),
    ]);
  });

  test('does not add bank selectors that were never received', () => {
    expect(compact([{ type: 'program-change', program: 5 }])).toEqual([
      { type: 'program-change', program: 5 },
    ]);
  });

  test('keeps a received bank selector before the program change', () => {
    expect(
      compact([cc(32, 2), { type: 'program-change', program: 5 }]),
    ).toEqual([cc(32, 2), { type: 'program-change', program: 5 }]);
  });

  test('keeps RPN selection and data together for each parameter value', () => {
    const first = [cc(101, 0), cc(100, 0), cc(6, 12), cc(38, 50)];
    expect(compact(first)).toEqual(first);
    expect(compact([...first, cc(100, 1), cc(6, 64)])).toEqual([
      ...first,
      cc(101, 0),
      cc(100, 1),
      cc(6, 64),
      cc(38, 0),
    ]);
  });

  test('preserves controller updates around reset all controllers', () => {
    expect(compact([cc(1, 50), cc(121, 0), cc(11, 80)])).toEqual([
      cc(1, 50),
      cc(121, 0),
      cc(11, 80),
    ]);
    expect(compact([cc(121, 0), cc(1, 50)])).toEqual([cc(121, 0), cc(1, 50)]);
    expect(compact([cc(121, 0), cc(6, 5)])).toEqual([cc(121, 0)]);
  });

  test('drops data without a selected parameter and preserves NRPN selection', () => {
    expect(compact([cc(6, 5)])).toEqual([]);
    expect(compact([cc(99, 1), cc(98, 2), cc(6, 10)])).toEqual([
      cc(99, 1),
      cc(98, 2),
      cc(6, 10),
      cc(38, 0),
    ]);
  });

  test('preserves cumulative SF2 NRPN generator selection', () => {
    expect(compact([cc(99, 120), cc(98, 100), cc(98, 1), cc(6, 65)])).toEqual([
      cc(99, 120),
      cc(98, 100),
      cc(98, 1),
      cc(6, 65),
      cc(38, 0),
    ]);

    expect(compact([cc(99, 120), cc(98, 100), cc(6, 1), cc(98, 100)])).toEqual([
      cc(99, 120),
      cc(98, 100),
      cc(6, 1),
      cc(38, 0),
      cc(99, 120),
      cc(98, 100),
      cc(98, 100),
    ]);

    expect(compact([cc(99, 120), cc(98, 5), cc(98, 100), cc(98, 2)])).toEqual([
      cc(99, 120),
      cc(98, 100),
      cc(98, 2),
    ]);

    expect(compact([cc(99, 1), cc(98, 100), cc(98, 1)])).toEqual([
      cc(99, 1),
      cc(98, 1),
    ]);
  });

  test('restores the raw NRPN LSB before an empty SF2 selection', () => {
    expect(compact([cc(98, 5), cc(99, 120), cc(6, 1)])).toEqual([
      cc(98, 5),
      cc(99, 120),
      cc(6, 1),
      cc(38, 0),
    ]);
  });

  test('keeps only the last pitch bend', () => {
    expect(
      compact([
        { type: 'pitch-bend', value: 0 },
        { type: 'pitch-bend', value: 8192 },
        { type: 'pitch-bend', value: 16383 },
      ]),
    ).toEqual([{ type: 'pitch-bend', value: 16383 }]);
  });
});
