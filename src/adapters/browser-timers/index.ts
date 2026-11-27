import type { TimerPort } from '../../ports';
import type {
  BrowserTimerRequest,
  BrowserTimerResponse,
  BrowserTimerWorker,
  BrowserTimerWorkerFactory,
} from './protocol';

export type {
  BrowserTimerRequest,
  BrowserTimerResponse,
  BrowserTimerWorker,
  BrowserTimerWorkerFactory,
} from './protocol';

export function createBrowserTimerPort(
  createWorker: BrowserTimerWorkerFactory = () =>
    new Worker(new URL('./clock-worker.ts', import.meta.url), {
      type: 'module',
    }),
): TimerPort {
  let worker: BrowserTimerWorker | null | undefined;
  let nextId = 1;
  const callbacks = new Map<number, () => void>();

  function getWorker(): BrowserTimerWorker | null {
    if (worker !== undefined) return worker;
    try {
      // 主スレッドのタイマーは非表示ページで1秒間隔まで間引かれるが、Worker は再生の先読みを続けられる。
      worker = createWorker();
      worker.onmessage = ({ data }: MessageEvent<BrowserTimerResponse>) => {
        callbacks.get(data.id)?.();
      };
    } catch {
      worker = null;
    }
    return worker;
  }

  function startWorkerTimer(
    delayMs: number,
    repeat: boolean,
    callback: () => void,
  ): () => void {
    const activeWorker = getWorker();
    if (activeWorker === null) {
      if (repeat) {
        const timer = globalThis.setInterval(callback, delayMs);
        return () => globalThis.clearInterval(timer);
      }
      const timer = globalThis.setTimeout(callback, delayMs);
      return () => globalThis.clearTimeout(timer);
    }

    const id = nextId;
    nextId += 1;
    callbacks.set(
      id,
      repeat
        ? callback
        : () => {
            callbacks.delete(id);
            callback();
          },
    );
    const start: BrowserTimerRequest = {
      type: 'start',
      id,
      delayMs,
      repeat,
    };
    activeWorker.postMessage(start);
    let active = true;
    return () => {
      if (!active) return;
      active = false;
      if (!callbacks.delete(id)) return;
      activeWorker.postMessage({ type: 'stop', id });
    };
  }

  return {
    every(intervalMs, callback) {
      return startWorkerTimer(intervalMs, true, callback);
    },
    after(delayMs, callback) {
      return startWorkerTimer(delayMs, false, callback);
    },
    onFrame(callback) {
      let active = true;
      let frame = 0;
      const run = () => {
        if (!active) return;
        callback();
        if (active) frame = window.requestAnimationFrame(run);
      };
      frame = window.requestAnimationFrame(run);
      return () => {
        if (!active) return;
        active = false;
        window.cancelAnimationFrame(frame);
      };
    },
  };
}
