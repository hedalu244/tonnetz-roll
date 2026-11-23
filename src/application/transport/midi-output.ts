import { pitchToMidi } from '../../core/midi';
import type {
  MidiPitchMappingError,
  MidiPitchReference,
} from '../../core/midi';
import { err, MIDI_CHANNEL_MAX, ok } from '../../core/model';
import type { AudioSeconds, MidiNote, Project, Result } from '../../core/model';
import type { NoteVoicePlan, TimedMidiOutputMessage } from '../../ports';

export type MidiNoteTargetError =
  MidiPitchMappingError | Readonly<{ code: 'UnknownTrack'; message: string }>;

export function voiceMidiNote(
  project: Project,
  voice: Pick<NoteVoicePlan, 'trackId' | 'pitch'>,
  reference: MidiPitchReference,
): Result<Readonly<{ channel: number; note: MidiNote }>, MidiNoteTargetError> {
  const track = project.tracks.find(({ id }) => id === voice.trackId);
  if (track === undefined)
    return err(
      Object.freeze({
        code: 'UnknownTrack',
        message: '発音先のトラックが見つかりません。',
      }),
    );
  const note = pitchToMidi(project.space, voice.pitch, reference);
  if (!note.ok) return err(note.error);
  return ok(Object.freeze({ channel: track.midiChannel, note: note.value }));
}

export function silenceMessages(
  at: AudioSeconds,
): readonly TimedMidiOutputMessage[] {
  const messages: TimedMidiOutputMessage[] = [];
  for (let channel = 0; channel <= MIDI_CHANNEL_MAX; channel += 1) {
    messages.push(
      Object.freeze({
        at,
        message: Object.freeze({
          type: 'control-change',
          channel,
          controller: 123,
          value: 0,
        }),
      }),
      Object.freeze({
        at,
        message: Object.freeze({
          type: 'control-change',
          channel,
          controller: 64,
          value: 0,
        }),
      }),
    );
  }
  return Object.freeze(messages);
}
