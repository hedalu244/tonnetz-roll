import { audibleTrackIds } from '../application/editor';
import {
  continuePastSongEnd as continuePastSongEndTransport,
  playbackTick,
  planWindow,
  metronomeVoices,
  overlappingVoices,
  retargetTransport,
  samePlaybackInput,
  seekTransport,
  startTransport,
  staleVoiceCuts,
  sustainedVoiceIds,
  transportEndsAt,
} from '../application/transport';
import type {
  AudioTimeRange,
  LoopRequest,
  PlayingState,
  TransportEndMode,
} from '../application/transport';
import {
  makeAudioSeconds,
  makeRunId,
  makeTick,
  makeVelocity,
} from '../core/model';
import type {
  AudioSeconds,
  Result,
  RunId,
  Tick,
  TrackId,
  VoiceId,
} from '../core/model';
import type { SoundOutput } from '../application/config';
import type { AudioError, VoicePlan } from '../ports';
import type { EditorRuntimeContext } from './context';
import type { createVoiceRouting, VoiceDestination } from './voice-routing';

type PlaybackDependencies = Readonly<{
  routing: ReturnType<typeof createVoiceRouting>;
  pagePlaybackHead(head: Tick): void;
  onPlaybackStopped(): void;
  beforePlaybackStop(transport: PlayingState | null): void;
}>;

type PlaybackPhase =
  | Readonly<{ kind: 'stopped' }>
  | Readonly<{ kind: 'starting' }>
  | Readonly<{ kind: 'playing'; transport: PlayingState }>;

