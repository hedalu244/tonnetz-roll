import {
  makeAudioSeconds,
  makeTick,
  makeVelocity,
  makeVoiceId,
  err,
  ok,
  type AudioSeconds,
  type Note,
  type Project,
  type Result,
  type RunId,
  type Tick,
  type Track,
  type TrackId,
  type VoiceId,
  type Velocity,
} from '../../core/model';
import type { TimelineDefaults } from '../../core/timeline';
import { resolvePitch } from '../../core/pitch';
import {
  barLineAfter,
  barLineAtOrBefore,
  lastNoteEnd,
  secondsToTick,
  tickToSeconds,
  timeGridLines,
} from '../../core/timeline';
import type { NoteVoicePlan, VoicePlan } from '../../ports';
import type { LoopRange } from '../editor';
import type {
  AudioTimeRange,
  LoopSeconds,
  LoopRequest,
  PlaybackOptions,
  PlaybackPlanEntry,
  PlaybackPosition,
  PlaybackPositionError,
  PlayingState,
  TransportState,
  TransportEndMode,
} from './types';

type PendingVoice = Readonly<{ plan: NoteVoicePlan; order: number }>;
export type PlaybackSegment = Readonly<{
  pass: number;
  repeated: boolean;
  from: number;
  to: number;
  chartFrom: number;
  chartTo: number;
  chartOrigin: number;
  audioOrigin: number;
}>;
export function samePlaybackInput(left: Project, right: Project): boolean {
  const sameTracks =
    left.tracks === right.tracks ||
    (left.tracks.length === right.tracks.length &&
      left.tracks.every((track, index) => {
        const candidate = right.tracks[index];
        return (
          candidate !== undefined &&
          track.id === candidate.id &&
          track.midiChannel === candidate.midiChannel &&
          track.passthrough === candidate.passthrough
        );
      }));
  return (
    left.ppq === right.ppq &&
    left.space === right.space &&
    sameTracks &&
    left.notes === right.notes &&
    left.tempoMap === right.tempoMap &&
    left.meterMap === right.meterMap
  );
}

function voiceId(
  runId: RunId,
  note: Note,
  pass: number,
): ReturnType<typeof makeVoiceId> {
  return makeVoiceId(
    `${runId.length}:${runId}${note.id.length}:${note.id}:${note.start}:${pass}`,
  );
}

function lowerBound(
  plan: readonly PlaybackPlanEntry[],
  target: number,
  state: PlayingState,
): number {
  let low = 0;
  let high = plan.length;

  while (low < high) {
    const middle = low + Math.floor((high - low) / 2);
    const entry = plan[middle];
    const audioStartSeconds =
      entry === undefined
        ? Number.POSITIVE_INFINITY
        : state.audioStartedAt + entry.startSeconds - state.startSeconds;
    if (audioStartSeconds < target) {
      low = middle + 1;
    } else {
      high = middle;
    }
  }

  return low;
}

function passAudioStart(state: PlayingState, pass: number): number {
  const loop = state.loop;
  if (loop === null || pass <= 0) return state.audioStartedAt;
  const duration = loop.endSeconds - loop.startSeconds;
  return (
    state.audioStartedAt +
    loop.endSeconds -
    state.startSeconds +
    (pass - 1) * duration
  );
}

function relativeLoopPass(state: PlayingState, now: AudioSeconds): number {
  const loop = state.loop;
  const elapsed = now - state.audioStartedAt + state.startSeconds;
  if (loop === null || elapsed < loop.endSeconds) return 0;
  const duration = loop.endSeconds - loop.startSeconds;
  return 1 + Math.floor((elapsed - loop.endSeconds) / duration);
}

