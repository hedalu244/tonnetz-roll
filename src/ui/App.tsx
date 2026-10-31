import { useMemo } from 'react';
import type { Project } from '../core/model';
import type { MidiPitchReference } from '../core/pitch';
import type { EditorSession } from '../application/editor';
import { buildScene } from '../application/scene';
import type { ViewConfig } from '../application/config';
import { EditorView } from './EditorView';
import { useElementSize } from './useElementSize';

export type AppProps = Readonly<{
  project: Project;
  session: EditorSession;
  view: ViewConfig;
  midiReference: MidiPitchReference;
}>;

const NO_AUDITION = Object.freeze([]);

export function App({ project, session, view, midiReference }: AppProps) {
  const { ref, size } = useElementSize<HTMLDivElement>();
  const scene = useMemo(
    () =>
      buildScene({
        project,
        session,
        preview: null,
        auditionMidi: NO_AUDITION,
        displayHead: session.editHead,
        playHead: null,
        view,
        midiReference,
        size,
      }),
    [project, session, view, midiReference, size],
  );

  return (
    <main className="app-shell">
      <header className="toolbar">
        <h1>Tonnetz Roll</h1>
        <div className="head-status">
          編集ヘッド <output aria-live="polite">{scene.editHead.label}</output>
        </div>
      </header>
      <div className="editor-frame" ref={ref}>
        <EditorView scene={scene} />
      </div>
    </main>
  );
}
