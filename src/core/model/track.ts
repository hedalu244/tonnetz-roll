import type { Track } from './types';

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