export function playbackSegments(
  state: PlayingState,
  range: AudioTimeRange,
): readonly PlaybackSegment[] {
  const from = Math.max(range.from, state.audioStartedAt);
  const to = range.to;
  if (to <= from) return Object.freeze([]);
  const loop = state.loop;
  if (loop === null)
    return Object.freeze([
      Object.freeze({
        pass: state.firstPass,
        repeated: false,
        from,
        to,
        chartFrom: state.startSeconds + (from - state.audioStartedAt),
        chartTo: state.startSeconds + (to - state.audioStartedAt),
        chartOrigin: state.startSeconds,
        audioOrigin: state.audioStartedAt,
      }),
    ]);

  const segments: PlaybackSegment[] = [];
  const firstPassEnd = passAudioStart(state, 1);
  if (from < firstPassEnd) {
    const segmentFrom = from;
    const segmentTo = Math.min(to, firstPassEnd);
    segments.push(
      Object.freeze({
        pass: state.firstPass,
        repeated: false,
        from: segmentFrom,
        to: segmentTo,
        chartFrom: state.startSeconds + (segmentFrom - state.audioStartedAt),
        chartTo: state.startSeconds + (segmentTo - state.audioStartedAt),
        chartOrigin: state.startSeconds,
        audioOrigin: state.audioStartedAt,
      }),
    );
  }
  if (to <= firstPassEnd) return Object.freeze(segments);

  const duration = loop.endSeconds - loop.startSeconds;
  let pass = Math.max(1, 1 + Math.floor((from - firstPassEnd) / duration));
  let audioOrigin = passAudioStart(state, pass);
  while (audioOrigin < to) {
    const segmentFrom = Math.max(from, audioOrigin);
    const segmentTo = Math.min(to, audioOrigin + duration);
    if (segmentTo > segmentFrom)
      segments.push(
        Object.freeze({
          pass: state.firstPass + pass,
          repeated: true,
          from: segmentFrom,
          to: segmentTo,
          chartFrom: loop.startSeconds + (segmentFrom - audioOrigin),
          chartTo: loop.startSeconds + (segmentTo - audioOrigin),
          chartOrigin: loop.startSeconds,
          audioOrigin,
        }),
      );
    pass += 1;
    audioOrigin = passAudioStart(state, pass);
  }
  return Object.freeze(segments);
}

function loopSeconds(
  project: Project,
  loop: LoopRange | null,
  defaults: TimelineDefaults,
): LoopSeconds | null {
  if (loop === null || loop.start >= loop.end) return null;
  const startSeconds = tickToSeconds(project, loop.start, defaults);
  const endSeconds = tickToSeconds(project, loop.end, defaults);
  return endSeconds > startSeconds
    ? Object.freeze({
        startTick: loop.start,
        endTick: loop.end,
        startSeconds,
        endSeconds,
      })
    : null;
}

function wholeSongRange(
  project: Project,
  defaults: TimelineDefaults,
): LoopRange | null {
  const noteEnd = makeTick(lastNoteEnd(project));
  if (!noteEnd.ok) return null;
  const end =
    noteEnd.value > 0 &&
    barLineAtOrBefore(project, noteEnd.value, defaults) === noteEnd.value
      ? noteEnd.value
      : barLineAfter(project, noteEnd.value, defaults);
  return Object.freeze({ start: 0 as Tick, end });
}

function requestedRange(
  project: Project,
  requested: LoopRequest,
  defaults: TimelineDefaults,
): LoopRange | null {
  return requested === 'whole-song'
    ? wholeSongRange(project, defaults)
    : requested;
}

function wholeSongRestartTick(
  requested: LoopRequest,
  range: LoopRange | null,
  position: number,
): Tick | null {
  return requested === 'whole-song' && range !== null && position >= range.end
    ? range.start
    : null;
}

function engagedLoop(
  project: Project,
  requested: LoopRange | null,
  position: number,
  defaults: TimelineDefaults,
): LoopSeconds | null {
  const loop = loopSeconds(project, requested, defaults);
  return loop !== null && requested !== null && position <= requested.end
    ? loop
    : null;
}

