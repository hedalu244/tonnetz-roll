import {
  MIDIControllers,
  BasicSoundBank,
  SoundBankLoader,
  SpessaSynthProcessor,
} from 'spessasynth_core';
import type { MIDIController } from 'spessasynth_core';
import { compactMidiControls } from '../../core/midi';
import type { MidiControlMessage } from '../../core/midi';
import type { MidiControlOutputMessage } from '../../ports';
import { SoundFontQueue } from './queue';
import type {
  SoundFontWorkletRequest,
  SoundFontWorkletResponse,
  SoundFontWorkletVoice,
} from './protocol';

declare const AudioWorkletProcessor: new () => { port: MessagePort };
declare const registerProcessor: (
  name: string,
  processor: new () => AudioWorkletProcessorBase,
) => void;
declare const currentTime: number;
declare const sampleRate: number;

type AudioWorkletProcessorBase = {
  port: MessagePort;
  process(inputs: Float32Array[][], outputs: Float32Array[][]): boolean;
};

type VoicePlan = SoundFontWorkletVoice;

type EngineVoice = {
  readonly key: string;
  readonly token: number;
  channel: number | null;
};

type Queue = SoundFontQueue<VoicePlan, MidiControlOutputMessage>;

type ControlHistory = {
  messages: MidiControlMessage[];
  compactedLength: number;
};

function createChannelHistories(): ControlHistory[] {
  return Array.from({ length: 16 }, () => ({
    messages: [],
    compactedLength: 0,
  }));
}

class SoundFontProcessor extends AudioWorkletProcessor {
  private synth: SpessaSynthProcessor | null = null;
  private queue: Queue = new SoundFontQueue();
  private voices = new Map<string, EngineVoice>();
  private usedChannels = new Set<number>();
  private channelSources = new Map<number, number>();
  private channelHistory = createChannelHistories();
  private disposed = false;

  constructor() {
    super();
    this.port.onmessage = (event: MessageEvent<SoundFontWorkletRequest>) => {
      void this.handle(event.data);
    };
  }

  private async handle(message: SoundFontWorkletRequest): Promise<void> {
    if (message.type === 'load') {
      try {
        await BasicSoundBank.ready;
        const bank = SoundBankLoader.fromArrayBuffer(message.bytes);
        if (this.disposed) return;
        const synth = new SpessaSynthProcessor(sampleRate, {
          initialTime: currentTime,
          maxBufferSize: 128,
          effectsEnabled: false,
        });
        synth.soundBankManager.addSoundBank(bank, 'main');
        await synth.ready;
        if (this.disposed) {
          synth.destroy();
          return;
        }
        this.synth?.destroy();
        this.synth = synth;
        this.resetState();
        const response: SoundFontWorkletResponse = {
          type: 'ready',
          request: message.request,
        };
        this.port.postMessage(response);
      } catch {
        const response: SoundFontWorkletResponse = {
          type: 'load-error',
          request: message.request,
        };
        this.port.postMessage(response);
      }
      return;
    }
    if (message.type === 'dispose') {
      this.disposed = true;
      this.resetState();
      this.synth?.destroy();
      this.synth = null;
      return;
    }
    if (this.synth === null) return;
    if (message.type === 'schedule') {
      for (const plan of message.voices) {
        const key = `${message.run}\u0000${plan.id}`;
        const token = this.queue.scheduleVoice({
          run: message.run,
          id: plan.id,
          startsAt: plan.startsAt,
          endsAt: plan.endsAt,
          payload: plan,
        });
        if (!this.voices.has(key))
          this.voices.set(key, { key, token, channel: null });
      }
      return;
    }
    if (message.type === 'send') {
      for (const item of message.messages)
        this.queue.scheduleMidi(message.run, item.at, item.message);
      return;
    }
    if (message.type === 'cancel-controls') {
      this.queue.cancelControls(message.run, message.from);
      return;
    }
    if (message.type === 'cancel-voices') {
      const removed = this.queue.cancelVoices(
        message.run,
        new Set(message.ids),
        message.at,
      );
      for (const voice of removed) {
        const engineVoice = this.voices.get(voice.key);
        if (engineVoice !== undefined) this.releaseVoice(engineVoice);
      }
      return;
    }
    if (message.type === 'cancel-run') {
      const removed = this.queue.cancelRun(message.run, message.at);
      for (const voice of removed) {
        const engineVoice = this.voices.get(voice.key);
        if (engineVoice !== undefined) this.releaseVoice(engineVoice);
      }
      return;
    }
    this.queue.stopAll(message.at);
  }

  private resetState(): void {
    this.queue.clear();
    this.voices.clear();
    this.usedChannels.clear();
    this.channelSources.clear();
    this.channelHistory = createChannelHistories();
  }