export function createPlayback(
  context: EditorRuntimeContext,
  deps: PlaybackDependencies,
) {
  const STOPPED_PHASE: PlaybackPhase = Object.freeze({ kind: 'stopped' });
  let phase: PlaybackPhase = STOPPED_PHASE;
  let requestedLoop: LoopRequest = null;
  let playHead: number | null = null;
  let plannedUntil = 0;
  let plannedDestination: VoiceDestination | null = null;
  let cleanups: (() => void)[] = [];

  function isPlaying(): boolean {
    return phase.kind !== 'stopped';
  }

  function activeLoop(): LoopRequest {
    if (!context.state.editor.session.loopEnabled) return null;
    return context.state.editor.session.loop ?? 'whole-song';
  }

  function sameLoopRequest(left: LoopRequest, right: LoopRequest): boolean {
    if (
      typeof left === 'object' &&
      left !== null &&
      typeof right === 'object' &&
      right !== null
    )
      return left.start === right.start && left.end === right.end;
    return left === right;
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

  function clickVoices(
    state: PlayingState,
    range: Parameters<typeof metronomeVoices>[1],
    enabled: boolean,
  ): readonly VoicePlan[] {
    if (!enabled) return Object.freeze([]);
    const sound = metronomeSound();
    return sound === null
      ? Object.freeze([])
      : metronomeVoices(state, range, sound);
  }

  function clearTimers(): void {
    const currentCleanups = cleanups;
    cleanups = [];
    for (const cleanup of currentCleanups) cleanup();
  }

  function stopPlayback(publish = true): void {
    const current = phase;
    if (current.kind === 'stopped') return;
    deps.beforePlaybackStop(
      current.kind === 'playing' ? current.transport : null,
    );
    phase = STOPPED_PHASE;
    const wasPlaying = current.kind === 'playing';
    if (wasPlaying) {
      const transport = current.transport;
      playHead = null;
      clearTimers();
      const now = context.ports.audio.now();
      deps.routing.cancelRun(transport.runId, now);
      if (plannedDestination !== null)
        deps.routing.stopExternal(plannedDestination.kind, now);
      plannedDestination = null;
      deps.onPlaybackStopped();
    }
    if (wasPlaying && publish) context.publishSnapshot();
  }

  function stopWithNotice(message: string): void {
    context.addNotice(message);
    stopPlayback(false);
    context.publishSnapshot();
  }

  function audibleTracks(
    destination: SoundOutput = deps.routing.destination(),
  ): ReadonlySet<TrackId> {
    return audibleTrackIds(
      context.state.editor.project,
      context.state.editor.session,
      destination,
    );
  }

  function sendForwardPassthrough(
    state: PlayingState,
    range: AudioTimeRange,
  ): void {
    const destination = deps.routing.destination();
    deps.routing.sendPassthrough(
      state.runId,
      destination,
      state,
      range,
      audibleTracks(destination),
    );
  }

  // 予約済みの保持イベントは音源内に残るため、現在の状態で先読みを組み直す。
  function resendQueuedControls(state: PlayingState): void {
    const kind = deps.routing.destination();
    if (!deps.routing.queuesControls(kind)) return;
    const audible = audibleTracks(kind);
    const now = context.ports.audio.now();
    deps.routing.cancelQueuedControls(state.runId, kind, now);
    deps.routing.sendPassthroughChase(state.runId, kind, state, now, audible);
    if (now < plannedUntil) {
      const to = makeAudioSeconds(plannedUntil);
      if (to.ok)
        sendForwardPassthrough(state, {
          from: now,
          to: to.value,
          initial: false,
        });
    }
  }

  function scheduleWindow(
    state: PlayingState,
    from: number,
    to: number,
    isInitial: boolean,
    audible: ReadonlySet<TrackId> = audibleTracks(),
  ): AudioTimeRange | null {
    const fromTime = makeAudioSeconds(from);
    const toTime = makeAudioSeconds(to);
    if (!fromTime.ok || !toTime.ok) {
      stopWithNotice('再生時刻を計算できません。');
      return null;
    }
    const options = {
      includeSustainedAtStart: true,
      audibleTrackIds: audible,
    } as const;
    const metronomeEnabled = context.state.editor.session.metronomeEnabled;
    const range = {
      from: fromTime.value,
      to: toTime.value,
      initial: isInitial,
    } as const;
    const noteVoices = planWindow(state, range, options);
    const clicks = clickVoices(state, range, metronomeEnabled);
    const destination = deps.routing.destination();
    const result = deps.routing.schedulePlayback(
      state.runId,
      destination,
      noteVoices,
      clicks,
    );
    if (!result.ok) {
      deps.routing.cancelRun(state.runId, context.ports.audio.now());
      stopWithNotice(result.error.message);
      return null;
    }
    return range;
  }

  function scheduleNextWindow(runId: RunId): void {
    if (
      context.state.disposed ||
      phase.kind !== 'playing' ||
      phase.transport.runId !== runId
    )
      return;
    const state = phase.transport;
    const now = context.ports.audio.now();
    const end = transportEndsAt(state);
    if (end !== null && now >= end) {
      stopPlayback();
      return;
    }
    const ahead = deps.routing.scheduleAheadSeconds();
    const to = end === null ? now + ahead : Math.min(now + ahead, end);
    if (to <= plannedUntil) {
      const readiness = context.ports.audio.schedule(runId, []);
      if (!readiness.ok) stopWithNotice(readiness.error.message);
      return;
    }
    const from = plannedUntil;
    const range = scheduleWindow(state, from, to, false);
    if (range === null) return;
    plannedUntil = to;
    sendForwardPassthrough(state, range);
  }

  function updatePlaybackHead(runId: RunId): void {
    if (
      context.state.disposed ||
      phase.kind !== 'playing' ||
      phase.transport.runId !== runId
    )
      return;
    const state = phase.transport;
    const now = context.ports.audio.now();
    const end = transportEndsAt(state);
    if (end !== null && now >= end) {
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
    phase = Object.freeze({ kind: 'playing', transport: state });
    plannedDestination = deps.routing.current();
    playHead = state.startTick;
    deps.pagePlaybackHead(state.startTick);
    const end = transportEndsAt(state);
    const horizon = state.audioStartedAt + deps.routing.scheduleAheadSeconds();
    const initialTo = end === null ? horizon : Math.min(horizon, end);
    const range = scheduleWindow(state, state.audioStartedAt, initialTo, true);
    if (range === null) return;
    plannedUntil = initialTo;
    sendForwardPassthrough(state, range);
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

  function startPlayback(endMode: TransportEndMode = 'song'): void {
    if (isPlaying() || context.state.disposed) return;
    const startingPhase: PlaybackPhase = Object.freeze({ kind: 'starting' });
    phase = startingPhase;
    const madeRunId = makeRunId(context.ports.nextRunId());
    if (!madeRunId.ok) {
      stopPlayback(false);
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
      if (context.state.disposed || phase !== startingPhase) return;
      if (ready === null || !ready.ok) {
        stopPlayback(false);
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
        stopPlayback(false);
        context.addNotice(startTime.error.message);
        context.publishSnapshot();
        return;
      }
      const loop = activeLoop();
      const state = startTransport(
        context.state.editor.project,
        context.state.editor.session.editHead,
        runId,
        startTime.value,
        loop,
        context.initial.timelineDefaults,
        endMode,
      );
      if (state === null) {
        stopPlayback(false);
        context.publishSnapshot();
        return;
      }
      requestedLoop = loop;
      activatePlayback(state);
    })();
  }

  function togglePlayback(publish = true): void {
    if (isPlaying()) {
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

  function continuePastSongEnd(): void {
    if (phase.kind !== 'playing') return;
    phase = Object.freeze({
      kind: 'playing',
      transport: continuePastSongEndTransport(phase.transport),
    });
  }

  function transport(): PlayingState | null {
    return phase.kind === 'playing' ? phase.transport : null;
  }

  function seekPlayback(destination: Tick): boolean {
    if (phase.kind !== 'playing' || context.state.disposed) return false;
    const previous = phase.transport;
    const now = context.ports.audio.now();
    const loop = activeLoop();
    const latest = retargetTransport(
      previous,
      context.state.editor.project,
      now,
      loop,
      context.initial.timelineDefaults,
    );
    const runIdResult = makeRunId(context.ports.nextRunId());
    const startAt = makeAudioSeconds(
      now + context.initial.audio.startLeadSeconds,
    );
    if (!runIdResult.ok) {
      context.addNotice(runIdResult.error.message);
      return false;
    }
    if (!startAt.ok) {
      context.addNotice(startAt.error.message);
      return false;
    }
    const result = seekTransport(
      latest,
      destination,
      runIdResult.value,
      startAt.value,
      loop,
    );
    if (!result.ok) {
      context.addNotice(result.error.message);
      return false;
    }

    clearTimers();
    deps.routing.cancelRun(previous.runId, now);
    plannedDestination = null;
    plannedUntil = 0;
    playHead = null;
    phase = STOPPED_PHASE;
    if (result.value === null) {
      deps.onPlaybackStopped();
      context.publishSnapshot();
      return true;
    }
    requestedLoop = loop;
    activatePlayback(result.value);
    return true;
  }

  function updateAudibleTracks(
    previousAudible: ReadonlySet<TrackId>,
    nextAudible: ReadonlySet<TrackId>,
  ): void {
    if (phase.kind !== 'playing') return;
    const transport = phase.transport;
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
          : now + deps.routing.scheduleAheadSeconds(),
      );
      if (to.ok) {
        // 先読みを使い切っていても、発音中のvoiceは現在時刻に重なる。
        const voiceIds = sustainedVoiceIds(transport, silenced, now, to.value);
        deps.routing.cancelVoices(transport.runId, voiceIds, now);
      }
    }
    if (enabled) {
      if (plannedUntil < now) {
        const kept = new Set(
          [...previousAudible].filter((id) => nextAudible.has(id)),
        );
        // 解除より前に開始したノートを停滞の取り戻しで鳴らさない。
        if (scheduleWindow(transport, plannedUntil, now, false, kept) !== null)
          plannedUntil = now;
      }
      replanAhead(transport);
    }
    resendQueuedControls(transport);
  }

  function replanAhead(state: PlayingState): void {
    const now = context.ports.audio.now();
    if (now < plannedUntil) scheduleWindow(state, now, plannedUntil, false);
  }

  function updateMetronome(enabled: boolean): void {
    if (phase.kind !== 'playing') return;
    const transport = phase.transport;
    if (enabled) {
      replanAhead(transport);
      return;
    }
    const from = makeAudioSeconds(context.ports.audio.now());
    const to = makeAudioSeconds(plannedUntil);
    if (!from.ok || !to.ok || from.value >= to.value) return;
    const clicks = clickVoices(
      transport,
      { from: from.value, to: to.value, initial: false },
      true,
    );
    const voiceIds = clicks.map(({ voiceId }) => voiceId);
    deps.routing.cancelVoices(transport.runId, voiceIds, from.value);
  }

  function syncTransport(): void {
    if (phase.kind !== 'playing') return;
    const transport = phase.transport;
    const destination = deps.routing.destination();
    const current = deps.routing.current();
    const destinationChanged =
      plannedDestination !== null && plannedDestination.key !== current.key;
    const now = context.ports.audio.now();
    if (destinationChanged) {
      deps.routing.cancelRun(transport.runId, now);
      if (plannedDestination !== null)
        deps.routing.stopExternal(plannedDestination.kind, now);
      plannedDestination = current;
      plannedUntil = now;
    }
    const project = context.state.editor.project;
    const loop = activeLoop();
    if (
      sameLoopRequest(requestedLoop, loop) &&
      transport.timelineDefaults === context.initial.timelineDefaults &&
      samePlaybackInput(transport.project, project)
    ) {
      if (transport.project !== project)
        phase = Object.freeze({
          kind: 'playing',
          transport: Object.freeze({ ...transport, project }),
        });
      if (!destinationChanged) return;
    }
    const previous = transport;
    requestedLoop = loop;
    const next = retargetTransport(
      previous,
      project,
      now,
      loop,
      context.initial.timelineDefaults,
    );
    phase = Object.freeze({ kind: 'playing', transport: next });
    const horizon =
      plannedUntil > now
        ? plannedUntil
        : now + deps.routing.scheduleAheadSeconds(destination);
    const to = makeAudioSeconds(horizon);
    if (!to.ok) {
      stopWithNotice('再生時刻を計算できません。');
      return;
    }
    const range = { from: now, to: to.value, initial: false } as const;
    const audible = audibleTracks(destination);
    const metronomeEnabled = context.state.editor.session.metronomeEnabled;
    const before = Object.freeze([
      ...overlappingVoices(previous, null, now, to.value),
      ...clickVoices(previous, range, metronomeEnabled),
    ]);
    const after = Object.freeze([
      ...overlappingVoices(next, audible, now, to.value),
      ...clickVoices(next, range, metronomeEnabled),
    ]);
    const cuts = staleVoiceCuts(before, after, now);
    const cutsByTime = new Map<AudioSeconds, VoiceId[]>();
    for (const cut of cuts) {
      const ids = cutsByTime.get(cut.at) ?? [];
      ids.push(cut.voiceId);
      cutsByTime.set(cut.at, ids);
    }
    for (const [at, ids] of cutsByTime)
      deps.routing.cancelVoices(next.runId, ids, at);
    if (destinationChanged) {
      deps.routing.sendPassthroughChase(
        next.runId,
        destination,
        next,
        now,
        audible,
      );
      const to = makeAudioSeconds(horizon);
      if (to.ok && to.value > now) {
        const range = scheduleWindow(next, now, to.value, false, audible);
        if (range !== null) {
          plannedUntil = to.value;
          sendForwardPassthrough(next, range);
        }
      }
    } else {
      if (now < plannedUntil) scheduleWindow(next, now, plannedUntil, false);
      if (phase.kind === 'playing') resendQueuedControls(next);
    }
  }

  return {
    isPlaying,
    transport,
    seekPlayback,
    getPlayHead: () => playHead,
    comparisonState: () => ({ phase, playHead }),
    stopPlayback,
    startPlayback,
    continuePastSongEnd,
    togglePlayback,
    stopForReplacement,
    updateAudibleTracks,
    updateMetronome,
    syncTransport,
    dispose(): void {
      stopPlayback();
      clearTimers();
    },
  };
}
