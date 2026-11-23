import { describe, expect, test } from 'vitest';
import { makeAudioSeconds, type TrackId } from '../../src/core/model';
import {
  silenceMessages,
  voiceMidiNote,
} from '../../src/application/transport';
import { DEFAULT_MIDI_REFERENCE } from '../../src/composition/defaults';
import { createProject, deepFreeze } from '../fixtures/project';

function audioSeconds(value: number) {
  const result = makeAudioSeconds(value);
  if (!result.ok) throw new Error('fixture audio time is invalid');
  return result.value;
}

describe('C07 MIDI output', () => {
  test('maps a note voice to its track channel and known MIDI note', () => {
    const base = createProject();
    const project = deepFreeze({
      ...base,
      tracks: [{ ...base.tracks[0]!, midiChannel: 11 }],
    });
    const voice = deepFreeze({
      trackId: project.tracks[0]!.id,
      pitch: {
        ...project.notes[0]!.pitch,
        coord: { u: 1, v: 0 },
      },
    });
    const before = structuredClone({ project, voice });

    expect(voiceMidiNote(project, voice, DEFAULT_MIDI_REFERENCE)).toEqual({
      ok: true,
      value: { channel: 11, note: 67 },
    });
    expect(project).toEqual(before.project);
    expect(voice).toEqual(before.voice);
  });

  test('returns typed errors for an unknown track and unsupported tuning', () => {
    const project = deepFreeze(createProject());
    const unknownTrackVoice = deepFreeze({
      trackId: 'missing-track' as TrackId,
      pitch: project.notes[0]!.pitch,
    });
    expect(
      voiceMidiNote(project, unknownTrackVoice, DEFAULT_MIDI_REFERENCE),
    ).toMatchObject({ ok: false, error: { code: 'UnknownTrack' } });

    const unsupported = deepFreeze({
      ...project,
      space: {
        ...project.space,
        tuning: {
          kind: 'generator-ratios' as const,
          originHz: project.space.tuning.originHz,
          generators: [
            { numerator: 2, denominator: 1 },
            { numerator: 3, denominator: 2 },
          ] as const,
        },
      },
    });
    const unsupportedVoice = deepFreeze({
      trackId: project.tracks[0]!.id,
      pitch: project.notes[0]!.pitch,
    });
    expect(
      voiceMidiNote(unsupported, unsupportedVoice, DEFAULT_MIDI_REFERENCE),
    ).toMatchObject({ ok: false, error: { code: 'UnsupportedTuning' } });
  });

  test('sends all notes off and pedal off for each channel in order', () => {
    const at = audioSeconds(12.5);
    const messages = silenceMessages(at);

    expect(messages).toEqual(
      Array.from({ length: 16 }, (_, channel) => [
        {
          at,
          message: {
            type: 'control-change',
            channel,
            controller: 123,
            value: 0,
          },
        },
        {
          at,
          message: {
            type: 'control-change',
            channel,
            controller: 64,
            value: 0,
          },
        },
      ]).flat(),
    );
    expect(messages).toHaveLength(32);
    expect(Object.isFrozen(messages)).toBe(true);
    expect(messages.every((entry) => Object.isFrozen(entry.message))).toBe(
      true,
    );
  });
});
