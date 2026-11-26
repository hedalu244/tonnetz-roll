import { describe, expect, test } from 'vitest';
import { makeAudioSeconds, makeTick, type TrackId } from '../../src/core/model';
import {
  passthroughChaseAt,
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
      pitch: { two: 5, three: -3 },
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

  test('chases latest controller and program state through the requested tick', () => {
    const base = createProject();
    const tick0 = makeTick(0);
    const tick10 = makeTick(10);
    if (!tick0.ok || !tick10.ok) throw new Error('fixture ticks are valid');
    const project = deepFreeze({
      ...base,
      tracks: [
        {
          ...base.tracks[0]!,
          midiChannel: 4,
          passthrough: [
            {
              tick: tick0.value,
              event: {
                type: 'controller' as const,
                channel: 15,
                controllerType: 7,
                value: 11,
              },
            },
            {
              tick: tick10.value,
              event: {
                type: 'controller' as const,
                channel: 15,
                controllerType: 7,
                value: 22,
              },
            },
            {
              tick: tick10.value,
              event: {
                type: 'programChange' as const,
                channel: 15,
                programNumber: 8,
              },
            },
          ],
        },
      ],
    });
    const trackIds = new Set([project.tracks[0]!.id]);
    const input = structuredClone({ project, trackIds });
    const at = audioSeconds(1);
    expect(passthroughChaseAt(project, tick10.value, at, trackIds)).toEqual([
      { at, message: { type: 'program-change', channel: 4, program: 8 } },
      {
        at,
        message: {
          type: 'control-change',
          channel: 4,
          controller: 7,
          value: 22,
        },
      },
    ]);
    expect(
      passthroughChaseAt(
        project,
        tick10.value,
        at,
        new Set(['missing' as TrackId]),
      ),
    ).toEqual([]);
    expect(project).toEqual(input.project);
    expect(trackIds).toEqual(input.trackIds);
  });
});
