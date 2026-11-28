import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { writeMidi } from 'midi-file';
import type { MidiData, MidiEvent } from 'midi-file';

type Note = readonly [start: number, duration: number, midi: number];
type DemoSongData = Readonly<{
  ppq: number;
  bars: number;
  tracks: readonly Readonly<{ name: string; notes: readonly Note[] }>[];
}>;
type TrackTarget = 'violin' | 'piano';
type DynamicMark = 'ppp' | 'pp' | 'p' | 'mp' | 'mf' | 'f' | 'ff' | 'sf' | 'sfz';
type TimedEvent = Readonly<{
  at: number;
  order: number;
  event: {
    [Kind in MidiEvent['type']]: Omit<
      Extract<MidiEvent, { type: Kind }>,
      'deltaTime'
    >;
  }[MidiEvent['type']];
}>;

const song = JSON.parse(
  readFileSync(new URL('./salut-d-amour.notes.json', import.meta.url), 'utf8'),
) as DemoSongData;

// 元の小節番号を添え、演奏順の小節で編集値を管理する。
const tempoChanges = [
  { bar: 1, sourceBar: 1, bpm: 72, label: 'Andantino' }, // 元小節1
  { bar: 17, sourceBar: 17, bpm: 63, label: 'rit.' }, // 元小節17
  { bar: 33, sourceBar: 19, bpm: 63, label: 'rit.' }, // 元小節19
  { bar: 48, sourceBar: 34, bpm: 66, label: 'poco rit.' }, // 元小節34
  { bar: 49, sourceBar: 35, bpm: 72, label: 'a tempo' }, // 元小節35
  { bar: 56, sourceBar: 42, bpm: 63, label: 'rit.' }, // 元小節42
  { bar: 57, sourceBar: 43, bpm: 72, label: 'a tempo' }, // 元小節43
  { bar: 72, sourceBar: 58, bpm: 80, label: 'string.' }, // 元小節58
  { bar: 76, sourceBar: 62, bpm: 80, label: 'accel.' }, // 元小節62
  { bar: 80, sourceBar: 66, bpm: 63, label: 'rit.' }, // 元小節66
  { bar: 83, sourceBar: 69, bpm: 54, label: 'rit. molto' }, // 元小節69
  { bar: 85, sourceBar: 71, bpm: 60, label: 'Tempo più lento' }, // 元小節71
  { bar: 91, sourceBar: 77, bpm: 66, label: 'poco rit.' }, // 元小節77
  { bar: 93, sourceBar: 79, bpm: 72, label: 'a tempo' }, // 元小節79
  { bar: 97, sourceBar: 83, bpm: 63, label: 'rall.' }, // 元小節83
  { bar: 100, sourceBar: 86, bpm: 48, label: '終止のフェルマータ' }, // 元小節86
] as const;

const keyChanges = [
  { bar: 1, sourceBar: 1, fifths: 4, mode: 'major' }, // 原譜小節1
  { bar: 5, sourceBar: 5, fifths: 4, mode: 'minor' }, // 原譜小節5
  { bar: 9, sourceBar: 9, fifths: 5, mode: 'major' }, // 原譜小節9
  { bar: 13, sourceBar: 13, fifths: 4, mode: 'minor' }, // 原譜小節13
  { bar: 17, sourceBar: 17, fifths: 4, mode: 'major' }, // 原譜小節17
  { bar: 21, sourceBar: 5, fifths: 4, mode: 'minor' }, // 原譜小節5
  { bar: 25, sourceBar: 9, fifths: 5, mode: 'major' }, // 原譜小節9
  { bar: 29, sourceBar: 13, fifths: 4, mode: 'minor' }, // 原譜小節13
  { bar: 33, sourceBar: 19, fifths: 4, mode: 'major' }, // 原譜小節19
  { bar: 37, sourceBar: 23, fifths: 2, mode: 'major' }, // 原譜小節23
  { bar: 43, sourceBar: 29, fifths: 1, mode: 'minor' }, // 原譜小節29
  { bar: 49, sourceBar: 35, fifths: 4, mode: 'major' }, // 原譜小節35
  { bar: 53, sourceBar: 39, fifths: 3, mode: 'minor' }, // 原譜小節39
  { bar: 57, sourceBar: 43, fifths: 4, mode: 'major' }, // 原譜小節43
  { bar: 67, sourceBar: 53, fifths: 3, mode: 'minor' }, // 原譜小節53
  { bar: 71, sourceBar: 57, fifths: 4, mode: 'major' }, // 原譜小節57
  { bar: 75, sourceBar: 61, fifths: 4, mode: 'minor' }, // 原譜小節61
  { bar: 85, sourceBar: 71, fifths: 4, mode: 'major' }, // 原譜小節71
] as const;

