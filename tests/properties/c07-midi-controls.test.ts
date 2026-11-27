import { describe, expect, test } from 'vitest';
import fc from 'fast-check';
import {
  compactMidiControls,
  type MidiControlMessage,
} from '../../src/core/midi';
import { deepFreeze } from '../fixtures/project';

type ParameterKey =
  `rpn:${number}:${number}` | `nrpn:${number}:${number}` | `sf2:${number}`;

type SimulatedChannel = Readonly<{
  controllers: readonly (number | null)[];
  program: Readonly<{ bankMsb: number; bankLsb: number; program: number }>;
  pitchBend: number;
  parameters: readonly (readonly [ParameterKey, number])[];
  selection: Readonly<{
    kind: 'rpn' | 'nrpn';
    msb: number;
    lsb: number;
    sf2Generator: number | null;
  }> | null;
  data: number | null;
}>;

function simulate(messages: readonly MidiControlMessage[]): SimulatedChannel {
  const controllers = Array.from({ length: 128 }, () => 0);
  controllers[7] = 100;
  controllers[10] = 64;
  controllers[11] = 127;
  controllers[98] = 127;
  controllers[99] = 127;
  controllers[100] = 127;
  controllers[101] = 127;
  let program = { bankMsb: 0, bankLsb: 0, program: 0 };
  let pitchBend = 8192;
  let registered = true;
  let data = 0;
  let sf2Generator = 0;
  const parameters = new Map<ParameterKey, number>();

  const writeParameter = () => {
    const msb = controllers[registered ? 101 : 99] ?? 0;
    const lsb = controllers[registered ? 100 : 98] ?? 0;
    if (msb === 127 && lsb === 127) return;
    const key: ParameterKey =
      !registered && msb === 120
        ? `sf2:${sf2Generator}`
        : registered
          ? `rpn:${msb}:${lsb}`
          : `nrpn:${msb}:${lsb}`;
    parameters.set(key, data);
  };

  for (const message of messages) {
    if (message.type === 'program-change') {
      program = {
        bankMsb: controllers[0] ?? 0,
        bankLsb: controllers[32] ?? 0,
        program: message.program,
      };
      continue;
    }
    if (message.type === 'pitch-bend') {
      pitchBend = message.value;
      continue;
    }

    const { controller, value } = message;
    controllers[controller] = value;
    if (controller === 6) {
      data = (value << 7) | (data & 127);
      writeParameter();
    } else if (controller === 38) {
      data = (data & 0x3f80) | value;
      writeParameter();
    } else if (controller === 101 || controller === 100) {
      registered = true;
      data = 0;
    } else if (controller === 99) {
      registered = false;
      data = 0;
      sf2Generator = 0;
    } else if (controller === 98) {
      registered = false;
      data = 0;
      if ((controllers[99] ?? 0) === 120) {
        if (sf2Generator % 100 !== 0) sf2Generator = 0;
        if (value === 100) sf2Generator += 100;
        else if (value === 101) sf2Generator += 1000;
        else if (value === 102) sf2Generator += 10000;
        else if (value < 100) sf2Generator += value;
      }
    } else if (controller === 121) {
      controllers[1] = 0;
      controllers[11] = 127;
      for (let reset = 64; reset <= 67; reset += 1) controllers[reset] = 0;
      controllers[98] = 127;
      controllers[99] = 127;
      controllers[100] = 127;
      controllers[101] = 127;
      pitchBend = 8192;
      data = 0;
      sf2Generator = 0;
    }
  }

  const kind: 'rpn' | 'nrpn' = registered ? 'rpn' : 'nrpn';
  const msb = controllers[registered ? 101 : 99] ?? 0;
  const lsb = controllers[registered ? 100 : 98] ?? 0;
  const selection =
    msb === 127 && lsb === 127
      ? null
      : {
          kind,
          msb,
          lsb,
          sf2Generator: !registered && msb === 120 ? sf2Generator : null,
        };
  const comparedControllers = controllers.map((value, index) =>
    index === 6 || index === 38 ? null : value,
  );
  const comparedParameters = [...parameters.entries()].sort(([left], [right]) =>
    left.localeCompare(right),
  );

  return {
    controllers: comparedControllers,
    program,
    pitchBend,
    parameters: comparedParameters,
    selection,
    data: selection === null ? null : data,
  };
}

const controllers = [0, 1, 6, 7, 11, 32, 38, 64, 98, 99, 100, 101, 121];
const values = [0, 1, 2, 64, 100, 101, 102, 120, 127];
const messages = fc.oneof(
  fc.record({
    type: fc.constant('control-change' as const),
    controller: fc.constantFrom(...controllers),
    value: fc.constantFrom(...values),
  }),
  fc.record({
    type: fc.constant('program-change' as const),
    program: fc.integer({ min: 0, max: 3 }),
  }),
  fc.record({
    type: fc.constant('pitch-bend' as const),
    value: fc.constantFrom(0, 8192, 16383),
  }),
);
const sequences = fc.array(messages, { minLength: 0, maxLength: 60 });

describe('C07 MIDI control compaction properties', () => {
  test('applying a compacted sequence has the same channel state', () => {
    fc.assert(
      fc.property(sequences, (generated) => {
        const input = deepFreeze(generated as MidiControlMessage[]);
        const before = structuredClone(input);
        expect(simulate(compactMidiControls(input))).toEqual(simulate(input));
        expect(input).toEqual(before);
      }),
      { numRuns: 250 },
    );
  });

  test('compacting an accumulated compacted sequence preserves channel state', () => {
    fc.assert(
      fc.property(sequences, sequences, (left, right) => {
        const input = deepFreeze(left as MidiControlMessage[]);
        const appended = deepFreeze(right as MidiControlMessage[]);
        const before = structuredClone({ input, appended });
        const compactedAndAppended = deepFreeze([
          ...compactMidiControls(input),
          ...appended,
        ]);
        expect(simulate(compactMidiControls(compactedAndAppended))).toEqual(
          simulate([...input, ...appended]),
        );
        expect({ input, appended }).toEqual(before);
      }),
      { numRuns: 250 },
    );
  });

  test('compacting an already compacted sequence is idempotent', () => {
    fc.assert(
      fc.property(sequences, (generated) => {
        const input = deepFreeze(generated as MidiControlMessage[]);
        const compacted = compactMidiControls(input);
        expect(compactMidiControls(compacted)).toEqual(compacted);
      }),
      { numRuns: 250 },
    );
  });
});
