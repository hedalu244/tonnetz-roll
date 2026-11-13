import { scaleFromKeySignature } from '../../core/model';
import type { PassthroughEvent } from '../../core/model';
import type { MidiEvent } from 'midi-file';

const writablePassthroughTypes: ReadonlySet<string> = new Set([
  'sequenceNumber',
  'text',
  'copyrightNotice',
  'trackName',
  'instrumentName',
  'lyrics',
  'marker',
  'cuePoint',
  'channelPrefix',
  'portPrefix',
  'endOfTrack',
  'setTempo',
  'smpteOffset',
  'timeSignature',
  'keySignature',
  'sequencerSpecific',
  'unknownMeta',
  'sysEx',
  'endSysEx',
  'noteOff',
  'noteOn',
  'noteAftertouch',
  'controller',
  'programChange',
  'channelAftertouch',
  'pitchBend',
]);

export function classifyUnsupportedEvent(
  event: MidiEvent,
): Readonly<{ kind: string; retain: boolean }> | null {
  const kind: string = event.type;
  switch (event.type) {
    case 'trackName':
    case 'endOfTrack':
    case 'setTempo':
    case 'timeSignature':
    case 'keySignature':
    case 'noteOn':
    case 'noteOff':
      return null;
    case 'unknownMeta':
      return {
        kind: `unknownMeta-${event.metatypeByte.toString(16).padStart(2, '0')}`,
        retain: true,
      };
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
    case 'sequencerSpecific':
      return { kind: event.type, retain: true };
  }
  return { kind, retain: false };
}

function isWritablePassthroughType(type: string): boolean {
  return writablePassthroughTypes.has(type);
}

export function exportablePassthrough(
  events: readonly PassthroughEvent[],
): Readonly<{
  events: readonly PassthroughEvent[];
  ignoredTypes: ReadonlyMap<string, number>;
}> {
  const exportable: PassthroughEvent[] = [];
  const ignoredTypes = new Map<string, number>();
  for (const passthrough of events) {
    const { event } = passthrough;
    if (
      event.type === 'keySignature' &&
      scaleFromKeySignature(event.key, event.scale) !== null
    ) {
      continue;
    }
    if (!isWritablePassthroughType(event.type)) {
      ignoredTypes.set(event.type, (ignoredTypes.get(event.type) ?? 0) + 1);
      continue;
    }
    exportable.push(passthrough);
  }
  return { events: exportable, ignoredTypes };
}
