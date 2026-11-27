import { describe, expect, test } from 'vitest';
import type { Tick, TickDuration } from '../../src/core/model';
import { tickToX } from '../../src/core/geometry';
import {
  createDefaultProject,
  createDefaultSession,
} from '../../src/composition/defaults';
import { DEFAULT_APP_CONFIG } from '../fixtures/settings';
import { createRuntime, dispatch, noteFor } from '../fixtures/c12-runtime';
import { mapGestureScope, mapPointerContext } from '../fixtures/mouse-bindings';

describe('C12 runtime', () => {
  test('edits timeline marks and lanes with right-click while the bar row clears loops', () => {
    const base = createDefaultProject();
    const project = {
      ...base,
      tempoMap: [{ at: 960 as Tick, microsecondsPerQuarter: 500_000 }],
    };
    const editor = createRuntime({
      project,
      session: {
        ...createDefaultSession(project),
        editHead: 0 as Tick,
        loop: { start: 480 as Tick, end: 1920 as Tick },
      },
    });

    let pointerId = 271;
    function click(
      point: Readonly<{ x: number; y: number }>,
      button: 'left' | 'right',
    ): void {
      const currentPointerId = pointerId++;
      dispatch(editor, {
        type: 'pointer-down',
        area: 'ruler',
        point,
        pointerId: currentPointerId,
        button,
        buttons: button === 'left' ? 1 : 2,
      });
      dispatch(editor, {
        type: 'pointer-up',
        point,
        pointerId: currentPointerId,
        buttons: 0,
      });
    }

    const markScene = editor.getSnapshot().scene;
    const mark = markScene.ruler.lanes.tempo.marks[0];
    if (mark === undefined) throw new Error('Tempo mark is missing');
    click(
      {
        x: mark.x,
        y: markScene.geometry.layout.rulerRows.tempo.y + 5,
      },
      'right',
    );
    expect(editor.getSnapshot().editor.session.editHead).toBe(0);
    expect(editor.getSnapshot().timelineEditor).toEqual({
      mode: 'edit',
      at: 960,
      value: { lane: 'tempo', bpm: 120 },
    });

    dispatch(editor, { type: 'close-timeline-editor' });
    const laneScene = editor.getSnapshot().scene;
    const emptyLaneTick = 1470 as Tick;
    click(
      {
        x: tickToX(laneScene.geometry.timeAxis, emptyLaneTick),
        y: laneScene.geometry.layout.rulerRows.tempo.y + 5,
      },
      'right',
    );
    expect(editor.getSnapshot().editor.session.editHead).toBe(0);
    expect(editor.getSnapshot().timelineEditor).toEqual({
      mode: 'add',
      at: 1440,
      value: { lane: 'tempo', bpm: 120 },
    });

    dispatch(editor, { type: 'close-timeline-editor' });
    const laneForLoop = editor.getSnapshot().scene;
    const loopStart = {
      x: tickToX(laneForLoop.geometry.timeAxis, 240 as Tick),
      y: laneForLoop.geometry.layout.rulerRows.tempo.y + 5,
    };
    const loopEnd = {
      x: tickToX(laneForLoop.geometry.timeAxis, 720 as Tick),
      y: loopStart.y,
    };
    const loopPointerId = pointerId++;
    dispatch(editor, {
      type: 'pointer-down',
      area: 'ruler',
      point: loopStart,
      pointerId: loopPointerId,
      button: 'right',
      buttons: 2,
    });
    dispatch(editor, {
      type: 'pointer-move',
      point: loopEnd,
      pointerId: loopPointerId,
      buttons: 2,
    });
    dispatch(editor, {
      type: 'pointer-up',
      point: loopEnd,
      pointerId: loopPointerId,
      buttons: 0,
    });
    expect(editor.getSnapshot().editor.session.loop).toEqual({
      start: 240,
      end: 720,
    });

    const laneForHead = editor.getSnapshot().scene;
    click(
      {
        x: tickToX(laneForHead.geometry.timeAxis, 2100 as Tick),
        y: laneForHead.geometry.layout.rulerRows.tempo.y + 5,
      },
      'left',
    );
    expect(editor.getSnapshot().editor.session.editHead).toBe(2160);

    const barScene = editor.getSnapshot().scene;
    click(
      {
        x: tickToX(barScene.geometry.timeAxis, 1920 as Tick),
        y: barScene.geometry.layout.rulerRows.bars.y + 5,
      },
      'right',
    );
    expect(editor.getSnapshot().editor.session.loop).toBeNull();
    expect(editor.getSnapshot().timelineEditor).toBeNull();

    const laneForGesture = editor.getSnapshot().scene;
    click(
      {
        x: tickToX(laneForGesture.geometry.timeAxis, 2000 as Tick),
        y: laneForGesture.geometry.layout.rulerRows.tempo.y + 5,
      },
      'right',
    );
    const keyboardKey = editor
      .getSnapshot()
      .scene.keyboard.keys.find(({ step }) => step === 0);
    if (keyboardKey === undefined) throw new Error('Keyboard key is missing');
    dispatch(editor, {
      type: 'pointer-down',
      area: 'keyboard',
      point: {
        x: keyboardKey.centerRect.x + keyboardKey.centerRect.width / 2,
        y: keyboardKey.centerRect.y + keyboardKey.centerRect.height / 2,
      },
      pointerId: 273,
    });
    expect(editor.getSnapshot().gestureActive).toBe(true);
    expect(editor.getSnapshot().timelineEditor).not.toBeNull();
    dispatch(editor, { type: 'cancel-gesture', reason: 'escape' });
    expect(editor.getSnapshot().timelineEditor).toBeNull();

    const sceneForReplacement = editor.getSnapshot().scene;
    click(
      {
        x: tickToX(sceneForReplacement.geometry.timeAxis, 2200 as Tick),
        y: sceneForReplacement.geometry.layout.rulerRows.scale.y + 5,
      },
      'right',
    );
    expect(editor.getSnapshot().timelineEditor).not.toBeNull();
    dispatch(editor, { type: 'new-project' });
    expect(editor.getSnapshot().timelineEditor).toBeNull();
    editor.dispose();
  });

  test('resizes a loop from its endpoint, seeks to its exact tick, and clears it', () => {
    const project = createDefaultProject();
    const baseSession = createDefaultSession(project);
    const editor = createRuntime({
      project,
      session: {
        ...baseSession,
        loop: { start: 970 as Tick, end: 2880 as Tick },
        loopEnabled: true,
        viewport: { ...baseSession.viewport, pixelsPerTick: 0.1 },
      },
    });
    const initialScene = editor.getSnapshot().scene;
    const bars = initialScene.geometry.layout.rulerRows.bars;
    const y = bars.y + bars.height / 2;
    const start = {
      x: tickToX(initialScene.geometry.timeAxis, 970 as Tick),
      y,
    };
    const end = {
      x: tickToX(initialScene.geometry.timeAxis, 2880 as Tick),
      y,
    };

    dispatch(editor, {
      type: 'pointer-down',
      area: 'ruler',
      point: start,
      pointerId: 251,
      button: 'left',
      buttons: 1,
    });
    dispatch(editor, {
      type: 'pointer-up',
      point: start,
      pointerId: 251,
      buttons: 0,
    });
    expect(editor.getSnapshot().editor.session.editHead).toBe(970);

    const extended = {
      x: tickToX(initialScene.geometry.timeAxis, 3360 as Tick),
      y,
    };
    dispatch(editor, {
      type: 'pointer-down',
      area: 'ruler',
      point: end,
      pointerId: 252,
      button: 'left',
      buttons: 1,
    });
    dispatch(editor, {
      type: 'pointer-move',
      point: extended,
      pointerId: 252,
      buttons: 1,
    });
    dispatch(editor, {
      type: 'pointer-up',
      point: extended,
      pointerId: 252,
      buttons: 0,
    });
    expect(editor.getSnapshot().editor.session.loop).toEqual({
      start: 970,
      end: 3360,
    });

    const currentScene = editor.getSnapshot().scene;
    const loop = currentScene.ruler.loop;
    if (loop === null) throw new Error('Loop range is missing');
    const loopStart = {
      x: tickToX(currentScene.geometry.timeAxis, 970 as Tick),
      y,
    };
    dispatch(editor, {
      type: 'pointer-down',
      area: 'ruler',
      point: loopStart,
      pointerId: 253,
      button: 'right',
      buttons: 2,
    });
    dispatch(editor, {
      type: 'pointer-up',
      point: loopStart,
      pointerId: 253,
      buttons: 0,
    });
    expect(editor.getSnapshot().editor.session.loop).toBeNull();
    editor.dispose();
  });

  test('re-evaluates an active note preview when modifiers change without pointer motion', () => {
    const project = createDefaultProject();
    const session = createDefaultSession(project);
    const editor = createRuntime({
      project,
      session: {
        ...session,
        viewport: { ...session.viewport, pixelsPerTick: 1 },
      },
    });
    const scene = editor.getSnapshot().scene;
    const row = scene.pitchRows.find(({ step }) => step === 0)!;
    const point = {
      x: tickToX(scene.geometry.timeAxis, 243 as Tick),
      y: row.y,
    };
    dispatch(editor, {
      type: 'pointer-down',
      area: 'roll',
      point,
      pointerId: 231,
      button: 'left',
      buttons: 1,
    });
    expect(editor.getSnapshot().gestureActive).toBe(true);
    const lastPoint = {
      x: tickToX(scene.geometry.timeAxis, 486 as Tick),
      y: point.y,
    };
    dispatch(editor, {
      type: 'pointer-move',
      point: lastPoint,
      pointerId: 231,
      buttons: 1,
    });
    const snappedWidth =
      editor.getSnapshot().scene.roll.previews[0]?.rect.width;
    expect(snappedWidth).toBe(240);

    dispatch(editor, {
      type: 'pointer-modifiers',
      modifiers: { ctrl: false, shift: false, alt: true, meta: false },
    });
    const unsnappedWidth =
      editor.getSnapshot().scene.roll.previews[0]?.rect.width;
    expect(unsnappedWidth).toBe(246);
    expect(unsnappedWidth).not.toBe(snappedWidth);
    dispatch(editor, {
      type: 'pointer-modifiers',
      modifiers: { ctrl: false, shift: false, alt: false, meta: false },
    });
    expect(editor.getSnapshot().scene.roll.previews[0]?.rect.width).toBe(
      snappedWidth,
    );
    dispatch(editor, {
      type: 'pointer-up',
      point: lastPoint,
      pointerId: 231,
      buttons: 0,
    });
    expect(editor.getSnapshot().editor.project.notes[0]).toMatchObject({
      start: 240,
      duration: 240,
    });
    expect(editor.getSnapshot().gestureActive).toBe(false);
    expect(editor.getSnapshot().editor.history.past).toHaveLength(1);
    editor.dispose();
  });

  test('starts a configured time-marker drag scrub at threshold and restores its origin on cancel', () => {
    const base = createDefaultProject();
    const project = {
      ...base,
      notes: [noteFor(base, 'marker-scrub', { two: 0, three: 0 })],
      tempoMap: [{ at: 0 as Tick, microsecondsPerQuarter: 500_000 }],
    };
    const markerBindings = mapPointerContext(
      DEFAULT_APP_CONFIG.mouse.bindings,
      'time-marker',
      (binding) =>
        binding.modifiers.length === 1 && binding.modifiers[0] === 'shift'
          ? null
          : binding,
    );
    const bindings = mapPointerContext(
      markerBindings,
      'time-marker',
      (binding) =>
        binding.trigger.kind === 'click' && binding.modifiers.length === 0
          ? { ...binding, exact: true }
          : binding,
    ).concat([
      {
        contexts: ['time-marker'] as const,
        trigger: { kind: 'drag' as const, button: 'left' as const },
        modifiers: ['shift' as const],
        action: { kind: 'head-scrub' as const },
      },
    ]);
    const editor = createRuntime({
      project,
      session: { ...createDefaultSession(project), editHead: 960 as Tick },
      config: {
        ...DEFAULT_APP_CONFIG,
        mouse: { ...DEFAULT_APP_CONFIG.mouse, bindings },
      },
    });
    const scene = editor.getSnapshot().scene;
    const marker = scene.ruler.lanes.tempo.marks.find(({ tick }) => tick === 0);
    if (marker === undefined) throw new Error('Timeline marker is missing');
    const point = {
      x: marker.x + 10,
      y: scene.geometry.layout.rulerRows.tempo.y + 5,
    };
    dispatch(editor, {
      type: 'pointer-down',
      area: 'ruler',
      point,
      pointerId: 129,
      button: 'left',
      buttons: 1,
      modifiers: { shift: true },
    });
    dispatch(editor, {
      type: 'pointer-up',
      point: { x: point.x + 80, y: point.y },
      pointerId: 129,
      buttons: 0,
      modifiers: { shift: true },
    });
    expect(editor.getSnapshot().editor.session.editHead).not.toBe(960);
    expect(editor.getSnapshot().gestureActive).toBe(false);

    const origin = editor.getSnapshot().editor.session.editHead;
    dispatch(editor, {
      type: 'pointer-down',
      area: 'ruler',
      point,
      pointerId: 130,
      button: 'left',
      buttons: 1,
      modifiers: { shift: true },
    });
    dispatch(editor, {
      type: 'pointer-move',
      point: { x: point.x + 80, y: point.y },
      pointerId: 130,
      buttons: 1,
      modifiers: { shift: true },
    });
    expect(editor.getSnapshot().gestureActive).toBe(true);
    dispatch(editor, { type: 'cancel-gesture', reason: 'escape' });
    expect(editor.getSnapshot().editor.session.editHead).toBe(origin);
    expect(editor.getSnapshot().gestureActive).toBe(false);
    editor.dispose();
  });

  test('ends a head scrub started by the release move when click has another action', () => {
    const project = createDefaultProject();
    const bindings = mapPointerContext(
      DEFAULT_APP_CONFIG.mouse.bindings,
      'bar-row',
      (binding) => {
        const trigger = binding.trigger;
        if (trigger.kind !== 'click' || trigger.button !== 'left')
          return binding;
        return {
          contexts: binding.contexts,
          trigger,
          modifiers: binding.modifiers,
          action: { kind: 'loop-clear' },
          ...(binding.key === undefined ? {} : { key: binding.key }),
          ...(binding.exact === undefined ? {} : { exact: binding.exact }),
        };
      },
    );
    const editor = createRuntime({
      session: { ...createDefaultSession(project), editHead: 600 as Tick },
      config: {
        ...DEFAULT_APP_CONFIG,
        mouse: { ...DEFAULT_APP_CONFIG.mouse, bindings },
      },
    });
    const scene = editor.getSnapshot().scene;
    const barRow = scene.geometry.layout.rulerRows.bars;
    const pointAt = (tick: number) => ({
      x: tickToX(scene.geometry.timeAxis, tick as Tick),
      y: barRow.y + barRow.height / 2,
    });
    dispatch(editor, {
      type: 'pointer-down',
      area: 'ruler',
      point: pointAt(240),
      pointerId: 232,
      button: 'left',
      buttons: 1,
    });
    dispatch(editor, {
      type: 'pointer-move',
      point: pointAt(960),
      pointerId: 232,
      buttons: 0,
    });
    const releasedHead = editor.getSnapshot().editor.session.editHead;
    expect(releasedHead).not.toBe(600);
    expect(editor.getSnapshot().gestureActive).toBe(false);

    dispatch(editor, {
      type: 'pointer-move',
      point: pointAt(1_440),
      pointerId: 232,
      buttons: 0,
    });
    expect(editor.getSnapshot().editor.session.editHead).toBe(releasedHead);
    editor.dispose();
  });

  test('cancels head scrubbing on a right-button increase reported by pointer-move', () => {
    const project = createDefaultProject();
    const editor = createRuntime({
      session: { ...createDefaultSession(project), editHead: 600 as Tick },
    });
    const scene = editor.getSnapshot().scene;
    const pointAt = (tick: number) => ({
      x: tickToX(scene.geometry.timeAxis, tick as Tick),
      y: scene.geometry.layout.ruler.y + scene.geometry.layout.ruler.height / 2,
    });
    dispatch(editor, {
      type: 'pointer-down',
      area: 'ruler',
      point: pointAt(240),
      pointerId: 131,
      button: 'left',
      buttons: 1,
    });
    dispatch(editor, {
      type: 'pointer-move',
      point: pointAt(720),
      pointerId: 131,
      buttons: 3,
    });
    expect(editor.getSnapshot().editor.session.editHead).toBe(600);
    expect(editor.getSnapshot().gestureActive).toBe(false);
    dispatch(editor, {
      type: 'pointer-up',
      point: pointAt(720),
      pointerId: 131,
      buttons: 2,
    });
    dispatch(editor, {
      type: 'pointer-up',
      point: pointAt(720),
      pointerId: 131,
      buttons: 0,
    });
    expect(editor.getSnapshot().editor.session.editHead).toBe(600);
    editor.dispose();
  });

  test('uses the resolved wheel source once and keeps viewport changes out of history', () => {
    const project = createDefaultProject();
    const bindings = mapPointerContext(
      DEFAULT_APP_CONFIG.mouse.bindings,
      'roll-empty',
      (binding) => (binding.trigger.kind === 'wheel' ? null : binding),
    ).concat([
      {
        contexts: ['roll-empty'],
        trigger: { kind: 'wheel', source: 'y-or-x' },
        modifiers: [],
        action: { kind: 'pan', axis: 'time' },
      },
    ]);
    const editor = createRuntime({
      session: {
        ...createDefaultSession(project),
        viewport: {
          ...createDefaultSession(project).viewport,
          scrollTick: 1_000 as Tick,
          pixelsPerTick: 0.25,
        },
      },
      config: {
        ...DEFAULT_APP_CONFIG,
        mouse: { ...DEFAULT_APP_CONFIG.mouse, bindings },
      },
    });
    const before = editor.getSnapshot().editor;
    const scene = editor.getSnapshot().scene;
    const point = {
      x: scene.geometry.layout.roll.x + 100,
      y: scene.geometry.layout.roll.y + 100,
    };
    dispatch(editor, {
      type: 'pointer-wheel',
      area: 'roll',
      point,
      deltaX: 20,
      deltaY: 40,
      modifiers: {},
    });
    const after = editor.getSnapshot().editor;
    expect(after.session.viewport.scrollTick).not.toBe(
      before.session.viewport.scrollTick,
    );
    expect(after.session.viewport.scrollTick).toBe(1_160);
    expect(after.session.viewport.scrollY).toBe(
      before.session.viewport.scrollY,
    );
    expect(after.history).toBe(before.history);
    editor.dispose();

    const xyBindings = mapPointerContext(
      DEFAULT_APP_CONFIG.mouse.bindings,
      'roll-empty',
      (binding) => (binding.trigger.kind === 'wheel' ? null : binding),
    ).concat([
      {
        contexts: ['roll-empty'],
        trigger: { kind: 'wheel', source: 'xy' },
        modifiers: [],
        action: { kind: 'pan', axis: 'both' },
      },
    ]);
    const xyEditor = createRuntime({
      session: {
        ...createDefaultSession(project),
        viewport: {
          ...createDefaultSession(project).viewport,
          scrollTick: 1_000 as Tick,
          pixelsPerTick: 0.25,
        },
      },
      config: {
        ...DEFAULT_APP_CONFIG,
        mouse: { ...DEFAULT_APP_CONFIG.mouse, bindings: xyBindings },
      },
    });
    const xyBeforeEditor = xyEditor.getSnapshot().editor;
    const xyBefore = xyBeforeEditor.session.viewport;
    dispatch(xyEditor, {
      type: 'pointer-wheel',
      area: 'roll',
      point,
      deltaX: 20,
      deltaY: -40,
      modifiers: {},
    });
    const xyAfter = xyEditor.getSnapshot().editor.session.viewport;
    expect(xyAfter.scrollTick).toBe(1_080);
    expect(xyAfter.scrollY).not.toBe(xyBefore.scrollY);
    expect(xyEditor.getSnapshot().editor.history).toBe(xyBeforeEditor.history);
    xyEditor.dispose();

    const zoomEditor = createRuntime({
      session: {
        ...createDefaultSession(project),
        viewport: {
          ...createDefaultSession(project).viewport,
          scrollTick: 1_000 as Tick,
        },
      },
    });
    const zoomBefore = zoomEditor.getSnapshot().editor;
    dispatch(zoomEditor, {
      type: 'pointer-wheel',
      area: 'roll',
      point,
      deltaX: 0,
      deltaY: -40,
      modifiers: { ctrl: true },
    });
    expect(
      zoomEditor.getSnapshot().editor.session.viewport.pixelsPerTick,
    ).not.toBe(zoomBefore.session.viewport.pixelsPerTick);
    expect(zoomEditor.getSnapshot().editor.history).toBe(zoomBefore.history);
    zoomEditor.dispose();
  });

  test('keeps wheel source, Tonnetz wheel direction, and active-gesture blocking exact', () => {
    const editor = createRuntime();
    const initial = editor.getSnapshot();
    const node = initial.scene.tonnetz.nodes[0];
    if (node === undefined) throw new Error('Tonnetz node is missing');
    const before = initial.editor.session.viewport;
    dispatch(editor, {
      type: 'pointer-wheel',
      area: 'tonnetz',
      point: node.center,
      deltaX: 20,
      deltaY: 0,
      modifiers: {},
    });
    expect(editor.getSnapshot().editor.session.viewport.tonnetzPanX).toBe(
      before.tonnetzPanX - 20,
    );
    const shifted = editor.getSnapshot().editor.session.viewport;
    dispatch(editor, {
      type: 'pointer-wheel',
      area: 'tonnetz',
      point: node.center,
      deltaX: 0,
      deltaY: 40,
      modifiers: { shift: true },
    });
    expect(editor.getSnapshot().editor.session.viewport.tonnetzPanX).toBe(
      shifted.tonnetzPanX - 40,
    );

    const key = editor
      .getSnapshot()
      .scene.keyboard.keys.find(({ step }) => step === 0);
    if (key === undefined) throw new Error('Keyboard key is missing');
    dispatch(editor, {
      type: 'pointer-down',
      area: 'keyboard',
      point: { x: key.rect.x + 2, y: key.centerY },
      pointerId: 125,
      button: 'left',
      buttons: 1,
    });
    const duringGesture = editor.getSnapshot().editor.session.viewport;
    const roll = editor.getSnapshot().scene.geometry.layout.roll;
    dispatch(editor, {
      type: 'pointer-wheel',
      area: 'roll',
      point: { x: roll.x + 20, y: roll.y + 20 },
      deltaX: 0,
      deltaY: 40,
      modifiers: {},
    });
    expect(editor.getSnapshot().editor.session.viewport).toEqual(duringGesture);
    dispatch(editor, {
      type: 'cancel-gesture',
      reason: 'escape',
    });
    editor.dispose();
  });

  test('pans the Tonnetz horizontally and the pitch vertically by one middle drag or two-axis wheel', () => {
    const tonnetzWheel = {
      contexts: ['tonnetz-node'] as const,
      modifiers: ['alt'] as const,
      trigger: { kind: 'wheel' as const, source: 'xy' as const },
      action: { kind: 'pan' as const, axis: 'tonnetz-both' as const },
    };
    const editor = createRuntime({
      config: {
        ...DEFAULT_APP_CONFIG,
        mouse: {
          ...DEFAULT_APP_CONFIG.mouse,
          bindings: DEFAULT_APP_CONFIG.mouse.bindings.concat([tonnetzWheel]),
        },
      },
    });
    const initial = editor.getSnapshot();
    const node = initial.scene.tonnetz.nodes[0];
    if (node === undefined) throw new Error('Tonnetz node is missing');
    const before = initial.editor.session.viewport;
    const end = { x: node.center.x + 30, y: node.center.y + 20 };
    dispatch(editor, {
      type: 'pointer-down',
      area: 'tonnetz',
      point: node.center,
      pointerId: 129,
      button: 'middle',
      buttons: 4,
    });
    dispatch(editor, {
      type: 'pointer-move',
      point: end,
      pointerId: 129,
      buttons: 4,
    });
    dispatch(editor, {
      type: 'pointer-up',
      point: end,
      pointerId: 129,
      buttons: 0,
    });
    const dragged = editor.getSnapshot().editor;
    expect(dragged.session.viewport).toMatchObject({
      tonnetzPanX: before.tonnetzPanX + 30,
      scrollY: before.scrollY - 20,
      scrollTick: before.scrollTick,
    });
    expect(dragged.project).toBe(initial.editor.project);
    expect(dragged.history).toBe(initial.editor.history);

    dispatch(editor, {
      type: 'pointer-wheel',
      area: 'tonnetz',
      point: node.center,
      deltaX: 12,
      deltaY: 24,
      modifiers: { alt: true },
    });
    expect(editor.getSnapshot().editor.session.viewport).toMatchObject({
      tonnetzPanX: dragged.session.viewport.tonnetzPanX - 12,
      scrollY: dragged.session.viewport.scrollY + 24,
      scrollTick: before.scrollTick,
    });
    editor.dispose();
  });

  test('opens the resolved menu on click release and keeps the first click target for double-click', () => {
    const project = createDefaultProject();
    const note = noteFor(
      project,
      'double-target',
      { two: 0, three: 0 },
      {
        start: 480 as Tick,
        duration: 240 as TickDuration,
      },
    );
    const secondNote = noteFor(
      project,
      'second-target',
      { two: 0, three: 0 },
      {
        start: 960 as Tick,
        duration: 240 as TickDuration,
      },
    );
    const editor = createRuntime({
      project: { ...project, notes: [note, secondNote] },
    });
    const scene = editor.getSnapshot().scene;
    const target = scene.roll.notes.find(({ id }) => id === note.id);
    if (target === undefined)
      throw new Error('double-click note is not visible');
    const point = {
      x: target.rect.x + target.rect.width / 2,
      y: target.rect.y + target.rect.height / 2,
    };
    const secondTarget = scene.roll.notes.find(
      ({ id }) => id === secondNote.id,
    );
    if (secondTarget === undefined)
      throw new Error('second double-click note is not visible');
    const secondPoint = {
      x: secondTarget.rect.x + secondTarget.rect.width / 2,
      y: secondTarget.rect.y + secondTarget.rect.height / 2,
    };
    dispatch(editor, {
      type: 'pointer-down',
      area: 'roll',
      point,
      pointerId: 91,
      button: 'right',
      buttons: 2,
    });
    expect(editor.getSnapshot().contextMenu).toBeNull();
    dispatch(editor, {
      type: 'pointer-up',
      point,
      pointerId: 91,
      buttons: 0,
    });
    expect(editor.getSnapshot().contextMenu).toEqual({
      point,
      targetId: note.id,
    });
    dispatch(editor, { type: 'close-context-menu' });
    expect(editor.getSnapshot().contextMenu).toBeNull();

    for (const detail of [1, 2]) {
      const pointerId = 91;
      const clickPoint = detail === 1 ? point : secondPoint;
      dispatch(editor, {
        type: 'pointer-down',
        area: 'roll',
        point: clickPoint,
        pointerId,
        button: 'left',
        buttons: 1,
      });
      dispatch(editor, {
        type: 'pointer-up',
        point: clickPoint,
        pointerId,
        buttons: 0,
      });
      dispatch(editor, {
        type: 'pointer-click-count',
        area: 'roll',
        point: clickPoint,
        pointerId,
        button: 'left',
        detail,
        modifiers: {},
      });
    }
    expect(
      editor.getSnapshot().editor.project.notes.map(({ id }) => id),
    ).toEqual([secondNote.id]);
    for (const detail of [3, 4]) {
      dispatch(editor, {
        type: 'pointer-down',
        area: 'roll',
        point: secondPoint,
        pointerId: 91,
        button: 'left',
        buttons: 1,
      });
      dispatch(editor, {
        type: 'pointer-up',
        point: secondPoint,
        pointerId: 91,
        buttons: 0,
      });
      dispatch(editor, {
        type: 'pointer-click-count',
        area: 'roll',
        point: secondPoint,
        pointerId: 91,
        button: 'left',
        detail,
        modifiers: {},
      });
    }
    dispatch(editor, {
      type: 'pointer-click-count',
      area: 'roll',
      point: secondPoint,
      pointerId: 91,
      button: 'left',
      detail: 4,
      modifiers: {},
    });
    expect(editor.getSnapshot().editor.project.notes).toHaveLength(0);
    editor.dispose();

    const emptyEditor = createRuntime();
    const emptyScene = emptyEditor.getSnapshot().scene;
    const emptyPoint = {
      x: emptyScene.geometry.layout.roll.x + 80,
      y: emptyScene.geometry.layout.roll.y + 50,
    };
    for (const detail of [1, 2]) {
      const pointerId = 100;
      dispatch(emptyEditor, {
        type: 'pointer-down',
        area: 'roll',
        point: emptyPoint,
        pointerId,
        button: 'left',
        buttons: 1,
      });
      dispatch(emptyEditor, {
        type: 'pointer-up',
        point: emptyPoint,
        pointerId,
        buttons: 0,
      });
      dispatch(emptyEditor, {
        type: 'pointer-click-count',
        area: 'roll',
        point: emptyPoint,
        pointerId,
        button: 'left',
        detail,
        modifiers: {},
      });
    }
    expect(emptyEditor.getSnapshot().editor.project.notes).toHaveLength(1);
    emptyEditor.dispose();
  });

  test('resolves double-click from the first press modifiers', () => {
    const project = createDefaultProject();
    const target = noteFor(
      project,
      'first-modifier-target',
      { two: 0, three: 0 },
      {
        start: 480 as Tick,
      },
    );
    const bindings = mapPointerContext(
      DEFAULT_APP_CONFIG.mouse.bindings,
      'note-body',
      (binding) =>
        binding.trigger.kind === 'double-click' &&
        binding.trigger.button === 'left'
          ? null
          : binding,
    ).concat([
      {
        contexts: ['note-body'],
        trigger: { kind: 'double-click', button: 'left' },
        modifiers: ['ctrl'],
        action: { kind: 'menu' },
      },
    ]);
    const editor = createRuntime({
      project: { ...project, notes: [target] },
      config: {
        ...DEFAULT_APP_CONFIG,
        mouse: { ...DEFAULT_APP_CONFIG.mouse, bindings },
      },
    });
    const rendered = editor
      .getSnapshot()
      .scene.roll.notes.find(({ id }) => id === target.id);
    if (rendered === undefined)
      throw new Error('modifier target is not visible');
    const point = {
      x: rendered.rect.x + rendered.rect.width / 2,
      y: rendered.rect.y + rendered.rect.height / 2,
    };
    for (const [index, ctrl] of [true, false].entries()) {
      const pointerId = 110;
      dispatch(editor, {
        type: 'pointer-down',
        area: 'roll',
        point,
        pointerId,
        button: 'left',
        buttons: 1,
        modifiers: { ctrl },
      });
      dispatch(editor, { type: 'pointer-up', point, pointerId, buttons: 0 });
      dispatch(editor, {
        type: 'pointer-click-count',
        area: 'roll',
        point,
        pointerId,
        button: 'left',
        detail: index + 1,
        modifiers: { ctrl },
      });
    }
    expect(editor.getSnapshot().contextMenu).toEqual({
      point,
      targetId: target.id,
    });
    expect(editor.getSnapshot().editor.project.notes).toHaveLength(1);
    editor.dispose();
  });

  test('resolves a double-click from the first press key snapshot', () => {
    const project = createDefaultProject();
    const target = noteFor(
      project,
      'first-key-target',
      { two: 0, three: 0 },
      { start: 480 as Tick },
    );
    const bindings = mapPointerContext(
      DEFAULT_APP_CONFIG.mouse.bindings,
      'note-body',
      (binding) =>
        binding.trigger.kind === 'double-click' &&
        binding.trigger.button === 'left'
          ? null
          : binding,
    ).concat([
      {
        contexts: ['note-body'],
        trigger: { kind: 'double-click', button: 'left' },
        modifiers: [],
        key: 'Space',
        action: { kind: 'menu' },
      },
    ]);
    const editor = createRuntime({
      project: { ...project, notes: [target] },
      config: {
        ...DEFAULT_APP_CONFIG,
        mouse: { ...DEFAULT_APP_CONFIG.mouse, bindings },
      },
    });
    const rendered = editor
      .getSnapshot()
      .scene.roll.notes.find(({ id }) => id === target.id);
    if (rendered === undefined)
      throw new Error('keyed double-click target is not visible');
    const point = {
      x: rendered.rect.x + rendered.rect.width / 2,
      y: rendered.rect.y + rendered.rect.height / 2,
    };
    for (const [index, keys] of [['Space'], []].entries()) {
      const pointerId = 243;
      const modifiers = {
        ctrl: false,
        shift: false,
        alt: false,
        meta: false,
        ...(keys.length ? { keys } : {}),
      };
      dispatch(editor, {
        type: 'pointer-down',
        area: 'roll',
        point,
        pointerId,
        button: 'left',
        buttons: 1,
        modifiers,
      });
      dispatch(editor, {
        type: 'pointer-up',
        point,
        pointerId,
        buttons: 0,
        modifiers,
      });
      dispatch(editor, {
        type: 'pointer-click-count',
        area: 'roll',
        point,
        pointerId,
        button: 'left',
        detail: index + 1,
        modifiers,
      });
    }
    expect(editor.getSnapshot().contextMenu).toEqual({
      point,
      targetId: target.id,
    });
    editor.dispose();
  });

  test('consumes the modifier chosen by a double-click before resolving input helpers', () => {
    const bindings = mapPointerContext(
      DEFAULT_APP_CONFIG.mouse.bindings,
      'roll-empty',
      (binding) =>
        binding.trigger.kind === 'click' && binding.trigger.button === 'left'
          ? null
          : binding,
    ).concat([
      {
        contexts: ['roll-empty'],
        trigger: { kind: 'double-click', button: 'left' },
        modifiers: ['shift'],
        action: { kind: 'input-note' },
      },
    ]);
    const gestureModifiers = [
      ...DEFAULT_APP_CONFIG.mouse.gestureModifiers,
      {
        scopes: ['input'] as const,
        modifiers: ['shift' as const],
        effect: { kind: 'snap' as const, value: 'off' as const },
      },
    ];
    const editor = createRuntime({
      config: {
        ...DEFAULT_APP_CONFIG,
        mouse: {
          ...DEFAULT_APP_CONFIG.mouse,
          bindings,
          gestureModifiers,
        },
      },
    });
    const scene = editor.getSnapshot().scene;
    const row = scene.pitchRows.find(({ step }) => step === 0);
    if (row === undefined) throw new Error('MIDI 60 row is not visible');
    const point = {
      x: tickToX(scene.geometry.timeAxis, 243 as Tick),
      y: row.y,
    };
    for (const [index, pointerId] of [124, 124].entries()) {
      dispatch(editor, {
        type: 'pointer-down',
        area: 'roll',
        point,
        pointerId,
        button: 'left',
        buttons: 1,
        modifiers: { shift: true },
      });
      dispatch(editor, { type: 'pointer-up', point, pointerId, buttons: 0 });
      dispatch(editor, {
        type: 'pointer-click-count',
        area: 'roll',
        point,
        pointerId,
        button: 'left',
        detail: index + 1,
        modifiers: { shift: true },
      });
    }
    expect(editor.getSnapshot().editor.project.notes[0]?.start).toBe(240);
    editor.dispose();
  });

  test('consumes the resolved single-click modifier before resolving input helpers', () => {
    const bindings = mapPointerContext(
      DEFAULT_APP_CONFIG.mouse.bindings,
      'roll-empty',
      (binding) =>
        binding.trigger.kind === 'click' && binding.trigger.button === 'left'
          ? null
          : binding,
    ).concat([
      {
        contexts: ['roll-empty'],
        trigger: { kind: 'click', button: 'left' },
        modifiers: ['shift'],
        action: { kind: 'input-note' },
      },
    ]);
    const gestureModifiers = [
      ...DEFAULT_APP_CONFIG.mouse.gestureModifiers,
      {
        scopes: ['input'] as const,
        modifiers: ['shift' as const],
        effect: { kind: 'snap' as const, value: 'off' as const },
      },
    ];
    const editor = createRuntime({
      config: {
        ...DEFAULT_APP_CONFIG,
        mouse: {
          ...DEFAULT_APP_CONFIG.mouse,
          bindings,
          gestureModifiers,
        },
      },
    });
    const scene = editor.getSnapshot().scene;
    const row = scene.pitchRows.find(({ step }) => step === 0);
    if (row === undefined) throw new Error('MIDI 60 row is not visible');
    const point = {
      x: tickToX(scene.geometry.timeAxis, 243 as Tick),
      y: row.y,
    };
    dispatch(editor, {
      type: 'pointer-down',
      area: 'roll',
      point,
      pointerId: 126,
      button: 'left',
      buttons: 1,
      modifiers: { shift: true },
    });
    dispatch(editor, {
      type: 'pointer-up',
      point,
      pointerId: 126,
      buttons: 0,
      modifiers: { shift: true },
    });
    expect(editor.getSnapshot().editor.project.notes[0]?.start).toBe(240);
    editor.dispose();
  });

  test('does not resolve a second click after its press dragged', () => {
    const project = createDefaultProject();
    const firstNote = noteFor(
      project,
      'click-first',
      { two: 0, three: 0 },
      {
        start: 480 as Tick,
      },
    );
    const secondNote = noteFor(
      project,
      'drag-second',
      { two: 0, three: 0 },
      {
        start: 960 as Tick,
      },
    );
    const editor = createRuntime({
      project: { ...project, notes: [firstNote, secondNote] },
    });
    const notes = editor.getSnapshot().scene.roll.notes;
    const firstRect = notes.find(({ id }) => id === firstNote.id)?.rect;
    const secondRect = notes.find(({ id }) => id === secondNote.id)?.rect;
    if (firstRect === undefined || secondRect === undefined)
      throw new Error('double-click fixtures are not visible');
    const centerOf = (rect: typeof firstRect) => ({
      x: rect.x + rect.width / 2,
      y: rect.y + rect.height / 2,
    });
    const firstPoint = centerOf(firstRect);
    const secondPoint = centerOf(secondRect);
    dispatch(editor, {
      type: 'pointer-down',
      area: 'roll',
      point: firstPoint,
      pointerId: 130,
      button: 'left',
      buttons: 1,
    });
    dispatch(editor, {
      type: 'pointer-up',
      point: firstPoint,
      pointerId: 130,
      buttons: 0,
    });
    dispatch(editor, {
      type: 'pointer-click-count',
      area: 'roll',
      point: firstPoint,
      pointerId: 130,
      button: 'left',
      detail: 1,
      modifiers: {},
    });
    dispatch(editor, {
      type: 'pointer-down',
      area: 'roll',
      point: secondPoint,
      pointerId: 130,
      button: 'left',
      buttons: 1,
    });
    dispatch(editor, {
      type: 'pointer-move',
      point: { x: secondPoint.x + 80, y: secondPoint.y },
      pointerId: 130,
      buttons: 1,
    });
    dispatch(editor, {
      type: 'pointer-up',
      point: { x: secondPoint.x + 80, y: secondPoint.y },
      pointerId: 130,
      buttons: 0,
    });
    dispatch(editor, {
      type: 'pointer-click-count',
      area: 'roll',
      point: secondPoint,
      pointerId: 130,
      button: 'left',
      detail: 2,
      modifiers: {},
    });
    expect(
      editor
        .getSnapshot()
        .editor.project.notes.some(({ id }) => id === firstNote.id),
    ).toBe(true);
    editor.dispose();
  });

  test('calculates drag zoom from its starting viewport and keeps the zoom on cancel', () => {
    const project = createDefaultProject();
    const bindings = mapPointerContext(
      DEFAULT_APP_CONFIG.mouse.bindings,
      'roll-empty',
      (binding) =>
        binding.trigger.kind === 'drag' && binding.trigger.button === 'left'
          ? null
          : binding,
    ).concat([
      {
        contexts: ['roll-empty'],
        trigger: { kind: 'drag', button: 'left' },
        modifiers: [],
        action: { kind: 'zoom', axis: 'time', inputAxis: 'x' },
      },
    ]);
    const session = createDefaultSession(project);
    const config = {
      ...DEFAULT_APP_CONFIG,
      mouse: { ...DEFAULT_APP_CONFIG.mouse, bindings },
    };
    const editor = createRuntime({
      session: {
        ...session,
        viewport: { ...session.viewport, scrollTick: 1_000 as Tick },
      },
      config,
    });
    const scene = editor.getSnapshot().scene;
    const point = {
      x: scene.geometry.layout.roll.x + 80,
      y: scene.geometry.layout.roll.y + 80,
    };
    const initial = editor.getSnapshot().editor;
    dispatch(editor, {
      type: 'pointer-down',
      area: 'roll',
      point,
      pointerId: 120,
      button: 'left',
      buttons: 1,
    });
    expect(editor.getSnapshot().gestureActive).toBe(true);
    dispatch(editor, {
      type: 'pointer-move',
      point: { x: point.x + 100, y: point.y },
      pointerId: 120,
      buttons: 1,
    });
    const preview = editor.getSnapshot().editor.session.viewport;
    expect(preview.pixelsPerTick).toBeCloseTo(
      initial.session.viewport.pixelsPerTick * 1.2,
      10,
    );
    dispatch(editor, {
      type: 'pointer-move',
      point: { x: point.x + 100, y: point.y },
      pointerId: 120,
      buttons: 1,
    });
    expect(editor.getSnapshot().editor.session.viewport).toEqual(preview);
    dispatch(editor, {
      type: 'pointer-up',
      point: { x: point.x + 100, y: point.y },
      pointerId: 120,
      buttons: 0,
    });
    expect(editor.getSnapshot().editor.history).toBe(initial.history);
    expect(editor.getSnapshot().gestureActive).toBe(false);

    const direct = createRuntime({
      session: {
        ...session,
        viewport: { ...session.viewport, scrollTick: 1_000 as Tick },
      },
      config,
    });
    const directScene = direct.getSnapshot().scene;
    const directPoint = {
      x: directScene.geometry.layout.roll.x + 80,
      y: directScene.geometry.layout.roll.y + 80,
    };
    dispatch(direct, {
      type: 'pointer-down',
      area: 'roll',
      point: directPoint,
      pointerId: 124,
      button: 'left',
      buttons: 1,
    });
    dispatch(direct, {
      type: 'pointer-move',
      point: { x: directPoint.x + 100, y: directPoint.y },
      pointerId: 124,
      buttons: 1,
    });
    expect(direct.getSnapshot().editor.session.viewport).toEqual(preview);
    direct.dispose();

    dispatch(editor, {
      type: 'pointer-down',
      area: 'roll',
      point,
      pointerId: 121,
      button: 'left',
      buttons: 1,
    });
    dispatch(editor, {
      type: 'pointer-move',
      point: { x: point.x + 40, y: point.y },
      pointerId: 121,
      buttons: 1,
    });
    const beforeCancel = editor.getSnapshot().editor.session.viewport;
    dispatch(editor, { type: 'cancel-gesture', reason: 'escape' });
    expect(editor.getSnapshot().editor.session.viewport).toEqual(beforeCancel);
    expect(editor.getSnapshot().gestureActive).toBe(false);
    expect(editor.getSnapshot().editor.history).toBe(initial.history);
    editor.dispose();
  });

  test('calculates drag pan from its starting viewport without creating history', () => {
    const project = createDefaultProject();
    const bindings = mapPointerContext(
      DEFAULT_APP_CONFIG.mouse.bindings,
      'roll-empty',
      (binding) =>
        binding.trigger.kind === 'drag' && binding.trigger.button === 'left'
          ? null
          : binding,
    ).concat([
      {
        contexts: ['roll-empty'],
        trigger: { kind: 'drag', button: 'left' },
        modifiers: [],
        action: { kind: 'pan', axis: 'time' },
      },
    ]);
    const session = createDefaultSession(project);
    const editor = createRuntime({
      session: {
        ...session,
        viewport: { ...session.viewport, scrollTick: 1_000 as Tick },
      },
      config: {
        ...DEFAULT_APP_CONFIG,
        mouse: { ...DEFAULT_APP_CONFIG.mouse, bindings },
      },
    });
    const scene = editor.getSnapshot().scene;
    const point = {
      x: scene.geometry.layout.roll.x + 80,
      y: scene.geometry.layout.roll.y + 80,
    };
    const initial = editor.getSnapshot().editor;
    dispatch(editor, {
      type: 'pointer-down',
      area: 'roll',
      point,
      pointerId: 122,
      button: 'left',
      buttons: 1,
    });
    dispatch(editor, {
      type: 'pointer-move',
      point: { x: point.x + 80, y: point.y },
      pointerId: 122,
      buttons: 1,
    });
    const preview = editor.getSnapshot().editor.session.viewport;
    expect(preview.scrollTick).not.toBe(initial.session.viewport.scrollTick);
    dispatch(editor, {
      type: 'pointer-up',
      point: { x: point.x + 80, y: point.y },
      pointerId: 122,
      buttons: 0,
    });
    expect(editor.getSnapshot().editor.history).toBe(initial.history);
    editor.dispose();
  });

  test('resolves a keyed drag and re-evaluates consumed and available keys during note movement', () => {
    const project = createDefaultProject();
    const note = noteFor(
      project,
      'keyed-move',
      { two: 0, three: 0 },
      {
        start: 480 as Tick,
      },
    );
    const session = createDefaultSession({ ...project, notes: [note] });
    const bindings = mapPointerContext(
      mapPointerContext(
        DEFAULT_APP_CONFIG.mouse.bindings,
        'roll-empty',
        (binding) =>
          binding.trigger.kind === 'drag' && binding.trigger.button === 'left'
            ? null
            : binding,
      ),
      'note-body',
      (binding) =>
        binding.trigger.kind === 'drag' &&
        binding.trigger.button === 'left' &&
        binding.action.kind === 'move-note'
          ? null
          : binding,
    ).concat([
      {
        contexts: ['roll-empty'],
        trigger: { kind: 'drag', button: 'left' },
        modifiers: [],
        key: 'Space',
        action: { kind: 'pan', axis: 'time' },
      },
      {
        contexts: ['note-body'],
        trigger: { kind: 'drag', button: 'left' },
        modifiers: [],
        key: 'Space',
        action: { kind: 'move-note' },
      },
    ]);
    const gestureModifiers = [
      ...mapGestureScope(
        DEFAULT_APP_CONFIG.mouse.gestureModifiers,
        'move',
        (binding) => binding,
      ),
      {
        scopes: ['move'] as const,
        modifiers: [],
        key: 'Space',
        effect: { kind: 'duplicate' as const },
      },
      {
        scopes: ['move'] as const,
        modifiers: [],
        key: 'r',
        effect: { kind: 'duplicate' as const },
      },
    ];
    const keyedConfig = {
      ...DEFAULT_APP_CONFIG,
      mouse: {
        ...DEFAULT_APP_CONFIG.mouse,
        bindings,
        gestureModifiers,
      },
    };
    const editor = createRuntime({
      project: { ...project, notes: [note] },
      session: { ...session, selection: [note.id] },
      config: keyedConfig,
    });
    const emptyScene = editor.getSnapshot().scene;
    const roll = emptyScene.geometry.layout.roll;
    const panPoint = { x: roll.x + 80, y: roll.y + 80 };
    const beforePan = editor.getSnapshot().editor.session.viewport.scrollTick;
    dispatch(editor, {
      type: 'pointer-down',
      area: 'roll',
      point: panPoint,
      pointerId: 240,
      button: 'left',
      buttons: 1,
      modifiers: {
        ctrl: false,
        shift: false,
        alt: false,
        meta: false,
        keys: [' '],
      },
    });
    dispatch(editor, {
      type: 'pointer-move',
      point: { x: panPoint.x - 40, y: panPoint.y },
      pointerId: 240,
      buttons: 1,
      modifiers: {
        ctrl: false,
        shift: false,
        alt: false,
        meta: false,
        keys: ['Space'],
      },
    });
    expect(editor.getSnapshot().editor.session.viewport.scrollTick).not.toBe(
      beforePan,
    );
    dispatch(editor, {
      type: 'pointer-up',
      point: { x: panPoint.x - 40, y: panPoint.y },
      pointerId: 240,
      buttons: 0,
      modifiers: {
        ctrl: false,
        shift: false,
        alt: false,
        meta: false,
        keys: ['Space'],
      },
    });

    const movedScene = editor.getSnapshot().scene;
    const rendered = movedScene.roll.notes.find(({ id }) => id === note.id);
    if (rendered === undefined) throw new Error('keyed note is not visible');
    const notePoint = {
      x: rendered.rect.x + rendered.rect.width / 2,
      y: rendered.rect.y + rendered.rect.height / 2,
    };
    const dragTo = { x: notePoint.x + 32, y: notePoint.y };
    dispatch(editor, {
      type: 'pointer-down',
      area: 'roll',
      point: notePoint,
      pointerId: 241,
      button: 'left',
      buttons: 1,
      modifiers: {
        ctrl: false,
        shift: false,
        alt: false,
        meta: false,
        keys: ['Space'],
      },
    });
    dispatch(editor, {
      type: 'pointer-move',
      point: dragTo,
      pointerId: 241,
      buttons: 1,
      modifiers: {
        ctrl: false,
        shift: false,
        alt: false,
        meta: false,
        keys: ['Space'],
      },
    });
    dispatch(editor, {
      type: 'pointer-modifiers',
      modifiers: {
        ctrl: false,
        shift: false,
        alt: false,
        meta: false,
        keys: ['Space', 'r'],
      },
    });
    dispatch(editor, {
      type: 'pointer-modifiers',
      modifiers: {
        ctrl: false,
        shift: false,
        alt: false,
        meta: false,
        keys: ['Space'],
      },
    });
    dispatch(editor, {
      type: 'pointer-up',
      point: dragTo,
      pointerId: 241,
      buttons: 0,
      modifiers: {
        ctrl: false,
        shift: false,
        alt: false,
        meta: false,
        keys: ['Space'],
      },
    });
    expect(editor.getSnapshot().editor.project.notes).toHaveLength(1);

    const latest = editor
      .getSnapshot()
      .scene.roll.notes.find(({ id }) => id === note.id);
    if (latest === undefined) throw new Error('moved note is not visible');
    const latestPoint = {
      x: latest.rect.x + latest.rect.width / 2,
      y: latest.rect.y + latest.rect.height / 2,
    };
    const latestDragTo = { x: latestPoint.x + 32, y: latestPoint.y };
    dispatch(editor, {
      type: 'pointer-down',
      area: 'roll',
      point: latestPoint,
      pointerId: 242,
      button: 'left',
      buttons: 1,
      modifiers: {
        ctrl: false,
        shift: false,
        alt: false,
        meta: false,
        keys: ['Space'],
      },
    });
    dispatch(editor, {
      type: 'pointer-move',
      point: latestDragTo,
      pointerId: 242,
      buttons: 1,
      modifiers: {
        ctrl: false,
        shift: false,
        alt: false,
        meta: false,
        keys: ['Space', 'r'],
      },
    });
    dispatch(editor, {
      type: 'pointer-up',
      point: latestDragTo,
      pointerId: 242,
      buttons: 0,
      modifiers: {
        ctrl: false,
        shift: false,
        alt: false,
        meta: false,
        keys: ['Space', 'r'],
      },
    });
    expect(editor.getSnapshot().editor.project.notes).toHaveLength(2);
    editor.dispose();
  });

  test('applies the next pan delta immediately after clamping at the time origin', () => {
    const base = createDefaultProject();
    const project = {
      ...base,
      notes: [
        noteFor(
          base,
          'far-note',
          { two: 0, three: 0 },
          { start: 50_000 as Tick },
        ),
      ],
    };
    const bindings = mapPointerContext(
      DEFAULT_APP_CONFIG.mouse.bindings,
      'roll-empty',
      (binding) =>
        binding.trigger.kind === 'drag' && binding.trigger.button === 'left'
          ? null
          : binding,
    ).concat([
      {
        contexts: ['roll-empty'],
        trigger: { kind: 'drag', button: 'left' },
        modifiers: [],
        action: { kind: 'pan', axis: 'time' },
      },
    ]);
    const editor = createRuntime({
      project,
      session: {
        ...createDefaultSession(project),
        viewport: {
          ...createDefaultSession(project).viewport,
          pixelsPerTick: 0.25,
        },
      },
      config: {
        ...DEFAULT_APP_CONFIG,
        mouse: { ...DEFAULT_APP_CONFIG.mouse, bindings },
      },
    });
    const scene = editor.getSnapshot().scene;
    const point = {
      x: scene.geometry.layout.roll.x + 80,
      y: scene.geometry.layout.roll.y + 80,
    };
    dispatch(editor, {
      type: 'pointer-down',
      area: 'roll',
      point,
      pointerId: 123,
      button: 'left',
      buttons: 1,
    });
    dispatch(editor, {
      type: 'pointer-move',
      point: { x: point.x + 80, y: point.y },
      pointerId: 123,
      buttons: 1,
    });
    expect(editor.getSnapshot().editor.session.viewport.scrollTick).toBe(0);
    dispatch(editor, {
      type: 'pointer-move',
      point: { x: point.x + 75, y: point.y },
      pointerId: 123,
      buttons: 1,
    });
    expect(editor.getSnapshot().editor.session.viewport.scrollTick).toBe(20);
    dispatch(editor, {
      type: 'cancel-gesture',
      reason: 'escape',
    });
    editor.dispose();
  });

  test('switches an input click preview to the press-snapshot marquee candidate', () => {
    const bindings = mapPointerContext(
      DEFAULT_APP_CONFIG.mouse.bindings,
      'roll-empty',
      (binding) =>
        binding.trigger.kind === 'drag' && binding.trigger.button === 'left'
          ? null
          : binding,
    ).concat([
      {
        contexts: ['roll-empty'] as const,
        trigger: { kind: 'drag' as const, button: 'left' as const },
        modifiers: [],
        action: { kind: 'marquee' as const },
      },
    ]);
    const editor = createRuntime({
      config: {
        ...DEFAULT_APP_CONFIG,
        mouse: { ...DEFAULT_APP_CONFIG.mouse, bindings },
      },
    });
    const scene = editor.getSnapshot().scene;
    const point = {
      x: scene.geometry.layout.roll.x + 120,
      y: scene.geometry.layout.roll.y + 120,
    };
    dispatch(editor, {
      type: 'pointer-down',
      area: 'roll',
      point,
      pointerId: 126,
      button: 'left',
      buttons: 1,
    });
    dispatch(editor, {
      type: 'pointer-move',
      point: { x: point.x + 40, y: point.y + 40 },
      pointerId: 126,
      buttons: 0,
    });
    expect(editor.getSnapshot().editor.project.notes).toHaveLength(0);
    expect(editor.getSnapshot().gestureActive).toBe(false);
    editor.dispose();
  });

  test('a drag-only input is cancelled by a short click and commits after movement', () => {
    const bindings = mapPointerContext(
      DEFAULT_APP_CONFIG.mouse.bindings,
      'roll-empty',
      (binding) =>
        binding.trigger.kind === 'click' && binding.trigger.button === 'left'
          ? null
          : binding,
    );
    const editor = createRuntime({
      config: {
        ...DEFAULT_APP_CONFIG,
        mouse: { ...DEFAULT_APP_CONFIG.mouse, bindings },
      },
    });
    const scene = editor.getSnapshot().scene;
    const point = {
      x: scene.geometry.layout.roll.x + 140,
      y: scene.geometry.layout.roll.y + 100,
    };
    dispatch(editor, {
      type: 'pointer-down',
      area: 'roll',
      point,
      pointerId: 132,
      button: 'left',
      buttons: 1,
    });
    dispatch(editor, {
      type: 'pointer-up',
      point,
      pointerId: 132,
      buttons: 0,
    });
    expect(editor.getSnapshot().editor.project.notes).toHaveLength(0);

    dispatch(editor, {
      type: 'pointer-down',
      area: 'roll',
      point,
      pointerId: 133,
      button: 'left',
      buttons: 1,
    });
    dispatch(editor, {
      type: 'pointer-move',
      point: { x: point.x + 40, y: point.y },
      pointerId: 133,
      buttons: 1,
    });
    dispatch(editor, {
      type: 'pointer-up',
      point: { x: point.x + 40, y: point.y },
      pointerId: 133,
      buttons: 0,
    });
    expect(editor.getSnapshot().editor.project.notes).toHaveLength(1);
    editor.dispose();
  });

  test('a marquee candidate keeps the press mouse settings and selection snapshot', () => {
    const project = createDefaultProject();
    const first = noteFor(
      project,
      'marquee-snapshot-first',
      { two: 0, three: 0 },
      {
        start: 240 as Tick,
      },
    );
    const second = noteFor(
      project,
      'marquee-snapshot-second',
      { two: 0, three: 0 },
      {
        start: 1_200 as Tick,
      },
    );
    const bindings = mapPointerContext(
      mapPointerContext(
        DEFAULT_APP_CONFIG.mouse.bindings,
        'roll-empty',
        (binding) =>
          binding.trigger.kind === 'click' && binding.trigger.button === 'left'
            ? null
            : binding,
      ),
      'roll-empty',
      (binding) =>
        binding.trigger.kind === 'drag' && binding.trigger.button === 'left'
          ? null
          : binding,
    ).concat([
      {
        contexts: ['roll-empty'] as const,
        trigger: { kind: 'click' as const, button: 'left' as const },
        modifiers: ['shift' as const],
        action: { kind: 'input-note' as const },
      },
      {
        contexts: ['roll-empty'] as const,
        trigger: { kind: 'drag' as const, button: 'left' as const },
        modifiers: [],
        action: { kind: 'marquee' as const },
      },
    ]);
    const pressModifiers = DEFAULT_APP_CONFIG.mouse.gestureModifiers;
    const editor = createRuntime({
      project: { ...project, notes: [first, second] },
      session: {
        ...createDefaultSession(project),
        selection: [first.id],
      },
      config: {
        ...DEFAULT_APP_CONFIG,
        mouse: {
          ...DEFAULT_APP_CONFIG.mouse,
          bindings,
          gestureModifiers: pressModifiers,
        },
      },
    });
    const note = editor
      .getSnapshot()
      .scene.roll.notes.find(({ id }) => id === second.id);
    if (note === undefined) throw new Error('Marquee note is not visible');
    const start = {
      x: note.rect.x - 16,
      y: note.rect.y - 16,
    };
    const end = {
      x: note.rect.x + note.rect.width + 16,
      y: note.rect.y + note.rect.height + 16,
    };
    dispatch(editor, {
      type: 'pointer-down',
      area: 'roll',
      point: start,
      pointerId: 135,
      button: 'left',
      buttons: 1,
      modifiers: { shift: true },
    });
    const changedGestures = mapGestureScope(
      pressModifiers,
      'marquee',
      (binding) =>
        binding.modifiers.length === 1 && binding.modifiers[0] === 'shift'
          ? {
              ...binding,
              effect: {
                kind: 'selection' as const,
                operation: 'remove' as const,
              },
            }
          : binding,
    );
    const changedBindings = mapPointerContext(
      bindings,
      'roll-empty',
      (binding) =>
        binding.trigger.kind === 'drag' && binding.trigger.button === 'left'
          ? { ...binding, modifiers: ['shift' as const] }
          : binding,
    );
    dispatch(editor, {
      type: 'update-mouse',
      patch: {
        bindings: changedBindings,
        gestureModifiers: changedGestures,
      },
    });
    dispatch(editor, {
      type: 'pointer-move',
      point: end,
      pointerId: 135,
      buttons: 1,
      modifiers: { shift: true },
    });
    dispatch(editor, {
      type: 'pointer-up',
      point: end,
      pointerId: 135,
      buttons: 0,
      modifiers: { shift: true },
    });
    expect(editor.getSnapshot().editor.session.selection).toEqual([
      first.id,
      second.id,
    ]);
    editor.dispose();
  });

  test('cancels added right-button chords reported on move and swallows remaining release', () => {
    const editor = createRuntime();
    const key = editor
      .getSnapshot()
      .scene.keyboard.keys.find(({ step }) => step === 0);
    if (key === undefined) throw new Error('Keyboard key is missing');
    const point = { x: key.rect.x + 2, y: key.centerY };
    dispatch(editor, {
      type: 'pointer-down',
      area: 'keyboard',
      point,
      pointerId: 127,
      button: 'left',
      buttons: 1,
    });
    dispatch(editor, {
      type: 'pointer-move',
      point,
      pointerId: 127,
      buttons: 3,
    });
    expect(editor.getSnapshot().gestureActive).toBe(false);
    dispatch(editor, {
      type: 'pointer-up',
      point,
      pointerId: 127,
      buttons: 2,
    });
    dispatch(editor, {
      type: 'pointer-up',
      point,
      pointerId: 127,
      buttons: 0,
    });
    expect(editor.getSnapshot().editor.project.notes).toHaveLength(0);
    expect(editor.getSnapshot().editor.history.past).toHaveLength(0);
    editor.dispose();
  });

  test('selects the same editable pitches from a Tonnetz node as from a key', () => {
    const project = createDefaultProject();
    const note = noteFor(project, 'tonnetz-select', { two: 0, three: 0 });
    const bindings = DEFAULT_APP_CONFIG.mouse.bindings.concat([
      {
        contexts: ['tonnetz-node'] as const,
        trigger: { kind: 'click' as const, button: 'left' as const },
        modifiers: ['ctrl' as const],
        action: { kind: 'select' as const, operation: 'replace' as const },
      },
    ]);
    const editor = createRuntime({
      project: { ...project, notes: [note] },
      config: {
        ...DEFAULT_APP_CONFIG,
        mouse: { ...DEFAULT_APP_CONFIG.mouse, bindings },
      },
    });
    const node = editor
      .getSnapshot()
      .scene.tonnetz.nodes.find(
        ({ step, pitch }) => step === 0 && pitch.two === 0 && pitch.three === 0,
      );
    if (node === undefined) throw new Error('Target Tonnetz node is missing');
    dispatch(editor, {
      type: 'pointer-down',
      area: 'tonnetz',
      point: node.center,
      pointerId: 128,
      button: 'left',
      buttons: 1,
      modifiers: { ctrl: true },
    });
    dispatch(editor, {
      type: 'pointer-up',
      point: node.center,
      pointerId: 128,
      buttons: 0,
      modifiers: { ctrl: true },
    });
    expect(editor.getSnapshot().editor.session.selection).toEqual([note.id]);
    editor.dispose();
  });
});
