import type { TimelineLane } from '../application/editor';

export const AREA_LABELS = Object.freeze({
  trackPanel: 'トラック一覧',
  tonnetz: 'トネッツ図',
  keyboard: '鍵盤',
  velocity: 'ベロシティレーン',
});

export const TIMELINE_LANE_LABELS: Readonly<Record<TimelineLane, string>> =
  Object.freeze({
    tempo: 'テンポ',
    meter: '拍子',
    scale: '調',
  });
