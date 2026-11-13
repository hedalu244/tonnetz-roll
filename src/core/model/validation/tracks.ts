import { MIDI_CHANNEL_MAX } from '../values';
import { makeOklchColor } from '../color';
import type {
  PassthroughEvent,
  Tick,
  Track,
  TrackId,
  ValidationIssue,
} from '../types';
import { addIssue, readArray, readRecord, readString } from './shared';

export function readTracks(
  value: unknown,
  issues: ValidationIssue[],
  ids: Set<string>,
): readonly Track[] {
  const tracks = readArray(
    value,
    'tracks',
    'invalid-tracks',
    'tracks は配列である必要があります。',
    issues,
  );
  const result: Track[] = [];

  Array.from(tracks).forEach((rawTrack, index) => {
    const path = `tracks[${index}]`;
    const record = readRecord(
      rawTrack,
      path,
      'invalid-track',
      'track はオブジェクトである必要があります。',
      issues,
    );
    const rawId = record.id;
    const id = readString(
      rawId,
      `${path}.id`,
      'invalid-track-id',
      'empty-track-id',
      'track ID',
      issues,
    );
    if (id.length > 0) {
      if (ids.has(id)) {
        addIssue(
          issues,
          `${path}.id`,
          'duplicate-track-id',
          'track ID が重複しています。',
        );
      }
      ids.add(id);
    }

    const name = record.name;
    if (typeof name !== 'string') {
      addIssue(
        issues,
        `${path}.name`,
        'invalid-track-name',
        'track name は文字列である必要があります。',
      );
    }
    const midiChannel = record.midiChannel;
    if (
      typeof midiChannel !== 'number' ||
      !Number.isInteger(midiChannel) ||
      midiChannel < 0 ||
      midiChannel > MIDI_CHANNEL_MAX
    ) {
      addIssue(
        issues,
        `${path}.midiChannel`,
        'invalid-midi-channel',
        'midiChannel は 0..15 の整数である必要があります。',
      );
    }
    const colorIndex = record.colorIndex;
    if (
      typeof colorIndex !== 'number' ||
      !Number.isSafeInteger(colorIndex) ||
      colorIndex < 0
    ) {
      addIssue(
        issues,
        `${path}.colorIndex`,
        'invalid-track',
        'colorIndex は 0 以上の安全な整数である必要があります。',
      );
    }
    const rawColor = record.color;
    let color = null;
    if (rawColor !== null) {
      const parsedColor = makeOklchColor(rawColor);
      if (!parsedColor.ok) {
        addIssue(
          issues,
          `${path}.color`,
          'invalid-track-color',
          parsedColor.error.message,
        );
      } else {
        color = parsedColor.value;
      }
    }

    const passthrough = readPassthroughEvents(
      record.passthrough,
      `${path}.passthrough`,
      issues,
    );

    result.push({
      id: id as TrackId,
      name: typeof name === 'string' ? name : '',
      midiChannel:
        typeof midiChannel === 'number' && Number.isInteger(midiChannel)
          ? midiChannel
          : 0,
      colorIndex:
        typeof colorIndex === 'number' && Number.isSafeInteger(colorIndex)
          ? colorIndex
          : 0,
      color,
      passthrough,
    });
  });

  return result;
}

function cloneImmutable(
  value: unknown,
  seen = new WeakMap<object, unknown>(),
): unknown {
  if (typeof value !== 'object' || value === null) return value;
  const previous = seen.get(value);
  if (previous !== undefined) return previous;
  if (Array.isArray(value)) {
    const copy: unknown[] = [];
    seen.set(value, copy);
    value.forEach((item) => copy.push(cloneImmutable(item, seen)));
    return Object.freeze(copy);
  }
  const copy: Record<string, unknown> = {};
  seen.set(value, copy);
  Object.entries(value).forEach(([key, item]) => {
    copy[key] = cloneImmutable(item, seen);
  });
  return Object.freeze(copy);
}

export function readPassthroughEvents(
  value: unknown,
  path: string,
  issues: ValidationIssue[],
): readonly PassthroughEvent[] {
  const events = readArray(
    value,
    path,
    'invalid-passthrough-events',
    'passthrough は配列である必要があります。',
    issues,
  );
  return events.map((rawEvent, index) => {
    const eventPath = `${path}[${index}]`;
    const record = readRecord(
      rawEvent,
      eventPath,
      'invalid-passthrough-event',
      'passthrough event はオブジェクトである必要があります。',
      issues,
    );
    const tick = record.tick;
    if (typeof tick !== 'number' || !Number.isSafeInteger(tick) || tick < 0) {
      addIssue(
        issues,
        `${eventPath}.tick`,
        'invalid-passthrough-tick',
        'passthrough event の tick は非負の安全な整数である必要があります。',
      );
    }
    const rawMidiEvent = record.event;
    const midiEvent = readRecord(
      rawMidiEvent,
      `${eventPath}.event`,
      'invalid-passthrough-event',
      'passthrough event の event はオブジェクトである必要があります。',
      issues,
    );
    if (typeof midiEvent.type !== 'string') {
      addIssue(
        issues,
        `${eventPath}.event.type`,
        'invalid-passthrough-event-type',
        'passthrough event の type は文字列である必要があります。',
      );
    }
    const immutableEvent = cloneImmutable(midiEvent) as Readonly<
      { type: string } & Record<string, unknown>
    >;
    const safeTick =
      typeof tick === 'number' && Number.isSafeInteger(tick) && tick >= 0
        ? tick
        : 0;
    return {
      tick: safeTick as Tick,
      event: immutableEvent,
    };
  });
}
