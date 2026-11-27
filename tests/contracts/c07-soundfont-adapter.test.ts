import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  err,
  makeAudioSeconds,
  makeRunId,
  makeVelocity,
  makeVoiceId,
  ok,
} from '../../src/core/model';
import { createSoundFontPort } from '../../src/adapters/soundfont';
import type { SoundFontWorkletResponse } from '../../src/adapters/soundfont/protocol';
import { deepFreeze } from '../fixtures/project';

type PortMessage = Readonly<{ type: string; request?: number }>;
type FakePort = {
  onmessage: ((event: MessageEvent<SoundFontWorkletResponse>) => void) | null;
  messages: unknown[];
  postMessage(message: unknown): void;
};

type FakeNode = {
  port: FakePort;
  disconnected: boolean;
  connect(destination: unknown): void;
  disconnect(): void;
};

type LoadResponse = 'ready' | 'error' | 'late';

let responseForLoad: (
  request: number,
) => Readonly<{ response: LoadResponse; delayMs: number }>;
let workletNodes: FakeNode[];

class FakeWorkletNode implements FakeNode {
  disconnected = false;
  port: FakePort = {
    onmessage: null,
    messages: [],
    postMessage: (message) => {
      this.port.messages.push(message);
      if (typeof message !== 'object' || message === null) return;
      const request = message as PortMessage;
      if (request.type !== 'load' || request.request === undefined) return;
      const result = responseForLoad(request.request);
      const type = result.response === 'error' ? 'load-error' : 'ready';
      setTimeout(() => {
        this.port.onmessage?.({
          data: { type, request: request.request },
        } as MessageEvent<SoundFontWorkletResponse>);
      }, result.delayMs);
    },
  };

  constructor() {
    workletNodes.push(this);
  }

  connect(): void {}

  disconnect(): void {
    this.disconnected = true;
  }
}

function makeContext(): Readonly<{ context: AudioContext; output: AudioNode }> {
  const context = {
    currentTime: 0,
    destination: {},
    audioWorklet: { addModule: async () => undefined },
    createGain() {
      const node = {
        gain: {
          value: 0,
          setValueAtTime(value: number) {
            this.value = value;
          },
        },
        connect() {},
        disconnect() {},
      };
      return node;
    },
  } as unknown as AudioContext;
  return Object.freeze({ context, output: {} as AudioNode });
}

function at(seconds: number) {
  const value = makeAudioSeconds(seconds);
  if (!value.ok) throw new Error('test time is valid');
  return value.value;
}

function testVoice() {
  const velocity = makeVelocity(90);
  const voiceId = makeVoiceId('voice-a');
  const run = makeRunId('run-a');
  if (!velocity.ok || !voiceId.ok || !run.ok)
    throw new Error('test identifiers are valid');
  return Object.freeze({
    run: run.value,
    voice: Object.freeze({
      voiceId: voiceId.value,
      frequencyHz: 440,
      velocity: velocity.value,
      startsAt: at(1),
      endsAt: at(2),
      channel: 0,
      percussion: false,
    }),
  });
}