const dynamics: readonly Readonly<{
  bar: number;
  sourceBar: number;
  target: TrackTarget;
  mark: DynamicMark;
  velocity: number;
}>[] = [
  { bar: 1, sourceBar: 1, target: 'piano', mark: 'mf', velocity: 72 }, // 元小節1
  { bar: 3, sourceBar: 3, target: 'violin', mark: 'p', velocity: 48 }, // 元小節3
  { bar: 3, sourceBar: 3, target: 'piano', mark: 'pp', velocity: 36 }, // 元小節3
  { bar: 13, sourceBar: 13, target: 'violin', mark: 'sf', velocity: 16 }, // 元小節13
  { bar: 15, sourceBar: 15, target: 'violin', mark: 'p', velocity: 48 }, // 元小節15
  { bar: 15, sourceBar: 15, target: 'piano', mark: 'p', velocity: 48 }, // 元小節15
  { bar: 17, sourceBar: 17, target: 'piano', mark: 'pp', velocity: 36 }, // 元小節17
  { bar: 19, sourceBar: 3, target: 'violin', mark: 'p', velocity: 48 }, // 元小節3
  { bar: 19, sourceBar: 3, target: 'piano', mark: 'pp', velocity: 36 }, // 元小節3
  { bar: 21, sourceBar: 21, target: 'violin', mark: 'pp', velocity: 36 }, // 元小節21
  { bar: 21, sourceBar: 21, target: 'piano', mark: 'ppp', velocity: 28 }, // 元小節21
  { bar: 29, sourceBar: 13, target: 'violin', mark: 'sf', velocity: 16 }, // 元小節13
  { bar: 31, sourceBar: 15, target: 'violin', mark: 'p', velocity: 48 }, // 元小節15
  { bar: 31, sourceBar: 15, target: 'piano', mark: 'p', velocity: 48 }, // 元小節15
  { bar: 33, sourceBar: 19, target: 'piano', mark: 'pp', velocity: 36 }, // 元小節19
  { bar: 35, sourceBar: 21, target: 'violin', mark: 'pp', velocity: 36 }, // 元小節21
  { bar: 43, sourceBar: 29, target: 'violin', mark: 'p', velocity: 48 }, // 元小節29
  { bar: 45, sourceBar: 31, target: 'violin', mark: 'sf', velocity: 16 }, // 元小節31
  { bar: 45, sourceBar: 31, target: 'piano', mark: 'f', velocity: 88 }, // 元小節31
  { bar: 47, sourceBar: 33, target: 'violin', mark: 'p', velocity: 48 }, // 元小節33
  { bar: 48, sourceBar: 34, target: 'violin', mark: 'pp', velocity: 36 }, // 元小節34
  { bar: 48, sourceBar: 34, target: 'piano', mark: 'pp', velocity: 36 }, // 元小節34
  { bar: 56, sourceBar: 42, target: 'violin', mark: 'f', velocity: 88 }, // 元小節42
  { bar: 57, sourceBar: 43, target: 'violin', mark: 'p', velocity: 48 }, // 元小節43
  { bar: 57, sourceBar: 43, target: 'piano', mark: 'p', velocity: 48 }, // 元小節43
  { bar: 61, sourceBar: 47, target: 'piano', mark: 'p', velocity: 48 }, // 元小節47
  { bar: 69, sourceBar: 55, target: 'violin', mark: 'p', velocity: 48 }, // 元小節55
  { bar: 69, sourceBar: 55, target: 'piano', mark: 'p', velocity: 48 }, // 元小節55
  { bar: 73, sourceBar: 59, target: 'violin', mark: 'ff', velocity: 100 }, // 元小節59
  { bar: 73, sourceBar: 59, target: 'piano', mark: 'sf', velocity: 16 }, // 元小節59
  { bar: 76, sourceBar: 62, target: 'violin', mark: 'p', velocity: 48 }, // 元小節62
  { bar: 76, sourceBar: 62, target: 'piano', mark: 'p', velocity: 48 }, // 元小節62
  { bar: 80, sourceBar: 66, target: 'piano', mark: 'f', velocity: 88 }, // 元小節66
  { bar: 82, sourceBar: 68, target: 'violin', mark: 'ff', velocity: 100 }, // 元小節68
  { bar: 83, sourceBar: 69, target: 'violin', mark: 'p', velocity: 48 }, // 元小節69
  { bar: 83, sourceBar: 69, target: 'piano', mark: 'pp', velocity: 36 }, // 元小節69
  { bar: 85, sourceBar: 71, target: 'violin', mark: 'pp', velocity: 36 }, // 元小節71
  { bar: 85, sourceBar: 71, target: 'piano', mark: 'pp', velocity: 36 }, // 元小節71
  { bar: 89, sourceBar: 75, target: 'piano', mark: 'ppp', velocity: 28 }, // 元小節75
  { bar: 96, sourceBar: 82, target: 'piano', mark: 'pp', velocity: 36 }, // 元小節82
] as const;

