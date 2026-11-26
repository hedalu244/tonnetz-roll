export type SoundFontQueueEvent<T> = Readonly<{
  at: number;
  order: number;
  type: 'start' | 'end' | 'cancel' | 'midi' | 'stop';
  run: string;
  voiceKey?: string;
  token?: number;
  payload?: T;
}>;

export type QueuedVoice<T> = {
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

export type SoundFontScheduledVoice<T> = Readonly<{
  run: string;
  id: string;
  startsAt: number;
  endsAt: number;
  payload: T;
}>;

export class SoundFontQueue<TVoice, TMidi> {
  private events: SoundFontQueueEvent<TMidi | TVoice>[] = [];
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
    this.removeVoiceEvents(key);
    this.enqueue({
      at: voice.startsAt,
      type: 'start',
      run: voice.run,
      voiceKey: key,
      token,
      payload: voice.payload,
    });
    this.enqueue({
      at: voice.endsAt,
      type: 'end',
      run: voice.run,
      voiceKey: key,
      token,
      payload: voice.payload,
    });
    return token;
  }

  scheduleMidi(run: string, at: number, payload: TMidi): void {
    this.enqueue({ at, type: 'midi', run, payload });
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
        payload: voice.payload,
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
    const cutoff = this.order;
    this.events = this.events.filter((event) => event.at <= at);
    for (const voice of [...this.voices.values()]) {
      if (!voice.started && voice.startsAt >= at) {
        this.voices.delete(voice.key);
        this.removeVoiceEvents(voice.key);
      }
    }
    this.enqueue({ at, run: '', type: 'stop', token: cutoff });
  }

  clearThroughOrder(cutoff: number): void {
    this.events = this.events.filter((event) => event.order > cutoff);
    for (const voice of [...this.voices.values()])
      if (voice.createdOrder <= cutoff) this.voices.delete(voice.key);
  }

  pop(): SoundFontQueueEvent<TMidi | TVoice> | undefined {
    return this.events.shift();
  }

  peek(): SoundFontQueueEvent<TMidi | TVoice> | undefined {
    return this.events[0];
  }

  finishVoice(key: string, token: number): void {
    if (this.voices.get(key)?.token !== token) return;
    this.voices.delete(key);
    this.removeVoiceEvents(key);
  }

  activeVoices(): readonly QueuedVoice<TVoice>[] {
    return [...this.voices.values()];
  }

  clear(): void {
    this.events = [];
    this.voices.clear();
  }

  private enqueue(
    event: Omit<SoundFontQueueEvent<TMidi | TVoice>, 'order'>,
  ): void {
    const queued = { ...event, order: this.order++ };
    let index = this.events.findIndex(
      (current) =>
        current.at > queued.at ||
        (current.at === queued.at &&
          (this.priority(current.type) > this.priority(queued.type) ||
            (this.priority(current.type) === this.priority(queued.type) &&
              current.order > queued.order))),
    );
    if (index < 0) index = this.events.length;
    this.events.splice(index, 0, queued);
  }

  private removeVoiceEvents(key: string): void {
    this.events = this.events.filter((event) => event.voiceKey !== key);
  }

  private priority(type: SoundFontQueueEvent<TMidi | TVoice>['type']): number {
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
    type: SoundFontQueueEvent<TMidi | TVoice>['type'],
  ): void {
    this.events = this.events.filter(
      (event) => event.voiceKey !== key || event.type !== type,
    );
  }

  private key(run: string, voiceId: string): string {
    return `${run}\u0000${voiceId}`;
  }
}
