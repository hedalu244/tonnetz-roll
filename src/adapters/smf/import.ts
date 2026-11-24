import { parseMidi } from 'midi-file';
import type { MidiEvent } from 'midi-file';
import { classifyUnsupportedEvent } from './passthrough';
import {
  err,
  makeMidiNote,
  nextTrackColor,
  MIDI_CHANNEL_MAX,
  MIDI_NOTE_MAX,
  ok,
  scaleFromKeySignature,
  SMF_MAX_PPQ,
  VELOCITY_MAX,
  validateProject,
} from '../../core/model';
import type {
  Diagnostic,
  PythagoreanMonzo,
  OklchColor,
  PassthroughEvent,
  Result,
  ScaleDefinition,
} from '../../core/model';
import { pitchFromMidi } from '../../core/midi';
import type { MidiPitchMappingError } from '../../core/midi';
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
  pitch: PythagoreanMonzo;
  start: number;
  trackIndex: number;
  trackId: string;
  velocity: number;
}>;
type ImportedNote = Readonly<{
  id: string;
  note: Readonly<{
    duration: number;
    pitch: PythagoreanMonzo;
    start: number;
    trackId: string;
    velocity: number;
  }>;
  order: number;
}>;
type MapEntry<T> = Readonly<{ tick: number; value: T }>;
type NoteRepairSummary = { count: number; first?: OpenNote };

type RmidExtraction = Readonly<{ bytes: Uint8Array; isRmid: boolean }>;
type RetainedEvent = Readonly<{
  event: MidiEvent;
  tick: number;
  trackIndex: number;
}>;
type ImportedTrack = {
  id: string;
  name: string;
  midiChannel: number;
  color: OklchColor;
  passthrough: PassthroughEvent[];
};
type SortedNoteGroups = readonly (readonly [string, NoteGroup])[];
type TimelineState = Readonly<{
  tempoByTick: Map<number, MapEntry<number>>;
  meterByTick: Map<
    number,
    MapEntry<Readonly<{ numerator: number; denominator: number }>>
  >;
  scaleByTick: Map<number, MapEntry<ScaleDefinition>>;
  unsupportedCounts: Map<string, number>;
  ignoredCounts: Map<string, number>;
  retainedEvents: RetainedEvent[];
  sustainDetected: boolean;
  conflictingTempoCount: number;
  firstConflictingTempo?:
    Readonly<{ track: ParsedTrack; tick: number }> | undefined;
  conflictingMeterCount: number;
  firstConflictingMeter?:
    Readonly<{ track: ParsedTrack; tick: number }> | undefined;
  conflictingKeySignatureCount: number;
  firstConflictingKeySignature?:
    Readonly<{ track: ParsedTrack; tick: number }> | undefined;
  invalidKeySignatureCount: number;
  firstInvalidKeySignature?:
    Readonly<{ track: ParsedTrack; tick: number }> | undefined;
}>;
type NoteImportState = Readonly<{
  noteGroups: Map<string, NoteGroup>;
  channelSets: Map<number, Set<number>>;
  pitchCache: Map<number, Result<PythagoreanMonzo, MidiPitchMappingError>>;
  openNotes: Map<string, OpenNote[]>;
  importedNotes: ImportedNote[];
  noteOrder: number;
  unmatchedCount: number;
  firstUnmatched?: Readonly<{ track: ParsedTrack; tick: number }> | undefined;
  zeroLengthNotes: NoteRepairSummary;
  unterminatedNotes: NoteRepairSummary;
}>;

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

function hasSignature(
  bytes: Uint8Array,
  offset: number,
  signature: string,
): boolean {
  if (offset + signature.length > bytes.length) return false;
  return [...signature].every(
    (character, index) => bytes[offset + index] === character.charCodeAt(0),
  );
}

