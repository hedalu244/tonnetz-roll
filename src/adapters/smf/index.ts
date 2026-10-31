import { parseMidi } from 'midi-file';
import type { MidiEvent } from 'midi-file';
import {
  err,
  makeMidiNote,
  ok,
  SMF_MAX_PPQ,
  validateProject,
} from '../../core/model';
import type { Diagnostic, LatticePitch, Result } from '../../core/model';
import { pitchFromMidi } from '../../core/pitch';
import type { PitchMappingError } from '../../core/pitch';
import type {
  MidiImport,
  MidiImportError,
  MidiImportOptions,
} from '../../ports';

type ParsedEvent = Readonly<{ event: MidiEvent; tick: number; order: number }>;
type ParsedTrack = Readonly<{
  events: readonly ParsedEvent[];
  index: number;
  name: string;
}>;
type NoteGroup = {
  channel: number;
  firstNoteTick: number;
  firstNoteOrder: number;
  trackIndex: number;
};
type OpenNote = Readonly<{
  id: string;
  noteNumber: number;
  order: number;
  pitch: LatticePitch;
  start: number;
  trackIndex: number;
  trackId: string;
  velocity: number;
}>;
type ImportedNote = Readonly<{
  id: string;
  note: Readonly<{
    duration: number;
    pitch: LatticePitch;
    start: number;
    trackId: string;
    velocity: number;
  }>;
  order: number;
}>;
type MapEntry<T> = Readonly<{ tick: number; value: T }>;

const noteNames = [
  'C',
  'C#',
  'D',
  'D#',
  'E',
  'F',
  'F#',
  'G',
  'G#',
  'A',
  'A#',
  'B',
] as const;

function importError(
  code: MidiImportError['code'],
  message: string,
): MidiImportError {
  return Object.freeze({ code, message });
}

function context(track: ParsedTrack, tick: number): string {
  const fallbackName = `Track ${track.index + 1}`;
  return track.name === fallbackName
    ? `${track.name}, tick ${tick}`
    : `${track.name} (Track ${track.index + 1}), tick ${tick}`;
}

function fileContext(message: string): string {
  return `Track 1, tick 0: ${message}`;
}

function noteName(noteNumber: number): string {
  return `${noteNames[noteNumber % 12]}${Math.floor(noteNumber / 12) - 1}`;
}

function decodeTrackName(text: string): string {
  const bytes = new Uint8Array(text.length);
  for (let index = 0; index < text.length; index += 1) {
    const code = text.charCodeAt(index);
    if (code > 0xff) return text;
    bytes[index] = code;
  }
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  } catch {
    try {
      return new TextDecoder('shift_jis', { fatal: true }).decode(bytes);
    } catch {
      return text;
    }
  }
}

function unsupportedEventLabel(kind: string): string {
  switch (kind) {
    case 'controller':
      return 'CC イベント';
    case 'pitchBend':
      return 'Pitch Bend イベント';
    case 'programChange':
      return 'Program Change イベント';
    case 'channelAftertouch':
      return 'Channel Aftertouch イベント';
    case 'noteAftertouch':
      return 'Note Aftertouch イベント';
    case 'keySignature':
      return '調号イベント';
    case 'sysEx':
      return 'SysEx イベント';
    default:
      return `その他のイベント (${kind})`;
  }
}

function isPositivePowerOfTwo(value: number): boolean {
  if (!Number.isSafeInteger(value) || value < 1) return false;
  let remaining = value;
  while (remaining % 2 === 0) remaining /= 2;
  return remaining === 1;
}

function parseTracks(
  bytes: Uint8Array,
): Result<
  Readonly<{ ppq: number; tracks: readonly ParsedTrack[] }>,
  MidiImportError
