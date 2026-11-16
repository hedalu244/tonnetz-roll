import { parseMidi } from 'midi-file';
import type { MidiEvent } from 'midi-file';
import { describe, expect, test } from 'vitest';
import { exportMidi, importMidi } from '../../src/adapters/smf';
import { SMF_MAX_PPQ } from '../../src/core/model';
import type { Note, NoteId, Project, Tick } from '../../src/core/model';
import { pitchToMidi } from '../../src/core/pitch';
import type { MidiPitchReference } from '../../src/core/pitch';
import { withMeterPoint, withTempoPoint } from '../../src/core/timeline';
import type { MidiExportOptions, MidiImportOptions } from '../../src/ports';
import { createProject, deepFreeze } from '../fixtures/project';
import { smfBytes, smfEvent, smfTrack } from '../fixtures/smf';

const midiReference: MidiPitchReference = {
  note: 60,
  hz: 261.625565,
  toleranceSemitones: 1e-9,
};
const projection = {
  basisId: createProject().space.basis.id,
  horizontalForm: [4, -3] as const,
};
const trackPalette = deepFreeze([
  { l: 0.72, c: 0.17, h: 145, alpha: 1 },
  { l: 0.72, c: 0.16, h: 195, alpha: 1 },
  { l: 0.73, c: 0.17, h: 265, alpha: 1 },
] as const);

function exportOptions(
  overrides: Partial<MidiExportOptions> = {},
): MidiExportOptions {
  return deepFreeze({ midiReference, overlap: 'reject', ...overrides });
}

function importOptions(project: Project): MidiImportOptions {
  return deepFreeze({
    space: project.space,
    projection,
    midiReference,
    idPrefix: 'export-round-trip',
    title: 'Round trip',
    trackPalette,
  });
}

function mustExport(
  project: Project,
  overlap: MidiExportOptions['overlap'] = 'reject',
) {
  const result = exportMidi(project, exportOptions({ overlap }));
  expect(result.ok).toBe(true);
  if (!result.ok) throw new Error(result.error.message);
  return result.value;
}

function note(
  project: Project,
  id: string,
  overrides: Partial<Note> = {},
): Note {
  return {
    ...project.notes[0]!,
    id: id as NoteId,
    ...overrides,
  };
}

function atTicks(events: ReturnType<typeof parseMidi>['tracks'][number]) {
  let tick = 0;
  return events.map((event) => {
    tick += event.deltaTime;
    return { event, tick };
  });
}

function trackName(events: readonly MidiEvent[]): string | undefined {
  return events.find(
    (event): event is Extract<MidiEvent, { type: 'trackName' }> =>
      event.type === 'trackName',
  )?.text;
}

function midiNotes(project: Project) {
  return project.notes
    .map((item) => {
      const pitch = pitchToMidi(project.space, item.pitch, midiReference);
      if (!pitch.ok) throw new Error(pitch.error.message);
      return {
        midi: pitch.value,
        start: item.start,
        duration: item.duration,
        velocity: item.velocity,
      };
    })
    .sort((left, right) => left.start - right.start || left.midi - right.midi);
}

