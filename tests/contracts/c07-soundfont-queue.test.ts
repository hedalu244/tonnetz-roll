import { describe, expect, it } from 'vitest';
import { SoundFontQueue } from '../../src/adapters/soundfont/queue';
import type { SoundFontQueueEvent } from '../../src/adapters/soundfont/queue';
import { deepFreeze } from '../fixtures/project';

type VoiceData = Readonly<{ channel: number; velocity: number }>;
type Control = Readonly<{ controller: number; value: number }>;
type VoiceInput = Readonly<{
  run: string;
  id: string;
  startsAt: number;
  endsAt: number;
  payload: VoiceData;
}>;

function scheduleVoice<TMidi>(
  queue: SoundFontQueue<VoiceData, TMidi>,
  voice: VoiceInput,
): number {
  return queue.scheduleVoice(deepFreeze(voice));
}

function scheduleMidi<TVoice>(
  queue: SoundFontQueue<TVoice, Control>,
  run: string,
  at: number,
  message: Control,
): void {
  queue.scheduleMidi(run, at, deepFreeze(message));
}

function requireVoiceEvent<TMidi>(
  event: SoundFontQueueEvent<TMidi> | undefined,
): Extract<SoundFontQueueEvent<TMidi>, { type: 'start' | 'end' | 'cancel' }> {
  if (event === undefined || event.type === 'midi' || event.type === 'stop')
    throw new Error('test event is a voice event');
  return event;
}

