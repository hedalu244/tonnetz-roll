import type { EditorRuntimeState } from './state';
import type { EditorInitialState, EditorPorts } from './state';
import type { Notice } from '../application/interaction';
import type { EditorSession } from '../application/editor';
import type { LayoutPreferences, ViewConfig } from '../application/config';
import type { PitchSystem } from '../core/pitch';

export type { EditorInitialState, EditorPorts } from './state';

export type EditorRuntimeContext = {
  readonly initial: EditorInitialState;
  readonly ports: EditorPorts;
  readonly state: EditorRuntimeState;
  layoutPreferences(): LayoutPreferences;
  viewConfig(): ViewConfig;
  pitchSystem(): PitchSystem;
  addNotice(message: string, severity?: Notice['severity']): void;
  publishSnapshot(): void;
  updateSession(changes: Partial<EditorSession>): void;
  isGestureActive(): boolean;
};