> {
  let parsed: ReturnType<typeof parseMidi>;
  try {
    parsed = parseMidi(bytes);
  } catch {
    return err(
      importError('InvalidFile', fileContext('MIDI 構文を解析できません。')),
    );
  }

  const header = parsed.header;
  if (header.format === 2) {
    return err(
      importError(
        'UnsupportedFormat',
        fileContext('SMF format 2 は未対応です。'),
      ),
    );
  }
  if (header.format !== 0 && header.format !== 1) {
    return err(
      importError('InvalidFile', fileContext('SMF format が不正です。')),
    );
  }
  if (
    header.framesPerSecond !== undefined ||
    header.ticksPerFrame !== undefined
  ) {
    return err(
      importError('SmpteTiming', fileContext('SMPTE 時間方式は未対応です。')),
    );
  }
  const ppq = header.ticksPerBeat;
  if (
    typeof ppq !== 'number' ||
    !Number.isSafeInteger(ppq) ||
    ppq < 1 ||
    ppq > SMF_MAX_PPQ
  ) {
    return err(
      importError(
        'InvalidPpq',
        fileContext(`PPQ は 1..${SMF_MAX_PPQ} の整数である必要があります。`),
      ),
    );
  }
  if (
    !Array.isArray(parsed.tracks) ||
    parsed.tracks.length !== header.numTracks ||
    parsed.tracks.length < 1 ||
    (header.format === 0 && parsed.tracks.length !== 1)
  ) {
    return err(
      importError('InvalidFile', fileContext('SMF のトラック数が不正です。')),
    );
  }

  const tracks: ParsedTrack[] = [];
  for (const [index, events] of parsed.tracks.entries()) {
    let tick = 0;
    const parsedEvents: ParsedEvent[] = [];
    const name = decodeTrackName(
      events.find((event) => event.type === 'trackName')?.text ??
        `Track ${index + 1}`,
    );
    let sawEndOfTrack = false;

    for (const [order, event] of events.entries()) {
      if (
        !Number.isSafeInteger(event.deltaTime) ||
        event.deltaTime < 0 ||
        !Number.isSafeInteger(tick + event.deltaTime)
      ) {
        return err(
          importError(
            'InvalidFile',
            `${name} (Track ${index + 1}), tick ${tick}: delta time が不正です。`,
          ),
        );
      }
      tick += event.deltaTime;
      if (sawEndOfTrack) {
        return err(
          importError(
            'InvalidFile',
            `${name} (Track ${index + 1}), tick ${tick}: endOfTrack の後にイベントがあります。`,
          ),
        );
      }
      if (event.type === 'endOfTrack') sawEndOfTrack = true;
      parsedEvents.push({ event, tick, order });
    }
    if (!sawEndOfTrack) {
      return err(
        importError(
          'InvalidFile',
          `${name} (Track ${index + 1}), tick ${tick}: endOfTrack がありません。`,
        ),
      );
    }
    tracks.push({ events: parsedEvents, index, name });
  }
  return ok({ ppq, tracks });
}

function unsupportedKind(event: MidiEvent): string | null {
  switch (event.type) {
    case 'trackName':
    case 'endOfTrack':
    case 'setTempo':
    case 'timeSignature':
    case 'noteOn':
    case 'noteOff':
      return null;
    case 'controller':
    case 'programChange':
    case 'pitchBend':
    case 'channelAftertouch':
    case 'noteAftertouch':
    case 'sysEx':
    case 'endSysEx':
    case 'sequenceNumber':
    case 'text':
    case 'copyrightNotice':
    case 'instrumentName':
    case 'lyrics':
    case 'marker':
    case 'cuePoint':
    case 'channelPrefix':
    case 'portPrefix':
    case 'smpteOffset':
    case 'keySignature':
    case 'sequencerSpecific':
      return event.type;
    case 'unknownMeta':
      return `unknownMeta-${event.metatypeByte.toString(16).padStart(2, '0')}`;
  }
}

