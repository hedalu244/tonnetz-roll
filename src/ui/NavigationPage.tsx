import type {
  ConfigPatch,
  MousePreferences,
  PointerNavigationPreferences,
} from '../application/config';
import type { EditorIntent } from '../application/interaction';
import { NumericField } from './NumericField';
import {
  NumberControl,
  ResetButton,
  SelectControl,
  SettingRow,
} from './SettingControls';
import type { Choice } from './SettingControls';

type Props = Readonly<{
  mouse: MousePreferences;
  defaultMouse: MousePreferences;
  onIntent: (intent: EditorIntent) => void;
}>;
type NavigationPatch = NonNullable<
  NonNullable<ConfigPatch['mouse']>['navigation']
>;
type AxisResponse = PointerNavigationPreferences['scroll']['time'];

const TIME_ZOOM_ANCHOR = [
  { value: 'pointer', label: 'ポインタの位置' },
  { value: 'edit-head', label: '編集ヘッド' },
  { value: 'center', label: '表示の中央' },
] as const satisfies readonly Choice<
  PointerNavigationPreferences['timeZoomAnchor']
>[];
const PITCH_ZOOM_ANCHOR = [
  { value: 'pointer', label: 'ポインタの位置' },
  { value: 'center', label: '表示の中央' },
] as const satisfies readonly Choice<
  PointerNavigationPreferences['pitchZoomAnchor']
>[];
const FOLLOW_RESUME = [
  { value: 'operation', label: '操作を終えたとき' },
  { value: 'stop', label: '再生を止めたときか手動で再開したとき' },
  { value: 'manual', label: '手動で再開したときだけ' },
] as const satisfies readonly Choice<
  PointerNavigationPreferences['followResume']
>[];

function AxisResponseControl({
  operation,
  axis,
  response,
  onGain,
  onReverse,
}: Readonly<{
  operation: string;
  axis: string;
  response: AxisResponse;
  onGain: (value: number) => void;
  onReverse: (value: boolean) => void;
}>) {
  const label = `${operation}・${axis}`;
  return (
    <td>
      <div className="navigation-axis-cell">
        <NumericField
          label={`${label}の感度`}
          displayLabel=""
          value={response.gain}
          onCommit={onGain}
        />
        <label className="navigation-axis-reverse">
          <input
            type="checkbox"
            aria-label={`${label}を反転`}
            checked={response.reverse}
            onChange={(event) => onReverse(event.currentTarget.checked)}
          />
          <span>反転</span>
        </label>
      </div>
    </td>
  );
}

