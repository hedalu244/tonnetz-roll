import { memo } from 'react';
import type { Keymap } from '../../application/config';
import type { EditorIntent } from '../../application/interaction';
import type { JSX } from 'react';
import { Icon } from '../Icon';
import { shortcutTitle } from '../keyLabel';

type TransportControlsProps = Readonly<{
  keymap: Keymap;
  playing: boolean;
  recording: boolean;
  loopEnabled: boolean;
  metronomeEnabled: boolean;
  followPlayback: 'on' | 'suspended' | 'off';
  followPlaybackPreference: boolean;
  onIntent: (intent: EditorIntent) => void;
}>;

export const TransportControls = memo(function TransportControls({
  keymap,
  playing,
  recording,
  loopEnabled,
  metronomeEnabled,
  followPlayback,
  followPlaybackPreference,
  onIntent,
}: TransportControlsProps): JSX.Element {
  const playLabel = playing ? '停止' : '再生';
  return (
    <>
      <button
        type="button"
        className="icon-button"
        aria-label="曲の先頭へ"
        title={shortcutTitle('曲の先頭へ', keymap, 'head-start')}
        onClick={() => onIntent({ type: 'shortcut', command: 'head-start' })}
      >
        <Icon name="skip-start" />
      </button>
      <button
        type="button"
        className="icon-button"
        aria-label="前の小節へ"
        title={shortcutTitle('前の小節へ', keymap, 'head-previous-bar')}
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
        title={shortcutTitle(playLabel, keymap, 'toggle-playback')}
        onClick={() =>
          onIntent({ type: 'shortcut', command: 'toggle-playback' })
        }
      >
        <Icon name={playing ? 'stop' : 'play'} />
      </button>
      <button
        type="button"
        className="icon-button toggle-button record-button"
        aria-label="録音"
        title={shortcutTitle('録音', keymap, 'toggle-recording')}
        aria-pressed={recording}
        onClick={() =>
          onIntent({ type: 'shortcut', command: 'toggle-recording' })
        }
      >
        <Icon name="record" />
      </button>
      <button
        type="button"
        className="icon-button"
        aria-label="次の小節へ"
        title={shortcutTitle('次の小節へ', keymap, 'head-next-bar')}
        onClick={() => onIntent({ type: 'shortcut', command: 'head-next-bar' })}
      >
        <Icon name="next-bar" />
      </button>
      <button
        type="button"
        className="icon-button"
        aria-label="曲の末尾へ"
        title={shortcutTitle('曲の末尾へ', keymap, 'head-end')}
        onClick={() => onIntent({ type: 'shortcut', command: 'head-end' })}
      >
        <Icon name="skip-end" />
      </button>
      <button
        type="button"
        className="icon-button toggle-button"
        aria-label="ループ"
        title={shortcutTitle('ループ', keymap, 'toggle-loop')}
        aria-pressed={loopEnabled}
        onClick={() => onIntent({ type: 'shortcut', command: 'toggle-loop' })}
      >
        <Icon name="loop" />
      </button>
      <button
        type="button"
        className="icon-button toggle-button"
        aria-label="メトロノーム"
        title={shortcutTitle('メトロノーム', keymap, 'toggle-metronome')}
        aria-pressed={metronomeEnabled}
        onClick={() =>
          onIntent({ type: 'shortcut', command: 'toggle-metronome' })
        }
      >
        <Icon name="metronome" />
      </button>
      <button
        type="button"
        className="toggle-button"
        aria-pressed={followPlayback !== 'off'}
        data-follow-state={followPlayback}
        title={
          followPlayback === 'suspended'
            ? '追従を再開する'
            : '再生ヘッドに表示を追従させる'
        }
        onClick={() =>
          followPlayback === 'suspended'
            ? onIntent({ type: 'resume-follow-playback' })
            : onIntent({
                type: 'set-follow-playback',
                value: !followPlaybackPreference,
              })
        }
      >
        {followPlayback === 'suspended' ? '追従を再開' : '追従'}
      </button>
    </>
  );
});
