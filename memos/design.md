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
| 操作設定 | キーマップ、マウス割当・編集方針・視点操作、グリッド、入力後の編集ヘッド、ドラッグ閾値 | `AppConfig.keymap`、`AppConfig.mouse`、`UserPreferences`、`InteractionConfig`。編集UIのない係数は既定設定を注入する |
| 表示設定 | 表示基底・シアー、縦横倍率の範囲、ノード径、ノートの端の当たり幅、ラベル、辺、余白、領域幅、表示有無 | `ViewConfig`。基底・シアーは新規入力の表示Xによる代表選択にも影響する。既存ノートは更新しない |
| 配色 | 12ピッチクラスのOKLCHパレット、テーマ固有色/カスタム基調色と音の色源、2つの混色強度、ノート/共通発光ごとのベロシティ連動、スケール外/黒鍵の変調、背景、輪郭、発光 | `AppConfig.appearance` に利用者の選択を保存し、`ResolvedAppearance` へ解決する。CSS変数とSceneは同じ解決結果から生成 |
| 音声 | 波形、ゲイン、エンベロープ、試聴の下限と上限の長さ、先読み幅・周期 | `AudioConfig`。音楽上のノート長と音源のリリースを混ぜない |
| テスト用の値 | 数値計算の許容誤差、境界ケースのfixture値 | テストの名前付き定数。製品の音楽データに混ぜず、UXの数値評価とは切り離す |

既定値は `composition/defaults` に集約し、`as const satisfies ...` 等で型検査する。CSS、テスト、変換関数に同じ値を重ねて直書きしない。ロジックの意味を持つ数値には名前・単位・根拠を付ける。式の0/1や添字まで無意味に定数化する必要はない。

<a id="section-8-2"></a>
### 8.2 初期値

既定値の正本は `src/composition/defaults.ts` で、`tests/contracts/defaults.test.ts` が検査する。値を変更するときは、既定値と該当契約テストを更新する。値の調整だけで解決しない場合は、操作や表示の設計自体も見直す。

<a id="section-8-3"></a>
### 8.3 設定UIへの移行

UIから変えられる設定は、入力後の編集ヘッド、スナップとグリッド、縦横の倍率、再生の追従、貼り付け先の切替、メトロノーム、ベロシティレーンの表示、キーマップ(第8.5節)と、配色設定画面の項目(第8.4節)である。配色UIには5対象の基調色源/カスタム単色/基調色強度と音色源/音色強度、notes/glowだけの独立した2つのvelocity checkboxを含める。今後の設定UIは次の順に追加する。

| 段階 | 設定UI | 詳細 |
| --- | --- | --- |
| P3B追加、一部実装 | マウス割当、編集方針、視点操作 | 第8.7節。設定DTO・検証・保存・補助の解決、編集面の開始割当と修飾キーを含むDOM接続を実装済み。別ダイアログは未実装 |
| P3C | 境界ドラッグによる幅変更、鍵盤・トネッツ図の非表示 | 第8.6節 |
| P4 | トネッツ図の表示基底・シアー | 第4.3〜4.5節。音楽データの基底・音律の変更とは別操作にする |

編集中の試聴は常に有効とし、ON/OFFの設定を追加しない。ノード形や辺等の既定設定は第8.1節の注入を続け、追加の編集UIは必要になった段階で範囲を定める。図の左右の向きはP4で表示プリセットを選ぶときに判断する。現在の `[4,-3]` では長3度が左上へ伸び、モック画像と左右が反転している。`DEFAULT_TONNETZ_HORIZONTAL` を `[-4,3]` にすれば揃う。

