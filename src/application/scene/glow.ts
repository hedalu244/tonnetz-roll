import type { MidiNote, Note } from '../../core/model';
import type {
  PitchBand,
  SceneGlow,
  SceneInput,
  SceneNoteRect,
  SceneTint,
  TonnetzNode,
} from './types';
import type { SceneStyleResolver } from './style-resolver';
import { pitchClass, midiForPitch, noteColor } from './scene-common';
import { reuseItemReferences } from './scene-value';

function sameGlow(left: SceneGlow | null, right: SceneGlow | null): boolean {
  return (
    left === right ||
    (left !== null &&
      right !== null &&
      left.level === right.level &&
      left.style === right.style)
  );
}

function sameTint(left: SceneTint | null, right: SceneTint | null): boolean {
  return (
    left === right ||
    (left !== null && right !== null && left.style === right.style)
  );
}

export function samePitchBands(
  left: readonly PitchBand[],
  right: readonly PitchBand[],
): boolean {
  return (
    left.length === right.length &&
    left.every((band, index) => {
      const candidate = right[index];
      return (
        candidate !== undefined &&
        band.midi === candidate.midi &&
        band.y === candidate.y &&
        band.height === candidate.height &&
        sameGlow(band.glow, candidate.glow) &&
        sameTint(band.previewGlow, candidate.previewGlow)
      );
    })
  );
}

type DecoratedTonnetzNodesInput = Readonly<{
  baseNodes: readonly TonnetzNode[];
  active: ReturnType<typeof makeActiveSceneState>;
  previewGlow: ReturnType<typeof makePreviewGlow>;
}>;

export function createNodeDecoration(): (
  input: DecoratedTonnetzNodesInput,
) => readonly TonnetzNode[] {
  const decoratedBySource = new WeakMap<TonnetzNode, TonnetzNode>();
  let previousNodes: readonly TonnetzNode[] | null = null;
  return (input) => {
    const candidate = input.baseNodes.map((node) => {
      const previous = decoratedBySource.get(node) ?? node;
      const glow = input.active.glowByMidi.get(node.midi) ?? null;
      const previewTint = input.previewGlow.byMidi.get(node.midi) ?? null;
      const pitchClassGlow = input.active.glowByPitchClass.get(
        pitchClass(node.midi),
      );
      const subGlow =
        pitchClassGlow === undefined
          ? null
          : Object.freeze({ style: pitchClassGlow.style });
      const previewSubGlow =
        input.previewGlow.byPitchClass.get(pitchClass(node.midi)) ?? null;
      if (
        sameGlow(previous.glow, glow) &&
        sameTint(previous.previewGlow, previewTint) &&
        sameTint(previous.subGlow, subGlow) &&
        sameTint(previous.previewSubGlow, previewSubGlow)
      ) {
        decoratedBySource.set(node, previous);
        return previous;
      }
      const decorated = Object.freeze({
        ...previous,
        glow,
        previewGlow: previewTint,
        subGlow,
        previewSubGlow,
      });
      decoratedBySource.set(node, decorated);
      return decorated;
    });
    const nodes = reuseItemReferences(previousNodes, candidate);
    previousNodes = nodes;
    return nodes;
  };
}

type DecoratedSceneNotesInput = Readonly<{
  baseNotes: readonly SceneNoteRect[];
  activeIds: ReadonlySet<Note['id']>;
  displayHead: number;
}>;

export function createNoteDecoration(): (
  input: DecoratedSceneNotesInput,
) => readonly SceneNoteRect[] {
  const decoratedBySource = new WeakMap<SceneNoteRect, SceneNoteRect>();
  let previousNotes: readonly SceneNoteRect[] | null = null;
  return (input) => {
    const candidate = input.baseNotes.map((note) => {
      const previous = decoratedBySource.get(note) ?? note;
      const active = input.activeIds.has(note.id);
      let outline = note.colorSegments[0]?.style.outline ?? note.outline;
      if (active) {
        const displaySegment = note.colorSegments.find(
          ({ from, to }) => from <= input.displayHead && input.displayHead < to,
        );
        outline = displaySegment?.style.outline ?? outline;
      }
      if (previous.active === active && previous.outline === outline) {
        decoratedBySource.set(note, previous);
        return previous;
      }
      const decorated = Object.freeze({ ...previous, active, outline });
      decoratedBySource.set(note, decorated);
      return decorated;
    });
    const notes = reuseItemReferences(previousNotes, candidate);
    previousNotes = notes;
    return notes;
  };
}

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
          trackColor: noteColor(input.project, note.trackId),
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
        trackColor: noteColor(input.project, preview.trackId),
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
