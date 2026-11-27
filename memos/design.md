# Tonnetz Roll 基本設計

この文書は技術選定、音律と座標、モジュール境界、設定方針、発音とMIDI機器の入出力を定める。全体の案内は [plan.md](plan.md)、仕様は [spec.md](spec.md)、公開型と契約は [contracts.md](contracts.md) を参照する。未実装の設計には作業の番号(P10〜P12、[plan 第10.2節](plan.md#section-10-2))を付ける。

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
| 音声 | Web Audio APIの簡単な多声音源、SoundFont音源、外部MIDI機器への出力 | DAWなしでも読込曲の音色と打楽器を確認できるようにする。[仕様](https://www.w3.org/TR/webaudio/) |
| マスターファイル | バージョン付きJSON、Zodによる境界検証 | 座標・音律・プロジェクト情報を保存し、MIDIを正本にしない。ZodはI/O・設定境界に限定。[公式資料](https://zod.dev/) |
| MIDIファイル | `midi-file` をアダプタ内で使用 | SMFのパース・バイト列生成を任せ、音楽的解釈・対応範囲・損失の扱いは自分たちの契約とする。[公開API](https://github.com/carter-thaxton/midi-file) |
| MIDIデバイス | Web MIDI API(入力、P8から出力も) | ファイル入出力とは独立。利用可否・接続許可を実行時に確認する。portの公開型にWeb MIDIの型を出さず、ネイティブ側も同じportを実装する(P10、未実装)(第13.5節)。[仕様](https://www.w3.org/TR/webmidi/) |
| テスト | Vitest + fast-check、重要な操作経路のみPlaywright | 純粋な契約・数学的性質・ブラウザ操作を分担。[Vitest](https://vitest.dev/guide/)、[fast-check](https://fast-check.dev/docs/introduction/)、[Playwright](https://playwright.dev/docs/intro) |
| 品質・依存管理 | ESLint、Prettier、dependency-cruiser、npm、lockfile | 単一パッケージ。公開境界をlintで制約。Node.jsと依存の版は、Node指定・`packageManager`・lockfileで固定している |
| デスクトップ | デスクトップ用シェル(P10、未実装) | WebのUIとコアを共有し、ファイル・CLI・MIDI入出力をネイティブ側に置く(第13.5節)。 |

<a id="section-4"></a>
## 4. 音律・座標・投影

<a id="section-4-1"></a>
### 4.1 harmonic-matrixから引き継ぐモデル

音高を2と3の指数 `PythagoreanMonzo {two, three}`(`2^two·3^three`、曲の原点からの音程)で持ち、周波数を `originHz * P^two * Q^three` とする乗法モデルと、平面の表示を別の線形変換で扱う分離を出発点とする(harmonic-matrixの `Monzo` と `Val`)。`P`・`Q` は音律が2と3に割り当てる比で、純正律では `2/1`・`3/1` である。共通のステップ比 `S` があり `P = S^p`、`Q = S^q` と表現できる場合(等分律)だけ、ステップは `p·two + q·three` になる(12平均律は `generatorSteps = [12, 19]`)。純正律ではステップがなく、周波数は引き続き計算できる。

本プロジェクトでは次の3つを混同しない。

1. **音楽上の音高** `PythagoreanMonzo`。格子は常に3-limitの全体で、曲ごとの基底は持たない。
2. **現在の音律**による音高から周波数・ステップへの写像。
3. **表示**による音高から画面への写像。外部音高からの代表元選択にも、その時点の表示の横方向を明示的に渡す。

短3度 `(5,-3)`・長3度 `(-6,4)`・完全5度 `(-1,1)` のどの2本も、行列式が±2で3-limitの格子の半分しか張らない。これらを座標の基底にすると、D・F・Aやオクターブを表せず、別の綴りとして保存してしまう。そのため基底は表示の軸(第4.6節)にだけ使い、音高の座標には使わない。12平均律で同音になったという理由で音高を同一視しない(例えば `(19,-12)` はCと同じステップだがD♭♭である)。ただし、この純正律上の意味を代表元の優先順位には使用しない。

<a id="section-4-2"></a>
### 4.2 初期の12平均律と画面座標

原点はC4、MIDIノート60とする。音高 `m` のステップと画面の座標は次のとおり。`h` は表示の横の線形形式(第4.6節)である。

```text
n = n0 + 12·m.two + 19·m.three
X = h·m = h.two·m.two + h.three·m.three
screenX = tonnetzOriginX + pitchRowHeight * X
screenY = pitchOriginY - pitchRowHeight * (n - pitchOriginNote)
```

既定の形(直交トネッツ)では `h = (41, 67)` で、短3度 `(5,-3)` が横に4行、減4度 `(13,-8)` が −3行、減6度 `(18,-11)` が1行になる。短3度と減4度の画面上のベクトルは `(4, 3)` と `(-3, 4)`(行)で直交し、画面の縦位置は鍵盤・ピアノロールの音高に一致する。形の値はプリセットのデータとし、描画関数に埋め込まない。

この節の `X` は第4.4節の代表元選択にも用いる。図の形(第4.6節)を変えると、新しく選ばれる代表元は変わり得る。縦方向が音楽的に同調性のある方向として見やすいかは、形のプリセットを選ぶ側の責務とする。

12平均律で同じ音高になる最小の差は `c = (19,-12)`(ピタゴラスコンマ)である。絶対音高を扱うデータを12ノードに丸めない。無限の整数格子をモデルとし、表示中の行ごとに代表 `m0` から `m0 + k·c` を横の範囲で列挙する。

<a id="section-4-3"></a>
### 4.3 半音階へ投影できる条件

等分律の `generatorSteps = (a,b)` では `step = a·two + b·three`。すべての整数音高に届く条件は `gcd(|a|, |b|) = 1` で、12平均律の `(12,19)` は満たす。ピッチクラスだけを覆う条件 `gcd(a,b,12) = 1` では、オクターブを含むすべての音高への到達を保証できない。同じ音高になる最小の差は `c = (b, −a)/gcd(a,b)`(`samePitchPeriod`)である。

幾何については、画面の変換 `m ↦ (h·m, ℓ·m)`(`ℓ` は2と3が鳴るlog2の大きさ `monzoLog2Sizes`)が正則であること、すなわち `h` が `ℓ` に平行でないこと(等分律では `h·c ≠ 0`)を検証する。これと「音高への到達可能性」は別々に検証する。

本アプリの編集画面では、最終的な縦位置は音高で拘束し、音高方向を揃える変換を通す。自由回転の分析表示を追加するなら編集表示とは別モードとする。

<a id="section-4-4"></a>
### 4.4 鍵盤・ピアノロール・MIDIからの逆写像

**入力時の表示上で、原点とのX座標の差が最小になる候補を選ぶ**。

比較するのは `abs(screenX(node)-screenX(origin))` であり、画面の左端やviewportの中心までの距離ではない。原点はプロジェクトの格子原点とする。このため、単なるパンと正の一様な横倍率変更では代表元は変わらず、図の形を変えると変わり得る。

同一音高の候補に対して、原点との差を表す表示の線形形式を `X(z) = h·z` とする。同音の最小格子周期を `c` とすれば、候補 `z0+k c` の横座標は `X(z0)+k X(c)`。有効な表示では `X(c) != 0` なので、最小距離の候補を選べる。同距離なら表示上で左側、すなわち小さいXの候補を選ぶ。数値的に判別不能な退化表示はエラーとする。

12平均律・既定の形なら、次の候補から `abs(X)` が最小のものを選ぶ。

```text
d = n - n0
m = m0 + k·(19,-12)      (m0 は 12·two + 19·three = d を満たす1点、k は整数)
X = h·m = h·m0 + 12.5k   (h = (3.5, 4.5))
```

代表は原点の列(`X = 0`)に最も近い点なので、オクターブの横の長さ `X((1,0))` が周期の横の長さの半分 `|X(c)|/2` を超えるオクターブから、鍵盤から入れた音の綴りがコンマずつずれる。形ごとの値は第4.6節に置く。

入力・読込の開始時に、読込先の音律と現在の表示設定から代表選択用の不変な射影DTOを作る。MIDIファイルの全ノートには同じスナップショットを使用し、非同期読込中の表示変更によってファイルの途中から別の規則を使わない。鍵盤・ピアノロールからの作成もジェスチャ開始時の射影を使う。トネッツ図を非表示にしていても、その時点の有効な表示設定から射影を作る。

表示設定を変えてから同じMIDIを読み直すと、保存される座標が異なることは仕様として許容する。一方、表示変更だけで既存ノートを選び直さない。トネッツ図で直接押した座標、既存ノートの時間変更、音律変更でも保存済み座標を維持する。後続の音高移動は既存座標の差分を扱い、逆操作で元の座標へ戻ることを契約にする。

縦方向が同調性のある方向に見える配置、白鍵帯・黒鍵帯の並びの見やすさは、形のプリセットの設計と利用者のフィードバックで扱う。代表選択の正しさと、表示の音楽的な読みやすさを別々に扱う。

<a id="section-4-5"></a>
### 4.5 12平均律の境界

音楽データは格子座標と音律(`MusicalSpace`)で持ち、12平均律はその1つの値である。内部の計算・表示・編集は音律のステップ(等分律の格子の整数ステップ)と対数周波数で行い、12平均律のMIDIノート番号へ変換するのはMIDIの境界だけにする。非12平均律の編集UIは未実装(P11・P12)であり、境界の外にMIDIノート番号を持ち込まない([plan 第10.3節](plan.md#section-10-3)の原則7)。

**MIDIの境界:** MIDIノート番号と音高の変換(`pitchToMidi`・`pitchFromMidi`)とMIDIの基準(`MidiPitchReference`、A4=69=440 Hz)を使えるのは次だけとする。

| 境界 | 変換 |
| --- | --- |
| SMFの読込・書出し(`adapters/smf`) | ノート番号から代表座標、座標からノート番号 |
| MIDI機器の入力(ステップ入力、録音) | 受信したノート番号から代表座標 |
| MIDI機器への出力(P8、第13.3節) | 発音の音高からノート番号 |

内蔵音源は周波数で鳴らし、MIDIノート番号を経由しない(`VoicePlan.frequencyHz`)。変換の関数は独立した `core/midi` の公開エントリにまとめ、dependency-cruiserで、それをimportできるモジュールを上の境界(adapters/smf、adapters/web-midi、applicationとruntimeのMIDI機器の入出力の部品)とport・compositionの構成の境界に限る。Scene・editor・UIは使えない。MIDI固有の型と値のimportもESLintで検査する(U227)。

**音高の体系:** 12平均律に固有の知識を、音律と音名の基準(周波数、類、オクターブ)から作る「音高の体系」1つに集める。音名の基準と編集できる周波数範囲はcompositionから渡す。呼び手は体系に問い合わせ、12の剰余やMIDIノート番号を書かない。

| 問い合わせ | 12平均律の結果 | 12平均律でない音律(表示・操作は未実装、P11・P12) |
| --- | --- | --- |
| 音高のステップ(行) | 原点からの半音数 | 等分律ではステップ。純正律ではなし |
| 周期のステップ数と、周期の中の類(ピッチクラス) | 12と、0〜11(Cが0) | 等分律ではステップ数と剰余。純正律ではなし |
| 音名と綴り、オクターブ | C4等 | 未対応(ラベルを出さない) |
| 鍵の形(白鍵・黒鍵) | ピアノの形 | 未対応(等分律の鍵盤は未実装、P11) |
| 調号の所属音 | `fifths` と `mode` から | 未対応(スケールの色分けをしない) |
| 分析用12色の添字 | 類と同じ | 未対応(色源をピッチクラスにしていても通常の色) |

類の0をCに合わせるには、原点の周波数と音名の基準を使う。これは12平均律の音名の定義で、体系の中に閉じる。基準と原点が整数ステップで一致しないときも体系の生成は成功し、音名・鍵の形・12色を未対応として返す(U228)。調号の `fifths`(−7〜7)と12色のパレットは、12平均律の設定として残す。

**表示と編集:** Sceneの鍵・行・ノード・発光・ベロシティの棒はstepで識別し、類・音名・鍵の形・色の添字は体系に問い合わせる。発光の「同じ音高」はstepの一致、サブ発光の「同じピッチクラス」は周期内の類の一致とする。DOMにもdata-stepを使う。

Yからの入力は `stepAtY` と `representGridStep`、音高の移動は `stepOffset` を使う。行の高さは対数周波数の画素倍率と1stepの対数周波数から求め、周期をオクターブと仮定しない。入力・移動とviewportの上下限は体系の編集可能範囲から求める。Shift+↑/↓は1周期(12平均律では1オクターブ)とする。runtimeはSceneとポインタへ体系を渡す。

**編集できる音高の範囲:** 周波数の下限と上限で持ち、既定はcompositionでMIDIのノート0と127の周波数から作る(U224)。音律のステップへ直して、入力・移動・スクロールの上下限に使う。整数境界には微小な数値許容差を設け、保存された原点周波数の丸めだけで端のstepを失わないようにする(U231)。

離散ステップのない音律では、編集対象DTOのstepをnullとする。音高の移動と結合は未対応でも、時間移動・リサイズ・ベロシティ変更は同じ編集経路を使う。トネッツ図の射影が使えない場合も、音高の操作だけがその可否を判定する(U230)。

これは編集対象DTOを受け取る編集処理の契約である。非12平均律の画面での表示・ポインタ操作は第4.7節の未実装範囲(P11・P12)であり、現在のProject読込の対応範囲は12平均律のままとする。

`stepOffset(space, steps, projection)` は音律の整数stepによる移動を表す。12平均律ではstepが半音になる。「半音」「オクターブ」の語は、12平均律の画面の文言に残す。保存される操作IDは既存の契約を維持し、`transpose-octave-up/down` の内部の移動量は体系の周期から求める(U229)。

<a id="section-4-6"></a>
### 4.6 トネッツ図の形

画面の縦は音高(対数周波数)に固定している(第4.2節)。図の横は、指数の空間の線形形式 `h`(`MonzoForm`)で決まり、音高 `m` の横の位置は `h·m`(行)である。`h` は2つの自由度を持つ。正の縮尺だけの変更は代表選択を変えない(第4.4節)。

形は表示の設定で、音楽データではない(仕様は[spec 第3.18節](spec.md#section-3-18))。変えるとノードの位置・辺・新しい入力の代表座標が変わるが、保存済みのノートの座標は変えない(第4.4節)。ジェスチャ中は、ジェスチャの開始時の射影を使い続ける。

**表現:** 形の定義 `TonnetzShape` は、2つの軸(音程 `interval`、その横の位置 `horizontalPosition`、辺として描くか `drawEdge`)、追加の辺(音程の並び `extraEdges`)、ノードの大きさ `nodeSize` の3つとし、展開済みの定義のまま `AppConfig.tonnetzShape` に保存する(U244)。その後段の変形 `TonnetzDeformation`(左右反転・伸縮・シアー)は、別の設定 `AppConfig.tonnetzDeformation` に保存する(U253)。

- 縦は音律が決めるので、2つの軸の式 `h·interval = horizontalPosition` を解くと `h` が決まる(U247)。harmonic-matrixの「2つの音程→2つの画面ベクトル」の行列から、縦を音高に固定した形である。軸は格子を張る必要がなく、行列式が0でなければよい。反転・伸縮・シアーも2つの横の位置の調整で表せるが、利用者の操作としては定義を書き換えない後段の変形に分ける(利用者の指示)。
- 図に引く辺は、`drawEdge` が真の軸の音程(軸1、軸2の順)に追加の辺を続けた並びである(U257)。たいていの形では軸がそのまま辺になるので、軸ごとのチェックで描き、軸と違う辺だけを追加の辺に持つ。両方の軸を描かずに追加の辺を並べれば、辺を描かない形も、軸と違う辺だけを描く形も表せる。音程の向きは図に効かない(辺 `e` と `−e` は同じ線を引き、軸 `(m, x)` と `(−m, −x)` は同じ `h` を与える)。
- 形は音律によらない値として持つ(U250)。`core/geometry` の `resolveTonnetzShape(space, shape, deformation)` が `h`・変形・図に引く辺の並び・ノードの大きさ(`ResolvedTonnetzShape`)を返す。`h` は `solveTonnetzHorizontalForm(axes)` が2つの軸の式を解いて求め、軸の選び直しも同じ関数を使う。runtimeは今の曲の音律と設定から解いた結果を1か所で覚え、Sceneと編集面の幾何に `tonnetzShape` として渡す。`ViewConfig` は描画の定数だけを持ち、形から導く値を持たない。今の曲の音律で解けなければ `null` とし、トネッツ図を描かない(既定の形へ黙って戻さない。U261)。

**変形:** `TonnetzDeformation = { mirrored, stretch, shear }`(既定は反転なし・伸縮1・シアー0)。`TonnetzLayout.deformation` に持たせ、`buildTonnetzTransform` が `twoVector`・`threeVector` と代表選択の射影に反映する。画面の横の形式(画素)は次のとおりで、`σ` は反転で±1、`a` は伸縮(正)、`s` はシアー、`ℓ` は2と3が鳴るlog2の大きさ(`monzoLog2Sizes`)である。

```
横の形式 = a · ( σ · h · horizontalScale + s · pixelsPerOctave · ℓ )
```

- 定義の横の位置を `x = h·m`、音高の高さを `y` と書くと(どちらも1ステップの高さを単位とする)、画面の横は `a·(σ·x + s·y)` である。シアーは伸縮の前に「上へ1進むごとに右へ `s`」ずらす。
- 伸縮は最後に横の全体へ掛けるので、どの反転とシアーのもとでも射影を正の数で倍にするだけで、代表を変えない(`σ·a·x + s·y` では伸縮とシアーの比が変わって代表が変わるので採らない)。反転とシアーは代表を変える。
- 等分律の同音の周期 `c` は高さが0なので、変形の後の横の長さは `a·σ·h·c·horizontalScale` で0にならず、変形で退化しない。シアーの縦は画面の音高の軸から求め、ズームで射影が変わらないようにする。
- プリセットの一致は定義だけで判定するので、変形でプリセットの選択は変わらない。

**ノードの大きさ:** `nodeSize` は、変形の後の画面で最も近い2つのノードの間隔に対するノードの直径の比である(U249)。間隔は `core/geometry` の `nearestNodeDistance(transform)` が `twoVector`・`threeVector` の張る格子をラグランジュ・ガウスの簡約で求め、Sceneは直径 `nodeSize·間隔` からノードの半径を決める。リング・ラベル・ノードの輪郭と辺の太さは今と同じくノードの半径に比例させる。軸や変形を変えると大きさが追従し、ノードは重ならない。

**プリセット:** 定義の値の組で、選ぶと定義の全体へ展開する。値は `defaults.ts` の `DEFAULT_TONNETZ_SHAPE_PRESETS` に置く。次の5つとする(U210・U260、オクターブを垂直にする亜種は利用者の指示)。横の位置は1ステップの高さを単位とする。どのプリセットも2つの軸を辺として描き、追加の辺を1本持つので、図に引く辺は軸1・軸2・追加の辺の3本になる。

| ID | 名前 | 軸(音程と横の位置) | 追加の辺 | ノードの大きさ |
| --- | --- | --- | --- | --- |
| `orthogonal` | 直交トネッツ。既定 | 短3度 `(5,-3)` 4、減4度 `(13,-8)` −3 | 減6度 `(18,-11)` | 0.7 |
| `triangular` | 正三角形のトネッツ | 減6度 1/√3、減4度 −10/√3 | 短3度 | 0.5 |
| `wicki-hayden` | Wicki–Hayden | 長2度 `(-3,2)` 4√3、完全5度 `(-1,1)` √3 | 完全4度 `(2,-1)` | 0.5 |
| `wicki-hayden-vertical` | Wicki–Hayden（オクターブ垂直） | 長2度 2√7、完全5度 √7 | 完全4度 | 0.5 |
| `janko` | Jankó | 長2度 0、短2度 `(8,-5)` −√3 | 増1度 `(-11,7)`(短2度−長2度の向きを上行にしたもの) | 0.7 |

- 3-limitの格子では短3度・長3度・完全5度のどの2本も全体を張らない(第4.1節)。そのため、リーマンらのトネッツ図の見た目は、軸の綴りを正しく保つ(ノードが2倍に増え、長3度の辺が長2度のノードの上を通る)か、片方の軸を同じ半音数の別の綴りへずらして今までの見た目を保つ(入力の綴りが崩れる)かのどちらかになる。プリセットは後者とし、前者はカスタムで作る(利用者の指示)。カスタムで軸を短3度 `(5,-3)` と長3度 `(-6,4)` に選んで「直交に配置」を押すと綴りどおりの直交(横の位置4と−3)、完全5度 `(-1,1)` と長3度に選んで「正三角形に配置」を押すと綴りどおりの正三角形(1/√3と−10/√3)になる。
- 直交と正三角形のプリセットは、ずらす軸の選び方のうち、鍵盤の12音の綴りが原点から五度圏で最も近い組である。直交は短3度と減4度(長3度+同音の周期)、正三角形は減6度(完全5度+同音の周期)と減4度で、軸と辺の画面上のベクトルは、綴りどおりの直交・正三角形の短3度・長3度・完全5度と同じになる(12平均律で半音数の同じ音程を同じ位置に置く図)。
- 既定の直交トネッツの `h` は `(41, 67)` で、同音の周期 `(19,-12)` の横の長さは−25行、最も近いノードは短3度と減4度の5行である。鍵盤から入れた音は、原点からの1オクターブでC・D♭ `(8,-5)`・D `(-3,2)`・E♭ `(5,-3)`・F♭ `(13,-8)`・G♭♭ `(21,-13)`・G♭ `(10,-6)`・A♭♭ `(18,-11)`・B♭♭♭ `(26,-16)`・B♭♭ `(15,-9)`・C♭♭ `(23,-14)`・D♭♭♭ `(31,-19)` とオクターブ上のE♭♭♭♭ `(39,-24)` になる。正三角形のトネッツもこの13音は同じである。
- 綴りどおりの直交の `h` は `(3.5, 4.5)` で、同音の周期の横の長さは12.5行、最も近いノードは長2度の2.5行である。鍵盤から入れた音は、原点からの1オクターブでC・D♭・D・E♭・E・F・F♯・G・G♯・A・B♭・Bとオクターブ上のC `(1,0)` になる。
- Wicki–Haydenとそのオクターブ垂直の亜種、Jankóは本当の長2度・短2度で格子の全体を張るので、軸と辺の綴りも正しい。ハーモニック・テーブルは正三角形のトネッツと同じ形になるので足さない。
- オクターブ垂直の亜種は `h.two = 0` とし、長2度の横の位置を完全5度の2倍にする。長2度と完全4度の辺の長さを等しくして、提示画像の縦横比に合わせる。オクターブを移っても横の位置が変わらず、Cメジャーペンタトニックは五度列の0〜4、Cメジャーは−1〜5の細い帯になる。「直交に配置」「正三角形に配置」のどちらとも一致しない。
- ノードの大きさは前の見た目に合わせて丸めた値である(U249)。前の倍率からの換算は、Wicki–Haydenが0.4854、正三角形のトネッツが0.4983、ほかが0.7で、この2つはノードがわずかに大きくなる。
- 第4.4節の綴りのずれは形で変わる。変形のないとき、原点から上下のオクターブのCは次のとおり。

  | 形 | −2 | −1 | +1 | +2 |
  | --- | --- | --- | --- | --- |
  | 直交・正三角形のトネッツ | G♯♯♯♯♯ | A♯♯♯ | E♭♭♭♭ | F♭♭♭♭♭ |
  | Wicki–Haydenとオクターブ垂直の亜種 | C | C | C | C |
  | Jankó | E♭♭♭♭ | D♭♭ | B♯ | A♯♯♯ |
  | 綴りどおりの直交(カスタム) | D♭♭ | C | C | B♯ |
  | 綴りどおりの正三角形(カスタム) | C | C | C | C(+3でB♯) |

**設定の操作:** ダイアログはピアノロール側に置き、トネッツ図に重ねず、背景の操作を妨げない。上に「変形前の形」の節を置き、その中のプリセットの選択(カスタムと5つのプリセット)の表示は、今の定義がプリセットと一致すればその名前(application/configの `findTonnetzShapePreset`)、しなければカスタムとする(配色の「音の配色」と同じ流儀)。プリセットを選ぶと定義の全体を置き換える。カスタムのときは、その下に軸・追加の辺・ノードの小さな節を置く。次に変形の節(左右反転のチェック、伸縮とシアーのスライダーと数値、「変形を既定に戻す」)、最後に形と変形の両方を戻す「既定に戻す」を置く([spec 第3.18節](spec.md#section-3-18))。2つの戻すボタンは操作設定と同じ `ResetButton` で、既定のときは押せない。外側の押下とEscapeで閉じる処理は、背景を覆わない層に共通の `useDismissableLayer`(第8.3節)を使う。

- **配置(U258):** 行は、項目名の列(約8文字の幅)と部品の列の2列のグリッドに置き、部品の列の左端はダイアログの全体で同じにする。階層は見出しの大きさ・余白・字下げで示す。
  - 大きな節(「変形前の形」「変形」)の見出しは15px程度の太字で字下げなし、見出しの上を28px程度空ける(最初の節は上の題との間を詰める)。
  - 小さな節(「軸」「追加の辺」「ノード」)の見出しは13pxの太字で1文字字下げし、見出しの上を16px程度空ける。
  - 大きな節の直下の行(「プリセット」「左右反転」「横の伸縮」「シアー」)の項目名は1文字、小さな節の中の行(「軸1」「辺1」「大きさ」)は2文字、軸の「横の位置」は3文字字下げする。
  - 間隔は、まとまりの中の行の間を4px程度、1つの音程のまとまり(軸1・軸2、追加の辺の各行)の間を10px程度、見出しと最初の行の間と、部品とその説明の間を2〜4px程度とする(第8.3節の操作設定のダイアログと同じ規則)。
  - スライダーの行は、スライダーが部品の列の残りを使い、数値の欄は一定の幅で、両者の縦の中心をそろえる。

- **音程の名前(U248):** 3-limitの音程 `m = (two, three)` は、文字の進み `L = 7·two + 11·three` と五度の数 `k = three` で名前が決まる。`L ≥ 0` なら上行で度数は `L + 1`、`L < 0` なら下行で `−m` の名前を使う。度数の類 `s = (度数 − 1) mod 7` のうち `s ∈ {0, 3, 4}`(1・4・5度の類)は完全系、ほかは長短系で、基準の `k` は完全系が `s=0` で0・`s=3` で−1・`s=4` で1、長短系(長)が `s=1` で2・`s=2` で4・`s=5` で3・`s=6` で5である。性質は `(k − 基準)/7` で、基準 ≡ 2·(度数−1) (mod 7) なので必ず整数になる。完全系は0が完全、+nがn重の増、−nがn重の減、長短系は0が長、−1が短、+nがn重の増、−(n+1)がn重の減である。逆は `L = 度数 − 1`、`k = 基準 + 7·性質`、`two = (L − 11k)/7` で、下行なら符号を反転する。1度は常に上行で名付ける(下行の増1度は上行の減1度)。この変換は `core/pitch` の `nameInterval`・`intervalFromName`・`isPerfectIntervalNumber` とする。
- **音程の選択(U248):** 選択肢は、度数1〜8と、その類で許す性質(完全系は −1・0・+1、長短系は −2・−1・0・+1)の組から完全1度を除いた27個で、上行の名前だけを使う。選択肢の組はapplication/configの `listTonnetzIntervalChoices(space)` が、ID・名前・性質(減・短・完全・長・増の種類)・音程・比・曲の音律でのステップ数とともに返す(ステップ数が音律で変わるため)。性質は度数の類ごとの性質の値の表から決め、選択肢もその表から作る。UIは今の値の選択を `findTonnetzIntervalChoice` で決める(同じ指数の選択肢があればそれ、なければ「その他」)。性質の日本語と、選択肢の文言「{性質}{度数}度（{比}、{n}ステップ）」はUIの1か所に置く。「その他」の状態は音程の部品が持ち、利用者が「その他」を選んでから名前を選ぶまで保つ。部品が自分で送った値でなく外から値が変わったら、値から選び直す。
- **比とステップ数:** 比 `2^two·3^three` の既約の文字列(`formatMonzoRatio`)と曲の音律でのステップ数は、application/configの `describeTonnetzInterval(space, interval)` が返し、選択肢と「その他」の表示の両方が使う。UIはcoreを呼ばない。比は指数の絶対値が256を超えると `null` を返し、UIは「—」と出す(巨大な整数の文字列化を避けるため)。軸と辺の画面上の横の位置は出さない(利用者の指示)。
- **編集中の形(U254):** ダイアログは編集中の形を状態に持ち、編集のたびにapplication/configの `inspectTonnetzShape(space, shape, deformation)` で、今の変形と組にして調べる。これは `resolveTonnetzShape` の誤りの種類と、追加の辺の本数の上限(`TooManyEdges`)を返し、使える形なら `null` を返す。設定の読込とpatchの検証と同じ規則を使い、UIで書き直さない。`null` ならすぐ `update-tonnetz-shape` で送り、そうでなければ送らずに理由を出す。外から形が変わったとき(プリセットの選択、既定に戻す、送った値の反映)は、編集中の形を置き換えて理由を消す。
- **辺を追加(U256):** 完全5度 `(-1,1)`・長3度 `(-6,4)`・短3度 `(5,-3)`・長2度 `(-3,2)`・短2度 `(8,-5)`・完全4度 `(2,-1)` の順に、どの軸(描くかによらない)とも追加の辺とも同じでない最初の音程を、編集中の形の追加の辺の末尾に足す。候補の並びと上限(12本)の判定はapplication/configの `nextTonnetzExtraEdge(shape)` が持ち、足せなければ `null` を返してボタンを押せなくする。同じ辺の判定は `core/geometry` の `sameTonnetzEdge`(同じか符号違い)で、図に引く辺の重複の判定と同じ規則を使う。軸と同じ音程を追加の辺に足さないのは、軸の「辺として描く」で描けるためである。
- **軸の音程の選び直し:** 軸の音程を変えたら、図に出ている形(反映済みの設定の形)の横の線形形式 `h` を保ち、編集中の形のその軸の横の位置を `h·新しい音程` に置き換える(利用者の指示)。図のノードは動かず、描く軸の辺だけが変わる。編集中の形ではなく図に出ている形の `h` を使うのは、編集中の形が使えない間(2つの軸が同じ向き等)も図を基準にし、元の音程に戻せば元の横の位置に戻るようにするためである。図に出ている形の2つの軸から `h` が解けなければ(読込で壊れていた場合)横の位置は変えない。計算はapplication/configの `retargetTonnetzAxis(shape, axisIndex, interval, drawnShape)` とし、浮動小数点の誤差を見せないよう12桁に丸める(U259)。
- **直交と正三角形の配置(U259):** 2つの軸の高さ `y1`・`y2`(曲の音律でのステップ数)を保ち、横の位置 `x1`・`x2` を解き直して、軸2のベクトル `(x2, y2)` を軸1のベクトル `(x1, y1)` を反時計回りに90度または60度回したものにする(同じ長さになる)。直交は `x1 = y2`・`x2 = −y1`、正三角形は `x1 = (2·y2 − y1)/√3`・`x2 = x1/2 − √3·y1/2` である。4つのプリセットはどれも軸2が軸1から反時計回りの側にあり、その横の位置はどれも、軸の音程からこの式で求まる(直交トネッツは直交、ほかの3つは正三角形)。向きを今の図から決めないのは、軸の選び直しで横の位置が変わった後でも、押すとプリセットと同じ向きになるようにするためである(左右は変形の左右反転で変える)。離散ステップのない音律では高さが求まらないので `null` を返す。計算はapplication/configの `arrangeTonnetzAxes(space, shape, 'orthogonal' | 'triangular')` とする。
- **配置の強調:** 編集中の形の2つの軸の横の位置が、どちらも `arrangeTonnetzAxes` の結果と数値の誤差を除いて等しければ、そのボタンを押された状態(`aria-pressed`。スウィングの値のボタンと同じ見た目)にする(利用者の指示)。誤差は、比べる2つの値 `a`・`b` について `|a − b| ≤ 10⁻⁹·max(1, |a|, |b|)` とし、浮動小数点の誤差と、数値の欄に10桁程度で入れた値を一致とみなす。判定はapplication/configの `matchesTonnetzArrangement(space, shape, arrangement)` とし、`arrangeTonnetzAxes` が `null` なら偽を返す。押された状態でも押せ、押すと同じ形を送る。
- **連続量(U225):** 軸の横の位置・ノードの大きさ・伸縮・シアーは、共通の部品 `SliderNumberField`(第8.3節)で入れる。スライダーの通常の範囲と刻みは `defaults.ts` から渡す。伸縮のスライダーは2を底にした対数の目盛りにする。

**辺:** 辺は図に引く辺の並び(描く軸と追加の辺)の音程で、ノード `m` と `m + e` を結ぶ。同じ線を2度引かないよう、並びからは、前にある辺と同じ辺(符号違いを含む)を除く。除く追加の辺の番号は `core/geometry` の `listRepeatedTonnetzEdges(shape)` が返し、`resolveTonnetzShape` とダイアログの「すでに描かれています」が同じ規則を使う。描かない軸は前にある辺に数えない。辺の種類(`TonnetzEdgeKind`)は音程の名前ではなく、この並びの番号で持つ。ラベルは[spec 第3.8節](spec.md#section-3-8)の規則で、読めない大きさなら省く。

**検証:** 軸の音程は安全な整数で、2つの軸の行列式が0なら `ParallelAxes`、横の位置は有限、`drawEdge` は真偽値とする。追加の辺は0本以上12本以下(`TONNETZ_SHAPE_MAX_EXTRA_EDGES`。`LATENCY_COMPENSATION_MS_MAX` と同じく検証の規則としてapplication/configに置く)で、成分は安全な整数とし、零の辺は `ZeroEdge` とする。同じ辺(符号違いを含む)は、軸とでも追加の辺どうしでも拒まない(利用者の指示。線が重なるだけで変換に支障がない)。ノードの大きさは有限の正数とする。軸・追加の辺・ノードの大きさの判定はcore/geometryの述語(`isTonnetzShapeAxes`・`isTonnetzExtraEdges`・`isTonnetzNodeSize`)と、理由を返す同じ内部の判定にまとめ、設定の読込と `resolveTonnetzShape` の両方が使う。形は音律の種類やステップ数では拒まず、画面の変換が退化する形(等分律では `h·c = 0`)と、変形と組にすると退化する形(極端な伸縮やシアー)を `DegenerateShape` として拒む。runtimeは形と変形のどちらの更新も、更新後の組を `resolveTonnetzShape` で確かめ、解けなければ反映せずに通知する(U262)。ほかの形の不正は `InvalidShape` とする。変形の伸縮は有限の正数、シアーは有限の数とする(`isTonnetzStretch`・`isTonnetzShear`)。保存された設定は、ほかの設定と同じく壊れた欄だけを既定へ戻して通知する。軸に `drawEdge` がなく `edges` を持つ前の形式は、軸を既定へ戻し、`edges` を未知の項目として通知し、追加の辺を既定で補う(移行は作らない)。

**試験:** C03で、5つのプリセットの定義と `h` の既知の値、図に引く辺の並び(軸1・軸2・追加の辺)、`drawEdge` が偽の軸を辺にしないこと、描く軸や前の追加の辺と同じ追加の辺(符号違いを含む)を並びから除くことと `listRepeatedTonnetzEdges` の既知の番号、描かない軸と同じ追加の辺を除かないこと、直交と正三角形の軸と辺のベクトルが綴りどおりの形と一致すること、辺の画面上の角度(直交、正三角形とWicki–Haydenの等しい長さと60度)、検証の理由の区別と退化・範囲外の拒否、変形と組にしたときの退化の拒否、`solveTonnetzHorizontalForm` の既知の値と平行な軸の `null`、`sameTonnetzEdge` の既知の例、19平均律と純正律でも同じ `h` になることを確かめる。変形は、反転・伸縮・シアーとその組合せの `twoVector`・`threeVector` の既知の値と、最も近いノードの間隔(既定の直交で80 px)を確かめる。C02で、音程の名前の既知の値(長3度 `(-6,4)`、減4度 `(13,-8)`、増1度 `(-11,7)`、完全8度 `(1,0)`、短10度 `(6,-3)`、ピタゴラスコンマ `(-19,12)` は下行の減2度など)と往復の性質、5つのプリセットと綴りどおりの直交・正三角形の7つの形での代表の既知の値、反転・シアーのもとでの代表の最小性と決定性、伸縮で代表が変わらないことを確かめる。C06でノードの直径が最も近いノードの間隔に従うこと、C10で形と変形の設定の検証(欄ごとの補完、前の形式、辺の上限、patch、同じ辺の受理)、`inspectTonnetzShape` の各理由、比の表示、配置の一致の判定を確かめる。C12で、辺の両端のステップの差、形と変形の表示と保存、退化した形と、形と組にすると退化する変形の拒否と通知、形の解けない音律の曲でトネッツ図を描かないこと、ジェスチャ中の変形の変更で開始時の射影を保つことを確かめる。E2Eで、プリセットを選ぶとノードの並びが変わり、変形でプリセットの選択が変わらず、軸の変更が鍵盤からの入力の座標に効き、既存のノートは変わらないこと、音程の選択と「その他」の指数の欄、軸の「辺として描く」、使えない形の理由の表示、追加の辺の追加と削除、同じ辺の警告、配置のボタンの押された状態を確かめる。

**同音の綴りと五度列:** トネッツ図の音名を同音でそろえるときは、音律の同音周期 `c = (b/g, -a/g)` (`g = gcd(a,b)`、生成元のステップ数が `a,b`)を使う。列の長さは `L = |c.three|` とする。表示する音高 `m` に `c` の整数倍だけを足し、3の指数を半開区間 `[start, start + L)` に移す。音高と保存座標は変えず、この表示用の代表だけを `FCGDAEB` の文字と♯・♭へ変換する。音名の7文字はピタゴラスの綴りの体系であり、等分数には依存しない。原点をCとする相対名を返し、`PitchSystem` の標準鍵盤の命名・色・音名には介入しない。

`fifthChainRange` は長さとスライダーの両端を返す。自然音の指数の区間 `[-1,5]` を含めるため、`minStart = min(-1, 6-L)`、`maxStart = -1` とする(U268)。7音未満でも空の区間を作らない。列の長さが0、離散ステップがない音律、安全な整数で表せない計算は型付きエラーを返す。`closeFifthChain` は任意の安全整数の `start` を受けるが、画面では保存した `layout.tonnetzFifthsStart` を今の音律の範囲に収めて使い、保存値は書き換えない。保存値は安全整数として検証し、欠損は既定で補う。既定値の正本は `composition/defaults.ts` とする。綴りの切り替えを有効にしている間も閉じる位置を保持する。形と変形のリセットは音名の設定を変えない。閉じる位置は配置に影響しないので、`sameEditorAreaPreferences` はこの項目だけの差を無視し、Sceneの配置のキャッシュを保つ。ラベルの生成には現在の値を別に渡す。

<a id="section-4-7"></a>
### 4.7 非12平均律への拡張(P11・P12、未実装)

非12平均律のUI・編集・MIDIの経路は未実装(P11・P12)である。coreの音高解決は等分律と2生成元比のモデルを扱う。第4.5節の境界と音高体系を使う。

一般の2生成元では、音高を対数周波数として計算する。

```text
log2(f / f0) = u * log2(P) + v * log2(Q)
```

等分律では `P = periodRatio^(a/N)`、`Q = periodRatio^(b/N)` としてステップを厳密な整数で扱える。純正律は生成元を有理比で保存し、周波数の計算のときだけ浮動小数点に変換する。

- ステップがなくても、対数周波数という連続量への線形投影はできる。画面の縦は既に対数周波数なので、縦の位置は計算できる。
- 純正律の整数格子が等間隔の音階になる保証はない。一般の周波数やMIDIノート番号から格子点への厳密な逆写像も保証しない。
- したがって「音高に応じた高さに表示できること」と「通常の鍵盤の離散的な行へ厳密に入力できること」を別の能力として返す(`PitchCapabilities`)。
- MIDIで表せない音高を、既定で近いノートへ丸めて書き出さない。

純正律ではピアノロールのY座標を整数の行で表せないため、行のない表示と入力を使う(P12、未実装)。

同じ音高を別の音律で解釈する操作は音楽データの変更であり、専用のコマンドとUndoの対象にする。このコマンドは `EditCommand` に `set-musical-space` として足し、一括で検証する。「周波数を保って音高を変換する」操作を足す場合も別のコマンドにし、変換できないノートの扱いを明示する。音律を変えても保存済みの2と3の指数の意味を保ち、代表元へ自動で移し直さない。2と3のステップ数を変えたとき、格子が新しい音律の全ステップに到達するかは別に検証する。表示Xで代表を選べることは、目的の音高への到達可能性を保証しない。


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
  concept.md           要件(利用者が管理)
  image.png            モック画像
  spec.md design.md contracts.md plan.md refactoring-todo.md
  tonality.md          不採用案の記録
```

これは責務の置き場所である。モジュールの外からは公開エントリだけをimportする。依存方向、循環依存、coreからのDOM・React・I/O参照と、MIDIノート番号との変換の公開エントリをMIDIの境界だけから使うことをlintで検査する(第4.5節)。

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
| `playback.ts`・`audition.ts`・`step-input.ts` | 再生、試聴、外部MIDIのステップ入力。P7で録音(`recording.ts`)、P8でMIDI出力の部品を足す(第13節) |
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
| 音楽データ | 音律(2と3のステップ数または比)、基準周波数、PPQ、明示されたテンポ・拍子・調号の時系列 | Projectの値。表示テーマや図の形で更新しない。未指定区間の導出値は含めない |
| 時系列の既定値 | 未指定区間のテンポ・拍子・調号 | `TimelineDefaults`。compositionから純粋な計算へ渡し、Projectやファイルへ保存しない |
| 操作設定 | キー割当、マウス割当・編集方針・視点操作、グリッド、入力後の編集ヘッド、ドラッグ閾値 | `AppConfig.keymap`、`AppConfig.mouse`、`UserPreferences`、`InteractionConfig`。編集UIのない係数は既定設定を注入する |
| 表示設定 | 縦横倍率の範囲、ノード径、ノートの端の当たり幅、ラベル、辺、余白、領域幅、表示有無 | `ViewConfig`。トネッツ図の形(軸・追加の辺・ノードの大きさ)と変形(左右反転・伸縮・シアー)は利用者の設定として `AppConfig` に保存し、描く値はruntimeがそこから解いて `SceneInput.tonnetzShape` で渡す(第4.6節)。形と変形は新規入力の表示Xによる代表選択にも影響する。既存ノートは更新しない |
| 配色 | 12ピッチクラスのOKLCHパレット、テーマ固有色/カスタム基調色と音の色源、2つの混色強度、ノート/共通発光ごとのベロシティ連動、スケール外/黒鍵の変調、背景、輪郭、発光 | `AppConfig.appearance` に利用者の選択を保存し、`ResolvedAppearance` へ解決する。CSS変数とSceneは同じ解決結果から生成 |
| 音声 | 波形、ゲイン、エンベロープ、予約の安全幅、試聴の下限と上限の長さ、先読み幅・周期 | `AudioConfig`。音楽上のノート長と音源のリリースを混ぜない。発音先と遅延の補正(P7・P8)は利用者の設定として `AppConfig` に置く(第13節) |
| テスト用の値 | 数値計算の許容誤差、境界ケースのfixture値 | テストの名前付き定数。製品の音楽データに混ぜず、UXの数値評価とは切り離す |

**起動時の設定の通知:** 保存した設定の読込の診断は、compositionの `startup-notices.ts` が利用者向けの文にして通知する。診断の経路から画面の語の対象(操作設定のキー割当・マウス割当・編集動作・視点操作、配色、ツールバーの各部品)を決め、codeから処理を書く。形式・版が読めないときは「すべて既定値で起動しました」、未知の項目は「無視しました」、不正値と競合は「既定値に戻しました」とし、対象の一部だけを戻したときは「の一部を」とする。同じ文になる診断は1件の通知にまとめ、元の診断の文を後ろに並べる。内部の経路(`mouse.bindings` 等)は通知に出さない。

既定値は `composition/defaults` に集約し、`as const satisfies ...` 等で型検査する。CSS、テスト、変換関数に同じ値を重ねて直書きしない。ロジックの意味を持つ数値には名前・単位・根拠を付ける。式の0/1や添字まで無意味に定数化する必要はない。

<a id="section-8-2"></a>
### 8.2 初期値

既定値の正本は `src/composition/defaults.ts` で、`tests/contracts/defaults.test.ts` が検査する。値を変更するときは、既定値と該当契約テストを更新する。値の調整だけで解決しない場合は、操作や表示の設計自体も見直す。

<a id="section-8-3"></a>
### 8.3 設定UIへの移行

UIから変えられる設定は、入力後の編集ヘッド、スナップとグリッド、縦横の倍率、再生の追従、貼り付け先の切替、メトロノーム、領域の大きさと表示(第8.6節)、キー割当(第8.5節)、マウス割当・編集動作・視点操作(第8.7節)と、配色設定画面の項目(第8.4節)である。配色UIには5対象の基調色源/カスタム単色/基調色強度と音色源/音色強度、notes/glowだけの独立した2つのvelocity checkboxを含める。今後の設定UIは次のとおり。

| 作業 | 設定UI | 詳細 |
| --- | --- | --- |
| P7・P8 | 音とMIDI機器(「設定」メニュー。発音先、出力と録音の遅延の補正) | 第13節 |

編集中の試聴は常に有効とし、ON/OFFの設定を追加しない。ノード形や辺等の既定設定は第8.1節の注入を続け、追加の編集UIは必要になった段階で範囲を定める。図の左右の向きは形の変形の左右反転で変える。既定の向き(短3度が右上、長3度が左上へ伸びる)はモック画像と左右が逆である(U211)。

設定は検証可能なデータと組込みの方針IDで表現し、任意のコード実行プラグインは扱わない。設定スキーマの版は[第1.1節](spec.md#section-1-1)の方針でマスターとは別に管理する。

**操作設定のダイアログ:** キー割当([第8.5節](#section-8-5))と、マウス割当・編集動作・視点操作([第8.7節](#section-8-7))は、ツールバーの「操作設定」から開く1つのモーダルで編集する。ノートやヘッド等のジェスチャ中は開かず、ジェスチャが始まれば閉じる。ダイアログは、見出し「操作設定」と「閉じる」、「キー割当」「マウス割当」「編集動作」「視点操作」の4つのタブ、選んだページ、フッターの「操作設定をすべて既定に戻す」で構成する。タブは押すか、タブにフォーカスを置いて左右・上下の矢印キーとHome・Endで選ぶ。開いている間は4つのページを描いておき、選んでいないページを隠す。タブを切り替えてもページの一時状態を保つためである。閉じている間はページを描かない。編集動作の説明図は実際の描画と同じ見た目にするため編集面と同じ部品で描くので、閉じたダイアログに残すと編集面のノートと区別できないためである。クリックの長さの方式ごとの値と、キー割当でkeyupまで消費するキーはダイアログが持ち、閉じても消さない。ページの内容は1つの領域でスクロールし、ページの中に別のスクロール領域を作らない。ページを切り替えたら内容を先頭へスクロールする。開いたときは、アプリの起動中に最後に表示したページを出し、起動後の最初は「キー割当」を出す(U153)。Escか「閉じる」で閉じ、ツールバーの「操作設定」へフォーカスを戻す。ページの子モーダルの取消や閉鎖では、ダイアログを閉じない。

「操作設定をすべて既定に戻す」は確認の子モーダルを出し、承認したときだけ、キー割当とマウス割当・編集動作・視点操作の設定をすべて既定に戻す(U154)。配色と一般設定は戻さない。キー割当の全体、開始割当の全体、補助割当の全体を戻すボタンは、それぞれのページに置く。既定に戻す確認の子モーダルは、見出しを押したボタンの名前とし、本文に戻す範囲と変わらない範囲を書き、「戻す」「キャンセル」を置く。最初のフォーカスは「キャンセル」とし、Escで取り消し、外側のクリックでは取り消さない。閉じたら押したボタンへフォーカスを戻す。子モーダルは、ページと種類によらず画面の上から一定の位置に置き、中央に寄せない(U151)。


**共通操作の外観:** 通常ボタンの文字・背景・枠・角丸・font・cursorと状態表示は共通CSSで定め、ツールバー・操作設定・配色・確認ダイアログ・トラック操作の個別セレクタは配置と密度を担当する。hoverは操作対象を示す面の変化、focus-visibleはキーボードの位置を示す輪郭、aria-pressedは持続的な状態を示す見た目として区別する。押された間は、オンオフのトグル・選んだ値・一致を区別せず、共通の1つの規則で枠と内容(アイコン・文字)の色を再生ヘッドの色にする。状態を別の手段で示す部品(メニューのチェックの項目、トラックの行の名前と色見本、最小化したトラック一覧のチップ)はこの規則から除き、録音は録音の色で上書きする([spec 第3.17節](spec.md#section-3-17))。hoverだけで追加の輪郭を出さず、disabledも共通の見え方にする。色は既存のテーマ変数に従う。メニューの枠なし行と塗り、実際の色を示す色見本、控えめなリセットアイコン、警告色を継承する通知は、意味の異なる表現として個別に残す。入力・select・range・checkboxは通常ボタンの規則へ混ぜない。

**数値の部品:** 設定の数値の欄はどれも `NumericField` で作る([spec 第3.17節](spec.md#section-3-17)の「数値とスライダー」)。受け付ける数(有限、整数の指定、下限・上限)として読めた時点で `onCommit` を呼び、失焦では呼ばずに表示を今の値に戻す。外から値が変わったとき、欄にフォーカスがあり入力中の文字が今の値と等しく読めるなら、その文字を書き換えない(「1.」の入力を壊さないため)。見える名前は渡したときだけ描く。連続量は `SliderNumberField` で、名前・スライダー・`NumericField`・単位を1行に並べる。スライダーの範囲を値に合わせて広げること、2を底にした対数の目盛り、表示の丸め(刻みより1桁細かい小数)、数値の欄をスライダーの範囲に限るかは、この部品の1か所で扱う。名前の列の幅は使う場所ごとのCSS変数で決め、同じまとまりの行でスライダーの左端をそろえる。アクセシブルな名前は、数値の欄が名前、スライダーが「名前（スライダー）」である。

**背景を覆わない層:** メニュー・コンテキストメニュー・色のピッカー・変化点の変更のダイアログ・トネッツ図の形のダイアログは、`useDismissableLayer` で閉じ方をそろえる([spec 第3.17節](spec.md#section-3-17))。開いている間だけ document に capture の `pointerdown` と `keydown` を登録し、層の外(色見本のように自分で開閉する要素を除く)の押下で閉じ、押下は妨げない。Escapeは既定の動作と伝播を止めて閉じ、開いた時点で焦点のあった要素へ焦点を戻す(文書から外れたか描かれていなければ戻さない)。背景を覆う追加のモーダル(`<dialog>` の `showModal`)は外側で閉じないので、この部品を使わない。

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

**共通ピッカー:** 色見本を押すとポップアップ内でL/C/H/alphaをスライダーとその横の数値入力で操作する。色の数値入力をポップアップ外へ置かず、見本と対象名だけを並べる。単体パレット生成の基準色も同じピッカーを使う。各成分の行は `SliderNumberField`(第8.3節)で、数値もスライダーも入れるそばから見本を更新し、配色設定はそのまま保存する。曲のトラック色は[第3.9節](spec.md#section-3-9)の確定単位を使い、ピッカーを閉じたときに1編集へまとめる。Escape・外側クリック・pointercancelは未確定のトラックrangeを取り消す。未編集の数値欄は曲を変更しない。Cが0.4を超える値や任意精度の値を開閉だけで丸めない。Escapeはピッカーだけを閉じて見本へフォーカスを戻し、外側クリックはクリック先を妨げない。確定済み変更は閉じても戻さない。テーマ色・カスタム単色・12色・トラック色で同じコンポーネントを使う。

<a id="section-8-5"></a>
### 8.5 キー割当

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
### 8.6 領域の大きさと表示

レイアウトは `AppConfig.layout: LayoutPreferences` として保存し、版の運用は[第1.1節](spec.md#section-1-1)に従う。トラック一覧・トネッツ図・鍵盤の希望幅とベロシティレーンの希望の高さをCSSピクセルで保持し、ピアノロールには残りの幅と高さを割り当てる。トラック一覧・トネッツ図・鍵盤は表示(`trackPanelVisible`・`tonnetzVisible`・`keyboardVisible`)と最小化(`trackPanelMinimized`・`tonnetzMinimized`・`keyboardMinimized`)の2つのフラグを `layout` に持つ(U169)。ベロシティレーンの2つのフラグは、従来の表示と並べて `UserPreferences.velocityLaneVisible`・`velocityLaneMinimized` に置く。時間軸のテンポ・拍子・調のレーンは表示のフラグ(`tempoLaneVisible`・`meterLaneVisible`・`scaleLaneVisible`、既定は真)だけを `layout` に持ち、最小化のフラグは持たない(U199)。画面の操作は[spec 第3.17節](spec.md#section-3-17)。最小幅・刻み・当たり幅はU164、レーン上端の余白はU167。検証単位は項目ごとで、幅と高さは有限・正の数、フラグは真偽値だけを受理する。保存値にない項目は既定値で補い、通知しない。鍵盤だけは最大幅を既定幅の1.5倍(144 px)とする。鍵盤を広げても見える情報は増えないためである(利用者の指示)。最大幅は `ViewConfig` の制約として配置で適用し、保存値の検証では拒否しない。最大幅より広い保存値は最大幅で表示し、次に幅を変えるまで保存値を保つ。ほかの領域には上限を設けず、窓に収まらない分は表示の大きさで縮める。

境界ドラッグはその左側領域の希望幅を変え、右側全体を再配置する。ベロシティレーンの境界はレーンの希望の高さを変え、ピアノロール・トネッツ図・鍵盤の高さを揃えたまま変える。非表示の領域とその境界は幅を占めず、再表示では直前の希望幅に戻す。最小化した領域は希望の大きさによらず `ViewConfig.minimizedAreaSizePx` の帯になり、窓が狭くても縮めず、境界を置かない。ツールバーの「表示」メニューに、4つの領域の表示の切り替え、時間軸の3つのレーンの表示の切り替えと、3つの領域の幅とベロシティレーンの高さを既定に戻す操作(「領域の大きさを既定に戻す」、U166)を置く。既定化は表示と最小化を変えない。非表示中・最小化中の領域は描画・当たり判定から外す。そのときもトネッツの表示変換を作り、第4.4節の代表選択用射影を保つ。

**見出しと時間軸の配置:** `editorAreaLayout` は、描画する4領域と時間軸に加えて、見出しと帯の矩形も返す。UIはこれらの矩形にHTMLの部品を置き、自分で配置を計算しない。

- 時間軸は上からテンポ・拍子・調のレーン(各 `rulerLaneHeightPx`)と小節の行(`ViewConfig.rulerBarRowHeightPx`)で、横はピアノロールと同じである。隠したレーンは高さ0の行になり、その下の行を詰める。時間軸の高さは小節の行と表示中のレーンの高さの和で、ピアノロールの高さはその残りなので、viewportの縦スクロールの範囲もこの配置から決まる。高さ0の行は当たり判定に掛からず、Sceneはその行の変化点の印と左端の薄い値を作らず、UIはその行の背景と境界線を描かない。
- 表示中のレーンは `application/editor/layout.ts` の `visibleTimelineLanes(preferences)` が上からの順で返す。レーンとフラグの対応(`TIMELINE_LANE_VISIBILITY_KEYS`)もそこに1つだけ置き、配置、選択の候補と整理、「表示」メニューが同じものを使う。「すべて選択」と時間範囲選択の変化点の候補は表示中のレーンに限る(U200)。runtimeはsnapshotを出す前に、存在しない変化点と同じ所で、隠したレーンの変化点を選択から外し(`reconcileTimelineSelection` にレーンを渡す)、隠したレーンの変更のダイアログ・追加のモーダル(`timelineEditor`)を閉じる。この整合は、Project・変化点の選択・layout・`timelineEditor` のどれかの参照が前の整合から変わったときだけ行い、ポインタの移動だけの意図では走らせない。Undo・Redoで戻した選択も、ここで表示中のレーンに絞られる。履歴の項目は書き換えない。
- 列の見出し: トネッツ図と鍵盤の列の上の、小節の行と同じ高さの矩形。最小化中は帯の幅になり、復元のボタンを置く。非表示では幅0。
- ベロシティレーンの最小化ボタン: レーンの右上の、`minimizedAreaSizePx` の正方形(レーンが低ければ高さを詰める)。表示中だけ大きさを持つ。
- 最小化の帯: トネッツ図と鍵盤は列の幅で音高の領域の高さ、ベロシティレーンはピアノロールの幅で `minimizedAreaSizePx` の高さ。最小化していない領域では大きさ0。
- トラック一覧の見出しの高さは小節の行と同じ値(`rulerBarRowHeightPx`)を `App.tsx` から渡して揃える。

**表示幅:** 領域ごとの最小幅とピアノロールの最小幅、境界のキー操作の刻みは `ViewConfig` の制約として `composition/defaults.ts` から注入する。窓が狭いときは希望幅を保存したまま表示幅を縮める。縮める順は、ピアノロールを最小幅まで、次に鍵盤、トネッツ図、トラック一覧の順で、それぞれ最小幅までとする(U162)。全部が最小幅でも置けない窓では、トラック一覧と編集面を並べた作業領域を横スクロールできるようにする。窓を広げると希望幅へ戻す。SVGの内側(トネッツ図・鍵盤・ピアノロール)の配置は `application/editor/layout.ts` の `editorAreaLayout` が決め、トラック一覧はCSSのflexで、編集面が最小幅の合計(`editorMinimumWidth`)に達してから縮む。描画と当たり判定は同じ配置を使う。配置はSceneの `geometry.layout` で1回だけ作り、ベロシティの値の領域(`geometry.velocityValueArea`)も同じ所で作る。runtimeとUIは配置を組み直さない。配置の関数は、検証済みの `LayoutPreferences` と既定値の `ViewConfig` を信頼し、計測した表示領域の寸法だけを非負に整える。保存値と配置済みの矩形を取り違えないよう、`LayoutPreferences` を持つSceneの入力・snapshot・viewportの文脈のフィールドは `layoutPreferences` と呼び、`layout` は保存形式の `AppConfig.layout` と配置済みの矩形にだけ使う。リサイズで縦倍率・音高原点・時間倍率を変えない。左端のtickと縦スクロールの位置は、窓のリサイズと同じく表示範囲の制限を超えた場合だけ詰める。

**表示の高さ:** ベロシティレーンの最小の高さとピアノロール(音高の行の領域)の最小の高さも `ViewConfig` の制約として注入する。窓が低いときは希望の高さを保存したまま表示の高さを縮める。縮める順は、ピアノロールを最小の高さまで、次にベロシティレーンを最小の高さまでとし、それでも置けない窓ではピアノロールをさらに縮める。縦のスクロールは足さない。トネッツ図と鍵盤の高さは常にピアノロールに揃える。

**境界の操作:** 幅の境界は表示中の領域の右端に、ベロシティレーンの境界はレーンの上端にピアノロールの幅だけ置く。どちらもキーボードでフォーカスできる `role="separator"` の要素で、幅の境界は `aria-orientation="vertical"`、ベロシティレーンの境界は `"horizontal"` とする。当たり幅(`ViewConfig.layoutSplitterHitPx`)はどちらも境界線の両側に半分ずつ取る。見た目の境界のすぐ下でも掴めるようにするためである(利用者の指示)。ベロシティレーンの上端には余白(`ViewConfig.velocityLaneTopMarginPx`)を置いて値127の先端をその下端に描き、先端の当たり判定を境界の当たり幅と重ねない(U167)。余白の既定値は、先端の当たり判定の半径と当たり幅の半分の和として `composition/defaults.ts` で導く。UIは4つの境界を同じ部品で置き、境界線の位置と当たり幅から当たり領域を決める。トラック一覧の境界だけは、表示の幅をCSSのflexの結果の計測から得る。左ボタンの押下でpointer captureを取り、押した時点の表示の大きさにポインタの移動量(ベロシティレーンでは上への移動量)を足した値を整数へ丸めて新しい希望の大きさとする。下限はその領域の最小の大きさ、上限は押した時点の表示の大きさにピアノロールが最小の大きさ(幅の境界では幅、ベロシティレーンでは高さ)を超える分を足した値で、ほかの領域を希望の大きさより縮めない(U162)。鍵盤の上限は、さらに最大幅を超えない。この範囲は `application/editor/layout.ts` の `layoutResizeRange` が返し、UIは計算しない。動かさずに離した場合は希望の大きさを変えない。途中の大きさはランタイムの表示用状態(`preview-layout`)に置き、離したときに検証済み設定を1回保存する(`update-layout`)。Escape・pointercancel・pointer captureの喪失・失焦で表示用状態を捨て、開始時の大きさへ戻す。境界にフォーカスがあるとき、修飾キーのない矢印キーで刻みだけ大きさを変え、そのつど保存する。幅の境界は左右の矢印キーで右が広げ、ベロシティレーンの境界は上下の矢印キーで上が高くする。刻みは幅と高さで共通で、上限・下限はドラッグと同じである。

ノート等のジェスチャ中は境界の操作を始めない。表示用状態がある間、ランタイムは編集面とトラック一覧のポインタの押下・クリック回数・ホイールを無視し、ノート入力を始めない。境界の操作はジェスチャに数えず、再生の追従を一時停止しない。Project・履歴・未保存状態・発音を変えない。

**ドラッグ中の描画:** 境界のドラッグはポインタの移動ごとに描き直すので、1回の移動の処理を、変わった領域の描き直しに絞る。

- `preview-layout` はlayoutだけを `applyLayoutPatch` で検証し、設定全体(キー割当・マウス割当・配色)を解決し直さない。離したときの `update-layout` は従来どおり `applyConfigPatch` で検証して保存する。
- 編集面の配置はトラック一覧の3項目(`trackPanelWidthPx`・`trackPanelVisible`・`trackPanelMinimized`)と音名の綴りの開始位置(`tonnetzFifthsStart`)を読まない。Sceneはこれらだけが異なる `layoutPreferences` を配置について前と同じ入力として扱い、前のフレームの配置の参照を返す。トラック一覧の項目の一覧と綴りの開始位置の判定は `application/editor/layout.ts` に `editorAreaLayout` と並べて置く。綴りの開始位置が変わった場合、ノードのラベルは現在の値で作り直す。
- `AppSnapshot.trackRows` は、トラックの列(`Project.tracks`)・トラックの表示の状態(`EditorSession.trackViews`)・編集対象が変わらない間は同じ参照を保つ。視点・ヘッド・ノートの変更では作り直さない。UIは行(`TrackRow`)ごとにmemoし、配置の変更や並べ替えの挿入先の変化では変わらない行を描き直さない。
- 表示用状態の間は、各領域の中身を動かした分だけ平行移動して描き、中身を作り直さない(U205)。runtimeは最初の `preview-layout` の時点の保存済みのlayoutと編集面の大きさを起点(`SceneInput.layoutAnchor`)として持ち、表示用状態を捨てるか確定するまで変えない。Sceneは、表示の配置から各領域の描画の原点を起点の配置の原点へ戻した平行移動(`geometry.contentOffsets`)と、その分だけ戻した矩形(`geometry.contentLayout`)を求め、各部分(ノード・辺・鍵・行・ノート・グリッド線・小節線・変化点・ベロシティの棒)を `contentLayout` から作った描画用の配置と軸で作る。編集ヘッド・再生ヘッド・変更のダイアログの対象の位置(`editHead`・`playHeadX`・`ruler.editorTarget`)とスクロールバーは表示の座標のままとし、UIは平行移動の外に描く。原点は、トネッツ図は中央(中央に寄せて描くため)、鍵盤は左端、ピアノロール・時間軸・ベロシティレーンはピアノロールの左端(横)とベロシティレーンの上端(ベロシティレーンの縦)とする。大きさは表示のものを使うので、広がった所の中身も作る。UIは各領域を表示の矩形で切り抜き、その中を `contentOffsets` だけ平行移動して描く。`geometry.layout`・`timeAxis`・`tonnetz` などの公開の配置と軸は表示のままで、入力と当たり判定とruntimeはこれを使う(表示用状態の間は入力を受けない)。起点がないときは平行移動が0で、`contentLayout` は `layout` と同じ参照である。
- Sceneは、前のフレームの部分の列(ノード・辺・鍵・行・ノート・グリッド線・小節線・変化点・ベロシティの棒)のうち値が等しい項目の参照を返し、すべて等しければ列の参照も返す。UIの項目ごとのmemoが働き、平行移動だけの領域と、縦の配置の変わらないベロシティレーンの境界で、変わらない項目を描き直さないためである。
- 部分を作る関数はそれぞれ読む値だけ(描画用の配置のうちその領域の矩形と軸など)を入力に持ち、memoは入力の各欄の参照で判定する。描画用の配置・軸と時間軸のレーンは、値の等しい部分の参照を前のフレームから引き継ぐ。大きさの変わらない領域の部分は作り直されず、値の比較は小さな配置の値だけに掛かる。項目の値の比較は、部分を作り直したときにだけ行う。
- 発光・再生中の印・輪郭は、元の項目ごとに変わる欄だけを比べて付け直し、同じなら前の装飾した項目を返す。再生中のフレームごとに全項目を作り直して深く比べると、表示中のノート数に比例して重くなるためである([plan 第10.3節](plan.md#section-10-3)の原則8)。
- ツールバー・閉じたダイアログ・通知は、使う値が変わったときだけ描き直す。snapshot全体を受け取らず、使う値だけを受け取る。
- UIは計測した編集面とトラック一覧の大きさを、大きさが変わったのと同じフレームの描画に反映する。ResizeObserverの通知の中で同期的に描き直し、編集面の大きさの `resize` を描画の確定(`useLayoutEffect`)から送る。トラック一覧の幅を変えた描画と、広がった編集面のSceneの描画が別のフレームになると、右端のスクロールバーやベロシティレーンのボタンが1フレームずれて見え、トラック一覧の境界線も一覧の端から遅れるためである。

<a id="section-8-7"></a>
### 8.7 マウス設定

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

許可の規則は、互いに独立した次の表の積として `application/config` の1つのファイルに置く。場所ごとに働く操作の種類、場所ごとに受ける入力の種類、操作の種類ごとに取りうる入力の種類(場所によらない)、場所ごとのパンの軸とズームの軸である。これにホイールのsourceとパンの軸の対応(`xy` は二軸のパン `both`・`tonnetz-both` だけ、ほかのsourceはそれ以外)を加える。問い合わせは、入力と操作の組(`PointerTriggerAction`)が働ける場所を返す `allowedPointerContexts` と、効果が働けるscopeを返す `allowedGestureScopes` の2つとし、割当の許可(`isAllowedPointerBinding` 等)もこれで判定する。割り当てられる操作と効果の一覧(`POINTER_OPERATIONS`、`GESTURE_EFFECTS`)も同じ場所に置き、UIはこの一覧と問い合わせで選択肢とセルの状態を決める。UIが許可を知るために偽の割当を作って判定に通すことはしない。割当の許可は設定の読込とパッチの適用で1回だけ確かめ、解決関数は確かめ済みの `MousePreferences` を受け取って割当を確かめ直さない。DOMから来る入力(場所、トリガー、修飾キー、キー、delta)は解決関数が確かめる。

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

`beats` は4分音符を1拍とするm/n拍で、分子・分母は1以上の安全な整数とする。約分せずに保存し、上限は設けない。長さはクリック時に `max(1, round(ppq × numerator / denominator))` tickとし、Durationとして不正なら既存の入力失敗の通知を使う。`from` は後者ほどspecに定めた記憶対象を追加する。パッチの `editing.clickLength` はunionの値全体を置き換え、拍数だけの部分パッチは持たない。読込時に不正な `clickLength` は既定値へ戻して通知する。開発中の形式は移行しない([第1.1節](spec.md#section-1-1))。組込み既定はグリッドとし、compositionは方式ごとの既定値(固定音価は1/4拍、記憶の対象は新規入力)も公開してUIへ注入する。

`PointerNavigationPreferences` はスクロール・パン・ホイールズーム・ドラッグズームそれぞれの軸別の感度と反転、時間・音高のズーム中心、自動スクロールの操作別ON/OFF・端の幅・最大速度、追従再開の `operation / stop / manual` を持つ。時間・音高・トネッツ横方向を使える操作だけに列挙し、存在しない軸の値を作らない。感度・自動スクロールの幅と速度は有限かつ正、反転はbooleanとする。幅は実際の領域の半分までで使い、狭い窓で両端の開始領域が重ならないようにする。設定の既定値・係数の上下限はcompositionに集める。

`AppConfig.mouse` と `ConfigPatch.mouse` を追加する。パッチは割当配列・補助割当配列をそれぞれ全置換し、editingとnavigationは指定した葉だけを更新する。空配列は明示的な割当解除であり、既定へ戻さない。キー・配色・一般設定の兄弟を保持し、同値な更新ではmouseの参照と保存回数を保つ。設定版は0のままとし、既存設定のmouse欠損は組込み既定で補完する。読込時の割当と補助割当は競合を相互に検証する1単位とし、不正ならこの2配列を既定へ戻して通知する。編集・視点の不正な葉はその葉だけを補完する。更新パッチは最終形を一括検証し、失敗なら有効値を変更しない。

編集面へ渡す端の幅と左端の有効・無効は `AppConfig.mouse.editing` を正本にし、Scene構築時に `SceneInput.noteEditing` として渡す。`ViewConfig` には端の幅を持たない。ベロシティの既定値も同様に、ポインタ入力時にmouseの指定値または記憶から決める。ポインタ用の利用者設定と二重に管理しないよう、`InteractionConfig` に既定のベロシティを持たない。外部MIDIのステップ入力は受信したベロシティを使う。閾値・ベロシティ先端の幅は現行の注入を続ける。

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

ブラウザのメニューは、テキスト入力(文字や数値を打つ `input`、`textarea`、編集可能な要素)の上で押した右クリックのほかは、アプリのどこでも出さない(U198。広く抑止してよいことは利用者が許可した)。contextmenuの来る時機が環境で違い、要素ごとの抑止では漏れるためである。Windowsでは右ボタンを離した後に来るので、離したときに開いたダイアログや、ドラッグで移った先の要素に届く。macOSとLinuxでは押した直後に来て、MacではCtrl+左クリックでも来る([MDN](https://developer.mozilla.org/en-US/docs/Mozilla/Add-ons/WebExtensions/API/browserSettings/contextMenuShowEvent)、[Pointer Events #581](https://github.com/w3c/pointerevents/issues/581))。ほかのボタンを押したまま右ボタンを押すと、pointerdownではなくpointermoveが来る。Mac機では確かめておらず、漏れる経路が残っているかは分からない。テキスト入力に届いたものでも、テキスト入力の外で右ボタンを押してから次にポインタを押すまでに来た最初のcontextmenuは、その押下に続くものとみなして出さない。右ボタンの押下は、右ボタンのpointerdownと、右ボタンが押されたことを示すpointermoveで捉える。抑止は `src/ui/browserContextMenuGuard.ts` の1か所でwindowに対して行い、要素ごとには抑止しない。Firefoxでは、Shift+右クリックと無効のボタンの上ではcontextmenuが来ずにメニューが出るので、抑止できない。

double-clickの解決には最初の押下時のmouse・修飾キー・点を使い、対象IDと文脈だけを最初のクリックから取って設定やキーは2回目のものを混ぜる方式にはしない。クリック列の途中でキーを離したり設定が更新されたりしても、その列のdouble-clickは開始時の割当で決まる。

時間軸の印の単クリックによるヘッド移動は解放時に実行する。既定の通常ドラッグはscrubを始めず、別のドラッグ割当へ進んだ場合にクリックだけのヘッド移動を残さない。通常の時間軸のscrubは既存どおり押下からプレビューし、取消で開始前のヘッドへ戻す。

場所「ループの端」(`loop-edge`)と操作「テンポ・拍子・調の編集」(`edit-timeline-point`)を持つ。ループの端で始めたループ範囲選択は、押した端の反対の端のtickを丸めずに固定し、動かす端だけをスナップする。ループの端でのクリックのヘッド移動は端のtickへ動かす。

時間軸の空白は、小節の行(`bar-row`、画面の語は「小節の行」)とレーンの空白(`timeline-lane`、「レーンの空白」)の2つの場所に分ける(U184)。同じ右クリックを、レーンでは変化点の追加、小節の行ではループの解除に使うためである。保存した開始割当に分ける前の場所 `time-axis` があれば、読込の検証で開始割当と補助割当を既定へ戻して通知する(未公開の間は移行しない。[spec 第1.1節](spec.md#section-1-1))。当たり判定の `timeline` は、`row` が `bars` なら `bar-row`、レーンなら `timeline-lane` に対応する。マウス割当の表の時間軸のまとまりは、レーンの空白・変化点・小節の行・ループの端の順に並べる(`POINTER_CONTEXTS` の定義順)。上の2つがレーン、下の2つが小節の行の場所である。

テンポ・拍子・調の編集はレーンの空白と変化点でだけ働く。変化点では押した変化点(左端の薄い値ではその変化点)を、レーンの空白では押した位置を時間軸のクリックのヘッド移動と同じスナップの規則(`snapPolicy('nearest')`)でtickにしたものを対象にし、`state.timelineEditor` に種類・tick・形(`edit` か `add`。開いた時点で対象のtickに同じ種類の変化点があれば `edit`)を置く。対象はヘッドと独立で、開いた後にヘッドが動いても変わらない。`edit` で開くと対象の変化点を選ぶ(下記)。開いた編集のダイアログは局所のUIなので、単クリックにこの操作を割り当てたときは、メニューと同じく同じ場所・ボタンの別のダブルクリック操作と併用しない(U104)。

**変化点の選択:** `EditorSession` に `timelineSelection: readonly TimelinePointRef[]`(`TimelinePointRef = Readonly<{ lane: TimelineLane; at: Tick }>`、レーンの定義順・tickの昇順で重複なし)を置く。ノートの `selection` とは独立で、両方が空でなくてよい(利用者の指示)。存在しない変化点と隠したレーン(第8.6節)の変化点を除いて並べ直すことは、`application/editor` の純粋な関数 `reconcileTimelineSelection(session, project, lanes)` 1つで行い、runtimeは1つの意図を処理し終えて公開する前に、入力が前の整合から変わったときだけ呼ぶ(第8.6節)。変化点の読み書き(位置の有効な値、値の書き込み、点の削除と移動、レーンごとのマップのコマンド)も同じ `application/editor/timeline-points.ts` に置き、レーンとProjectのマップの対応はそこにだけ書く。runtimeの `time-map.ts` は値の検証と通知と確定だけを持つ。`lanes` は表示中のレーン(`visibleTimelineLanes`)である。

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

既定の割当は、左クリックの編集ヘッドの移動をレーンの空白・小節の行・ループの端に、変化点の左クリックを選択の置換、Shift・Ctrl・Metaの左クリックを選択の反転に(ノートの本体・端の同じ割当に場所 `time-marker` を加える)、変化点の左ドラッグをノート・変化点の移動に(ノートの本体の割当に場所 `time-marker` を加える)、左ドラッグの編集ヘッドの移動をレーンの空白・小節の行に、Ctrl・Metaの左ドラッグの時間範囲選択と右ドラッグのループ範囲選択を4つの場所すべてに、右クリックのテンポ・拍子・調の編集をレーンの空白・変化点に、右クリックのループ解除を小節の行・ループの端に置く。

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

入力欄の規則は次のとおりとする。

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

**競合(利用者のフィードバック):** 競合は、候補と競合する既存の割当(競合先)ごとに1行で示す。修飾状態ごとに行を分けず、「Ctrl+Shift+Metaを押したとき」のような状態を書かない。利用者が競合を見て決めるのは、変更をやめるか競合先を外すかであり、それには何と(操作と入力)どこで(場所)競合するかが分かれば足りるためである。修飾状態ごとに行を分けると、1つの競合先でも修飾キーを足した組合せの数(8通り)×場所の数だけ並ぶ。競合がないときは競合の欄を出さず、「競合はありません。」とも書かない。

競合の欄は場所の表の下に見出しを付けずに置き、警告の色の「次の割当と競合します。このまま確定すると、競合先の割当が解除されます。」に続けて、競合先を行頭に印を付けた箇条で1件ずつ示す。導入の文は、確定したときに何が起きるかを述べる(利用者の指摘)。各項は、一覧の行と同じ「操作名の入力」に競合する場所を括弧で続けた1つの句とし、「メニューの右クリック（ピアノロールの空白）」のように書く(U152)。操作名・入力・場所を列に分けて離さない。列に分けると1件の競合が3件に見え、項と項の間より列の間が広いと縦の列のほうがまとまって見えるためである。項の下には小さな文字で、次を1文ずつ添える。入力が違うのに競合する項では理由を書く。クリックとダブルクリックの併用では、重なる組合せのうちキーの最も少ないもので「Ctrl+右クリックで「メニュー」が働くので、ダブルクリックと併用できません。」のように書く。ホイールの向きの違う割当では「斜めに回すと両方が働きます。」と書く。競合先を外すとその操作の割当が一覧からなくなる項では「この操作の割当がなくなります。」と書く。外すと割当が丸ごと消えるかどうかは書かない。外す場所は括弧で分かり、判断に要るのはその操作が働き続けるかどうかだからである。

場所の表の変更後の行では、候補が競合する場所のセルを警告の色にする。入力を変える・場所を外すと両方を残せることは、文で案内しない。自明な内容で、意味のある文を埋もれさせていたためである(利用者の指摘)。

競合の欄は、余白の近さで意味のまとまりを示す。欄の上は場所の表との間に節の間と同じ程度(16〜20px)を空け、欄の中は詰める。導入の文と箇条の間は2px程度、項と項の間は4px程度とし、項の中の句と添える文の間は空けない。候補との競合と既存の割当どうしの競合の間、箇条とチェックボックスの間は6〜8px程度とする。欄も項も枠で囲まない。文字は導入の文と箇条を13px、添える文を12pxとする。

子モーダルは画面の上から一定の位置に置き、中央に寄せない(U151)。競合の欄が現れて子モーダルが伸びても、入力欄や表が動かないようにするためである。入力欄で右ボタンを押してから離すまでに入力欄が動いたり、ポインタが欄の外へ出たりしても、その押下に続くブラウザのメニューは出さない(利用者の指摘)。

競合があるときは、確定ボタンを「競合先を外して追加」「競合先を外して変更」とし、押すと競合先から競合する場所を外し、候補と1パッチで適用する。外す場所は競合先ごとにまとめ、場所がなくなる割当は削除する。競合先をチェックボックスで選ばせない。候補をそのまま確定するには競合先をすべて外すしかなく、選ぶ余地がないためである。競合先を外した結果、その陰にあった割当が新たに候補と競合するとき(クリックの割当を外すと、キーの少ないクリックの割当がダブルクリックと重なる等)は、それも競合先に含めて確定の前の一覧に出す。「キャンセル」は変更をやめ、有効値を変えない。競合を残したまま登録する選択肢は置かない(U150)。

候補と関わらない競合、つまり編集で元の場所や入力を外したことや割当の削除によって、既存の割当どうしが競合する場合は、関わる割当の組ごとに1項で「矩形選択の右ドラッグと、メニューの右クリック（ピアノロールの空白）」のように示し、理由は上と同じ規則で添える。導入の文は警告の色にする。どちらを外すかは利用者が決めるので、関わる割当ごとに「…から…を外す」「…を削除する」のチェックボックスを置き、競合が残る間は確定できない(U148)。補助割当の子モーダルで開始割当どうしの競合が生じるときは、その行だけを示して確定できなくする。

操作中の補助割当も同じ構成とし、scopeで絞り込まず、scopeを列とする表にする。効果の使えるscopeは、複製・軸がノートの移動、一時スナップがノートの入力・移動・リサイズ、選択が矩形選択・時間範囲選択に分かれ、2つの組にまたがる割当は作れない。そこで表をノートの操作(入力・移動・リサイズの3列)と範囲選択(矩形選択・時間範囲選択の2列)の2つに分ける。各表は効果ごとにまとめ、その下にキーを1行ずつ並べる。「効果を追加」は節に1つとし、効果、キー、scopeの順に選ぶ。キーは開始割当と同じ入力欄の部品でキーだけを取り、マウスの操作は取らない。効果の行の「追加」「編集」は効果を固定する。セルの3つの状態、scopeの欄、編集、競合の表示と解消、統合、狭い窓の表示は、開始割当の場所と同じ規則とする。競合の欄では、項を「複製のCtrl（ノートの移動）」のように効果のキーと機能する操作で示し、「この操作の割当がなくなります。」を「この効果の割当がなくなります。」にする。操作中の取消の一覧の行のボタンは、表の行のボタンと同じ大きさにする。文字と余白は[第8.3節](#section-8-3)の操作設定のダイアログの規則による。

**編集動作・視点操作のページ:** 設定を1列に並べ、各行の左に項目名、右に操作部品を置く。項目名の列と部品の列は節をまたいで揃え、窓が狭いときだけ項目名を部品の上へ置く。説明は部品の下へ小さく添える。親の値によって現れる子の設定は、親の行のすぐ下に項目名を1段字下げして置き、親子の間隔を兄弟の間隔より狭くする。親と子は1つのまとまりとして、次の兄弟との間に通常の間隔を取る。設定・まとまり・説明図を枠で囲まず、節は見出しと余白で区切る。チェックボックス1つや選択肢1つのために広い領域を割かない。

子の設定は、クリックの長さの固定音価(m/n拍の2つの整数欄)と記憶した長さの「長さを覚える操作」、新規入力のベロシティの値(指定値の方式では「値」、記憶の方式では「記憶がないときの値」)である。クリックの長さの方式を切り替えたときは、アプリの起動中にその方式で最後に使った子の値を戻し、なければcompositionの方式別の既定値を使う。この値はUIの一時状態で保存しない。

節の見出しと項目名は対象を特定できる語にする。編集動作の節は「ノートの入力」「選択」「ノート・変化点の移動」「ノートのリサイズ」「ノートの重なり」「編集ヘッド」とする。「ノート・変化点の移動」の移動のスナップの項目は「移動のスナップ」とし、選択肢を「グリッド線からのずれを保つ」「掴んだノートの開始か変化点をグリッド線に合わせる」とする。「編集ヘッド」の節には「既にあるノートや変化点を編集した後の編集ヘッド」の1項目を置き、選択肢を「編集した位置へ動かす」「編集した位置に最も近いグリッド線へ動かす」「動かさない」とし、その下に「ノートの移動・リサイズ・キーボードでの編集と、変化点の値の変更・移動に働きます。編集した位置は、「入力後の編集ヘッド」に従って編集した範囲の始点か終点です。グリッド線へは、スナップがONのときだけ寄せます。」と添える。自動スクロールの対象と補助割当のscopeも「ノートの入力」「ノートの直接入力」「ノート・変化点の移動」「ノートのリサイズ」のように書く。

視点操作の感度と反転は、行をホイールのパン・ドラッグのパン・ホイールのズーム・ドラッグのズーム、列を時間・音高・トネッツ横とする1つの表にし、各セルへ感度の数値と「反転」を置く。存在しない軸のセルは空にする。表の行見出しは項目名の列と同じ幅にし、数値欄をほかの行の部品の左端に揃える。自動スクロールの節は、対象の5つのチェックボックスを横に並べた「対象」の行と、端の幅・最大速度の行で構成する。項目名を部品の上へ置くのは、2列が入らない窓幅560px以下だけとする。

既定値への復帰は、選択肢が多いか組合せで既定が分からなくなるものにだけ置く。数値欄(固定音価、ベロシティの値、端の当たり幅)、感度と反転の表、自動スクロールの節、開始割当の全体(操作中の取消を含む)、補助割当の全体に置き、select単体とチェックボックス単体には置かない。場所単位・scope単位の復帰は置かない。開始割当の全体と補助割当の全体の復帰は、既定に戻す確認の子モーダル([第8.3節](#section-8-3))を出す。本文は「場所と操作中の取消を含む、すべての開始割当を既定に戻します。キー割当・補助割当・編集動作・視点操作は変わりません。」「すべての補助割当を既定に戻します。キー割当・開始割当・編集動作・視点操作は変わりません。」とする。ダイアログ全体の復帰は第8.3節による。

**説明図:** 選択の判定と重なりの補正の図は、実際の描画と同じ色で描く。ノートは現在の配色と編集対象トラックの色から公開の `resolveNoteStyle` で求めた通常の色、選択または編集中のノートは同じ関数の選択時の色と輪郭で描き、範囲の矩形はピアノロールの矩形選択と同じ色にする。音高はC、ベロシティは新規入力の値を代表に使う。テーマの強調色でノートを塗らない。図は選んでいる方式の1つだけを、部品の横か下に1行程度の高さで出す。選択の判定は、矩形に収まるノート、矩形の両側へはみ出すノート、矩形の中から始まり右へはみ出すノートに矩形を重ね、選ばれるノートを選択時の色で示す。3方式で選ばれるノートの組がそれぞれ異なる。重なりの補正は、編集したノートを後ろから重ねた例と前から重ねた例を、それぞれ補正前→補正後の小さな図で示す。既存ノートを通常の色、編集したノートを選択時の色とし、置換で消えた既存ノートは描かない。区間の数値は図に書かない。複数ノートの反転は選択肢として表示しない。

**確定:** 割当の追加・編集は子モーダルの「追加」「変更」で確定し、取消では有効値を変えない。「統合」は押したときに確定する。ほかのselect・checkboxは変更時、数値は読めた時点で確定する(第8.3節の `NumericField`)。確定した変更は即時反映・保存し、ダイアログを閉じても戻さない。保存中も同じ現在のAppConfigを使い、兄弟設定の更新を失わない。

既定値の保証は通常の操作だけでなく、追加の修飾キー、CtrlとMeta、右クリックと右ドラッグ、斜めホイール、複数選択の開始時のShift/Ctrlを含める。UIの操作説明は選択肢の意味と適用範囲に限り、DTO・処理層・保存キュー等を表示しない。

<a id="section-13"></a>
## 13. 発音とMIDI機器の入出力

内蔵音源のエンベロープと多声の試聴、録音、外部MIDI出力は実装済みである。利用者から見える動作は[spec 第3.19節](spec.md#section-3-19)・[第3.20節](spec.md#section-3-20)に置く。

<a id="section-13-1"></a>
### 13.1 時計と発音の経路

時間の正本は今と同じく音声のクロック(`AudioContext.currentTime`、[第7.7節](contracts.md#section-7-7))とする。発音先にMIDI機器を選んでいる間も、時計とメトロノームのためにAudioContextを動かす。

**非表示のページでの先読み:** 窓の失焦とページの非表示では再生と録音を続ける(DAWを前面にして使うため。spec 第3.20節)。Chromeは非表示のページの主スレッドのタイマーを1秒に1回、非表示が5分を超えると約1分に1回まで間引き、音を出していないページ(MIDI機器だけへ送る間)はこの間引きから外れない。そこで `TimerPort` の `every`・`after` は、ブラウザのadapterでWeb Workerの中のタイマーで動かし、時刻になったら主スレッドへ知らせる。Workerのタイマーは非表示の間も間引かれない(最小化したChromeで25 msの間隔を保つことを実測した)。Workerを作れない環境では主スレッドのタイマーへ戻る。`onFrame` は描画のためのものなので、非表示の間は止まってよい。

**発音の計画と発音先:** transportは発音先によらない発音の計画を作る。ノートのvoice(`NoteVoicePlan`)は `VoicePlan`(voice ID、周波数、ベロシティ、開始と終了の音声時刻)にトラックIDと音高(`PythagoreanMonzo`)を足したもので、メトロノームのvoiceは `VoicePlan` のままである。発音先は内蔵音源(`AudioPort`)とMIDI機器(runtimeの部品が `MidiOutputPort` へ送る)で、runtimeの再生・試聴・ステップ入力・録音のモニタは、今の発音先へ同じ計画を渡す。予約・取消・再生中の編集の差分(`staleVoiceCuts`)の規則は発音先によらない。MIDIのメッセージへの変換(音高からノート番号、チャンネル、保持イベント)はapplicationの純粋な関数(`voiceMidiNote`・`passthroughMessages`・`silenceMessages`)で行い、ノート番号を使う `transport/midi-output.ts` を第4.5節のMIDIの境界に置く。portは正規化したメッセージを送るだけにする。

**時刻の対応:** MIDI機器の時刻(Web MIDIでは `performance.now()` と同じ時計)と音声時刻の対応は、MIDI機器のportが求めて変換する(U233)。対応の組は時計のport(`AudioClockPort.sampleClock()`)が呼ぶたびに新しく取る。Web Audioの実装は `AudioContext.getOutputTimestamp()` の組(いま聞こえている音声時刻と、その時刻の `performance.now()`)を使い、取れない間(出力の開始前、未対応)は `currentTime` と `performance.now()` の組で代える。MIDI入力のportは受信時刻を音声時刻(`receivedAt`)に直して渡し、「今」も同じ対応で返す(`audioNow()`)。application・runtimeは音声時刻だけを扱う。2つの時計はずれるので、対応は使うたびに新しい組から求める。

MIDI出力のportは逆向きに、送る音声時刻を機器の時刻へ直して送る。直した時刻が今より前なら、時刻を付けずにすぐ送る。

**遅延の補正:** 出力の遅延の補正(MIDI機器の音を内蔵音源の時刻にそろえるため、送る時刻を早めるミリ秒)と、録音の遅延の補正(受信時刻から引くミリ秒)を、アプリ設定の `sound` に持つ(U223)。範囲は0〜1000 msの整数で、既定は0(U237)。

<a id="section-13-2"></a>
### 13.2 内蔵音源のエンベロープと多声の試聴

主スレッドの音声時計が音声の描画より遅れる場合にも開始・取消の起点が過去にならないよう、予約に安全幅を持たせる。エンベロープは直線とし、voiceごとの音量を抑えて和音の余裕を取る(U226)。

**規則:**

- 予約と取消の時刻を、音声時刻の現在に安全幅(既定10 ms程度、`AudioConfig`)を足した時刻より前にしない(U213)。
- 開始は値0から立ち上げ、終了と取消はその時点の値から0へ下げる。立ち上がりと減衰の時間は `AudioConfig.minEnvelopeSeconds` を下回らない。下げ終えてからオシレータを止める。取消では `cancelAndHoldAtTime` の利用可否によらず、保存した直線を取消時刻まで保つ明示的な終点を置いてから減衰を予約する。保持区間では取消APIだけでは減衰の始点が残らないためである。過去や現在時刻へ新しい音量を設定し直さない。
- 同じvoiceへの取消が重なれば、早いほうだけを使う(今と同じ)。
- 1 voiceの最大のゲインを同時に鳴る数の想定から下げ、出口のコンプレッサを急に効かない設定のリミッタに置き換える。値は `AudioConfig` に置く。

**多声の試聴:** 試聴の要求(`AuditionRequest`)は鍵のキーで識別し、ステップ入力で押している鍵をすべて鳴らす。同音の別チャンネルの鍵も区別し、離した鍵だけを止める。ポインタの入力・移動の試聴は1音とする。各試聴voiceは独立のRunで、再生の予約と干渉しない。非同期の初期化はvoiceごとに無効化し、開始の安全幅を含む実際の開始予定から試聴の最短・最長の長さを数える。録音のモニタ(P7)もこの要求を使う。

<a id="section-13-3"></a>
### 13.3 外部MIDI出力

**port:** `MidiOutputPort` は入力の `MidiInputPort`([第7.11節](contracts.md#section-7-11))と同じ形で、出力機器の一覧、接続、時刻つきの送信(`send`)、切断の通知、切断を持つ。送るのは正規化したメッセージ(ノートオン・オフ、コントロールチェンジ、プログラムチェンジ、ピッチベンド)で、生のバイトと範囲外のメッセージの破棄はadapterに閉じる。Web MIDIの実装は、許可の要求・接続の取消・切断の監視の処理を入力と共有する。非対応と許可の拒否はファイル編集を妨げず、起動しただけで許可を求めない。

**機器の管理:** runtimeの部品(`midi-output.ts`)が出力機器の一覧と接続を持つ。接続したら機器の名前を設定(`sound.outputDeviceName`)に覚え、利用者の切断で忘れ、機器の喪失では覚えたままにする。次に「機器を接続」のメニューか「音とMIDI機器」のダイアログを開いて一覧を更新したとき(どちらも開くたびに `refresh-midi-devices` を送る、U278)、接続していなくて同じ名前の機器があれば接続する(U242)。起動時には列挙しない(許可を求めることになるため)。ダイアログの機器の選択はメニューと同じ intent(`connect-midi-device`・`connect-midi-output` と切断)を送り、runtimeに別の経路を作らない。

**変換:** 音高はトラックの `midiChannel` のノート番号にし(`voiceMidiNote`)、全ステップに届く12平均律でなければ送らない(非12平均律は未実装、P11)。打楽器トラックは計画に入れ、内蔵音源では鳴らさず、MIDI機器では鳴らす(`audibleTrackIds` の発音先の引数、U221)。

**保持イベント:** トラックの保持イベント(`Track.passthrough`)のうちコントロールチェンジ・プログラムチェンジ・ピッチベンドを、元のtickの音声時刻で、トラックの今の `midiChannel` で送る(U239)。同じ時刻のイベントはトラックの順に、トラックの中では元の並び(ファイルの順)で送る。再生の開始の区間とループの始端から始まる区間では、その位置より前の保持イベントを、チャンネルの状態を同じにする短い列に縮めて(追いかけ)、区間の開始の時刻で、区間のイベントより先に送る。追いかけはチャンネルごとに作り、同じチャンネルの複数のトラックの保持イベントは、tickの順(同じtickではトラックの順)にまとめてから縮める。SysExとメタイベントは送らない(U220)。保持イベントは先へ進む区間(開始の区間と先読みの区間)でだけ送り、再生中の編集で計画済みの区間を作り直すときには送り直さない(SoundFontは第13.6節)。

縮める規則は `core/midi` の `compactMidiControls` に置き、SoundFontの音源の当て直し(第13.6節)と共有する(U280)。同じ順に当てると元の列を全部当てたのと同じ状態になるように、次のとおりにする。

- 種類(CCの番号、プログラムチェンジ、ピッチベンド、RPN・NRPNのパラメータ)ごとに最後の値だけを残し、最後に設定した順に並べる。Reset All Controllers(CC121)より前に設定したきりの値はCC121の前に、後に設定した値は後に並ぶので、リセットの効果も保つ。
- プログラムチェンジはその時点のバンクを読むので、それまでに届いたバンクセレクト(CC0・CC32)を直前に付ける。届いていないバンクは送らない(機器の側で選んでいたバンクを変えない)。
- RPN・NRPNのデータエントリ(CC6・CC38)は、パラメータごとに「選択(CC101・CC100、またはCC99・CC98)とデータ」の組で残す。選択がない(127・127)ときのデータは効かないので残さない。SF2のNRPN(CC99=120)は、CC98の100・101・102と0〜99を累積して生成子を選ぶので、累積が最後に0へ戻ってからのCC98の列ごと残す。

**送り先の部品:** runtimeのMIDIの送り先は、内蔵音源と同じvoiceの予約・取消の形(`schedule`・`cancelVoices`・`cancelRun`)を持つ。Web MIDIは送った予約を取り消せない(`MIDIOutput.clear()` は実装のないブラウザがある)ので、次の規則で鳴り続ける音を残さない。

- ノートオンは予約のときに開始の時刻で送る。同じRun・voice IDの再送は無視する。ノートオフは予定として持ち、時刻が「今+MIDIの先読みの幅(`AudioConfig.midiScheduleAheadSeconds`、既定50 ms)」に入ったら送る。予定がある間だけタイマーを動かす。
- 同じチャンネル・ノート番号で、ノートオフをまだ送っていない前のvoiceがあれば、そのノートオフを新しいノートオンの時刻へ早める(MIDIは同じ音を重ねられないので、前の音のノートオフが新しい音を切らないようにする、U240)。
- 取消は、切る時刻へノートオフの予定を早める。送った後なら、その時刻のノートオフを足して送る。開始前に切ったvoiceは、開始の時刻のノートオフを送って記録を消すので、内蔵音源と同じく同じIDで予約し直せる(再生中の編集とミュートの解除)。
- ノートオフを送り、その時刻を過ぎたvoiceは記録から消す。タイマーは記録がある間だけ動かす。
- 停止、発音先の変更、出力機器の切断と接続し直しでは、鳴らしている音のノートオフと、全チャンネルのAll Notes Off(CC123)とペダルオフ(CC64=0)を送る(`silenceMessages`)。出力機器に接続できたときも、その機器へ同じメッセージを送って初期化する。
- 送る時刻はすべて出力の遅延の補正だけ早める。再生の先読みの幅は、MIDI機器のときは `midiScheduleAheadSeconds` に遅延の補正を足した長さにする。

**発音先:** 設定(`sound.output`)がMIDI機器で出力機器に接続していればMIDI機器、SoundFontで音源がreadyならSoundFont、それ以外は内蔵音源とする(spec 第3.20節)。選択中の発音先だけでノートを鳴らし、メトロノームは常に内蔵音源で鳴らす(U219)。試聴のトラックは、ポインタの試聴では編集対象トラック、ステップ入力と録音のモニタでは要求のトラック(`AuditionRequest` の `start-voice` の `trackId`)で、そのチャンネルで送る。再生中に今の発音先(別のMIDI機器へ接続し直したときを含む)が変わったら、前の発音先のvoiceを今の時刻で切り(MIDIなら上の無音のメッセージ)、計画済みの区間を今の時刻へ戻して、次の先読みから新しい発音先で予約する。すでに鳴り始めていた音は新しい発音先では鳴らさない(U241)。新しい発音先がMIDI機器なら、その時点の再生位置より前の保持イベントの最後の値(`passthroughChase`)を先に送り、続く区間の保持イベントも送る。

<a id="section-13-4"></a>
### 13.4 リアルタイム録音

録音はruntimeの部品(`recording.ts`)が持ち、受信の解釈はapplicationの純粋な遷移(`reduceRecording`・`finishRecording`・`recordingPreviews`)にする。ステップ入力(`reduceStepInput`)と同じく、生のMIDIのバイトをapplicationへ渡さない。遷移はMIDI機器の入力の境界で、`core/midi` を使う(第4.5節)。

- **状態:** 行き先のトラック、録音を始めた時点の音楽空間と代表射影、押している鍵(ノート番号ごとの音高・ベロシティ・開始tick・ループの周)、録音で加えたノートのID、履歴の基準(録音を始めた時点の `EditorState`)を持つ。
- **時刻:** 受信時刻(第13.1節の対応で音声時刻にした値)から録音の遅延の補正を引き、`playbackPosition`(小数のtickと、張り直しをまたいで通し番号で数えるループの周)を求め、tickを整数へ丸める。スナップしない。
- **ノート:** ノートオンで押した鍵を記録し、作成中のノートとして半発光で示す。ノートオフで長さ(最低1 tick)を決め、IDを与えて、ほかの入力と同じ確定の経路(重なりの補正を含む)で加える。選択と編集ヘッドを変えない確定なので、ジェスチャ中でも加える。
- **ループ:** 鍵を離したときに、押した周と離した周が違えば、終端までのノート、間の周の全体のノート、始端から離した位置までのノートに分けて加える(U216・U235)。境目の時点では加えないので、遅れて届いたノートオフで確定済みのノートを直す必要がない。
- **再生:** 停止中に始めた録音は、曲末で止まらない方式(`'manual'`)で再生する。再生中に始めた録音(パンチイン)は、再生を `continuePastSongEnd` で同じ方式に変える。曲末で止まらないので、空の曲や曲末の先へも録れる(U232)。
- **履歴:** 録音の終了で、残っている録音したノートを選び、`collapseEditsSince(現在, 基準)` で録音の開始から終了までの履歴の項目を1件に畳む(U234)。録音中はUndo・Redoを受け付けない。
- **終了:** 録音のボタン、再生の停止(停止の直前の再生の状態で押したままの鍵を閉じる。Projectの置き換えも停止を通る)、入力機器の切断と接続先の変更、録音先のトラックの削除(U236)で終える。押したままの鍵は、入力portの `audioNow()` の位置で閉じる。
- **モニタ:** 受信したノートを試聴(キー `record:<ノート番号>` の多声の試聴、第13.2節)として発音先へ送る。
- **ステップ入力:** 録音中は、受信したノートをステップ入力に使わない。

<a id="section-13-5"></a>
### 13.5 DAWとの接続とスタンドアローン(P10は未実装)

DAWとの接続は、このアプリをMIDIのシーケンサとして使い、DAWの音源で鳴らす形を指す(U222)。ブラウザでは、出力先に仮想MIDIポート(WindowsのloopMIDI等、macOSのIAC Driver)を選ぶとDAWのVSTやSoundFont音源へ送れる。

MIDI入出力のportは、Web MIDIの型を公開型に出さない形(機器の一覧、接続、時刻つきの送受信、時刻の対応、切断の通知、切断)である。出力機器を名前で覚え、発音先と遅延の補正をアプリ設定(`sound`)に持つ。発音の計画と発音先を分け、runtimeは内蔵音源とMIDI機器を同じvoiceの予約・取消の形で扱う。

**スタンドアローン(P10、未実装):** WebのUIとコアを共有し、ファイル・CLI・MIDI入出力はネイティブ側に置く。ネイティブのMIDI入出力は同じportを実装して接続する。ファイルを指定した起動と保存により、DAWから外部エディタとして利用する。

DAWの音源へのMIDI送信と、DAWの再生・テンポ・位置への同期は独立した機能とする。音声のホスト同期、DAW内部の埋込UI、このアプリ自身のVST/AU化とVSTのホスト機能、プラグインブリッジは対象外である。

<a id="section-13-6"></a>
### 13.6 ブラウザ版のSoundFont音源

SoundFontの発音はWeb Audioの経路に置く。音源には[spessasynth_core](https://github.com/spessasus/spessasynth_core) 4.4.12(Apache-2.0)の合成エンジンを使い、AudioWorkletの中に自前の予約の列を置いて、時刻付きの発音・保持イベント・取消を処理する(U269)。ライブラリの型はadapterの外へ出さない。Workletは内蔵音源と同じ `AudioContext` で動き、内蔵音源のマスターの音量とリミッターを通して出力する。時計の正本は引き続き `AudioContext.currentTime` である。利用者から見える範囲は[spec 第3.20節](spec.md#section-3-20)に置く。

- 既存のtransportによる発音計画、音声時計、再生と試聴の予約・取消を使う。音源ライブラリの再生器(シーケンサ)を別の時間の正本にしない。メトロノームは常に内蔵音源で鳴らす。
- SoundFontの発音経路は、トラックのチャンネル、音色・CC・ピッチベンドの保持イベントと打楽器の情報を受け取る。`createSoundFontPort` は `AudioContext` と出力先を非同期に返す関数(Web Audioのportの `prepareOutput`)を受け取り、読込の時間切れの長さは `composition/defaults.ts` から渡す。
- 音楽データの座標と周波数を正本とする。音源がMIDIノート番号を要求するので、周波数を最も近いノート番号とセント単位の微調整(チャンネルのファインチューン)へ直し、音程の残差を保つ。変換は音源との境界に閉じる。丸めたノート番号が0〜127を外れるvoiceがあると、その予約全体が `ScheduleFailed` で失敗し、再生は通知を出して止まる(U273)。非12平均律での変換の精度はP11で確かめる。
- 発音先は「内蔵音源」「SoundFont」「MIDI機器」の3つとする(U219)。SoundFontを読み込んでいなければ内蔵音源で鳴らす。読込中と読込の失敗では、前に読み込んだ音源があればそれを使い続け、なければ内蔵音源で鳴らす。
- SoundFontは利用者がローカルのファイルを選んで読み込む。同梱せず、ファイルの中身も保存しない。設定には発音先とファイル名だけを保存し、起動のたびにファイルを選び直してもらう(U271)。
- 読込は今の音源を保ったまま別のWorkletで行い、成功してから切り替える。失敗では音源・設定・Projectを変えず、エラーを表示する。状態は `empty`・`loading`・`ready` の3つとし、エラーの文を別に持つ。
- `SoundFontVoicePlan` は、周波数・ベロシティ・音声時刻にチャンネルと打楽器の印を加える。保持イベントは時刻付きのMIDIメッセージで送り、音色(バンクとプログラム)、音量・パン・エクスプレッション・サステイン・モジュレーション等のCC、ピッチベンドを扱う。ノートオンとオフはvoiceの予約で扱い、保持イベントとしては送らない。停止中の試聴では、`passthroughChaseAt` で編集ヘッドの位置(同じtickを含む)までの最後の値を先に送る(U276)。
- ペダル中の音も1音ずつ取り消せるよう、音源の中でvoiceごとに仮想チャンネルを割り当てる(U270)。Workletは元のチャンネルごとに、届いた保持イベントを第13.3節の規則(`compactMidiControls`)で縮めた記録を持ち、記録が前に縮めた長さの2倍を超えたら縮め直す(記録の長さを保持イベントの種類の数に比例する長さに抑え、縮める手間をメッセージあたり一定にする)。voiceの開始でその記録を仮想チャンネルへ当て直し、発音中の仮想チャンネルには届いた保持イベントをそのまま当てる。元のチャンネル自体には当てない(voiceを鳴らさないため)。仮想チャンネルは元のMIDIチャンネルごとに分けて再利用し、元のチャンネルの異なるvoiceの間で音量やパンの状態を持ち越さない。
- SoundFontは予約済みの保持イベントを取り消せるので、再生中のミュート・ソロの変更と編集では、今の時刻から先の保持イベントを取り消し(`cancelControls`)、今の位置の追いかけと計画済みの区間の保持イベントを送り直す。送った保持イベントを取り消せないMIDI機器では行わない。
- 予約の列は、同じ時刻のイベントを停止・取消、保持イベント、ノートオフ、ノートオンの順に処理し、同じ種類の中では登録順を保つ。先に予約したノートオンと同じ時刻に後から届いたプログラムチェンジも、最初の発音に効く。
- 打楽器の排他グループ(exclusive class。オープンのハイハットをクローズで止める等)は同じ仮想チャンネルの中でしか効かないので、voiceごとにチャンネルを分けると同じグループの前の音を止めない(U270)。
- リバーブとコーラスは全voiceで共有する効果で、1つのvoiceを取り消しても残響だけを消せず、消すとほかのvoiceも切れる。そのため効果を無効(`effectsEnabled: false`)にし、CC91・CC93等は効かない(U272)。SF2のサンプル・エンベロープ・フィルタと、通常の音色とチャンネルの制御はそのまま使う。