設定は検証可能なデータと組込みの方針IDで表現し、任意のコード実行プラグインは扱わない。設定スキーマの版は[第1.1節](spec.md#section-1-1)の方針でマスターとは別に管理する。

**共通操作の外観:** 通常ボタンの文字・背景・枠・角丸・font・cursorと状態表示は共通CSSで定め、ツールバー・キーマップ・配色・確認ダイアログ・トラック操作の個別セレクタは配置と密度を担当する。hoverは操作対象を示す面の変化、focus-visibleはキーボードの位置を示す輪郭、aria-pressedは持続的な選択を示す枠として区別する。hoverだけで追加の輪郭を出さず、disabledも共通の見え方にする。色は既存のテーマ変数に従う。メニューの枠なし行と塗り、実際の色を示す色見本、控えめなリセットアイコン、警告色を継承する通知は、意味の異なる表現として個別に残す。入力・select・range・checkboxは通常ボタンの規則へ混ぜない。分割と確認事項は [スタイル調整の指示書](ui-style-tasks.md) に記す。

<a id="section-8-4"></a>
### 8.4 色とテーマ

**責務:** ピッチクラスの12色は分析用の共通パレットとし、参照する表示対象だけに作用する。鍵盤、トネッツ、背景、ノート、共通発光は独立した色設定を持つ。トネッツの塗り・サブ発光リング、鍵盤の発光、背景の音高帯は共通発光から同じ色を得る。曲のスケールとトラック色はProjectの属性、配色設定と12色パレットはAppConfigの属性である。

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

`ThemeConfig`は`partColors: Readonly<Record<AppearanceTarget, OklchValue>>`と`trackPalette`を持つ。partColorsは5対象すべてのテーマ固有色の正本で、テーマUIから各色を編集する。`colors`は共有UI色、`partColors`は5対象の基調色、`trackPalette`はトラック色を持つ。notes/glowのテーマ固有色はtrackPalette[0]に追随しない。`ThemeOverrides`はcolors・trackPaletteに加えてpartColorsを部分上書きできる。partColorsと`customBaseColor`は色単位のL/C/H/alpha一式で検証・置換する。`ResolvedAppearance`は検証済み設定に解決済みthemeと`baseColors: Readonly<Record<AppearanceTarget, OklchValue>>`を加えたdeep readonly DTOとする。baseColorsはbaseSourceを解決した結果であり、非参照のcustomBaseColorは変更しない。

テーマを切り替えても、baseSource/customBaseColor、両強度、soundSource、両velocity checkbox、12色、所属変調、不透明度の選択を保持する。BとbaseSource=themeで選ばれたKは新しいテーマに追随する。soundSource=trackのAは従来どおりProjectの明示トラック色を優先し、明示色がない場合は新しいtheme.trackPaletteから解決する。customBaseColorと参照されない設定値は変更しない。

**テーマと保存:** ダーク・ライト、テーマ上書き、共通OKLCHピッカーを保つ。全フィールド、ネストしたDTO、ThemeConfig/Overrides、ColorStylePreferences、VelocityPreferences、プリセット、パッチはdeep readonlyとする。L/alpha/opacity/両intensityは0〜1、Cは0以上、Hは有限角度を0以上360未満へ正規化する。所属変調はL/C倍率のみで0〜2とし、L加算は持たない。非有限値と計算結果のoverflowを拒否する。起動時は欠損を既定値で補い、不正項目を該当する検証単位ごとに既定値へ戻してdiagnosticsを出す。未知キーは無視してdiagnosticsへ記録する。12色は一組で検証する。更新patchは未知キーを含む不正値があれば全体を拒否し、指定した葉だけを更新して対象や兄弟を保つ。ThemeOverridesのpartColorsは対象を1つだけ更新する部分patchを受け付け、他の対象色を保つ。ColorStylePreferencesは葉ごとに更新できるが、outsideScale/blackKeyのmodulationはlightnessScaleとchromaScaleの2成分一組で置換する。VelocityPreferencesのbase/sound片方だけを更新するpatchも兄弟を保つ。保存形式はversion 0のままとし、[第1.1節](spec.md#section-1-1)に従い旧形式migrationを追加しない。

**設定画面:** 全5対象に基調色源（テーマ固有色/カスタム単色）・基調色強度と音の色源・音の色強度を置く。Surface/Backgroundは音の色源「なし/PC」、Notes/Glowは「なし/PC/トラック」とする。ノート本体と共通発光のそれぞれに「ベロシティで弱める」チェックを基調色強度と音の色強度の横に独立して置く。チェック2つの4通りすべてを設定・保存できる。velocity入力のない鍵盤・トネッツ・通常背景にはvelocity checkを出さない。不透明度や所属変調は対象名付きの詳細に置き、発光設定を各領域へ重複配置しない。曲のスケール編集は配色画面に置かない。テーマ、配色全体、対象別方針、分析用12色を区分し、テーマ固有色・カスタム色・12色・トラック色には共通ピッカーを使う。

**計算順:** `B=theme.colors.background`のOKLCH値を基調色混合の基点とする。これは画面の下層pixel値ではない。KはbaseSourceがthemeなら`theme.partColors[target]`、customならcustomBaseColorとして解決する基調色である。音の色AはsoundSourceがnoneなら使わず、PCなら共通12色、trackなら解決済みトラック色とする。ベロシティ入力があるノート・共通発光だけで`r=velocity/127`(velocityは1〜127)を求める。base checkboxがONなら`t'=baseIntensity*r`、OFFなら`t'=baseIntensity`。sound checkboxがONなら`s'=soundIntensity*r`、OFFなら`s'=soundIntensity`。基調色段は`D=mix(B,K,t')`、音色段は`F=mix(D,A,s')`とし、soundSourceがnoneなら`F=D`。ノートと共通発光は別々に解決する。両checkboxがONでもFを背景へのフェードに変換しない。両方OFFならvelocity変更で色は変わらない。

各段の`mix(X,Y,w)`は同一のpremultiplied OKLab混色とし、`L*alpha`、`a*alpha`、`b*alpha`とalphaを補間し、結果alpha>0ならL/a/bをalphaで割る。alpha=0の両入力を中間強度で混ぜた結果は除算せず`OklchValue { l: 0, c: 0, h: 0, alpha: 0 }`とする。w=0または1はalpha=0を含め入力端点を不要な演算なしでそのまま返す。Bのalphaも含めて計算し、透明入力の色成分を他方へ漏らさない。強度端点の保証は所属・黒鍵・選択変調の前である。所属/黒鍵/選択処理後の最終fill.alpha、対象opacity、preview/発光段階opacityは各描画先で各1回掛ける。fill.alphaをopacity DTOへ二重計上せず、背景帯を含む各描画先で同じ積を用いる。下層ピクセルへの透過は既存opacityで扱い、中間色D/FのためのDOM/SVG層を追加しない。

色合成の後、有効ならスケール外変調、次に鍵盤/トネッツだけの黒鍵変調を適用する。絶対PCのC♯・D♯・F♯・G♯・A♯が黒鍵で、スケール外とは独立して両変調を重ね掛けする。所属変調は`L'=clamp(L*lightnessScale,0,1)`、`C'=C*chromaScale`とし、a/bの色相方向とalphaを保つ。次に選択強調・発光段階を解決し、最後に描画時のopacityを適用する。選択は既存の選択mix比とテーマ輪郭色を保つ。ノートと発光、鍵盤とトネッツはそれぞれ独立した設定・関数・DTOを持つ。

**共通発光と背景:** `GlowStyle`はfill/label/opacity/backgroundOpacityを持つ。preview/active/selectedのsurfaceOpacityをトネッツと鍵盤へ共通に適用し、背景帯ではbackgroundOpacityを使う。発光は既存の通常面の上に重ね、opacityが0でも通常の鍵・ノードを残す。トネッツ/鍵盤の面と背景帯で発光の色源や変調を分けず、同じ解決済みfillを使う。背景はテーマの画面背景上に単一fillを描き、PC色の暗黙の重ね層を持たない。`RowStyle`はfill/opacityのみでノートや入力の幾何を分割しない。

**時刻と所属:** 同一の背景方針をロールの各時間区間とトネッツの断面へ使う。ロール背景は各tick、トネッツ・鍵盤・発光は表示tick、ノートとゴーストは各区間、ベロシティ棒はノート始点で所属を判定する。区間は半開で、左端より前の変化点を継承し、ゼロ幅を作らない。背景の所属表示OFFで同一ピッチクラスの区間にスケール由来の色差をつけない。

**標準とプリセット:** 「スケールを表示」標準では全5対象のbaseSourceをtheme、baseIntensityを1とする。keyboard/tonnetz/backgroundのsoundSourceはnoneとし、未参照のcustomBaseColor/soundIntensityも保存する。notes/glowはsoundSource=track、soundIntensity=1、velocity.base/soundは両方falseとする。keyboard/tonnetzのoutsideScaleとblackKeyは有効、notes/glowのoutsideScaleは無効とする。未参照値を含む数値色・強度・不透明度の具体既定値の正本はdefaults.tsである。分析12色は五度圏順を保持する。全体プリセットは5対象の方針を一度のpatchで上書きし、12色・theme・既定trackPalette・Projectのtrack色を保つ。保存するのは展開済み設定だけで、プリセットIDを現在の配色とは見なさない。

「ピッチクラスを表示」プリセットでは、tonnetz/background/notes/glowのsoundSourceをPCにする。tonnetzはbaseIntensityを0にしてsoundIntensityを下げ、所属/黒鍵変調をOFFにする。backgroundはbaseIntensity=0、soundIntensity=1とし既存opacityを保つ。notes/glowはPC、soundIntensity=1とする。keyboardは標準設定を維持する。notes/glowではPC色を共通発光とノートで共有する。presetは全5対象の方針を一度のpatchで更新し、12色・テーマ・trackPalette・Projectのトラック色は変更しない。単体プリセットはパレットだけを更新する。

**ピッチクラスの単体プリセット:** 半音階順12色相、五度圏順12色相、dim7の3色、augの4色を用意する。12色は絶対ピッチクラスC〜Bで固定し、曲の主音やテーマで回さない。生成基準色は共通ピッカーで指定し、単体プリセットは参照先や各対象方針を変えない。各色の編集は他の11色を保つ。

**共通ピッカー:** 色見本を押すとポップアップ内でL/C/H/alphaをスライダーとその横の数値入力で操作する。色の数値入力をポップアップ外へ置かず、見本と対象名だけを並べる。単体パレット生成の基準色も同じピッカーを使う。数値は失焦/Enter、スライダーは見本を即時更新し、配色設定はそのまま保存する。曲のトラック色は[第3.9節](spec.md#section-3-9)の確定単位を使い、キーリピートも終了時に1編集へまとめる。Escape・外側クリック・pointercancelは未確定のトラックrangeを取り消し、外側クリックによる数値の失焦は変更値を確定する。未編集の数値欄は曲を変更しない。Cが0.4を超える値や任意精度の値を開閉だけで丸めない。Escapeはピッカーだけを閉じて見本へフォーカスを戻し、外側クリックはクリック先を妨げない。確定済み変更は閉じても戻さない。テーマ色・カスタム単色・12色・トラック色で同じコンポーネントを使う。

<a id="section-8-5"></a>
### 8.5 キーマップ(P3B・UX改修、実装済み)

実装の分割・レビュー・検証結果は [キーマップUX改修の指示書](keymap-ux-tasks.md) と、後続の [整列・共通スタイルの指示書](ui-style-tasks.md) に記す。

**対象と自由度:** 設定画面に既存の `ShortcutCommand` を日本語名で並べ、各コマンドの複数の割当の追加・置換・削除・コマンド単位または全体の既定値復帰を行えるようにする。空配列は割当なしを表し、`cancel` も解除できる。ファイル操作、クリップボード、ベロシティ、クォンタイズ・分割・結合、編集対象トラックへの移動を含め、既定の割当がないコマンドも表示する。コマンド名の定義は `ShortcutCommand` に対して網羅性を検査し、追加されたコマンドの表示漏れを防ぐ。キーマップは既存コマンドを対象とし、引数付きの任意の操作、マクロ、連続する複数のキーは扱わない。マウスジェスチャとホイールの修飾キーは第8.7節の別設定で扱う。

**キーの意味と正規化:** 既存の `KeyChord { key, ctrl, shift, alt, meta }` を使い、1つのキーと4つの修飾キーの任意の組み合わせを保持する。CtrlとMetaは別の割当であり、自動で相互変換しない。キーは `KeyboardEvent.key` の論理値を使い、物理位置を表す `code` や左右・テンキーの位置の区別は追加しない。文字の大小を区別せず照合するが、Shiftを含む4つのフラグはすべて厳密に照合する。空白文字 `U+0020` は内部表現の `Space` に揃え、空文字へtrimしない。記号は実際のキー値を保ち、例えばUS配列のShift+1は `key: '!', shift: true` として扱う。配列を変えたときに同じ物理キーになることは保証しない。キー値と修飾キーの定義は [UI Events KeyboardEvent key Values](https://www.w3.org/TR/uievents-key/) に従う。

空のキー、修飾キー単独、`Dead`・`Process`・`Unidentified` は登録しない。IME変換中とAltGraphが有効なイベントは収集にも通常のショートカットにも渡さず、文字入力をCtrl+Altのコマンドと取り違えない。キーの正規化と同値判定はapplication/configにまとめ、設定の読込・パッチ検証・競合表示・通常のショートカット解決で同じ規則を使う。イベントからの値の取得とIME・AltGraphの判定はUIが担当する。

**一覧とモーダル:** ツールバーの「キーマップ」から設定一覧のモーダルを開く。ノートやヘッド等のジェスチャ中は開かない。一覧はコマンド名・割当・コマンド単位の操作を並べ、割当はKeyChordごとに必ず改行する。各行はキー表示とその「置換」「削除」で構成し、「追加」「既定に戻す」はコマンド単位で置く。KeyChordを背景色や角丸で囲まず、キー表示の文字サイズは一覧本文以上にする。長いキー表記は読めるように折り返し、別の割当と同じ行に詰めない。「閉じる」は一覧のフッター1か所に置く。

一覧の列はコマンド名・割当群・コマンド単位の操作で共通の位置を持つ。割当群を必要以上に横へ広げずコマンド名に近づけ、余白は主に割当群と「追加」「既定に戻す」の間へ配分する。割当ごとの「置換」「削除」はコマンドをまたいで縦に揃え、キー表記が長い場合も操作列を押し流さずキーの領域で折り返す。狭い窓ではグループを段組みから縦並びへ切り替え、割当内の間隔よりグループ間の間隔を大きくする。通常のASCII英字1文字は、修飾キーの有無によらず表示だけを大文字にする。一覧・元のキー・候補・競合・アクセシブル名で表記を統一し、保存値とキーの照合規則は変えない。

「追加」「置換」を押すと直ちに入力用の子モーダルを開き、キー取得を開始する。子モーダルは実際の `dialog.showModal()` で表示し、背後の一覧・閉じる・復帰操作を操作できなくする。下部への入力欄の追加や、見た目だけの `role="alertdialog"` で代用しない。見出しは対象コマンド名だけとし、「の追加」「の置換」や入力を促す説明文を後置しない。末尾には操作に応じた「追加」または「置換」と「キャンセル」を各1つ置く。初期フォーカスはキー入力表示へ置き、候補と競合の更新を読み上げ可能にする。「取得開始」「候補を確認してください」「やり直す」「戻る」は置かない。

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

「キャンセル」はこの追加／置換だけを破棄し、一覧へ戻す。確定・取消後は押した「追加」または「置換」へフォーカスを戻し、一覧のスクロール位置を保つ。置換先が同じコマンドの既存キーで、重複除去により対象行が消える場合は、確定後に残るそのキーの置換ボタンへ戻す。一覧を閉じたときはツールバーの「キーマップ」へ戻す。どの閉じ方でも確定済みの変更は戻さない。開始キーと収集したキーはkeyupまで設定画面が扱い、子モーダルの終了や一覧の閉鎖後もボタン操作や編集コマンドへ漏らさない。ウィンドウ外でキーを離してkeyupが届かなかった場合も、新しい押下を抑止し続けない。

**競合:** 同値な割当が異なるコマンドにある場合だけ競合とする。候補を更新したkeydownの時点で、同じ入力モーダル内に「次の割り当てと競合します」と、競合するキー・すべてのコマンド名を表示する。「追加すると」または「置換すると」に続けて競合キーを解除する結果を明記し、操作ボタンは有効のままにする。別のキーを入力すれば警告も更新し、競合がなくなれば消す。競合専用の確認ターンは追加しない。

確定時は、競合するキーだけの解除と追加・置換を1つの `ConfigPatch.keymap` で送る。競合先のほかの割当は保ち、適用時の現在値に対して再検証する。表示は現在のsnapshotと候補から導出し、古い候補の競合やパッチを保持しない。同じコマンド内への重複追加は「このキーはすでに割り当てられています」と表示し、確定しても無変更で一覧へ戻る。読込・パッチでも同じコマンド内の重複を取り除く。削除は指定した割当だけを即時適用・保存する。

**既定値復帰:** コマンド単位の「既定に戻す」は、競合がなければ即時適用・保存する。別のコマンドと競合する場合だけ、キーとすべての競合先を示す子モーダルをその操作から直ちに開く。確定による競合キーの解除を説明し、「確定」「キャンセル」の1組で完結させる。取消は復帰操作だけを破棄して一覧へ戻す。キー収集は行わない。

「すべて既定に戻す」は常に子モーダルで「すべてのキー割り当てを既定に戻しますか？ カスタム割り当ては失われます」と確認し、「すべて既定に戻す」「キャンセル」の1組を置く。最初のフォーカスは「キャンセル」にする。確認前・取消時はキーマップも保存内容も変えず、承認時だけキーマップ全体を1パッチで置き換える。配色・一般設定を保つ。

復帰の確認モーダルでも背後の一覧を操作できなくする。入力モーダルと異なり、通常のTab移動とEnter/Spaceによるボタン操作、Escapeによる取消を使える。外側クリックでは取り消さない。終了時は起点の復帰ボタンへ戻す。既定値はcompositionから組込みのキーマップを別途注入し、起動時に復元した利用者の値を既定値として使わない。無効な変更や取消で現在のキーマップを壊さない。

**UI状態の所有:** 一覧上の一時操作は「なし」「追加／置換」「単体復帰の競合確認」「全体復帰の確認」のいずれか1つにする。追加／置換には対象コマンド・操作種別・置換対象・候補と収集状態を保持する。候補や競合はUIにだけ置き、確定前に `update-keymap` を送らない。keyupまで消費するキーの追跡はモーダルの一時操作とは別に保持し、閉鎖で消さない。

**フォーカスと実行:** [第7.5節](contracts.md#section-7-5)のテキスト入力・IME・ジェスチャ中の制約を保つ。ダイアログ、共通色ピッカー、コンテキストメニューの操作は編集ショートカットより優先し、子要素が処理済みのイベントも実行しない。キー収集中は前述の収集規則を優先する。それ以外ではボタン・リンク等のEnter/Spaceと、編集面以外でのTabによるフォーカス移動を妨げない。編集面はフォーカス可能にし、クリックでもフォーカスを戻す。編集面でこれらのキーが割り当てられていればコマンドを実行し、未割当ならブラウザの通常操作を保つ。ダイアログを閉じたときは開いたボタンへフォーカスを戻す。キー収集中を除き、ダイアログやピッカーを閉じるEscapeはローカルな操作で、`cancel` の割当変更には連動しない。

通常時のキーリピートは、ヘッドの前後移動、編集対象トラックの前後切替、移調・ノート移動・長さ・ベロシティの増減、Undo/Redoだけで認める。ほかのコマンドは1回の押下で1回だけ実行し、トグルの往復、貼り付け・複製の連発、ファイルダイアログの多重起動を防ぐ。この方針は割当キーによらずコマンドに従う。キーマップの収集・適用のために再生を停止したり音声を再予約したりしない。

**設定の接続:** ランタイムの現在の `AppConfig.keymap` を唯一の有効値とし、`AppSnapshot.keymap` に公開する。UIの表示と `useShortcuts` はこの値を参照する。変更は `EditorIntent` の `update-keymap` で `Partial<Keymap>` のパッチを渡し、ランタイムが `applyConfigPatch` を通して原子的に検証してからsnapshotを更新し、既存の設定保存キューへ送る。既定値復帰も同じ経路を使う。値の重複をなくすため `InteractionConfig.keymap` とAppの起動時の `keymap` propsは廃止し、ジェスチャ向けの操作係数と利用者のキーマップを分ける。

同値な更新ではsnapshotのキーマップの参照を保ち、保存を増やさない。設定の保存と再起動後の復元は既存の `ConfigStoragePort` を使い、保存失敗でも現在の有効な割当を使い続ける。一般設定・配色との連続更新は同じ現在のAppConfigと保存キューを共有し、相互に上書きしない。Project・ノートの履歴・未保存状態は変えず、過去のsnapshotも変更しない。保存版は `0` を保つ。ブラウザやOSが横取りしてアプリに届かないキーの収集・実行は保証しない。

<a id="section-8-6"></a>
### 8.6 領域リサイズ(P3C、未実装)

レイアウトは `AppConfig` の保存対象へ追加し、版の運用は[第1.1節](spec.md#section-1-1)に従う。トラック一覧・トネッツ図・鍵盤の希望幅をCSSピクセルで保持し、ピアノロールには残りの幅を割り当てる。トネッツ図・鍵盤には表示フラグを持ち、トラック一覧は既存の開閉を使う。トネッツ図と鍵盤は同時に隠せる。ベロシティレーンの高さのドラッグ変更はこの段階に含めない。

境界ドラッグはその左側領域の希望幅を変え、右側全体を再配置する。非表示の領域とその境界は幅を占めず、再表示では直前の希望幅に戻す。設定画面から表示と幅を復帰できるようにし、非表示中の要素は描画・当たり判定から外す。非表示でも第4.4節の代表選択用射影を保つ。

希望幅は有限・正で検証する。領域ごとの最小幅とピアノロールの最小幅は `ViewConfig` の制約として `composition/defaults.ts` から注入する。窓が狭いときは希望幅を保存したまま一時的な表示幅を縮め、最小幅の合計も置けない場合は全体を横スクロールできるようにする。窓を広げると希望幅へ戻す。リサイズで縦倍率・音高原点・時間倍率・左端のtickを変更しない。

境界はpointer captureを使い、Escape・pointercancel・失焦で開始時の幅へ戻す。ノート等のジェスチャと同時には開始せず、リサイズ中もノート入力を開始しない。途中の幅は表示用状態に置き、終了時に検証済み設定を1回保存する。キーボードでフォーカスできる境界にも幅の変更操作を用意する。Project・履歴・発音を変えず、描画と当たり判定で同じ領域配置を使う。

<a id="section-8-7"></a>
### 8.7 マウス設定(P3B追加、基本設計・一部実装)

動作の正本は[第3.16節](spec.md#section-3-16)。既存の `Keymap` へポインタを混ぜず、設定の検証・保存経路を共有する。既定セットは現在の入力、選択、修飾キー、ホイール、中ドラッグ、トラックの操作を再現する。候補19〜23を追加せず、複数ノートの端反転も撤退する。反転設定のUI名は「単ノートの端の反転」とし、複数選択に効く設定のように見せない。

#### 設定DTOと所有

次の型とフィールドはM01で実装済みである。型は `application/config` の公開エントリへ置き、UI・runtime・interactionが同じ定義を参照する。配列と子のDTOも深く読み取り専用にする。編集・視点の方針の実行への接続は段階的に行い、未接続の範囲は[実装状況](plan.md#section-10-1)で区別する。

```ts
type ModifierKey = 'ctrl' | 'shift' | 'alt' | 'meta';
type PointerButton = 'left' | 'middle' | 'right';
type PointerTrigger =
  | Readonly<{ kind: 'click' | 'double-click' | 'drag' | 'press'; button: PointerButton }>
  | Readonly<{ kind: 'wheel'; source: 'x' | 'y' | 'y-or-x' | 'xy' }>;
type PointerBinding = Readonly<{
  context: PointerContext;
  trigger: PointerTrigger;
  modifiers: readonly ModifierKey[];
  action: PointerAction;
}>;
type GestureModifierBinding = Readonly<{
  scope: GestureModifierScope;
  modifiers: readonly ModifierKey[];
  effect: GestureModifierEffect;
}>;
type MousePreferences = Readonly<{
  bindings: readonly PointerBinding[];
  gestureModifiers: readonly GestureModifierBinding[];
  editing: PointerEditingPreferences;
  navigation: PointerNavigationPreferences;
}>;
```

`PointerContext` はspecの表にある場所を列挙し、ノート本体・左右端、ベロシティ先端・背景、トラック行・表示・ソロを別の文脈にする。取消のための `active-gesture` も持つ。`press` はこの文脈の取消だけに使う。`PointerAction` は入力、選択の各演算、移動、端のリサイズ、値のドラッグ、カーブ、ヘッド・時間範囲・ループ、パン・ズーム、トラック操作、メニュー、何もしない、および `command: ShortcutCommand` の判別可能なunionとする。パンの軸、ズームする軸とドラッグの入力軸、ベロシティホイールの通常／微調整も操作の値に含める。未対応の場所・トリガー・操作は構築時に拒否する。

`GestureModifierScope` は入力、移動、リサイズ、矩形選択、時間範囲選択を区別する。`GestureModifierEffect` は複製、軸の上書き、一時スナップ、選択演算の判別可能なunionとし、各効果の種類も定義する。空の修飾指定は開始割当では許し、補助割当では拒否する。同じ修飾キーの重複は除去し、Ctrl・Shift・Alt・Metaの一定順へ正規化する。Ctrl/Metaを合成したフラグを保存せず、既定値に必要な別名を列挙する。

| `PointerEditingPreferences` の項目 | 方針ID・値 |
| --- | --- |
| `inputPitch`、`inputStartSnap` | `start / end`、`floor / nearest` |
| `clickLength`、`fixedLength` | `grid / fixed / remember`、音価と `straight / triplet / dotted` |
| `rememberLengthFrom` | `input / resize / selection`。後者ほどspecに定めた記憶対象を追加する |
| `inputDirection`、`inputVelocityMode`、`inputVelocity` | `forward / both`、`fixed / remember`、1〜127 |
| `moveSnap`、`resizeSnap` | それぞれ `relative / absolute` |
| `singleNoteResizeCrossing`、`resizeLeftEnabled`、`noteEdgeHandlePx` | `stop / reverse`、boolean、有限かつ非負のCSS px |
| `moveAxis` | `free / dominant / initial / time / pitch` |
| `selectionHit`、`selectedNoteClick`、`afterInputSelection` | `intersect / contain / onset`、`collapse / preserve`、`replace / add / preserve` |
| `resizeMinimum`、`overlap` | `individual / group`、`preserve / truncate-earlier / replace-existing` |

`PointerNavigationPreferences` はスクロール・パン・ホイールズーム・ドラッグズームそれぞれの軸別の感度と反転、時間・音高のズーム中心、自動スクロールの操作別ON/OFF・端の幅・最大速度、追従再開の `operation / stop / manual` を持つ。時間・音高・トネッツ横方向を使える操作だけに列挙し、存在しない軸の値を作らない。感度・自動スクロールの幅と速度は有限かつ正、反転はbooleanとする。幅は実際の領域の半分までで使い、狭い窓で両端の開始領域が重ならないようにする。設定の既定値・係数の上下限はcompositionに集める。

`AppConfig.mouse` と `ConfigPatch.mouse` を追加する。パッチは割当配列・補助割当配列をそれぞれ全置換し、editingとnavigationは指定した葉だけを更新する。空配列は明示的な割当解除であり、既定へ戻さない。キー・配色・一般設定の兄弟を保持し、同値な更新ではmouseの参照と保存回数を保つ。設定版は0のままとし、既存設定のmouse欠損は組込み既定で補完する。読込時の割当と補助割当は競合を相互に検証する1単位とし、不正ならこの2配列を既定へ戻して通知する。編集・視点の不正な葉はその葉だけを補完する。更新パッチは最終形を一括検証し、失敗なら有効値を変更しない。

編集面へ渡す端の幅と左端の有効・無効は `AppConfig.mouse.editing` を正本にし、Scene構築時に `SceneInput.noteEditing` として渡す。`ViewConfig` には端の幅を持たない。ベロシティの既定値も同様に、ポインタ入力時にmouseの指定値または記憶から決める。旧 `InteractionConfig.defaultVelocity` は外部入力等の既存用途を調べて残し、ポインタ用の利用者設定と二重に管理しない。閾値・ベロシティ先端の幅は現行の注入を続ける。

#### 入力の解決と競合

UIはDOMイベントの点・ボタン・buttons・4修飾キーと、deltaModeをCSSpxへ揃えたwheelの両deltaをruntimeへ渡す。中ドラッグやCtrlホイールをUI内で直接実行しない。runtimeはSceneの当たり判定で開始文脈を決め、`application/interaction` の純粋な解決関数を通す。左端無効なら当たり判定の時点で本体とする。トラック操作も同じ解決を使うが、フォーム部品の標準操作へ広げない。

開始割当はmodifier集合の包含と指定数で比較する。同じ場所・トリガーに対して16通りの修飾状態を列挙し、最大指定数で異なる操作が残る状態を競合として返す。より具体的な割当でその組合せを明示すれば登録できる。同じ操作の最大候補が複数残れば、消費する修飾キーは候補の集合の和とし、どの候補を先に読んでも同じ結果にする。操作の同値は操作IDとすべての引数で判定する。補助はscopeと効果の種類ごとに同じ判定を使い、異なる種類は合成する。Ctrl+Shiftの選択演算など、既定で優先がある組合せも明示した割当で表す。解決は配列順に依存せず、同じ意味の重複は除去する。

ホイールの `source: x/y` は該当する非0成分を使い、`y-or-x` は縦が非0なら縦、そうでなければ横を使う。`xy` は二軸パンだけに使い、片方の成分が0でも他方が非0なら成立する。修飾指定数が同じで複数のsourceが成立した場合は `xy`、`y-or-x`、ズーム、横成分、縦成分の順に1操作を選ぶ。同順位で異なる操作が残れば競合とする。同じズーム操作がx/yの両sourceから同順位で残る場合はxを採用し、消費修飾キーは同順位候補の和を保つ。競合検証は各修飾状態について横だけ・縦だけ・両成分ありを列挙し、片成分では成立しない上位候補の陰に競合を隠さない。解決結果には採用したトリガーを含め、実行側はそのsourceでdeltaの成分を選ぶ。組込み既定にはCtrl+横成分だけで何もしない割当なども含め、現行の斜めホイール・Shift・Ctrlの優先を操作列で確認する。1イベントでズームを2回実行しない。

クリックとドラッグの候補は押下時の同じScene・設定・修飾キーで個別に解決して保持する。runtimeは操作開始時のmouse参照も保持し、その後の補助解決にも同じ割当・方針を使う。ドラッグへ移ったときはドラッグ側の開始修飾指定を消費し、クリック側の消費を引き継がない。補助は残る修飾キーから最新のイベントで求める。`GestureStart` へは `copy / axis / snap / selectionOperation` 等の意味的な値と開始時の設定を渡し、reducerからCtrl/Shift/Altの固定判定を除く。moveとendは同じ補助解決を通す。補助キーの押下・解放でも最後のポインタ位置でプレビューを更新し、主操作を再開始しない。キー収集中・ダイアログ中にはこの経路を使わない。

クリックの確定待ちは時刻やタイマーで実装せず、押下・閾値・解放とブラウザのクリック回数で判定する。ダブルクリックは1回目の文脈と対象IDを保持する。単クリックが編集を確定する場所に別のダブルクリック操作が重なる設定は `ConflictingPointerBinding` として拒否する。既定の「空白クリックで入力／既存ノートのダブルクリックで削除」は最初の文脈が異なるので成立する。メニューは解放後のクリックだけで開き、同じボタンのドラッグ後には開かない。取消の別ボタンは有効ジェスチャ中に最優先し、そのイベントを新しい編集・メニューへ渡さない。複数ボタンの追加押下・開始ボタンの解放は、[Pointer Eventsの複数ボタンの規則](https://www.w3.org/TR/pointerevents1/#chorded-button-interactions)に従ってbutton・buttonsの変化から正規化し、pointerdown/upが来る場合だけに依存しない。

クリック回数は[ブラウザのclick・auxclick](https://www.w3.org/TR/pointerevents/#event-type-auxclick)のdetailから受け取り、pointerdown/move/upのdetailを使わない。単クリックの編集確定は解放経路だけで行い、回数通知から重ねて確定しない。dblclickも併用して二重実行しない。中・右ボタンの回数が実ブラウザで取得できることを接続時に確認し、取得できない場合は独自の時間閾値を追加せず、そのボタンのダブルクリックを撤退候補として報告する。contextmenuはブラウザの標準動作の抑止だけに使い、アプリのメニューを開く契機にしない。

double-clickの解決には最初の押下時のmouse・修飾キー・点を使い、対象IDと文脈だけを最初のクリックから取って設定やキーは2回目のものを混ぜる方式にはしない。クリック列の途中でキーを離したり設定が更新されたりしても、その列のdouble-clickは開始時の割当で決まる。

時間軸の印の単クリックによるヘッド移動は解放時に実行する。既定の通常ドラッグはscrubを始めず、別のドラッグ割当へ進んだ場合にクリックだけのヘッド移動を残さない。通常の時間軸のscrubは既存どおり押下からプレビューし、取消で開始前のヘッドへ戻す。

単クリックのmenuと、ファイル操作のsave-project/save-project-as/open-projectも、同じ文脈・ボタンの非noneのdouble-clickと競合させる。1回目で局所UIやネイティブのファイル選択が開くため、2回目を編集面のdouble-clickとして保証できない。save-projectは保存先の有無によってダイアログを開くので、設定検証を現在の保存先に依存させず同じ制限にする。

wheelのdeltaModeはUIでCSS pxへ揃え、同じ入力をアプリ内で複数回消費しない。lineの換算値はcompositionから注入し、pageはXに可視幅・Yに可視高さを使う。ベロシティホイールはruntimeで標準1段ぶんまでの端数を保持し、方向反転・対象変更・文脈変更で端数を消す。1イベント内の整数段を既存の値変更へまとめ、1履歴にする。連続イベントをタイマーで履歴へ結合しない。スクロールとパンは正規化した差分に感度と向きの係数を掛け、ズームは現行の指数に感度と向きを掛けて正の倍率を求める。ドラッグズームは開始点から指定した入力軸の差分を使い、各moveで現在倍率へ乗算し続けない。パンは現在のviewportへ直前の点との差分を加え、端でクランプされた後も逆向きの移動へ直ちに応答する。パン・ズームはProjectを変更せず、取消では操作を止めてその時点のviewportを保つ。

トラック一覧の `track-row` は行の色ハンドルと名前ボタン、`track-visibility`・`track-solo` は表示・ソロのボタンとする。ロック・ミュート・色・チャンネル・削除・改名の入力欄は標準の操作のままで、無効なボタンは割当を実行しない。UIは押下・移動・解放・回数と、DOMの行位置から求めた挿入先の行番号を `track-pointer-*`・`track-click-count` としてruntimeへ渡し、runtimeが押下時のmouseで編集面と同じ閾値・取消・回数の規則を適用する。並べ替え中の挿入先と改名中のトラックは `AppSnapshot.trackDrag`・`renamingTrackId` で公開し、並べ替え中はジェスチャ中として扱う。編集対象の表示の反転は表示ボタンと同じく実行しない。3種類の要素ではブラウザのメニューと中ボタンの既定動作を抑止する。キーボードによるボタン操作は割当によらずボタン本来の機能(編集対象・表示・ソロの切替)を実行する。トラック用のメニューはないので、トラックの文脈には `menu` を割り当てられない。

#### 編集・記憶・視点の接続

入力・移動・リサイズの方針は `GestureStart` にスナップショットとして保持する。直接入力の音高追従には開始時の音高軸と代表射影を渡し、音高が変わったときだけ試聴を切り替える。間接入力の座標は固定する。移動の絶対スナップは掴んだノートの開始だけを丸め、相対スナップは既存のグリッド関数を使う。リサイズも掴んだ端で共通の差分を求める。これらをノートごとに量子化し直さない。

単ノート反転は固定端と動く端の2つを状態に持ち、反転してもドラッグの基準点を取り直さない。入力の `spanFromDrag` へ反転処理を混ぜず、リサイズ側で処理する。複数リサイズは従来の個別制限か、各対象の許容差分区間の共通部分による制限を使う。動きが元へ戻れば、元のノートと座標へ戻る。軸の初回固定は閾値を超えた最初の状態に保持し、補助のON/OFFで初回の軸を取り直さない。

入力後の選択の「選択に追加」は、完全重複で入力先が既存ノートになる場合も含めて確定後にしかIDが決まらないので、`commitEdit` の選択patchに `'add-affected'` を加えて表す。入力後の選択の設定はポインタ入力に適用し、外部MIDIのステップ入力は入力したノートだけを選択する。

runtimeに長さ・ベロシティの記憶を持つ。新規入力(ポインタと外部MIDIのステップ入力)は追加されたノートの長さとベロシティを記憶し、ステップ入力の和音は最も早い、同時ならProjectの並びで先のノートを使う。リサイズと単独クリック選択は `rememberLengthFrom` に応じて長さだけを、先端・本体のベロシティドラッグは掴んだノートの値が変わったときにベロシティだけを記憶する。記憶を読むのはポインタ入力だけで、ステップ入力の長さ(グリッド1セル)と受信ベロシティは変えない。設定には記憶方法だけを保存し、履歴に記憶を添付しない。確定の成功と主対象の実際の変更を確認してから記憶を更新する。Project置き換え時は両方を消す。設定変更では消さず、同じProjectで記憶モードへ戻したときに再利用できる。ベロシティレーンのマスクや対象の決め方は変更せず、本体ドラッグも既存のベロシティ遷移へ接続する。

自動スクロールは現在のTimerPort経路を使い、開始時の音楽座標軸と累積スクロール量を別々に持つ。端の判定は現在の可視枠、音楽位置の計算は固定軸へ累積量を加えた点を使う。入力中もanchorは動かさず、音高固定なら縦の自動スクロールを行わない。候補ノートは開始時のProject・編集可否で固定し、開始時に画面外だったノートも移動後の選択対象にできる。プレビューの描画位置は現在のviewportで求める。間接入力やベロシティカーブへこの経路を拡張しない。

自動スクロールは閾値を超えたジェスチャだけで始め、押した点が端の領域にあってもクリックを長いドラッグに変えない。端の幅は各軸で可視領域の半分までとする。時間範囲選択も矩形選択と同じく、開始時の座標でのスクロール範囲全体を境界にする。

追従の指定値は既存の `UserPreferences.followPlayback` を使い、runtimeに一時停止状態を追加する。`followPlayback && !followSuspended` を実際の追従条件とし、表示はON・一時停止・OFFを区別する。ポインタのジェスチャ(トラックの並べ替えを含む)の開始と、手動の視点操作(ホイールのパン・ズーム、スクロールバー、ツールバーのズーム、曲全体の表示)で一時停止し、再開規則は一時停止させた操作の開始時に固定する。キーボードによるノート編集では一時停止しない。snapshotの `followPlayback` は `on / suspended / off` を表示用に返す。新規Project・読込・disposeで一時停止を消す。追従ボタンによる再開は指定値をONのまま一時停止だけ解除し、OFF操作とは分ける。一時停止中にも音の再生は続ける。

#### 重なり補正と原子的な確定

重なりの計算は `application/interaction` の純粋な `planNoteOverlap` へ置き、設定DTOやマウスイベントをcoreへ渡さない。主編集を既存の `applyEdit` で仮に検証したProjectと変更前のProject、実際に書き換えたID、主編集の全対象ID、方針IDを引数にする。全対象IDは選択処理と置換での保護に使い、短縮では保護に使わない。ベロシティだけの差分や完全重複で増えなかったIDは補正を起こす対象から外す。非12平均律はこの追加分のUI対象外とし、現在の絶対ステップの一致を使う。

計画は短縮するノートと削除する既存IDを返す。短縮の対象には追加・移動・リサイズした主対象自身も含む。同じトラック・音高で、少なくとも一方が変更済みIDである重なり合う組を候補Projectから求める。開始の早い方の終端を遅い方の開始へ合わせ、一つのノートに複数の短縮位置があれば最小のものを使う。同時刻のNoteOn同士は短縮しない。補正前の候補から各終端を決定するので、処理順で結果が変わらず、短縮の連鎖で無関係な既存ノート同士を整理しない。短縮ではID・開始・座標・ベロシティ・ノート数を変えず、置換だけが全対象ID以外の既存ノートを削除する。主対象のいる編集可能トラックだけを処理し、CC等は対象にしない。主編集が無変更なら補正計画も空とする。後半を別ノートとして再発音する処理は加えない。

プレビューは主対象自身を補正後の同じIDの値から作り直し、補正だけを受けた既存ノートを追加して描く。既存ノートの補正前の表示を隠し、主対象の補正前後を二重に描かない。既存のID不要なプレビューDTOを使い、補正のためのIDは発行しない。離した時点で最終計画を計算し、無効な計画は失敗として主編集も確定しない。離散ステップのない音律(`UnsupportedPitchSpace`)では通知して主編集だけを確定する。

主編集と補正を既存の `replace-notes / delete-notes / insert-notes` の平らな `compound` へまとめ、主編集→補正の順で `commitEdit` を1回だけ行う。新規ノートを短縮するときも、主編集で発行した同じIDを後続のreplaceで更新する。補正で内容が一致する場合にも双方のNoteOnを残すため、短縮後の値を先にinsertへ混ぜない。選択は主対象のIDで明示し、補正も含む `affectedIds` 全体をそのまま選択しない。置換で削除された既存IDは維持する選択からも外す。ヘッドは主編集のpatchを保ち、記憶は補正後のProjectから更新する。Undo/Redoは主対象と既存ノートをまとめて復元し、再生中も確定後に1回だけ音の予約を更新する。設定変更自体はProject・予約を変えない。

#### 設定ダイアログ

ツールバーの「マウス操作」から開く別のモーダルとし、「割当」「編集動作」「視点操作」の3ページを持つ。ジェスチャ中は開かない。割当ページでは場所を選び、開始操作の一覧とドラッグ中の補助の一覧を分ける。操作名は日本語で表示し、登録可能な場所と入力だけを選択肢に出す。任意の操作名やコードは入力させない。

割当は場所・入力・ボタンまたはwheelの成分・修飾キー・操作をフォームで選び、補助はscope・修飾キー・効果を選ぶ。編集面でマウスを動かして収集するUIは追加しない。候補の競合は押され得る修飾キーの組合せと相手の行をその場で表示する。競合は勝手に削除せず、候補の取消または利用者が選んだ既存割当の変更を含む1パッチで解消する。

編集動作は入力・選択・移動・リサイズ・重なりの項目をまとめ、視点操作は割当を再掲せず方向・感度・中心・自動スクロール・追従再開を編集する。依存する項目だけを表示し、例えば固定音価と記憶対象はそれぞれの方式を選んだときに出す。選択判定は短いノートと長いノートに矩形を重ねた3つの説明図、重なり補正はspecの同じ区間例を表示する。複数ノートの反転は選択肢として表示しない。

割当の追加・置換は候補フォームの「追加／置換」で確定し、取消では有効値を変えない。他のselect・checkboxは変更時、数値はEnter/失焦、rangeは操作終了時に確定する。確定済みの変更は即時反映・保存し、ダイアログを閉じても戻さない。項目単位の既定値復帰を持ち、mouse全体の復帰だけは確認を出す。キーマップや配色まで復帰しない。保存中も同じ現在のAppConfigを使い、兄弟設定の更新を失わない。

既定値の保証は通常の操作だけでなく、追加の修飾キー、CtrlとMeta、右クリックと右ドラッグ、斜めホイール、複数選択の開始時のShift/Ctrlを含める。UIの操作説明は選択肢の意味と適用範囲に限り、DTO・処理層・保存キュー等を表示しない。
