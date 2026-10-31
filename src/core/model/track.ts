import type { Track } from './types';

export const GM_PERCUSSION_CHANNEL = 9;

export function isPercussionTrack(track: Track): boolean {
  return track.midiChannel === GM_PERCUSSION_CHANNEL;
}
