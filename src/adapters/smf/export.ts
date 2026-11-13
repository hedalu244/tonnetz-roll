import { writeMidi } from 'midi-file';
import type { MidiData, MidiEvent } from 'midi-file';
import { err, ok, SMF_MAX_PPQ } from '../../core/model';
import type {
  Diagnostic,
  Note,
  NoteId,
  PassthroughEvent,
  Project,
  Result,
} from '../../core/model';
import { exportablePassthrough } from './passthrough';
import { pitchToMidi } from '../../core/pitch';
import type {
  MidiExport,
  MidiExportError,
  MidiExportOptions,
} from '../../ports';

type ExportNote = Readonly<{
  channel: number;
  end: number;
  id: NoteId;
  midi: number;
  note: Note;
  order: number;
}>;

type TimedEvent = Readonly<{
  event: MidiEvent;
  tick: number;
  order: number;
}>;

const MIDI_METRONOME = 24;
const MIDI_THIRTYSECONDS = 8;
const MAX_TEMPO = 0xffffff;

function exportError(
  code: MidiExportError['code'],
  message: string,
  noteIds: readonly NoteId[] = [],
): Result<never, MidiExportError> {
  return err(
    Object.freeze({ code, message, noteIds: Object.freeze([...noteIds]) }),
  );
}

function toDeltaEvents(events: readonly TimedEvent[]): MidiEvent[] {
  const ordered = [...events].sort(
    (left, right) =>
      left.tick - right.tick ||
      eventPriority(left.event) - eventPriority(right.event) ||
      left.order - right.order,
  );
  let previousTick = 0;
  return ordered.map(({ event, tick }) => {
    const deltaTime = tick - previousTick;
    previousTick = tick;
    return { ...event, deltaTime } as MidiEvent;
  });
}

function eventPriority(event: MidiEvent): number {
  if (event.type === 'trackName') return -1;
  if (event.type === 'noteOff') return 0;
  if (event.type === 'noteOn') return 2;
  if (event.type === 'endOfTrack') return 3;
  return 1;
}

function noteGroups(notes: readonly ExportNote[]): Map<string, ExportNote[]> {
  const groups = new Map<string, ExportNote[]>();
  for (const note of notes) {
    const key = `${note.channel}:${note.midi}`;
    const group = groups.get(key) ?? [];
    group.push(note);
    groups.set(key, group);
  }
  return groups;
}

function overlapPair(left: ExportNote, right: ExportNote): boolean {
  return left.note.start < right.end && right.note.start < left.end;
}

function rejectedOverlapIds(notes: readonly ExportNote[]): readonly NoteId[] {
  const overlapping = new Set<NoteId>();
  for (const group of noteGroups(notes).values()) {
    for (let left = 0; left < group.length; left += 1) {
      const first = group[left];
      if (first === undefined) continue;
      for (let right = left + 1; right < group.length; right += 1) {
        const second = group[right];
        if (second !== undefined && overlapPair(first, second)) {
          overlapping.add(first.id);
          overlapping.add(second.id);
        }
      }
    }
  }
  return notes.filter(({ id }) => overlapping.has(id)).map(({ id }) => id);
}

function truncateOverlaps(notes: readonly ExportNote[]): Readonly<{
  notes: readonly ExportNote[];
  changed: readonly ExportNote[];
  firstTick: number | null;
}> {
  const exported = new Map(notes.map((note) => [note.id, note]));
  const changed = new Set<NoteId>();
  let firstTick: number | null = null;

  for (const group of noteGroups(notes).values()) {
    const ordered = [...group].sort(
      (left, right) =>
        left.note.start - right.note.start ||
        right.note.duration - left.note.duration ||
        left.order - right.order,
    );
    let previous: ExportNote | undefined;
    for (const current of ordered) {
      if (
        previous !== undefined &&
        current.note.start === previous.note.start
      ) {
        exported.delete(current.id);
        changed.add(current.id);
        firstTick =
          firstTick === null
            ? current.note.start
            : Math.min(firstTick, current.note.start);
        continue;
      }
      if (previous !== undefined && current.note.start < previous.end) {
        const end = current.note.start;
        exported.set(previous.id, { ...previous, end });
        changed.add(previous.id);
        firstTick =
          firstTick === null
            ? current.note.start
            : Math.min(firstTick, current.note.start);
      }
      previous = current;
    }
  }

  return {
    notes: notes.flatMap((note) => {
      const replacement = exported.get(note.id);
      return replacement === undefined ? [] : [replacement];
    }),
    changed: notes.filter(({ id }) => changed.has(id)),
    firstTick,
  };
}

