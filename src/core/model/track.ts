import { sameOklchColor } from './color';
import type { OklchColor, Track } from './types';

import type { TrackView } from './types';

export const GM_PERCUSSION_CHANNEL = 9;

export const DEFAULT_TRACK_VIEW: TrackView = Object.freeze({
  visible: true,
  locked: true,
  muted: false,
  soloed: false,
});

export function isPercussionTrack(track: Track): boolean {
  return track.midiChannel === GM_PERCUSSION_CHANNEL;
}

export function nextTrackColor(
  tracks: readonly Pick<Track, 'color'>[],
  palette: readonly [OklchColor, ...OklchColor[]],
): OklchColor {
  let selected = palette[0];
  let selectedCount = Number.POSITIVE_INFINITY;
  for (const color of palette) {
    const count = tracks.filter((track) =>
      sameOklchColor(track.color, color),
    ).length;
    if (count < selectedCount) {
      selected = color;
      selectedCount = count;
    }
  }
  return selected;
}
