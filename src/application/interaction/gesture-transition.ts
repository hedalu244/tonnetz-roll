import type {
  AuditionRequest,
  GestureState,
  GestureTransition,
} from './gesture-types';

export const IDLE_STATE: GestureState = Object.freeze({ status: 'idle' });
export const FINISH_AUDITION: AuditionRequest = Object.freeze({
  type: 'stop',
  mode: 'finish',
});
export const CUT_AUDITION: AuditionRequest = Object.freeze({
  type: 'stop',
  mode: 'cut',
});

export function transition(
  state: GestureState,
  commit: GestureTransition['commit'] = null,
  audition: AuditionRequest | null = null,
): GestureTransition {
  return Object.freeze({ state, commit, audition });
}