function buildPlan(
  project: Project,
  startTick: Tick,
  loop: LoopSeconds | null,
  defaults: TimelineDefaults,
): Readonly<{
  plan: readonly PlaybackPlanEntry[];
  lastEndSeconds: number | null;
}> {
  const tracks = new Map<string, Track>(
    project.tracks.map((track) => [track.id, track]),
  );
  const plan: PlaybackPlanEntry[] = [];
  let lastEndSeconds: number | null = null;

  project.notes.forEach((note, order) => {
    const endTick = note.start + note.duration;
    const canReachOnFirstPass = endTick > startTick;
    const intersectsLoop =
      loop !== null && note.start < loop.endTick && endTick > loop.startTick;
    if (!canReachOnFirstPass && !intersectsLoop) return;

    const track = tracks.get(note.trackId);
    if (track === undefined) return;

    const resolved = resolvePitch(project.space, note.pitch);
    if (!resolved.ok) return;

    const noteStartSeconds = tickToSeconds(project, note.start, defaults);
    const noteEndSeconds = tickToSeconds(project, endTick, defaults);
    plan.push(
      Object.freeze({
        note,
        frequencyHz: resolved.value.frequencyHz,
        startSeconds: noteStartSeconds,
        endSeconds: noteEndSeconds,
        order,
      }),
    );
    if (lastEndSeconds === null || noteEndSeconds > lastEndSeconds)
      lastEndSeconds = noteEndSeconds;
  });

  plan.sort((left, right) => left.startSeconds - right.startSeconds);
  return Object.freeze({ plan: Object.freeze(plan), lastEndSeconds });
}

export function startTransport(
  project: Project,
  startTick: Tick,
  runId: RunId,
  audioStartedAt: AudioSeconds,
  requestedLoop: LoopRequest,
  defaults: TimelineDefaults,
  endMode: TransportEndMode = 'song',
): PlayingState | null {
  const range = requestedRange(project, requestedLoop, defaults);
  const actualStartTick =
    wholeSongRestartTick(requestedLoop, range, startTick) ?? startTick;
  const startSeconds = tickToSeconds(project, actualStartTick, defaults);
  const loop = engagedLoop(project, range, actualStartTick, defaults);
  const built = buildPlan(project, actualStartTick, loop, defaults);

  if (endMode === 'song') {
    if (loop === null && built.lastEndSeconds === null) return null;
    if (loop !== null && project.notes.length === 0) return null;
  }
  const common = {
    status: 'playing' as const,
    runId,
    startTick: actualStartTick,
    audioStartedAt,
    firstPass: 0,
    startSeconds,
    project,
    timelineDefaults: defaults,
    plan: built.plan,
  };
  if (loop === null) {
    if (endMode === 'manual')
      return Object.freeze({
        ...common,
        mode: 'manual',
        transportEnd: null,
        loop: null,
      });
    if (built.lastEndSeconds === null) return null;
    const madeEnd = makeAudioSeconds(
      audioStartedAt + built.lastEndSeconds - startSeconds,
    );
    if (!madeEnd.ok) return null;
    return Object.freeze({
      ...common,
      mode: 'song',
      transportEnd: madeEnd.value,
      loop: null,
    });
  }

  return Object.freeze({
    ...common,
    mode: endMode,
    loop,
    transportEnd: null,
  });
}

export function seekTransport(
  state: PlayingState,
  destination: Tick,
  runId: RunId,
  audioStartedAt: AudioSeconds,
  requestedLoop: LoopRequest,
): Result<
  PlayingState | null,
  Readonly<{ code: 'OutOfRange'; message: string }>
