import type { EditorIntent } from '../application/interaction';
import type { MousePreferences } from '../application/config';
import type { EditorRuntimeContext } from './context';

export type FollowResumeRule = 'operation' | 'stop' | 'manual';

type FollowDependencies = Readonly<{
  context: EditorRuntimeContext;
  isPlaying(): boolean;
  mouse(): MousePreferences;
}>;

export function createFollow(dependencies: FollowDependencies) {
  const { context } = dependencies;
  let suspension: FollowResumeRule | null = null;
  let suspendedDuringDispatch = false;

  function suspendFollowPlayback(): void {
    if (
      suspension !== null ||
      !dependencies.isPlaying() ||
      !context.state.editor.session.followPlayback
    )
      return;
    suspension = dependencies.mouse().navigation.followResume;
    suspendedDuringDispatch = true;
  }

  function beforeIntent(intent: EditorIntent): void {
    if (
      intent.type === 'zoom-time' ||
      intent.type === 'zoom-pitch' ||
      intent.type === 'scroll-to' ||
      intent.type === 'scroll-time' ||
      intent.type === 'scroll-pitch' ||
      intent.type === 'pan-tonnetz' ||
      (intent.type === 'shortcut' && intent.command === 'fit-song')
    )
      suspendFollowPlayback();
  }

  function afterDispatch(wasGestureActive: boolean): void {
    const isGestureActiveAfter = context.isGestureActive();
    if (!wasGestureActive && isGestureActiveAfter) suspendFollowPlayback();
    if (
      suspension === 'operation' &&
      ((!isGestureActiveAfter && suspendedDuringDispatch) ||
        (wasGestureActive && !isGestureActiveAfter))
    )
      suspension = null;
  }

  function handleIntent(intent: EditorIntent): boolean {
    if (intent.type === 'set-follow-playback') {
      if (!intent.value) suspension = null;
      context.updateSession({ followPlayback: intent.value });
      return true;
    }
    if (intent.type === 'resume-follow-playback') {
      if (context.state.editor.session.followPlayback) suspension = null;
      return true;
    }
    return false;
  }

  return Object.freeze({
    suspension: () => suspension,
    isSuspended: () => suspension !== null,
    suspendFollowPlayback,
    beforeIntent,
    afterDispatch,
    beginDispatch(): boolean {
      const wasGestureActive = context.isGestureActive();
      suspendedDuringDispatch = false;
      return wasGestureActive;
    },
    onPlaybackStopped(): void {
      if (suspension === 'stop') suspension = null;
    },
    clear(): void {
      suspension = null;
    },
    handleIntent,
  });
}
