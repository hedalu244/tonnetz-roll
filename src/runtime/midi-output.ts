import type {
  EditorIntent,
  MidiOutputSnapshot,
} from '../application/interaction';
import type { SoundPreferences } from '../application/config';
import { makeAudioSeconds, ok } from '../core/model';
import type { AudioSeconds, Result, RunId, VoiceId } from '../core/model';
import { silenceMessages, voiceMidiNote } from '../application/transport';
import type {
  AudioError,
  MidiDeviceInfo,
  MidiOutputMessage,
  MidiOutputEvent,
  NoteVoicePlan,
  TimedMidiOutputMessage,
} from '../ports';
import type { EditorRuntimeContext } from './context';

type MidiOutputDependencies = Readonly<{
  getSound(): SoundPreferences;
  updateSound(patch: Partial<SoundPreferences>): void;
}>;

type ScheduledVoice = {
  run: RunId;
  voiceId: VoiceId;
  channel: number;
  note: Extract<MidiOutputMessage, { type: 'note-on' }>['note'];
  startsAt: AudioSeconds;
  offAt: AudioSeconds;
  offSentAt: AudioSeconds | null;
};

export function createMidiOutput(
  context: EditorRuntimeContext,
  dependencies: MidiOutputDependencies,
): Readonly<{
  schedule(
    run: RunId,
    voices: readonly NoteVoicePlan[],
  ): Result<void, AudioError>;
  cancelVoices(
    run: RunId,
    voiceIds: readonly VoiceId[],
    at: AudioSeconds,
  ): void;
  cancelRun(run: RunId, at: AudioSeconds): void;
  silence(at: AudioSeconds): void;
  send(messages: readonly TimedMidiOutputMessage[]): void;
  refreshMidiDevices(): void;
  connectMidiOutput(deviceId: string): void;
  disconnectMidiOutput(): void;
  midiOutputSnapshot(): MidiOutputSnapshot;
  midiState(): Readonly<{
    deviceId: string | null;
    devices: readonly MidiDeviceInfo[];
  }>;
  handleIntent(intent: EditorIntent): boolean;
  dispose(): void;
}> {
  let midiDevices: readonly MidiDeviceInfo[] = Object.freeze([]);
  let connectedDeviceId: string | null = null;
  let refreshOperation = 0;
  let connectionOperation = 0;
  let stopScheduler: (() => void) | null = null;
  const voices = new Map<RunId, Map<VoiceId, ScheduledVoice>>();

  function outputTime(at: AudioSeconds): AudioSeconds | null {
    const time = makeAudioSeconds(
      Math.max(0, at - dependencies.getSound().outputLatencyMs / 1000),
    );
    return time.ok ? time.value : null;
  }

  function sendTimed(messages: readonly TimedMidiOutputMessage[]): void {
    if (connectedDeviceId === null || messages.length === 0) return;
    const adjusted: TimedMidiOutputMessage[] = [];
    for (const { at, message } of messages) {
      const adjustedAt = outputTime(at);
      if (adjustedAt !== null)
        adjusted.push(Object.freeze({ at: adjustedAt, message }));
    }
    if (adjusted.length > 0) context.ports.midiOutput.send(adjusted);
  }

  function allVoices(): ScheduledVoice[] {
    return [...voices.values()].flatMap((runVoices) => [...runVoices.values()]);
  }

  function voiceMap(run: RunId): Map<VoiceId, ScheduledVoice> {
    let runVoices = voices.get(run);
    if (runVoices === undefined) {
      runVoices = new Map();
      voices.set(run, runVoices);
    }
    return runVoices;
  }

  function removeVoice(voice: ScheduledVoice): void {
    const runVoices = voices.get(voice.run);
    if (runVoices?.get(voice.voiceId) !== voice) return;
    runVoices.delete(voice.voiceId);
    if (runVoices.size === 0) voices.delete(voice.run);
  }

  function syncScheduler(): void {
    const hasPending = allVoices().length > 0;
    if (hasPending && stopScheduler === null) {
      stopScheduler = context.ports.timers.every(
        context.initial.audio.schedulerIntervalMs,
        flushDueNoteOffs,
      );
    } else if (!hasPending && stopScheduler !== null) {
      const stop = stopScheduler;
      stopScheduler = null;
      stop();
    }
  }

  function flushDueNoteOffs(): void {
    if (connectedDeviceId === null) {
      clearVoices();
      return;
    }
    const now = context.ports.audio.now();
    const dueAtOrBefore = now + context.initial.audio.midiScheduleAheadSeconds;
    const due = allVoices()
      .filter((voice) => {
        if (voice.offSentAt !== null) return false;
        const at = outputTime(voice.offAt);
        return at !== null && at <= dueAtOrBefore;
      })
      .sort((left, right) => left.offAt - right.offAt);
    if (due.length > 0) {
      sendTimed(
        due.map((voice) =>
          Object.freeze({
            at: voice.offAt,
            message: Object.freeze({
              type: 'note-off' as const,
              channel: voice.channel,
              note: voice.note,
            }),
          }),
        ),
      );
      for (const voice of due) {
        voice.offSentAt = voice.offAt;
        if (voice.offSentAt < now) removeVoice(voice);
      }
    }
    for (const voice of allVoices())
      if (voice.offSentAt !== null && voice.offSentAt < now) removeVoice(voice);
    syncScheduler();
  }

  function clearVoices(): void {
    const stop = stopScheduler;
    stopScheduler = null;
    stop?.();
    voices.clear();
  }

  function schedule(
    run: RunId,
    plannedVoices: readonly NoteVoicePlan[],
  ): Result<void, AudioError> {
    if (connectedDeviceId === null) return ok(undefined);
    flushDueNoteOffs();
    for (const planned of plannedVoices) {
      if (voices.get(run)?.has(planned.voiceId)) continue;
      const target = voiceMidiNote(
        context.state.editor.project,
        planned,
        context.initial.midiReference,
      );
      if (!target.ok) continue;

      const scheduledVoice: ScheduledVoice = {
        run,
        voiceId: planned.voiceId,
        channel: target.value.channel,
        note: target.value.note,
        startsAt: planned.startsAt,
        offAt: planned.endsAt,
        offSentAt: null,
      };
      for (const previous of allVoices()) {
        if (
          previous.channel === scheduledVoice.channel &&
          previous.note === scheduledVoice.note &&
          previous.offSentAt === null &&
          previous.offAt > planned.startsAt
        )
          previous.offAt = planned.startsAt;
      }

      flushDueNoteOffs();
      voiceMap(run).set(planned.voiceId, scheduledVoice);
      sendTimed([
        Object.freeze({
          at: planned.startsAt,
          message: Object.freeze({
            type: 'note-on',
            channel: target.value.channel,
            note: target.value.note,
            velocity: planned.velocity,
          }),
        }),
      ]);
    }
    syncScheduler();
    flushDueNoteOffs();
    return ok(undefined);
  }

  function cancelSelectedVoices(
    run: RunId,
    voiceIds: readonly VoiceId[],
    at: AudioSeconds,
  ): void {
    if (connectedDeviceId === null) return;
    const runVoices = voices.get(run);
    if (runVoices === undefined) return;
    for (const voiceId of new Set(voiceIds)) {
      const voice = runVoices.get(voiceId);
      if (voice === undefined) continue;
      if (at < voice.startsAt) {
        sendTimed([
          Object.freeze({
            at: voice.startsAt,
            message: Object.freeze({
              type: 'note-off',
              channel: voice.channel,
              note: voice.note,
            }),
          }),
        ]);
        removeVoice(voice);
        continue;
      }
      const cutAt = at > voice.startsAt ? at : voice.startsAt;
      if (voice.offSentAt === null) {
        if (cutAt < voice.offAt) voice.offAt = cutAt;
      } else if (cutAt < voice.offSentAt) {
        sendTimed([
          Object.freeze({
            at: cutAt,
            message: Object.freeze({
              type: 'note-off',
              channel: voice.channel,
              note: voice.note,
            }),
          }),
        ]);
        voice.offSentAt = cutAt;
      }
    }
    flushDueNoteOffs();
    syncScheduler();
  }

  function cancelVoices(
    run: RunId,
    voiceIds: readonly VoiceId[],
    at: AudioSeconds,
  ): void {
    cancelSelectedVoices(run, voiceIds, at);
  }

  function cancelRun(run: RunId, at: AudioSeconds): void {
    const runVoices = voices.get(run);
    if (runVoices === undefined) return;
    cancelSelectedVoices(run, [...runVoices.keys()], at);
  }

  function silence(at: AudioSeconds): void {
    if (connectedDeviceId === null) {
      clearVoices();
      return;
    }
    const noteOffs = allVoices().map((voice) =>
      Object.freeze({
        at: at > voice.startsAt ? at : voice.startsAt,
        message: Object.freeze({
          type: 'note-off' as const,
          channel: voice.channel,
          note: voice.note,
        }),
      }),
    );
    sendTimed([...noteOffs, ...silenceMessages(at)]);
    clearVoices();
  }

  function send(messages: readonly TimedMidiOutputMessage[]): void {
    sendTimed(messages);
  }

  function refreshMidiDevices(): void {
    const operation = ++refreshOperation;
    void (async () => {
      let result: Awaited<
        ReturnType<typeof context.ports.midiOutput.listDevices>
      > | null;
      try {
        result = await context.ports.midiOutput.listDevices();
      } catch {
        result = null;
      }
      if (context.state.disposed || operation !== refreshOperation) return;
      if (result === null)
        context.addNotice('MIDI出力機器を取得できませんでした。');
      else if (!result.ok) context.addNotice(result.error.message);
      else
        midiDevices = Object.freeze(
          result.value.map((device) => Object.freeze({ ...device })),
        );
      context.publishSnapshot();
      if (result?.ok && connectedDeviceId === null) {
        const preferredName = dependencies.getSound().outputDeviceName;
        const remembered =
          preferredName === null
            ? undefined
            : midiDevices.find(({ name }) => name === preferredName);
        if (remembered !== undefined) connectMidiOutput(remembered.id);
      }
    })();
  }

  function connectMidiOutput(deviceId: string): void {
    const operation = ++connectionOperation;
    silence(context.ports.audio.now());
    context.ports.midiOutput.disconnect();
    connectedDeviceId = null;
    void (async () => {
      let result: Awaited<
        ReturnType<typeof context.ports.midiOutput.connect>
      > | null;
      try {
        result = await context.ports.midiOutput.connect(deviceId);
      } catch {
        result = null;
      }
      if (context.state.disposed || operation !== connectionOperation) return;
      if (result === null)
        context.addNotice('MIDI出力機器に接続できませんでした。');
      else if (!result.ok) context.addNotice(result.error.message);
      else {
        connectedDeviceId = deviceId;
        sendTimed(silenceMessages(context.ports.audio.now()));
        const device = midiDevices.find(({ id }) => id === deviceId);
        dependencies.updateSound({
          outputDeviceName: device?.name ?? deviceId,
        });
      }
      context.publishSnapshot();
    })();
  }

  function disconnectMidiOutput(): void {
    connectionOperation += 1;
    silence(context.ports.audio.now());
    context.ports.midiOutput.disconnect();
    connectedDeviceId = null;
    dependencies.updateSound({ outputDeviceName: null });
  }

  function midiOutputSnapshot(): MidiOutputSnapshot {
    const connection =
      connectedDeviceId === null
        ? { status: 'off' as const, deviceId: null }
        : { status: 'connected' as const, deviceId: connectedDeviceId };
    return Object.freeze({ devices: midiDevices, ...connection });
  }

  function handlePortEvent(event: MidiOutputEvent): void {
    if (event.type !== 'disconnected' || event.deviceId !== connectedDeviceId)
      return;
    silence(context.ports.audio.now());
    connectedDeviceId = null;
    midiDevices = Object.freeze(
      midiDevices.filter(({ id }) => id !== event.deviceId),
    );
    context.publishSnapshot();
  }

  const unsubscribe = context.ports.midiOutput.subscribe(handlePortEvent);

  function handleIntent(intent: EditorIntent): boolean {
    switch (intent.type) {
      case 'refresh-midi-devices':
        refreshMidiDevices();
        return true;
      case 'connect-midi-output':
        connectMidiOutput(intent.deviceId);
        return true;
      case 'disconnect-midi-output':
        disconnectMidiOutput();
        return true;
      default:
        return false;
    }
  }

  function dispose(): void {
    refreshOperation += 1;
    connectionOperation += 1;
    unsubscribe();
    silence(context.ports.audio.now());
    context.ports.midiOutput.disconnect();
    connectedDeviceId = null;
  }

  return Object.freeze({
    schedule,
    cancelVoices,
    cancelRun,
    silence,
    send,
    refreshMidiDevices,
    connectMidiOutput,
    disconnectMidiOutput,
    midiOutputSnapshot,
    midiState: () =>
      Object.freeze({ deviceId: connectedDeviceId, devices: midiDevices }),
    handleIntent,
    dispose,
  });
}