> {
  const project = state.project;
  const defaults = state.timelineDefaults;
  const range = requestedRange(project, requestedLoop, defaults);
  const destinationTick =
    wholeSongRestartTick(requestedLoop, range, destination) ??
    (requestedLoop !== 'whole-song' &&
    range !== null &&
    destination === range.end
      ? range.start
      : destination);
  const loop = engagedLoop(project, range, destinationTick, defaults);
  const startSeconds = tickToSeconds(project, destinationTick, defaults);
  const built = buildPlan(project, destinationTick, loop, defaults);
  if (loop === null && state.mode === 'song') {
    if (built.lastEndSeconds === null || built.lastEndSeconds <= startSeconds)
      return ok(null);
  }
  const common = {
    status: 'playing' as const,
    mode: state.mode,
    runId,
    startTick: destinationTick,
    audioStartedAt,
    firstPass: 0,
    startSeconds,
    project,
    timelineDefaults: defaults,
    plan: built.plan,
  };
  if (loop !== null)
    return ok(Object.freeze({ ...common, loop, transportEnd: null }));
  if (state.mode === 'manual')
    return ok(
      Object.freeze({
        ...common,
        mode: 'manual',
        loop: null,
        transportEnd: null,
      }),
    );
  if (built.lastEndSeconds === null) return ok(null);
  const end = makeAudioSeconds(
    audioStartedAt + built.lastEndSeconds - startSeconds,
  );
  if (!end.ok)
    return err(
      Object.freeze({
        code: 'OutOfRange',
        message: '再生位置が安全な範囲を超えています。',
      }),
    );
  return ok(
    Object.freeze({
      ...common,
      mode: 'song',
      loop: null,
      transportEnd: end.value,
    }),
  );
}

export function playbackPosition(
  state: TransportState,
  at: AudioSeconds,
): Result<PlaybackPosition | null, PlaybackPositionError> {
  if (state.status === 'stopped') return ok(null);
  if (!Number.isFinite(at) || at < 0)
    return err(
      Object.freeze({
        code: 'InvalidAudioTime',
        message: '音声時刻は有限の非負値である必要があります。',
      }),
    );

  const elapsed = at - state.audioStartedAt + state.startSeconds;
  const loop = state.loop;
  let tick: number;
  let relativePass = 0;
  if (loop === null || elapsed < loop.endSeconds) {
    tick = Math.max(
      state.startTick,
      secondsToTick(
        state.project,
        Math.max(0, elapsed),
        state.timelineDefaults,
      ),
    );
  } else {
    relativePass = relativeLoopPass(state, at);
    const audioOrigin = passAudioStart(state, relativePass);
    const chartSeconds = loop.startSeconds + (at - audioOrigin);
    tick = Math.max(
      loop.startTick,
      secondsToTick(state.project, chartSeconds, state.timelineDefaults),
    );
  }
  const pass = state.firstPass + relativePass;
  if (
    !Number.isFinite(tick) ||
    tick > Number.MAX_SAFE_INTEGER ||
    !Number.isSafeInteger(pass)
  )
    return err(
      Object.freeze({
        code: 'OutOfRange',
        message: '再生位置が安全な範囲を超えています。',
      }),
    );
  return ok(Object.freeze({ tick, pass }));
}

export function playbackTick(
  state: TransportState,
  now: AudioSeconds,
): number | null {
  const position = playbackPosition(state, now);
  return position.ok ? (position.value?.tick ?? null) : null;
}

export function continuePastSongEnd(state: PlayingState): PlayingState {
  if (state.mode === 'manual') return state;
  return Object.freeze({ ...state, mode: 'manual', transportEnd: null });
}

function noteVoice(
  state: PlayingState,
  entry: PlaybackPlanEntry,
  pass: number,
  startsAt: number,
  endsAt: number,
): PendingVoice | null {
  const id = voiceId(state.runId, entry.note, pass);
  const start = makeAudioSeconds(startsAt);
  const end = makeAudioSeconds(endsAt);
  if (!id.ok || !start.ok || !end.ok) return null;
  return Object.freeze({
    order: entry.order,
    plan: Object.freeze({
      voiceId: id.value,
      frequencyHz: entry.frequencyHz,
      velocity: entry.note.velocity,
      startsAt: start.value,
      endsAt: end.value,
      trackId: entry.note.trackId,
      pitch: entry.note.pitch,
    }),
  });
}

