import { audibleTrackIds } from '../application/editor';
import {
  playbackTick,
  planWindow,
  metronomeVoices,
  startTransport,
  sustainedVoiceIds,
  transportEndsAt,
} from '../application/transport';
import type { PlayingState, TransportState } from '../application/transport';
import {
  makeAudioSeconds,
  makeRunId,
  makeTick,
  makeVelocity,
} from '../core/model';
import type { Result, RunId, Tick, TrackId } from '../core/model';
import type { AudioError } from '../ports';
import type { EditorContext } from './context';

type PlaybackDependencies = Readonly<{
  preparePlayback(): void;
  stopAudition(): void;
  pagePlaybackHead(head: Tick): void;
}>;

export function createPlayback(
  context: EditorContext,
  deps: PlaybackDependencies,
) {
  const STOPPED_TRANSPORT: TransportState = Object.freeze({
    status: 'stopped',
  });
  let transport: TransportState = STOPPED_TRANSPORT;
  let playHead: number | null = null;
  let pending = false;
  let operation = 0;
  let plannedUntil = 0;
  let cleanups: (() => void)[] = [];

  function isLocked(): boolean {
    return pending || transport.status === 'playing';
  }

  function metronomeSound(): Parameters<typeof metronomeVoices>[2] | null {
    const velocity = makeVelocity(context.initial.audio.metronomeVelocity);
    if (!velocity.ok) return null;
    return {
      barHz: context.initial.audio.metronomeBarHz,
      beatHz: context.initial.audio.metronomeBeatHz,
      seconds: context.initial.audio.metronomeClickSeconds,
      velocity: velocity.value,
    };
  }

  function clearTimers(): void {
    const currentCleanups = cleanups;
    cleanups = [];
    for (const cleanup of currentCleanups) cleanup();
  }

  function stopPlayback(publish = true): void {
    operation += 1;
    pending = false;
    const current = transport;
    const wasPlaying = current.status === 'playing';
    if (wasPlaying) {
      transport = STOPPED_TRANSPORT;
      playHead = null;
      clearTimers();
      context.ports.audio.cancelRun(current.runId, context.ports.audio.now());
    }
    if (wasPlaying && publish) context.publishSnapshot();
  }

  function stopWithNotice(message: string): void {
    context.addNotice(message);
    stopPlayback(false);
    context.publishSnapshot();
  }

  function scheduleWindow(
    state: PlayingState,
    from: number,
    to: number,
    isInitial: boolean,
    audible: ReadonlySet<TrackId> = audibleTrackIds(
      context.editor.project,
      context.editor.session,
    ),
  ): boolean {
    const fromTime = makeAudioSeconds(from);
    const toTime = makeAudioSeconds(to);
    if (!fromTime.ok || !toTime.ok) {
      stopWithNotice('再生時刻を計算できません。');
      return false;
    }
    const options = {
      includeSustainedAtStart: true,
      audibleTrackIds: audible,
      metronome: context.editor.session.metronomeEnabled,
    } as const;
    const range = {
      from: fromTime.value,
      to: toTime.value,
      initial: isInitial,
    } as const;
    const noteVoices = planWindow(state, range, options);
    const sound = metronomeSound();
    const clickVoices =
      options.metronome && sound !== null
        ? metronomeVoices(state, range, sound)
        : Object.freeze([]);
    const voices = Object.freeze(
      [...noteVoices, ...clickVoices].sort(
        (left, right) => left.startsAt - right.startsAt,
      ),
    );
    const result = context.ports.audio.schedule(state.runId, voices);
    if (!result.ok) {
      context.ports.audio.cancelRun(state.runId, context.ports.audio.now());
      stopWithNotice(result.error.message);
      return false;
    }
    return true;
  }

  function scheduleNextWindow(runId: RunId): void {
    if (
      context.disposed ||
      transport.status !== 'playing' ||
      transport.runId !== runId
    )
      return;
    const state = transport;
    const now = context.ports.audio.now();
    if (now >= transportEndsAt(state)) {
      stopPlayback();
      return;
    }
    const ahead = context.initial.audio.scheduleAheadSeconds;
    const to = Math.min(now + ahead, transportEndsAt(state));
    if (to <= plannedUntil) {
      const readiness = context.ports.audio.schedule(runId, []);
      if (!readiness.ok) stopWithNotice(readiness.error.message);
      return;
    }
    const from = plannedUntil;
    if (!scheduleWindow(state, from, to, false)) return;
    plannedUntil = to;
  }

  function updatePlaybackHead(runId: RunId): void {
    if (
      context.disposed ||
      transport.status !== 'playing' ||
      transport.runId !== runId
    )
      return;
    const state = transport;
    const now = context.ports.audio.now();
    if (now >= transportEndsAt(state)) {
      stopPlayback();
      return;
    }
    const next = playbackTick(state, now);
    if (next === null || next === playHead) return;
    const nextTick = makeTick(Math.floor(next));
    if (!nextTick.ok) return;
    playHead = next;
    deps.pagePlaybackHead(nextTick.value);
    context.publishSnapshot();
  }

  function activatePlayback(state: PlayingState): void {
    transport = state;
    playHead = state.startTick;
    deps.pagePlaybackHead(state.startTick);
    const initialTo = Math.min(
      state.audioStartedAt + context.initial.audio.scheduleAheadSeconds,
      transportEndsAt(state),
    );
    if (!scheduleWindow(state, state.audioStartedAt, initialTo, true)) return;
    plannedUntil = initialTo;
    const nextCleanups: (() => void)[] = [];
    try {
      nextCleanups.push(
        context.ports.timers.every(
          context.initial.audio.schedulerIntervalMs,
          () => scheduleNextWindow(state.runId),
        ),
      );
      nextCleanups.push(
        context.ports.timers.onFrame(() => updatePlaybackHead(state.runId)),
      );
      cleanups = nextCleanups;
    } catch {
      for (const cleanup of nextCleanups) cleanup();
      stopWithNotice('再生タイマーを開始できません。');
      return;
    }
    context.publishSnapshot();
  }

  function startPlayback(): void {
    if (isLocked() || context.disposed) return;
    deps.preparePlayback();
    deps.stopAudition();
    operation += 1;
    const currentOperation = operation;
    pending = true;
    const madeRunId = makeRunId(context.ports.nextRunId());
    if (!madeRunId.ok) {
      pending = false;
      context.addNotice(madeRunId.error.message);
      context.publishSnapshot();
      return;
    }
    const runId = madeRunId.value;
    void (async () => {
      let ready: Result<void, AudioError> | null;
      try {
        ready = await context.ports.audio.ensureReady();
      } catch {
        ready = null;
      }
      if (context.disposed || currentOperation !== operation) return;
      pending = false;
      if (ready === null || !ready.ok) {
        context.addNotice(
          ready?.error.message ?? '音声を初期化できませんでした。',
        );
        context.publishSnapshot();
        return;
      }
      const now = context.ports.audio.now();
      const startTime = makeAudioSeconds(
        now + context.initial.audio.startLeadSeconds,
      );
      if (!startTime.ok) {
        context.addNotice(startTime.error.message);
        context.publishSnapshot();
        return;
      }
      const state = startTransport(
        context.editor.project,
        context.editor.session.editHead,
        runId,
        startTime.value,
        context.editor.session.loopEnabled ? context.editor.session.loop : null,
      );
      if (state === null) {
        context.publishSnapshot();
        return;
      }
      activatePlayback(state);
    })();
  }

  function togglePlayback(publish = true): void {
    if (isLocked()) {
      stopPlayback(publish);
      return;
    }
    startPlayback();
  }

  function stopForReplacement(): void {
    stopPlayback(false);
    playHead = null;
    plannedUntil = 0;
  }

  function updateAudibleTracks(
    previousAudible: ReadonlySet<TrackId>,
    nextAudible: ReadonlySet<TrackId>,
  ): void {
    if (transport.status !== 'playing') return;
    const silenced = new Set(
      [...previousAudible].filter((id) => !nextAudible.has(id)),
    );
    const enabled = [...nextAudible].some((id) => !previousAudible.has(id));
    if (silenced.size === 0 && !enabled) return;
    const now = context.ports.audio.now();
    if (silenced.size > 0) {
      const to = makeAudioSeconds(
        plannedUntil > now
          ? plannedUntil
          : now + context.initial.audio.scheduleAheadSeconds,
      );
      if (to.ok) {
        // 先読みを使い切っていても、発音中のvoiceは現在時刻に重なる。
        const voiceIds = sustainedVoiceIds(transport, silenced, now, to.value);
        context.ports.audio.cancelVoices(transport.runId, voiceIds, now);
      }
    }
    if (enabled) {
      if (plannedUntil < now) {
        const kept = new Set(
          [...previousAudible].filter((id) => nextAudible.has(id)),
        );
        // 解除より前に開始したノートを停滞の取り戻しで鳴らさない。
        if (scheduleWindow(transport, plannedUntil, now, false, kept))
          plannedUntil = now;
      }
      replanAhead(transport);
    }
  }

  function replanAhead(state: PlayingState): void {
    const now = context.ports.audio.now();
    if (now < plannedUntil) scheduleWindow(state, now, plannedUntil, false);
  }

  function updateMetronome(enabled: boolean): void {
    if (transport.status !== 'playing') return;
    if (enabled) {
      replanAhead(transport);
      return;
    }
    const from = makeAudioSeconds(context.ports.audio.now());
    const to = makeAudioSeconds(plannedUntil);
    if (!from.ok || !to.ok || from.value >= to.value) return;
    const sound = metronomeSound();
    if (sound === null) return;
    const voiceIds = metronomeVoices(
      transport,
      { from: from.value, to: to.value, initial: false },
      sound,
    ).map(({ voiceId }) => voiceId);
    context.ports.audio.cancelVoices(transport.runId, voiceIds, from.value);
  }

  return {
    isLocked,
    getPlayHead: () => playHead,
    comparisonState: () => ({ transport, locked: isLocked(), playHead }),
    stopPlayback,
    startPlayback,
    togglePlayback,
    stopForReplacement,
    updateAudibleTracks,
    updateMetronome,
    dispose(): void {
      stopPlayback();
      clearTimers();
    },
  };
}