describe('C09 SMF export', () => {
  test('exports only explicit tempo, meter, and scale points', () => {
    const project = deepFreeze(
      createProject({ tempoMap: [], meterMap: [], scaleMap: [] }),
    );
    const emptyTrack = atTicks(parseMidi(mustExport(project).bytes).tracks[0]!);
    expect(
      emptyTrack
        .filter(({ event }) =>
          ['setTempo', 'timeSignature', 'keySignature'].includes(event.type),
        )
        .map(({ event }) => event.type),
    ).toEqual([]);

    const explicitDefaults = deepFreeze(
      createProject({
        tempoMap: [{ at: 0 as Tick, microsecondsPerQuarter: 500000 }],
        meterMap: [{ at: 0 as Tick, numerator: 4, denominator: 4 }],
        scaleMap: [{ at: 0 as Tick, scale: { fifths: 0, mode: 'major' } }],
      }),
    );
    const explicitTrack = atTicks(
      parseMidi(mustExport(explicitDefaults).bytes).tracks[0]!,
    );
    expect(
      explicitTrack
        .filter(({ event }) =>
          ['setTempo', 'timeSignature', 'keySignature'].includes(event.type),
        )
        .map(({ event, tick }) => [event.type, tick]),
    ).toEqual([
      ['setTempo', 0],
      ['timeSignature', 0],
      ['keySignature', 0],
    ]);
  });

  test('writes all 30 key signatures and imports them unchanged', () => {
    const base = createProject();
    const project = deepFreeze(
      createProject({
        scaleMap: Array.from({ length: 30 }, (_, index) => ({
          at: index as Tick,
          scale: {
            fifths: Math.floor(index / 2) - 7,
            mode: index % 2 === 1 ? ('minor' as const) : ('major' as const),
          },
        })),
      }),
    );
    const events = atTicks(parseMidi(mustExport(project).bytes).tracks[0]!);
    const signatures = events.flatMap(({ event, tick }) =>
      event.type === 'keySignature'
        ? [{ tick, key: event.key, scale: event.scale }]
        : [],
    );

    expect(signatures).toEqual(
      Array.from({ length: 30 }, (_, index) => ({
        tick: index,
        key: Math.floor(index / 2) - 7,
        scale: index % 2,
      })),
    );

    const imported = importMidi(mustExport(project).bytes, importOptions(base));
    expect(imported.ok).toBe(true);
    if (!imported.ok) throw new Error(imported.error.message);
    expect(imported.value.project.scaleMap).toEqual(project.scaleMap);
  });

  test.each([
    {
      label: 'no explicit events',
      events: [],
      expected: [],
    },
    {
      label: 'first event at tick 480',
      events: [
        smfEvent.tempo(480, 600000),
        smfEvent.meter(0, 3, 4),
        smfEvent.keySignature(0, -2, 1),
      ],
      expected: [
        ['setTempo', 480, 600000],
        ['timeSignature', 480, 3],
        ['keySignature', 480, -2],
      ],
    },
    {
      label: 'explicit defaults at tick 0',
      events: [
        smfEvent.tempo(0, 500000),
        smfEvent.meter(0, 4, 4),
        smfEvent.keySignature(0, 0, 0),
      ],
      expected: [
        ['setTempo', 0, 500000],
        ['timeSignature', 0, 4],
        ['keySignature', 0, 0],
      ],
    },
  ])('round trips explicit timeline events: $label', ({ events, expected }) => {
    const bytes = smfBytes([smfTrack(...events)]);
    const imported = importMidi(bytes, importOptions(createProject()));
    expect(imported.ok).toBe(true);
    if (!imported.ok) throw new Error(imported.error.message);
    const exported = mustExport(imported.value.project).bytes;
    const conductor = atTicks(parseMidi(exported).tracks[0]!);
    const timeline = conductor.flatMap(({ event, tick }) => {
      if (event.type === 'setTempo')
        return [['setTempo', tick, event.microsecondsPerBeat]];
      if (event.type === 'timeSignature')
        return [['timeSignature', tick, event.numerator]];
      if (event.type === 'keySignature')
        return [['keySignature', tick, event.key]];
      return [];
    });
    expect(timeline).toEqual(expected);
  });

  test('writes scaleMap and preserves only invalid passthrough signatures', () => {
    const base = createProject();
    const project = deepFreeze(
      createProject({
        scaleMap: [{ at: 0 as Tick, scale: { fifths: -1, mode: 'minor' } }],
        tracks: [
          {
            ...base.tracks[0]!,
            passthrough: [
              {
                tick: 30 as Tick,
                event: { type: 'keySignature', key: 2, scale: 0 },
              },
              {
                tick: 40 as Tick,
                event: { type: 'keySignature', key: 9, scale: 1 },
              },
            ],
          },
        ],
        conductorEvents: [
          {
            tick: 10 as Tick,
            event: { type: 'keySignature', key: 4, scale: 1 },
          },
          {
            tick: 20 as Tick,
            event: { type: 'keySignature', key: 0, scale: 2 },
          },
        ],
      }),
    );
    const signatures = atTicks(
      parseMidi(mustExport(project).bytes).tracks[0]!,
    ).flatMap(({ tick, event }) =>
      event.type === 'keySignature' ? [[tick, event.key, event.scale]] : [],
    );

    expect(signatures).toEqual([
      [0, -1, 1],
      [20, 0, 2],
    ]);
    const trackSignatures = atTicks(
      parseMidi(mustExport(project).bytes).tracks[1]!,
    ).filter(({ event }) => event.type === 'keySignature');
    expect(trackSignatures).toEqual([
      expect.objectContaining({
        tick: 40,
        event: expect.objectContaining({ key: 9, scale: 1 }),
      }),
    ]);
  });

  test('skips and reports passthrough event types unsupported by the writer', () => {
    const base = createProject();
    const type = 'vendorFutureEvent';
    const project = deepFreeze(
      createProject({
        tracks: [
          {
            ...base.tracks[0]!,
            passthrough: [
              { tick: 30 as Tick, event: { type, data: [1] } },
              { tick: 40 as Tick, event: { type, data: [2] } },
            ],
          },
        ],
        conductorEvents: [{ tick: 20 as Tick, event: { type, data: [3] } }],
      }),
    );
    const result = exportMidi(project, exportOptions());

    expect(result.ok).toBe(true);
    if (!result.ok) throw new Error(result.error.message);
    expect(result.value.bytes).toEqual(mustExport(base).bytes);
    expect(result.value.diagnostics).toContainEqual(
      expect.objectContaining({
        code: 'unsupported-passthrough-event',
        severity: 'warning',
        message: expect.stringContaining(`${type}) を 3 件`),
      }),
    );
  });

  test('orders tempo, meter, and key signature at a shared tick', () => {
    const project = deepFreeze(
      createProject({
        tempoMap: [{ at: 0 as Tick, microsecondsPerQuarter: 600000 }],
        meterMap: [{ at: 0 as Tick, numerator: 3, denominator: 4 }],
        scaleMap: [{ at: 0 as Tick, scale: { fifths: 2, mode: 'major' } }],
      }),
    );
    const events = atTicks(parseMidi(mustExport(project).bytes).tracks[0]!);

    expect(
      events
        .filter(
          ({ event }) =>
            event.type === 'setTempo' ||
            event.type === 'timeSignature' ||
            event.type === 'keySignature',
        )
        .map(({ event }) => event.type),
    ).toEqual(['setTempo', 'timeSignature', 'keySignature']);
  });

  test('exports tempo and meter map edits at their change points', () => {
    const base = deepFreeze(createProject());
    const project = deepFreeze(
      createProject({
        tempoMap: withTempoPoint(base.tempoMap, {
          at: 960 as Tick,
          microsecondsPerQuarter: 400_000,
        }),
        meterMap: withMeterPoint(base.meterMap, {
          at: 3840 as Tick,
          numerator: 3,
          denominator: 8,
        }),
      }),
    );
    const output = mustExport(project);
    const metaEvents = atTicks(parseMidi(output.bytes).tracks[0]!);
    const tempos = metaEvents
      .filter(({ event }) => event.type === 'setTempo')
      .map(({ event, tick }) => ({
        tick,
        microsecondsPerBeat:
          event.type === 'setTempo' ? event.microsecondsPerBeat : 0,
      }));
    const meters = metaEvents
      .filter(({ event }) => event.type === 'timeSignature')
      .map(({ event, tick }) => ({
        tick,
        numerator: event.type === 'timeSignature' ? event.numerator : 0,
      }));

    expect(tempos).toEqual([
      { tick: 0, microsecondsPerBeat: 500_000 },
      { tick: 960, microsecondsPerBeat: 400_000 },
    ]);
    expect(meters).toEqual([
      { tick: 0, numerator: 4 },
      { tick: 3840, numerator: 3 },
    ]);

    const imported = importMidi(output.bytes, importOptions(project));
    expect(imported.ok).toBe(true);
    if (!imported.ok) throw new Error(imported.error.message);
    expect(imported.value.project.tempoMap).toEqual(project.tempoMap);
    expect(imported.value.project.meterMap).toEqual(project.meterMap);
  });

  test.each([480, 960])(
    'exports format 1 and round trips project data at PPQ %i',
    (ppq) => {
      const base = createProject();
      const project = deepFreeze(
        createProject({
          title: 'Exported song',
          ppq,
          tracks: [
            base.tracks[0]!,
            {
              id: 'track-2' as Note['trackId'],
              name: 'Bass',
              midiChannel: 1,
              color: { l: 0.72, c: 0.16, h: 195, alpha: 1 },
              passthrough: [],
            },
          ],
          notes: [
            note(base, 'note-lead', {
              start: 0 as Tick,
              duration: ppq as Note['duration'],
            }),
            note(base, 'note-bass', {
              trackId: 'track-2' as Note['trackId'],
              pitch: { basisId: base.space.basis.id, coord: { u: 1, v: 0 } },
              start: (ppq * 2) as Tick,
              duration: (ppq / 2) as Note['duration'],
              velocity: 70 as Note['velocity'],
            }),
          ],
          tempoMap: [
            { at: 0 as Tick, microsecondsPerQuarter: 500000 },
            { at: (ppq * 2) as Tick, microsecondsPerQuarter: 400000 },
          ],
          meterMap: [
            { at: 0 as Tick, numerator: 4, denominator: 4 },
            { at: (ppq * 3) as Tick, numerator: 5, denominator: 8 },
          ],
        }),
      );
      const original = structuredClone(project);
      const output = mustExport(project);
      const parsed = parseMidi(output.bytes);

      expect(parsed.header).toMatchObject({
        format: 1,
        ticksPerBeat: ppq,
        numTracks: 3,
      });
      expect(parsed.tracks.map(trackName)).toEqual([
        'Exported song',
        'Track 1',
        'Bass',
      ]);
      expect(parsed.tracks[0]).toEqual(
        expect.arrayContaining([
          expect.objectContaining({
            type: 'setTempo',
            deltaTime: 0,
            microsecondsPerBeat: 500000,
          }),
          expect.objectContaining({
            type: 'setTempo',
            microsecondsPerBeat: 400000,
          }),
          expect.objectContaining({ type: 'timeSignature', numerator: 4 }),
          expect.objectContaining({ type: 'timeSignature', numerator: 5 }),
        ]),
      );
      expect(output.diagnostics).toEqual(
        expect.arrayContaining([
          expect.objectContaining({
            code: 'CoordinatesDropped',
            severity: 'info',
          }),
        ]),
      );

      const imported = importMidi(output.bytes, importOptions(project));
      expect(imported.ok).toBe(true);
      if (!imported.ok) throw new Error(imported.error.message);
      expect(imported.value.project.ppq).toBe(ppq);
      expect(imported.value.project.tracks.map(({ name }) => name)).toEqual([
        'Track 1',
        'Bass',
      ]);
      expect(midiNotes(imported.value.project)).toEqual(midiNotes(project));
      expect(imported.value.project.tempoMap).toEqual(project.tempoMap);
      expect(imported.value.project.meterMap).toEqual(project.meterMap);
      expect(project).toEqual(original);
    },
  );

  test('writes note-off before passthrough and note-on at a shared tick', () => {
    const base = createProject();
    const project = deepFreeze(
      createProject({
        tracks: [
          {
            ...base.tracks[0]!,
            passthrough: [
              {
                tick: 120 as Tick,
                event: { type: 'programChange', channel: 0, programNumber: 5 },
              },
            ],
          },
        ],
        notes: [
          note(base, 'next', {
            start: 120 as Tick,
            duration: 120 as Note['duration'],
          }),
          note(base, 'previous', { duration: 120 as Note['duration'] }),
        ],
      }),
    );
    const output = mustExport(project);
    const track = atTicks(parseMidi(output.bytes).tracks[1]!);

    expect(
      track.filter(({ tick }) => tick === 120).map(({ event }) => event.type),
    ).toEqual(['noteOff', 'programChange', 'noteOn']);
  });

  test('round trips channel and conductor events at their original ticks', () => {
    const base = createProject();
    const project = deepFreeze(
      createProject({
        tracks: [
          {
            ...base.tracks[0]!,
            midiChannel: 3,
            passthrough: [
              {
                tick: 0 as Tick,
                event: {
                  type: 'controller',
                  channel: 0,
                  controllerType: 64,
                  value: 127,
                },
              },
              {
                tick: 0 as Tick,
                event: {
                  type: 'programChange',
                  channel: 0,
                  programNumber: 12,
                },
              },
              {
                tick: 0 as Tick,
                event: { type: 'pitchBend', channel: 0, value: 0 },
              },
            ],
          },
        ],
        conductorEvents: [
          { tick: 0 as Tick, event: { type: 'sysEx', data: [1, 2, 3] } },
          { tick: 0 as Tick, event: { type: 'marker', text: 'Verse' } },
          { tick: 0 as Tick, event: { type: 'text', text: 'Context' } },
        ],
      }),
    );
    const bytes = mustExport(project).bytes;
    const parsed = parseMidi(bytes);
    const trackEvents = atTicks(parsed.tracks[1]!);
    const programIndex = trackEvents.findIndex(
      ({ event }) => event.type === 'programChange',
    );
    const noteOnIndex = trackEvents.findIndex(
      ({ event }) => event.type === 'noteOn',
    );

    expect(
      trackEvents
        .filter(({ tick }) => tick === 0)
        .map(({ event }) => event.type),
    ).toEqual([
      'trackName',
      'controller',
      'programChange',
      'pitchBend',
      'noteOn',
    ]);
    expect(programIndex).toBeLessThan(noteOnIndex);
    expect(
      trackEvents
        .filter(
          ({ event }) =>
            event.type === 'controller' ||
            event.type === 'programChange' ||
            event.type === 'pitchBend',
        )
        .map(({ event }) => ('channel' in event ? event.channel : null)),
    ).toEqual([3, 3, 3]);
    expect(
      atTicks(parsed.tracks[0]!)
        .filter(
          ({ tick, event }) =>
            tick === 0 &&
            event.type !== 'trackName' &&
            event.type !== 'setTempo' &&
            event.type !== 'timeSignature' &&
            event.type !== 'endOfTrack',
        )
        .map(({ event }) => event.type),
    ).toEqual(['sysEx', 'marker', 'text']);

    const imported = importMidi(bytes, importOptions(project));
    expect(imported.ok).toBe(true);
    if (!imported.ok) throw new Error(imported.error.message);
    expect(imported.value.project.tracks[0]?.midiChannel).toBe(3);
    expect(
      imported.value.project.tracks[0]?.passthrough.map(({ tick, event }) => [
        tick,
        event.type,
      ]),
    ).toEqual([
      [0, 'controller'],
      [0, 'programChange'],
      [0, 'pitchBend'],
    ]);
    expect(
      imported.value.project.conductorEvents.map(({ tick, event }) => [
        tick,
        event.type,
      ]),
    ).toEqual([
      [0, 'sysEx'],
      [0, 'marker'],
      [0, 'text'],
    ]);
  });

  test('keeps passthrough ticks fixed when notes move and extends endOfTrack', () => {
    const base = createProject();
    const project = deepFreeze(
      createProject({
        tracks: [
          {
            ...base.tracks[0]!,
            passthrough: [
              {
                tick: 800 as Tick,
                event: {
                  type: 'controller',
                  channel: 0,
                  controllerType: 1,
                  value: 45,
                },
              },
            ],
          },
        ],
        notes: [note(base, 'moved-note', { start: 480 as Tick })],
      }),
    );
    const bytes = mustExport(project).bytes;
    const events = atTicks(parseMidi(bytes).tracks[1]!);
    expect(
      events.find(({ event }) => event.type === 'controller'),
    ).toMatchObject({ tick: 800 });
    expect(
      events.find(({ event }) => event.type === 'endOfTrack'),
    ).toMatchObject({ tick: 800 });

    const imported = importMidi(bytes, importOptions(project));
    expect(imported.ok).toBe(true);
    if (!imported.ok) throw new Error(imported.error.message);
    expect(imported.value.project.notes[0]?.start).toBe(480);
    expect(imported.value.project.tracks[0]?.passthrough[0]?.tick).toBe(800);
  });

  test('writes empty and percussion tracks in project order', () => {
    const base = createProject();
    const project = deepFreeze(
      createProject({
        tracks: [
          base.tracks[0]!,
          {
            id: 'empty-track' as Note['trackId'],
            name: 'Empty',
            midiChannel: 1,
            color: { l: 0.72, c: 0.16, h: 195, alpha: 1 },
            passthrough: [],
          },
          {
            id: 'drums' as Note['trackId'],
            name: 'Drums',
            midiChannel: 9,
            color: { l: 0.73, c: 0.17, h: 265, alpha: 1 },
            passthrough: [],
          },
        ],
        notes: [
          note(base, 'lead'),
          note(base, 'drum-note', {
            trackId: 'drums' as Note['trackId'],
            pitch: { basisId: base.space.basis.id, coord: { u: 0, v: 0 } },
          }),
        ],
      }),
    );
    const parsed = parseMidi(mustExport(project).bytes);

    expect(parsed.header.numTracks).toBe(4);
    expect(parsed.tracks.map(trackName)).toEqual([
      'Fixture project',
      'Track 1',
      'Empty',
      'Drums',
    ]);
    expect(parsed.tracks[2]).toEqual([
      expect.objectContaining({ type: 'trackName', text: 'Empty' }),
      expect.objectContaining({ type: 'endOfTrack' }),
    ]);
    expect(parsed.tracks[3]?.some((event) => event.type === 'noteOn')).toBe(
      true,
    );
  });

  test('rejects same channel and pitch overlaps across tracks with their IDs', () => {
    const base = createProject();
    const project = deepFreeze(
      createProject({
        tracks: [
          base.tracks[0]!,
          {
            id: 'track-2' as Note['trackId'],
            name: 'Other',
            midiChannel: 0,
            color: { l: 0.72, c: 0.16, h: 195, alpha: 1 },
            passthrough: [],
          },
        ],
        notes: [
          note(base, 'overlap-a', { duration: 100 as Note['duration'] }),
          note(base, 'overlap-b', {
            trackId: 'track-2' as Note['trackId'],
            start: 50 as Tick,
            duration: 100 as Note['duration'],
          }),
        ],
      }),
    );

    const result = exportMidi(project, exportOptions());

    expect(result).toMatchObject({
      ok: false,
      error: {
        code: 'AmbiguousOverlap',
        noteIds: ['overlap-a', 'overlap-b'],
      },
    });
  });

  test('truncates overlaps and ignores shorter notes with the same start', () => {
    const base = createProject();
    const project = deepFreeze(
      createProject({
        notes: [
          note(base, 'first', { duration: 100 as Note['duration'] }),
          note(base, 'long', {
            start: 50 as Tick,
            duration: 80 as Note['duration'],
          }),
          note(base, 'short', {
            start: 50 as Tick,
            duration: 40 as Note['duration'],
          }),
          note(base, 'later', {
            start: 140 as Tick,
            duration: 10 as Note['duration'],
          }),
        ],
      }),
    );
    const output = mustExport(project, 'truncate');
    const imported = importMidi(output.bytes, importOptions(project));

    expect(imported.ok).toBe(true);
    if (!imported.ok) throw new Error(imported.error.message);
    expect(
      imported.value.project.notes.map(({ start, duration }) => [
        start,
        duration,
      ]),
    ).toEqual([
      [0, 50],
      [50, 80],
      [140, 10],
    ]);
    const overlapDiagnostic = output.diagnostics.find(
      ({ code }) => code === 'overlap-truncated',
    );
    expect(overlapDiagnostic).toMatchObject({
      severity: 'warning',
      message: expect.stringContaining('2 件'),
      noteIds: ['first', 'short'],
    });
    expect(overlapDiagnostic?.message).toContain('tick 50');
  });

  test('does not emit overlap warnings for adjacent notes', () => {
    const base = createProject();
    const project = deepFreeze(
      createProject({
        notes: [
          note(base, 'first', { duration: 100 as Note['duration'] }),
          note(base, 'next', {
            start: 100 as Tick,
            duration: 100 as Note['duration'],
          }),
        ],
      }),
    );
    const output = mustExport(project, 'truncate');

    expect(
      output.diagnostics.filter(({ severity }) => severity === 'warning'),
    ).toEqual([]);
  });

  test('returns typed errors for unsupported pitch, tempo, and PPQ', () => {
    const base = createProject();
    const nonTwelveTone = deepFreeze(
      createProject({
        space: {
          ...base.space,
          tuning: {
            kind: 'equal-step',
            originHz: 261.625565,
            periodRatio: { numerator: 2, denominator: 1 },
            stepsPerPeriod: 19,
            generatorSteps: [7, 4],
          },
        },
      }),
    );
    const unsupportedPitch = exportMidi(nonTwelveTone, exportOptions());
    expect(unsupportedPitch).toMatchObject({
      ok: false,
      error: { code: 'UnsupportedPitch', noteIds: ['note-1'] },
    });

    const unsupportedTempo = exportMidi(
      deepFreeze(
        createProject({
          tempoMap: [{ at: 0 as Tick, microsecondsPerQuarter: 0x1000000 }],
        }),
      ),
      exportOptions(),
    );
    expect(unsupportedTempo).toMatchObject({
      ok: false,
      error: { code: 'UnsupportedTempo' },
    });

    const unsupportedPpq = exportMidi(
      deepFreeze(createProject({ ppq: SMF_MAX_PPQ + 1 })),
      exportOptions(),
    );
    expect(unsupportedPpq).toMatchObject({
      ok: false,
      error: { code: 'UnsupportedPpq' },
    });
  });

  test('does not include track colors in MIDI bytes', () => {
    const project = createProject();
    const recolored = deepFreeze({
      ...project,
      tracks: [
        {
          ...project.tracks[0]!,
          color: { l: 0.73, c: 0.19, h: 275, alpha: 0.7 },
        },
      ],
    });
    expect(mustExport(recolored).bytes).toEqual(mustExport(project).bytes);
  });
});