export function planWindow(
  state: PlayingState,
  range: AudioTimeRange,
  options: PlaybackOptions,
): readonly NoteVoicePlan[] {
  const candidates: PendingVoice[] = [];
  if (state.loop === null) {
    const first = lowerBound(state.plan, range.from, state);
    const afterLast = lowerBound(state.plan, range.to, state);

    for (let index = first; index < afterLast; index += 1) {
      const entry = state.plan[index];
      if (
        entry === undefined ||
        entry.note.start < state.startTick ||
        !options.audibleTrackIds.has(entry.note.trackId)
      )
        continue;
      const voice = noteVoice(
        state,
        entry,
        state.firstPass,
        state.audioStartedAt + entry.startSeconds - state.startSeconds,
        state.audioStartedAt + entry.endSeconds - state.startSeconds,
      );
      if (voice !== null) candidates.push(voice);
    }

    if (range.initial && options.includeSustainedAtStart) {
      for (const entry of state.plan) {
        if (
          entry.note.start >= state.startTick ||
          state.startTick >= entry.note.start + entry.note.duration ||
          !options.audibleTrackIds.has(entry.note.trackId)
        )
          continue;
        const voice = noteVoice(
          state,
          entry,
          state.firstPass,
          state.audioStartedAt,
          state.audioStartedAt + entry.endSeconds - state.startSeconds,
        );
        if (voice !== null) candidates.push(voice);
      }
    }
  } else {
    const loop = state.loop;
    for (const segment of playbackSegments(state, range)) {
      for (const entry of state.plan) {
        if (!options.audibleTrackIds.has(entry.note.trackId)) continue;
        const isInitialSustain =
          !segment.repeated &&
          range.initial &&
          options.includeSustainedAtStart &&
          entry.note.start < state.startTick &&
          state.startTick < entry.note.start + entry.note.duration;
        if (segment.repeated && entry.note.start < loop.startTick) continue;
        if (entry.note.start >= loop.endTick) continue;
        if (!isInitialSustain && entry.startSeconds < segment.chartFrom)
          continue;
        if (
          entry.startSeconds >= segment.chartTo ||
          entry.endSeconds <= segment.chartFrom
        )
          continue;

        const effectiveChartStart = isInitialSustain
          ? state.startSeconds
          : entry.startSeconds;
        const effectiveAudioStart = isInitialSustain
          ? state.audioStartedAt
          : segment.audioOrigin + (effectiveChartStart - segment.chartOrigin);
        if (!isInitialSustain && effectiveAudioStart < segment.from) continue;
        const clippedEnd = Math.min(entry.endSeconds, loop.endSeconds);
        const voice = noteVoice(
          state,
          entry,
          segment.pass,
          effectiveAudioStart,
          segment.audioOrigin + (clippedEnd - segment.chartOrigin),
        );
        if (voice !== null) candidates.push(voice);
      }
    }
  }

  candidates.sort(
    (left, right) =>
      left.plan.startsAt - right.plan.startsAt || left.order - right.order,
  );
  return Object.freeze(candidates.map(({ plan }) => plan));
}

export function metronomeVoices(
  state: PlayingState,
  range: AudioTimeRange,
  sound: Readonly<{
    barHz: number;
    beatHz: number;
    seconds: number;
    velocity: Velocity;
  }>,
): readonly VoicePlan[] {
  const voices: VoicePlan[] = [];
  for (const segment of playbackSegments(state, range)) {
    const fromTick = Math.max(
      0,
      secondsToTick(
        state.project,
        Math.max(0, segment.chartFrom),
        state.timelineDefaults,
      ) - 1,
    );
    const toTick =
      secondsToTick(state.project, segment.chartTo, state.timelineDefaults) + 1;
    for (const line of timeGridLines(
      state.project,
      fromTick,
      toTick,
      state.timelineDefaults,
    )) {
      const chartSeconds = tickToSeconds(
        state.project,
        line.tick as Tick,
        state.timelineDefaults,
      );
      if (chartSeconds < segment.chartFrom || chartSeconds >= segment.chartTo)
        continue;
      const startsAt =
        segment.audioOrigin + (chartSeconds - segment.chartOrigin);
      if (startsAt < segment.from || startsAt >= segment.to) continue;
      const end = makeAudioSeconds(startsAt + sound.seconds);
      const velocity = makeVelocity(sound.velocity);
      const id = makeVoiceId(
        `click:${state.runId}:${segment.pass}:${line.tick}`,
      );
      if (!end.ok || !velocity.ok || !id.ok) continue;
      const start = makeAudioSeconds(startsAt);
      if (!start.ok) continue;
      voices.push(
        Object.freeze({
          voiceId: id.value,
          frequencyHz: line.kind === 'bar' ? sound.barHz : sound.beatHz,
          velocity: velocity.value,
          startsAt: start.value,
          endsAt: end.value,
        }),
      );
    }
  }
  return Object.freeze(voices);
}

