import { describe, expect, test } from 'vitest';
import { makeBasisId, validateProject } from '../../src/core/model';
import type {
  MusicalSpace,
  RepresentativeProjection,
} from '../../src/core/model';
import { pitchToMidi } from '../../src/core/pitch';
import type { MidiPitchReference } from '../../src/core/pitch';
import { importMidi } from '../../src/adapters/smf';
import type { MidiImportOptions } from '../../src/ports';
import { createProject, deepFreeze } from '../fixtures/project';
import { rmidBytes, smfBytes, smfEvent, smfTrack } from '../fixtures/smf';

const space: MusicalSpace = createProject().space;
const basisId = makeBasisId('basis-1');
if (!basisId.ok) throw new Error('fixture basis ID is invalid');

const projection: RepresentativeProjection = {
  basisId: basisId.value,
  horizontalForm: [4, -3],
};
const alternateProjection: RepresentativeProjection = {
  basisId: basisId.value,
  horizontalForm: [2, 1],
};
const midiReference: MidiPitchReference = {
  note: 60,
  hz: 261.625565,
  toleranceSemitones: 1e-9,
};
const trackPalette = deepFreeze([
  { l: 0.72, c: 0.17, h: 145, alpha: 1 },
  { l: 0.72, c: 0.16, h: 195, alpha: 1 },
  { l: 0.73, c: 0.17, h: 265, alpha: 1 },
] as const);

function options(
  overrides: Partial<MidiImportOptions> = {},
): MidiImportOptions {
  return deepFreeze({
    space,
    projection,
    midiReference,
    idPrefix: 'import-test',
    title: 'Imported song',
    trackPalette,
    ...overrides,
  });
}

function importTracks(
  tracks: Parameters<typeof smfBytes>[0],
  override: Partial<Parameters<typeof smfBytes>[1]> = {},
  importOptions: MidiImportOptions = options(),
) {
  return importMidi(smfBytes(tracks, override), importOptions);
}

function byteString(bytes: Uint8Array): string {
  return String.fromCharCode(...bytes);
}

function mustImport(result: ReturnType<typeof importMidi>) {
  expect(result.ok).toBe(true);
  if (!result.ok) throw new Error(result.error.message);
  return result.value;
}

function handwrittenFormatZero(): Uint8Array {
  return new Uint8Array([
    0x4d, 0x54, 0x68, 0x64, 0, 0, 0, 6, 0, 0, 0, 1, 0, 96, 0x4d, 0x54, 0x72,
    0x6b, 0, 0, 0, 0x15, 0, 0xff, 3, 5, 0x50, 0x69, 0x61, 0x6e, 0x6f, 0, 0x90,
    60, 100, 96, 0x80, 60, 64, 0, 0xff, 0x2f, 0,
  ]);
}