export function importMidi(
  bytes: Uint8Array,
  options: MidiImportOptions,
): Result<MidiImport, MidiImportError> {
  const parsedResult = parseTracks(bytes);
  if (!parsedResult.ok) return parsedResult;
  const { ppq, tracks } = parsedResult.value;
  const tempoByTick = new Map<number, MapEntry<number>>();
  const meterByTick = new Map<
    number,
    MapEntry<Readonly<{ numerator: number; denominator: number }>>
  >();
  const unsupportedCounts = new Map<string, number>();
  const noteGroups = new Map<string, NoteGroup>();
  const channelSets = new Map<number, Set<number>>();
  const pitchCache = new Map<number, Result<LatticePitch, PitchMappingError>>();
  const openNotes = new Map<string, OpenNote[]>();
  const importedNotes: ImportedNote[] = [];
  let noteOrder = 0;
  let unmatchedCount = 0;
  let firstUnmatched:
    Readonly<{ track: ParsedTrack; tick: number }> | undefined;
  let sustainDetected = false;

  for (const track of tracks) {
    for (const { event, tick } of track.events) {
      if (event.type === 'setTempo') {
        if (
          !Number.isSafeInteger(event.microsecondsPerBeat) ||
          event.microsecondsPerBeat <= 0
        ) {
          return err(
            importError(
              'InvalidFile',
              `${context(track, tick)}: テンポ値が不正です。`,
            ),
          );
        }
        const previous = tempoByTick.get(tick);
        if (
          previous !== undefined &&
          previous.value !== event.microsecondsPerBeat
        ) {
          return err(
            importError(
              'ConflictingTempo',
              `${context(track, tick)}: 同じ tick に異なるテンポがあります。`,
            ),
          );
        }
        tempoByTick.set(tick, {
          tick,
          value: event.microsecondsPerBeat,
        });
      } else if (event.type === 'timeSignature') {
        const meter = {
          numerator: event.numerator,
          denominator: event.denominator,
        };
        if (
          !Number.isSafeInteger(meter.numerator) ||
          meter.numerator < 1 ||
          !isPositivePowerOfTwo(meter.denominator)
        ) {
          return err(
            importError(
              'InvalidFile',
              `${context(track, tick)}: 拍子値が不正です。`,
            ),
          );
        }
        const previous = meterByTick.get(tick);
        if (
          previous !== undefined &&
          (previous.value.numerator !== meter.numerator ||
            previous.value.denominator !== meter.denominator)
        ) {
          return err(
            importError(
              'ConflictingMeter',
              `${context(track, tick)}: 同じ tick に異なる拍子があります。`,
            ),
          );
        }
        meterByTick.set(tick, { tick, value: meter });
      }

      const kind = unsupportedKind(event);
      if (kind !== null) {
        unsupportedCounts.set(kind, (unsupportedCounts.get(kind) ?? 0) + 1);
      }
      if (event.type === 'controller' && event.controllerType === 64) {
        sustainDetected = true;
      }
    }
  }

  for (const track of tracks) {
    for (const { event, tick, order } of track.events) {
      if (event.type !== 'noteOn' && event.type !== 'noteOff') continue;
      if (
        !Number.isInteger(event.channel) ||
        event.channel < 0 ||
        event.channel > 15 ||
        !Number.isInteger(event.noteNumber) ||
        event.noteNumber < 0 ||
        event.noteNumber > 127 ||
        !Number.isInteger(event.velocity) ||
        event.velocity < 0 ||
        event.velocity > 127
      ) {
        return err(
          importError(
            'InvalidFile',
            `${context(track, tick)}: ノートイベントが不正です。`,
          ),
        );
      }

      const noteOff = event.type === 'noteOff' || event.velocity === 0;
      const pairKey = `${track.index}:${event.channel}`;
      const noteKey = `${pairKey}:${event.noteNumber}`;
      if (noteOff) {
        const queue = openNotes.get(noteKey);
        const open = queue?.shift();
        if (open === undefined) {
          unmatchedCount += 1;
          firstUnmatched ??= { track, tick };
          continue;
        }
        if (open.start === tick) {
          return err(
            importError(
              'ZeroLengthNote',
              `${context(track, tick)}: ${noteName(event.noteNumber)} のノート長が 0 tick です。`,
            ),
          );
        }
        importedNotes.push({
          id: open.id,
          order: open.order,
          note: {
            duration: tick - open.start,
            pitch: open.pitch,
            start: open.start,
            trackId: open.trackId,
            velocity: open.velocity,
          },
        });
        continue;
      }

      let group = noteGroups.get(pairKey);
      if (group === undefined) {
        group = {
          channel: event.channel,
          firstNoteTick: tick,
          firstNoteOrder: order,
          trackIndex: track.index,
        };
        noteGroups.set(pairKey, group);
        const channels = channelSets.get(track.index) ?? new Set<number>();
        channels.add(event.channel);
        channelSets.set(track.index, channels);
      }

      let mapped = pitchCache.get(event.noteNumber);
      if (mapped === undefined) {
        const midiNote = makeMidiNote(event.noteNumber);
        if (!midiNote.ok) {
          return err(
            importError(
              'InvalidFile',
              `${context(track, tick)}: MIDI 音高が不正です。`,
            ),
          );
        }
        mapped = pitchFromMidi(
          options.space,
          midiNote.value,
          options.midiReference,
          options.projection,
        );
        pitchCache.set(event.noteNumber, mapped);
      }
      if (!mapped.ok) {
        return err(
          importError(
            'PitchMapping',
            `${context(track, tick)}: ${noteName(event.noteNumber)} を格子座標へ変換できません (${mapped.error.code})。`,
          ),
        );
      }

      const id = `${options.idPrefix}-note-${noteOrder}`;
      const queue = openNotes.get(noteKey) ?? [];
      queue.push({
        id,
        noteNumber: event.noteNumber,
        order: noteOrder,
        pitch: mapped.value,
        start: tick,
        trackIndex: track.index,
        trackId: `${options.idPrefix}-track-${track.index}-${event.channel}`,
        velocity: event.velocity,
      });
      openNotes.set(noteKey, queue);
      noteOrder += 1;
    }
  }

  for (const queue of openNotes.values()) {
    const open = queue[0];
    if (open === undefined) continue;
    const track = tracks[open.trackIndex];
    if (track === undefined) continue;
    return err(
      importError(
        'UnterminatedNote',
        `${context(track, open.start)}: ${noteName(open.noteNumber)} に対応する note-off がありません。`,
      ),
    );
  }

  const sortedGroups = [...noteGroups.entries()].sort((left, right) => {
    const leftGroup = left[1];
    const rightGroup = right[1];
    return (
      leftGroup.firstNoteTick - rightGroup.firstNoteTick ||
      leftGroup.trackIndex - rightGroup.trackIndex ||
      leftGroup.firstNoteOrder - rightGroup.firstNoteOrder
    );
  });
  const outputTracks = sortedGroups.map(([key, group]) => {
    const source = tracks[group.trackIndex];
    const channels = channelSets.get(group.trackIndex);
    const name =
      source === undefined
        ? `Track ${group.trackIndex + 1}`
        : `${source.name}${(channels?.size ?? 0) > 1 ? ` Ch ${group.channel + 1}` : ''}`;
    return {
      id: `${options.idPrefix}-track-${key.replace(':', '-')}`,
      name,
      midiChannel: group.channel,
    };
  });
  if (outputTracks.length === 0) {
    outputTracks.push({
      id: `${options.idPrefix}-track-0-0`,
      name: 'Track 1',
      midiChannel: 0,
    });
  }

  const tempos = [...tempoByTick.values()].sort((a, b) => a.tick - b.tick);
  const meters = [...meterByTick.values()].sort((a, b) => a.tick - b.tick);
  const diagnostics: Diagnostic[] = [];
  if (tempoByTick.has(0) === false) {
    tempos.unshift({ tick: 0, value: 500000 });
    diagnostics.push({
      code: 'default-tempo',
      severity: 'info',
      message: 'tick 0 にテンポがないため、500000 µs/四分音符を補いました。',
      noteIds: [],
    });
  }
  if (!meterByTick.has(0)) {
    meters.unshift({
      tick: 0,
      value: { numerator: 4, denominator: 4 },
    });
    diagnostics.push({
      code: 'default-meter',
      severity: 'info',
      message: 'tick 0 に拍子がないため、4/4 を補いました。',
      noteIds: [],
    });
  }

  for (const [kind, count] of [...unsupportedCounts.entries()].sort(
    ([a], [b]) => a.localeCompare(b),
  )) {
    diagnostics.push({
      code: `unsupported-${kind}`,
      severity: 'warning',
      message: `未対応の${unsupportedEventLabel(kind)}を ${count} 件無視しました。`,
      noteIds: [],
    });
  }
  if (unmatchedCount > 0 && firstUnmatched !== undefined) {
    diagnostics.push({
      code: 'unmatched-note-off',
      severity: 'warning',
      message: `${context(firstUnmatched.track, firstUnmatched.tick)}: 対応する note-on がない note-off を ${unmatchedCount} 件無視しました。`,
      noteIds: [],
    });
  }
  if (sustainDetected) {
    diagnostics.push({
      code: 'sustain-may-change-playback',
      severity: 'warning',
      message:
        'Sustain (CC 64) を保持しないため、再生結果が変わる可能性があります。',
      noteIds: [],
    });
  }
  if (sortedGroups.some(([, group]) => group.channel === 9)) {
    diagnostics.push({
      code: 'percussion-excluded',
      severity: 'info',
      message: '打楽器チャンネルは保持しましたが、分析と再生の対象外です。',
      noteIds: [],
    });
  }

  const notes = importedNotes
    .sort((a, b) => a.note.start - b.note.start || a.order - b.order)
    .map(({ id, note }) => ({ id, ...note }));
  const projectResult = validateProject({
    schemaVersion: 1,
    title: options.title,
    ppq,
    space: options.space,
    tracks: outputTracks,
    notes,
    tempoMap: tempos.map(({ tick, value }) => ({
      at: tick,
      microsecondsPerQuarter: value,
    })),
    meterMap: meters.map(({ tick, value }) => ({ at: tick, ...value })),
  });
  if (!projectResult.ok) {
    const issue = projectResult.error[0];
    return err(
      importError(
        'InvalidFile',
        fileContext(
          issue === undefined
            ? 'Project の検証に失敗しました。'
            : `Project の検証に失敗しました (${issue.path}: ${issue.code})。`,
        ),
      ),
    );
  }

  return ok({ project: projectResult.value, diagnostics });
}
