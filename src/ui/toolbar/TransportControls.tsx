import type { AppSnapshot, EditorIntent } from '../../application/interaction';
import type { JSX } from 'react';
import { Icon } from '../Icon';
import { shortcutTitle } from '../keyLabel';

type TransportControlsProps = Readonly<{
  snapshot: AppSnapshot;
  onIntent: (intent: EditorIntent) => void;
}>;

export function TransportControls({
  snapshot,
  onIntent,
}: TransportControlsProps): JSX.Element {
  const playLabel = snapshot.playing ? '停止' : '再生';
  return (
    <>
      <button
        type="button"
        className="icon-button"
        aria-label="曲の先頭へ"
        title={shortcutTitle('曲の先頭へ', snapshot.keymap, 'head-start')}
        onClick={() => onIntent({ type: 'shortcut', command: 'head-start' })}
      >
        <Icon name="skip-start" />
      </button>
      <button
        type="button"
        className="icon-button"
        aria-label="前の小節へ"
        title={shortcutTitle(
          '前の小節へ',
          snapshot.keymap,
          'head-previous-bar',
        )}
        onClick={() =>
          onIntent({ type: 'shortcut', command: 'head-previous-bar' })
        }
      >
        <Icon name="previous-bar" />
      </button>
      <button
        type="button"
        className="icon-button"
        aria-label={playLabel}
        title={shortcutTitle(playLabel, snapshot.keymap, 'toggle-playback')}
        onClick={() =>
          onIntent({ type: 'shortcut', command: 'toggle-playback' })
        }
      >
        <Icon name={snapshot.playing ? 'stop' : 'play'} />
      </button>
      <button
        type="button"
        className="icon-button"
        aria-label="次の小節へ"
        title={shortcutTitle('次の小節へ', snapshot.keymap, 'head-next-bar')}
        onClick={() => onIntent({ type: 'shortcut', command: 'head-next-bar' })}
      >
        <Icon name="next-bar" />
      </button>
      <button
        type="button"
        className="icon-button"
        aria-label="曲の末尾へ"
        title={shortcutTitle('曲の末尾へ', snapshot.keymap, 'head-end')}
        onClick={() => onIntent({ type: 'shortcut', command: 'head-end' })}
      >
        <Icon name="skip-end" />
      </button>
      <button
        type="button"
        className="icon-button"
        aria-label="ループ"
        title={shortcutTitle('ループ', snapshot.keymap, 'toggle-loop')}
        aria-pressed={snapshot.editor.session.loopEnabled}
        onClick={() => onIntent({ type: 'shortcut', command: 'toggle-loop' })}
      >
        <Icon name="loop" />
      </button>
      <button
        type="button"
        className="icon-button"
        aria-label="メトロノーム"
        title={shortcutTitle(
          'メトロノーム',
          snapshot.keymap,
          'toggle-metronome',
        )}
        aria-pressed={snapshot.editor.session.metronomeEnabled}
        onClick={() =>
          onIntent({ type: 'shortcut', command: 'toggle-metronome' })
        }
      >
        <Icon name="metronome" />
      </button>
      <button
        type="button"
        aria-pressed={snapshot.followPlayback !== 'off'}
        data-follow-state={snapshot.followPlayback}
        title={
          snapshot.followPlayback === 'suspended'
            ? '追従を再開する'
            : '再生ヘッドに表示を追従させる'
        }
        onClick={() =>
          snapshot.followPlayback === 'suspended'
            ? onIntent({ type: 'resume-follow-playback' })
            : onIntent({
                type: 'set-follow-playback',
                value: !snapshot.editor.session.followPlayback,
              })
        }
      >
        {snapshot.followPlayback === 'suspended' ? '追従を再開' : '追従'}
      </button>
    </>
  );
}