function readUint32Le(bytes: Uint8Array, offset: number): number | undefined {
  if (offset + 4 > bytes.length) return undefined;
  return (
    (bytes[offset] ?? 0) +
    (bytes[offset + 1] ?? 0) * 0x100 +
    (bytes[offset + 2] ?? 0) * 0x10000 +
    (bytes[offset + 3] ?? 0) * 0x1000000
  );
}

function extractRmid(
  bytes: Uint8Array,
): Result<RmidExtraction, MidiImportError> {
  if (!hasSignature(bytes, 0, 'RIFF') || !hasSignature(bytes, 8, 'RMID')) {
    return ok({ bytes, isRmid: false });
  }

  const riffSize = readUint32Le(bytes, 4);
  const riffEnd = riffSize === undefined ? Number.NaN : 8 + riffSize;
  if (
    riffSize === undefined ||
    riffSize < 4 ||
    !Number.isSafeInteger(riffEnd) ||
    riffEnd > bytes.length
  ) {
    return err(
      importError('InvalidFile', fileContext('RMID の範囲が不正です。')),
    );
  }

  let position = 12;
  let data: Uint8Array | undefined;
  while (position < riffEnd) {
    if (position + 8 > riffEnd) {
      return err(
        importError('InvalidFile', fileContext('RMID チャンクが不正です。')),
      );
    }
    const chunkSize = readUint32Le(bytes, position + 4);
    if (chunkSize === undefined) {
      return err(
        importError('InvalidFile', fileContext('RMID チャンクが不正です。')),
      );
    }
    const chunkStart = position + 8;
    const chunkEnd = chunkStart + chunkSize;
    const paddedEnd = chunkEnd + (chunkSize % 2);
    if (chunkEnd > riffEnd || paddedEnd > riffEnd) {
      return err(
        importError(
          'InvalidFile',
          fileContext('RMID チャンクの範囲が不正です。'),
        ),
      );
    }
    if (data === undefined && hasSignature(bytes, position, 'data')) {
      data = bytes.subarray(chunkStart, chunkEnd);
    }
    position = paddedEnd;
  }

  if (data === undefined) {
    return err(
      importError(
        'InvalidFile',
        fileContext('RMID に data チャンクがありません。'),
      ),
    );
  }
  return ok({ bytes: data, isRmid: true });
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
  Readonly<{ ppq: number; tracks: readonly ParsedTrack[]; isRmid: boolean }>,
  MidiImportError
> {
  const extracted = extractRmid(bytes);
  if (!extracted.ok) return extracted;

  let parsed: ReturnType<typeof parseMidi>;
  try {
    parsed = parseMidi(extracted.value.bytes);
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
  return ok({ ppq, tracks, isRmid: extracted.value.isRmid });
}

function isChannelEvent(event: MidiEvent): event is Extract<
  MidiEvent,
  {
    type:
      | 'controller'
      | 'programChange'
      | 'pitchBend'
      | 'channelAftertouch'
      | 'noteAftertouch';
  }
> {
  return (
    event.type === 'controller' ||
    event.type === 'programChange' ||
    event.type === 'pitchBend' ||
    event.type === 'channelAftertouch' ||
    event.type === 'noteAftertouch'
  );
}

function toPassthroughEvent(event: MidiEvent, tick: number): PassthroughEvent {
  const payload: Record<string, unknown> = {};
  Object.entries(event).forEach(([key, value]) => {
    if (key !== 'deltaTime') payload[key] = value;
  });
  return {
    tick: tick as PassthroughEvent['tick'],
    event: payload as Readonly<{ type: string } & Record<string, unknown>>,
  };
}

function collectTimelineEvents(
  tracks: readonly ParsedTrack[],
): Result<TimelineState, MidiImportError> {
  const tempoByTick = new Map<number, MapEntry<number>>();
  const meterByTick = new Map<
    number,
    MapEntry<Readonly<{ numerator: number; denominator: number }>>
  >();
  const scaleByTick = new Map<number, MapEntry<ScaleDefinition>>();
  const unsupportedCounts = new Map<string, number>();
  const ignoredCounts = new Map<string, number>();
  const retainedEvents: RetainedEvent[] = [];
  let sustainDetected = false;
  let conflictingTempoCount = 0;
  let firstConflictingTempo:
    Readonly<{ track: ParsedTrack; tick: number }> | undefined;
  let conflictingMeterCount = 0;
  let firstConflictingMeter:
    Readonly<{ track: ParsedTrack; tick: number }> | undefined;
  let conflictingKeySignatureCount = 0;
  let firstConflictingKeySignature:
    Readonly<{ track: ParsedTrack; tick: number }> | undefined;
  let invalidKeySignatureCount = 0;
  let firstInvalidKeySignature:
    Readonly<{ track: ParsedTrack; tick: number }> | undefined;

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
          conflictingTempoCount += 1;
          firstConflictingTempo ??= { track, tick };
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
          conflictingMeterCount += 1;
          firstConflictingMeter ??= { track, tick };
        }
        meterByTick.set(tick, { tick, value: meter });
      } else if (event.type === 'keySignature') {
        const scale = scaleFromKeySignature(event.key, event.scale);
        if (scale === null) {
          invalidKeySignatureCount += 1;
          firstInvalidKeySignature ??= { track, tick };
          retainedEvents.push({ event, tick, trackIndex: track.index });
        } else {
          const previous = scaleByTick.get(tick);
          if (
            previous !== undefined &&
            (previous.value.fifths !== scale.fifths ||
              previous.value.mode !== scale.mode)
          ) {
            conflictingKeySignatureCount += 1;
            firstConflictingKeySignature ??= { track, tick };
          }
          scaleByTick.set(tick, { tick, value: scale });
        }
      }

      const classification = classifyUnsupportedEvent(event);
      if (classification !== null) {
        const { kind, retain } = classification;
        unsupportedCounts.set(kind, (unsupportedCounts.get(kind) ?? 0) + 1);
        if (retain) {
          retainedEvents.push({ event, tick, trackIndex: track.index });
        } else {
          ignoredCounts.set(kind, (ignoredCounts.get(kind) ?? 0) + 1);
        }
      }
      if (event.type === 'controller' && event.controllerType === 64) {
        sustainDetected = true;
      }
    }
  }

  return ok({
    tempoByTick,
    meterByTick,
    scaleByTick,
    unsupportedCounts,
    ignoredCounts,
    retainedEvents,
    sustainDetected,
    conflictingTempoCount,
    firstConflictingTempo,
    conflictingMeterCount,
    firstConflictingMeter,
    conflictingKeySignatureCount,
    firstConflictingKeySignature,
    invalidKeySignatureCount,
    firstInvalidKeySignature,
  });
}

