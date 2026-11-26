import { describe, expect, it } from 'vitest';
import { SoundFontQueue } from '../../src/adapters/soundfont/queue';

type VoiceData = Readonly<{ channel: number; velocity: number }>;
type Control = Readonly<{ controller: number; value: number }>;

describe('SoundFont scheduling queue', () => {
  it('runs same-time MIDI controls before voice starts and ends', () => {
    const queue = new SoundFontQueue<VoiceData, Control>();
    queue.scheduleVoice({
      run: 'r1',
      id: 'a',
      startsAt: 10,
      endsAt: 20,
      payload: { channel: 2, velocity: 91 },
    });
    queue.scheduleMidi('r1', 10, { controller: 64, value: 127 });
    queue.scheduleVoice({
      run: 'r1',
      id: 'b',
      startsAt: 10,
      endsAt: 20,
      payload: { channel: 3, velocity: 73 },
    });
    queue.scheduleMidi('r1', 20, { controller: 64, value: 0 });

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
    queue.scheduleVoice({
      run: 'r1',
      id: 'a',
      startsAt: 10,
      endsAt: 20,
      payload: { channel: 2, velocity: 91 },
    });
    queue.scheduleVoice({
      run: 'r1',
      id: 'b',
      startsAt: 11,
      endsAt: 21,
      payload: { channel: 3, velocity: 73 },
    });

    const removed = queue.cancelVoices('r1', new Set(['a']), 9);
    const next = queue.pop();

    expect(removed.map(({ id }) => id)).toEqual(['a']);
    expect(next?.type).toBe('start');
    expect(next?.voiceKey).toBe('r1\u0000b');
    expect(next?.payload).toEqual({ channel: 3, velocity: 73 });
  });

  it('moves an active voice cancellation earlier when a replan requests it', () => {
    const queue = new SoundFontQueue<VoiceData, Control>();
    const token = queue.scheduleVoice({
      run: 'r1',
      id: 'a',
      startsAt: 10,
      endsAt: 30,
      payload: { channel: 2, velocity: 91 },
    });
    const start = queue.pop();
    expect(start?.type).toBe('start');
    queue.markStarted(start?.voiceKey ?? '', token);

    queue.cancelVoices('r1', new Set(['a']), 20);
    queue.cancelVoices('r1', new Set(['a']), 15);
    const cancel = queue.pop();

    expect(cancel?.type).toBe('cancel');
    expect(cancel?.at).toBe(15);
  });

  it('keeps controls before the cancellation boundary and clears later controls by run', () => {
    const queue = new SoundFontQueue<VoiceData, Control>();
    queue.scheduleMidi('r1', 8, { controller: 7, value: 90 });
    queue.scheduleMidi('r1', 12, { controller: 7, value: 20 });
    queue.scheduleMidi('r2', 13, { controller: 7, value: 40 });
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
    const token = queue.scheduleVoice({
      run: 'r1',
      id: 'a',
      startsAt: 5,
      endsAt: 30,
      payload: { channel: 2, velocity: 91 },
    });
    const start = queue.pop();
    queue.markStarted(start?.voiceKey ?? '', token);
    queue.scheduleMidi('r1', 12, { controller: 64, value: 127 });

    queue.cancelRun('r1', 10);
    const next = queue.pop();

    expect(next?.type).toBe('cancel');
    expect(next?.at).toBe(10);
    expect(queue.pop()).toBeUndefined();
  });

  it('uses the newest scheduling token after a voice id is reused', () => {
    const queue = new SoundFontQueue<VoiceData, Control>();
    const oldToken = queue.scheduleVoice({
      run: 'r1',
      id: 'a',
      startsAt: 1,
      endsAt: 5,
      payload: { channel: 2, velocity: 91 },
    });
    const first = queue.pop();
    queue.finishVoice(first?.voiceKey ?? '', oldToken);
    const nextToken = queue.scheduleVoice({
      run: 'r1',
      id: 'a',
      startsAt: 6,
      endsAt: 9,
      payload: { channel: 4, velocity: 64 },
    });

    expect(nextToken).toBeGreaterThan(oldToken);
    expect(queue.voice(first?.voiceKey ?? '', oldToken)).toBeUndefined();
    expect(queue.peek()?.at).toBe(6);
  });

  it('clears reservations present at stop time but keeps later reservations', () => {
    const queue = new SoundFontQueue<VoiceData, Control>();
    queue.scheduleVoice({
      run: 'old',
      id: 'a',
      startsAt: 20,
      endsAt: 30,
      payload: { channel: 2, velocity: 91 },
    });
    queue.stopAll(10);
    queue.scheduleVoice({
      run: 'new',
      id: 'b',
      startsAt: 12,
      endsAt: 18,
      payload: { channel: 3, velocity: 73 },
    });

    expect(queue.pop()?.type).toBe('stop');
    const next = queue.pop();
    expect(next?.type).toBe('start');
    expect(next?.voiceKey).toBe('new\u0000b');
  });

  it('keeps a completed voice schedule when cancellation is requested after its end', () => {
    const queue = new SoundFontQueue<VoiceData, Control>();
    queue.scheduleVoice({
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
});
