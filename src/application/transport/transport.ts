import {
  isPercussionTrack as isPercussionModelTrack,
  makeAudioSeconds,
  makeVoiceId,
  type AudioSeconds,
  type Note,
  type Project,
  type RunId,
  type Tick,
  type TrackId,
  type VoiceId,
  type Track,
} from '../../core/model';
import { resolvePitch } from '../../core/pitch';
import { secondsToTick, tickToSeconds } from '../../core/timeline';
import type { VoicePlan } from '../../ports';
import type {
  AudioTimeRange,
  PlaybackOptions,
  PlaybackPlanEntry,
  PlayingState,
  TransportState,
} from './types';

type PendingVoice = Readonly<{ plan: VoicePlan; order: number }>;

function voiceId(
  runId: RunId,
  note: Note['id'],
): ReturnType<typeof makeVoiceId> {
  return makeVoiceId(`${runId.length}:${runId}${note.length}:${note}`);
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

export function startTransport(
  project: Project,
  startTick: Tick,
  runId: RunId,
  audioStartedAt: AudioSeconds,
): PlayingState | null {
  const tracks = new Map<string, Track>(
    project.tracks.map((track) => [track.id, track]),
  );
  const startSeconds = tickToSeconds(project, startTick);
  const plan: PlaybackPlanEntry[] = [];
  let latestEnd: AudioSeconds | null = null;

  project.notes.forEach((note, order) => {
    const endTick = note.start + note.duration;
    if (endTick <= startTick) return;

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

  if (latestEnd === null) return null;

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
    transportEnd: latestEnd,
  });
}

export function playbackTick(
  state: TransportState,
  now: AudioSeconds,
): number | null {
  if (state.status === 'stopped') return null;

  const chartSeconds =
    now - state.audioStartedAt + tickToSeconds(state.project, state.startTick);
  return Math.max(
    state.startTick,
    secondsToTick(state.project, Math.max(0, chartSeconds)),
  );
}

export function planWindow(
  state: PlayingState,
  range: AudioTimeRange,
  options: PlaybackOptions,
): readonly VoicePlan[] {
  const candidates: PendingVoice[] = [];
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
    const id = voiceId(state.runId, entry.note.id);
    const startsAt = makeAudioSeconds(
      state.audioStartedAt + entry.startSeconds - state.startSeconds,
    );
    const endsAt = makeAudioSeconds(
      state.audioStartedAt + entry.endSeconds - state.startSeconds,
    );
    if (!id.ok || !startsAt.ok || !endsAt.ok) continue;

    candidates.push({
      order: entry.order,
      plan: Object.freeze({
        voiceId: id.value,
        frequencyHz: entry.frequencyHz,
        velocity: entry.note.velocity,
        startsAt: startsAt.value,
        endsAt: endsAt.value,
      }),
    });
  }

  if (range.initial && options.includeSustainedAtStart) {
    for (const entry of state.plan) {
      if (
        entry.note.start >= state.startTick ||
        state.startTick >= entry.note.start + entry.note.duration ||
        !options.audibleTrackIds.has(entry.note.trackId)
      ) {
        continue;
      }

      const id = voiceId(state.runId, entry.note.id);
      const endsAt = makeAudioSeconds(
        state.audioStartedAt + entry.endSeconds - state.startSeconds,
      );
      if (!id.ok || !endsAt.ok) continue;
      candidates.push({
        order: entry.order,
        plan: Object.freeze({
          voiceId: id.value,
          frequencyHz: entry.frequencyHz,
          velocity: entry.note.velocity,
          startsAt: state.audioStartedAt,
          endsAt: endsAt.value,
        }),
      });
    }
  }

  candidates.sort(
    (left, right) =>
      left.plan.startsAt - right.plan.startsAt || left.order - right.order,
  );
  return Object.freeze(candidates.map(({ plan }) => plan));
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
  for (const entry of state.plan) {
    if (!trackIds.has(entry.note.trackId)) continue;
    const startsAt =
      entry.note.start < state.startTick
        ? state.audioStartedAt
        : state.audioStartedAt + entry.startSeconds - state.startSeconds;
    const endsAt = state.audioStartedAt + entry.endSeconds - state.startSeconds;
    if (startsAt >= to || endsAt <= from) continue;
    const id = voiceId(state.runId, entry.note.id);
    if (id.ok) ids.push(id.value);
  }
  return Object.freeze(ids);
}