function importNotes(
  tracks: readonly ParsedTrack[],
  options: MidiImportOptions,
): Result<NoteImportState, MidiImportError> {
  const noteGroups = new Map<string, NoteGroup>();
  const channelSets = new Map<number, Set<number>>();
  const pitchCache = new Map<
    number,
    Result<PythagoreanMonzo, MidiPitchMappingError>
  >();
  const openNotes = new Map<string, OpenNote[]>();
  const importedNotes: ImportedNote[] = [];
  let noteOrder = 0;
  let unmatchedCount = 0;
  let firstUnmatched:
    Readonly<{ track: ParsedTrack; tick: number }> | undefined;
  const zeroLengthNotes: NoteRepairSummary = { count: 0 };
  const unterminatedNotes: NoteRepairSummary = { count: 0 };

  for (const track of tracks) {
    for (const { event, tick, order } of track.events) {
      if (event.type !== 'noteOn' && event.type !== 'noteOff') continue;
      if (
        !Number.isInteger(event.channel) ||
        event.channel < 0 ||
        event.channel > MIDI_CHANNEL_MAX ||
        !Number.isInteger(event.noteNumber) ||
        event.noteNumber < 0 ||
        event.noteNumber > MIDI_NOTE_MAX ||
        !Number.isInteger(event.velocity) ||
        event.velocity < 0 ||
        event.velocity > VELOCITY_MAX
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
        const duration = Math.max(1, tick - open.start);
        if (tick === open.start) {
          zeroLengthNotes.count += 1;
          if (
            zeroLengthNotes.first === undefined ||
            open.order < zeroLengthNotes.first.order
          ) {
            zeroLengthNotes.first = open;
          }
        }
        importedNotes.push({
          id: open.id,
          order: open.order,
          note: {
            duration,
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
    for (const open of queue) {
      const track = tracks[open.trackIndex];
      if (track === undefined) continue;
      const lastEvent = track.events[track.events.length - 1];
      if (lastEvent === undefined) continue;
      const duration = Math.max(1, lastEvent.tick - open.start);
      unterminatedNotes.count += 1;
      if (
        unterminatedNotes.first === undefined ||
        open.order < unterminatedNotes.first.order
      ) {
        unterminatedNotes.first = open;
      }
      importedNotes.push({
        id: open.id,
        order: open.order,
        note: {
          duration,
          pitch: open.pitch,
          start: open.start,
          trackId: open.trackId,
          velocity: open.velocity,
        },
      });
    }
  }

  return ok({
    noteGroups,
    channelSets,
    pitchCache,
    openNotes,
    importedNotes,
    noteOrder,
    unmatchedCount,
    firstUnmatched,
    zeroLengthNotes,
    unterminatedNotes,
  });
}

function buildImportedTracks(
  tracks: readonly ParsedTrack[],
  options: MidiImportOptions,
  noteGroups: Map<string, NoteGroup>,
  channelSets: Map<number, Set<number>>,
): Readonly<{ outputTracks: ImportedTrack[]; sortedGroups: SortedNoteGroups }> {
  const sortedGroups = [...noteGroups.entries()].sort((left, right) => {
    const leftGroup = left[1];
    const rightGroup = right[1];
    return (
      leftGroup.firstNoteTick - rightGroup.firstNoteTick ||
      leftGroup.trackIndex - rightGroup.trackIndex ||
      leftGroup.firstNoteOrder - rightGroup.firstNoteOrder
    );
  });
  const outputTracks: ImportedTrack[] = [];
  for (const [key, group] of sortedGroups) {
    const source = tracks[group.trackIndex];
    const channels = channelSets.get(group.trackIndex);
    const name =
      source === undefined
        ? `Track ${group.trackIndex + 1}`
        : `${source.name}${(channels?.size ?? 0) > 1 ? ` Ch ${group.channel + 1}` : ''}`;
    outputTracks.push({
      id: `${options.idPrefix}-track-${key.replace(':', '-')}`,
      name,
      midiChannel: group.channel,
      color: nextTrackColor(outputTracks, options.trackPalette),
      passthrough: [],
    });
  }
  if (outputTracks.length === 0) {
    outputTracks.push({
      id: `${options.idPrefix}-track-0-0`,
      name: 'Track 1',
      midiChannel: 0,
      color: nextTrackColor(outputTracks, options.trackPalette),
      passthrough: [],
    });
  }
  return { outputTracks, sortedGroups };
}

function routePassthroughEvents(
  events: readonly RetainedEvent[],
  outputTracks: ImportedTrack[],
  sortedGroups: SortedNoteGroups,
): PassthroughEvent[] {
  const trackEventLists = new Map(
    outputTracks.map((track) => [track.id, [] as PassthroughEvent[]]),
  );
  const trackBySourceChannel = new Map<string, ImportedTrack>();
  outputTracks.forEach((track, index) => {
    const group = sortedGroups[index]?.[1];
    if (group !== undefined)
      trackBySourceChannel.set(`${group.trackIndex}:${group.channel}`, track);
  });
  const conductorEvents: PassthroughEvent[] = [];
  for (const { event, tick, trackIndex } of events) {
    const target = isChannelEvent(event)
      ? trackBySourceChannel.get(`${trackIndex}:${event.channel}`)
      : undefined;
    const passthrough = toPassthroughEvent(event, tick);
    if (target === undefined) {
      conductorEvents.push(passthrough);
    } else {
      trackEventLists.get(target.id)?.push(passthrough);
    }
  }
  outputTracks.forEach((track) => {
    track.passthrough = trackEventLists.get(track.id) ?? [];
  });
  return conductorEvents;
}

function buildImportDiagnostics(
  tracks: readonly ParsedTrack[],
  isRmid: boolean,
  timeline: TimelineState,
  notes: NoteImportState,
  sortedGroups: SortedNoteGroups,
): Diagnostic[] {
  const diagnostics: Diagnostic[] = [];
  if (
    notes.zeroLengthNotes.count > 0 &&
    notes.zeroLengthNotes.first !== undefined
  ) {
    const first = notes.zeroLengthNotes.first;
    const track = tracks[first.trackIndex];
    diagnostics.push({
      code: 'zero-length-note-repaired',
      severity: 'warning',
      message: `長さ 0 tick のノートを ${notes.zeroLengthNotes.count} 件、1 tick に補正しました。最初: ${track === undefined ? `Track ${first.trackIndex + 1}, tick ${first.start}` : context(track, first.start)}: ${noteName(first.noteNumber)}。`,
      noteIds: [],
    });
  }
  if (
    notes.unterminatedNotes.count > 0 &&
    notes.unterminatedNotes.first !== undefined
  ) {
    const first = notes.unterminatedNotes.first;
    const track = tracks[first.trackIndex];
    diagnostics.push({
      code: 'unterminated-note-closed',
      severity: 'warning',
      message: `note-off がないノートを ${notes.unterminatedNotes.count} 件、各トラックの最終 tick で閉じました。最初: ${track === undefined ? `Track ${first.trackIndex + 1}, tick ${first.start}` : context(track, first.start)}: ${noteName(first.noteNumber)}。`,
      noteIds: [],
    });
  }
  if (
    timeline.conflictingTempoCount > 0 &&
    timeline.firstConflictingTempo !== undefined
  ) {
    diagnostics.push({
      code: 'conflicting-tempo-repaired',
      severity: 'warning',
      message: `同じ tick の競合テンポを ${timeline.conflictingTempoCount} 件、ファイル順の後の値に補正しました。最初: ${context(timeline.firstConflictingTempo.track, timeline.firstConflictingTempo.tick)}。`,
      noteIds: [],
    });
  }
  if (
    timeline.conflictingMeterCount > 0 &&
    timeline.firstConflictingMeter !== undefined
  ) {
    diagnostics.push({
      code: 'conflicting-meter-repaired',
      severity: 'warning',
      message: `同じ tick の競合拍子を ${timeline.conflictingMeterCount} 件、ファイル順の後の値に補正しました。最初: ${context(timeline.firstConflictingMeter.track, timeline.firstConflictingMeter.tick)}。`,
      noteIds: [],
    });
  }
  if (
    timeline.conflictingKeySignatureCount > 0 &&
    timeline.firstConflictingKeySignature !== undefined
  ) {
    diagnostics.push({
      code: 'conflicting-key-signature-repaired',
      severity: 'warning',
      message: `同じ tick の競合調号を ${timeline.conflictingKeySignatureCount} 件、ファイル順の後の値に補正しました。最初: ${context(timeline.firstConflictingKeySignature.track, timeline.firstConflictingKeySignature.tick)}。`,
      noteIds: [],
    });
  }
  if (
    timeline.invalidKeySignatureCount > 0 &&
    timeline.firstInvalidKeySignature !== undefined
  ) {
    diagnostics.push({
      code: 'invalid-key-signature-preserved',
      severity: 'warning',
      message: `不正な調号を ${timeline.invalidKeySignatureCount} 件、元の位置に保持しました。最初: ${context(timeline.firstInvalidKeySignature.track, timeline.firstInvalidKeySignature.tick)}。`,
      noteIds: [],
    });
  }
  if (isRmid) {
    diagnostics.push({
      code: 'rmid-container-read',
      severity: 'info',
      message: 'RMID コンテナから MIDI データを読み込みました。',
      noteIds: [],
    });
  }
  for (const [kind, count] of [...timeline.unsupportedCounts.entries()].sort(
    ([left], [right]) => left.localeCompare(right),
  )) {
    if (timeline.ignoredCounts.has(kind)) continue;
    diagnostics.push({
      code: `unsupported-${kind}`,
      severity: 'warning',
      message: `再生に使わない${unsupportedEventLabel(kind)}を ${count} 件保持しました。`,
      noteIds: [],
    });
  }
  for (const [kind, count] of [...timeline.ignoredCounts.entries()].sort(
    ([left], [right]) => left.localeCompare(right),
  )) {
    diagnostics.push({
      code: `unsupported-${kind}`,
      severity: 'warning',
      message: `未対応の${unsupportedEventLabel(kind)}を ${count} 件無視しました。`,
      noteIds: [],
    });
  }
  if (notes.unmatchedCount > 0 && notes.firstUnmatched !== undefined) {
    diagnostics.push({
      code: 'unmatched-note-off',
      severity: 'warning',
      message: `${context(notes.firstUnmatched.track, notes.firstUnmatched.tick)}: 対応する note-on がない note-off を ${notes.unmatchedCount} 件無視しました。`,
      noteIds: [],
    });
  }
  if (timeline.sustainDetected) {
    diagnostics.push({
      code: 'sustain-may-change-playback',
      severity: 'warning',
      message:
        'Sustain (CC 64) を再生に使わないため、再生結果が変わる可能性があります。',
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
  return diagnostics;
}

export function importMidi(
  bytes: Uint8Array,
  options: MidiImportOptions,
): Result<MidiImport, MidiImportError> {
  const parsedResult = parseTracks(bytes);
  if (!parsedResult.ok) return parsedResult;
  const { ppq, tracks, isRmid } = parsedResult.value;
  const timelineResult = collectTimelineEvents(tracks);
  if (!timelineResult.ok) return timelineResult;
  const { tempoByTick, meterByTick, scaleByTick, retainedEvents } =
    timelineResult.value;
  const notesResult = importNotes(tracks, options);
  if (!notesResult.ok) return notesResult;
  const { noteGroups, channelSets, importedNotes } = notesResult.value;

  const { outputTracks, sortedGroups } = buildImportedTracks(
    tracks,
    options,
    noteGroups,
    channelSets,
  );
  const conductorEvents = routePassthroughEvents(
    retainedEvents,
    outputTracks,
    sortedGroups,
  );

  const tempos = [...tempoByTick.values()].sort((a, b) => a.tick - b.tick);
  const meters = [...meterByTick.values()].sort((a, b) => a.tick - b.tick);
  const diagnostics = buildImportDiagnostics(
    tracks,
    isRmid,
    timelineResult.value,
    notesResult.value,
    sortedGroups,
  );

  const notes = importedNotes
    .sort((a, b) => a.note.start - b.note.start || a.order - b.order)
    .map(({ id, note }) => ({ id, ...note }));
  const projectResult = validateProject({
    schemaVersion: 0,
    title: options.title,
    ppq,
    space: options.space,
    tracks: outputTracks,
    conductorEvents,
    notes,
    tempoMap: tempos.map(({ tick, value }) => ({
      at: tick,
      microsecondsPerQuarter: value,
    })),
    meterMap: meters.map(({ tick, value }) => ({ at: tick, ...value })),
    scaleMap: [...scaleByTick.values()]
      .sort((left, right) => left.tick - right.tick)
      .map(({ tick, value }) => ({ at: tick, scale: value })),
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
