import type { BrowserTimerRequest, BrowserTimerResponse } from './protocol';

const workerScope = globalThis as unknown as {
  onmessage: ((event: MessageEvent<BrowserTimerRequest>) => void) | null;
  postMessage(message: BrowserTimerResponse): void;
  setInterval(callback: () => void, delayMs: number): number;
  clearInterval(id: number): void;
  setTimeout(callback: () => void, delayMs: number): number;
  clearTimeout(id: number): void;
};

const timers = new Map<number, Readonly<{ timer: number; repeat: boolean }>>();

function clearTimer(id: number): void {
  const current = timers.get(id);
  if (current === undefined) return;
  if (current.repeat) workerScope.clearInterval(current.timer);
  else workerScope.clearTimeout(current.timer);
  timers.delete(id);
}

workerScope.onmessage = ({ data }: MessageEvent<BrowserTimerRequest>) => {
  if (data.type === 'stop') {
    clearTimer(data.id);
    return;
  }

  clearTimer(data.id);
  if (data.repeat) {
    const timer = workerScope.setInterval(
      () => workerScope.postMessage({ id: data.id }),
      data.delayMs,
    );
    timers.set(data.id, { timer, repeat: true });
    return;
  }

  const timer = workerScope.setTimeout(() => {
    timers.delete(data.id);
    workerScope.postMessage({ id: data.id });
  }, data.delayMs);
  timers.set(data.id, { timer, repeat: false });
};