describe('SoundFont scheduling queue', () => {
  it('runs same-time MIDI controls before voice starts and ends', () => {
    const queue = new SoundFontQueue<VoiceData, Control>();
    scheduleVoice(queue, {
      run: 'r1',
      id: 'a',
      startsAt: 10,
      endsAt: 20,
      payload: { channel: 2, velocity: 91 },
    });
    scheduleMidi(queue, 'r1', 10, { controller: 64, value: 127 });
    scheduleVoice(queue, {
      run: 'r1',
      id: 'b',
      startsAt: 10,
      endsAt: 20,
      payload: { channel: 3, velocity: 73 },
    });
    scheduleMidi(queue, 'r1', 20, { controller: 64, value: 0 });

    expect([queue.pop()?.type, queue.pop()?.type, queue.pop()?.type]).toEqual([
      'midi',
      'start',
      'start',
    ]);
    expect([queue.pop()?.type, queue.pop()?.type]).toEqual(['midi', 'end']);
    expect(queue.pop()?.type).toBe('end');
  });

  it('removes only the requested pending voice when cancelled before its start', () => {
    const queue = new SoundFontQueue<VoiceData, Control>();
    scheduleVoice(queue, {
      run: 'r1',
      id: 'a',
      startsAt: 10,
      endsAt: 20,
      payload: { channel: 2, velocity: 91 },
    });
    scheduleVoice(queue, {
      run: 'r1',
      id: 'b',
      startsAt: 11,
      endsAt: 21,
      payload: { channel: 3, velocity: 73 },
    });

    const removed = queue.cancelVoices('r1', new Set(['a']), 9);
    const next = queue.pop();
    const nextVoice = requireVoiceEvent(next);

    expect(removed.map(({ id }) => id)).toEqual(['a']);
    expect(next?.type).toBe('start');
    expect(nextVoice.voiceKey).toBe('r1\u0000b');
    expect(queue.voice(nextVoice.voiceKey, nextVoice.token)?.payload).toEqual({
      channel: 3,
      velocity: 73,
    });
  });

  it('moves an active voice cancellation earlier when a replan requests it', () => {
    const queue = new SoundFontQueue<VoiceData, Control>();
    const token = scheduleVoice(queue, {
      run: 'r1',
      id: 'a',
      startsAt: 10,
      endsAt: 30,
      payload: { channel: 2, velocity: 91 },
    });
    const start = queue.pop();
    expect(start?.type).toBe('start');
    const voiceStart = requireVoiceEvent(start);
    queue.markStarted(voiceStart.voiceKey, token);

    queue.cancelVoices('r1', new Set(['a']), 20);
    queue.cancelVoices('r1', new Set(['a']), 15);
    const cancel = queue.pop();

    expect(cancel?.type).toBe('cancel');
    expect(cancel?.at).toBe(15);
  });

  it('keeps controls before the cancellation boundary and clears later controls by run', () => {
    const queue = new SoundFontQueue<VoiceData, Control>();
    scheduleMidi(queue, 'r1', 8, { controller: 7, value: 90 });
    scheduleMidi(queue, 'r1', 12, { controller: 7, value: 20 });
    scheduleMidi(queue, 'r2', 13, { controller: 7, value: 40 });
    queue.cancelControls('r1', 10);

    const first = queue.pop();
    const second = queue.pop();
    expect(first?.run).toBe('r1');
    expect(first?.at).toBe(8);
    expect(second?.run).toBe('r2');
    expect(second?.at).toBe(13);
  });

  it('cancels future controls without dropping an active voice cancellation', () => {
    const queue = new SoundFontQueue<VoiceData, Control>();
    const token = scheduleVoice(queue, {
      run: 'r1',
      id: 'a',
      startsAt: 5,
      endsAt: 30,
      payload: { channel: 2, velocity: 91 },
    });
    const start = queue.pop();
    queue.markStarted(requireVoiceEvent(start).voiceKey, token);
    scheduleMidi(queue, 'r1', 12, { controller: 64, value: 127 });

    queue.cancelRun('r1', 10);
    const next = queue.pop();

    expect(next?.type).toBe('cancel');
    expect(next?.at).toBe(10);
    expect(queue.pop()).toBeUndefined();
  });

  it('uses the newest scheduling token after a voice id is reused', () => {
    const queue = new SoundFontQueue<VoiceData, Control>();
    const oldToken = scheduleVoice(queue, {
      run: 'r1',
      id: 'a',
      startsAt: 1,
      endsAt: 5,
      payload: { channel: 2, velocity: 91 },
    });
    const first = queue.pop();
    queue.finishVoice(requireVoiceEvent(first).voiceKey, oldToken);
    const nextToken = scheduleVoice(queue, {
      run: 'r1',
      id: 'a',
      startsAt: 6,
      endsAt: 9,
      payload: { channel: 4, velocity: 64 },
    });

    expect(nextToken).toBeGreaterThan(oldToken);
    expect(
      queue.voice(requireVoiceEvent(first).voiceKey, oldToken),
    ).toBeUndefined();
    expect(queue.peek()?.at).toBe(6);
  });

  it('clears reservations present at stop time but keeps later reservations', () => {
    const queue = new SoundFontQueue<VoiceData, Control>();
    scheduleVoice(queue, {
      run: 'old',
      id: 'a',
      startsAt: 20,
      endsAt: 30,
      payload: { channel: 2, velocity: 91 },
    });
    queue.stopAll(10);
    scheduleVoice(queue, {
      run: 'new',
      id: 'b',
      startsAt: 12,
      endsAt: 18,
      payload: { channel: 3, velocity: 73 },
    });

    expect(queue.pop()?.type).toBe('stop');
    const next = queue.pop();
    const nextVoice = requireVoiceEvent(next);
    expect(next?.type).toBe('start');
    expect(nextVoice.voiceKey).toBe('new\u0000b');
  });

  it('keeps a completed voice schedule when cancellation is requested after its end', () => {
    const queue = new SoundFontQueue<VoiceData, Control>();
    scheduleVoice(queue, {
      run: 'r1',
      id: 'a',
      startsAt: 5,
      endsAt: 10,
      payload: { channel: 2, velocity: 91 },
    });
    queue.cancelVoices('r1', new Set(['a']), 20);

    expect(queue.pop()).toMatchObject({ type: 'start', at: 5 });
    expect(queue.pop()).toMatchObject({ type: 'end', at: 10 });
    expect(queue.pop()).toMatchObject({ type: 'cancel', at: 20 });
  });

  it('orders mixed events by time, priority, and registration order', () => {
    const queue = new SoundFontQueue<
      Readonly<{ id: string }>,
      Readonly<{ id: string }>
    >();
    const heldToken = queue.scheduleVoice(
      deepFreeze({
        run: 'r1',
        id: 'held',
        startsAt: 1,
        endsAt: 9,
        payload: { id: 'held' },
      }),
    );
    const heldStart = queue.pop();
    queue.markStarted(requireVoiceEvent(heldStart).voiceKey, heldToken);
    queue.stopAll(2);
    queue.cancelVoices('r1', new Set(['held']), 2);

    const voice = (id: string, startsAt: number, endsAt: number) =>
      queue.scheduleVoice(
        deepFreeze({
          run: 'r1',
          id,
          startsAt,
          endsAt,
          payload: { id },
        }),
      );
    const midi = (id: string, at: number) =>
      queue.scheduleMidi('r1', at, deepFreeze({ id }));

    midi('m4-a', 4);
    voice('z', 4, 6);
    midi('m2-b', 2);
    voice('a', 2, 2);
    midi('m3-b', 3);
    voice('c', 3, 5);
    midi('m2-c', 2);
    voice('b', 2, 4);
    midi('m4-b', 4);
    voice('d', 4, 4);
    midi('m3-a', 3);
    voice('f', 3, 3);
    voice('e', 5, 6);
    midi('m5-a', 5);
    voice('g', 5, 5);
    midi('m2-a', 2);
    voice('h', 6, 6);
    midi('m5-b', 5);
    midi('m6', 6);

    const actual: string[] = [];
    for (let event = queue.pop(); event !== undefined; event = queue.pop()) {
      if (event.type === 'midi') actual.push(`midi:${event.message.id}`);
      else if (event.type === 'stop') actual.push('stop');
      else {
        const id = event.voiceKey.split('\u0000')[1];
        actual.push(`${event.type}:${id}`);
      }
    }

    expect(actual).toEqual([
      'stop',
      'cancel:held',
      'midi:m2-b',
      'midi:m2-c',
      'midi:m2-a',
      'end:a',
      'start:a',
      'start:b',
      'midi:m3-b',
      'midi:m3-a',
      'end:f',
      'start:c',
      'start:f',
      'midi:m4-a',
      'midi:m4-b',
      'end:b',
      'end:d',
      'start:z',
      'start:d',
      'midi:m5-a',
      'midi:m5-b',
      'end:c',
      'end:g',
      'start:e',
      'start:g',
      'midi:m6',
      'end:z',
      'end:e',
      'end:h',
      'start:h',
    ]);
  });

  it('ignores an old cancellation event after a reservation key is reused', () => {
    const queue = new SoundFontQueue<VoiceData, Control>();
    const oldToken = scheduleVoice(queue, {
      run: 'r1',
      id: 'a',
      startsAt: 1,
      endsAt: 8,
      payload: { channel: 2, velocity: 91 },
    });
    const start = queue.pop();
    const voiceStart = requireVoiceEvent(start);
    const key = voiceStart.voiceKey;
    queue.markStarted(key, oldToken);
    queue.cancelVoices('r1', new Set(['a']), 6);
    queue.discardScheduledThrough(voiceStart.order);

    const newPayload = { channel: 4, velocity: 64 };
    const newToken = scheduleVoice(queue, {
      run: 'r1',
      id: 'a',
      startsAt: 7,
      endsAt: 9,
      payload: newPayload,
    });

    expect(queue.peek()).toMatchObject({ type: 'cancel', token: oldToken });
    expect(queue.voice(key, oldToken)).toBeUndefined();
    expect(queue.voice(key, newToken)?.payload).toEqual(newPayload);
    expect(queue.pop()).toMatchObject({ type: 'cancel', token: oldToken });
    expect(queue.voice(key, newToken)?.payload).toEqual(newPayload);
  });
});