export function transportEndsAt(state: PlayingState): AudioSeconds | null {
  return state.transportEnd;
}

export function sustainedVoiceIds(
  state: PlayingState,
  trackIds: ReadonlySet<TrackId>,
  from: AudioSeconds,
  to: AudioSeconds,
): readonly VoiceId[] {
  return Object.freeze(
    overlappingVoices(state, trackIds, from, to).map(({ voiceId: id }) => id),
  );
}

export function overlappingVoices(
  state: PlayingState,
  trackIds: ReadonlySet<TrackId> | null,
  from: AudioSeconds,
  to: AudioSeconds,
): readonly NoteVoicePlan[] {
  const voices: PendingVoice[] = [];
  for (const segment of playbackSegments(state, { from, to, initial: false })) {
    for (const entry of state.plan) {
      if (trackIds !== null && !trackIds.has(entry.note.trackId)) continue;
      if (
        segment.repeated &&
        state.loop !== null &&
        entry.note.start < state.loop.startTick
      )
        continue;
      const effectiveStart = Math.max(entry.startSeconds, segment.chartFrom);
      const effectiveEnd = Math.min(
        entry.endSeconds,
        state.loop?.endSeconds ?? entry.endSeconds,
        segment.chartTo,
      );
      if (effectiveStart >= effectiveEnd) continue;
      const overlapStart =
        segment.audioOrigin + (effectiveStart - segment.chartOrigin);
      const overlapEnd =
        segment.audioOrigin + (effectiveEnd - segment.chartOrigin);
      if (overlapStart >= segment.to || overlapEnd <= segment.from) continue;
      const startsAt = Math.max(
        0,
        segment.audioOrigin + entry.startSeconds - segment.chartOrigin,
      );
      const endsAt =
        segment.audioOrigin +
        Math.min(entry.endSeconds, state.loop?.endSeconds ?? entry.endSeconds) -
        segment.chartOrigin;
      const voice = noteVoice(state, entry, segment.pass, startsAt, endsAt);
      if (voice !== null) voices.push(voice);
    }
  }
  voices.sort(
    (left, right) =>
      left.plan.startsAt - right.plan.startsAt || left.order - right.order,
  );
  return Object.freeze(voices.map(({ plan }) => plan));
}

export type VoiceCut = Readonly<{ voiceId: VoiceId; at: AudioSeconds }>;

export function staleVoiceCuts(
  before: readonly VoicePlan[],
  after: readonly VoicePlan[],
  now: AudioSeconds,
): readonly VoiceCut[] {
  const afterById = new Map(after.map((voice) => [voice.voiceId, voice]));
  const cuts: VoiceCut[] = [];
  for (const previous of before) {
    const next = afterById.get(previous.voiceId);
    const started = previous.startsAt < now;
    if (!started) {
      if (
        next === undefined ||
        next.frequencyHz !== previous.frequencyHz ||
        next.velocity !== previous.velocity ||
        next.startsAt !== previous.startsAt ||
        next.endsAt !== previous.endsAt
      )
        cuts.push(Object.freeze({ voiceId: previous.voiceId, at: now }));
      continue;
    }
    if (next === undefined || next.frequencyHz !== previous.frequencyHz) {
      cuts.push(Object.freeze({ voiceId: previous.voiceId, at: now }));
    } else if (next.endsAt < previous.endsAt) {
      cuts.push(Object.freeze({ voiceId: previous.voiceId, at: next.endsAt }));
    }
  }
  return Object.freeze(cuts);
}