function tempoEvents(
  project: Project,
): Result<readonly TimedEvent[], MidiExportError> {
  const events: TimedEvent[] = [];
  let order = 0;
  for (const point of project.tempoMap) {
    const tempo = Math.round(point.microsecondsPerQuarter);
    if (!Number.isSafeInteger(tempo) || tempo < 1 || tempo > MAX_TEMPO) {
      return exportError(
        'UnsupportedTempo',
        'SMF で扱えないテンポが含まれています。',
      );
    }
    events.push({
      tick: point.at,
      order: order++,
      event: { deltaTime: 0, type: 'setTempo', microsecondsPerBeat: tempo },
    });
  }
  for (const point of project.meterMap) {
    events.push({
      tick: point.at,
      order: order++,
      event: {
        deltaTime: 0,
        type: 'timeSignature',
        numerator: point.numerator,
        denominator: point.denominator,
        metronome: MIDI_METRONOME,
        thirtyseconds: MIDI_THIRTYSECONDS,
      },
    });
  }
  for (const point of project.scaleMap) {
    events.push({
      tick: point.at,
      order: order++,
      event: {
        deltaTime: 0,
        type: 'keySignature',
        key: point.scale.fifths,
        scale: point.scale.mode === 'minor' ? 1 : 0,
      },
    });
  }
  return ok(events);
}

function conductorTrack(
  project: Project,
  tempoEventsResult: readonly TimedEvent[],
  passthrough: readonly PassthroughEvent[],
): MidiEvent[] {
  const events: TimedEvent[] = [
    {
      tick: 0,
      order: -1,
      event: { deltaTime: 0, type: 'trackName', text: project.title },
    },
  ];
  events.push(...tempoEventsResult);
  passthrough.forEach(({ tick, event }, order) => {
    events.push({
      tick,
      order: tempoEventsResult.length + order,
      event: { ...event } as unknown as MidiEvent,
    });
  });
  const endTick = events.reduce(
    (latest, { tick }) => Math.max(latest, tick),
    0,
  );
  events.push({
    tick: endTick,
    order: Number.MAX_SAFE_INTEGER,
    event: { deltaTime: 0, type: 'endOfTrack' },
  });
  return toDeltaEvents(events);
}

function noteTrack(
  trackName: string,
  notes: readonly ExportNote[],
  passthrough: readonly PassthroughEvent[],
  midiChannel: number,
): MidiEvent[] {
  const events: TimedEvent[] = [
    {
      tick: 0,
      order: -1,
      event: { deltaTime: 0, type: 'trackName', text: trackName },
    },
  ];
  let order = 0;
  let endTick = 0;
  passthrough.forEach(({ tick, event }, eventOrder) => {
    events.push({
      tick,
      order: eventOrder - passthrough.length,
      event: {
        ...event,
        ...('channel' in event ? { channel: midiChannel } : {}),
      } as unknown as MidiEvent,
    });
    endTick = Math.max(endTick, tick);
  });
  for (const { channel, end, midi, note } of notes) {
    events.push({
      tick: note.start,
      order: order++,
      event: {
        deltaTime: 0,
        type: 'noteOn',
        channel,
        noteNumber: midi,
        velocity: note.velocity,
      },
    });
    events.push({
      tick: end,
      order: order++,
      event: {
        deltaTime: 0,
        type: 'noteOff',
        channel,
        noteNumber: midi,
        velocity: 0,
      },
    });
    endTick = Math.max(endTick, end);
  }
  events.push({
    tick: endTick,
    order: Number.MAX_SAFE_INTEGER,
    event: { deltaTime: 0, type: 'endOfTrack' },
  });
  return toDeltaEvents(events);
}

