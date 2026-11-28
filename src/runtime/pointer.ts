import { scrollExtents } from '../application/editor';
import type {
  AppSnapshot,
  AuditionRequest,
  CancelReason,
  EditorIntent,
} from '../application/interaction';
import type { MousePreferences, ShortcutCommand } from '../application/config';
import type { EditorScene } from '../application/scene';
import type { Point, Rect } from '../core/geometry';
import type { NoteId, Tick } from '../core/model';
import { createPointerActions } from './pointer-actions';
import { createPointerAutoScroll } from './pointer-auto-scroll';
import { createPointerGesture } from './pointer-gesture';
import type { GestureActionInput } from './pointer-gesture';
import { createPointerGestureStart } from './pointer-gesture-start';
import { createPointerNavigation } from './pointer-navigation';
import { createPointerPressLifecycle } from './pointer-press-lifecycle';
import { createPointerWheel } from './pointer-wheel';
import type { EditorRuntimeContext } from './context';
import type { createHead } from './head';
import type { createNoteCommands } from './note-commands';
import type { createTracks } from './tracks';

type PointerDependencies = Readonly<{
  head: Pick<
    ReturnType<typeof createHead>,
    | 'beginScrub'
    | 'isScrubbing'
    | 'moveHead'
    | 'moveScrub'
    | 'endScrub'
    | 'cancelHeadScrub'
  >;
  notes: Pick<
    ReturnType<typeof createNoteCommands>,
    'noteEditTargets' | 'makeNoteIds' | 'changeVelocity'
  >;
  tracks: Pick<ReturnType<typeof createTracks>, 'trackOf'>;
  getSnapshot(): AppSnapshot;
  makeScene(): EditorScene;
  handleAudition(request: AuditionRequest | null): void;
  viewportContext(): Parameters<typeof scrollExtents>[1];
  mouse(): MousePreferences;
  openContextMenu(point: Point, targetId: NoteId | null): void;
  runShortcut(command: ShortcutCommand): void;
  suspendFollowPlayback(): void;
  isPlaying(): boolean;
  seekPlayback(head: Tick): boolean;
}>;

export function createPointer(
  context: EditorRuntimeContext,
  dependencies: PointerDependencies,
): Readonly<{
  marquee(): Rect | null;
  applyGestureInput(input: GestureActionInput): void;
  cancelGesture(reason: CancelReason): void;
  clearPress(): void;
  isNavigationActive(): boolean;
  gestureOverlapPolicy(): MousePreferences['editing']['overlap'] | null;
  handleIntent(intent: EditorIntent): boolean;
}> {
  const autoScroll = createPointerAutoScroll(context, {
    makeScene: dependencies.makeScene,
    viewportContext: dependencies.viewportContext,
    onStartFailed(): void {
      context.addNotice('自動スクロールを開始できませんでした。');
    },
  });
  const gesture = createPointerGesture(context, {
    handleAudition: dependencies.handleAudition,
    stopAutoScroll: autoScroll.stop,
    prepareAutoScrollInput: autoScroll.prepareInput,
    adjustAutoScrollMarquee: autoScroll.adjustMarquee,
    isPlaying: dependencies.isPlaying,
    seekPlayback: dependencies.seekPlayback,
  });
  const navigation = createPointerNavigation(context, {
    viewportContext: dependencies.viewportContext,
    gesture,
  });
  const wheel = createPointerWheel(context, {
    getSnapshot: dependencies.getSnapshot,
    mouse: dependencies.mouse,
    navigation,
    notes: dependencies.notes,
    suspendFollowPlayback: dependencies.suspendFollowPlayback,
  });
  const gestureStart = createPointerGestureStart(context, {
    gesture,
    autoScroll,
    notes: dependencies.notes,
    tracks: dependencies.tracks,
    handleAudition: dependencies.handleAudition,
    viewportContext: dependencies.viewportContext,
  });
  const actions = createPointerActions(context, {
    head: dependencies.head,
    tracks: dependencies.tracks,
    openContextMenu: dependencies.openContextMenu,
    runShortcut: dependencies.runShortcut,
    snapPolicy: gestureStart.snapPolicy,
    beginInputAndEnd: gestureStart.beginInputAndEnd,
  });
  const pressLifecycle = createPointerPressLifecycle({
    context,
    mouse: dependencies.mouse,
    getSnapshot: dependencies.getSnapshot,
    head: dependencies.head,
    gesture,
    navigation,
    resetVelocityWheel: wheel.reset,
    gestureStart,
    actions,
  });

  function handleIntent(intent: EditorIntent): boolean {
    if (intent.type === 'pointer-wheel') {
      wheel.handle(intent);
      return true;
    }
    return pressLifecycle.handleIntent(intent);
  }

  return Object.freeze({
    marquee: gesture.marquee,
    applyGestureInput: gesture.apply,
    cancelGesture: pressLifecycle.cancelGesture,
    clearPress: pressLifecycle.clearPress,
    isNavigationActive: navigation.isActive,
    gestureOverlapPolicy: gesture.overlapPolicy,
    handleIntent,
  });
}
