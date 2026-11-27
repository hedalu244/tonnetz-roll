export type BrowserTimerRequest =
  | Readonly<{
      type: 'start';
      id: number;
      delayMs: number;
      repeat: boolean;
    }>
  | Readonly<{ type: 'stop'; id: number }>;

export type BrowserTimerResponse = Readonly<{ id: number }>;

export interface BrowserTimerWorker {
  postMessage(message: BrowserTimerRequest): void;
  onmessage: ((event: MessageEvent<BrowserTimerResponse>) => void) | null;
}

export type BrowserTimerWorkerFactory = () => BrowserTimerWorker;