function absoluteBarTick(bar: number): number {
  return (bar - 1) * song.ppq * 2;
}

function keyScale(mode: 'major' | 'minor'): number {
  return mode === 'major' ? 0 : 1;
}

function utf8ByteString(value: string): string {
  return Array.from(new TextEncoder().encode(value), (byte) =>
    String.fromCharCode(byte),
  ).join('');
}

function eventsToTrack(events: TimedEvent[], endTick: number): MidiEvent[] {
  events.push({
    at: endTick,
    order: 99,
    event: { type: 'endOfTrack', meta: true },
  });
  events.sort((left, right) => left.at - right.at || left.order - right.order);
  let previousTick = 0;
  return events.map(({ at, event }) => {
    const deltaTime = at - previousTick;
    previousTick = at;
    return { ...event, deltaTime } as MidiEvent;
  });
}

function velocityAt(track: TrackTarget, tick: number): number {
  const bar = Math.floor(tick / (song.ppq * 2)) + 1;
  const current = dynamics
    .filter(
      (event) =>
        event.target === track &&
        event.bar <= bar &&
        event.mark !== 'sf' &&
        event.mark !== 'sfz',
    )
    .at(-1);
  return current === undefined ? 60 : current.velocity;
}

function noteTrack(index: number): MidiEvent[] {
  const track = song.tracks[index];
  if (track === undefined) return [];
  const target: TrackTarget = index === 0 ? 'violin' : 'piano';
  const channel = index === 0 ? 0 : 1;
  const events: TimedEvent[] = [
    {
      at: 0,
      order: 0,
      event: {
        type: 'trackName',
        meta: true,
        text: utf8ByteString(track.name),
      },
    },
  ];
  const accents = dynamics.filter(
    (event) =>
      event.target === target && (event.mark === 'sf' || event.mark === 'sfz'),
  );
  const accentedNotes = new Set<number>();
  for (const accent of accents) {
    const accentTick = absoluteBarTick(accent.bar);
    const candidate = track.notes.find(([start]) => start >= accentTick);
    if (candidate !== undefined)
      accentedNotes.add(candidate[0] * 1000 + candidate[2]);
  }

  for (const [start, duration, noteNumber] of track.notes) {
    const isAccented = accentedNotes.has(start * 1000 + noteNumber);
    const velocity = Math.min(
      127,
      velocityAt(target, start) + (isAccented ? 16 : 0),
    );
    events.push({
      at: start,
      order: 3,
      event: { type: 'noteOn', channel, noteNumber, velocity },
    });
    events.push({
      at: start + duration,
      order: 2,
      event: { type: 'noteOff', channel, noteNumber, velocity: 0 },
    });
  }
  return eventsToTrack(events, song.bars * song.ppq * 2);
}

export function buildDemoSong(): Uint8Array {
  const conductorEvents: TimedEvent[] = [
    {
      at: 0,
      order: 0,
      event: {
        type: 'timeSignature',
        meta: true,
        numerator: 2,
        denominator: 4,
        metronome: 24,
        thirtyseconds: 8,
      },
    },
  ];
  for (const change of tempoChanges) {
    conductorEvents.push({
      at: absoluteBarTick(change.bar),
      order: 1,
      event: {
        type: 'setTempo',
        meta: true,
        microsecondsPerBeat: Math.round(60_000_000 / change.bpm),
      },
    });
  }
  for (const change of keyChanges) {
    conductorEvents.push({
      at: absoluteBarTick(change.bar),
      order: 2,
      event: {
        type: 'keySignature',
        meta: true,
        key: change.fifths,
        scale: keyScale(change.mode),
      },
    });
  }
  const tracks = [
    eventsToTrack(conductorEvents, song.bars * song.ppq * 2),
    ...song.tracks.map((_, index) => noteTrack(index)),
  ];
  const data: MidiData = {
    header: { format: 1, numTracks: tracks.length, ticksPerBeat: song.ppq },
    tracks,
  };
  return Uint8Array.from(writeMidi(data));
}

function runAsCommand(): boolean {
  const script = process.argv[1];
  return (
    script !== undefined &&
    pathToFileURL(resolve(script)).href === import.meta.url
  );
}

if (runAsCommand()) {
  const output = fileURLToPath(
    new URL('../../public/demo/salut-d-amour.mid', import.meta.url),
  );
  mkdirSync(dirname(output), { recursive: true });
  writeFileSync(output, buildDemoSong());
}
