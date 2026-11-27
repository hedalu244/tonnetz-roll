import { afterEach, describe, expect, test, vi } from 'vitest';
import {
  createBrowserTimerPort,
  type BrowserTimerRequest,
  type BrowserTimerResponse,
  type BrowserTimerWorker,
} from '../../src/adapters/browser-timers';
import { deepFreeze } from '../fixtures/project';

class FakeWorker implements BrowserTimerWorker {
  readonly messages: BrowserTimerRequest[] = [];
  onmessage: ((event: MessageEvent<BrowserTimerResponse>) => void) | null =
    null;

  postMessage(message: BrowserTimerRequest): void {
    this.messages.push(deepFreeze(message));
  }

  tick(id: number): void {
    const event = Object.freeze({ data: deepFreeze({ id }) });
    this.onmessage?.(event as MessageEvent<BrowserTimerResponse>);
  }
}

afterEach(() => vi.useRealTimers());

describe('C11 browser timer port', () => {
  test('creates one Worker lazily and repeats every callback on messages', () => {
    const worker = new FakeWorker();
    const createWorker = vi.fn(() => worker);
    const callback = vi.fn();
    const timers = createBrowserTimerPort(createWorker);

    expect(createWorker).not.toHaveBeenCalled();
    const cancel = timers.every(25, callback);

    expect(createWorker).toHaveBeenCalledTimes(1);
    expect(worker.messages).toEqual([
      { type: 'start', id: 1, delayMs: 25, repeat: true },
    ]);
    worker.tick(1);
    worker.tick(1);
    expect(callback).toHaveBeenCalledTimes(2);
    cancel();
  });

  test('removes an after callback after its first message', () => {
    const worker = new FakeWorker();
    const callback = vi.fn();
    const timers = createBrowserTimerPort(() => worker);

    timers.after(80, callback);
    expect(worker.messages).toEqual([
      { type: 'start', id: 1, delayMs: 80, repeat: false },
    ]);
    worker.tick(1);
    worker.tick(1);
    expect(callback).toHaveBeenCalledTimes(1);
  });

  test('stops a cancelled Worker timer once and ignores a late message', () => {
    const worker = new FakeWorker();
    const callback = vi.fn();
    const timers = createBrowserTimerPort(() => worker);

    const cancel = timers.every(25, callback);
    cancel();
    cancel();
    worker.tick(1);

    expect(worker.messages).toEqual([
      { type: 'start', id: 1, delayMs: 25, repeat: true },
      { type: 'stop', id: 1 },
    ]);
    expect(callback).not.toHaveBeenCalled();
  });

  test('uses distinct ids so each message reaches only its timer callback', () => {
    const worker = new FakeWorker();
    const first = vi.fn();
    const second = vi.fn();
    const timers = createBrowserTimerPort(() => worker);

    timers.every(25, first);
    timers.every(50, second);
    worker.tick(2);
    expect(first).not.toHaveBeenCalled();
    expect(second).toHaveBeenCalledTimes(1);
    worker.tick(1);
    expect(first).toHaveBeenCalledTimes(1);
    expect(second).toHaveBeenCalledTimes(1);
  });

  test('falls back to global timers when Worker creation throws', () => {
    vi.useFakeTimers();
    const createWorker = vi.fn((): BrowserTimerWorker => {
      throw new Error('Worker unavailable');
    });
    const everyCallback = vi.fn();
    const afterCallback = vi.fn();
    const timers = createBrowserTimerPort(createWorker);

    expect(createWorker).not.toHaveBeenCalled();
    const cancelEvery = timers.every(25, everyCallback);
    const cancelAfter = timers.after(40, afterCallback);
    expect(createWorker).toHaveBeenCalledTimes(1);

    vi.advanceTimersByTime(25);
    expect(everyCallback).toHaveBeenCalledTimes(1);
    expect(afterCallback).not.toHaveBeenCalled();
    vi.advanceTimersByTime(15);
    expect(everyCallback).toHaveBeenCalledTimes(1);
    expect(afterCallback).toHaveBeenCalledTimes(1);
    vi.advanceTimersByTime(10);
    expect(everyCallback).toHaveBeenCalledTimes(2);
    cancelEvery();
    cancelAfter();
  });
});
