import { describe, expect, test } from 'vitest';
import { createRuntime, dispatch, noteFor } from '../fixtures/c12-runtime';
import {
  createDefaultProject,
  DEFAULT_TONNETZ_DEFORMATION,
  DEFAULT_TONNETZ_SHAPE,
  DEFAULT_TONNETZ_SHAPE_PRESETS,
} from '../../src/composition/defaults';
import { resolveTonnetzShape } from '../../src/core/geometry';
import type { TonnetzShape } from '../../src/core/geometry';
import { deepFreeze } from '../fixtures/project';
import { FakeConfigStorage, flushConfigWrites } from '../fixtures/settings';
import { SPELLED_ORTHOGONAL_SHAPE } from '../fixtures/tonnetz-shapes';

describe('C12 Tonnetz shape runtime', () => {
  test.each([
    ['orthogonal', [3, 4, 7]],
    ['triangular', [7, 4, 3]],
    ['wicki-hayden', [2, 7, 5]],
    ['wicki-hayden-vertical', [2, 7, 5]],
    ['janko', [2, 1, 1]],
  ] as const)(
    '%s draws its edges and aligns nodes with keyboard rows',
    (id, intervals) => {
      const editor = createRuntime();
      const preset = DEFAULT_TONNETZ_SHAPE_PRESETS[id];
      dispatch(
        editor,
        deepFreeze({
          type: 'update-tonnetz-shape',
          patch: preset,
        }),
      );
      const [firstAxis, secondAxis] = preset.axes;
      dispatch(
        editor,
        deepFreeze({
          type: 'update-tonnetz-shape',
          patch: {
            axes: [
              {
                ...firstAxis,
                horizontalPosition:
                  firstAxis.horizontalPosition === 0
                    ? 0
                    : -firstAxis.horizontalPosition,
              },
              {
                ...secondAxis,
                horizontalPosition:
                  secondAxis.horizontalPosition === 0
                    ? 0
                    : -secondAxis.horizontalPosition,
              },
            ],
          },
        }),
      );
      const scene = editor.getSnapshot().scene;
      expect(scene.tonnetz.nodes.length).toBeGreaterThan(0);
      let alignedNodes = 0;
      for (const node of scene.tonnetz.nodes) {
        const key = scene.keyboard.keys.find(({ step }) => step === node.step);
        const row = scene.pitchRows.find(({ step }) => step === node.step);
        if (key !== undefined && row !== undefined) {
          expect(node.center.y).toBeCloseTo(key.centerY, 8);
          expect(node.center.y).toBeCloseTo(row.y, 8);
          alignedNodes += 1;
        }
      }
      expect(alignedNodes).toBeGreaterThan(0);
      expect(new Set(scene.tonnetz.edges.map(({ kind }) => kind))).toEqual(
        new Set([0, 1, 2]),
      );
      for (const edge of scene.tonnetz.edges) {
        if (edge.fromStep !== null && edge.toStep !== null)
          expect(edge.toStep - edge.fromStep).toBe(intervals.at(edge.kind));
      }
      editor.dispose();
    },
  );

  test('keeps visible nodes complete with a large finite horizontal length', () => {
    const editor = createRuntime();
    dispatch(
      editor,
      deepFreeze({
        type: 'update-tonnetz-shape',
        patch: SPELLED_ORTHOGONAL_SHAPE,
      }),
    );
    const before = editor.getSnapshot().scene.tonnetz.nodes;
    expect(before.length).toBeGreaterThan(0);
    const shape: TonnetzShape = {
      axes: [
        {
          interval: { two: 5, three: -3 },
          horizontalPosition: 3754,
          drawEdge: true,
        },
        {
          interval: { two: -6, three: 4 },
          horizontalPosition: 4997,
          drawEdge: true,
        },
      ],
      extraEdges: SPELLED_ORTHOGONAL_SHAPE.extraEdges,
    };
    dispatch(
      editor,
      deepFreeze({ type: 'update-tonnetz-shape', patch: shape }),
    );
    const scene = editor.getSnapshot().scene;
    const after = scene.tonnetz.nodes;
    expect(after.length).toBe(before.length);
    const visibleSteps = [...new Set(before.map(({ step }) => step))].sort(
      (left, right) => left - right,
    );
    expect(
      [...new Set(after.map(({ step }) => step))].sort((a, b) => a - b),
    ).toEqual(visibleSteps);
    for (const step of visibleSteps) {
      const oldNodes = before
        .filter((node) => node.step === step)
        .sort((left, right) => left.center.x - right.center.x);
      const newNodes = after
        .filter((node) => node.step === step)
        .sort((left, right) => left.center.x - right.center.x);
      expect(newNodes).toHaveLength(oldNodes.length);
      for (const [index, oldNode] of oldNodes.entries()) {
        expect(newNodes[index]!.center.x).toBeCloseTo(oldNode.center.x, 8);
        expect(newNodes[index]!.center.y).toBeCloseTo(oldNode.center.y, 8);
      }
    }
    expect(
      new Set(after.map(({ pitch }) => `${pitch.two},${pitch.three}`)).size,
    ).toBe(after.length);
    expect(
      after.every(
        ({ center }) => Number.isFinite(center.x) && Number.isFinite(center.y),
      ),
    ).toBe(true);
    editor.dispose();
  });

  test('uses the new projection for keyboard input and preserves the projection captured at gesture start', () => {
    const editor = createRuntime();
    const key = editor
      .getSnapshot()
      .scene.keyboard.keys.find(({ step }) => step === 4)!;
    const point = deepFreeze({
      x: key.rect.x + key.rect.width / 2,
      y: key.centerY,
    });
    dispatch(editor, {
      type: 'pointer-down',
      area: 'keyboard',
      pointerId: 1,
      point,
    });
    dispatch(editor, {
      type: 'pointer-move',
      pointerId: 1,
      point: { ...point, x: point.x + 40 },
    });
    dispatch(editor, {
      type: 'update-tonnetz-shape',
      patch: DEFAULT_TONNETZ_SHAPE_PRESETS.janko,
    });
    dispatch(editor, {
      type: 'pointer-move',
      pointerId: 1,
      point: { ...point, x: point.x + 60 },
    });
    dispatch(editor, {
      type: 'pointer-up',
      pointerId: 1,
      point: { ...point, x: point.x + 60 },
    });
    const first = editor.getSnapshot().editor.project.notes[0]!;
    expect(first.pitch).toEqual({ two: 13, three: -8 });
    dispatch(editor, {
      type: 'pointer-down',
      area: 'keyboard',
      pointerId: 2,
      point,
    });
    dispatch(editor, {
      type: 'pointer-move',
      pointerId: 2,
      point: { ...point, x: point.x + 40 },
    });
    dispatch(editor, {
      type: 'pointer-up',
      pointerId: 2,
      point: { ...point, x: point.x + 40 },
    });
    const notes = editor.getSnapshot().editor.project.notes;
    expect(notes[0]).toBe(first);
    expect(notes[1]?.pitch).toEqual({ two: -6, three: 4 });
    dispatch(editor, { type: 'shortcut', command: 'undo' });
    expect(editor.getSnapshot().editor.project.notes).toEqual([first]);
    expect(editor.getSnapshot().tonnetzShape).toEqual(
      DEFAULT_TONNETZ_SHAPE_PRESETS.janko,
    );
    editor.dispose();
  });

  test('updates geometry and persists shape without modifying the project, history or adjacent settings', async () => {
    const project = deepFreeze(createDefaultProject());
    const storage = new FakeConfigStorage();
    const editor = createRuntime({ project }, undefined, { config: storage });
    const before = editor.getSnapshot();
    dispatch(
      editor,
      deepFreeze({
        type: 'update-tonnetz-shape',
        patch: DEFAULT_TONNETZ_SHAPE_PRESETS.janko,
      }),
    );
    const after = editor.getSnapshot();
    expect(after.tonnetzShape).toEqual(DEFAULT_TONNETZ_SHAPE_PRESETS.janko);
    expect(after.scene.geometry.tonnetz?.projection).not.toEqual(
      before.scene.geometry.tonnetz?.projection,
    );
    expect(after.editor).toBe(before.editor);
    expect(after.dirty).toBe(false);
    expect(after.keymap).toBe(before.keymap);
    expect(after.mouse).toBe(before.mouse);
    expect(after.layoutPreferences).toBe(before.layoutPreferences);
    await flushConfigWrites();
    expect(storage.writes.at(-1)).toMatchObject({
      tonnetzShape: after.tonnetzShape,
    });
    editor.dispose();
  });

  test('updates and saves deformation without changing shape, project or history', async () => {
    const storage = new FakeConfigStorage();
    const editor = createRuntime(undefined, undefined, { config: storage });
    const before = editor.getSnapshot();
    dispatch(
      editor,
      deepFreeze({
        type: 'update-tonnetz-deformation',
        patch: { mirrored: true, stretch: 2, shear: 1 },
      }),
    );
    const after = editor.getSnapshot();
    expect(after.tonnetzDeformation).toEqual({
      mirrored: true,
      stretch: 2,
      shear: 1,
    });
    expect(after.tonnetzShape).toBe(before.tonnetzShape);
    expect(after.scene.geometry.tonnetz?.projection).not.toEqual(
      before.scene.geometry.tonnetz?.projection,
    );
    expect(after.editor).toBe(before.editor);
    expect(after.dirty).toBe(false);
    expect(after.editor.history).toBe(before.editor.history);
    await flushConfigWrites();
    expect(storage.writes.at(-1)).toMatchObject({
      tonnetzShape: before.tonnetzShape,
      tonnetzDeformation: after.tonnetzDeformation,
    });

    dispatch(
      editor,
      deepFreeze({
        type: 'update-tonnetz-deformation',
        patch: { stretch: 0 },
      }),
    );
    const rejected = editor.getSnapshot();
    expect(rejected.tonnetzDeformation).toBe(after.tonnetzDeformation);
    expect(rejected.notices.at(-1)?.message).toBe(
      'トネッツ図の変形の設定が無効です。',
    );
    editor.dispose();
  });

  test('updates and saves node display size independently from shape', async () => {
    const storage = new FakeConfigStorage();
    const editor = createRuntime(undefined, undefined, { config: storage });
    const before = editor.getSnapshot();
    const beforeNode = before.scene.tonnetz.nodes.find(
      ({ pitch }) => pitch.two === 0 && pitch.three === 0,
    );
    if (beforeNode === undefined) throw new Error('origin node is not visible');

    dispatch(
      editor,
      deepFreeze({
        type: 'update-tonnetz-display',
        patch: { nodeSize: 1.4 },
      }),
    );

    const after = editor.getSnapshot();
    const afterNode = after.scene.tonnetz.nodes.find(
      ({ pitch }) => pitch.two === 0 && pitch.three === 0,
    );
    expect(after.tonnetzDisplay).toEqual({
      ...before.tonnetzDisplay,
      nodeSize: 1.4,
    });
    expect(after.tonnetzShape).toBe(before.tonnetzShape);
    expect(after.scene.tonnetz.nodes).not.toBe(before.scene.tonnetz.nodes);
    expect(afterNode?.radius).toBeCloseTo(beforeNode.radius * 2, 10);
    expect(after.editor).toBe(before.editor);
    expect(after.dirty).toBe(false);
    await flushConfigWrites();
    expect(storage.writes.at(-1)).toMatchObject({
      tonnetzDisplay: { nodeSize: 1.4, pitchClassGlow: true },
      tonnetzShape: before.tonnetzShape,
    });
    editor.dispose();
  });

  test('rejects a degenerate deformation and does not save it', async () => {
    const storage = new FakeConfigStorage();
    const editor = createRuntime(undefined, undefined, { config: storage });
    const before = editor.getSnapshot();
    dispatch(
      editor,
      deepFreeze({
        type: 'update-tonnetz-deformation',
        patch: { shear: 1e12 },
      }),
    );
    const after = editor.getSnapshot();
    expect(after.tonnetzDeformation).toBe(before.tonnetzDeformation);
    expect(after.notices.at(-1)?.message).toBe(
      'トネッツ図の変形の設定が無効です。',
    );
    await flushConfigWrites();
    expect(storage.writes).toEqual([]);
    editor.dispose();
  });

  test('hides the Tonnetz when the current tuning cannot resolve its shape', () => {
    const base = createDefaultProject();
    const project = deepFreeze({
      ...base,
      space: {
        tuning: {
          ...base.space.tuning,
          generatorSteps: [41, 67] as const,
        },
      },
    });
    expect(
      resolveTonnetzShape(
        project.space,
        DEFAULT_TONNETZ_SHAPE,
        DEFAULT_TONNETZ_DEFORMATION,
      ).ok,
    ).toBe(false);
    const editor = createRuntime({ project });
    const { scene } = editor.getSnapshot();
    const { nodes, edges } = scene.tonnetz;
    expect(nodes).toEqual([]);
    expect(edges).toEqual([]);
    expect(scene.keyboard.keys.length).toBeGreaterThan(0);
    expect(scene.pitchRows.length).toBeGreaterThan(0);
    expect(scene.geometry.tonnetz).toBeNull();
    editor.dispose();
  });

  test('keeps the gesture-start projection when deformation changes mid-gesture', () => {
    const editor = createRuntime();
    const key = editor
      .getSnapshot()
      .scene.keyboard.keys.find(({ step }) => step === 4)!;
    const point = deepFreeze({
      x: key.rect.x + key.rect.width / 2,
      y: key.centerY,
    });
    dispatch(editor, {
      type: 'pointer-down',
      area: 'keyboard',
      pointerId: 1,
      point,
    });
    dispatch(editor, {
      type: 'pointer-move',
      pointerId: 1,
      point: { ...point, x: point.x + 40 },
    });
    dispatch(
      editor,
      deepFreeze({
        type: 'update-tonnetz-deformation',
        patch: { mirrored: true, stretch: 2, shear: 1 },
      }),
    );
    dispatch(editor, {
      type: 'pointer-move',
      pointerId: 1,
      point: { ...point, x: point.x + 60 },
    });
    dispatch(editor, {
      type: 'pointer-up',
      pointerId: 1,
      point: { ...point, x: point.x + 60 },
    });
    expect(editor.getSnapshot().editor.project.notes[0]?.pitch).toEqual({
      two: 13,
      three: -8,
    });
    editor.dispose();
  });

  test('rejects degenerate shape updates with a notice and keeps the saved shape', () => {
    const editor = createRuntime();
    const before = editor.getSnapshot();
    const degenerate: TonnetzShape = {
      axes: [
        {
          interval: { two: 1, three: 0 },
          horizontalPosition: 12,
          drawEdge: true,
        },
        {
          interval: { two: 0, three: 1 },
          horizontalPosition: 19,
          drawEdge: true,
        },
      ],
      extraEdges: [],
    };
    dispatch(
      editor,
      deepFreeze({ type: 'update-tonnetz-shape', patch: degenerate }),
    );
    const after = editor.getSnapshot();
    expect(after.tonnetzShape).toBe(before.tonnetzShape);
    expect(after.notices.at(-1)?.message).toBe(
      'トネッツ図の形の設定が無効です。',
    );
    editor.dispose();
  });

  test('keeps saved coordinates and Undo history unchanged and shrinks dense nodes and labels', () => {
    const base = createDefaultProject();
    const project = deepFreeze({
      ...base,
      notes: [noteFor(base, 'existing', { two: -6, three: 4 })],
    });
    const editor = createRuntime({ project });
    const before = editor.getSnapshot();
    dispatch(
      editor,
      deepFreeze({
        type: 'update-tonnetz-shape',
        patch: DEFAULT_TONNETZ_SHAPE_PRESETS.janko,
      }),
    );
    const after = editor.getSnapshot();
    expect(after.editor.project.notes[0]?.pitch).toEqual({ two: -6, three: 4 });
    expect(after.editor.history).toBe(before.editor.history);
    expect(after.scene.tonnetz.nodes.length).toBeGreaterThan(0);
    expect(after.scene.tonnetz.nodes[0]!.radius).toBeCloseTo(
      before.scene.tonnetz.nodes[0]!.radius * 0.4,
      10,
    );
    expect(after.scene.tonnetz.metrics.labelFontSize).toBeCloseTo(
      before.scene.tonnetz.metrics.labelFontSize * 0.4,
      10,
    );
    expect(after.scene.tonnetz.nodes.every((node) => node.label === null)).toBe(
      true,
    );
    editor.dispose();
  });
});