export const exportMidi = (
  project: Project,
  options: MidiExportOptions,
): Result<MidiExport, MidiExportError> => {
  if (
    !Number.isSafeInteger(project.ppq) ||
    project.ppq < 1 ||
    project.ppq > SMF_MAX_PPQ
  ) {
    return exportError(
      'UnsupportedPpq',
      `SMF で扱えない PPQ です (1..${SMF_MAX_PPQ})。`,
    );
  }

  const tempo = tempoEvents(project);
  if (!tempo.ok) return tempo;

  const mappedNotes: ExportNote[] = [];
  const unsupportedPitches: NoteId[] = [];
  for (const [order, note] of project.notes.entries()) {
    const mapped = pitchToMidi(
      project.space,
      note.pitch,
      options.midiReference,
    );
    if (!mapped.ok) {
      unsupportedPitches.push(note.id);
      continue;
    }
    const track = project.tracks.find(({ id }) => id === note.trackId);
    if (track === undefined) continue;
    mappedNotes.push({
      channel: track.midiChannel,
      end: note.start + note.duration,
      id: note.id,
      midi: mapped.value,
      note,
      order,
    });
  }
  if (unsupportedPitches.length > 0) {
    return exportError(
      'UnsupportedPitch',
      'MIDI 音高へ変換できないノートが含まれています。',
      unsupportedPitches,
    );
  }

  let finalNotes: readonly ExportNote[] = mappedNotes;
  let overlapDiagnostic: Diagnostic | undefined;
  if (options.overlap === 'reject') {
    const overlaps = rejectedOverlapIds(mappedNotes);
    if (overlaps.length > 0) {
      return exportError(
        'AmbiguousOverlap',
        '同じチャンネルと音高に重なるノートがあります。',
        overlaps,
      );
    }
  } else {
    const truncated = truncateOverlaps(mappedNotes);
    finalNotes = truncated.notes;
    if (truncated.changed.length > 0 && truncated.firstTick !== null) {
      overlapDiagnostic = Object.freeze({
        code: 'overlap-truncated',
        severity: 'warning',
        message: `同音の重なりを ${truncated.changed.length} 件補正しました。最初: tick ${truncated.firstTick}。`,
        noteIds: Object.freeze(truncated.changed.map(({ id }) => id)),
      });
    }
  }

  const conductorPassthrough = exportablePassthrough(project.conductorEvents);
  const ignoredPassthroughTypes = new Map(conductorPassthrough.ignoredTypes);
  const conductor = conductorTrack(
    project,
    tempo.value,
    conductorPassthrough.events,
  );
  const tracks = project.tracks.map((track) => {
    const passthrough = exportablePassthrough(track.passthrough);
    for (const [type, count] of passthrough.ignoredTypes) {
      ignoredPassthroughTypes.set(
        type,
        (ignoredPassthroughTypes.get(type) ?? 0) + count,
      );
    }
    return noteTrack(
      track.name,
      finalNotes.filter(({ note }) => note.trackId === track.id),
      passthrough.events,
      track.midiChannel,
    );
  });
  const data: MidiData = {
    header: {
      format: 1,
      numTracks: tracks.length + 1,
      ticksPerBeat: project.ppq,
    },
    tracks: [conductor, ...tracks],
  };
  const diagnostics: Diagnostic[] = [];
  if (project.notes.length > 0) {
    diagnostics.push(
      Object.freeze({
        code: 'CoordinatesDropped',
        severity: 'info',
        message: 'MIDI には格子座標が保存されません。',
        noteIds: Object.freeze(project.notes.map(({ id }) => id)),
      }),
    );
  }
  if (overlapDiagnostic !== undefined) diagnostics.push(overlapDiagnostic);
  for (const [type, count] of [...ignoredPassthroughTypes.entries()].sort(
    ([left], [right]) => left.localeCompare(right),
  )) {
    diagnostics.push(
      Object.freeze({
        code: 'unsupported-passthrough-event',
        severity: 'warning',
        message: `書き出せない passthrough イベント (${type}) を ${count} 件無視しました。`,
        noteIds: Object.freeze([]),
      }),
    );
  }

  return ok(
    Object.freeze({
      bytes: Uint8Array.from(writeMidi(data, { running: true })),
      diagnostics: Object.freeze(diagnostics),
    }),
  );
};