  private allocateChannel(plan: VoicePlan): number | null {
    const synth = this.synth;
    if (synth === null) return null;
    let channel: number | null = null;
    for (
      let candidate = 16;
      candidate < synth.midiChannels.length;
      candidate += 1
    ) {
      if (
        !this.usedChannels.has(candidate) &&
        (this.channelSources.get(candidate) === undefined ||
          this.channelSources.get(candidate) === plan.channel) &&
        synth.midiChannels[candidate]?.voiceCount === 0
      ) {
        channel = candidate;
        break;
      }
    }
    if (channel === null) {
      channel = synth.midiChannels.length;
      synth.createMIDIChannel();
    }
    const midiChannel = synth.midiChannels[channel];
    if (midiChannel === undefined) return null;
    this.channelSources.set(channel, plan.channel);
    midiChannel.stopAllNotes(true);
    synth.controllerChange(channel, MIDIControllers.resetAllControllers, 0);
    synth.controllerChange(channel, MIDIControllers.bankSelect, 0);
    synth.controllerChange(channel, MIDIControllers.bankSelectLSB, 0);
    synth.programChange(channel, 0);
    synth.pitchWheel(channel, 8192);
    midiChannel.setDrums(plan.percussion);
    this.usedChannels.add(channel);
    const history = this.channelHistory[plan.channel]?.messages;
    if (history !== undefined) {
      for (const message of history) this.applyMessage(channel, message);
    }
    midiChannel.setSystemParameter('fineTune', plan.fineTuneCents);
    return channel;
  }

  private processEvent(event: NonNullable<ReturnType<Queue['pop']>>): void {
    const synth = this.synth;
    if (synth === null) return;
    if (event.type === 'stop') {
      synth.stopAll(true);
      synth.reset();
      this.queue.discardScheduledThrough(event.throughOrder);
      for (const voice of this.voices.values()) {
        const queued = this.queue.voice(voice.key, voice.token);
        if (queued === undefined || voice.channel !== null)
          this.releaseVoice(voice);
      }
      this.usedChannels.clear();
      this.channelHistory = createChannelHistories();
      return;
    }
    if (event.type === 'midi') {
      const message = event.message;
      this.recordControl(message.channel, message);
      for (const voice of this.voices.values()) {
        const scheduled = this.queue.voice(voice.key, voice.token);
        if (
          voice.channel !== null &&
          scheduled?.payload.channel === message.channel
        )
          this.applyMessage(voice.channel, message);
      }
      return;
    }
    const voice = this.voices.get(event.voiceKey);
    const scheduled = this.queue.voice(event.voiceKey, event.token);
    if (voice === undefined || scheduled === undefined) return;
    const plan = scheduled.payload;
    if (event.type === 'start') {
      const channel = this.allocateChannel(plan);
      if (channel === null) {
        this.releaseVoice(voice);
        return;
      }
      voice.channel = channel;
      synth.noteOn(channel, plan.note, plan.velocity);
      this.queue.markStarted(event.voiceKey, event.token);
    } else if (event.type === 'end') {
      if (voice.channel !== null) synth.noteOff(voice.channel, plan.note);
      this.queue.markEnded(event.voiceKey, event.token);
    } else if (event.type === 'cancel') {
      if (voice.channel !== null)
        synth.midiChannels[voice.channel]?.stopAllNotes(true);
      this.releaseVoice(voice);
    }
  }

  private releaseVoice(voice: EngineVoice): void {
    if (voice.channel !== null) this.usedChannels.delete(voice.channel);
    this.queue.finishVoice(voice.key, voice.token);
    this.voices.delete(voice.key);
  }

  private recordControl(channel: number, message: MidiControlMessage): void {
    const history = this.channelHistory[channel];
    if (history === undefined) return;
    history.messages.push(message);
    if (history.messages.length > 2 * history.compactedLength) {
      // 縮めた長さの2倍を超えたら縮め直し、縮める手間をメッセージあたり一定に抑える。
      history.messages = [...compactMidiControls(history.messages)];
      history.compactedLength = history.messages.length;
    }
  }

  private applyMessage(channel: number, message: MidiControlMessage): void {
    const synth = this.synth;
    if (synth === null) return;
    if (message.type === 'control-change')
      synth.controllerChange(
        channel,
        message.controller as MIDIController,
        message.value,
      );
    else if (message.type === 'program-change')
      synth.programChange(channel, message.program);
    else synth.pitchWheel(channel, message.value);
  }

  private reclaimFinishedVoices(): void {
    const synth = this.synth;
    if (synth === null) return;
    for (const voice of this.voices.values()) {
      if (voice.channel === null) continue;
      const active = synth.midiChannels[voice.channel]?.voiceCount ?? 0;
      if (
        active === 0 &&
        this.queue.voice(voice.key, voice.token)?.ended === true
      )
        this.releaseVoice(voice);
    }
  }

  process(_inputs: Float32Array[][], outputs: Float32Array[][]): boolean {
    const output = outputs[0];
    const left = output?.[0];
    const right = output?.[1];
    if (left === undefined || right === undefined) return true;
    left.fill(0);
    right.fill(0);
    const synth = this.synth;
    if (synth === null) return true;
    let offset = 0;
    while (offset < left.length) {
      const event = this.queue.peek();
      if (event === undefined) {
        const count = Math.min(128, left.length - offset);
        synth.process(left, right, offset, count);
        offset += count;
        continue;
      }
      const framesToEvent = Math.max(
        0,
        Math.ceil(
          (event.at - (currentTime + offset / sampleRate)) * sampleRate,
        ),
      );
      if (framesToEvent > 0) {
        const count = Math.min(128, framesToEvent, left.length - offset);
        synth.process(left, right, offset, count);
        offset += count;
      } else {
        this.processEvent(
          this.queue.pop() as NonNullable<ReturnType<Queue['pop']>>,
        );
      }
    }
    this.reclaimFinishedVoices();
    return true;
  }
}

registerProcessor('tonnetz-soundfont', SoundFontProcessor);
