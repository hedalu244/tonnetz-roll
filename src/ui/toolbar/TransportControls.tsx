import type { AppSnapshot, EditorIntent } from '../../application/interaction';

type TransportControlsProps = Readonly<{
  snapshot: AppSnapshot;
  onIntent: (intent: EditorIntent) => void;
}>;

export function TransportControls({
  snapshot,
  onIntent,
}: TransportControlsProps) {
  return (
    <>
      <button
        type="button"
        disabled={!snapshot.canUndo}
        onClick={() => onIntent({ type: 'shortcut', command: 'undo' })}
      >
        Undo
      </button>
      <button
        type="button"
        disabled={!snapshot.canRedo}
        onClick={() => onIntent({ type: 'shortcut', command: 'redo' })}
      >
        Redo
      </button>
      <button
        type="button"
        aria-pressed={snapshot.playing}
        onClick={() =>
          onIntent({ type: 'shortcut', command: 'toggle-playback' })
        }
      >
        {snapshot.playing ? '停止' : '再生'}
      </button>
      <button
        type="button"
        aria-pressed={snapshot.editor.session.loopEnabled}
        onClick={() => onIntent({ type: 'shortcut', command: 'toggle-loop' })}
      >
        ループ
      </button>
      <button
        type="button"
        aria-pressed={snapshot.editor.session.metronomeEnabled}
        onClick={() =>
          onIntent({ type: 'shortcut', command: 'toggle-metronome' })
        }
      >
        メトロノーム
      </button>
      <button
        type="button"
        aria-label="曲の先頭へ"
        onClick={() => onIntent({ type: 'shortcut', command: 'head-start' })}
      >
        ⏮
      </button>
      <button
        type="button"
        aria-label="前の小節へ"
        onClick={() =>
          onIntent({ type: 'shortcut', command: 'head-previous-bar' })
        }
      >
        ◀|
      </button>
      <button
        type="button"
        aria-label="次の小節へ"
        onClick={() => onIntent({ type: 'shortcut', command: 'head-next-bar' })}
      >
        |▶
      </button>
      <button
        type="button"
        aria-label="曲の末尾へ"
        onClick={() => onIntent({ type: 'shortcut', command: 'head-end' })}
      >
        ⏭
      </button>
      <button
        type="button"
        aria-pressed={snapshot.followPlayback !== 'off'}
        data-follow-state={snapshot.followPlayback}
        onClick={() =>
          snapshot.followPlayback === 'suspended'
            ? onIntent({ type: 'resume-follow-playback' })
            : onIntent({
                type: 'set-follow-playback',
                value: !snapshot.editor.session.followPlayback,
              })
        }
      >
        追従:{' '}
        {snapshot.followPlayback === 'suspended'
          ? '一時停止'
          : snapshot.followPlayback === 'on'
            ? 'ON'
            : 'OFF'}
      </button>
      <button
        type="button"
        aria-pressed={snapshot.editor.session.velocityLaneVisible}
        onClick={() =>
          onIntent({
            type: 'set-velocity-lane-visible',
            value: !snapshot.editor.session.velocityLaneVisible,
          })
        }
      >
        ベロシティ
      </button>
    </>
  );
}
