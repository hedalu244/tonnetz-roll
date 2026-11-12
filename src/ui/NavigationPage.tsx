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
  { value: 'pointer', label: 'ポインタ' },
  { value: 'edit-head', label: '編集ヘッド' },
  { value: 'center', label: '表示中央' },
] as const satisfies readonly Choice<
  PointerNavigationPreferences['timeZoomAnchor']
>[];
const PITCH_ZOOM_ANCHOR = [
  { value: 'pointer', label: 'ポインタ' },
  { value: 'center', label: '表示中央' },
] as const satisfies readonly Choice<
  PointerNavigationPreferences['pitchZoomAnchor']
>[];
const FOLLOW_RESUME = [
  { value: 'operation', label: '操作終了' },
  { value: 'stop', label: '停止または手動再開' },
  { value: 'manual', label: '手動再開のみ' },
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
    navigation.scroll.time,
    navigation.scroll.pitch,
    navigation.scroll.tonnetz,
    navigation.pan.time,
    navigation.pan.pitch,
    navigation.pan.tonnetz,
    navigation.wheelZoom.time,
    navigation.wheelZoom.pitch,
    navigation.dragZoom.time,
    navigation.dragZoom.pitch,
  ];
  const defaultAxisResponses = [
    defaultNavigation.scroll.time,
    defaultNavigation.scroll.pitch,
    defaultNavigation.scroll.tonnetz,
    defaultNavigation.pan.time,
    defaultNavigation.pan.pitch,
    defaultNavigation.pan.tonnetz,
    defaultNavigation.wheelZoom.time,
    defaultNavigation.wheelZoom.pitch,
    defaultNavigation.dragZoom.time,
    defaultNavigation.dragZoom.pitch,
  ];
  const axisResponsesChanged = axisResponses.some((response, index) => {
    const defaultResponse = defaultAxisResponses[index];
    return (
      defaultResponse !== undefined &&
      (response.gain !== defaultResponse.gain ||
        response.reverse !== defaultResponse.reverse)
    );
  });
  const autoScroll = navigation.autoScroll;
  const defaultAutoScroll = defaultNavigation.autoScroll;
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
              <th scope="col">トネッツ横</th>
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
                axis="トネッツ横"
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
                axis="トネッツ横"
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
            label="対象"
            description="ノートの直接入力では、音高追従のときは縦にもスクロールします。"
          >
            <div className="navigation-auto-scroll-options">
              <label>
                <input
                  type="checkbox"
                  aria-label="ノートの移動"
                  checked={autoScroll.move}
                  onChange={(event) =>
                    updateNavigation({
                      autoScroll: {
                        move: event.currentTarget.checked,
                      },
                    })
                  }
                />
                <span>ノートの移動</span>
              </label>
              <label>
                <input
                  type="checkbox"
                  aria-label="ノートのリサイズ"
                  checked={autoScroll.resize}
                  onChange={(event) =>
                    updateNavigation({
                      autoScroll: {
                        resize: event.currentTarget.checked,
                      },
                    })
                  }
                />
                <span>ノートのリサイズ</span>
              </label>
              <label>
                <input
                  type="checkbox"
                  aria-label="矩形選択"
                  checked={autoScroll.marquee}
                  onChange={(event) =>
                    updateNavigation({
                      autoScroll: {
                        marquee: event.currentTarget.checked,
                      },
                    })
                  }
                />
                <span>矩形選択</span>
              </label>
              <label>
                <input
                  type="checkbox"
                  aria-label="時間範囲選択"
                  checked={autoScroll.timeRange}
                  onChange={(event) =>
                    updateNavigation({
                      autoScroll: {
                        timeRange: event.currentTarget.checked,
                      },
                    })
                  }
                />
                <span>時間範囲選択</span>
              </label>
              <label>
                <input
                  type="checkbox"
                  aria-label="ノートの直接入力"
                  checked={autoScroll.input}
                  onChange={(event) =>
                    updateNavigation({
                      autoScroll: {
                        input: event.currentTarget.checked,
                      },
                    })
                  }
                />
                <span>ノートの直接入力</span>
              </label>
            </div>
          </SettingRow>
          <NumberControl
            label="端の幅 (px)"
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
            label="操作で一時停止した追従の再開"
            value={navigation.followResume}
            options={FOLLOW_RESUME}
            onChange={(followResume) => updateNavigation({ followResume })}
          />
        </div>
      </section>
    </div>
  );
}