type RetargetDecision = Readonly<{
  loop: LoopSeconds | null;
  reanchor: Readonly<{ position: number; passOffset: number }> | null;
}>;

function resolveRetarget(
  state: PlayingState,
  project: Project,
  now: AudioSeconds,
  requestedLoop: LoopRequest,
  defaults: TimelineDefaults,
): RetargetDecision {
  const tempoUnchanged =
    project.tempoMap === state.project.tempoMap &&
    defaults === state.timelineDefaults;
  const position = playbackTick(state, now) ?? state.startTick;
  const range = requestedRange(project, requestedLoop, defaults);
  const sameLoop =
    state.loop === null
      ? range === null
      : range !== null &&
        state.loop.startTick === range.start &&
        state.loop.endTick === range.end;
  const restartTick = sameLoop
    ? null
    : wholeSongRestartTick(requestedLoop, range, position);
  const loop = sameLoop
    ? tempoUnchanged
      ? state.loop
      : (loopSeconds(project, range, defaults) ?? state.loop)
    : restartTick !== null
      ? loopSeconds(project, range, defaults)
      : engagedLoop(project, range, position, defaults);
  const reposition =
    !tempoUnchanged || (!sameLoop && (state.loop !== null || loop !== null));
  if (!reposition) return Object.freeze({ loop, reanchor: null });
  const passOffset = relativeLoopPass(state, now);
  return Object.freeze({
    loop,
    reanchor: Object.freeze({
      position: restartTick ?? position,
      passOffset: passOffset + (restartTick === null ? 0 : 1),
    }),
  });
}

export function retargetTransport(
  state: PlayingState,
  project: Project,
  now: AudioSeconds,
  requestedLoop: LoopRequest,
  defaults: TimelineDefaults,
): PlayingState {
  const decision = resolveRetarget(
    state,
    project,
    now,
    requestedLoop,
    defaults,
  );
  let startTick = state.startTick;
  let audioStartedAt = state.audioStartedAt;
  let firstPass = state.firstPass;
  let startSeconds = state.startSeconds;
  if (decision.reanchor !== null) {
    const { position, passOffset } = decision.reanchor;
    const madeStartTick = makeTick(Math.floor(position));
    if (madeStartTick.ok) startTick = madeStartTick.value;
    const madeAudioStartedAt = makeAudioSeconds(
      Math.max(now, state.audioStartedAt),
    );
    if (madeAudioStartedAt.ok) audioStartedAt = madeAudioStartedAt.value;
    firstPass += passOffset;
    startSeconds = tickToSeconds(project, position, defaults);
  }
  const loop = decision.loop;
  const built = buildPlan(project, startTick, loop, defaults);
  const common = {
    status: 'playing' as const,
    runId: state.runId,
    startTick,
    audioStartedAt,
    firstPass,
    startSeconds,
    project,
    timelineDefaults: defaults,
    plan: built.plan,
  };
  if (loop !== null)
    return Object.freeze({
      ...common,
      mode: state.mode,
      loop,
      transportEnd: null,
    });
  if (state.mode === 'manual')
    return Object.freeze({
      ...common,
      mode: 'manual',
      loop: null,
      transportEnd: null,
    });
  const requestedEnd =
    built.lastEndSeconds === null
      ? now
      : audioStartedAt + built.lastEndSeconds - startSeconds;
  const madeEnd = makeAudioSeconds(requestedEnd);
  return Object.freeze({
    ...common,
    mode: 'song',
    loop: null,
    transportEnd: madeEnd.ok ? madeEnd.value : now,
  });
}
