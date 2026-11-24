import { describe, expect, test } from 'vitest';
import { createRuntime, dispatch, noteFor } from '../fixtures/c12-runtime';
import { createDefaultProject } from '../../src/composition/defaults';
import { deepFreeze } from '../fixtures/project';
import { FakeConfigStorage, flushConfigWrites } from '../fixtures/settings';

describe('C12 Tonnetz shape runtime', () => {
  test.each([
    ['orthogonal', [3, 4, 7]],
    ['triangular', [7, 4, 3]],
    ['wicki-hayden', [2, 7, 5]],
    ['janko', [2, 1, -1]],
  ] as const)(
    'draws %s edges and aligns every node with its keyboard row after shear',
    (preset, intervals) => {
      const editor = createRuntime();
      dispatch(
        editor,
        deepFreeze({
          type: 'update-tonnetz-shape',
          patch: { preset, shear: 0.75, mirrored: true },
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
          expect(edge.toStep - edge.fromStep).toBe(intervals[edge.kind]);
      }
      editor.dispose();
    },
  );
  test('keeps visible nodes complete with large finite shear', () => {
    const editor = createRuntime();
    const before = editor.getSnapshot().scene.tonnetz.nodes;
    dispatch(
      editor,
      deepFreeze({ type: 'update-tonnetz-shape', patch: { shear: 1000 } }),
    );
    const after = editor.getSnapshot().scene.tonnetz.nodes;
    expect(after.length).toBeGreaterThan(0);
    expect(new Set(after.map(({ step }) => step))).toEqual(
      new Set(before.map(({ step }) => step)),
    );
    expect(
      new Set(after.map(({ pitch }) => `${pitch.two},${pitch.three}`)).size,
    ).toBe(after.length);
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
      patch: { preset: 'janko' },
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
    expect(first.pitch).toEqual({ two: -6, three: 4 });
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
    expect(editor.getSnapshot().tonnetzShape.preset).toBe('janko');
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
        patch: { preset: 'janko', shear: 0.5, mirrored: true },
      }),
    );
    const after = editor.getSnapshot();
    expect(after.tonnetzShape).toEqual({
      preset: 'janko',
      shear: 0.5,
      mirrored: true,
    });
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
      deepFreeze({ type: 'update-tonnetz-shape', patch: { preset: 'janko' } }),
    );
    const after = editor.getSnapshot();
    expect(after.editor.project.notes[0]?.pitch).toEqual({ two: -6, three: 4 });
    expect(after.editor.history).toBe(before.editor.history);
    expect(after.scene.tonnetz.nodes.length).toBeGreaterThan(0);
    expect(after.scene.tonnetz.nodes[0]!.radius).toBeCloseTo(
      before.scene.tonnetz.nodes[0]!.radius * 0.8,
      10,
    );
    expect(after.scene.tonnetz.metrics.labelFontSize).toBeCloseTo(
      before.scene.tonnetz.metrics.labelFontSize * 0.8,
      10,
    );
    expect(after.scene.tonnetz.nodes.every((node) => node.label === null)).toBe(
      true,
    );
    editor.dispose();
  });
});