export function NavigationPage({ mouse, defaultMouse, onIntent }: Props) {
  const navigation = mouse.navigation;
  const defaultNavigation = defaultMouse.navigation;
  const updateNavigation = (patch: NavigationPatch) =>
    onIntent({ type: 'update-mouse', patch: { navigation: patch } });
  const axisResponses = [
    [navigation.scroll.time, defaultNavigation.scroll.time],
    [navigation.scroll.pitch, defaultNavigation.scroll.pitch],
    [navigation.scroll.tonnetz, defaultNavigation.scroll.tonnetz],
    [navigation.pan.time, defaultNavigation.pan.time],
    [navigation.pan.pitch, defaultNavigation.pan.pitch],
    [navigation.pan.tonnetz, defaultNavigation.pan.tonnetz],
    [navigation.wheelZoom.time, defaultNavigation.wheelZoom.time],
    [navigation.wheelZoom.pitch, defaultNavigation.wheelZoom.pitch],
    [navigation.dragZoom.time, defaultNavigation.dragZoom.time],
    [navigation.dragZoom.pitch, defaultNavigation.dragZoom.pitch],
  ] as const;
  const axisResponsesChanged = axisResponses.some(
    ([response, defaultResponse]) =>
      response.gain !== defaultResponse.gain ||
      response.reverse !== defaultResponse.reverse,
  );
  const autoScroll = navigation.autoScroll;
  const defaultAutoScroll = defaultNavigation.autoScroll;
  const autoScrollOptions = [
    {
      label: 'ノート・変化点の移動',
      value: autoScroll.move,
      onChange: (move: boolean) => updateNavigation({ autoScroll: { move } }),
    },
    {
      label: 'ノートのリサイズ',
      value: autoScroll.resize,
      onChange: (resize: boolean) =>
        updateNavigation({ autoScroll: { resize } }),
    },
    {
      label: '矩形選択',
      value: autoScroll.marquee,
      onChange: (marquee: boolean) =>
        updateNavigation({ autoScroll: { marquee } }),
    },
    {
      label: '時間範囲選択',
      value: autoScroll.timeRange,
      onChange: (timeRange: boolean) =>
        updateNavigation({ autoScroll: { timeRange } }),
    },
    {
      label: 'ノートの直接入力',
      value: autoScroll.input,
      onChange: (input: boolean) => updateNavigation({ autoScroll: { input } }),
    },
  ];
  const autoScrollChanged =
    autoScroll.move !== defaultAutoScroll.move ||
    autoScroll.resize !== defaultAutoScroll.resize ||
    autoScroll.marquee !== defaultAutoScroll.marquee ||
    autoScroll.timeRange !== defaultAutoScroll.timeRange ||
    autoScroll.input !== defaultAutoScroll.input ||
    autoScroll.marginPx !== defaultAutoScroll.marginPx ||
    autoScroll.maxSpeedPxPerFrame !== defaultAutoScroll.maxSpeedPxPerFrame;

  return (
    <div className="navigation-page">
      <section className="operation-settings-section">
        <h3>向きと感度</h3>
        <table className="navigation-axis-table">
          <thead>
            <tr>
              <th scope="col">操作</th>
              <th scope="col">時間</th>
              <th scope="col">音高</th>
              <th scope="col">トネッツ図の横</th>
            </tr>
          </thead>
          <tbody>
            <tr>
              <th scope="row">ホイールのパン</th>
              <AxisResponseControl
                operation="ホイールのパン"
                axis="時間"
                response={navigation.scroll.time}
                onGain={(gain) =>
                  updateNavigation({ scroll: { time: { gain } } })
                }
                onReverse={(reverse) =>
                  updateNavigation({ scroll: { time: { reverse } } })
                }
              />
              <AxisResponseControl
                operation="ホイールのパン"
                axis="音高"
                response={navigation.scroll.pitch}
                onGain={(gain) =>
                  updateNavigation({ scroll: { pitch: { gain } } })
                }
                onReverse={(reverse) =>
                  updateNavigation({ scroll: { pitch: { reverse } } })
                }
              />
              <AxisResponseControl
                operation="ホイールのパン"
                axis="トネッツ図の横"
                response={navigation.scroll.tonnetz}
                onGain={(gain) =>
                  updateNavigation({ scroll: { tonnetz: { gain } } })
                }
                onReverse={(reverse) =>
                  updateNavigation({ scroll: { tonnetz: { reverse } } })
                }
              />
            </tr>
            <tr>
              <th scope="row">ドラッグのパン</th>
              <AxisResponseControl
                operation="ドラッグのパン"
                axis="時間"
                response={navigation.pan.time}
                onGain={(gain) => updateNavigation({ pan: { time: { gain } } })}
                onReverse={(reverse) =>
                  updateNavigation({ pan: { time: { reverse } } })
                }
              />
              <AxisResponseControl
                operation="ドラッグのパン"
                axis="音高"
                response={navigation.pan.pitch}
                onGain={(gain) =>
                  updateNavigation({ pan: { pitch: { gain } } })
                }
                onReverse={(reverse) =>
                  updateNavigation({ pan: { pitch: { reverse } } })
                }
              />
              <AxisResponseControl
                operation="ドラッグのパン"
                axis="トネッツ図の横"
                response={navigation.pan.tonnetz}
                onGain={(gain) =>
                  updateNavigation({ pan: { tonnetz: { gain } } })
                }
                onReverse={(reverse) =>
                  updateNavigation({ pan: { tonnetz: { reverse } } })
                }
              />
            </tr>
            <tr>
              <th scope="row">ホイールのズーム</th>
              <AxisResponseControl
                operation="ホイールのズーム"
                axis="時間"
                response={navigation.wheelZoom.time}
                onGain={(gain) =>
                  updateNavigation({ wheelZoom: { time: { gain } } })
                }
                onReverse={(reverse) =>
                  updateNavigation({
                    wheelZoom: { time: { reverse } },
                  })
                }
              />
              <AxisResponseControl
                operation="ホイールのズーム"
                axis="音高"
                response={navigation.wheelZoom.pitch}
                onGain={(gain) =>
                  updateNavigation({ wheelZoom: { pitch: { gain } } })
                }
                onReverse={(reverse) =>
                  updateNavigation({
                    wheelZoom: { pitch: { reverse } },
                  })
                }
              />
              <td />
            </tr>
            <tr>
              <th scope="row">ドラッグのズーム</th>
              <AxisResponseControl
                operation="ドラッグのズーム"
                axis="時間"
                response={navigation.dragZoom.time}
                onGain={(gain) =>
                  updateNavigation({ dragZoom: { time: { gain } } })
                }
                onReverse={(reverse) =>
                  updateNavigation({ dragZoom: { time: { reverse } } })
                }
              />
              <AxisResponseControl
                operation="ドラッグのズーム"
                axis="音高"
                response={navigation.dragZoom.pitch}
                onGain={(gain) =>
                  updateNavigation({ dragZoom: { pitch: { gain } } })
                }
                onReverse={(reverse) =>
                  updateNavigation({ dragZoom: { pitch: { reverse } } })
                }
              />
              <td />
            </tr>
          </tbody>
        </table>
        <ResetButton
          label="感度と向き"
          text="感度と向きを既定に戻す"
          className="operation-settings-row-reset navigation-axis-reset"
          disabled={!axisResponsesChanged}
          onClick={() =>
            updateNavigation({
              scroll: defaultNavigation.scroll,
              pan: defaultNavigation.pan,
              wheelZoom: defaultNavigation.wheelZoom,
              dragZoom: defaultNavigation.dragZoom,
            })
          }
        />
      </section>
      <section className="operation-settings-section">
        <h3>ズームの中心</h3>
        <div className="operation-settings-rows">
          <SelectControl
            label="時間方向"
            value={navigation.timeZoomAnchor}
            options={TIME_ZOOM_ANCHOR}
            onChange={(timeZoomAnchor) => updateNavigation({ timeZoomAnchor })}
          />
          <SelectControl
            label="音高方向"
            value={navigation.pitchZoomAnchor}
            options={PITCH_ZOOM_ANCHOR}
            onChange={(pitchZoomAnchor) =>
              updateNavigation({ pitchZoomAnchor })
            }
          />
        </div>
      </section>
      <section className="operation-settings-section">
        <h3>自動スクロール</h3>
        <div className="operation-settings-rows">
          <SettingRow
            label="自動スクロールする操作"
            description="ノートの直接入力では、音高追従のときは縦にもスクロールします。"
          >
            <div className="navigation-auto-scroll-options">
              {autoScrollOptions.map(({ label, value, onChange }) => (
                <label key={label}>
                  <input
                    type="checkbox"
                    aria-label={label}
                    checked={value}
                    onChange={(event) => onChange(event.currentTarget.checked)}
                  />
                  <span>{label}</span>
                </label>
              ))}
            </div>
          </SettingRow>
          <NumberControl
            label="スクロールが始まる端の幅 (px)"
            value={autoScroll.marginPx}
            defaultValue={defaultAutoScroll.marginPx}
            showReset={false}
            onCommit={(marginPx) =>
              updateNavigation({ autoScroll: { marginPx } })
            }
          />
          <NumberControl
            label="最大速度 (px/フレーム)"
            value={autoScroll.maxSpeedPxPerFrame}
            defaultValue={defaultAutoScroll.maxSpeedPxPerFrame}
            showReset={false}
            onCommit={(maxSpeedPxPerFrame) =>
              updateNavigation({ autoScroll: { maxSpeedPxPerFrame } })
            }
          />
          <ResetButton
            label="自動スクロール"
            text="自動スクロールを既定に戻す"
            disabled={!autoScrollChanged}
            onClick={() => updateNavigation({ autoScroll: defaultAutoScroll })}
          />
        </div>
      </section>
      <section className="operation-settings-section">
        <h3>再生の追従</h3>
        <div className="operation-settings-rows">
          <SelectControl
            label="一時停止した追従を再開するとき"
            value={navigation.followResume}
            options={FOLLOW_RESUME}
            onChange={(followResume) => updateNavigation({ followResume })}
          />
        </div>
      </section>
    </div>
  );
}
