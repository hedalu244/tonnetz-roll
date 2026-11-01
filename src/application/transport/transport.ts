import {
  isPercussionTrack as isPercussionModelTrack,
  makeAudioSeconds,
  makeVelocity,
  makeVoiceId,
  type AudioSeconds,
  type Note,
  type Project,
  type RunId,
  type Tick,
  type TrackId,
  type VoiceId,
  type Track,
  type Velocity,
} from '../../core/model';
import { resolvePitch } from '../../core/pitch';
import {
  secondsToTick,
  tickToSeconds,
  timeGridLines,
} from '../../core/timeline';
import type { VoicePlan } from '../../ports';
import type { LoopRange } from '../editor';
import type {
  AudioTimeRange,
  PlaybackOptions,
  PlaybackPlanEntry,
  PlayingState,
  TransportState,
} from './types';

type PendingVoice = Readonly<{ plan: VoicePlan; order: number }>;
type PlaybackSegment = Readonly<{
  pass: number;
  from: number;
  to: number;
  chartFrom: number;
  chartTo: number;
  chartOrigin: number;
  audioOrigin: number;
}>;

function voiceId(
  runId: RunId,
  note: Note['id'],
  pass: number,
): ReturnType<typeof makeVoiceId> {
  return makeVoiceId(`${runId.length}:${runId}${note.length}:${note}:${pass}`);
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

function playbackSegments(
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
        pass: 0,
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
        pass: 0,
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
          pass,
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
): Readonly<{
  startTick: Tick;
  endTick: Tick;
  startSeconds: number;
  endSeconds: number;
}> | null {
  if (loop === null || loop.start >= loop.end) return null;
  const startSeconds = tickToSeconds(project, loop.start);
  const endSeconds = tickToSeconds(project, loop.end);
  return endSeconds > startSeconds
    ? Object.freeze({
        startTick: loop.start,
        endTick: loop.end,
        startSeconds,
        endSeconds,
      })
    : null;
}

export function startTransport(
  project: Project,
  startTick: Tick,
  runId: RunId,
  audioStartedAt: AudioSeconds,
  requestedLoop: LoopRange | null,
): PlayingState | null {
  const tracks = new Map<string, Track>(
    project.tracks.map((track) => [track.id, track]),
  );
  const startSeconds = tickToSeconds(project, startTick);
  const candidateLoop = loopSeconds(project, requestedLoop);
  const loop =
    candidateLoop !== null &&
    requestedLoop !== null &&
    startTick < requestedLoop.end
      ? candidateLoop
      : null;
  const plan: PlaybackPlanEntry[] = [];
  let latestEnd: AudioSeconds | null = null;

  project.notes.forEach((note, order) => {
    const endTick = note.start + note.duration;
    const canReachOnFirstPass = endTick > startTick;
    const intersectsLoop =
      loop !== null &&
      requestedLoop !== null &&
      note.start < requestedLoop.end &&
      endTick > requestedLoop.start;
    if (!canReachOnFirstPass && !intersectsLoop) return;

    const track = tracks.get(note.trackId);
    if (track === undefined || isPercussionModelTrack(track)) return;

    const resolved = resolvePitch(project.space, note.pitch);
    if (!resolved.ok) return;

    const noteStartSeconds = tickToSeconds(project, note.start);
    const noteEndSeconds = tickToSeconds(project, endTick);
    const audioEnd = makeAudioSeconds(
      audioStartedAt + noteEndSeconds - startSeconds,
    );
    if (!audioEnd.ok) return;

    plan.push(
      Object.freeze({
        note,
        frequencyHz: resolved.value.frequencyHz,
        startSeconds: noteStartSeconds,
        endSeconds: noteEndSeconds,
        order,
      }),
    );
    if (latestEnd === null || audioEnd.value > latestEnd) {
      latestEnd = audioEnd.value;
    }
  });

  if (loop === null && latestEnd === null) return null;
  if (loop !== null && project.notes.length === 0) return null;
  let endTime: AudioSeconds;
  if (loop === null) {
    if (latestEnd === null) return null;
    endTime = latestEnd;
  } else {
    const loopEndTime = makeAudioSeconds(Number.MAX_SAFE_INTEGER);
    if (!loopEndTime.ok) return null;
    endTime = loopEndTime.value;
  }

  return Object.freeze({
    status: 'playing',
    runId,
    startTick,
    audioStartedAt,
    startSeconds,
    project,
    plan: Object.freeze(
      plan.sort((left, right) => left.startSeconds - right.startSeconds),
    ),
    transportEnd: endTime,
    loop,
  });
}

export function playbackTick(
  state: TransportState,
  now: AudioSeconds,
): number | null {
  if (state.status === 'stopped') return null;

  const elapsed = now - state.audioStartedAt + state.startSeconds;
  const loop = state.loop;
  if (loop === null || elapsed < loop.endSeconds)
    return Math.max(
      state.startTick,
      secondsToTick(state.project, Math.max(0, elapsed)),
    );

  const duration = loop.endSeconds - loop.startSeconds;
  const pass = 1 + Math.floor((elapsed - loop.endSeconds) / duration);
  const audioOrigin = passAudioStart(state, pass);
  const chartSeconds = loop.startSeconds + (now - audioOrigin);
  return Math.max(loop.startTick, secondsToTick(state.project, chartSeconds));
}

function noteVoice(
  state: PlayingState,
  entry: PlaybackPlanEntry,
  pass: number,
  startsAt: number,
  endsAt: number,
): PendingVoice | null {
  const id = voiceId(state.runId, entry.note.id, pass);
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
    }),
  });
}

export function planWindow(
  state: PlayingState,
  range: AudioTimeRange,
  options: PlaybackOptions,
): readonly VoicePlan[] {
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
        0,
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
          0,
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
          segment.pass === 0 &&
          range.initial &&
          options.includeSustainedAtStart &&
          entry.note.start < state.startTick &&
          state.startTick < entry.note.start + entry.note.duration;
        if (segment.pass > 0 && entry.note.start < loop.startTick) continue;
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
      secondsToTick(state.project, Math.max(0, segment.chartFrom)) - 1,
    );
    const toTick = secondsToTick(state.project, segment.chartTo) + 1;
    for (const line of timeGridLines(state.project, fromTick, toTick)) {
      const chartSeconds = tickToSeconds(state.project, line.tick as Tick);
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

export function transportEndsAt(state: PlayingState): AudioSeconds {
  return state.transportEnd;
}

export function sustainedVoiceIds(
  state: PlayingState,
  trackIds: ReadonlySet<TrackId>,
  from: AudioSeconds,
  to: AudioSeconds,
): readonly VoiceId[] {
  const ids: VoiceId[] = [];
  for (const segment of playbackSegments(state, { from, to, initial: false })) {
    for (const entry of state.plan) {
      if (!trackIds.has(entry.note.trackId)) continue;
      if (
        segment.pass > 0 &&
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
      const startAt =
        segment.audioOrigin + (effectiveStart - segment.chartOrigin);
      const endAt = segment.audioOrigin + (effectiveEnd - segment.chartOrigin);
      if (startAt >= segment.to || endAt <= segment.from) continue;
      const id = voiceId(state.runId, entry.note.id, segment.pass);
      if (id.ok) ids.push(id.value);
    }
  }
  return Object.freeze(ids);
}
