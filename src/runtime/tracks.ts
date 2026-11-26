import {
  commitEdit,
  audibleTrackIds,
  trackViewOf,
} from '../application/editor';
import type { TrackView } from '../application/editor';
import type { EditorIntent } from '../application/interaction';
import type { ShortcutCommand, TrackPalette } from '../application/config';
import type { SoundOutput } from '../application/config';
import {
  makeTrackId,
  makeOklchColor,
  nextTrackColor,
  sameOklchColor,
  GM_PERCUSSION_CHANNEL,
  MIDI_CHANNEL_MAX,
  isPercussionTrack,
} from '../core/model';
import type { OklchColor, Track, TrackId } from '../core/model';
import type { EditorRuntimeContext } from './context';

type PlaybackTrackActions = Readonly<{
  updateAudibleTracks(
    previous: ReadonlySet<TrackId>,
    current: ReadonlySet<TrackId>,
  ): void;
  destination(): SoundOutput;
}>;

export function createTracks(
  context: EditorRuntimeContext,
  playback: PlaybackTrackActions,
  trackPalette: () => TrackPalette,
): Readonly<{
  trackOf(id: TrackId): Track | undefined;
  updateTrackViews(update: (views: Record<TrackId, TrackView>) => void): void;
  handleIntent(intent: EditorIntent): boolean;
  handleShortcut(command: ShortcutCommand): boolean;
}> {
  function trackOf(id: TrackId): Track | undefined {
    return context.state.editor.project.tracks.find((track) => track.id === id);
  }

  function commitTracks(
    tracks: readonly Track[],
    deletedIds: readonly TrackId[] = [],
    editTrackId?: TrackId,
  ): void {
    const result = commitEdit(
      context.state.editor,
      {
        type: 'set-tracks',
        tracks: Object.freeze([...tracks]),
        deletedIds: Object.freeze([...deletedIds]),
      },
      editTrackId === undefined ? {} : { editTrackId },
    );
    if (!result.ok) {
      context.addNotice(result.error.message);
      return;
    }
    context.state.editor = result.value;
  }

  function updateTrackViews(
    update: (views: Record<TrackId, TrackView>) => void,
  ): void {
    if (context.isGestureActive()) return;
    const previousAudible = audibleTrackIds(
      context.state.editor.project,
      context.state.editor.session,
      playback.destination(),
    );
    const views: Record<TrackId, TrackView> = {
      ...context.state.editor.session.trackViews,
    };
    update(views);
    context.updateSession({ trackViews: Object.freeze(views) });
    playback.updateAudibleTracks(
      previousAudible,
      audibleTrackIds(
        context.state.editor.project,
        context.state.editor.session,
        playback.destination(),
      ),
    );
  }

  function updateTrackView(
    trackId: TrackId,
    changes: Partial<TrackView>,
  ): void {
    const track = trackOf(trackId);
    if (track === undefined) return;
    if (isPercussionTrack(track)) {
      const changeKeys = Object.keys(changes);
      if (
        (playback.destination() !== 'midi-device' &&
          playback.destination() !== 'soundfont') ||
        changeKeys.length === 0 ||
        changeKeys.some((key) => key !== 'muted' && key !== 'soloed')
      )
        return;
    }
    const current = trackViewOf(context.state.editor.session, trackId);
    const next = {
      ...current,
      ...changes,
      ...(changes.locked === false ? { visible: true } : {}),
    };
    updateTrackViews((views) => {
      views[trackId] = Object.freeze(next);
    });
  }

  function addTrack(): void {
    if (context.isGestureActive()) return;
    let trackId: ReturnType<typeof makeTrackId>;
    try {
      trackId = makeTrackId(context.ports.nextTrackId());
    } catch {
      context.addNotice('トラックの ID を作成できませんでした。');
      return;
    }
    if (!trackId.ok) {
      context.addNotice(trackId.error.message);
      return;
    }
    if (trackOf(trackId.value) !== undefined) return;

    const names = new Set(
      context.state.editor.project.tracks.map(({ name }) => name),
    );
    let nameIndex = 1;
    while (names.has(`Track ${nameIndex}`)) nameIndex += 1;
    const channels = new Set(
      context.state.editor.project.tracks.map(({ midiChannel }) => midiChannel),
    );
    let channel = 0;
    while (
      channel <= MIDI_CHANNEL_MAX &&
      (channel === GM_PERCUSSION_CHANNEL || channels.has(channel))
    )
      channel += 1;
    if (channel > MIDI_CHANNEL_MAX) channel = 0;
    const track: Track = Object.freeze({
      id: trackId.value,
      name: `Track ${nameIndex}`,
      midiChannel: channel,
      color: nextTrackColor(
        context.state.editor.project.tracks,
        trackPalette(),
      ),
      passthrough: [],
    });
    const targetIndex = context.state.editor.project.tracks.findIndex(
      ({ id }) => id === context.state.editor.session.editTrackId,
    );
    const tracks = [...context.state.editor.project.tracks];
    tracks.splice(targetIndex + 1, 0, track);
    commitTracks(tracks, [], track.id);
  }

  function deleteTrack(trackId: TrackId): void {
    if (context.isGestureActive()) return;
    const trackIndex = context.state.editor.project.tracks.findIndex(
      (track) => track.id === trackId,
    );
    if (trackIndex < 0 || context.state.editor.project.tracks.length <= 1)
      return;
    const track = context.state.editor.project.tracks[trackIndex];
    if (track === undefined) return;
    const pitchedTracks = context.state.editor.project.tracks.filter(
      (item) => !isPercussionTrack(item),
    );
    if (!isPercussionTrack(track) && pitchedTracks.length <= 1) return;

    const tracks = context.state.editor.project.tracks.filter(
      (item) => item.id !== trackId,
    );
    let nextEditTrackId: TrackId | undefined;
    if (context.state.editor.session.editTrackId === trackId) {
      nextEditTrackId =
        tracks.slice(trackIndex).find((item) => !isPercussionTrack(item))?.id ??
        [...tracks.slice(0, trackIndex)]
          .reverse()
          .find((item) => !isPercussionTrack(item))?.id ??
        tracks[0]?.id;
    }
    if (
      nextEditTrackId === undefined &&
      context.state.editor.session.editTrackId === trackId
    )
      return;
    commitTracks(tracks, [trackId], nextEditTrackId);
  }

  function renameTrack(trackId: TrackId, name: string): void {
    if (context.isGestureActive()) return;
    const track = trackOf(trackId);
    const trimmed = name.trim();
    if (
      track === undefined ||
      isPercussionTrack(track) ||
      trimmed.length === 0 ||
      trimmed === track.name
    )
      return;
    commitTracks(
      context.state.editor.project.tracks.map((item) =>
        item.id === trackId ? Object.freeze({ ...item, name: trimmed }) : item,
      ),
    );
  }

  function moveTrack(trackId: TrackId, toIndex: number): void {
    if (context.isGestureActive() || !Number.isFinite(toIndex)) return;
    const fromIndex = context.state.editor.project.tracks.findIndex(
      (track) => track.id === trackId,
    );
    if (fromIndex < 0) return;
    const tracks = [...context.state.editor.project.tracks];
    const destination = Math.max(
      0,
      Math.min(tracks.length - 1, Math.trunc(toIndex)),
    );
    if (fromIndex === destination) return;
    const [track] = tracks.splice(fromIndex, 1);
    if (track === undefined) return;
    tracks.splice(destination, 0, track);
    commitTracks(tracks);
  }

  function setTrackChannel(trackId: TrackId, channel: number): void {
    if (context.isGestureActive()) return;
    const track = trackOf(trackId);
    if (
      track === undefined ||
      isPercussionTrack(track) ||
      !Number.isInteger(channel) ||
      channel < 0 ||
      channel > MIDI_CHANNEL_MAX ||
      channel === GM_PERCUSSION_CHANNEL ||
      channel === track.midiChannel
    )
      return;
    commitTracks(
      context.state.editor.project.tracks.map((item) =>
        item.id === trackId
          ? Object.freeze({ ...item, midiChannel: channel })
          : item,
      ),
    );
  }

  function setTrackColor(trackId: TrackId, color: OklchColor): void {
    if (context.isGestureActive()) return;
    const track = trackOf(trackId);
    if (track === undefined) return;
    const validated = makeOklchColor(color);
    if (!validated.ok) {
      context.addNotice('トラックの色が不正です。');
      return;
    }
    if (sameOklchColor(track.color, validated.value)) return;
    commitTracks(
      context.state.editor.project.tracks.map((item) =>
        item.id === trackId
          ? Object.freeze({ ...item, color: validated.value })
          : item,
      ),
    );
  }

  function setEditTrack(trackId: TrackId): void {
    const track = trackOf(trackId);
    if (
      track === undefined ||
      isPercussionTrack(track) ||
      context.isGestureActive()
    )
      return;
    context.updateSession({ editTrackId: trackId });
  }

  function cycleEditTrack(direction: -1 | 1): void {
    if (context.isGestureActive()) return;
    const tracks = context.state.editor.project.tracks.filter(
      (track) => !isPercussionTrack(track),
    );
    const index = tracks.findIndex(
      ({ id }) => id === context.state.editor.session.editTrackId,
    );
    const next =
      tracks[Math.max(0, Math.min(tracks.length - 1, index + direction))];
    if (next !== undefined) setEditTrack(next.id);
  }

  function setExclusiveSolo(trackId: TrackId): void {
    const target = trackOf(trackId);
    if (
      target === undefined ||
      (isPercussionTrack(target) &&
        playback.destination() !== 'midi-device' &&
        playback.destination() !== 'soundfont') ||
      context.isGestureActive()
    )
      return;
    const soloTracks = context.state.editor.project.tracks.filter(
      (track) =>
        playback.destination() === 'midi-device' ||
        playback.destination() === 'soundfont' ||
        !isPercussionTrack(track),
    );
    const targetView = trackViewOf(context.state.editor.session, trackId);
    const isOnlySolo =
      targetView.soloed &&
      soloTracks.every(
        ({ id }) =>
          id === trackId ||
          !trackViewOf(context.state.editor.session, id).soloed,
      );
    updateTrackViews((views) => {
      for (const track of soloTracks) {
        const current = trackViewOf(context.state.editor.session, track.id);
        views[track.id] = Object.freeze({
          ...current,
          soloed: !isOnlySolo && track.id === trackId,
        });
      }
    });
  }

  function showOnlyTrack(trackId: TrackId): void {
    const target = trackOf(trackId);
    if (
      target === undefined ||
      isPercussionTrack(target) ||
      context.isGestureActive()
    )
      return;
    updateTrackViews((views) => {
      for (const track of context.state.editor.project.tracks) {
        views[track.id] = Object.freeze({
          ...trackViewOf(context.state.editor.session, track.id),
          visible: track.id === trackId,
        });
      }
    });
    context.updateSession({ editTrackId: trackId });
  }

  function showAllTracks(): void {
    if (context.isGestureActive()) return;
    updateTrackViews((views) => {
      for (const track of context.state.editor.project.tracks) {
        views[track.id] = Object.freeze({
          ...trackViewOf(context.state.editor.session, track.id),
          visible: true,
        });
      }
    });
  }

  function handleIntent(intent: EditorIntent): boolean {
    switch (intent.type) {
      case 'set-edit-track':
        setEditTrack(intent.trackId);
        return true;
      case 'add-track':
        addTrack();
        return true;
      case 'delete-track':
        deleteTrack(intent.trackId);
        return true;
      case 'rename-track':
        renameTrack(intent.trackId, intent.name);
        return true;
      case 'move-track':
        moveTrack(intent.trackId, intent.toIndex);
        return true;
      case 'set-track-channel':
        setTrackChannel(intent.trackId, intent.channel);
        return true;
      case 'set-track-color':
        setTrackColor(intent.trackId, intent.color);
        return true;
      case 'set-track-view':
        updateTrackView(intent.trackId, intent.changes);
        return true;
      case 'set-track-solo-exclusive':
        setExclusiveSolo(intent.trackId);
        return true;
      case 'show-only-track':
        showOnlyTrack(intent.trackId);
        return true;
      case 'show-all-tracks':
        showAllTracks();
        return true;
      default:
        return false;
    }
  }

  function handleShortcut(command: ShortcutCommand): boolean {
    if (command === 'toggle-edit-track-mute') {
      const trackId = context.state.editor.session.editTrackId;
      updateTrackView(trackId, {
        muted: !trackViewOf(context.state.editor.session, trackId).muted,
      });
      return true;
    }
    if (command === 'toggle-edit-track-solo') {
      const trackId = context.state.editor.session.editTrackId;
      updateTrackView(trackId, {
        soloed: !trackViewOf(context.state.editor.session, trackId).soloed,
      });
      return true;
    }
    if (command === 'previous-edit-track' || command === 'next-edit-track') {
      cycleEditTrack(command === 'previous-edit-track' ? -1 : 1);
      return true;
    }
    return false;
  }

  return Object.freeze({
    trackOf,
    updateTrackViews,
    handleIntent,
    handleShortcut,
  });
}
