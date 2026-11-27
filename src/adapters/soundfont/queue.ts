type QueueEventBase = Readonly<{ at: number; order: number; run: string }>;

export type SoundFontQueueEvent<TMidi> =
  | (QueueEventBase &
      Readonly<{
        type: 'start' | 'end' | 'cancel';
        voiceKey: string;
        token: number;
      }>)
  | (QueueEventBase & Readonly<{ type: 'midi'; message: TMidi }>)
  | (QueueEventBase & Readonly<{ type: 'stop'; throughOrder: number }>);

type QueueEventInput<TMidi> =
  SoundFontQueueEvent<TMidi> extends infer Event
    ? Event extends QueueEventBase
      ? Omit<Event, 'order'>
      : never
    : never;

type QueuedVoice<T> = {
  readonly run: string;
  readonly id: string;
  readonly key: string;
  readonly token: number;
  readonly createdOrder: number;
  readonly startsAt: number;
  readonly endsAt: number;
  cancelAt: number | null;
  started: boolean;
  ended: boolean;
  readonly payload: T;
};

type SoundFontScheduledVoice<T> = Readonly<{
  run: string;
  id: string;
  startsAt: number;
  endsAt: number;
  payload: T;
}>;

export class SoundFontQueue<TVoice, TMidi> {
  private events: SoundFontQueueEvent<TMidi>[] = [];
  private voices = new Map<string, QueuedVoice<TVoice>>();
  private nextToken = 1;
  private order = 0;

  scheduleVoice(voice: SoundFontScheduledVoice<TVoice>): number {
    const key = this.key(voice.run, voice.id);
    const existing = this.voices.get(key);
    if (existing !== undefined) return existing.token;
    const token = this.nextToken++;
    const queued: QueuedVoice<TVoice> = {
      ...voice,
      key,
      token,
      createdOrder: this.order,
      cancelAt: null,
      started: false,
      ended: false,
    };
    this.voices.set(key, queued);
    this.enqueue({
      at: voice.startsAt,
      type: 'start',
      run: voice.run,
      voiceKey: key,
      token,
    });
    this.enqueue({
      at: voice.endsAt,
      type: 'end',
      run: voice.run,
      voiceKey: key,
      token,
    });
    return token;
  }

  scheduleMidi(run: string, at: number, message: TMidi): void {
    this.enqueue({ at, type: 'midi', run, message });
  }

  markStarted(key: string, token: number): void {
    const voice = this.voices.get(key);
    if (voice?.token === token) voice.started = true;
  }

  markEnded(key: string, token: number): void {
    const voice = this.voices.get(key);
    if (voice?.token === token) voice.ended = true;
  }

  voice(key: string, token: number): QueuedVoice<TVoice> | undefined {
    const voice = this.voices.get(key);
    return voice?.token === token ? voice : undefined;
  }

  cancelVoices(
    run: string,
    ids: ReadonlySet<string>,
    at: number,
  ): readonly QueuedVoice<TVoice>[] {
    const immediate: QueuedVoice<TVoice>[] = [];
    for (const voice of this.voices.values()) {
      if (voice.run !== run || !ids.has(voice.id)) continue;
      const cancelAt =
        voice.cancelAt === null ? at : Math.min(voice.cancelAt, at);
      if (!voice.started && cancelAt <= voice.startsAt) {
        this.removeVoiceEvents(voice.key);
        this.voices.delete(voice.key);
        immediate.push(voice);
        continue;
      }
      if (voice.cancelAt !== null && voice.cancelAt <= cancelAt) continue;
      voice.cancelAt = cancelAt;
      this.removeVoiceAction(voice.key, 'cancel');
      if (cancelAt <= voice.endsAt) this.removeVoiceAction(voice.key, 'end');
      this.enqueue({
        at: cancelAt,
        type: 'cancel',
        run,
        voiceKey: voice.key,
        token: voice.token,
      });
    }
    return immediate;
  }

  cancelControls(run: string, from: number): void {
    this.events = this.events.filter(
      (event) => event.run !== run || event.type !== 'midi' || event.at < from,
    );
  }

  cancelRun(run: string, at: number): readonly QueuedVoice<TVoice>[] {
    this.cancelControls(run, at);
    return this.cancelVoices(
      run,
      new Set(
        [...this.voices.values()]
          .filter((voice) => voice.run === run)
          .map(({ id }) => id),
      ),
      at,
    );
  }

  stopAll(at: number): void {
    const throughOrder = this.order;
    this.events = this.events.filter((event) => event.at <= at);
    for (const voice of this.voices.values()) {
      if (!voice.started && voice.startsAt >= at) {
        this.voices.delete(voice.key);
        this.removeVoiceEvents(voice.key);
      }
    }
    this.enqueue({ at, run: '', type: 'stop', throughOrder });
  }

  discardScheduledThrough(throughOrder: number): void {
    this.events = this.events.filter((event) => event.order > throughOrder);
    for (const voice of this.voices.values())
      if (voice.createdOrder <= throughOrder) this.voices.delete(voice.key);
  }

  pop(): SoundFontQueueEvent<TMidi> | undefined {
    return this.events.shift();
  }

  peek(): SoundFontQueueEvent<TMidi> | undefined {
    return this.events[0];
  }

  finishVoice(key: string, token: number): void {
    if (this.voices.get(key)?.token !== token) return;
    this.voices.delete(key);
    this.removeVoiceEvents(key);
  }

  clear(): void {
    this.events = [];
    this.voices.clear();
  }

  private enqueue(event: QueueEventInput<TMidi>): void {
    const queued = {
      ...event,
      order: this.order++,
    } as SoundFontQueueEvent<TMidi>;
    let low = 0;
    let high = this.events.length;
    while (low < high) {
      const middle = Math.floor((low + high) / 2);
      const current = this.events[middle];
      if (current !== undefined && this.compare(current, queued) <= 0)
        low = middle + 1;
      else high = middle;
    }
    this.events.splice(low, 0, queued);
  }

  private compare(
    left: SoundFontQueueEvent<TMidi>,
    right: SoundFontQueueEvent<TMidi>,
  ): number {
    return (
      left.at - right.at ||
      this.priority(left.type) - this.priority(right.type) ||
      left.order - right.order
    );
  }

  private removeVoiceEvents(key: string): void {
    this.events = this.events.filter(
      (event) =>
        event.type === 'midi' ||
        event.type === 'stop' ||
        event.voiceKey !== key,
    );
  }

  private priority(type: SoundFontQueueEvent<TMidi>['type']): number {
    switch (type) {
      case 'stop':
      case 'cancel':
        return 0;
      case 'midi':
        return 1;
      case 'end':
        return 2;
      case 'start':
        return 3;
    }
  }

  private removeVoiceAction(
    key: string,
    type: 'start' | 'end' | 'cancel',
  ): void {
    this.events = this.events.filter(
      (event) =>
        event.type === 'midi' ||
        event.type === 'stop' ||
        event.voiceKey !== key ||
        event.type !== type,
    );
  }

  private key(run: string, voiceId: string): string {
    return `${run}\u0000${voiceId}`;
  }
}
