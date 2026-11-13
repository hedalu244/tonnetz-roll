import type { MidiNote, Note } from '../../core/model';
import type { SceneGlow, SceneTint, SceneInput } from './types';
import type { SceneStyleResolver } from './style-resolver';
import { pitchClass, midiForPitch, noteColor } from './scene-common';

export function makeActiveSceneState(
  input: SceneInput,
  activeNotes: readonly Note[],
  inScale: ReadonlySet<number>,
  styles: SceneStyleResolver,
): Readonly<{
  glowByMidi: Map<MidiNote, SceneGlow>;
  glowByPitchClass: Map<number, SceneGlow>;
}> {
  const glowByMidi = new Map<MidiNote, SceneGlow>();
  const glowByPitchClass = new Map<number, SceneGlow>();
  const selectedIds = new Set(input.session.selection);
  for (const note of activeNotes) {
    const value = midiForPitch(
      input.project.space,
      note.pitch,
      input.midiReference,
    );
    if (value !== null) {
      const noteInScale = inScale.has(pitchClass(value));
      const velocity = input.velocityPreview.get(note.id) ?? note.velocity;
      const level = selectedIds.has(note.id) ? 'selected' : 'active';
      const glow = Object.freeze({
        level,
        style: styles.glow({
          pitchClass: pitchClass(value),
          inScale: noteInScale,
          trackColor: noteColor(input.project, note.trackId, input.appearance),
          velocity,
          level,
        }),
      }) satisfies SceneGlow;
      keepStrongerGlow(glowByMidi, value, glow);
      keepStrongerGlow(glowByPitchClass, pitchClass(value), glow);
    }
  }
  return Object.freeze({ glowByMidi, glowByPitchClass });
}

function keepStrongerGlow<Key>(
  glows: Map<Key, SceneGlow>,
  key: Key,
  glow: SceneGlow,
): void {
  const previous = glows.get(key);
  if (
    previous === undefined ||
    glowPriority(glow.level) >= glowPriority(previous.level)
  ) {
    glows.set(key, glow);
  }
}

function glowPriority(level: SceneGlow['level']): number {
  switch (level) {
    case 'active':
      return 1;
    case 'selected':
      return 2;
  }
}

export function makePreviewGlow(
  input: SceneInput,
  inScale: ReadonlySet<number>,
  styles: SceneStyleResolver,
): Readonly<{
  byMidi: ReadonlyMap<MidiNote, SceneTint>;
  byPitchClass: ReadonlyMap<number, SceneTint>;
}> {
  const byMidi = new Map<MidiNote, SceneTint>();
  const byPitchClass = new Map<number, SceneTint>();
  for (const preview of input.previews) {
    const midi = midiForPitch(
      input.project.space,
      preview.pitch,
      input.midiReference,
    );
    if (midi === null) continue;
    const tint = Object.freeze({
      style: styles.glow({
        pitchClass: pitchClass(midi),
        inScale: inScale.has(pitchClass(midi)),
        trackColor: noteColor(input.project, preview.trackId, input.appearance),
        velocity: preview.velocity,
        level: 'preview',
      }),
    });
    if (!byMidi.has(midi)) byMidi.set(midi, tint);
    const pc = pitchClass(midi);
    if (!byPitchClass.has(pc)) byPitchClass.set(pc, tint);
  }
  return Object.freeze({ byMidi, byPitchClass });
}