describe('C09 SMF import', () => {
  test('parses a hand-written format 0 file and validates the Project', () => {
    const result = mustImport(importMidi(handwrittenFormatZero(), options()));

    expect(result.project.ppq).toBe(96);
    expect(result.project.tracks).toEqual([
      {
        id: 'import-test-track-0-0',
        name: 'Piano',
        midiChannel: 0,
        color: trackPalette[0],
        passthrough: [],
      },
    ]);
    expect(result.project.notes).toHaveLength(1);
    expect(result.project.notes[0]).toMatchObject({
      trackId: 'import-test-track-0-0',
      start: 0,
      duration: 96,
      velocity: 100,
    });
    expect(validateProject(result.project).ok).toBe(true);
    expect(
      result.diagnostics.filter(({ severity }) => severity === 'warning'),
    ).toEqual([]);
  });

  test('imports format 1 tracks and keeps PPQ values 96, 480, and 960', () => {
    for (const ppq of [96, 480, 960]) {
      const result = mustImport(
        importTracks(
          [
            smfTrack(
              smfEvent.trackName(0, 'Lead'),
              smfEvent.noteOn(0, 0, 60, 90),
              smfEvent.noteOff(ppq, 0, 60),
            ),
            smfTrack(
              smfEvent.trackName(0, 'Bass'),
              smfEvent.noteOn(0, 1, 48, 70),
              smfEvent.noteOff(ppq * 2, 1, 48),
            ),
          ],
          { format: 1, ppq },
        ),
      );

      expect(result.project.ppq).toBe(ppq);
      expect(
        result.project.tracks.map(({ name, color }) => [name, color]),
      ).toEqual([
        ['Lead', trackPalette[0]],
        ['Bass', trackPalette[1]],
      ]);
      expect(result.project.notes.map((note) => note.duration)).toEqual([
        ppq,
        ppq * 2,
      ]);
    }
  });

  test('decodes UTF-8 and Shift_JIS track names from byte strings', () => {
    const utf8Name = '東京の旋律';
    const shiftJisName = 'テスト曲';
    const result = mustImport(
      importTracks([
        smfTrack(
          smfEvent.trackName(0, byteString(new TextEncoder().encode(utf8Name))),
          smfEvent.noteOn(0, 0, 60, 90),
          smfEvent.noteOff(24, 0, 60),
        ),
        smfTrack(
          smfEvent.trackName(
            0,
            byteString(
              new Uint8Array([0x83, 0x65, 0x83, 0x58, 0x83, 0x67, 0x8b, 0xc8]),
            ),
          ),
          smfEvent.noteOn(0, 1, 64, 90),
          smfEvent.noteOff(24, 1, 64),
        ),
      ]),
    );

    expect(result.project.tracks.map(({ name }) => name)).toEqual([
      utf8Name,
      shiftJisName,
    ]);
  });

  test('creates channel tracks in first-note order and suffixes multi-channel names', () => {
    const result = mustImport(
      importTracks([
        smfTrack(
          smfEvent.trackName(0, 'Combo'),
          smfEvent.noteOn(0, 2, 60, 90),
          smfEvent.noteOn(10, 1, 64, 90),
          smfEvent.noteOff(10, 2, 60),
          smfEvent.noteOff(10, 1, 64),
        ),
        smfTrack(
          smfEvent.trackName(0, 'Later'),
          smfEvent.noteOn(5, 0, 67, 90),
          smfEvent.noteOff(10, 0, 67),
        ),
      ]),
    );

    expect(
      result.project.tracks.map(({ name, midiChannel, color }) => [
        name,
        midiChannel,
        color,
      ]),
    ).toEqual([
      ['Combo Ch 3', 2, trackPalette[0]],
      ['Later', 0, trackPalette[1]],
      ['Combo Ch 2', 1, trackPalette[2]],
    ]);
    expect(result.project.notes.map((note) => note.trackId)).toEqual([
      'import-test-track-0-2',
      'import-test-track-1-0',
      'import-test-track-0-1',
    ]);
  });

  test('cycles imported track colors through the least-used palette', () => {
    const result = mustImport(
      importTracks(
        Array.from({ length: 4 }, (_, index) =>
          smfTrack(
            smfEvent.trackName(0, `Track ${index + 1}`),
            smfEvent.noteOn(0, index, 60 + index, 90),
            smfEvent.noteOff(24, index, 60 + index),
          ),
        ),
      ),
    );

    expect(result.project.tracks.map(({ color }) => color)).toEqual([
      trackPalette[0],
      trackPalette[1],
      trackPalette[2],
      trackPalette[0],
    ]);
  });

  test('keeps tempo and meter changes without adding unspecified defaults', () => {
    const result = mustImport(
      importTracks([
        smfTrack(
          smfEvent.tempo(0, 500000),
          smfEvent.meter(0, 4, 4),
          smfEvent.tempo(480, 600000),
          smfEvent.meter(0, 3, 4),
          smfEvent.noteOn(0, 0, 60, 90),
          smfEvent.noteOff(960, 0, 60),
        ),
      ]),
    );

    expect(result.project.tempoMap).toEqual([
      { at: 0, microsecondsPerQuarter: 500000 },
      { at: 480, microsecondsPerQuarter: 600000 },
    ]);
    expect(result.project.meterMap).toEqual([
      { at: 0, numerator: 4, denominator: 4 },
      { at: 480, numerator: 3, denominator: 4 },
    ]);

    const defaults = mustImport(
      importTracks([
        smfTrack(smfEvent.noteOn(0, 0, 60, 90), smfEvent.noteOff(10, 0, 60)),
      ]),
    );
    expect(defaults.project.tempoMap).toEqual([]);
    expect(defaults.project.meterMap).toEqual([]);
    expect(defaults.project.scaleMap).toEqual([]);
    expect(defaults.diagnostics).toEqual([]);
  });

  test('imports every major and minor key signature', () => {
    const events = Array.from({ length: 30 }, (_, index) =>
      smfEvent.keySignature(
        index === 0 ? 0 : 1,
        Math.floor(index / 2) - 7,
        index % 2,
      ),
    );
    const result = mustImport(importTracks([smfTrack(...events)]));

    expect(result.project.scaleMap).toEqual(
      Array.from({ length: 30 }, (_, index) => ({
        at: index,
        scale: {
          fifths: Math.floor(index / 2) - 7,
          mode: index % 2 === 1 ? 'minor' : 'major',
        },
      })),
    );
  });

  test('imports scale changes at their original ticks', () => {
    const result = mustImport(
      importTracks([
        smfTrack(
          smfEvent.keySignature(0, 0, 0),
          smfEvent.keySignature(1920, -3, 1),
        ),
      ]),
    );

    expect(result.project.scaleMap).toEqual([
      { at: 0, scale: { fifths: 0, mode: 'major' } },
      { at: 1920, scale: { fifths: -3, mode: 'minor' } },
    ]);
  });

  test('uses the last key signature at a tick in track and event order', () => {
    const result = mustImport(
      importTracks(
        [
          smfTrack(
            smfEvent.trackName(0, 'Key A'),
            smfEvent.keySignature(0, 1, 0),
            smfEvent.keySignature(0, -1, 0),
          ),
          smfTrack(
            smfEvent.trackName(0, 'Key B'),
            smfEvent.keySignature(0, 2, 1),
          ),
        ],
        { format: 1 },
      ),
    );

    expect(result.project.scaleMap).toEqual([
      { at: 0, scale: { fifths: 2, mode: 'minor' } },
    ]);
    expect(result.diagnostics).toContainEqual(
      expect.objectContaining({
        code: 'conflicting-key-signature-repaired',
        severity: 'warning',
        message: expect.stringContaining('2 件'),
      }),
    );
    expect(
      result.diagnostics.find(
        ({ code }) => code === 'conflicting-key-signature-repaired',
      )?.message,
    ).toContain('Key A');
    expect(
      result.project.conductorEvents.some(
        ({ event }) => event.type === 'keySignature',
      ),
    ).toBe(false);
  });

  test('preserves invalid key signatures without replacing valid scales', () => {
    const result = mustImport(
      importTracks([
        smfTrack(
          smfEvent.keySignature(0, 3, 1),
          smfEvent.keySignature(0, 8, 0),
          smfEvent.keySignature(0, 4, 2),
        ),
      ]),
    );

    expect(result.project.scaleMap).toEqual([
      { at: 0, scale: { fifths: 3, mode: 'minor' } },
    ]);
    expect(result.project.conductorEvents).toEqual([
      {
        tick: 0,
        event: { type: 'keySignature', meta: true, key: 8, scale: 0 },
      },
      {
        tick: 0,
        event: { type: 'keySignature', meta: true, key: 4, scale: 2 },
      },
    ]);
    expect(result.diagnostics).toContainEqual(
      expect.objectContaining({
        code: 'invalid-key-signature-preserved',
        severity: 'warning',
        message: expect.stringContaining('2 件'),
      }),
    );
    expect(
      result.diagnostics.some(
        ({ code }) => code === 'unsupported-keySignature',
      ),
    ).toBe(false);
  });

  test.each([
    {
      label: 'no explicit events',
      events: [],
      expected: [],
    },
    {
      label: 'first event at tick 480',
      events: [smfEvent.keySignature(480, -2, 0)],
      expected: [{ at: 480, scale: { fifths: -2, mode: 'major' } }],
    },
    {
      label: 'explicit C major at tick 0',
      events: [smfEvent.keySignature(0, 0, 0)],
      expected: [{ at: 0, scale: { fifths: 0, mode: 'major' } }],
    },
  ])('keeps explicit scale-map points: $label', ({ events, expected }) => {
    const result = mustImport(importTracks([smfTrack(...events)]));
    expect(result.project.scaleMap).toEqual(expected);
  });

  test.each([
    { label: 'no tempo', events: [], expected: [] },
    {
      label: 'tempo from tick 480',
      events: [smfEvent.tempo(480, 600000)],
      expected: [{ at: 480, microsecondsPerQuarter: 600000 }],
    },
    {
      label: 'explicit default tempo at tick 0',
      events: [smfEvent.tempo(0, 500000)],
      expected: [{ at: 0, microsecondsPerQuarter: 500000 }],
    },
  ])('keeps explicit tempo points: $label', ({ events, expected }) => {
    const result = mustImport(importTracks([smfTrack(...events)]));
    expect(result.project.tempoMap).toEqual(expected);
  });

  test.each([
    { label: 'no meter', events: [], expected: [] },
    {
      label: 'meter from tick 480',
      events: [smfEvent.meter(480, 3, 4)],
      expected: [{ at: 480, numerator: 3, denominator: 4 }],
    },
    {
      label: 'explicit default meter at tick 0',
      events: [smfEvent.meter(0, 4, 4)],
      expected: [{ at: 0, numerator: 4, denominator: 4 }],
    },
  ])('keeps explicit meter points: $label', ({ events, expected }) => {
    const result = mustImport(importTracks([smfTrack(...events)]));
    expect(result.project.meterMap).toEqual(expected);
  });

  test('coalesces identical tempo and meter events across tracks', () => {
    const result = mustImport(
      importTracks([
        smfTrack(smfEvent.tempo(0, 500000), smfEvent.meter(0, 4, 4)),
        smfTrack(smfEvent.tempo(0, 500000), smfEvent.meter(0, 4, 4)),
      ]),
    );
    expect(result.project.tempoMap).toEqual([
      { at: 0, microsecondsPerQuarter: 500000 },
    ]);
    expect(result.project.meterMap).toEqual([
      { at: 0, numerator: 4, denominator: 4 },
    ]);
    expect(
      result.diagnostics.filter(({ code }) => code.startsWith('conflicting-')),
    ).toEqual([]);
  });

  test('uses the later tempo and meter at the same tick and warns once per type', () => {
    const result = mustImport(
      importTracks(
        [
          smfTrack(
            smfEvent.trackName(0, 'Tempo A'),
            smfEvent.tempo(0, 500000),
            smfEvent.meter(0, 4, 4),
            smfEvent.tempo(0, 600000),
            smfEvent.meter(0, 3, 4),
          ),
          smfTrack(
            smfEvent.trackName(0, 'Tempo B'),
            smfEvent.tempo(0, 700000),
            smfEvent.meter(0, 5, 4),
          ),
        ],
        { format: 1 },
      ),
    );

    expect(result.project.tempoMap).toEqual([
      { at: 0, microsecondsPerQuarter: 700000 },
    ]);
    expect(result.project.meterMap).toEqual([
      { at: 0, numerator: 5, denominator: 4 },
    ]);
    expect(
      result.diagnostics.filter(({ code }) => code.startsWith('conflicting-')),
    ).toEqual([
      expect.objectContaining({
        code: 'conflicting-tempo-repaired',
        severity: 'warning',
        message: expect.stringContaining('2 件'),
      }),
      expect.objectContaining({
        code: 'conflicting-meter-repaired',
        severity: 'warning',
        message: expect.stringContaining('2 件'),
      }),
    ]);
    expect(
      result.diagnostics.find(
        ({ code }) => code === 'conflicting-tempo-repaired',
      )?.message,
    ).toContain('Tempo A');
    expect(
      result.diagnostics.find(
        ({ code }) => code === 'conflicting-meter-repaired',
      )?.message,
    ).toContain('tick 0');
  });

  test('treats velocity zero as note-off and allows adjacent notes at one tick', () => {
    const bytes = smfBytes([
      smfTrack(
        smfEvent.noteOn(0, 0, 60, 90),
        smfEvent.noteOn(96, 0, 60, 0),
        smfEvent.noteOn(0, 0, 60, 80),
        smfEvent.noteOff(96, 0, 60),
      ),
    ]);
    const result = mustImport(importMidi(bytes, options()));

    expect(
      result.project.notes.map(({ start, duration, velocity }) => [
        start,
        duration,
        velocity,
      ]),
    ).toEqual([
      [0, 96, 90],
      [96, 96, 80],
    ]);
  });

  test('matches overlapping notes to note-offs in FIFO order', () => {
    const result = mustImport(
      importTracks([
        smfTrack(
          smfEvent.noteOn(0, 0, 60, 90),
          smfEvent.noteOn(10, 0, 60, 80),
          smfEvent.noteOff(10, 0, 60),
          smfEvent.noteOff(10, 0, 60),
        ),
      ]),
    );
    expect(
      result.project.notes.map(({ start, duration, velocity }) => [
        start,
        duration,
        velocity,
      ]),
    ).toEqual([
      [0, 20, 90],
      [10, 20, 80],
    ]);
  });

  test('repairs every zero-length note to one tick and reports count and location', () => {
    const result = mustImport(
      importTracks([
        smfTrack(
          smfEvent.trackName(0, 'Zero Notes'),
          smfEvent.noteOn(0, 0, 60, 90),
          smfEvent.noteOn(0, 0, 60, 80),
          smfEvent.noteOff(0, 0, 60),
          smfEvent.noteOff(0, 0, 60),
        ),
      ]),
    );

    expect(
      result.project.notes.map(({ start, duration }) => [start, duration]),
    ).toEqual([
      [0, 1],
      [0, 1],
    ]);
    expect(validateProject(result.project).ok).toBe(true);
    const repairDiagnostics = result.diagnostics.filter(
      ({ code }) => code === 'zero-length-note-repaired',
    );
    expect(repairDiagnostics).toHaveLength(1);
    expect(repairDiagnostics[0]).toMatchObject({
      severity: 'warning',
      message: expect.stringContaining('2 件'),
    });
    expect(repairDiagnostics[0]?.message).toContain('Zero Notes');
    expect(repairDiagnostics[0]?.message).toContain('tick 0');
    expect(repairDiagnostics[0]?.message).toContain('C4');
  });

  test('closes all FIFO leftovers at each source track end, independent of other tracks', () => {
    const result = mustImport(
      importTracks(
        [
          [
            smfEvent.trackName(0, 'Open Notes'),
            smfEvent.noteOn(24, 0, 60, 90),
            smfEvent.noteOn(6, 0, 60, 80),
            { deltaTime: 30, type: 'endOfTrack' },
          ],
          [
            smfEvent.trackName(0, 'Short Track'),
            smfEvent.noteOn(15, 1, 62, 70),
            { deltaTime: 0, type: 'endOfTrack' },
          ],
          smfTrack(
            smfEvent.trackName(0, 'Long Track'),
            smfEvent.noteOn(0, 2, 67, 70),
            smfEvent.noteOff(200, 2, 67),
          ),
        ],
        { format: 1 },
      ),
    );

    expect(
      result.project.notes.map(({ start, duration, velocity }) => [
        start,
        duration,
        velocity,
      ]),
    ).toEqual([
      [0, 200, 70],
      [15, 1, 70],
      [24, 36, 90],
      [30, 30, 80],
    ]);
    expect(validateProject(result.project).ok).toBe(true);
    const repairDiagnostics = result.diagnostics.filter(
      ({ code }) => code === 'unterminated-note-closed',
    );
    expect(repairDiagnostics).toHaveLength(1);
    expect(repairDiagnostics[0]).toMatchObject({
      severity: 'warning',
      message: expect.stringContaining('3 件'),
    });
    expect(repairDiagnostics[0]?.message).toContain('Open Notes');
    expect(repairDiagnostics[0]?.message).toContain('tick 24');
    expect(repairDiagnostics[0]?.message).toContain('C4');
  });

  test('imports RMID data chunks after even and odd chunks and reports the container', () => {
    const smf = smfBytes([
      smfTrack(smfEvent.noteOn(0, 0, 60, 90), smfEvent.noteOff(24, 0, 60)),
    ]);
    const bytes = rmidBytes([
      { id: 'JUNK', data: new Uint8Array([1, 2]) },
      { id: 'LIST', data: new Uint8Array([3]) },
      { id: 'data', data: smf },
      { id: 'TAIL', data: new Uint8Array([4]) },
    ]);
    const result = mustImport(importMidi(bytes, options()));

    expect(result.project.notes).toHaveLength(1);
    expect(result.diagnostics).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          code: 'rmid-container-read',
          severity: 'info',
        }),
      ]),
    );
  });

  test('rejects RMID without a data chunk or with an out-of-range chunk', () => {
    const absent = importMidi(
      rmidBytes([{ id: 'JUNK', data: new Uint8Array([1]) }]),
      options(),
    );
    expect(absent).toMatchObject({ ok: false, error: { code: 'InvalidFile' } });

    const outOfRange = new Uint8Array([
      0x52, 0x49, 0x46, 0x46, 12, 0, 0, 0, 0x52, 0x4d, 0x49, 0x44, 0x64, 0x61,
      0x74, 0x61, 100, 0, 0, 0,
    ]);
    expect(importMidi(outOfRange, options())).toMatchObject({
      ok: false,
      error: { code: 'InvalidFile' },
    });
  });

  test('rejects SMPTE timing, format 2, and invalid PPQ', () => {
    const track = smfTrack(
      smfEvent.noteOn(0, 0, 60, 90),
      smfEvent.noteOff(10, 0, 60),
    );
    expect(
      importTracks([track], {
        smpte: { framesPerSecond: 25, ticksPerFrame: 40 },
      }),
    ).toMatchObject({
      ok: false,
      error: { code: 'SmpteTiming' },
    });
    expect(importTracks([track], { format: 2 })).toMatchObject({
      ok: false,
      error: { code: 'UnsupportedFormat' },
    });
    const invalidPpqBytes = smfBytes([track]);
    invalidPpqBytes[12] = 0;
    invalidPpqBytes[13] = 0;
    expect(importMidi(invalidPpqBytes, options())).toMatchObject({
      ok: false,
      error: { code: 'InvalidPpq' },
    });
  });

  test('turns malformed byte sequences into InvalidFile', () => {
    expect(
      importMidi(
        new Uint8Array([0x4d, 0x54, 0x68, 0x64, 0, 0, 0, 6]),
        options(),
      ),
    ).toMatchObject({
      ok: false,
      error: { code: 'InvalidFile' },
    });
  });

  test('retains unsupported events and reports a separate sustain warning', () => {
    const track = smfTrack(
      {
        deltaTime: 0,
        type: 'controller',
        channel: 0,
        controllerType: 1,
        value: 10,
      },
      {
        deltaTime: 0,
        type: 'controller',
        channel: 0,
        controllerType: 64,
        value: 127,
      },
      { deltaTime: 0, type: 'programChange', channel: 0, programNumber: 4 },
      { deltaTime: 0, type: 'pitchBend', channel: 0, value: 0 },
      { deltaTime: 0, type: 'channelAftertouch', channel: 0, amount: 5 },
      {
        deltaTime: 0,
        type: 'noteAftertouch',
        channel: 0,
        noteNumber: 60,
        amount: 5,
      },
      { deltaTime: 0, type: 'sysEx', data: [] },
      { deltaTime: 0, type: 'marker', text: 'metadata marker' },
      { deltaTime: 0, type: 'text', text: 'ignored metadata' },
      smfEvent.noteOn(0, 0, 60, 90),
      smfEvent.noteOff(10, 0, 60),
    );
    const result = mustImport(importTracks([track]));

    expect(result.diagnostics).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          code: 'unsupported-controller',
          message: '再生に使わないCC イベントを 2 件保持しました。',
        }),
        expect.objectContaining({
          code: 'unsupported-programChange',
          message: '再生に使わないProgram Change イベントを 1 件保持しました。',
        }),
        expect.objectContaining({
          code: 'unsupported-pitchBend',
          message: '再生に使わないPitch Bend イベントを 1 件保持しました。',
        }),
        expect.objectContaining({
          code: 'unsupported-channelAftertouch',
          message:
            '再生に使わないChannel Aftertouch イベントを 1 件保持しました。',
        }),
        expect.objectContaining({
          code: 'unsupported-noteAftertouch',
          message:
            '再生に使わないNote Aftertouch イベントを 1 件保持しました。',
        }),
        expect.objectContaining({
          code: 'unsupported-sysEx',
          message: '再生に使わないSysEx イベントを 1 件保持しました。',
        }),
        expect.objectContaining({
          code: 'unsupported-text',
          message: '再生に使わないその他のイベント (text)を 1 件保持しました。',
        }),
        expect.objectContaining({
          code: 'sustain-may-change-playback',
          severity: 'warning',
        }),
      ]),
    );
    expect(result.project.tracks[0]?.passthrough).toEqual([
      {
        tick: 0,
        event: { type: 'controller', channel: 0, controllerType: 1, value: 10 },
      },
      {
        tick: 0,
        event: {
          type: 'controller',
          channel: 0,
          controllerType: 64,
          value: 127,
        },
      },
      {
        tick: 0,
        event: { type: 'programChange', channel: 0, programNumber: 4 },
      },
      { tick: 0, event: { type: 'pitchBend', channel: 0, value: 0 } },
      {
        tick: 0,
        event: { type: 'channelAftertouch', channel: 0, amount: 5 },
      },
      {
        tick: 0,
        event: {
          type: 'noteAftertouch',
          channel: 0,
          noteNumber: 60,
          amount: 5,
        },
      },
    ]);
    expect(
      result.project.conductorEvents.map(({ event }) => event.type),
    ).toEqual(['sysEx', 'marker', 'text']);
    expect(
      result.diagnostics.some(({ code }) => code === 'unsupported-trackName'),
    ).toBe(false);
  });

  test('routes channel events without a matching note track to the conductor and keeps file order', () => {
    const result = mustImport(
      importTracks([
        smfTrack(
          {
            deltaTime: 0,
            type: 'controller',
            channel: 1,
            controllerType: 7,
            value: 90,
          },
          { deltaTime: 0, type: 'programChange', channel: 1, programNumber: 5 },
          { deltaTime: 0, type: 'pitchBend', channel: 1, value: 0 },
          { deltaTime: 0, type: 'channelAftertouch', channel: 1, amount: 8 },
          {
            deltaTime: 0,
            type: 'noteAftertouch',
            channel: 1,
            noteNumber: 60,
            amount: 7,
          },
          { deltaTime: 0, type: 'sysEx', data: [1, 2] },
          { deltaTime: 0, type: 'endSysEx', data: [3] },
          { deltaTime: 0, type: 'sequenceNumber', number: 1 },
          { deltaTime: 0, type: 'text', text: 'text' },
          { deltaTime: 0, type: 'copyrightNotice', text: 'copyright' },
          { deltaTime: 0, type: 'instrumentName', text: 'instrument' },
          { deltaTime: 0, type: 'lyrics', text: 'lyrics' },
          { deltaTime: 0, type: 'marker', text: 'marker' },
          { deltaTime: 0, type: 'cuePoint', text: 'cue' },
          { deltaTime: 0, type: 'marker', text: 'Key metadata' },
          {
            deltaTime: 0,
            type: 'smpteOffset',
            frameRate: 25,
            hour: 0,
            min: 0,
            sec: 0,
            frame: 0,
            subFrame: 0,
          },
          { deltaTime: 0, type: 'sequencerSpecific', data: [4, 5] },
          { deltaTime: 0, type: 'channelPrefix', channel: 2 },
          { deltaTime: 0, type: 'portPrefix', port: 1 },
          { deltaTime: 0, type: 'unknownMeta', metatypeByte: 0x70, data: [6] },
          smfEvent.noteOn(0, 0, 60, 90),
          smfEvent.noteOff(10, 0, 60),
        ),
      ]),
    );

    expect(result.project.tracks[0]?.passthrough).toEqual([]);
    expect(
      result.project.conductorEvents.map(({ event }) => event.type),
    ).toEqual([
      'controller',
      'programChange',
      'pitchBend',
      'channelAftertouch',
      'noteAftertouch',
      'sysEx',
      'endSysEx',
      'sequenceNumber',
      'text',
      'copyrightNotice',
      'instrumentName',
      'lyrics',
      'marker',
      'cuePoint',
      'marker',
      'smpteOffset',
      'sequencerSpecific',
      'channelPrefix',
      'portPrefix',
      'unknownMeta',
    ]);
    expect(result.project.conductorEvents.every(({ tick }) => tick === 0)).toBe(
      true,
    );
    expect(result.project.conductorEvents[0]?.event).not.toHaveProperty(
      'deltaTime',
    );
  });

  test('preserves percussion channel 9 and reports its analysis and playback exclusion', () => {
    const result = mustImport(
      importTracks([
        smfTrack(smfEvent.noteOn(0, 9, 36, 110), smfEvent.noteOff(24, 9, 36)),
      ]),
    );

    expect(result.project.tracks).toMatchObject([{ midiChannel: 9 }]);
    expect(result.project.notes).toHaveLength(1);
    expect(result.diagnostics).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          code: 'percussion-excluded',
          severity: 'info',
        }),
      ]),
    );
  });

  test('ignores unmatched note-offs and reports their count', () => {
    const result = mustImport(
      importTracks([
        smfTrack(
          smfEvent.noteOff(0, 0, 60),
          smfEvent.noteOff(10, 0, 61),
          smfEvent.noteOn(0, 0, 62, 90),
          smfEvent.noteOff(10, 0, 62),
        ),
      ]),
    );
    expect(result.project.notes).toHaveLength(1);
    expect(result.diagnostics).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          code: 'unmatched-note-off',
          severity: 'warning',
          message: expect.stringContaining('2'),
        }),
      ]),
    );
  });

  test('creates a default track when there are no notes', () => {
    const result = mustImport(
      importTracks([smfTrack(smfEvent.trackName(0, 'Conductor'))]),
    );
    expect(result.project.tracks).toEqual([
      {
        id: 'import-test-track-0-0',
        name: 'Track 1',
        midiChannel: 0,
        color: trackPalette[0],
        passthrough: [],
      },
    ]);
    expect(result.project.notes).toEqual([]);
  });

  test('uses the SMF track number when a note track has no trackName event', () => {
    const result = mustImport(
      importTracks([
        smfTrack(smfEvent.noteOn(0, 0, 60, 90), smfEvent.noteOff(10, 0, 60)),
      ]),
    );
    expect(result.project.tracks).toEqual([
      {
        id: 'import-test-track-0-0',
        name: 'Track 1',
        midiChannel: 0,
        color: trackPalette[0],
        passthrough: [],
      },
    ]);
  });

  test('is deterministic and does not mutate input bytes', () => {
    const bytes = smfBytes([
      smfTrack(
        smfEvent.noteOn(0, 0, 60, 90),
        smfEvent.noteOff(0, 0, 60),
        smfEvent.noteOn(100, 0, 62, 80),
      ),
    ]);
    const before = bytes.slice();
    const first = importMidi(bytes, options());
    const second = importMidi(bytes, options());

    expect(bytes).toEqual(before);
    expect(second).toEqual(first);
  });

  test('changes coordinates with projection while preserving pitch, time, and velocity', () => {
    const bytes = smfBytes([
      smfTrack(
        smfEvent.noteOn(0, 0, 61, 91),
        smfEvent.noteOff(120, 0, 61),
        smfEvent.noteOn(80, 0, 65, 70),
        smfEvent.noteOff(120, 0, 65),
      ),
    ]);
    const first = mustImport(importMidi(bytes, options()));
    const second = mustImport(
      importMidi(bytes, options({ projection: alternateProjection })),
    );

    expect(
      first.project.notes.map(({ pitch, start, duration, velocity }) => ({
        pitch,
        start,
        duration,
        velocity,
      })),
    ).not.toEqual(
      second.project.notes.map(({ pitch, start, duration, velocity }) => ({
        pitch,
        start,
        duration,
        velocity,
      })),
    );
    expect(
      first.project.notes.map(({ start, duration, velocity }) => [
        start,
        duration,
        velocity,
      ]),
    ).toEqual(
      second.project.notes.map(({ start, duration, velocity }) => [
        start,
        duration,
        velocity,
      ]),
    );
    expect(
      first.project.notes.map(({ pitch }) =>
        pitchToMidi(space, pitch, midiReference),
      ),
    ).toEqual(
      second.project.notes.map(({ pitch }) =>
        pitchToMidi(space, pitch, midiReference),
      ),
    );
  });

  test('reports track name, tick, and note name for pitch mapping failures', () => {
    if (space.tuning.kind !== 'equal-step') {
      throw new Error('fixture tuning must be equal-step');
    }
    const unsupportedSpace: MusicalSpace = {
      ...space,
      tuning: {
        ...space.tuning,
        stepsPerPeriod: 19,
      },
    };
    const result = importTracks(
      [
        smfTrack(
          smfEvent.trackName(0, 'Out of tune'),
          smfEvent.noteOn(12, 0, 60, 90),
          smfEvent.noteOff(12, 0, 60),
        ),
      ],
      {},
      options({ space: unsupportedSpace }),
    );
    expect(result).toMatchObject({
      ok: false,
      error: { code: 'PitchMapping' },
    });
    if (!result.ok) {
      expect(result.error.message).toContain('Out of tune');
      expect(result.error.message).toContain('tick 12');
      expect(result.error.message).toContain('C4');
    }
  });
});