describe('SoundFont adapter loading', () => {
  beforeEach(() => {
    workletNodes = [];
    responseForLoad = () => ({ response: 'ready', delayMs: 0 });
    vi.stubGlobal(
      'AudioWorkletNode',
      FakeWorkletNode as unknown as typeof AudioWorkletNode,
    );
    vi.stubGlobal('location', { href: 'http://localhost/' });
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('keeps the active bank when a replacement bank is invalid', async () => {
    let loadCount = 0;
    responseForLoad = () => {
      loadCount += 1;
      return { response: loadCount === 1 ? 'ready' : 'error', delayMs: 0 };
    };
    const pair = makeContext();
    const port = createSoundFontPort(() => Promise.resolve(ok(pair)), {
      loadTimeoutMs: 100,
    });
    const first = await port.load(new Uint8Array([1, 2, 3]));
    const replacement = await port.load(new Uint8Array([4, 5, 6]));
    const test = testVoice();
    const scheduled = port.schedule(test.run, deepFreeze([test.voice]));

    expect(first.ok).toBe(true);
    expect(replacement).toEqual(
      err(expect.objectContaining({ code: 'InvalidSoundFont' })),
    );
    expect(scheduled.ok).toBe(true);
    expect(workletNodes[0]?.disconnected).toBe(false);
    expect(workletNodes[1]?.disconnected).toBe(true);
    port.dispose();
  });

  it('does not commit a worklet that replies after the load timeout', async () => {
    responseForLoad = () => ({ response: 'late', delayMs: 35 });
    const pair = makeContext();
    const port = createSoundFontPort(() => Promise.resolve(ok(pair)), {
      loadTimeoutMs: 5,
    });
    const result = await port.load(new Uint8Array([1]));
    await new Promise<void>((resolve) => setTimeout(resolve, 45));
    const test = testVoice();
    const scheduled = port.schedule(test.run, deepFreeze([test.voice]));

    expect(result.ok).toBe(false);
    expect(scheduled.ok).toBe(false);
    expect(workletNodes[0]?.disconnected).toBe(true);
    port.dispose();
  });

  it('keeps the active bank when a replacement load times out', async () => {
    let loadCount = 0;
    responseForLoad = () => {
      loadCount += 1;
      return {
        response: loadCount === 1 ? 'ready' : 'late',
        delayMs: loadCount === 1 ? 0 : 35,
      };
    };
    const pair = makeContext();
    const port = createSoundFontPort(() => Promise.resolve(ok(pair)), {
      loadTimeoutMs: 5,
    });

    const first = await port.load(new Uint8Array([1]));
    const replacement = await port.load(new Uint8Array([2]));
    await new Promise<void>((resolve) => setTimeout(resolve, 45));
    const test = testVoice();
    const scheduled = port.schedule(test.run, deepFreeze([test.voice]));

    expect(first.ok).toBe(true);
    expect(replacement).toEqual(
      err(expect.objectContaining({ code: 'SoundFontLoadFailed' })),
    );
    expect(scheduled.ok).toBe(true);
    expect(
      workletNodes[0]?.port.messages.some(
        (message) => (message as PortMessage).type === 'schedule',
      ),
    ).toBe(true);
    expect(workletNodes[0]?.disconnected).toBe(false);
    expect(workletNodes[1]?.disconnected).toBe(true);
    port.dispose();
  });

  it('interrupts a replacement load when a newer bank is loaded', async () => {
    let loadCount = 0;
    responseForLoad = () => {
      loadCount += 1;
      return {
        response: 'ready',
        delayMs: loadCount === 2 ? 35 : 0,
      };
    };
    const pair = makeContext();
    const port = createSoundFontPort(() => Promise.resolve(ok(pair)), {
      loadTimeoutMs: 100,
    });

    const first = await port.load(new Uint8Array([1]));
    const replacement = port.load(new Uint8Array([2]));
    await new Promise<void>((resolve) => setTimeout(resolve, 0));
    expect(workletNodes).toHaveLength(2);
    const latest = await port.load(new Uint8Array([3]));
    const interrupted = await replacement;
    const test = testVoice();
    const scheduled = port.schedule(test.run, deepFreeze([test.voice]));

    expect(first.ok).toBe(true);
    expect(latest.ok).toBe(true);
    expect(interrupted).toEqual(
      err(
        expect.objectContaining({
          code: 'SoundFontLoadFailed',
          message: 'SoundFont読み込みが中断されました。',
        }),
      ),
    );
    expect(scheduled.ok).toBe(true);
    expect(workletNodes[0]?.disconnected).toBe(true);
    expect(workletNodes[1]?.disconnected).toBe(true);
    expect(workletNodes[2]?.disconnected).toBe(false);
    expect(
      workletNodes[2]?.port.messages.some(
        (message) => (message as PortMessage).type === 'schedule',
      ),
    ).toBe(true);
    port.dispose();
  });

  it('copies load bytes once into an exact buffer without changing the input', async () => {
    const pair = makeContext();
    const port = createSoundFontPort(() => Promise.resolve(ok(pair)), {
      loadTimeoutMs: 100,
    });
    const backing = new Uint8Array([9, 1, 2, 3, 9]);
    const bytes = backing.subarray(1, 4);
    const before = bytes.slice();

    const result = await port.load(bytes);
    const message = workletNodes[0]?.port.messages.find(
      (item) => (item as PortMessage).type === 'load',
    ) as { type: string; bytes: ArrayBuffer } | undefined;

    expect(result.ok).toBe(true);
    expect(bytes).toEqual(before);
    expect(message?.bytes).not.toBe(bytes.buffer);
    expect(message?.bytes.byteLength).toBe(bytes.byteLength);
    expect(new Uint8Array(message?.bytes ?? new ArrayBuffer(0))).toEqual(
      new Uint8Array([1, 2, 3]),
    );
    port.dispose();
  });

  it('invalidates a load while the context provider is pending', async () => {
    const pair = makeContext();
    type ProviderResult = Awaited<
      ReturnType<Parameters<typeof createSoundFontPort>[0]>
    >;
    const resolver: { resolve: (value: ProviderResult) => void } = {
      resolve: () => undefined,
    };
    const provider = () =>
      new Promise<ProviderResult>((resolve) => {
        resolver.resolve = resolve;
      });
    const port = createSoundFontPort(provider, { loadTimeoutMs: 100 });
    const result = port.load(new Uint8Array([1]));
    port.unload();
    resolver.resolve(ok(pair));

    expect((await result).ok).toBe(false);
    expect(workletNodes).toHaveLength(0);
    port.dispose();
  });
});
