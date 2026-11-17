# Tonnetz Roll 基本設計

この文書は技術選定、モジュール境界、設定方針を定める。全体の案内は [plan.md](plan.md)、仕様は [spec.md](spec.md)、公開型と契約は [contracts.md](contracts.md) を参照する。

<a id="section-2"></a>
## 2. 技術選定

| 領域 | 採用 | 理由と適用範囲 |
| --- | --- | --- |
| 実行環境 | デスクトップブラウザを先行。基準環境はWindows上のChromium系ブラウザ | 配布・試行の手間を減らす。バックエンド、ログイン、クラウド同期は対象外 |
| 言語 | TypeScript、`strict`、`noUncheckedIndexedAccess`、`exactOptionalPropertyTypes` | 単位と境界を型で分ける。[公式設定資料](https://www.typescriptlang.org/tsconfig/) |
| UI | React + Vite。通常のHTML/CSSとSVG | 設定・ツールバーはHTML、3つの編集領域はSVG。ピュアな描画と副作用を分離しやすい。[Reactの純粋性](https://react.dev/learn/keeping-components-pure)、[Vite](https://vite.dev/guide/) |
| 状態管理 | React外の小さなストア + 純粋な状態遷移。Reactとは `useSyncExternalStore` で接続 | ドメインをフックやグローバル変数に閉じ込めない |
| 描画 | SVG。表示範囲だけを描画 | 座標・ノード・プレビューの対応を調整しやすい。描画エンジンはドメインに露出させない |
| 入力 | Pointer Events + pointer capture、意味ベースのキーボードコマンド | 領域をまたぐドラッグとキャンセルを統一する。[Pointer Events仕様](https://www.w3.org/TR/pointerevents3/) |
| 音声 | Web Audio APIの簡単な多声音源 | 音高・和音・長さが確認できればよい。音源ライブラリ、サンプル配信、AudioWorkletは必要になってから採用。[仕様](https://www.w3.org/TR/webaudio/) |
| マスターファイル | バージョン付きJSON、Zodによる境界検証 | 座標・音律・プロジェクト情報を保存し、MIDIを正本にしない。ZodはI/O・設定境界に限定。[公式資料](https://zod.dev/) |
| MIDIファイル | `midi-file` をアダプタ内で使用 | SMFのパース・バイト列生成を任せ、音楽的解釈・対応範囲・損失の扱いは自分たちの契約とする。[公開API](https://github.com/carter-thaxton/midi-file) |
| MIDIデバイス | Web MIDI API | ファイル入出力とは独立。利用可否・接続許可を実行時に確認する。[仕様](https://www.w3.org/TR/webmidi/) |
| テスト | Vitest + fast-check、重要な操作経路のみPlaywright | 純粋な契約・数学的性質・ブラウザ操作を分担。[Vitest](https://vitest.dev/guide/)、[fast-check](https://fast-check.dev/docs/introduction/)、[Playwright](https://playwright.dev/docs/intro) |
| 品質・依存管理 | ESLint、Prettier、dependency-cruiser、npm、lockfile | 単一パッケージ。公開境界をlintで制約。Node.jsと依存の版は、Node指定・`packageManager`・lockfileで固定している |
| デスクトップ | 候補をTauri 2とする | WebのUIとコアを共有し、ファイル・CLI・必要ならMIDIをネイティブ側へ置き換える。採用確定は対象OSでの音声・MIDI・DAW連携の検証後。[公式資料](https://v2.tauri.app/start/) |

<a id="section-4"></a>
## 4. 音律・座標・投影

<a id="section-4-1"></a>
### 4.1 harmonic-matrixから引き継ぐモデル

整数座標 `(m, n)` の周波数を `baseFreq * P^m * Q^n` とする乗法モデルと、座標の平面表示を別の線形変換で扱う分離を出発点とする。共通のステップ比 `S` があり `P = S^p`、`Q = S^q` と表現できる場合だけ、ステップは `pm + qn` になる。純正律ではステップがなく、周波数は引き続き計算できる。

本プロジェクトでは次の3つを混同しない。

1. **音楽上の整数座標** `LatticeCoord` と、それがどの基底に属するか。
2. **現在の音律**による座標から周波数・ステップへの写像。
3. **表示**による座標から画面への写像。外部音高からの代表元選択にも、その時点の表示の横方向を明示的に渡す。

基準となる純正律の生成元は2・3に固定する。短3度・長3度等の座標を使う場合は、それぞれの生成元が2・3の指数で何を表すかを基底の定義に保持する。12平均律で同音になったという理由で座標を同一視しない。ただし、この純正律上の意味を代表元の優先順位には使用しない。

<a id="section-4-2"></a>
### 4.2 初期の12平均律と画面座標

初期基底は短3度方向 `u` と長3度方向 `v`。原点はC4、MIDIノート60とし、音高ステップは次のとおり。

```text
n = n0 + 3u + 4v
X = 4u - 3v
screenX = tonnetzOriginX + pitchRowHeight * X
screenY = pitchOriginY - pitchRowHeight * (n - pitchOriginNote)
```

初期状態では基底の画面ベクトルは `(4h, -3h)` と `(-3h, -4h)`。内積は0であり、短3度・長3度方向を直交化しつつ、画面の縦位置を鍵盤・ピアノロールの音高に一致させられる。`3`、`4`、原点、倍率はプリセットのデータとし、描画関数に埋め込まない。

この節の `X` は初期表示での横座標であり、第4.4節の代表元選択にも用いる。表示のシアー・基底変更によって、新しく選ばれる代表元は変わり得る。縦方向が音楽的に同調性のある方向として見やすいかは、表示プリセット・表示基底を選ぶ側の責務とする。

トネッツの辺は初期プリセットで `±(1,0)`、`±(0,1)`、`±(1,1)` とする。最後の辺は完全5度であり、三角形の頂点が短三和音・長三和音に対応する。

3×4の反復はピッチクラス表示の性質である。`(u+4,v)` や `(u,v+3)` は1オクターブ上がるため、絶対音高を扱うデータを12ノードに丸めない。無限の整数格子をモデルとし、画面に必要な有限範囲だけを列挙する。

<a id="section-4-3"></a>
### 4.3 半音階へ投影できる条件

整数ステップ基底 `(a,b)` では `step = au + bv`。すべての整数音高に届く条件は `gcd(|a|, |b|) = 1`。ピッチクラスだけを覆う条件 `gcd(a,b,12) = 1` では、オクターブを含むすべての音高への到達を保証できない。

幾何については、平面基底行列 `B` が正則なら、`w^T B = (a,b)` を満たす投影 `w` を求められる。ただし、それだけで整数格子が全半音を含むとは限らない。設定検証では「平面変換の非退化」と「音高への到達可能性」を別々に検証する。

本アプリの編集画面では、最終的な縦位置は音高で拘束し、音高方向を揃える変換を通す。自由回転の分析表示を追加するなら編集表示とは別モードとする。

<a id="section-4-4"></a>
### 4.4 鍵盤・ピアノロール・MIDIからの逆写像

**入力時の表示上で、原点とのX座標の差が最小になる候補を選ぶ**。

比較するのは `abs(screenX(node)-screenX(origin))` であり、画面の左端やviewportの中心までの距離ではない。原点はプロジェクトの格子原点とする。このため、単なるパンと正の一様な横倍率変更では代表元は変わらず、図の傾き・シアー・表示基底を変えると変わり得る。

同一音高の候補に対して、原点との差を表す表示の線形形式を `X(z)` とする。同音の最小格子周期を `c` とすれば、候補 `z0+k c` の横座標は `X(z0)+k X(c)`。有効な表示では `X(c) != 0` なので、最小距離の候補を選べる。同距離なら表示上で左側、すなわち小さいXの候補を選ぶ。数値的に判別不能な退化表示はエラーとする。

初期の12平均律・表示プリセットなら、次の候補から `abs(X)` が最小のものを選ぶ。

```text
d = n - n0
u = -d + 4k
v =  d - 3k              (k は整数)
X = 4u - 3v = -7d + 25k
```

入力・読込の開始時に、読込先の基底と現在の表示設定から代表選択用の不変な射影DTOを作る。MIDIファイルの全ノートには同じスナップショットを使用し、非同期読込中の表示変更によってファイルの途中から別の規則を使わない。鍵盤・ピアノロールからの作成もジェスチャ開始時の射影を使う。トネッツ図を非表示にしていても、その時点の有効な表示設定から射影を作る。

表示設定を変えてから同じMIDIを読み直すと、保存される座標が異なることは仕様として許容する。一方、表示変更だけで既存ノートを選び直さない。トネッツ図で直接押した座標、既存ノートの時間変更、音律変更でも保存済み座標を維持する。後続の音高移動は既存座標の差分を扱い、逆操作で元の座標へ戻ることを契約にする。

縦方向が同調性のある方向に見える配置、白鍵帯・黒鍵帯の並びの見やすさは、表示プリセット・表示基底の設計と利用者のフィードバックで扱う。代表選択の正しさと、表示の音楽的な読みやすさを別々に扱う。

<a id="section-4-5"></a>
### 4.5 非12平均律への拡張境界

UI・編集・MIDI経路は12平均律に限定している。コアの音高解決は等分律と2生成元比のモデルを扱い、19平均律・`P=2,Q=3` の回帰例も持つ。以下の非12平均律の鍵盤、近似入力、調律変更UIは未実装で、P4で扱う。

一般の2生成元では、音高を対数周波数として計算する。

```text
log2(f / f0) = u * log2(P) + v * log2(Q)
```

等分律では `P = periodRatio^(a/N)`、`Q = periodRatio^(b/N)` としてステップを厳密な整数で扱える。純正律は生成元を有理比で保存し、周波数計算時だけ浮動小数点に変換する。

- ステップが存在しなくても、対数周波数という連続量への線形投影はできる。
- 純正律の整数格子が等間隔の半音階になる保証はない。一般の周波数やMIDI音高から格子点への厳密な逆写像も保証しない。
- したがって「音高に応じた高さに表示できること」と「通常の鍵盤の離散行へ厳密に入力できること」を別の能力として返す。
- MIDI非対応の音高は、既定で近いノートへ丸めて書き出さない。将来のPitch Bend/MPE等は別の出力方針として追加する。

平均律の鍵盤は、オクターブに白鍵7つ(ダイアトニック)を置いて黒鍵を挿入する形を基本に考える。全音の間の5か所に黒鍵を2つずつ入れると17平均律、さらに半音の間のシ-ドとミ-ファにも1つずつ入れると19平均律、19平均律の黒鍵を2倍にすると31平均律になる。純正律ではピアノロールのY座標を整数の行で表せないので難しい。この拡張はかなり先で優先度も低く、作曲しても演奏できる環境が少ないので、具体的な設計は着手するときに考える。

表示基底・シアーを変更するUIもP4で扱い、第4.3節の非退化・到達可能性と第4.4節の代表選択を検証する。表示の基底変更はノートに影響しない。一方、同じ座標を別の生成元・音律で解釈する操作は音楽データの変更であり、専用コマンド・Undoの対象とする。このコマンドは `EditCommand` に `set-musical-space` として追加し、必要な基底IDの付け替えを一括検証する。「周波数を保って座標を変換する」操作を追加する場合も別コマンドにし、整数格子の基底変換が厳密に可逆である条件と、変換不能なノートの扱いを明示する。

平均律を変えても保存済みの整数座標と基底の意味を保ち、代表元へ自動で移し直さない。生成元2・3の写像を変えたとき、採用中の格子が新しい音律の全ステップに到達するかは別に検証する。代表を表示Xで選べること自体は、目的音高への到達可能性を保証しない。

<a id="section-6"></a>
## 6. モジュール境界と依存方向

```mermaid
flowchart TD
  Bootstrap[composition: 構築・注入] --> UI[ui: React / SVG / 入力正規化]
  Bootstrap --> Runtime[runtime: ストア・副作用の実行]
  Bootstrap --> Adapters[adapters: 音声・ファイル・MIDI・設定保存]
  UI --> App[application: ジェスチャ・履歴・Scene・再生計画]
  UI -. 型だけ .-> Core
  Runtime --> App
  Runtime --> Ports[ports: 外部I/Oの契約]
  Runtime --> Core
  Adapters --> Ports
  Adapters --> Core[core: 音楽モデル・音律・幾何・編集・時間]
  App --> Core
  App --> Ports
  Ports --> Core
```

矢印はソースコードの依存方向で、`npm run lint` が検査する。compositionはすべてに依存できる。coreはcoreだけに依存し、React、DOM、Web Audio、タイマー、現在時刻、乱数に触れない。外部I/Oはランタイムから注入したportで実行する。

```text
src/
  core/
    model/             型・値の構築・不変条件
    pitch/             音律、音高解決、格子の逆写像
    geometry/          平面変換、音高・時間の画面座標
    edit/              確定した編集コマンド
    timeline/          ヘッドとの交差、tick・秒変換、グリッド、小節線
  application/
    interaction/       ジェスチャ、ショートカット解釈、ノートのコマンド、ステップ入力
    editor/            セッション、履歴、トランザクション、viewport、トラックの状態
    scene/             3領域共通のViewModelと当たり判定
    transport/         再生状態と発音計画
    config/            設定の解決・検証
  ports/               Audio、Timer、File、Autosave、MIDI入力、設定保存のinterface
  adapters/
    web-audio/
    browser-timers/
    smf/
    browser-files/
    browser-autosave/
    project-json/
    browser-settings/
    web-midi/
  ui/                  Reactコンポーネント、SVG、DOMイベント変換
  runtime/             ストア、effect実行、タイマー・購読の管理
  composition/         エントリポイント、既定設定、portの組み立て
tests/
  contracts/           公開API単位の振る舞い
  properties/          数学・不変性・往復変換の性質
  e2e/                 ブラウザでの重要な操作経路
  fixtures/            プロジェクト・MIDI・回帰操作列
memos/
  concept.md
  image.png
  plan.md
  tonality.md
```

これは責務の置き場所である。モジュールの外からは公開エントリだけをimportする。依存方向、循環依存、coreからのDOM・React・I/O参照をlintで検査する。

ジェスチャは `application/interaction` の中で種類ごとのファイルに分ける。1つのジェスチャを変えるときは、そのジェスチャのファイルと、振り分けの `gesture.ts` と、共有の型の `gesture-types.ts` を読めば足りるようにする。ポインタの入力からジェスチャを始めて適用するruntimeの側のファイルは[第8.7節](#section-8-7)に示す。

| ファイル | 持つもの |
| --- | --- |
| `gesture.ts` | `reduceGesture` の振り分け(種類ごとの網羅の分岐)と、snapshotが読む問い合わせ(`gestureHead`・`gesturePreviews` 等) |
| `gesture-types.ts` | ジェスチャの開始値・状態・入力・遷移の型 |
| `gesture-transition.ts`・`gesture-geometry.ts` | 遷移の組み立てと共通の値、範囲のジェスチャが共有する境界の制限 |
| `note-input-gesture.ts` | ノートの入力(プレビュー、確定) |
| `note-edit-gesture.ts` | ノートと変化点の移動、ノートのリサイズ |
| `edit-head.ts` | 編集した選択の範囲の位置と、編集した後の編集ヘッドの行き先(`headAfterEditTick`) |
| `velocity-gesture.ts` | ベロシティの値ドラッグとカーブ |
| `selection-gesture.ts` | 矩形の選択と時間範囲の選択、選択の演算、クリックの選択の規則(`selectionForOperation`) |
| `loop-range-gesture.ts` | ループ範囲 |
| `head-scrub.ts` | ヘッドのscrub |
| `editor-types.ts` | アプリ全体の意図・snapshot・controllerの型 |
| `shortcut.ts` | ショートカットの解釈 |
| `note-commands.ts`・`note-overlap.ts`・`step-input.ts` | ノートのコマンド、重なりの計画、ステップ入力 |

runtimeは、1つの意図の経路を「振り分け」と「担当の部品」と「共有の状態の型」だけで追えるように分ける。部品は自分だけが使う状態(クリップボード、通知、追従、transport、置き換え待ち、ポインタの押下など)をクロージャに持ち、複数の部品が読み書きする値だけを共有の状態に置く。

| ファイル | 持つもの |
| --- | --- |
| `runtime.ts` | `createEditor`。controllerの購読・dispatch・dispose |
| `state.ts`・`context.ts` | 共有の可変状態(`EditorRuntimeState`)と初期値、部品へ渡す `EditorRuntimeContext` |
| `modules.ts` | 部品の生成と配線、Sessionの更新(`updateSession`)、ジェスチャ中の判定 |
| `intent-router.ts` | 意図とショートカットの振り分け。複数の部品をまたぐ意図(取消、窓の非表示など)は部品の関数を順に呼ぶだけ |
| `snapshot.ts` | SceneとAppSnapshotの組み立て、変化点の状態、変更の判定(`RuntimeChangeCheckpoint`) |
| `follow.ts`・`viewport-commands.ts`・`notices.ts` | 再生の追従の一時停止と再開、視点の操作(ズーム・スクロール・パン・resize)、通知 |
| `settings.ts` | 設定の保存と、Sessionの設定を切り替える意図・ショートカット |
| `head.ts`・`tracks.ts`・`note-commands.ts`・`clipboard.ts`・`time-map.ts` | 編集ヘッド、トラック、ノートのコマンド、クリップボードと貼り付けの確認、テンポ・拍子・調号の変化点 |
| `playback.ts`・`audition.ts`・`step-input.ts` | 再生、試聴、外部MIDIのステップ入力 |
| `project-file.ts`・`project-compatibility.ts`・`autosave.ts` | ファイルの読込・保存・置き換えの確認、編集できる音律の検査、自動保存と復元 |
| `pointer*.ts`・`track-pointer.ts` | 編集面とトラック一覧のポインタ([第8.7節](#section-8-7)) |

Sceneと編集面のUIは描画の領域ごとに分ける。1つの領域を直すときは、その領域の `application/scene` のファイルと `ui/editor` のファイルと、共有の型・座標のファイルを読めば足りる。フレーム間の参照の再利用は `scene.ts` の `createSceneBuilder` が組み立て、前の値は再利用の補助(`scene-value.ts` の入力のmemo・部分の共有・項目の再利用と、`glow.ts` の毎フレームの装飾)が自分で持つ。領域のファイルは、読む値だけを名前つきの入力に持つ純粋な生成だけを持つ。

| 領域 | `application/scene` | `ui/editor` |
| --- | --- | --- |
| 共有 | `types.ts`、`geometry.ts`(座標と領域の配置)、`scene-common.ts`(音高・ノート・尺度の導出)、`labels.ts`(音名・長さ・BPM・調の表記)、`glow.ts`(発光と半発光、ノードとノートの毎フレームの装飾)、`scene-value.ts`(フレーム間の再利用の補助) | `PitchBands.tsx`(音高の帯) |
| トネッツ図 | `tonnetz.ts` | `TonnetzRegion.tsx` |
| 鍵盤と音高の行 | `pitch-layout.ts` | `KeyboardRegion.tsx` |
| ピアノロール | `roll.ts`(グリッド・ノート・プレビュー) | `PianoRollRegion.tsx` |
| ベロシティ | `velocity.ts` | `VelocityRegion.tsx` |
| 時間軸 | `ruler.ts` | `TimeAxisRegion.tsx` |
| 当たり判定 | `hit-test.ts`(領域ごとの判定とノートの端) | なし(`EditorView.tsx` がポインタ入力とメニューを統合する) |

アプリの外枠(`ui/App.tsx`)は、購読と全体のeffect、レイアウト、ダイアログの開閉だけを持つ。ツールバーの部品(`ui/toolbar/` のファイルメニュー・領域の表示メニュー・MIDI入力・再生・テンポ/拍子/調・表示)と、領域の境界(`LayoutSplitter.tsx`。ドラッグとキー操作の状態を持つ)と、通知(`Notices.tsx`)、確認ダイアログ(`ConfirmationDialogs.tsx`)、ファイルのドロップ(`useFileDrop.ts`)は、それぞれ自分の状態と処理を持ち、snapshotと意図の送り先だけを受け取る。compositionからUIへの静的な設定は1つの `AppSettings` で渡す。トラック一覧は、行をまたぐ押下・クリック回数・並べ替えの状態を `TrackPanel.tsx` が持ち、1行の描画と色の下書き・改名の入力を `TrackRow.tsx` が持つ。最小化した一覧の色見本は `TrackPanel.tsx` が描き、行と同じ押下の処理を通す。色見本は行と同じスクロールの容器(同じDOM要素)に並べてスクロール位置を引き継ぎ、行と色見本の高さはCSSの1つの値で揃える。

coreとadapterの大きなモジュールも、変更の単位で分ける。

| 場所 | 分け方 |
| --- | --- |
| `core/model/validation/` | Projectの検証を対象ごと(`space`・`tracks`・`notes`・`timeline`)に置き、`project.ts` が組み立てる。`makeNote` は `note.ts`、調号の変換は `key-signature.ts` |
| `core/timeline/` | 変化点の照会と既定値の導出(`change-points.ts`)、ノートの有効区間(`active-notes.ts`)、tickと秒(`tempo.ts`)、小節・拍(`meter.ts`)、グリッド(`grid.ts`) |
| `adapters/smf/` | 読込の段階(`import.ts`)、書き出し(`export.ts`)、保持イベントの分類と書き出せる種類の判定(`passthrough.ts`) |
| `application/config/appearance-*.ts` | 葉の読み取りと5つの対象の形の表(`appearance-fields.ts`)を、保存値の読込(`appearance-input.ts`)、patchの形の確かめと結合(`appearance-patch.ts`)、配色プリセット(`appearance-profile.ts`)が共有する。テーマと上書きの解決は `appearance-resolve.ts`、描画用の色は `style.ts` |
| `ui/appearance/` | 配色ダイアログのテーマ・音の配色・分析用12色の節と、対象ごとのカード。`AppearanceDialog.tsx` は親のモーダルと色ピッカーを閉じる処理だけを持つ |

<a id="section-8"></a>
## 8. カスタマイザビリティの方針

<a id="section-8-1"></a>
### 8.1 値の置き場所

値を「不変の定義」「アプリ設定」「プロジェクトの音楽的意味」に分ける。設定は使うモジュールへ明示的に渡す。

| 分類 | 内容 | 扱い |
| --- | --- | --- |
| プロトコル・数学上の定義 | MIDIのノート・チャンネル範囲、対数・単位の変換 | 名前付き定数。ユーザー設定にはしない |
| 音楽データ | 音律、基底と2・3生成元への対応、基準周波数、PPQ、明示されたテンポ・拍子・調号の時系列 | Projectの値。表示テーマや図のシアーで更新しない。未指定区間の導出値は含めない |
| 時系列の既定値 | 未指定区間のテンポ・拍子・調号 | `TimelineDefaults`。compositionから純粋な計算へ渡し、Projectやファイルへ保存しない |
| 操作設定 | キー割当、マウス割当・編集方針・視点操作、グリッド、入力後の編集ヘッド、ドラッグ閾値 | `AppConfig.keymap`、`AppConfig.mouse`、`UserPreferences`、`InteractionConfig`。編集UIのない係数は既定設定を注入する |
| 表示設定 | 表示基底・シアー、縦横倍率の範囲、ノード径、ノートの端の当たり幅、ラベル、辺、余白、領域幅、表示有無 | `ViewConfig`。基底・シアーは新規入力の表示Xによる代表選択にも影響する。既存ノートは更新しない |
| 配色 | 12ピッチクラスのOKLCHパレット、テーマ固有色/カスタム基調色と音の色源、2つの混色強度、ノート/共通発光ごとのベロシティ連動、スケール外/黒鍵の変調、背景、輪郭、発光 | `AppConfig.appearance` に利用者の選択を保存し、`ResolvedAppearance` へ解決する。CSS変数とSceneは同じ解決結果から生成 |
| 音声 | 波形、ゲイン、エンベロープ、試聴の下限と上限の長さ、先読み幅・周期 | `AudioConfig`。音楽上のノート長と音源のリリースを混ぜない |
| テスト用の値 | 数値計算の許容誤差、境界ケースのfixture値 | テストの名前付き定数。製品の音楽データに混ぜず、UXの数値評価とは切り離す |

**起動時の設定の通知:** 保存した設定の読込の診断は、compositionの `startup-notices.ts` が利用者向けの文にして通知する。診断の経路から画面の語の対象(操作設定のキー割当・マウス割当・編集動作・視点操作、配色、ツールバーの各部品)を決め、codeから処理を書く。形式・版が読めないときは「すべて既定値で起動しました」、未知の項目は「無視しました」、不正値と競合は「既定値に戻しました」とし、対象の一部だけを戻したときは「の一部を」とする。同じ文になる診断は1件の通知にまとめ、元の診断の文を後ろに並べる。内部の経路(`mouse.bindings` 等)は通知に出さない。

既定値は `composition/defaults` に集約し、`as const satisfies ...` 等で型検査する。CSS、テスト、変換関数に同じ値を重ねて直書きしない。ロジックの意味を持つ数値には名前・単位・根拠を付ける。式の0/1や添字まで無意味に定数化する必要はない。

<a id="section-8-2"></a>
### 8.2 初期値

既定値の正本は `src/composition/defaults.ts` で、`tests/contracts/defaults.test.ts` が検査する。値を変更するときは、既定値と該当契約テストを更新する。値の調整だけで解決しない場合は、操作や表示の設計自体も見直す。

<a id="section-8-3"></a>
### 8.3 設定UIへの移行

UIから変えられる設定は、入力後の編集ヘッド、スナップとグリッド、縦横の倍率、再生の追従、貼り付け先の切替、メトロノーム、ベロシティレーンの表示、キー割当(第8.5節)、マウス割当・編集動作・視点操作(第8.7節)と、配色設定画面の項目(第8.4節)である。配色UIには5対象の基調色源/カスタム単色/基調色強度と音色源/音色強度、notes/glowだけの独立した2つのvelocity checkboxを含める。今後の設定UIは次の順に追加する。

| 段階 | 設定UI | 詳細 |
| --- | --- | --- |
| P3B追加、実装済み | マウス割当、編集方針、視点操作 | 第8.7節。操作設定のダイアログのマウス割当・編集動作・視点操作のページ |
| P3C | 境界ドラッグによる幅とベロシティレーンの高さの変更、鍵盤・トネッツ図の非表示 | 第8.6節 |
| P4 | トネッツ図の表示基底・シアー | 第4.3〜4.5節。音楽データの基底・音律の変更とは別操作にする |

編集中の試聴は常に有効とし、ON/OFFの設定を追加しない。ノード形や辺等の既定設定は第8.1節の注入を続け、追加の編集UIは必要になった段階で範囲を定める。図の左右の向きはP4で表示プリセットを選ぶときに判断する。現在の `[4,-3]` では長3度が左上へ伸び、モック画像と左右が反転している。`DEFAULT_TONNETZ_HORIZONTAL` を `[-4,3]` にすれば揃う。

設定は検証可能なデータと組込みの方針IDで表現し、任意のコード実行プラグインは扱わない。設定スキーマの版は[第1.1節](spec.md#section-1-1)の方針でマスターとは別に管理する。

**操作設定のダイアログ:** キー割当([第8.5節](#section-8-5))と、マウス割当・編集動作・視点操作([第8.7節](#section-8-7))は、ツールバーの「操作設定」から開く1つのモーダルで編集する。ノートやヘッド等のジェスチャ中は開かず、ジェスチャが始まれば閉じる。ダイアログは、見出し「操作設定」と「閉じる」、「キー割当」「マウス割当」「編集動作」「視点操作」の4つのタブ、選んだページ、フッターの「操作設定をすべて既定に戻す」で構成する。タブは押すか、タブにフォーカスを置いて左右・上下の矢印キーとHome・Endで選ぶ。開いている間は4つのページを描いておき、選んでいないページを隠す。タブを切り替えてもページの一時状態を保つためである。閉じている間はページを描かない。編集動作の説明図は実際の描画と同じ見た目にするため編集面と同じ部品で描くので、閉じたダイアログに残すと編集面のノートと区別できないためである。クリックの長さの方式ごとの値と、キー割当でkeyupまで消費するキーはダイアログが持ち、閉じても消さない。ページの内容は1つの領域でスクロールし、ページの中に別のスクロール領域を作らない。ページを切り替えたら内容を先頭へスクロールする。開いたときは、アプリの起動中に最後に表示したページを出し、起動後の最初は「キー割当」を出す(U153)。Escか「閉じる」で閉じ、ツールバーの「操作設定」へフォーカスを戻す。ページの子モーダルの取消や閉鎖では、ダイアログを閉じない。

「操作設定をすべて既定に戻す」は確認の子モーダルを出し、承認したときだけ、キー割当とマウス割当・編集動作・視点操作の設定をすべて既定に戻す(U154)。配色と一般設定は戻さない。キー割当の全体、開始割当の全体、補助割当の全体を戻すボタンは、それぞれのページに置く。既定に戻す確認の子モーダルは、見出しを押したボタンの名前とし、本文に戻す範囲と変わらない範囲を書き、「戻す」「キャンセル」を置く。最初のフォーカスは「キャンセル」とし、Escで取り消し、外側のクリックでは取り消さない。閉じたら押したボタンへフォーカスを戻す。子モーダルは、ページと種類によらず画面の上から一定の位置に置き、中央に寄せない(U151)。

ダイアログ全体で、文字に対する余白を小さくし、意味のまとまりの間の余白だけを、見分けるのに要る分だけ少し大きめに残す(利用者の指摘)。表と一覧の本文と行のボタンはダイアログの部品の文字(`--type-control-label`、13px)、表の見出しと説明は12pxとし、10・11pxの文字を使わない。表のセルと一覧の行の上下の余白は2px程度、行のボタンは高さ22px程度とする。操作(効果、コマンド)のまとまりの中の行は詰め、まとまりの間には区切り線に加えて6px程度を空ける。表と表、節と節の間は見出しの上に16〜20pxを空ける。設定の行は、兄弟の設定の間を6px程度、親と子の間を2px程度、節の間を見出しの上に16〜20pxとし、部品の下の説明を部品に近づける。キー割当の一覧もこの規則に従う(U156)。値は目安で、1280・720・480pxの幅で読みやすさと横スクロールのないことを画像で確かめて決める。子モーダルも同じ規則を使う。

**共通操作の外観:** 通常ボタンの文字・背景・枠・角丸・font・cursorと状態表示は共通CSSで定め、ツールバー・操作設定・配色・確認ダイアログ・トラック操作の個別セレクタは配置と密度を担当する。hoverは操作対象を示す面の変化、focus-visibleはキーボードの位置を示す輪郭、aria-pressedは持続的な選択を示す枠として区別する。オンオフのトグル(ループ、メトロノーム、スナップ、追従、トラックのロック・表示・ミュート・ソロ)は `toggle-button` クラスを持ち、押された間は枠に加えて内容(アイコン・文字)の色も変える。選んだ値(スウィングの値のボタン)と2つのモードの切替(入力後の編集ヘッド)には付けず、枠だけで示す(U206)。hoverだけで追加の輪郭を出さず、disabledも共通の見え方にする。色は既存のテーマ変数に従う。メニューの枠なし行と塗り、実際の色を示す色見本、控えめなリセットアイコン、警告色を継承する通知は、意味の異なる表現として個別に残す。入力・select・range・checkboxは通常ボタンの規則へ混ぜない。

<a id="section-8-4"></a>
### 8.4 色とテーマ

**責務:** ピッチクラスの12色は分析用の共通パレットとし、参照する表示対象だけに作用する。鍵盤、トネッツ、背景、ノート、共通発光は独立した色設定を持つ。トネッツの塗り・サブ発光リング、鍵盤の発光、背景の音高帯は共通発光から同じ色を得る。曲のスケールとトラック色はProjectの属性、配色設定と12色パレットはAppConfigの属性である。新しいトラックには、作った時点のテーマの `trackPalette` から色を与える。テーマの切り替えや `trackPalette` の編集は、既にあるトラックの色を変えない([spec 第3.9節](spec.md#section-3-9))。

**公開データ:** AppConfigの現在の形式に保存する。OKLCHの値型はcore/modelの `OklchColor` を正本とし、application/configの `OklchValue` はその型を公開する。

```ts
type BaseColorSource = 'theme' | 'custom';
type SurfaceSoundColorSource = 'none' | 'pitch-class';
type NoteSoundColorSource = SurfaceSoundColorSource | 'track';
type AppearanceTarget = 'keyboard' | 'tonnetz' | 'background' | 'notes' | 'glow';
type ColorModulation = Readonly<{ lightnessScale: number; chromaScale: number }>;
type ScaleColorAdjustment = Readonly<{ enabled: boolean; modulation: ColorModulation }>;
type BlackKeyColorAdjustment = Readonly<{ enabled: boolean; modulation: ColorModulation }>;
type ColorStylePreferences<Source extends NoteSoundColorSource> = Readonly<{
  baseSource: BaseColorSource;
  customBaseColor: OklchValue;
  baseIntensity: number;
  soundSource: Source;
  soundIntensity: number;
  outsideScale: ScaleColorAdjustment;
  opacity: number;
}>;
type SurfaceColorPreferences<Source extends SurfaceSoundColorSource> =
  ColorStylePreferences<Source> & Readonly<{ blackKey: BlackKeyColorAdjustment }>;
type VelocityPreferences = Readonly<{ base: boolean; sound: boolean }>;
type NoteColorPreferences = ColorStylePreferences<NoteSoundColorSource> & Readonly<{
  velocity: VelocityPreferences; previewOpacity: number; selectionMixRatio: number;
}>;
type GlowColorPreferences = ColorStylePreferences<NoteSoundColorSource> & Readonly<{
  velocity: VelocityPreferences; surfaceOpacity: GlowOpacity; backgroundOpacity: GlowOpacity;
}>;
type AppearancePreferences = Readonly<{
  themePreset: 'dark' | 'light'; themeOverrides: ThemeOverrides;
  pitchClassColors: PitchClassPalette;
  keyboard: SurfaceColorPreferences<SurfaceSoundColorSource>;
  tonnetz: SurfaceColorPreferences<SurfaceSoundColorSource>;
  background: ColorStylePreferences<SurfaceSoundColorSource>;
  notes: NoteColorPreferences; glow: GlowColorPreferences;
}>;
type AppearanceProfile = Omit<AppearancePreferences, 'themePreset' | 'themeOverrides' | 'pitchClassColors'>;
type AppearanceProfileId = 'scale' | 'pitch-class';
type AppearanceProfiles = Readonly<Record<AppearanceProfileId, AppearanceProfile>>;
```

`ColorStylePreferences`は常に基調色源・保存用カスタム基調色・基調色強度、音の色源・音の色強度、所属変調、不透明度を持つ。未参照のカスタム色と強度も保存し、音の色源が`none`でも音の色強度と該当するvelocity checkboxを保持する。`VelocityPreferences`はnotes/glowだけに置き、base/soundはそれぞれ横にある独立したチェックボックスである。音の色源を切り替えても、他の設定値を変更しない。Surface/Backgroundはsound sourceとしてnone/PCを、Notes/Glowはnone/PC/trackを選ぶ。

`ThemeConfig`は`partColors: Readonly<Record<AppearanceTarget, OklchValue>>`と`trackPalette`を持つ。partColorsは5対象すべてのテーマ固有色の正本で、テーマUIから各色を編集する。`colors`は共有UI色、`partColors`は5対象の基調色、`trackPalette`は新しいトラックに与える既定のトラック色を持つ。notes/glowのテーマ固有色はtrackPalette[0]に追随しない。`ThemeOverrides`はcolors・trackPaletteに加えてpartColorsを部分上書きできる。partColorsと`customBaseColor`は色単位のL/C/H/alpha一式で検証・置換する。`ResolvedAppearance`は検証済み設定に解決済みthemeと`baseColors: Readonly<Record<AppearanceTarget, OklchValue>>`を加えたdeep readonly DTOとする。baseColorsはbaseSourceを解決した結果であり、非参照のcustomBaseColorは変更しない。

テーマを切り替えても、baseSource/customBaseColor、両強度、soundSource、両velocity checkbox、12色、所属変調、不透明度の選択を保持する。BとbaseSource=themeで選ばれたKは新しいテーマに追随する。soundSource=trackのAはProjectのトラック色で、テーマを切り替えても変わらない。customBaseColorと参照されない設定値は変更しない。

**テーマと保存:** ダーク・ライト、テーマ上書き、共通OKLCHピッカーを保つ。全フィールド、ネストしたDTO、ThemeConfig/Overrides、ColorStylePreferences、VelocityPreferences、プリセット、パッチはdeep readonlyとする。L/alpha/opacity/両intensityは0〜1、Cは0以上、Hは有限角度を0以上360未満へ正規化する。所属変調はL/C倍率のみで0〜2とし、L加算は持たない。非有限値と計算結果のoverflowを拒否する。起動時は欠損を既定値で補い、不正項目を該当する検証単位ごとに既定値へ戻してdiagnosticsを出す。未知キーは無視してdiagnosticsへ記録する。12色は一組で検証する。更新patchは未知キーを含む不正値があれば全体を拒否し、指定した葉だけを更新して対象や兄弟を保つ。patchの検証は結合で検出できないもの(未知キー、入れ子がオブジェクトであること、値のない葉)だけを確かめ、葉の値は結合した設定を起動時と同じ解析に通して確かめる。`themePreset` を含むpatchは、同じテーマでもテーマ上書きを空にしてから、patchの `themeOverrides` を適用する。ダイアログでテーマを選ぶと `themePreset` だけを送るので、組込みテーマの色は保存値に写さない。ThemeOverridesのpartColorsは対象を1つだけ更新する部分patchを受け付け、他の対象色を保つ。ColorStylePreferencesは葉ごとに更新できるが、outsideScale/blackKeyのmodulationはlightnessScaleとchromaScaleの2成分一組で置換する。VelocityPreferencesのbase/sound片方だけを更新するpatchも兄弟を保つ。保存形式はversion 0のままとし、[第1.1節](spec.md#section-1-1)に従い旧形式migrationを追加しない。

**設定画面:** 全5対象に基調色源（テーマ固有色/カスタム単色）・基調色強度と音の色源・音の色強度を置く。Surface/Backgroundは音の色源「なし/PC」、Notes/Glowは「なし/PC/トラック」とする。ノート本体と共通発光のそれぞれに「ベロシティで弱める」チェックを基調色強度と音の色強度の横に独立して置く。チェック2つの4通りすべてを設定・保存できる。velocity入力のない鍵盤・トネッツ・通常背景にはvelocity checkを出さない。不透明度や所属変調は対象名付きの詳細に置き、発光設定を各領域へ重複配置しない。曲のスケール編集は配色画面に置かない。テーマ、配色全体、対象別方針、分析用12色を区分し、テーマ固有色・カスタム色・12色・トラック色には共通ピッカーを使う。

**計算順:** `B=theme.colors.background`のOKLCH値を基調色混合の基点とする。これは画面の下層pixel値ではない。KはbaseSourceがthemeなら`theme.partColors[target]`、customならcustomBaseColorとして解決する基調色である。音の色AはsoundSourceがnoneなら使わず、PCなら共通12色、trackならトラック色とする。ベロシティ入力があるノート・共通発光だけで`r=velocity/127`(velocityは1〜127)を求める。base checkboxがONなら`t'=baseIntensity*r`、OFFなら`t'=baseIntensity`。sound checkboxがONなら`s'=soundIntensity*r`、OFFなら`s'=soundIntensity`。基調色段は`D=mix(B,K,t')`、音色段は`F=mix(D,A,s')`とし、soundSourceがnoneなら`F=D`。ノートと共通発光は別々に解決する。両checkboxがONでもFを背景へのフェードに変換しない。両方OFFならvelocity変更で色は変わらない。

各段の`mix(X,Y,w)`は同一のpremultiplied OKLab混色とし、`L*alpha`、`a*alpha`、`b*alpha`とalphaを補間し、結果alpha>0ならL/a/bをalphaで割る。alpha=0の両入力を中間強度で混ぜた結果は除算せず`OklchValue { l: 0, c: 0, h: 0, alpha: 0 }`とする。w=0または1はalpha=0を含め入力端点を不要な演算なしでそのまま返す。Bのalphaも含めて計算し、透明入力の色成分を他方へ漏らさない。強度端点の保証は所属・黒鍵・選択変調の前である。所属/黒鍵/選択処理後の最終fill.alpha、対象opacity、preview/発光段階opacityは各描画先で各1回掛ける。fill.alphaをopacity DTOへ二重計上せず、背景帯を含む各描画先で同じ積を用いる。下層ピクセルへの透過は既存opacityで扱い、中間色D/FのためのDOM/SVG層を追加しない。

色合成の後、有効ならスケール外変調、次に鍵盤/トネッツだけの黒鍵変調を適用する。絶対PCのC♯・D♯・F♯・G♯・A♯が黒鍵で、スケール外とは独立して両変調を重ね掛けする。所属変調は`L'=clamp(L*lightnessScale,0,1)`、`C'=C*chromaScale`とし、a/bの色相方向とalphaを保つ。次に選択強調・発光段階を解決し、最後に描画時のopacityを適用する。選択は既存の選択mix比とテーマ輪郭色を保つ。ノートと発光、鍵盤とトネッツはそれぞれ独立した設定・関数・DTOを持つ。

**共通発光と背景:** `GlowStyle`はfill/label/opacity/backgroundOpacityを持つ。preview/active/selectedのsurfaceOpacityをトネッツと鍵盤へ共通に適用し、背景帯ではbackgroundOpacityを使う。発光は既存の通常面の上に重ね、opacityが0でも通常の鍵・ノードを残す。トネッツ/鍵盤の面と背景帯で発光の色源や変調を分けず、同じ解決済みfillを使う。背景はテーマの画面背景上に単一fillを描き、PC色の暗黙の重ね層を持たない。`RowStyle`はfill/opacityのみでノートや入力の幾何を分割しない。

**時刻と所属:** 同一の背景方針をロールの各時間区間とトネッツの断面へ使う。ロール背景は各tick、トネッツ・鍵盤・発光は表示tick、ノートとゴーストは各区間、ベロシティ棒はノート始点で所属を判定する。区間は半開で、左端より前の変化点を継承し、ゼロ幅を作らない。背景の所属表示OFFで同一ピッチクラスの区間にスケール由来の色差をつけない。

**標準とプリセット:** 「スケールを表示」標準では全5対象のbaseSourceをtheme、baseIntensityを1とする。keyboard/tonnetz/backgroundのsoundSourceはnoneとし、未参照のcustomBaseColor/soundIntensityも保存する。notes/glowはsoundSource=track、soundIntensity=1、velocity.base/soundは両方falseとする。keyboard/tonnetzのoutsideScaleとblackKeyは有効、notes/glowのoutsideScaleは無効とする。未参照値を含む数値色・強度・不透明度の具体既定値の正本はdefaults.tsである。分析12色は五度圏順を保持する。全体プリセットは5対象の方針を一度のpatchで上書きし、12色・theme・既定trackPalette・Projectのtrack色を保つ。保存するのは展開済み設定だけで、プリセットIDを現在の配色とは見なさない。

「ピッチクラスを表示」プリセットでは、tonnetz/background/notes/glowのsoundSourceをPCにする。tonnetzはbaseIntensityを0にしてsoundIntensityを下げ、所属/黒鍵変調をOFFにする。backgroundはbaseIntensity=0、soundIntensity=1とし既存opacityを保つ。notes/glowはPC、soundIntensity=1とする。keyboardは標準設定を維持する。notes/glowではPC色を共通発光とノートで共有する。presetは全5対象の方針を一度のpatchで更新し、12色・テーマ・trackPalette・Projectのトラック色は変更しない。単体プリセットはパレットだけを更新する。

**ピッチクラスの単体プリセット:** 半音階順12色相、五度圏順12色相、dim7の3色、augの4色を用意する。12色は絶対ピッチクラスC〜Bで固定し、曲の主音やテーマで回さない。生成基準色は共通ピッカーで指定し、単体プリセットは参照先や各対象方針を変えない。各色の編集は他の11色を保つ。

**共通ピッカー:** 色見本を押すとポップアップ内でL/C/H/alphaをスライダーとその横の数値入力で操作する。色の数値入力をポップアップ外へ置かず、見本と対象名だけを並べる。単体パレット生成の基準色も同じピッカーを使う。数値は失焦/Enter、スライダーは見本を即時更新し、配色設定はそのまま保存する。曲のトラック色は[第3.9節](spec.md#section-3-9)の確定単位を使い、キーリピートも終了時に1編集へまとめる。Escape・外側クリック・pointercancelは未確定のトラックrangeを取り消し、外側クリックによる数値の失焦は変更値を確定する。未編集の数値欄は曲を変更しない。Cが0.4を超える値や任意精度の値を開閉だけで丸めない。Escapeはピッカーだけを閉じて見本へフォーカスを戻し、外側クリックはクリック先を妨げない。確定済み変更は閉じても戻さない。テーマ色・カスタム単色・12色・トラック色で同じコンポーネントを使う。

<a id="section-8-5"></a>
### 8.5 キー割当(P3B、実装済み)

**対象と自由度:** 設定画面に既存の `ShortcutCommand` を日本語名で並べ、各コマンドの複数の割当の追加・置換・削除・コマンド単位または全体の既定値復帰を行えるようにする。空配列は割当なしを表し、`cancel` も解除できる。ファイル操作、クリップボード、ベロシティ、クォンタイズ・分割・結合、編集対象トラックへの移動を含め、既定の割当がないコマンドも表示する。コマンド名の定義は `ShortcutCommand` に対して網羅性を検査し、追加されたコマンドの表示漏れを防ぐ。キー割当は既存コマンドを対象とし、引数付きの任意の操作、マクロ、連続する複数のキーは扱わない。マウスの割当は第8.7節で扱う。

**キーの意味と正規化:** 既存の `KeyChord { key, ctrl, shift, alt, meta }` を使い、1つのキーと4つの修飾キーの任意の組み合わせを保持する。CtrlとMetaは別の割当であり、自動で相互変換しない。キーは `KeyboardEvent.key` の論理値を使い、物理位置を表す `code` や左右・テンキーの位置の区別は追加しない。文字の大小を区別せず照合するが、Shiftを含む4つのフラグはすべて厳密に照合する。空白文字 `U+0020` は内部表現の `Space` に揃え、空文字へtrimしない。記号は実際のキー値を保ち、例えばUS配列のShift+1は `key: '!', shift: true` として扱う。配列を変えたときに同じ物理キーになることは保証しない。キー値と修飾キーの定義は [UI Events KeyboardEvent key Values](https://www.w3.org/TR/uievents-key/) に従う。

空のキー、修飾キー単独、`Dead`・`Process`・`Unidentified` は登録しない。IME変換中とAltGraphが有効なイベントは収集にも通常のショートカットにも渡さず、文字入力をCtrl+Altのコマンドと取り違えない。キーの正規化と同値判定はapplication/configにまとめ、設定の読込・パッチ検証・競合表示・通常のショートカット解決で同じ規則を使う。イベントからの値の取得とIME・AltGraphの判定はUIが担当する。

**一覧とモーダル:** 操作設定のダイアログ([第8.3節](#section-8-3))の「キー割当」のページにコマンドの一覧を置く。一覧はコマンド名・割当・コマンド単位の操作を並べ、割当はKeyChordごとに必ず改行する。各行はキー表示とその「置換」「削除」で構成し、「追加」「既定に戻す」はコマンド単位で置く。KeyChordを背景色や角丸で囲まず、キー表示の文字サイズは一覧本文以上にする。長いキー表記は読めるように折り返し、別の割当と同じ行に詰めない。一覧の下に「キー割当を既定に戻す」を置く。

一覧の列はコマンド名・割当群・コマンド単位の操作で共通の位置を持つ。割当群を必要以上に横へ広げずコマンド名に近づけ、余白は主に割当群と「追加」「既定に戻す」の間へ配分する。割当ごとの「置換」「削除」はコマンドをまたいで縦に揃え、キー表記が長い場合も操作列を押し流さずキーの領域で折り返す。狭い窓ではグループを段組みから縦並びへ切り替え、割当内の間隔よりグループ間の間隔を大きくする。通常のASCII英字1文字は、修飾キーの有無によらず表示だけを大文字にする。一覧・元のキー・候補・競合・アクセシブル名で表記を統一し、保存値とキーの照合規則は変えない。

「追加」「置換」を押すと直ちに入力用の子モーダルを開き、キー取得を開始する。子モーダルは実際の `dialog.showModal()` で表示し、背後の一覧・タブ・閉じる・復帰操作を操作できなくする。下部への入力欄の追加や、見た目だけの `role="alertdialog"` で代用しない。見出しは対象コマンド名だけとし、「の追加」「の置換」や入力を促す説明文を後置しない。末尾には操作に応じた「追加」または「置換」と「キャンセル」を各1つ置く。初期フォーカスはキー入力表示へ置き、候補と競合の更新を読み上げ可能にする。「取得開始」「候補を確認してください」「やり直す」「戻る」は置かない。

**収集と確定:** 追加・置換とも新しい候補は空から始め、入力表示には「キーを入力してください」を出す。「未入力」は表示しない。候補がない間は「追加」または「置換」を無効にする。置換では、元のキーを入力表示の1行上へ独立して表示し、その下を「→ 入力表示」とする。元のキーを新しい候補へ自動設定せず、別の候補を入力しても元の表示は変えない。追加では元のキーと矢印を置かない。置換対象は既存の割当1つであり、同じコマンドのほかの割当を保つ。元と同じキーを入力して置換した場合は無変更で一覧へ戻る。

有効なkeydownのたびに入力表示を読み取ったKeyChordへ置き換え、「追加」または「置換」を有効にする。候補取得後も収集を続け、次の有効なkeydownで候補と競合表示を更新する。修飾キー単独・不正なキー・IME変換中・AltGraphのイベントは候補を変えず、キーリピートも新しい入力にしない。入力しただけでは保存せず、操作ボタン1回で適用・保存して子モーダルを閉じる。競合の有無にかかわらず、その前後に確認画面を挟まない。

Enter・Tab・Space・Escapeと修飾キー付きEscapeも、候補の有無によらず通常の収集対象にする。入力モーダル全体で収集を優先し、ボタンへマウスでフォーカスが移っても収集を止めない。これらのキーで確定・取消・フォーカス移動・モーダルの閉鎖を起こさず、「追加」「置換」「キャンセル」はマウスクリックで操作する。この操作規則の説明文はモーダルへ表示しない。外側クリックでは取り消さず、入力中に一覧の閉じる操作へ到達させない。

マウスで追加・置換を押した場合は即座に収集する。キーボードで押した場合は子モーダルを即座に表示しつつ、開始キーのkeyupを待って収集を開始する。開始に使ったEnter/Spaceやそのrepeatを候補やボタンの追加クリックにしない。ウィンドウの失焦中は収集を一時停止するが、候補と競合表示を保持し、復帰時に入力表示へフォーカスを戻して自動再開する。取得を再開するボタンは設けない。

入力操作は次の状態だけで表す。候補の有無と競合は表示データであり、入力受付を終了する独立した段階にしない。

| 状態 | キー入力 | 遷移・表示 |
| --- | --- | --- |
| 開始キーの解放待ち | 開始キーとrepeatを消費 | keyup後に収集中へ。追加／置換の初期表示を保つ |
| 収集中 | 有効な非repeatのkeydownで候補を更新 | 候補と競合をその場で更新し、収集中を保つ |
| 失焦による一時停止 | 候補を更新しない | 復帰で収集中へ。解放待ちの失焦でも開始キーを候補にしない |

「キャンセル」はこの追加／置換だけを破棄し、一覧へ戻す。確定・取消後は押した「追加」または「置換」へフォーカスを戻し、一覧のスクロール位置を保つ。置換先が同じコマンドの既存キーで、重複除去により対象行が消える場合は、確定後に残るそのキーの置換ボタンへ戻す。スクロール位置はダイアログの内容の領域のものを保つ。どの閉じ方でも確定済みの変更は戻さない。開始キーと収集したキーはkeyupまで設定画面が扱い、子モーダルの終了、タブの切り替え、ダイアログの閉鎖の後もボタン操作や編集コマンドへ漏らさない。ウィンドウ外でキーを離してkeyupが届かなかった場合も、新しい押下を抑止し続けない。

**競合:** 同値な割当が異なるコマンドにある場合だけ競合とする。候補を更新したkeydownの時点で、同じ入力モーダル内に「次の割当と競合します」と、競合するキー・すべてのコマンド名を表示する。「追加すると」または「置換すると」に続けて競合キーを解除する結果を明記し、操作ボタンは有効のままにする。この文と既定キーの競合の確認の文は警告の色(テーマの `warning`)にする(利用者の指摘)。別のキーを入力すれば警告も更新し、競合がなくなれば消す。競合専用の確認ターンは追加しない。

確定時は、競合するキーだけの解除と追加・置換を1つの `ConfigPatch.keymap` で送る。競合先のほかの割当は保ち、適用時の現在値に対して再検証する。表示は現在のsnapshotと候補から導出し、古い候補の競合やパッチを保持しない。同じコマンド内への重複追加は「このキーはすでに割り当てられています」と表示し、確定しても無変更で一覧へ戻る。読込・パッチでも同じコマンド内の重複を取り除く。削除は指定した割当だけを即時適用・保存する。

**既定値復帰:** コマンド単位の「既定に戻す」は、競合がなければ即時適用・保存する。別のコマンドと競合する場合だけ、キーとすべての競合先を示す子モーダルをその操作から直ちに開く。確定による競合キーの解除を説明し、「確定」「キャンセル」の1組で完結させる。取消は復帰操作だけを破棄して一覧へ戻す。キー収集は行わない。

「キー割当を既定に戻す」は常に既定に戻す確認の子モーダル([第8.3節](#section-8-3))を出し、本文を「すべてのキー割当を既定に戻します。マウス割当・編集動作・視点操作は変わりません。」とする。確認前・取消時はキー割当も保存内容も変えず、承認時だけキー割当全体を1パッチで置き換える。配色・一般設定・マウスの設定を保つ。

復帰の確認モーダルでも背後の一覧を操作できなくする。入力モーダルと異なり、通常のTab移動とEnter/Spaceによるボタン操作、Escapeによる取消を使える。外側クリックでは取り消さない。終了時は起点の復帰ボタンへ戻す。既定値はcompositionから組込みのキー割当を別途注入し、起動時に復元した利用者の値を既定値として使わない。無効な変更や取消で現在のキー割当を壊さない。

**UI状態の所有:** 一覧上の一時操作は「なし」「追加／置換」「単体復帰の競合確認」「全体復帰の確認」のいずれか1つにする。追加／置換には対象コマンド・操作種別・置換対象・候補と収集状態を保持する。候補や競合はUIにだけ置き、確定前に `update-keymap` を送らない。keyupまで消費するキーの追跡はモーダルの一時操作とは別に保持し、閉鎖とタブの切り替えで消さない。

**フォーカスと実行:** [第7.5節](contracts.md#section-7-5)のテキスト入力・IME・ジェスチャ中の制約を保つ。ダイアログ、共通色ピッカー、コンテキストメニューの操作は編集ショートカットより優先し、子要素が処理済みのイベントも実行しない。キー収集中は前述の収集規則を優先する。それ以外ではボタン・リンク等のEnter/Spaceと、編集面以外でのTabによるフォーカス移動を妨げない。編集面はフォーカス可能にし、クリックでもフォーカスを戻す。編集面でこれらのキーが割り当てられていればコマンドを実行し、未割当ならブラウザの通常操作を保つ。ダイアログを閉じたときは開いたボタンへフォーカスを戻す。キー収集中を除き、ダイアログやピッカーを閉じるEscapeはローカルな操作で、`cancel` の割当変更には連動しない。

通常時のキーリピートは、ヘッドの前後移動、編集対象トラックの前後切替、移調・ノート移動・長さ・ベロシティの増減、Undo/Redoだけで認める。ほかのコマンドは1回の押下で1回だけ実行し、トグルの往復、貼り付け・複製の連発、ファイルダイアログの多重起動を防ぐ。この方針は割当キーによらずコマンドに従う。キー割当の収集・適用のために再生を停止したり音声を再予約したりしない。

**設定の接続:** ランタイムの現在の `AppConfig.keymap` を唯一の有効値とし、`AppSnapshot.keymap` に公開する。UIの表示と `useShortcuts` はこの値を参照する。変更は `EditorIntent` の `update-keymap` で `Partial<Keymap>` のパッチを渡し、ランタイムが `applyConfigPatch` を通して原子的に検証してからsnapshotを更新し、既存の設定保存キューへ送る。既定値復帰も同じ経路を使う。値の重複をなくすため `InteractionConfig` とAppの起動時のpropsにキー割当を持たせず、ジェスチャ向けの操作係数と利用者のキー割当を分ける。

同値な更新ではsnapshotのキー割当の参照を保ち、保存を増やさない。設定の保存と再起動後の復元は既存の `ConfigStoragePort` を使い、保存失敗でも現在の有効な割当を使い続ける。一般設定・配色との連続更新は同じ現在のAppConfigと保存キューを共有し、相互に上書きしない。Project・ノートの履歴・未保存状態は変えず、過去のsnapshotも変更しない。保存版は `0` を保つ。ブラウザやOSが横取りしてアプリに届かないキーの収集・実行は保証しない。

<a id="section-8-6"></a>
### 8.6 領域リサイズ(P3C、実装済み)

レイアウトは `AppConfig.layout: LayoutPreferences` として保存し、版の運用は[第1.1節](spec.md#section-1-1)に従う。トラック一覧・トネッツ図・鍵盤の希望幅とベロシティレーンの希望の高さをCSSピクセルで保持し、ピアノロールには残りの幅と高さを割り当てる。トラック一覧・トネッツ図・鍵盤は表示(`trackPanelVisible`・`tonnetzVisible`・`keyboardVisible`)と最小化(`trackPanelMinimized`・`tonnetzMinimized`・`keyboardMinimized`)の2つのフラグを `layout` に持つ(P3D、U169)。ベロシティレーンの2つのフラグは、従来の表示と並べて `UserPreferences.velocityLaneVisible`・`velocityLaneMinimized` に置く(U165)。時間軸のテンポ・拍子・調のレーンは表示のフラグ(`tempoLaneVisible`・`meterLaneVisible`・`scaleLaneVisible`、既定は真)だけを `layout` に持ち、最小化のフラグは持たない(U199)。画面の操作は[spec 第3.17節](spec.md#section-3-17)。最小幅・刻み・当たり幅はU164、ベロシティレーンの高さの最小値はU165、レーン上端の余白はU167。検証単位は項目ごとで、幅と高さは有限・正の数、フラグは真偽値だけを受理する。P3Dより前の保存値にない項目は、既定値で補って通知しない。鍵盤だけは最大幅を既定幅の1.5倍(144 px)とする。鍵盤を広げても見える情報は増えないためである(利用者の指示)。最大幅は `ViewConfig` の制約として配置で適用し、保存値の検証では拒否しない。最大幅より広い保存値は最大幅で表示し、次に幅を変えるまで保存値を保つ。ほかの領域には上限を設けず、窓に収まらない分は表示の大きさで縮める。

境界ドラッグはその左側領域の希望幅を変え、右側全体を再配置する。ベロシティレーンの境界はレーンの希望の高さを変え、ピアノロール・トネッツ図・鍵盤の高さを揃えたまま変える。非表示の領域とその境界は幅を占めず、再表示では直前の希望幅に戻す。最小化した領域は希望の大きさによらず `ViewConfig.minimizedAreaSizePx` の帯になり、窓が狭くても縮めず、境界を置かない。ツールバーの「表示」メニューに、4つの領域の表示の切り替え、時間軸の3つのレーンの表示の切り替えと、3つの領域の幅とベロシティレーンの高さを既定に戻す操作(「領域の大きさを既定に戻す」、U166)を置く。既定化は表示と最小化を変えない。非表示中・最小化中の領域は描画・当たり判定から外す。そのときもトネッツの表示変換を作り、第4.4節の代表選択用射影を保つ。

**見出しと時間軸の配置:** `editorAreaLayout` は、描画する4領域と時間軸に加えて、見出しと帯の矩形も返す。UIはこれらの矩形にHTMLの部品を置き、自分で配置を計算しない。

- 時間軸は上からテンポ・拍子・調のレーン(各 `rulerLaneHeightPx`)と小節の行(`ViewConfig.rulerBarRowHeightPx`)で、横はピアノロールと同じである。隠したレーンは高さ0の行になり、その下の行を詰める。時間軸の高さは小節の行と表示中のレーンの高さの和で、ピアノロールの高さはその残りなので、viewportの縦スクロールの範囲もこの配置から決まる。高さ0の行は当たり判定に掛からず、Sceneはその行の変化点の印と左端の薄い値を作らず、UIはその行の背景と境界線を描かない。
- 表示中のレーンは `application/editor/layout.ts` の `visibleTimelineLanes(preferences)` が上からの順で返す。レーンとフラグの対応(`TIMELINE_LANE_VISIBILITY_KEYS`)もそこに1つだけ置き、配置、選択の候補と整理、「表示」メニューが同じものを使う。「すべて選択」と時間範囲選択の変化点の候補は表示中のレーンに限る(U200)。runtimeはsnapshotを出す前に、存在しない変化点と同じ所で、隠したレーンの変化点を選択から外し(`reconcileTimelineSelection` にレーンを渡す)、隠したレーンの変更のダイアログ・追加のモーダル(`timelineEditor`)を閉じる。この整合は、Project・変化点の選択・layout・`timelineEditor` のどれかの参照が前の整合から変わったときだけ行い、ポインタの移動だけの意図では走らせない。Undo・Redoで戻した選択も、ここで表示中のレーンに絞られる。履歴の項目は書き換えない。
- 列の見出し: トネッツ図と鍵盤の列の上の、小節の行と同じ高さの矩形。最小化中は帯の幅になり、復元のボタンを置く。非表示では幅0。
- ベロシティレーンの最小化ボタン: レーンの右上の、`minimizedAreaSizePx` の正方形(レーンが低ければ高さを詰める)。表示中だけ大きさを持つ。
- 最小化の帯: トネッツ図と鍵盤は列の幅で音高の領域の高さ、ベロシティレーンはピアノロールの幅で `minimizedAreaSizePx` の高さ。最小化していない領域では大きさ0。
- トラック一覧の見出しの高さは小節の行と同じ値(`rulerBarRowHeightPx`)を `App.tsx` から渡して揃える。

**表示幅:** 領域ごとの最小幅とピアノロールの最小幅、境界のキー操作の刻みは `ViewConfig` の制約として `composition/defaults.ts` から注入する。窓が狭いときは希望幅を保存したまま表示幅を縮める。縮める順は、ピアノロールを最小幅まで、次に鍵盤、トネッツ図、トラック一覧の順で、それぞれ最小幅までとする(U162)。全部が最小幅でも置けない窓では、トラック一覧と編集面を並べた作業領域を横スクロールできるようにする。窓を広げると希望幅へ戻す。SVGの内側(トネッツ図・鍵盤・ピアノロール)の配置は `application/editor/layout.ts` の `editorAreaLayout` が決め、トラック一覧はCSSのflexで、編集面が最小幅の合計(`editorMinimumWidth`)に達してから縮む。描画と当たり判定は同じ配置を使う。配置はSceneの `geometry.layout` で1回だけ作り、ベロシティの値の領域(`geometry.velocityValueArea`)も同じ所で作る。runtimeとUIは配置を組み直さない。配置の関数は、検証済みの `LayoutPreferences` と既定値の `ViewConfig` を信頼し、計測した表示領域の寸法だけを非負に整える。保存値と配置済みの矩形を取り違えないよう、`LayoutPreferences` を持つSceneの入力・snapshot・viewportの文脈のフィールドは `layoutPreferences` と呼び、`layout` は保存形式の `AppConfig.layout` と配置済みの矩形にだけ使う。リサイズで縦倍率・音高原点・時間倍率を変えない。左端のtickと縦スクロールの位置は、窓のリサイズと同じく表示範囲の制限を超えた場合だけ詰める。

**表示の高さ:** ベロシティレーンの最小の高さとピアノロール(音高の行の領域)の最小の高さも `ViewConfig` の制約として注入する。窓が低いときは希望の高さを保存したまま表示の高さを縮める。縮める順は、ピアノロールを最小の高さまで、次にベロシティレーンを最小の高さまでとし、それでも置けない窓ではピアノロールをさらに縮める(U165)。縦のスクロールは足さない。トネッツ図と鍵盤の高さは常にピアノロールに揃える。

**境界の操作:** 幅の境界は表示中の領域の右端に、ベロシティレーンの境界はレーンの上端にピアノロールの幅だけ置く。どちらもキーボードでフォーカスできる `role="separator"` の要素で、幅の境界は `aria-orientation="vertical"`、ベロシティレーンの境界は `"horizontal"` とする。当たり幅(`ViewConfig.layoutSplitterHitPx`)はどちらも境界線の両側に半分ずつ取る。見た目の境界のすぐ下でも掴めるようにするためである(利用者の指示)。ベロシティレーンの上端には余白(`ViewConfig.velocityLaneTopMarginPx`)を置いて値127の先端をその下端に描き、先端の当たり判定を境界の当たり幅と重ねない(U167)。余白の既定値は、先端の当たり判定の半径と当たり幅の半分の和として `composition/defaults.ts` で導く。UIは4つの境界を同じ部品で置き、境界線の位置と当たり幅から当たり領域を決める。トラック一覧の境界だけは、表示の幅をCSSのflexの結果の計測から得る。左ボタンの押下でpointer captureを取り、押した時点の表示の大きさにポインタの移動量(ベロシティレーンでは上への移動量)を足した値を整数へ丸めて新しい希望の大きさとする。下限はその領域の最小の大きさ、上限は押した時点の表示の大きさにピアノロールが最小の大きさ(幅の境界では幅、ベロシティレーンでは高さ)を超える分を足した値で、ほかの領域を希望の大きさより縮めない(U162)。鍵盤の上限は、さらに最大幅を超えない。この範囲は `application/editor/layout.ts` の `layoutResizeRange` が返し、UIは計算しない。動かさずに離した場合は希望の大きさを変えない。途中の大きさはランタイムの表示用状態(`preview-layout`)に置き、離したときに検証済み設定を1回保存する(`update-layout`)。Escape・pointercancel・pointer captureの喪失・失焦で表示用状態を捨て、開始時の大きさへ戻す。境界にフォーカスがあるとき、修飾キーのない矢印キーで刻みだけ大きさを変え、そのつど保存する。幅の境界は左右の矢印キーで右が広げ、ベロシティレーンの境界は上下の矢印キーで上が高くする。刻みは幅と高さで共通で、上限・下限はドラッグと同じである。

ノート等のジェスチャ中は境界の操作を始めない。表示用状態がある間、ランタイムは編集面とトラック一覧のポインタの押下・クリック回数・ホイールを無視し、ノート入力を始めない。境界の操作はジェスチャに数えず、再生の追従を一時停止しない。Project・履歴・未保存状態・発音を変えない。

**ドラッグ中の描画:** 境界のドラッグはポインタの移動ごとに描き直すので、1回の移動の処理を、変わった領域の描き直しに絞る。

- `preview-layout` はlayoutだけを `applyLayoutPatch` で検証し、設定全体(キー割当・マウス割当・配色)を解決し直さない。離したときの `update-layout` は従来どおり `applyConfigPatch` で検証して保存する。
- 編集面の配置はトラック一覧の3項目(`trackPanelWidthPx`・`trackPanelVisible`・`trackPanelMinimized`)を読まない。Sceneはこの3項目だけが異なる `layoutPreferences` を前と同じ入力として扱い、前のフレームの部分の参照を返す。この項目の一覧は `application/editor/layout.ts` に `editorAreaLayout` と並べて1つだけ置く。
- `AppSnapshot.trackRows` は、トラックの列(`Project.tracks`)・トラックの表示の状態(`EditorSession.trackViews`)・編集対象が変わらない間は同じ参照を保つ。視点・ヘッド・ノートの変更では作り直さない。UIは行(`TrackRow`)ごとにmemoし、配置の変更や並べ替えの挿入先の変化では変わらない行を描き直さない。
- 表示用状態の間は、各領域の中身を動かした分だけ平行移動して描き、中身を作り直さない(U205)。runtimeは最初の `preview-layout` の時点の保存済みのlayoutと編集面の大きさを起点(`SceneInput.layoutAnchor`)として持ち、表示用状態を捨てるか確定するまで変えない。Sceneは、表示の配置から各領域の描画の原点を起点の配置の原点へ戻した平行移動(`geometry.contentOffsets`)と、その分だけ戻した矩形(`geometry.contentLayout`)を求め、各部分(ノード・辺・鍵・行・ノート・グリッド線・小節線・変化点・ベロシティの棒)を `contentLayout` から作った描画用の配置と軸で作る。編集ヘッド・再生ヘッド・変更のダイアログの対象の位置(`editHead`・`playHeadX`・`ruler.editorTarget`)とスクロールバーは表示の座標のままとし、UIは平行移動の外に描く。原点は、トネッツ図は中央(中央に寄せて描くため)、鍵盤は左端、ピアノロール・時間軸・ベロシティレーンはピアノロールの左端(横)とベロシティレーンの上端(ベロシティレーンの縦)とする。大きさは表示のものを使うので、広がった所の中身も作る。UIは各領域を表示の矩形で切り抜き、その中を `contentOffsets` だけ平行移動して描く。`geometry.layout`・`timeAxis`・`tonnetz` などの公開の配置と軸は表示のままで、入力と当たり判定とruntimeはこれを使う(表示用状態の間は入力を受けない)。起点がないときは平行移動が0で、`contentLayout` は `layout` と同じ参照である。
- Sceneは、前のフレームの部分の列(ノード・辺・鍵・行・ノート・グリッド線・小節線・変化点・ベロシティの棒)のうち値が等しい項目の参照を返し、すべて等しければ列の参照も返す。UIの項目ごとのmemoが働き、平行移動だけの領域と、縦の配置の変わらないベロシティレーンの境界で、変わらない項目を描き直さないためである。
- 部分を作る関数はそれぞれ読む値だけ(描画用の配置のうちその領域の矩形と軸など)を入力に持ち、memoは入力の各欄の参照で判定する。描画用の配置・軸と時間軸のレーンは、値の等しい部分の参照を前のフレームから引き継ぐ。大きさの変わらない領域の部分は作り直されず、値の比較は小さな配置の値だけに掛かる。項目の値の比較は、部分を作り直したときにだけ行う。
- 発光・再生中の印・輪郭は、元の項目ごとに変わる欄だけを比べて付け直し、同じなら前の装飾した項目を返す。再生中のフレームごとに全項目を作り直して深く比べると、表示中のノート数に比例して重くなるためである(計測は[plan.md 第10.2節](plan.md#section-10-2))。
- ツールバー・閉じたダイアログ・通知は、使う値が変わったときだけ描き直す。snapshot全体を受け取らず、使う値だけを受け取る。
- UIは計測した編集面とトラック一覧の大きさを、大きさが変わったのと同じフレームの描画に反映する。ResizeObserverの通知の中で同期的に描き直し、編集面の大きさの `resize` を描画の確定(`useLayoutEffect`)から送る。トラック一覧の幅を変えた描画と、広がった編集面のSceneの描画が別のフレームになると、右端のスクロールバーやベロシティレーンのボタンが1フレームずれて見え、トラック一覧の境界線も一覧の端から遅れるためである。

<a id="section-8-7"></a>
### 8.7 マウス設定(P3B追加、実装済み)

動作の正本は[第3.16節](spec.md#section-3-16)。既存の `Keymap` へポインタを混ぜず、設定の検証・保存経路を共有する。既定セットは現在の入力、選択、修飾キー、ホイール、中ドラッグ、トラックの操作を再現する。候補19〜23を追加せず、複数ノートの端反転も撤退する。反転設定のUI名は「単ノートの端の反転」とし、複数選択に効く設定のように見せない。

#### 画面の語とコードの名前

画面の語とDTOの名前は一致しない(DTOの名前は保存形式と公開APIに出るため変えない)。対応は次のとおり。型は `application/config` の公開エントリにある。

| 画面の語 | コードの名前 |
| --- | --- |
| 開始割当 | `PointerBinding`、`MousePreferences.bindings` |
| 操作中の割当(操作中に別のボタンを押したとき) | 押下の系統の `PointerBinding`(`trigger.kind: 'press'`、場所 `active-gesture`、操作 `cancel`) |
| 補助割当(操作中の補助割当) | `GestureModifierBinding`、`MousePreferences.gestureModifiers` |
| 機能する場所 | `contexts`(`PointerContext`) |
| 機能する操作 | `scopes`(`GestureModifierScope`) |
| 入力、入力の種類 | `trigger`(`click`・`double-click`・`drag`・`wheel`・`press`)、ホイールの `source` |
| 操作 | `action`(`PointerAction`)、一覧は `POINTER_OPERATIONS` |
| 効果 | `effect`(`GestureModifierEffect`)、一覧は `GESTURE_EFFECTS` |
| キー、修飾キー | `key`、`modifiers`(入力では `PointerModifiers.keys` と各修飾キーの真偽) |
| 完全一致 | `exact` |
| 競合、競合先 | `inspectMouseBindings` の `conflicts`、UIの競合の計画(`planPointerConflicts`・`planGestureConflicts`) |
| 競合先を外す | `withoutPointerContexts`・`withoutGestureScopes`(場所またはscopeを外し、空になれば行を消す) |
| 統合(行のボタン) | 入力と操作が同じ前の行へ場所をまとめ、1つの割当にする。補助割当では効果とキーが同じ前の行へscopeをまとめる(`canIntegratePointerRows`・`sameGestureEffectModifiers`・`mergeAssignmentRows`) |

マウス割当のページ(`src/ui`)は次のように分ける。子モーダルは自分のフォームの状態と、候補・競合・確定の処理を持つ。ページは、どの子モーダルをどの初期値で開くかだけを持つ。

| ファイル | 持つもの |
| --- | --- |
| `MouseBindingsPage.tsx` | 一覧の表示、子モーダルの開閉と初期値、競合のない削除のすぐの保存、既定値への復帰、閉じた後のフォーカスの戻し先 |
| `MouseBindingTables.tsx` | 開始割当・操作中の割当・補助割当の一覧の表 |
| `PointerBindingEditor.tsx` | 開始割当と操作中の割当の子モーダル |
| `GestureBindingEditor.tsx` | 補助割当の子モーダル |
| `PointerBindingDeleteDialog.tsx`・`GestureBindingDeleteDialog.tsx` | 削除で競合が出るときの確認 |
| `MouseBindingInputField.tsx` | ボタン・ホイール・キーを押して入力を取り込む欄 |
| `MouseBindingConflictPanel.tsx`・`MouseBindingConflictRows.tsx` | 競合の表示と外す候補の選択 |
| `mouseBindingEditorState.ts` | ページの状態と子モーダルの初期値の型 |
| `mouseBindingEditorOptions.ts` | 子モーダルの選択肢(操作、入力の種類、場所)とフォームから割当を作る処理 |
| `mouseBindingConflicts.ts` | 競合の計画と、場所・scopeを外す処理 |
| `mouseBindingEdits.ts` | 外す候補、行の作り直し |
| `mouseBindingLabels.ts` | 表示名(操作、場所、入力、効果、修飾キー) |
| `mouseBindingRows.ts` | 一覧の並べ替え、同じ割当の比較、統合できるかの判定と統合 |

#### 設定DTOと所有

次の型とフィールドを使う。型は `application/config` の公開エントリへ置き、UI・runtime・interactionが同じ定義を参照する。配列と子のDTOも深く読み取り専用にする。値の一覧(修飾キー、ボタン、場所、入力の種類、操作の種類、軸、scope等)は `config.ts` の `as const` の配列に1回だけ書き、型・保存値のschema・許可の規則・UIの表示名の表をそこから導く。

```ts
type ModifierKey = 'ctrl' | 'shift' | 'alt' | 'meta';
type PointerButton = 'left' | 'middle' | 'right';
type ButtonPointerTrigger = Readonly<{ kind: 'click' | 'double-click' | 'drag'; button: PointerButton }>;
type WheelPointerTrigger = Readonly<{ kind: 'wheel'; source: 'x' | 'y' | 'y-or-x' | 'xy' }>;
type PressPointerTrigger = Readonly<{ kind: 'press'; button: PointerButton }>;
type PointerBindingBase = Readonly<{
  contexts: readonly PointerContext[];
  modifiers: readonly ModifierKey[];
  key?: string;
  exact?: boolean;
}>;
type PointerBinding =
  | (PointerBindingBase & Readonly<{ trigger: ButtonPointerTrigger; action: ButtonPointerAction }>)
  | (PointerBindingBase & Readonly<{ trigger: WheelPointerTrigger; action: WheelPointerAction }>)
  | (PointerBindingBase & Readonly<{ trigger: PressPointerTrigger; action: CancelPointerAction }>);
type GestureModifierBinding = Readonly<{
  scopes: readonly GestureModifierScope[];
  modifiers: readonly ModifierKey[];
  key?: string;
  effect: GestureModifierEffect;
}>;
type PointerModifiers = Readonly<{
  ctrl: boolean;
  shift: boolean;
  alt: boolean;
  meta: boolean;
  keys?: readonly string[];
}>;
type MousePreferences = Readonly<{
  bindings: readonly PointerBinding[];
  gestureModifiers: readonly GestureModifierBinding[];
  editing: PointerEditingPreferences;
  navigation: PointerNavigationPreferences;
}>;
```

`PointerContext` はspecの表にある場所を列挙し、ノート本体・左右端、ベロシティ先端・背景、トラック行・表示・ソロを別の文脈にする。取消のための `active-gesture` も持つ。`press` はこの文脈の取消だけに使う。`PointerAction` は入力、選択の各演算、移動、端のリサイズ、値のドラッグ、カーブ、ヘッド・時間範囲・ループ、パン・ズーム、トラック操作、メニュー、および `command: ShortcutCommand` の判別可能なunionとする。「何もしない」は操作に持たず、組合せを止めるには `exact` を使う。パンの軸、ズームする軸とドラッグの入力軸、ベロシティホイールの通常／微調整も操作の値に含める。未対応の場所・トリガー・操作は構築時に拒否する。

開始割当は入力の系統(ボタン、ホイール、操作中の押下)で分けたunionとし、系統によって持つ項目が違う組を型で禁じる。ボタンの系統は `button` を、ホイールは `source` を持つ。ドラッグのズーム(`ButtonPointerAction` のズーム)は入力軸 `inputAxis` を必ず持ち、ホイールのズームは持たない。ベロシティのホイールはホイールの系統だけ、取消(`cancel`)は押下の系統だけが持つ。項目の形が同じで値の組だけが許されないもの、つまり場所と操作、場所と入力の種類、ボタンの系統の中での入力の種類と操作(矩形選択はドラッグだけ等)、パンの軸とホイールのsource、補助割当の効果とscopeは、型にせず許可の規則の表で判定する。これらまで型で分けると、系統の組合せの数だけunionが増え、割当を作り直す処理が系統ごとに同じ本体の複写になるためである。TypeScriptは `binding.trigger.kind` のような入れ子の判別子では割当を絞らないので、系統で絞るときは公開の型ガード `isButtonPointerInput` を使う。保存値のschemaも同じ3系統のunionとし、系統の違う組は読込で不正な値として扱う。

許可の規則は、互いに独立した次の表の積として `application/config` の1つのファイルに置く。場所ごとに働く操作の種類、場所ごとに受ける入力の種類、操作の種類ごとに取りうる入力の種類(場所によらない)、場所ごとのパンの軸とズームの軸である。これにホイールのsourceとパンの軸の対応(`xy` は `both` だけ、ほかのsourceは `both` 以外)を加える。問い合わせは、入力と操作の組(`PointerTriggerAction`)が働ける場所を返す `allowedPointerContexts` と、効果が働けるscopeを返す `allowedGestureScopes` の2つとし、割当の許可(`isAllowedPointerBinding` 等)もこれで判定する。割り当てられる操作と効果の一覧(`POINTER_OPERATIONS`、`GESTURE_EFFECTS`)も同じ場所に置き、UIはこの一覧と問い合わせで選択肢とセルの状態を決める。UIが許可を知るために偽の割当を作って判定に通すことはしない。割当の許可は設定の読込とパッチの適用で1回だけ確かめ、解決関数は確かめ済みの `MousePreferences` を受け取って割当を確かめ直さない。DOMから来る入力(場所、トリガー、修飾キー、キー、delta)は解決関数が確かめる。

`contexts` は割当が働く場所の集合で、1つ以上を持つ。保存値は重複のない配列とし、`PointerContext` の定義順へ正規化する。割当は、そのすべての場所が入力と操作を許すときだけ有効とし、1つでも許さない場所を含めば割当全体を拒否する。pressは `active-gesture` だけで働き、`active-gesture` はpressだけを許すので、取消の割当は他の場所と同じ割当に入らない。読込とパッチでは各割当の場所・修飾キー・キー・完全一致の指定だけを正規化し、割当の数と順は変えない。`exact` は真のときだけ `exact: true` として残し、偽と省略を同じ形にする。完全一致の指定は入力の一部として扱い、同じ入力かどうかの比較に含める。同じ入力と操作の割当が複数あるときは、場所が重なっても、すべてが同じでもまとめず、利用者が分けた割当を保つ。それらは同じ場所で同じ操作に決まるので競合しない。既定値は共通の操作を1つの割当にまとめた状態で提供する。この正規化は `application/config` の公開関数1つで行い、UIも候補の比較に同じ関数を使う。

`GestureModifierScope` は入力、移動、リサイズ、矩形選択、時間範囲選択を区別する。補助割当は働くscopeの集合 `scopes` を1つ以上持ち、開始割当の `contexts` と同じく、定義順への正規化、すべてのscopeが効果を許すときだけの許可、同じ効果と修飾キーの割当をまとめずに保つ規則を使う。`GestureModifierEffect` は複製、軸の上書き、一時スナップ、選択演算の判別可能なunionとし、各効果の種類も定義する。効果ごとに使えるscopeは `GESTURE_EFFECT_SCOPES` の1つの表で定め(複製・軸はノートの移動、一時スナップはノートの入力・移動・リサイズ、選択は矩形選択・時間範囲選択)、許可の規則とUIの選択肢はこの表を引く。修飾キーもキーもない指定は、開始割当では許し、補助割当では拒否する。同じ修飾キーの重複は除去し、Ctrl・Shift・Alt・Metaの一定順へ正規化する。Ctrl/Metaを合成したフラグを保存せず、既定値に必要な別名を列挙する。

`key` は修飾キーでないキーを1つだけ表し、開始割当と補助割当で同じ規則を使う。値はキー割当の `KeyChord.key` と同じ論理キー(`KeyboardEvent.key`)とし、キー割当と同じ規則で、空、修飾キーの名前、Dead・Process・Unidentifiedを拒否する。正規形は、`' '` を `'Space'` に、1文字のキーを小文字にしたものとし、それ以外の名前(`ArrowUp`、`F1` 等)はそのまま残す。比較は正規形の一致で行う。1文字のキーは大文字と小文字を区別せず、名前は綴りのまま比べる。キー割当の `KeyChord` の同値判定も同じ正規形を使う。この正規化は `application/config` のキーの関数1つで行い、割当・補助割当・入力の `keys` とUIの比較が共有する。`PointerModifiers.keys` は押しているほかのキーの集合で、省略は空と同じとする。表示はキー割当と同じく1文字の英字を大文字にし、`Space` 等の名前はそのまま書く。

| `PointerEditingPreferences` の項目 | 方針ID・値 |
| --- | --- |
| `inputPitch`、`inputStartSnap` | `start / end`、`floor / nearest` |
| `clickLength` | 下記の `PointerClickLength` |
| `inputDirection`、`inputVelocityMode`、`inputVelocity` | `forward / both`、`fixed / remember`、1〜127 |
| `moveSnap`、`resizeSnap` | それぞれ `relative / absolute` |
| `singleNoteResizeCrossing`、`resizeLeftEnabled`、`noteEdgeHandlePx` | `stop / reverse`、boolean、有限かつ非負のCSS px |
| `moveAxis` | `free / dominant / initial / time / pitch` |
| `selectionHit`、`selectedNoteClick`、`afterInputSelection` | `intersect / contain / onset`、`collapse / preserve`、`replace / add / preserve` |
| `resizeMinimum`、`overlap` | `individual / group`、`preserve / truncate-earlier / replace-existing` |
| `headAfterEdit` | `position / nearest-grid / preserve`(既にあるノートや変化点を編集した後の編集ヘッド) |

クリックの長さは、方式ごとの子の設定をその方式のときだけ持つ判別可能なunionにする。固定音価の拍数は記憶した長さの方式に存在せず、記憶の対象はグリッドや固定音価の方式に存在しない。

```ts
type PointerClickLength =
  | Readonly<{ kind: 'grid' }>
  | Readonly<{ kind: 'fixed'; beats: Readonly<{ numerator: number; denominator: number }> }>
  | Readonly<{ kind: 'remember'; from: 'input' | 'resize' | 'selection' }>;
```

`beats` は4分音符を1拍とするm/n拍で、分子・分母は1以上の安全な整数とする。約分せずに保存し、上限は設けない。長さはクリック時に `max(1, round(ppq × numerator / denominator))` tickとし、Durationとして不正なら既存の入力失敗の通知を使う。`from` は後者ほどspecに定めた記憶対象を追加する。パッチの `editing.clickLength` はunionの値全体を置き換え、拍数だけの部分パッチは持たない。読込時に不正または旧形式の `clickLength` は既定値へ戻して通知し、旧 `fixedLength`・`rememberLengthFrom` は未知キーとして扱う。開発中の形式は移行しない([第1.1節](spec.md#section-1-1))。組込み既定はグリッドとし、compositionは方式ごとの既定値(固定音価は1/4拍、記憶の対象は新規入力)も公開してUIへ注入する。

`PointerNavigationPreferences` はスクロール・パン・ホイールズーム・ドラッグズームそれぞれの軸別の感度と反転、時間・音高のズーム中心、自動スクロールの操作別ON/OFF・端の幅・最大速度、追従再開の `operation / stop / manual` を持つ。時間・音高・トネッツ横方向を使える操作だけに列挙し、存在しない軸の値を作らない。感度・自動スクロールの幅と速度は有限かつ正、反転はbooleanとする。幅は実際の領域の半分までで使い、狭い窓で両端の開始領域が重ならないようにする。設定の既定値・係数の上下限はcompositionに集める。

`AppConfig.mouse` と `ConfigPatch.mouse` を追加する。パッチは割当配列・補助割当配列をそれぞれ全置換し、editingとnavigationは指定した葉だけを更新する。空配列は明示的な割当解除であり、既定へ戻さない。キー・配色・一般設定の兄弟を保持し、同値な更新ではmouseの参照と保存回数を保つ。設定版は0のままとし、既存設定のmouse欠損は組込み既定で補完する。読込時の割当と補助割当は競合を相互に検証する1単位とし、不正ならこの2配列を既定へ戻して通知する。編集・視点の不正な葉はその葉だけを補完する。更新パッチは最終形を一括検証し、失敗なら有効値を変更しない。

編集面へ渡す端の幅と左端の有効・無効は `AppConfig.mouse.editing` を正本にし、Scene構築時に `SceneInput.noteEditing` として渡す。`ViewConfig` には端の幅を持たない。ベロシティの既定値も同様に、ポインタ入力時にmouseの指定値または記憶から決める。ポインタ用の利用者設定と二重に管理しないよう、利用がなくなった旧 `InteractionConfig.defaultVelocity` は削除した。外部MIDIのステップ入力は受信したベロシティを使う。閾値・ベロシティ先端の幅は現行の注入を続ける。

#### 入力の解決と競合

UIはDOMイベントの点・ボタン・buttons・4修飾キー・押しているほかのキーの集合と、deltaModeをCSSpxへ揃えたwheelの両deltaをruntimeへ渡す。中ドラッグやCtrlホイールをUI内で直接実行しない。runtimeはSceneの当たり判定で開始文脈を決め、`application/config` の純粋な解決関数を通す。左端無効なら当たり判定の時点で本体とする。トラック操作も同じ解決を使うが、フォーム部品の標準操作へ広げない。

開始割当はmodifier集合の包含と指定数で比較する。候補は、入力の場所を `contexts` に含み、トリガーの種類とボタン(wheelは成立するsource)が入力と一致し、必要な修飾キーをすべて押している割当とする。`key` を持つ割当は、そのキーを押しているときだけ候補になる。指定数は修飾キーの数に、`key` があれば1を足したものとする。クリック・ダブルクリック・ドラッグは押下時に別々に解決し、種類の違う割当どうしを比べない。解決は入力の場所を含む割当から候補を選び、検証は割当を場所ごとに展開して行うので、どちらも場所ごとに1行ずつ書いた割当と同じ結果になる。最大指定数の候補(wheelでは次段落のsourceの優先を適用した後)が異なる操作に決まるときは、キーの組をShift・Ctrl・Meta・Alt・ほかのキーの順の強さで比べ、2つの組で違うキーのうち最も強いキーを含む組を選ぶ。ほかのキーどうしは正規形の文字列のUTF-16の順で前のものを強いとする(U135)。選んだ組の候補がなお異なる操作に決まる状態、つまり修飾キーとキーの組まで同じ割当が異なる操作に決まる状態だけを競合とする。検証は同じ場所・トリガーに対して、16通りの修飾状態と、押しているほかのキーの集合を組み合わせて列挙し、この競合を返す。ほかのキーの集合は、空、その場所・トリガーの割当に現れるキー1つずつ、その2つずつの組とする。1つの割当はほかのキーを1つまでしか持たないので、2つの割当にまたがる競合はこの範囲で現れ、割当に現れないキーを押しても新しい競合は生じない。同じ操作の最大候補が複数残れば、消費する修飾キーとキーはそれぞれ候補の集合の和とし、どの候補を先に読んでも同じ結果にする。操作の同値は操作IDとすべての引数で判定する。

残った候補に完全一致の割当があり、押した修飾キーとほかのキーから、消費する修飾キー・キーと、その操作の補助のscopeを持つ補助割当の修飾キー・キーとを除いて残るキーがあれば、結果を未割当(null)とする。指定数の少ない候補へは移らない。補助のscopeは、ノートの入力が `input`、移動が `move`、左右端のリサイズが `resize`、矩形選択が `marquee`、時間範囲選択が `time-range` で、ほかの操作は補助を持たない。このため `resolvePointerBinding` は割当だけでなく補助割当も含む `MousePreferences` を受け取る。単クリックとダブルクリックの併用の検証も、修飾状態ごとにこの判定まで含めた結果を使う。

補助は入力のscopeを `scopes` に含み、開始で消費していない修飾キーとキーで成り立つ割当だけを候補にし、検証では割当をscopeごとに展開して、scopeと効果の種類ごとに同じ判定(同じキーの順を含む)を使い、異なる種類は合成する。既定値のCtrl+Shift・Shift+Metaによる選択演算の補助割当はキーの順と同じ結果になるが、一覧で読めるように明示して残す。解決は配列順に依存せず、同じ操作に決まる重複は競合にしない。

ホイールの `source: x/y` は該当する非0成分を使い、`y-or-x` は縦が非0なら縦、そうでなければ横を使う。`xy` は二軸パンだけに使い、片方の成分が0でも他方が非0なら成立する。修飾指定数が同じで複数のsourceが成立した場合は `xy`、`y-or-x`、ズーム、横成分、縦成分の順に1操作を選ぶ。同順位で異なる操作が残れば競合とする。同じズーム操作がx/yの両sourceから同順位で残る場合はxを採用し、消費修飾キーは同順位候補の和を保つ。競合検証は各修飾状態について横だけ・縦だけ・両成分ありを列挙し、片成分では成立しない上位候補の陰に競合を隠さない。解決結果には採用したトリガーを含め、実行側はそのsourceでdeltaの成分を選ぶ。組込み既定の斜めホイール・Shift・Ctrlの優先は操作列で確認する。1イベントでズームを2回実行しない。

クリックとドラッグの候補は押下時の同じScene・設定・修飾キーで個別に解決して保持する。runtimeは操作開始時のmouse参照も保持し、その後の補助解決にも同じ割当・方針を使う。ドラッグへ移ったときはドラッグ側の開始修飾指定を消費し、クリック側の消費を引き継がない。補助は残る修飾キーから最新のイベントで求める。`GestureStart` へは `copy / axis / snap / selectionOperation` 等の意味的な値と開始時の設定を渡し、reducerからCtrl/Shift/Altの固定判定を除く。moveとendは同じ補助解決を通す。補助キー(ほかのキーを含む)の押下・解放でも最後のポインタ位置でプレビューを更新し、主操作を再開始しない。キー収集中・ダイアログ中にはこの経路を使わない。

押しているほかのキーはUIの1か所で追跡する。キー割当のショートカットと同じ局所UIの判定(入力欄・ダイアログ・IME・AltGraph等)を通ったkeydownで、正規化できる修飾キーでないキーを `code` ごとに記録し、同じ `code` のkeyupで外す。押している間にShiftを足して `key` が変わっても、押したときの値で外せるようにするためである。窓の失焦・非表示・ダイアログを開いたときは全部を外す。編集面とトラック一覧のポインタ・ホイールの意図はこの集合を `modifiers.keys` に入れ、ジェスチャ中にこの集合が変われば `pointer-modifiers` を送る。

マウスの割当に使うキー(開始割当・補助割当の `key` の集合。`application/config` の純粋関数で求める)を含むキーのショートカットは、keydownで実行せず保留し、ブラウザの既定動作を抑止する。そのキーのkeyupで、保留中なら実行する。保留は、キーを押している間に編集面かトラック一覧でポインタを押すかホイールを回したとき、押したときにジェスチャ中だったとき、失焦したときに捨てる。保留中のキーリピートは実行せず抑止する。マウスの割当に使わないキーのショートカットは、従来どおりkeydownで実行する(U136)。Escも同じ規則とし、Escをマウスの割当に使うと、キー割当の「キャンセル」は離したときに実行し、ジェスチャ中に押したEscではジェスチャを取り消さない(U145)。

クリックの確定待ちは時刻やタイマーで実装せず、押下・閾値・解放とブラウザのクリック回数で判定する。ダブルクリックは1回目の文脈と対象IDを保持する。単クリックが編集を確定する場所に別のダブルクリック操作が重なる設定は `ConflictingPointerBinding` として拒否する。既定の「空白クリックで入力／既存ノートのダブルクリックで削除」は最初の文脈が異なるので成立する。メニューは解放後のクリックだけで開き、同じボタンのドラッグ後には開かない。取消の別ボタンは有効ジェスチャ中に最優先し、そのイベントを新しい編集・メニューへ渡さない。複数ボタンの追加押下・開始ボタンの解放は、[Pointer Eventsの複数ボタンの規則](https://www.w3.org/TR/pointerevents1/#chorded-button-interactions)に従ってbutton・buttonsの変化から正規化し、pointerdown/upが来る場合だけに依存しない。

クリック回数は[ブラウザのclick・auxclick](https://www.w3.org/TR/pointerevents/#event-type-auxclick)のdetailから受け取り、pointerdown/move/upのdetailを使わない。単クリックの編集確定は解放経路だけで行い、回数通知から重ねて確定しない。dblclickも併用して二重実行しない。中・右ボタンの回数が実ブラウザで取得できることを接続時に確認し、取得できない場合は独自の時間閾値を追加せず、そのボタンのダブルクリックを撤退候補として報告する。contextmenuはブラウザの標準動作の抑止だけに使い、アプリのメニューを開く契機にしない。

ブラウザのメニューは、テキスト入力(文字や数値を打つ `input`、`textarea`、編集可能な要素)の上で押した右クリックのほかは、アプリのどこでも出さない(U198)。マウスの割当を受ける要素(編集面、トラック一覧の行・表示・ソロのボタン、マウス割当の入力欄)に限っていた抑止を、利用者の許可(「ブラウザの右クリックメニューが広範囲ででなくなってもかまいません」)を受けて広げた。contextmenuの来る時機が環境で違い、要素ごとの抑止では漏れるためである。Windowsでは右ボタンを離した後に来るので、離したときに開いたダイアログや、ドラッグで移った先の要素に届く(利用者の指摘。時間軸のレーンの右クリックで、追加のモーダルとブラウザのメニューが同時に出ていた)。macOSとLinuxでは押した直後に来て、MacではCtrl+左クリックでも来る([MDN](https://developer.mozilla.org/en-US/docs/Mozilla/Add-ons/WebExtensions/API/browserSettings/contextMenuShowEvent)、[Pointer Events #581](https://github.com/w3c/pointerevents/issues/581))。ほかのボタンを押したまま右ボタンを押すと、pointerdownではなくpointermoveが来る。Macなどでは一部の右クリックでブラウザのメニューが出ると報告された(利用者の指摘。手元にMac機がなく、漏れた経路は特定していない)。テキスト入力に届いたものでも、テキスト入力の外で右ボタンを押してから次にポインタを押すまでに来た最初のcontextmenuは、その押下に続くものとみなして出さない。右ボタンの押下は、右ボタンのpointerdownと、右ボタンが押されたことを示すpointermoveで捉える。抑止は `src/ui/browserContextMenuGuard.ts` の1か所でwindowに対して行い、要素ごとには抑止しない。Firefoxでは、Shift+右クリックと無効のボタンの上ではcontextmenuが来ずにメニューが出るので、抑止できない。

double-clickの解決には最初の押下時のmouse・修飾キー・点を使い、対象IDと文脈だけを最初のクリックから取って設定やキーは2回目のものを混ぜる方式にはしない。クリック列の途中でキーを離したり設定が更新されたりしても、その列のdouble-clickは開始時の割当で決まる。

時間軸の印の単クリックによるヘッド移動は解放時に実行する。既定の通常ドラッグはscrubを始めず、別のドラッグ割当へ進んだ場合にクリックだけのヘッド移動を残さない。通常の時間軸のscrubは既存どおり押下からプレビューし、取消で開始前のヘッドへ戻す。

P3Dで場所「ループの端」(`loop-edge`)と操作「テンポ・拍子・調の編集」(`edit-timeline-point`)を足した(U175)。ループの端で始めたループ範囲選択は、押した端の反対の端のtickを丸めずに固定し、動かす端だけをスナップする。ループの端でのクリックのヘッド移動は端のtickへ動かす。

時間軸の空白は、小節の行(`bar-row`、画面の語は「小節の行」)とレーンの空白(`timeline-lane`、「レーンの空白」)の2つの場所に分ける(U184)。同じ右クリックを、レーンでは変化点の追加、小節の行ではループの解除に使うためである。前の `time-axis` はなくし、保存した開始割当に `time-axis` があれば、読込の検証で開始割当と補助割当を既定へ戻して通知する(未公開の間は移行しない。[spec 第1.1節](spec.md#section-1-1))。当たり判定の `timeline` は、`row` が `bars` なら `bar-row`、レーンなら `timeline-lane` に対応する。マウス割当の表の時間軸のまとまりは、レーンの空白・変化点・小節の行・ループの端の順に並べる(`POINTER_CONTEXTS` の定義順)。上の2つがレーン、下の2つが小節の行の場所である。

テンポ・拍子・調の編集はレーンの空白と変化点でだけ働く。変化点では押した変化点(左端の薄い値ではその変化点)を、レーンの空白では押した位置を時間軸のクリックのヘッド移動と同じスナップの規則(`snapPolicy('nearest')`)でtickにしたものを対象にし、`state.timelineEditor` に種類・tick・形(`edit` か `add`。開いた時点で対象のtickに同じ種類の変化点があれば `edit`)を置く。対象はヘッドと独立で、開いた後にヘッドが動いても変わらない。`edit` で開くと対象の変化点を選ぶ(下記)。開いた編集のダイアログは局所のUIなので、単クリックにこの操作を割り当てたときは、メニューと同じく同じ場所・ボタンの別のダブルクリック操作と併用しない(U104)。

**変化点の選択:** `EditorSession` に `timelineSelection: readonly TimelinePointRef[]`(`TimelinePointRef = Readonly<{ lane: TimelineLane; at: Tick }>`、レーンの定義順・tickの昇順で重複なし)を置く。ノートの `selection` とは独立で、両方が空でなくてよい(利用者の指示。前の排他はなくした)。存在しない変化点と隠したレーン(第8.6節)の変化点を除いて並べ直すことは、`application/editor` の純粋な関数 `reconcileTimelineSelection(session, project, lanes)` 1つで行い、runtimeは1つの意図を処理し終えて公開する前に、入力が前の整合から変わったときだけ呼ぶ(第8.6節)。変化点の読み書き(位置の有効な値、値の書き込み、点の削除と移動、レーンごとのマップのコマンド)も同じ `application/editor/timeline-points.ts` に置き、レーンとProjectのマップの対応はそこにだけ書く。runtimeの `time-map.ts` は値の検証と通知と確定だけを持つ。`lanes` は表示中のレーン(`visibleTimelineLanes`)である。

選択の演算は、ノートと変化点の組 `EditorSelection = Readonly<{ notes: readonly NoteId[]; timelinePoints: readonly TimelinePointRef[] }>` に対する `applyEditorSelectionOperation(base, matches, operation)` 1つで行う(`application/interaction` の `applySelectionOperation` の隣に置く)。ノートと変化点のそれぞれに `applySelectionOperation` を使い、項目は鍵(ノートはID、変化点は `timelinePointKey` のレーンとtick)の集合で照合する。マーキーと時間範囲選択の移動ごとに、選択数と候補数の積で照合しないためである。置換は一致のない側を空にし、追加・除外・反転は一致のない側を変えない。クリックの選択(ノート、鍵盤・ノードの音高、変化点)、ノートの押下時と解放時のクリックの選択、矩形選択(変化点の一致はいつも空)、時間範囲選択がこの関数を使い、置換で反対側を外す規則を呼び出し側ごとに書かない。「選択済みノートのクリック」の `preserve` で選択中のノートを押したときは、両側の元の選択をそのまま返す。この設定は変化点には使わず、変化点の置換はいつもその変化点だけにする。

`EditSessionPatch` は `timelineSelection?: readonly TimelinePointRef[]` を持つ。`commitEdit` は、これがあればそれを、なくて `selection` が `'affected'` なら空を、それ以外なら編集前の変化点の選択を使う。`'affected'` は入力・貼り付け・複製・ステップ入力の結果で選択全体を置き換えるためである。`'add-affected'` と明示したIDの配列は変化点の選択を保つ。履歴の項目は編集前後の変化点の選択も持ち、Undo・Redoで戻す(ノートの選択と同じ)。選択だけの `GestureCommit`(`kind: 'selection'`)も同じ `EditSessionPatch` を持ち、runtimeは両方の選択を1回の `updateSession` で反映する。

演算を使わずに選択を置き換えるruntimeの経路は、反対側も明示して空にする。メニューを開いたノートの選択とベロシティの先端の選択の置き換えは変化点の選択を、`edit` で開いたダイアログの対象の選択はノートの選択を空にする。`add-timeline-point` は加えた変化点だけを選び、ノートの選択を空にし、編集ヘッドを加えた位置へ動かす。これを1回の `commitEdit` の `EditSessionPatch` で行い、Undoで選択とヘッドも戻す。`clear-selection` と、キー割当の「キャンセル」で取り消す操作がないときの選択の解除は、両方の選択を空にする。「すべて選択」は編集できるトラックの全ノートと3つのマップのすべての変化点を選ぶ。「選択を削除」は、ノートの `delete-notes` とレーンごとの `set-*-map` を1つの `compound` にまとめて1回の編集で消し、両方の選択を空にする。

**既にあるノート・変化点を編集した後の編集ヘッド:** 編集した位置からヘッドの行き先を求めることは、`application/interaction` の純粋な関数 `headAfterEditTick(position: Tick | null, policy: PointerHeadAfterEdit, grid: GridMap, snap: boolean): Tick | null` 1つで行う。`null` はヘッドを動かさないことを表す。`position` はそのまま、`nearest-grid` は `snap` が真なら `gridLineAt(grid, position, 'nearest')`、偽なら `position`、`preserve` は `null` を返す。使うのは次の3つで、どれも結果が `null` なら `EditSessionPatch.editHead` を省く。

- ノートの移動・複製・リサイズのジェスチャ。状態に、各move・endの時点の補助の `options.snap` で求めた `head: Tick | null` を持ち、`gestureHead` と確定の両方がこれを使う。押した時点の `mouse.editing.headAfterEdit` を開始の値に持つ。
- キーボードでのノート編集。`NoteCommandContext` に `headAfterEdit` と `snapEnabled`(セッションのスナップ)を持ち、移調・移動・長さの変更・クォンタイズ・結合の確定が使う。貼り付けとCtrl+Dの複製は使わず、`headAfterInsert` の位置へ動かす。
- `set-timeline-point`。変化点のtickを位置とし、セッションのスナップと現在のグリッドで求める。表示はページ送りしない(ダイアログが対象に付いているため)。

変化点の選択とダイアログを開くことではヘッドを動かさない。

**変化点の移動:** 許可の表で、操作 `move-note` を場所 `time-marker` でも許す。既定は、ノートの本体の左ドラッグの `move-note` の割当に場所 `time-marker` を加える。操作のIDと保存値は変えず、画面の名前を「ノート・変化点の移動」にする(補助割当のscope `move` と自動スクロールの対象の名前も同じ)。

変化点での移動は、ヘッドのscrubを印で始めるときと同じく、押したときではなくドラッグの閾値を越えたときに始める(`startDragAction`)。押したときに始めると、クリックの選択の割当(解放時に実行)を先取りするためである。始めるとき、押した変化点が押下時の変化点の選択になければ、ノートの選択を空にし変化点の選択をその変化点だけにして、その変化点だけを動かす。あれば押下時の選択のノート(編集できるもの)と変化点をすべて動かす。ノートを掴んだ移動では、掴んだノートが選択中なら押下時の変化点の選択も動かし、未選択なら動かさない。

移動のジェスチャはノートと変化点で1つとし、ノートの移動の規則(スナップ、境界、複製、閾値、キャンセル、重なり補正)を変化点に書き直さない。

- `NoteEditMoveStart` は、掴んだもの `grab: MoveGrab`(`Readonly<{ kind: 'note'; id: NoteId }> | Readonly<{ kind: 'timeline-point'; point: TimelinePointRef }>`)、動かす変化点の元の位置 `timelinePoints: readonly TimelinePointRef[]`、押した時点の3つのマップ `timelineMaps: TimelineMaps`(`Pick<Project, 'tempoMap' | 'meterMap' | 'scaleMap'>`。Projectをそのまま渡せる)を持つ。音高の移動に使う行の高さ・音楽空間・代表射影は `pitch: Readonly<{ rowHeight; space; projection }> | null` にまとめ、変化点を掴んだときは `null` とする。そのときは縦の動きを使わず、音高は変えない。`grabbedId` はリサイズの開始値だけが持つ。
- 移動の状態は、適用した時間の量 `tickDelta` と上記の `head` を持つ。時間の量は、掴んだノートの開始か掴んだ変化点の位置を基準に、ノートの移動の `moveSnap` の規則で求める。下限は動かすノートの開始と変化点の位置の最小値を0に止める量、上限は安全な整数を越えない量とする。
- 動かした後のマップは、`application/editor` の純粋な関数 `moveTimelinePoints(maps, points, delta, copy): TimelineMaps` 1つで求める。複製でなければ元の位置の変化点を消し、移動先と同じtickにある同じ種類の変化点(動かしていないもの)を消し、動かした変化点を値ごと移動先に置く。動かす変化点のないレーンは同じ参照のマップを返す。ドラッグ中の表示と確定とキーボードの移動がこの関数を共有する。変化点の削除も同じ形でマップを変え、確定の命令は、前後のマップで参照の変わったレーンの `set-*-map` として作る。
- 確定は、ノートの部分(移動は `replace-notes`、複製は `insert-notes`)と、変わったレーンの `set-*-map` による1回の編集とする(命令が1つならそれだけ、複数なら `compound`)。動かすノートがなければノートの部分を含めない。`EditSessionPatch` の `timelineSelection` に動かした後(複製では複製)の参照を入れる。時間の量が0で音高も変わらなければ確定しない。
- 公開の照会関数 `gestureTimelineSelection(state)` は、矩形選択と時間範囲選択では途中の変化点の選択を、移動では閾値を越えた後の動かした後の参照を返し、それ以外は `null` を返す。`gestureTimelineMaps(state)` は、移動の閾値を越えた後だけ動かした後のマップを返す。runtimeはSceneの `session.timelineSelection` を前者で上書きし、`SceneInput.timelineMaps` に後者を渡す。Sceneは `timelineMaps` を時間軸のレーンの描画と当たり判定にだけ使い、小節線・グリッド・ノートの色は `project` のマップで描く。

キーボードの「選択を左へ移動」「選択を右へ移動」は、ノートと変化点の選択をまとめて動かす。`shiftSelection` は、ノートと変化点の参照と3つのマップを受け取り、選択の最も早い位置(ノートの開始と変化点の位置の最小値)から `gridSteps` で1セルの量を求め、ノートと変化点に同じ量を使って、ジェスチャと同じ組み立てで確定する。変化点だけを選んでいるときも動かす。

既定の割当は、左クリックの編集ヘッドの移動をレーンの空白・小節の行・ループの端に、変化点の左クリックを選択の置換、Shift・Ctrl・Metaの左クリックを選択の反転に(ノートの本体・端の同じ割当に場所 `time-marker` を加える)、変化点の左ドラッグをノート・変化点の移動に(ノートの本体の割当に場所 `time-marker` を加える)、左ドラッグの編集ヘッドの移動をレーンの空白・小節の行に、Ctrl・Metaの左ドラッグの時間範囲選択と右ドラッグのループ範囲選択を4つの場所すべてに、右クリックのテンポ・拍子・調の編集をレーンの空白・変化点に、右クリックのループ解除を小節の行・ループの端に置く。P3Dの左ダブルクリックの編集は既定から外す。

ドラッグの操作は押したときに始める(パン・ズームは閾値を越えてから動く)。押したときに始めるとクリックの結果を先取りするものだけは、閾値を越えるまで始めない。それは次の2つである。

- クリックがノートの入力のとき。クリックの入力を押したときに始め、ドラッグに移ったら取り消してドラッグの操作を始める。パン・ズームだけは押したときに始める。
- ヘッドのscrubで、クリックが別の操作のときか印を押したとき。印のクリックは印の時刻へ移る。

ドラッグがノートの入力でクリックが別の操作のときは、押したときに入力を始め、クリックで終われば取り消す。押したときも閾値を越えたときも、同じ開始の関数(`startDragAction`)を通す。

編集面のポインタはruntimeの次のファイルに分ける。

| ファイル | 持つもの |
| --- | --- |
| `pointer.ts` | 部品の組み立てと、ホイールと押下の意図の振り分け |
| `pointer-press-lifecycle.ts` | 押下・移動・解放・クリック回数、取消のボタン、ドラッグの開始、押下が始めたscrubの移動・終了・取消 |
| `pointer-press.ts` | 押下の型(続いている押下と取り消された押下)、場所の判定、閾値、ボタンのビット、取消のボタンの判定。`head.ts`・`track-pointer.ts` も使う |
| `pointer-gesture-start.ts` | 各ジェスチャの開始の値を作って始める |
| `pointer-gesture.ts` | ジェスチャの適用と確定、開始時の設定(mouse、消費した修飾キーとキー、スナップ)、補助の解決 |
| `pointer-navigation.ts` | ドラッグとホイールのパン・ズーム |
| `pointer-wheel.ts` | ホイールの解決とベロシティのホイール |
| `pointer-actions.ts` | クリック・ダブルクリックの操作の実行 |
| `pointer-auto-scroll.ts` | 自動スクロール |

単クリックのmenuと、ファイル操作のsave-project/save-project-as/open-projectも、同じ文脈・ボタンのdouble-clickと競合させる。1回目で局所UIやネイティブのファイル選択が開くため、2回目を編集面のdouble-clickとして保証できない。save-projectは保存先の有無によってダイアログを開くので、設定検証を現在の保存先に依存させず同じ制限にする。

wheelのdeltaModeはUIでCSS pxへ揃え、同じ入力をアプリ内で複数回消費しない。lineの換算値はcompositionから注入し、pageはXに可視幅・Yに可視高さを使う。ベロシティホイールはruntimeで標準1段ぶんまでの端数を保持し、方向反転・対象変更・文脈変更で端数を消す。1イベント内の整数段を既存の値変更へまとめ、1履歴にする。連続イベントをタイマーで履歴へ結合しない。スクロールとパンは正規化した差分に感度と向きの係数を掛け、ズームは現行の指数に感度と向きを掛けて正の倍率を求める。ドラッグズームは開始点から指定した入力軸の差分を使い、各moveで現在倍率へ乗算し続けない。パンは現在のviewportへ直前の点との差分を加え、端でクランプされた後も逆向きの移動へ直ちに応答する。パン・ズームはProjectを変更せず、取消では操作を止めてその時点のviewportを保つ。

トラック一覧の `track-row` は行の色ハンドルと名前ボタン、`track-visibility`・`track-solo` は表示・ソロのボタンとする。ロック・ミュート・色・チャンネル・削除・改名の入力欄は標準の操作のままで、無効なボタンは割当を実行しない。UIは押下・移動・解放・回数と、DOMの行位置から求めた挿入先の行番号を `track-pointer-*`・`track-click-count` としてruntimeへ渡し、runtimeが押下時のmouseで編集面と同じ閾値・取消・回数の規則を適用する。並べ替え中の挿入先と改名中のトラックは `AppSnapshot.trackDrag`・`renamingTrackId` で公開し、並べ替え中はジェスチャ中として扱う。編集対象の表示の反転は表示ボタンと同じく実行しない。3種類の要素ではブラウザのメニューと中ボタンの既定動作を抑止する。キーボードによるボタン操作は割当によらずボタン本来の機能(編集対象・表示・ソロの切替)を実行する。色ハンドルのアクセシブル名は「〈トラック名〉を編集対象にする（ドラッグで並べ替え）」とし、編集対象のトラックでは `aria-pressed` を真にする。トラック用のメニューはないので、トラックの文脈には `menu` を割り当てられない。

最小化した一覧の色見本([spec 第3.17節](spec.md#section-3-17))も `track-row` とし、行と同じ割当で動かす。新しい場所を足さないのは、色見本が行を縮めたものだからである(U196)。runtimeは、押下の時点でトラック一覧が最小化されていれば(`layoutPreferences.trackPanelMinimized`)、その押下で並べ替え(`reorder-track`)と改名(`rename-track`)を実行しない。並べ替えはドラッグの割当がないものとして扱い、閾値を越えても何もせず、`trackDrag` は null のままとする。色見本には行の位置がなく挿入先を求められず、改名の入力欄を出す場所もないためである。ほかの操作(編集対象・表示・ソロの切替、単独表示、コマンド)は行と同じに実行する。色見本のアクセシブル名は「〈トラック名〉を編集対象にする」とし、編集対象では `aria-pressed` を真にする。打楽器の色見本は名前ボタンと同じく無効にする。

#### 編集・記憶・視点の接続

入力・移動・リサイズの方針は `GestureStart` にスナップショットとして保持する。直接入力の音高追従には開始時の音高軸と代表射影を渡し、音高が変わったときだけ試聴を切り替える。間接入力の座標は固定する。移動の絶対スナップは掴んだノートの開始だけを丸め、相対スナップは既存のグリッド関数を使う。リサイズも掴んだ端で共通の差分を求める。これらをノートごとに量子化し直さない。

単ノート反転は固定端と動く端の2つを状態に持ち、反転してもドラッグの基準点を取り直さない。入力の `spanFromDrag` へ反転処理を混ぜず、リサイズ側で処理する。複数リサイズは従来の個別制限か、各対象の許容差分区間の共通部分による制限を使う。動きが元へ戻れば、元のノートと座標へ戻る。軸の初回固定は閾値を超えた最初の状態に保持し、補助のON/OFFで初回の軸を取り直さない。

入力後の選択の「選択に追加」は、完全重複で入力先が既存ノートになる場合も含めて確定後にしかIDが決まらないので、`commitEdit` の選択patchに `'add-affected'` を加えて表す。入力後の選択の設定はポインタ入力に適用し、外部MIDIのステップ入力は入力したノートだけを選択する。

runtimeに長さ・ベロシティの記憶を持つ。新規入力(ポインタと外部MIDIのステップ入力)は追加されたノートの長さとベロシティを記憶し、ステップ入力の和音は最も早い、同時ならProjectの並びで先のノートを使う。リサイズと単独クリック選択は、操作開始時の `clickLength` が `remember` で、その `from` が対象に含むときだけ長さを、先端・本体のベロシティドラッグは掴んだノートの値が変わったときにベロシティだけを記憶する。記憶を読むのはポインタ入力だけで、ステップ入力の長さ(グリッド1セル)と受信ベロシティは変えない。設定には記憶方法だけを保存し、履歴に記憶を添付しない。確定の成功と主対象の実際の変更を確認してから記憶を更新する。Project置き換え時は両方を消す。設定変更では消さず、同じProjectで記憶モードへ戻したときに再利用できる。ベロシティレーンのマスクや対象の決め方は変更せず、本体ドラッグも既存のベロシティ遷移へ接続する。

自動スクロールは現在のTimerPort経路を使い、開始時の音楽座標軸と累積スクロール量を別々に持つ。端の判定は現在の可視枠、音楽位置の計算は固定軸へ累積量を加えた点を使う。入力中もanchorは動かさず、音高固定なら縦の自動スクロールを行わない。候補ノートは開始時のProject・編集可否で固定し、開始時に画面外だったノートも移動後の選択対象にできる。プレビューの描画位置は現在のviewportで求める。間接入力やベロシティカーブへこの経路を拡張しない。

自動スクロールは閾値を超えたジェスチャだけで始め、押した点が端の領域にあってもクリックを長いドラッグに変えない。端の幅は各軸で可視領域の半分までとする。時間範囲選択も矩形選択と同じく、開始時の座標でのスクロール範囲全体を境界にする。

追従の指定値は既存の `UserPreferences.followPlayback` を使い、runtimeに一時停止状態を追加する。`followPlayback && !followSuspended` を実際の追従条件とし、表示はON・一時停止・OFFを区別する。ポインタのジェスチャ(トラックの並べ替えを含む)の開始と、手動の視点操作(ホイールのパン・ズーム、スクロールバー、ツールバーのズーム、曲全体の表示)で一時停止し、再開規則は一時停止させた操作の開始時に固定する。キーボードによるノート編集では一時停止しない。snapshotの `followPlayback` は `on / suspended / off` を表示用に返す。新規Project・読込・disposeで一時停止を消す。追従ボタンによる再開は指定値をONのまま一時停止だけ解除し、OFF操作とは分ける。一時停止中にも音の再生は続ける。

#### 重なり補正と原子的な確定

重なりの計算は `application/interaction` の純粋な `planNoteOverlap` へ置き、設定DTOやマウスイベントをcoreへ渡さない。主編集を既存の `applyEdit` で仮に検証したProjectと変更前のProject、実際に書き換えたID、主編集の全対象ID、方針IDを引数にする。全対象IDは選択処理と置換での保護に使い、短縮では保護に使わない。ベロシティだけの差分や完全重複で増えなかったIDは補正を起こす対象から外す。非12平均律はこの追加分のUI対象外とし、現在の絶対ステップの一致を使う。

計画は短縮するノートと削除する既存IDを返す。短縮の対象には追加・移動・リサイズした主対象自身も含む。同じトラック・音高で、少なくとも一方が変更済みIDである重なり合う組を候補Projectから求める。開始の早い方の終端を遅い方の開始へ合わせ、一つのノートに複数の短縮位置があれば最小のものを使う。同時刻のNoteOn同士は短縮しない。補正前の候補から各終端を決定するので、処理順で結果が変わらず、短縮の連鎖で無関係な既存ノート同士を整理しない。短縮ではID・開始・座標・ベロシティ・ノート数を変えず、置換だけが全対象ID以外の既存ノートを削除する。主対象のいる編集可能トラックだけを処理し、CC等は対象にしない。主編集が無変更なら補正計画も空とする。後半を別ノートとして再発音する処理は加えない。

プレビューは主対象自身を補正後の同じIDの値から作り直し、補正だけを受けた既存ノートを追加して描く。既存ノートの補正前の表示を隠し、主対象の補正前後を二重に描かない。既存のID不要なプレビューDTOを使い、補正のためのIDは発行しない。離した時点で最終計画を計算し、無効な計画は失敗として主編集も確定しない。離散ステップのない音律(`UnsupportedPitchSpace`)では通知して主編集だけを確定する。

主編集と補正を既存の `replace-notes / delete-notes / insert-notes` の平らな `compound` へまとめ、主編集→補正の順で `commitEdit` を1回だけ行う。新規ノートを短縮するときも、主編集で発行した同じIDを後続のreplaceで更新する。補正で内容が一致する場合にも双方のNoteOnを残すため、短縮後の値を先にinsertへ混ぜない。選択は主対象のIDで明示し、補正も含む `affectedIds` 全体をそのまま選択しない。置換で削除された既存IDは維持する選択からも外す。ヘッドは主編集のpatchを保ち、記憶は補正後のProjectから更新する。Undo/Redoは主対象と既存ノートをまとめて復元し、再生中も確定後に1回だけ音の予約を更新する。設定変更自体はProject・予約を変えない。

#### 設定のページ

操作設定のダイアログ([第8.3節](#section-8-3))の「マウス割当」「編集動作」「視点操作」の3つのページで設定する。操作名は日本語で表示し、登録可能な場所と入力だけを選択肢に出す。任意の操作名やコードは入力させない。入力の種類は選択肢から選び、ボタンとキーは子モーダルの入力欄でマウスとキーを実際に操作して入れる。編集面そのものの操作からは収集しない。キー割当とマウス割当の表記(一覧、入力欄、競合の項)は、修飾キーをCtrl・Alt・Shift・Metaの順に書き、ほかのキーをその後に書く(U157)。表記の関数は `src/ui/keyLabel.ts` の1つを共有する。保存値の修飾キーの順(ctrl・shift・alt・meta)とは別である。

**マウス割当のページ:** キー割当([第8.5節](#section-8-5))と同じく、機能を先に置き、入力をその下位として読ませる。開始割当は場所で絞り込まず、場所を列とする表にし、列を縦に見てその場所の割当を総覧できるようにする。トラック一覧の場所で使える操作は、コマンドのほかは編集面と重ならないので、表は編集面(ピアノロール・ノート・ベロシティ・時間軸・鍵盤・トネッツの12列)とトラック一覧(行・表示・ソロの3列)の2つに分ける。表の名前は「ピアノロール・鍵盤・トネッツ図」と「トラック一覧」とする。「編集面」のような短い総称は画面では意味が伝わらないためである(U144)。編集面の中は分けない。パン・ズームの割当がピアノロール・ベロシティ・鍵盤・トネッツにまたがり、一括で変える割当を1行で見せるためである。両方の表に場所を持つ割当は両方の表に出し、入力の後に他方の表でも使うことを示す。各表は操作ごとにまとめ、その下に入力を1行ずつ並べる。列は操作名、入力、場所、入力ごとの「編集」「削除」、操作単位の「追加」とする。場所の列はまとまりと各場所の短い名前の2段の見出しを持ち、一覧をスクロールしても見出しを見える位置に保つ。場所のセルは表示だけとし、使う場所・使える場所・使えない場所の3つを区別する。使う場所には印を付け、使える場所は空にし、その入力と操作を許さない場所は薄く塗る。窓が狭く場所の列が収まらないときは、入力の行の下に割当の場所の名前を並べ、横スクロールを出さない。行を枠で囲まない。割当のない操作は一覧に出さず、一覧の下の「操作を追加」から加える。操作の並びは選択肢の定義順で固定する。入力はクリック・ダブルクリック・ドラッグ・ホイール、ボタンは左・中・右、ホイールは縦・横・縦か横・縦横、キーの少ない順に並べる。

操作中の取消は「操作中」の場所だけで働くので、場所の列を持たない「操作中に別のボタンを押したとき」の小さな一覧として、開始割当の一覧の下に同じ形で並べる。

同じ入力と操作の割当が複数あるときは、一覧で隣り合う。2つ目以降の入力の行に「統合」を置き、押すとその割当の場所を直前の行の割当へ合わせて自分を消す。統合しても場所ごとの割当は変わらないので、競合を確かめずに即時に反映する。「統合」は1つの表の中で隣り合う行にだけ置く。編集面だけに場所を持つ割当とトラック一覧だけに場所を持つ割当は、同じ入力と操作でも同じ表に並ばないので「統合」が出ず、編集と削除でまとめる。

入力はキーの表記と同じく修飾キーを先に書き、「Ctrl+左ドラッグ」「Ctrl+ホイール縦」「右ボタンを押す」のように表す。ほかのキーは修飾キーの後に書き、「Space+左ドラッグ」「Ctrl+R+左クリック」のように表す。ドラッグズームの入力軸は入力の属性として「Ctrl+中ドラッグ(横)」と書き、同じ軸のズームはホイールとドラッグを同じ操作の行にまとめる。完全一致の割当は入力の後に「(完全一致)」を付け、「左ダブルクリック(完全一致)」のように表す。

追加と編集は子モーダルのフォームで行い、キー割当と同じく競合を確定の前に示す。場所の変更も編集で行う。「操作を追加」は最初の欄で操作を選び、選んだ後に入力と場所の欄を出す。操作の選択肢は何らかの場所で何らかの入力を割り当てられるものだけとし、コマンドは別のグループにまとめる。操作の行の「追加」と「編集」は操作を固定し、見出しを操作名だけにする。入力の欄は入力の種類、入力欄、完全一致の順とし、その操作で許される値だけを出す(下の「入力の種類と入力欄」)。完全一致は項目名「完全一致」とチェックボックスとし、その下に「割当に含まれないキーを押していると働きません。この操作の補助割当のキーは使えます。」と説明を置く。場所の欄は下の「場所・scopeの欄」による。「操作を追加」は2つの表に共通の1つとする。追加は「操作を追加」も操作の行の「追加」も場所を選ばずに始め、許される場所が1つだけならそれを選んでおく。操作や入力を選び直して現在の入力が許されなくなれば許される最初の値へ移し、許されなくなった場所は外す。場所を1つも選んでいなければ確定できない。

編集は操作を固定し、入力と場所を変える。入力と場所の欄は追加と同じ規則とし、欄を元の入力と場所で埋めて始める。元の入力と場所と現在の候補は、下の「場所・scopeの欄」の表の2行(元、変更後)で示す。確定ボタンは「変更」とする。操作を変える編集は設けず、削除と追加で行う。追加・編集の候補と同じ入力と操作の割当がほかにあるときは、まとめずに別の割当とし、そのことを候補の下に示す。追加の候補が既存の割当と入力・操作・場所まで同じとき、編集の候補が元と同じときは無変更で閉じる。

**入力の種類と入力欄(利用者のフィードバック):** 入力の欄は、入力の種類、入力欄、完全一致の3つとする。入力の種類は選択肢で選び、入力欄では実際のマウスとキーの操作でボタンとキーだけを入れる。1回の操作から入力の種類まで推し量ると、その操作で使えない種類を取ったときに断るしかなく、入れてから断られるのはストレスが大きいためである。同じ値を2か所で編集させないため、ボタンの選択肢、キーの表記と「外す」のボタン、修飾キーのチェックボックスは置かない。

入力の種類は、その操作がどこかの場所で許す種類だけを、ラジオボタンで横に並べる。選択肢の数と中身をselectを開かずに見られるようにするためである。選択肢はクリック、ダブルクリック、ドラッグ、ホイール縦、ホイール横、ホイール縦か横、ホイール縦横の順とし、ズームのドラッグはドラッグ(横)とドラッグ(縦)の2つにする。ホイールの向きとドラッグの向きは入力欄で取らず、種類に含める(U143)。選択肢が1つしかない操作(ノート移動のドラッグ、メニューのクリック、操作中の取消のボタンを押す等)では、入力の種類の項目を出さない。ホイール縦か横を選んだときは「縦の回転を使い、縦がなければ横を使います。」、ホイール縦横では「縦と横の回転を両方使い、二軸に動かします。」を選択肢の下に1行で示す。

入力欄は、テキストの入力欄と同じ1行の大きさのフォーカスできる枠で、項目名を「入力」とする。枠の中に入れた値を、キー、ボタンの順で「Shift+左ボタン」「Space+中ボタン」「右ボタン」のように書き、ホイールの種類では「Ctrl+ホイール」「ホイール」と書く(U140)。キーの表記は一覧と同じ関数を使う。追加では、ボタンを使う種類の欄を空から始めて枠の中に「ここでボタンを押してください」と薄く書き、ボタンが入るまで確定できない。ホイールの種類はキーのない「ホイール」から始める。編集は元の入力から始める(U117・U141)。欄の下には、選んでいる種類に応じた説明を1行置く。キーは押さなくてもよいので、キーを押すことを前提にした書き方をしない。

| 入力の種類 | 説明 |
| --- | --- |
| クリック | クリックに使うボタンを、ここで押してください。そのとき押しているキーも組み合わせます。 |
| ダブルクリック | ダブルクリックに使うボタンを、ここで押してください。そのとき押しているキーも組み合わせます。 |
| ドラッグ(横・縦を含む) | ドラッグに使うボタンを、ここで押してください。そのとき押しているキーも組み合わせます。 |
| ボタンを押す(操作中の取消) | 操作中に押すボタンを、ここで押してください。そのとき押しているキーも組み合わせます。 |
| ホイール(4つの向き) | ここでホイールを回してください。そのとき押しているキーを組み合わせます。 |

入力欄の規則は次のとおりとする(U142)。

- ボタンを使う種類では、欄の上でマウスの左・中・右ボタンを押した時点で、そのボタンとそのとき押しているキーで欄を置き換える。離す・動かす・2回目の押下を待たない。種類は選択肢で決まっているので、押すだけで足りる。ほかのボタン(サイドボタン)は欄を変えない。
- ホイールの種類では、欄の上でホイールを回した時点で、そのとき押しているキーで欄のキーを置き換える。回した向きは見ない。ボタンの押下は欄にフォーカスを移すだけとする。
- キーの押下だけでは、欄にフォーカスがあっても、欄の表記も入力の値も変えない。欄を変えるのは上の2つのマウスの操作だけとし、キーはその時点で押しているものを取る。割当が実際に働くのもマウスの操作を起点とし、キーはそのとき押しているかどうかで効くので、入れ方をそれにそろえる(利用者の指示)。TabとShift+Tabはフォーカスの移動に使う。
- 押しているキーは、4つの修飾キーと、修飾キーでないキー(Esc・Tabを含む)のうち最後に押した1つとする。修飾キーはイベントの状態から取る。修飾キーでないキーは、子モーダルを開いている間、フォーカスの位置によらず子モーダルのkeydown・keyupで `code` ごとに追跡する。入力の種類のラジオボタンにフォーカスが残ったまま、Spaceを押しながら欄でボタンを押してもSpaceを取れるようにするためである。窓の失焦と子モーダルを閉じたときに追跡を消し、正規化できないキーは無視する。
- 入力欄で取るボタンとキーはどの操作でも許されるので、取った値を断る通知は出さない。
- 入力の種類を変えても、入れたボタンとキーを保つ。ホイールからボタンを使う種類へ戻したときは前に入れたボタンを使い、なければ空にする。
- 欄の上では、ブラウザのメニュー、中ボタンの自動スクロール、ホイールによるスクロールとズーム、欄にフォーカスがあるときのキーの既定動作を抑止する。
- 子モーダルを開いたときのフォーカスは、操作(効果)を選ぶ欄があればそれに、なければ入力欄に置く。
- 割当の追加と編集の子モーダルは、フォーカスの位置によらずEscで閉じない。キー割当の入力モーダルと同じく、Escもほかのキーと同じく割当のキーとして入れられるようにするためである(利用者の指示)。子モーダルのEscのkeydownの既定動作を抑止し、閉じるのは「キャンセル」とする。入力を取らない確認の子モーダル(既定に戻す等)は従来どおりEscで閉じる。

ボタンの選択肢を除き、キーの押下でも欄を変えないので、キーボードだけでは入力欄を変えられない。キーボードだけでできるのは入力の種類の選択である。OSが先に受け取る組合せ(Winキー等)も入れられない。どちらも、直接の入力が十分に働けばボタンの選択肢は要らないという利用者の指示と、欄をマウスの操作だけで変える利用者の指示による。

子モーダルの操作・入力の種類・入力欄・完全一致は、編集動作のページと同じく、左に項目名、右に部品を置く2列にそろえ、部品の下に説明を置く。窓が狭いときは項目名を部品の上に置く。その下に場所の欄を置く。操作中の取消は場所の欄を持たないので、入力欄の下に元と変更後の入力を文字で示す。

補助割当の子モーダルは、効果(追加のときだけ)、キー、機能する操作の順とする。キーは同じ入力欄の部品で項目名を「キー」とし、欄にフォーカスがあるときのキーの押下だけを取り、マウスの操作は取らない。補助割当は実際にも操作中のキーの押下で働くので、開始割当の入力欄と違いキーの押下で欄を変える。キーを押すたびに、そのとき押している修飾キーと最後に押した修飾キーでないキーで欄を置き換え、離しても戻さない。Escも入れられる。TabとShift+Tabはフォーカスの移動に使い、欄のキーにしない(U146)。枠の中に「Alt」「Ctrl+R」のように書き、追加は「ここでキーを押してください」から始める。説明は「使うキーを、ここで押してください。同時に押したキーをまとめて使います。」とする。補助割当はキーが1つ以上要るので、空のままでは確定できない。

**場所・scopeの欄(利用者と合意):** 一覧は場所・scopeを列とする表に印で示すのに、子モーダルが名前付きのチェックボックスを横に並べていると、同じものを表すと分かるまでの学習の手間が大きい。そこで子モーダルの場所・scopeの欄を一覧の1行と同じ部品にする。一覧と同じ表(編集面・トラック一覧、補助割当ではノートの操作・範囲選択)、同じ2段の見出しと列の並び、同じ印を使い、その操作と入力で使えない場所・scopeも隠さず薄く塗って列の位置を保つ。一覧との違いは押せることだけとし、押せるセルを枠と焦点の輪で示す。押せるセルはチェックボックスとして読み上げ、名前を場所・scopeの名前とし、Spaceで切り替える。編集の元と変更後は、文字の2行ではなく、この表の2行(元、変更後)で示し、行の見出しにそれぞれの入力の表記を置く。追加は変更後の1行だけとする。その操作で使える場所のない表は出さない。欄の見出しは、開始割当では「機能する場所」、補助割当では「機能する操作」とし、その下に一覧と同じ名前の表を置く(U144)。子モーダルの幅は表が一覧と同じ列幅で収まる幅とする。窓が狭く表が収まらないときは、一覧の狭い窓の表示と同じく、元の行を場所の名前の列挙にし、変更後の行を名前付きのチェックボックスにする(U139)。キー割当のモーダルは入力の取得のためにあり、集合の欄を持たないので変えない。

**競合(利用者のフィードバック):** 競合は、候補と競合する既存の割当(競合先)ごとに1行で示す。修飾状態ごとに行を分けず、「Ctrl+Shift+Metaを押したとき」のような状態を書かない。利用者が競合を見て決めるのは、変更をやめるか競合先を外すかであり、それには何と(操作と入力)どこで(場所)競合するかが分かれば足りるためである。修飾状態ごとの行は、1つの競合先でも修飾キーを足した組合せの数(8通り)×場所の数だけ並び、画面を埋めていた。競合がないときは競合の欄を出さず、「競合はありません。」とも書かない。

競合の欄は場所の表の下に見出しを付けずに置き、警告の色の「次の割当と競合します。このまま確定すると、競合先の割当が解除されます。」に続けて、競合先を行頭に印を付けた箇条で1件ずつ示す。導入の文は、確定したときに何が起きるかを述べる(利用者の指摘)。各項は、一覧の行と同じ「操作名の入力」に競合する場所を括弧で続けた1つの句とし、「メニューの右クリック（ピアノロールの空白）」のように書く(U152)。操作名・入力・場所を列に分けて離さない。列に分けると1件の競合が3件に見え、項と項の間より列の間が広いと縦の列のほうがまとまって見えるためである。項の下には小さな文字で、次を1文ずつ添える。入力が違うのに競合する項では理由を書く。クリックとダブルクリックの併用では、重なる組合せのうちキーの最も少ないもので「Ctrl+右クリックで「メニュー」が働くので、ダブルクリックと併用できません。」のように書く。ホイールの向きの違う割当では「斜めに回すと両方が働きます。」と書く。競合先を外すとその操作の割当が一覧からなくなる項では「この操作の割当がなくなります。」と書く。外すと割当が丸ごと消えるかどうかは書かない。外す場所は括弧で分かり、判断に要るのはその操作が働き続けるかどうかだからである(U147)。

場所の表の変更後の行では、候補が競合する場所のセルを警告の色にする(U149)。入力を変える・場所を外すと両方を残せることは、文で案内しない。自明な内容で、意味のある文を埋もれさせていたためである(利用者の指摘)。

競合の欄は、余白の近さで意味のまとまりを示す。欄の上は場所の表との間に節の間と同じ程度(16〜20px)を空け、欄の中は詰める。導入の文と箇条の間は2px程度、項と項の間は4px程度とし、項の中の句と添える文の間は空けない。候補との競合と既存の割当どうしの競合の間、箇条とチェックボックスの間は6〜8px程度とする。欄も項も枠で囲まない。文字は導入の文と箇条を13px、添える文を12pxとする。

子モーダルは画面の上から一定の位置に置き、中央に寄せない(U151)。競合の欄が現れて子モーダルが伸びても、入力欄や表が動かないようにするためである。入力欄で右ボタンを押してから離すまでに入力欄が動いたり、ポインタが欄の外へ出たりしても、その押下に続くブラウザのメニューは出さない(利用者の指摘。右クリックで競合の欄が現れて入力欄が逃げ、ブラウザのメニューが出ていた)。

競合があるときは、確定ボタンを「競合先を外して追加」「競合先を外して変更」とし、押すと競合先から競合する場所を外し、候補と1パッチで適用する。外す場所は競合先ごとにまとめ、場所がなくなる割当は削除する(U125)。競合先をチェックボックスで選ばせない。候補をそのまま確定するには競合先をすべて外すしかなく、選ぶ余地がないためである(U147)。競合先を外した結果、その陰にあった割当が新たに候補と競合するとき(クリックの割当を外すと、キーの少ないクリックの割当がダブルクリックと重なる等)は、それも競合先に含めて確定の前の一覧に出す。「キャンセル」は変更をやめ、有効値を変えない。競合を残したまま登録する選択肢は置かない(U150)。

候補と関わらない競合、つまり編集で元の場所や入力を外したことや割当の削除によって、既存の割当どうしが競合する場合は、関わる割当の組ごとに1項で「矩形選択の右ドラッグと、メニューの右クリック（ピアノロールの空白）」のように示し、理由は上と同じ規則で添える。導入の文は警告の色にする。どちらを外すかは利用者が決めるので、関わる割当ごとに「…から…を外す」「…を削除する」のチェックボックスを置き、競合が残る間は確定できない(U148)。補助割当の子モーダルで開始割当どうしの競合が生じるときは、その行だけを示して確定できなくする。

操作中の補助割当も同じ構成とし、scopeで絞り込まず、scopeを列とする表にする。効果の使えるscopeは、複製・軸がノートの移動、一時スナップがノートの入力・移動・リサイズ、選択が矩形選択・時間範囲選択に分かれ、2つの組にまたがる割当は作れない。そこで表をノートの操作(入力・移動・リサイズの3列)と範囲選択(矩形選択・時間範囲選択の2列)の2つに分ける。各表は効果ごとにまとめ、その下にキーを1行ずつ並べる。「効果を追加」は節に1つとし、効果、キー、scopeの順に選ぶ。キーは開始割当と同じ入力欄の部品でキーだけを取り、マウスの操作は取らない。効果の行の「追加」「編集」は効果を固定する。セルの3つの状態、scopeの欄、編集、競合の表示と解消、統合、狭い窓の表示は、開始割当の場所と同じ規則とする。競合の欄では、項を「複製のCtrl（ノートの移動）」のように効果のキーと機能する操作で示し、「この操作の割当がなくなります。」を「この効果の割当がなくなります。」にする。操作中の取消の一覧の行のボタンは、表の行のボタンと同じ大きさにする。文字と余白は[第8.3節](#section-8-3)の操作設定のダイアログの規則による。

**編集動作・視点操作のページ:** 設定を1列に並べ、各行の左に項目名、右に操作部品を置く。項目名の列と部品の列は節をまたいで揃え、窓が狭いときだけ項目名を部品の上へ置く。説明は部品の下へ小さく添える。親の値によって現れる子の設定は、親の行のすぐ下に項目名を1段字下げして置き、親子の間隔を兄弟の間隔より狭くする。親と子は1つのまとまりとして、次の兄弟との間に通常の間隔を取る。設定・まとまり・説明図を枠で囲まず、節は見出しと余白で区切る。チェックボックス1つや選択肢1つのために広い領域を割かない。

子の設定は、クリックの長さの固定音価(m/n拍の2つの整数欄)と記憶した長さの「長さを覚える操作」、新規入力のベロシティの値(指定値の方式では「値」、記憶の方式では「記憶がないときの値」)である。クリックの長さの方式を切り替えたときは、アプリの起動中にその方式で最後に使った子の値を戻し、なければcompositionの方式別の既定値を使う。この値はUIの一時状態で保存しない。

節の見出しと項目名は対象を特定できる語にする。編集動作の節は「ノートの入力」「選択」「ノート・変化点の移動」「ノートのリサイズ」「ノートの重なり」「編集ヘッド」とする。「ノート・変化点の移動」の移動のスナップの項目は「移動のスナップ」とし、選択肢を「グリッド線からのずれを保つ」「掴んだノートの開始か変化点をグリッド線に合わせる」とする。「編集ヘッド」の節には「既にあるノートや変化点を編集した後の編集ヘッド」の1項目を置き、選択肢を「編集した位置へ動かす」「編集した位置に最も近いグリッド線へ動かす」「動かさない」とし、その下に「ノートの移動・リサイズ・キーボードでの編集と、変化点の値の変更・移動に働きます。編集した位置は、「入力後の編集ヘッド」に従って編集した範囲の始点か終点です。グリッド線へは、スナップがONのときだけ寄せます。」と添える。自動スクロールの対象と補助割当のscopeも「ノートの入力」「ノートの直接入力」「ノート・変化点の移動」「ノートのリサイズ」のように書く。

視点操作の感度と反転は、行をホイールのパン・ドラッグのパン・ホイールのズーム・ドラッグのズーム、列を時間・音高・トネッツ横とする1つの表にし、各セルへ感度の数値と「反転」を置く。存在しない軸のセルは空にする。表の行見出しは項目名の列と同じ幅にし、数値欄をほかの行の部品の左端に揃える。自動スクロールの節は、対象の5つのチェックボックスを横に並べた「対象」の行と、端の幅・最大速度の行で構成する。項目名を部品の上へ置くのは、2列が入らない窓幅560px以下だけとする。

既定値への復帰は、選択肢が多いか組合せで既定が分からなくなるものにだけ置く。数値欄(固定音価、ベロシティの値、端の当たり幅)、感度と反転の表、自動スクロールの節、開始割当の全体(操作中の取消を含む)、補助割当の全体に置き、select単体とチェックボックス単体には置かない。場所単位・scope単位の復帰は置かない。開始割当の全体と補助割当の全体の復帰は、既定に戻す確認の子モーダル([第8.3節](#section-8-3))を出す。本文は「場所と操作中の取消を含む、すべての開始割当を既定に戻します。キー割当・補助割当・編集動作・視点操作は変わりません。」「すべての補助割当を既定に戻します。キー割当・開始割当・編集動作・視点操作は変わりません。」とする。ダイアログ全体の復帰は第8.3節による。

**説明図:** 選択の判定と重なりの補正の図は、実際の描画と同じ色で描く。ノートは現在の配色と編集対象トラックの色から公開の `resolveNoteStyle` で求めた通常の色、選択または編集中のノートは同じ関数の選択時の色と輪郭で描き、範囲の矩形はピアノロールの矩形選択と同じ色にする。音高はC、ベロシティは新規入力の値を代表に使う。テーマの強調色でノートを塗らない。図は選んでいる方式の1つだけを、部品の横か下に1行程度の高さで出す。選択の判定は、矩形に収まるノート、矩形の両側へはみ出すノート、矩形の中から始まり右へはみ出すノートに矩形を重ね、選ばれるノートを選択時の色で示す。3方式で選ばれるノートの組がそれぞれ異なる。重なりの補正は、編集したノートを後ろから重ねた例と前から重ねた例を、それぞれ補正前→補正後の小さな図で示す。既存ノートを通常の色、編集したノートを選択時の色とし、置換で消えた既存ノートは描かない。区間の数値は図に書かない。複数ノートの反転は選択肢として表示しない。

**確定:** 割当の追加・編集は子モーダルの「追加」「変更」で確定し、取消では有効値を変えない。「統合」は押したときに確定する。ほかのselect・checkboxは変更時、数値はEnter/失焦で確定する。確定した変更は即時反映・保存し、ダイアログを閉じても戻さない。保存中も同じ現在のAppConfigを使い、兄弟設定の更新を失わない。

既定値の保証は通常の操作だけでなく、追加の修飾キー、CtrlとMeta、右クリックと右ドラッグ、斜めホイール、複数選択の開始時のShift/Ctrlを含める。UIの操作説明は選択肢の意味と適用範囲に限り、DTO・処理層・保存キュー等を表示しない。
