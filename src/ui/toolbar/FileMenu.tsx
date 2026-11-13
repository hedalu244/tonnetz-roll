import { useRef } from 'react';
import type { AppSnapshot, EditorIntent } from '../../application/interaction';

type FileMenuProps = Readonly<{
  snapshot: AppSnapshot;
  onIntent: (intent: EditorIntent) => void;
}>;

export function FileMenu({ snapshot, onIntent }: FileMenuProps) {
  const fileMenu = useRef<HTMLDetailsElement>(null);
  const runFileIntent = (intent: EditorIntent) => {
    if (fileMenu.current !== null) fileMenu.current.open = false;
    onIntent(intent);
  };

  return (
    <details className="toolbar-menu" ref={fileMenu}>
      <summary>ファイル</summary>
      <div className="toolbar-menu-items">
        <button
          type="button"
          onClick={() => runFileIntent({ type: 'new-project' })}
        >
          新規
        </button>
        <button
          type="button"
          onClick={() => runFileIntent({ type: 'open-project' })}
        >
          開く
        </button>
        <button
          type="button"
          onClick={() => runFileIntent({ type: 'save-project' })}
        >
          保存
        </button>
        <button
          type="button"
          onClick={() => runFileIntent({ type: 'save-project-as' })}
        >
          別名で保存
        </button>
        <button
          type="button"
          disabled={snapshot.loading}
          onClick={() => runFileIntent({ type: 'open-midi' })}
        >
          MIDI読み込み
        </button>
        <button
          type="button"
          onClick={() => runFileIntent({ type: 'export-midi' })}
        >
          MIDI書き出し
        </button>
      </div>
    </details>
  );
}
