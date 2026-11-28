import { describe, expect, test } from 'vitest';
import type { Tick, TickDuration } from '../../src/core/model';
import { tickToX } from '../../src/core/geometry';
import {
  createDefaultProject,
  createDefaultSession,
} from '../../src/composition/defaults';
import { createRuntime, dispatch, noteFor } from '../fixtures/c12-runtime';
import { deepFreeze } from '../fixtures/project';

describe('C12 inserted-note playback navigation', () => {
  test.each(['drag-start', 'drag-end'] as const)(
    'seeks to the input start independently of the %s edit-head setting',
    async (headAfterInsert) => {
      const project = createDefaultProject();
      const existing = noteFor(
        project,
        'input-navigation-source',
        { two: 5, three: 0 },
        { start: 0 as Tick, duration: 50_000 as TickDuration },
      );
      const session = {
        ...createDefaultSession(project),
        editHead: 0 as Tick,
        headAfterInsert,
        playFromInsertedNotes: true,
      };
      const editor = createRuntime(
        deepFreeze({
          project: { ...project, notes: [existing] },
          session,
        }),
      );
      dispatch(editor, { type: 'shortcut', command: 'toggle-playback' });
      await Promise.resolve();
      await Promise.resolve();
      const previousSnapshot = editor.getSnapshot();
      const beforeHeadX = previousSnapshot.scene.playHeadX;
      const scene = previousSnapshot.scene;
      const pitchRow = scene.pitchRows.find(({ step }) => step === 0);
      if (pitchRow === undefined) throw new Error('expected pitch row');
      const point = {
        x: tickToX(scene.geometry.timeAxis, 960 as Tick),
        y: pitchRow.y,
      };
      const pointerDown = deepFreeze({
        type: 'pointer-down',
        area: 'roll',
        point,
        pointerId: 42,
        button: 'left',
        buttons: 1,
      } as const);
      const pointerUp = deepFreeze({
        type: 'pointer-up',
        point,
        pointerId: 42,
        buttons: 0,
      } as const);
      dispatch(editor, pointerDown);
      dispatch(editor, pointerUp);
      const snapshot = editor.getSnapshot();
      const inserted = snapshot.editor.project.notes.find(
        ({ id }) => id !== existing.id,
      );
      if (inserted === undefined) throw new Error('expected inserted note');
      expect(inserted.start).toBe(960);
      expect(snapshot.scene.playHeadX).not.toBe(beforeHeadX);
      expect(snapshot.scene.playHeadX).toBe(
        tickToX(snapshot.scene.geometry.timeAxis, inserted.start),
      );
      expect(snapshot.editor.session.editHead).toBe(
        headAfterInsert === 'drag-start'
          ? inserted.start
          : inserted.start + inserted.duration,
      );
      expect(snapshot.playing).toBe(true);
      expect(previousSnapshot.editor.project.notes).toHaveLength(1);
      expect(previousSnapshot.editor.session.editHead).toBe(0);
      editor.dispose();
    },
  );
});
