import type { AppSnapshot, EditorIntent } from '../../application/interaction';
import { ToolbarMenu } from './ToolbarMenu';

type FileMenuProps = Readonly<{
  snapshot: AppSnapshot;
  onIntent: (intent: EditorIntent) => void;
}>;

export function FileMenu({ snapshot, onIntent }: FileMenuProps) {
  return (
    <ToolbarMenu label="ファイル">
      {(close) => {
        const runFileIntent = (intent: EditorIntent) => {
          close();
          onIntent(intent);
        };

        return (
          <>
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
          </>
        );
      }}
    </ToolbarMenu>
  );
}
