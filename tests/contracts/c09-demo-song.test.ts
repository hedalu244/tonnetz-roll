import { readFileSync } from 'node:fs';
import { parseMidi } from 'midi-file';
import { describe, expect, test } from 'vitest';
import { importMidi } from '../../src/adapters/smf';
import { pitchToMidi } from '../../src/core/midi';
import type { MidiPitchReference } from '../../src/core/midi';
import type {
  MusicalSpace,
  RepresentativeProjection,
} from '../../src/core/model';
import type { MidiImportOptions } from '../../src/ports';
import { buildDemoSong } from '../../scripts/demo-song/build.ts';
import { createProject, deepFreeze } from '../fixtures/project';

type NotesData = Readonly<{
  tracks: readonly Readonly<{
    name: string;
    notes: readonly (readonly [number, number, number])[];
  }>[];
}>;

const space: MusicalSpace = createProject().space;
const projection: RepresentativeProjection = {
  horizontalForm: { two: 3.5, three: 4.5 },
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
const importOptions: MidiImportOptions = deepFreeze({
  space,
  projection,
  midiReference,
  idPrefix: 'demo-song',
  title: 'Salut d’Amour',
  trackPalette,
});
const notesData = JSON.parse(
  readFileSync(
    new URL(
      '../../scripts/demo-song/salut-d-amour.notes.json',
      import.meta.url,
    ),
    'utf8',
  ),
) as NotesData;
const demoBytes = new Uint8Array(
  readFileSync(new URL('../../public/demo/salut-d-amour.mid', import.meta.url)),
);

function mustImport(bytes: Uint8Array) {
  const result = importMidi(bytes, importOptions);
  expect(result.ok).toBe(true);
  if (!result.ok) throw new Error(result.error.message);
  return result.value;
}

const imported = mustImport(demoBytes);

function midiNumber(note: (typeof imported.project.notes)[number]): number {
  const pitch = pitchToMidi(imported.project.space, note.pitch, midiReference);
  if (!pitch.ok) throw new Error(pitch.error.message);
  return pitch.value;
}

describe('C09 demo song', () => {
  test('matches the checked-in SMF bytes', () => {
    expect(demoBytes).toEqual(buildDemoSong());
  });

  test('uses format 1 and contains no instrument or channel-control events', () => {
    const midi = parseMidi(demoBytes);
    expect(midi.header).toMatchObject({
      format: 1,
      numTracks: 4,
      ticksPerBeat: 480,
    });
    const noteChannels = midi.tracks
      .slice(1)
      .map((events) =>
        Array.from(
          new Set(
            events.flatMap((event) =>
              event.type === 'noteOn' || event.type === 'noteOff'
                ? [event.channel]
                : [],
            ),
          ),
        ),
      );
    expect(noteChannels).toEqual([[0], [1], [1]]);
    expect(
      midi.tracks
        .slice(1)
        .every((events) => events.some((event) => event.type === 'trackName')),
    ).toBe(true);
    expect(
      midi.tracks
        .flat()
        .some((event) =>
          [
            'programChange',
            'controller',
            'pitchBend',
            'sysEx',
            'endSysEx',
          ].includes(event.type),
        ),
    ).toBe(false);
  });

  test('imports the 100-bar score without diagnostics', () => {
    expect(imported.diagnostics).toEqual([]);
    expect(imported.project.tracks.map(({ name }) => name)).toEqual([
      'ピアノ左手',
      'ピアノ右手',
      'ヴァイオリン',
    ]);
    expect(imported.project.meterMap).toEqual([
      { at: 0, numerator: 2, denominator: 4 },
    ]);
    expect(imported.project.tempoMap[0]).toEqual({
      at: 0,
      microsecondsPerQuarter: 833333,
    });
    expect(
      imported.project.scaleMap.map(({ at, scale }) => [
        at,
        scale.fifths,
        scale.mode,
      ]),
    ).toEqual([
      [0, 4, 'major'],
      [3840, 4, 'minor'],
      [7680, 5, 'major'],
      [11520, 4, 'minor'],
      [15360, 4, 'major'],
      [19200, 4, 'minor'],
      [23040, 5, 'major'],
      [26880, 4, 'minor'],
      [30720, 4, 'major'],
      [34560, 2, 'major'],
      [40320, 1, 'minor'],
      [46080, 4, 'major'],
      [49920, 3, 'minor'],
      [53760, 4, 'major'],
      [63360, 3, 'minor'],
      [67200, 4, 'major'],
      [71040, 4, 'minor'],
      [80640, 4, 'major'],
    ]);

    for (const track of imported.project.tracks) {
      const expected = notesData.tracks.find(({ name }) => name === track.name);
      expect(expected).toBeDefined();
      expect(
        imported.project.notes.filter(({ trackId }) => trackId === track.id),
      ).toHaveLength(expected?.notes.length ?? -1);
    }
    const endTick = Math.max(
      ...imported.project.notes.map(({ start, duration }) => start + duration),
    );
    expect(Math.ceil(endTick / 960)).toBe(100);
  });

  test('stays inside the documented instrument ranges', () => {
    const notesByTrack = new Map(
      imported.project.tracks.map((track) => [
        track.name,
        imported.project.notes
          .filter((note) => note.trackId === track.id)
          .map(midiNumber),
      ]),
    );
    expect(
      Math.min(...(notesByTrack.get('ヴァイオリン') ?? [])),
    ).toBeGreaterThanOrEqual(55);
    for (const trackName of ['ピアノ右手', 'ピアノ左手']) {
      const notes = notesByTrack.get(trackName) ?? [];
      expect(Math.min(...notes)).toBeGreaterThanOrEqual(21);
      expect(Math.max(...notes)).toBeLessThanOrEqual(108);
    }
  });

  test('keeps the three score readings checked against the scan', () => {
    const pianoLeft = imported.project.tracks.find(
      ({ name }) => name === 'ピアノ左手',
    );
    const pianoRight = imported.project.tracks.find(
      ({ name }) => name === 'ピアノ右手',
    );
    const violin = imported.project.tracks.find(
      ({ name }) => name === 'ヴァイオリン',
    );
    expect(pianoLeft).toBeDefined();
    expect(pianoRight).toBeDefined();
    expect(violin).toBeDefined();

    const leftFirstBar = imported.project.notes
      .filter(({ trackId, start }) => trackId === pianoLeft?.id && start < 960)
      .map((note) => ({ midi: midiNumber(note), duration: note.duration }));
    const lowestLeft = leftFirstBar.reduce((lowest, note) =>
      note.midi < lowest.midi ? note : lowest,
    );
    expect(lowestLeft).toEqual({ midi: 40, duration: 960 });

    const firstRightChord = imported.project.notes
      .filter(
        ({ trackId, start }) => trackId === pianoRight?.id && start === 240,
      )
      .map(midiNumber)
      .sort((left, right) => left - right);
    expect(firstRightChord).toEqual([59, 64, 68]);

    const firstViolinInBar3 = imported.project.notes.find(
      ({ trackId, start }) => trackId === violin?.id && start === 1920,
    );
    expect(firstViolinInBar3).toBeDefined();
    expect(
      firstViolinInBar3 === undefined
        ? undefined
        : midiNumber(firstViolinInBar3),
    ).toBe(80);
    expect(firstViolinInBar3?.duration).toBe(480);
  });
});
