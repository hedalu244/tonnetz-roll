# Tonnetz Roll 設計・実装計画

作成日: 2026-10-31。更新日: 2026-11-01。状態: PoC完了、次の段階はP1(第10節)。エージェントが未合意のまま採っている判断は第11節に一覧する。

## 1. 目的と設計の前提

トネッツ図から、編集ヘッドを起点としたノートを入力し、ピアノロールを間接的に編集できるMIDIエディタを作る。**MIDIシーケンサとしての編集機能と、既存曲の分析ツールとしての視覚化を両立する**。

PoCは完了した。間接編集のUXと、既存曲のMIDIを読み込んだ分析表示の両方が、アプリケーションの骨格として成立することを利用者が確認した。表示スタイルとジェスチャには細かい修正の余地があるが、骨格は維持する。維持する性質は第3.5節、完成した範囲と今後の作業は第10節に書く。UXの数値評価は行わず、設計変更の要否と変更箇所は利用者のフィードバックに基づいて決める。

参照資料:

- [concept.md](concept.md): 要件の正本。変更しない。
- [image.png](image.png): 左からトネッツ図、鍵盤、ピアノロールを配置し、音高方向を共有するモック。装飾・配色・寸法をそのまま固定する指示とは解釈しない。
- [tonality.md](tonality.md): 同調性による代表元選択を検討した記録。この方式は不採用とし、現在の方針は第4.4節の表示X座標による選択とする。
- `C:/Users/taka7/Documents/GitHub/harmonic-matrix`: 音律・整数座標・平面変換の参考実装。参照時HEADは `2a890105ed057b74dba23d889b98610410f85f88`。特に `src/monzo.ts`、`src/matrix.ts`、`src/renderer.ts`、`src/gui.ts` を確認した。本リポジトリの実行時依存にはしない。

設計の優先順位は次のとおり。

1. 間接入力の対応関係が理解でき、入力したい位置・長さに迷わず置けること。
2. 既存曲の和音や音の移動を視覚的に追えること。
3. 音楽データと編集結果を、描画・入力デバイス・音声処理から独立してテストできること。
4. 座標の情報を失わず、音律・表示・設定の変更に耐えること。
5. 利用者のフィードバックを受けて、操作仕様や表示を小さく差し替えられること。
6. マスター保存・読込、MIDI書き出し、通常の編集機能、デスクトップ対応を増やすこと。

公開APIと外部から観測できる振る舞いを決め、モジュール内部のデータ構造・探索手法・キャッシュ・クラス分割までは固定しない。後述の契約も、該当フェーズに到達したモジュールから実装する。将来用の空実装を最初に並べない。

## 2. 技術選定

| 領域 | 採用 | 理由と適用範囲 |
| --- | --- | --- |
| 実行環境 | デスクトップブラウザを先行。基準環境はWindows上のChromium系ブラウザ | 配布・試行の手間を減らす。バックエンド、ログイン、クラウド同期は初期対象外 |
| 言語 | TypeScript、`strict`、`noUncheckedIndexedAccess`、`exactOptionalPropertyTypes` | 単位と境界を型で分ける。[公式設定資料](https://www.typescriptlang.org/tsconfig/) |
| UI | React + Vite。通常のHTML/CSSとSVG | 設定・ツールバーはHTML、3つの編集領域はSVG。ピュアな描画と副作用を分離しやすい。[Reactの純粋性](https://react.dev/learn/keeping-components-pure)、[Vite](https://vite.dev/guide/) |
| 状態管理 | React外の小さなストア + 純粋な状態遷移。Reactとは `useSyncExternalStore` で接続 | ドメインをフックやグローバル変数に閉じ込めない。初期はRedux、Immer等を導入しない |
| 描画 | まずSVG。表示範囲だけを描画 | 座標・ノード・プレビューの対応を調整しやすい。実測で不足する場合にCanvasへ差し替える。描画エンジンはドメインに露出させない |
| 入力 | Pointer Events + pointer capture、意味ベースのキーボードコマンド | 領域をまたぐドラッグとキャンセルを統一する。[Pointer Events仕様](https://www.w3.org/TR/pointerevents3/) |
| 音声 | Web Audio APIの簡単な多声音源 | 当面は音高・和音・長さが確認できればよい。音源ライブラリ、サンプル配信、AudioWorkletは必要になってから採用。[仕様](https://www.w3.org/TR/webaudio/) |
| マスターファイル | バージョン付きJSON、Zodによる境界検証 | 座標・音律・プロジェクト情報を保存し、MIDIを正本にしない。ZodはI/O・設定境界に限定。[公式資料](https://zod.dev/) |
| MIDIファイル | `midi-file` をアダプタ内で使用 | SMFのパース・バイト列生成を任せ、音楽的解釈・対応範囲・損失の扱いは自分たちの契約とする。[公開API](https://github.com/carter-thaxton/midi-file) |
| MIDIデバイス | 後続フェーズでWeb MIDI API | ファイル入出力とは独立。利用可否・接続許可を実行時に確認する。[仕様](https://www.w3.org/TR/webmidi/) |
| テスト | Vitest + fast-check、重要な操作経路のみPlaywright | 純粋な契約・数学的性質・ブラウザ操作を分担。[Vitest](https://vitest.dev/guide/)、[fast-check](https://fast-check.dev/docs/introduction/)、[Playwright](https://playwright.dev/docs/intro) |
| 品質・依存管理 | ESLint、Prettier、npm、lockfile | 単一パッケージから始める。公開境界をlintで制約。Node.jsと依存の版は、Node指定・`packageManager`・lockfileで固定している |
| デスクトップ | 候補をTauri 2とする | WebのUIとコアを共有し、ファイル・CLI・必要ならMIDIをネイティブ側へ置き換える。採用確定は対象OSでの音声・MIDI・DAW連携の検証後。[公式資料](https://v2.tauri.app/start/) |

p5やharmonic-matrixのGUIを移植することは選ばない。参考実装から引き継ぐのは音律と幾何の考え方であり、毎フレームの全描画、可変グローバル設定、周波数をキーとする発音管理は引き継がない。機能追加のたびにフレームワーク全体を変更する構成にはしない。harmonic-matrixとのコード共有は、両プロジェクトで安定した共通契約が成立してから検討する。

## 3. UX契約

### 3.1 画面

左からトネッツ図、鍵盤、ピアノロールを並べ、上部に再生・停止、Undo/Redo、入力後のヘッド動作、スナップ、ズームを置く。

- 3領域で音高原点・縦倍率・縦スクロールを共有し、同じ音高が同じ高さになる。
- トネッツ図の背景にピアノロールと同じ行の縞と境界を延長する。図が傾いていても、同じ高さの鍵盤とノートを目で追えるようにするためである。
- 横時間倍率はピアノロールの状態を唯一の基準とする。トネッツ図の横倍率は図形の配置専用で、ノート長には影響しない。
- ピアノロールの時間軸は上段、トネッツ図と鍵盤は同時点の音高表示と入力を担当する。
- 編集ヘッドの位置を小節・拍で表示する。再生中は再生ヘッドを表示し、編集ヘッドとは状態を分ける。
- 間接入力中はピアノロールにノートのゴーストを、通常ノートの半透明で描く。元のノード付近にも長さと、ドラッグした側の端の時刻を表示する。時間の伸びる向きを示し、長いドラッグでも端の時刻を読み取れるようにする。

既存曲のMIDIファイルを読み込むと、元のPPQ・ノート・複数トラック・テンポ／拍子の変化を保持し、再生・停止・シーク、縦横スクロール・時間ズームで曲中の箇所を確認できる。トラックを重ねた表示と、対象トラックを絞った表示を切り替え、その範囲に応じて3領域のノート表示・強調を対応させる。表示対象の切替だけで音楽データを変更しない。

再生ヘッドが見えている範囲の外へ出たら、ヘッドが左端付近に来るよう時間方向の表示をページ送りする。オン・オフの設定はP1で加える。

音の確認は簡単な音源で行う。自動コード名推定などの自動分析機能は現在の計画に含めず、既存曲の表示を利用者が分析に使えることを目指す。

### 3.2 トネッツ図・鍵盤からの入力

ジェスチャの詳細は暫定である。何が直感的かは利用者が慣れたソフトや好みにも左右されるため、操作設定で切り替える形も含めて今後覆す可能性がある。この節の規則は `reduceGesture` と設定値の中に閉じ込め、他のモジュールへ広げない。第3.5節の不変条件は暫定ではない。

1. `pointerdown` 時点の音高、座標、基準時刻、時間倍率、スナップ設定、入力後の編集ヘッドの設定を取得し、そのジェスチャ中は固定する。音高の試聴を開始する。試聴は、入力中の音高を確かめるために鳴らす確認音で、楽曲の再生とは別のものである。押している間鳴り続け、短いクリックでも下限の長さは鳴らす。
2. 横方向のドラッグ距離を、ピアノロールと同じ `pixelsPerTick` で長さに変換する。縦方向のずれで音高を変更しない。
3. `pointermove` はプレビューだけを更新し、プロジェクト・履歴を更新しない。
4. `pointerup` で1つの編集コマンドを確定する。無移動のクリックは既定長を入力する。
5. `Escape`、`pointercancel`、予期しないcapture喪失、ウィンドウ失焦で取り消す。プレビュー・試聴を終了し、プロジェクトと履歴を変えない。

ドラッグ距離 `dx` は画面のCSSピクセルで測る。右へドラッグすると押した時刻がnote onになり、左へドラッグすると押した時刻がnote offになる。後者はnote off側からnote on側へ描く操作である。

```text
anchor                     = 基準時刻。トネッツ図・鍵盤ではpointerdown時のeditHead、ピアノロールでは押したセルの左端
abs(dx) <= dragThresholdPx : start = anchor, duration = defaultNoteDuration
dx > dragThresholdPx       : start = anchor, duration = max(minDuration, snapDuration(dx / pixelsPerTick))
dx < -dragThresholdPx      : duration = min(anchor, max(minDuration, snapDuration(-dx / pixelsPerTick))), start = anchor - duration
dx < -dragThresholdPx かつ anchor = 0 : 作成不可
```

スナップONでは長さをグリッドの正の整数倍に丸め、少なくとも1グリッドとする。スナップOFFでも最低1 tickとする。押した時刻の側の端は基準時刻そのもので、確定時に別の位置へ丸め直さない。時刻0より前には伸ばさず、0で止める。基準時刻が0のときの左ドラッグは余地がないので、無効なプレビューとして示し、確定しない。

pointer captureによって、トネッツ図・鍵盤の外やピアノロール上に出ても同じ操作を続ける。ブラウザ外でのキャンセルも扱う。ジェスチャ中はズーム・スクロール・別ポインタによる編集を開始せず、変更要求はキャンセルか終了後に扱う。ドラッグ中の自動スクロールは実装せず、長さの数値表示と事前のズーム変更で補う。

鍵盤からの入力では後述の逆写像で座標を決め、トネッツ図からの入力では押した座標をそのまま保持する。通常のピアノロール入力も同じ逆写像と編集コマンドを使う。

ピアノロールからの直接入力は、押したXをスナップして基準時刻、Yを音高として固定し、その後の横ドラッグを長さとする。基準時刻はドラッグの向きによらず押したセルの左端(`floor`)とする。左ドラッグでは押した位置がノートに含まれないが、向きで始点が変わってヘッドが動くことを避ける。押した時点で編集ヘッドを基準時刻へ動かすので、これ以降は間接入力と同じく、ヘッドの位置から入力する形になる。間接入力との違いは基準時刻の取得元だけとし、ノートの確定処理は共有する。

### 3.3 編集ヘッドと入力後の動作

| 状況 | 初期仕様 |
| --- | --- |
| 停止中の強調位置 | 編集ヘッド |
| 再生中の強調位置 | 音声クロックから求めた再生ヘッド |
| ノートがヘッドと重なる条件 | `start <= head && head < start + duration`。終端を含めない |
| 入力後の編集ヘッド: 始点に残す `drag-start` | ジェスチャの間も確定後も、編集ヘッドはドラッグの始点にある。初期設定。同じ起点へ重ねて入力できる |
| 入力後の編集ヘッド: 終点に移動 `drag-end` | ドラッグ中は編集ヘッドがその時点の終点に追従し、確定後も終点に残る。右ドラッグではノートの終端、左ドラッグではノートの開始になり、前のノートに続けて入力できる。ドラッグ閾値を超えるまではヘッドを動かさない |
| クリックだけの入力 | 開始を始点、終端を終点として上の設定を適用する。`drag-end` では離したときにヘッドがノートの終端へ動く |
| ピアノロールからの直接入力 | 押した時点でヘッドを基準時刻へ動かす。以後はトネッツ図・鍵盤と同じく上の設定に従う。始点は基準時刻で、右ドラッグならノートの開始、左ドラッグならノートの終端である |
| 入力のキャンセル | 編集ヘッドを押す前の位置へ戻す。ジェスチャ中のヘッドの移動は表示だけで、確定までセッションを変えない |
| ピアノロールでのノートの選択 | 編集ヘッドを動かさない |
| 入力確定後の選択 | 新規ノートを選択する。完全重複なら既存ノートを選択する(`EditSessionPatch.selection = 'affected'`)。入力直後に削除できるようにするためである |
| 時間軸のクリック・ドラッグ | スナップ設定に従い編集ヘッドを移動。ドラッグ中はヘッドが追従し、断面の発光も更新する。Escape等のキャンセルで押す前の位置へ戻す。自動スクロールはせず、見えている範囲で止める |
| 再生開始 | 編集ヘッドから再生。途中に重なる持続音も残りの長さを発音 |
| 停止・自然終端 | 発音と予約を解除。編集ヘッドを保持し、そこを再表示 |
| 再生中の編集 | 作成・削除・Undo/Redoを無効化。時間軸の操作は停止してからシーク。再生中の編集は、予約音の更新・取消の契約を設計できてから検討する |

光るノードからの移動・ダブルクリック削除は採用していない。同音高の複数ノートと、座標の異なる同音ノードがあり、対象が曖昧になるためである。削除はピアノロールでノートIDを選択して実行する。追加するなら、この曖昧さを解消する仕様を先に決める。

同一トラックに音高・開始・長さ・座標・ベロシティまで一致するノートを再作成した場合、既存ノートを選択して追加と履歴記録は行わない。座標の異なるノートや部分的な重なりは独立したノートとして保持し、自動結合しない。重複を選択した場合も編集ヘッドは設定どおりに移動する。

### 3.4 強調の意味

**トネッツ図と鍵盤は、ピアノロールを表示ヘッドの時刻で切断した断面を描く**。ヘッドと重なっていないノートは、選択中であってもトネッツ図・鍵盤に表れない。例外は作成中ノートで、位置によらず重ねて描く。

本発光はヘッドで有効な**同一の絶対音高**に対応するノードへ適用し、その音高の行全体を帯として3領域を横に貫いて光らせる。鍵盤の発光は鍵の形に沿わせず、ピアノロールの行と同じ長方形の帯にする。光っていないときの鍵の形は変えない。12平均律で同じ音高になる複数座標はすべて発光する。オクターブ違いを本発光に混ぜない。どの座標がノートの保存座標かは、現在は画面に示さない。データには保持しており、音律の変換を実装する段階で、目立たない表示方法を考える。

発光の段階は、ヘッド上のノートの発光と、ヘッド上の選択ノートの強い発光の2つとし、明度で分ける。ピアノロールでは、選択ノートを明るい塗りと実線の白い輪郭で描く。点線は視認性が悪いので使わない。同じ音高に段階が重なるときは、トラックによらず強い方を採り、同じ段階ならピアノロールで手前に描かれるノートを採る。ヴェロシティは使わない。

作成中ノートは半発光で示す。半発光は、ヘッド上のノートと同じ表現(同じ音高の塗りと帯、同じピッチクラスのリング)を半分の強さで上に重ねたもので、色は入力先トラックの色とする。ヘッドの位置によらず常に表示し、発光の段階の択一には入れない。これにより、ヘッドから離れた位置への入力でも、既に発光している音高への入力でも、入力中の音が光る。無効なプレビューでも、音高が決まっていれば半発光する。確定すると断面の規則に戻るので、ヘッドがノートの終端に来る場合は、入力中に光っていた音が離すと消える。ピアノロールでは通常ノートの半透明で描く。ノードの半発光は不透明なノードの上に重ねるので、背景は透けず、ラベルも読める。

発光の色はノートの色に一致させる。単色の発光は採らない。現在はノートの色をトラックの色とする。何を色に割り当てるかは第8.3節のカスタマイズ候補で、現在は1つの関数にまとめるだけで設定にはしていない。

試聴は専用の強調を持たない。入力中の音高は作成中ノートの半発光で示す。音声エンジンの「現在の発音一覧」を表示の正本にしない。停止中の強調も成立するよう、プロジェクトとヘッドから計算する。

サブ発光は、表示ヘッド上のノートと同じピッチクラスの全ノードに、外周のリングで付ける。発光しているノードにも付ける。塗りは同じ絶対音高を、リングは同じピッチクラスを示し、2つは独立している。トネッツ図上ではコードを図形的に解釈するので、鳴っている音のオクターブ違いの位置を読めることの重要度が高い。トネッツ図のノードだけに適用し、鍵盤とピアノロールには付けない。色は発光と同じくノートの色で、同じピッチクラスを複数のノートが鳴らしているときの選び方も発光と同じとする。複数トラックでオクターブを重ねると、塗りとリングの色が異なるノードが出る。

サブ発光は常時有効で、モードの切り替えは持たない。将来、純正律で一致判定を近似する場合も、UI用の許容差とデータ上の同一性を分ける。

### 3.5 維持する不変条件

PoCで利用者が確認した性質である。機能追加・表示変更・カスタマイズの後も守る。第3.2節のジェスチャの細部と違って暫定ではなく、変えるときは利用者の合意を得る。

1. **横のドラッグは時間である。** トネッツ図・鍵盤の上で横に動かした距離は、ピアノロールと同じ `pixelsPerTick` でノートの長さになる。図の横方向の意味、横倍率、傾きを長さに混ぜない。
2. **同じ音高は3領域で同じ高さにある。** 発声・発光・編集の対象は画面のY座標で対応する。図が傾いていても目で追えるよう、行の縞と音高の帯で高さをつなぐ。
3. **トネッツ図と鍵盤はヘッドの断面である。** ピアノロールをヘッドの時刻で切った状態を描く。入力中のノートだけは位置によらず重ねて描く。
4. **トネッツ図でコードの形が読める。** 同じ音高の全ノードの発光と、同じピッチクラスの全ノードのサブ発光を、見分けられる形で既定の表示に保つ。サブ発光は装飾ではない。これがないとコードの形を視覚的に読み取りにくいことをPoCで確認した。
5. **編集ヘッドの挙動は編集方法によらず揃える。** トネッツ図、鍵盤、ピアノロールは同じ設定と同じ規則に従う。ピアノロールは押した時点でヘッドを基準時刻へ動かし、以後は間接入力と同じくヘッドの位置から入力する。直接編集を間接編集に揃えたことが学習コストの軽減に効いた。ステップ入力など新しい編集方法を足すときも極力揃え、入力元ごとの分岐を作らない。揃えられないときは理由を本文に書き、利用者の合意を得る。

## 4. 音律・座標・投影

### 4.1 harmonic-matrixから引き継ぐモデル

`monzo.ts` の `getFrequency` は、整数座標 `(m, n)` に対し `baseFreq * P^m * Q^n` を返す。共通のステップ比 `S` があり `P = S^p`、`Q = S^q` と表現できる場合だけ、`getSteps` は `pm + qn` を返す。純正律ではステップを `null` とし、周波数は引き続き計算できる。

`matrix.ts` と `renderer.ts` では座標の平面表示を別の線形変換で扱い、等周波数方向に `(log Q, -log P)`、離散ステップがある場合に `(q, -p)` を利用している。この分離を本設計の出発点とする。

本プロジェクトでは次の3つを混同しない。

1. **音楽上の整数座標** `LatticeCoord` と、それがどの基底に属するか。
2. **現在の音律**による座標から周波数・ステップへの写像。
3. **表示**による座標から画面への写像。外部音高からの代表元選択にも、その時点の表示の横方向を明示的に渡す。

基準となる純正律の生成元は2・3に固定してよい。短3度・長3度等の座標を使う場合は、それぞれの生成元が2・3の指数で何を表すかを基底の定義に保持する。12平均律で同音になったという理由で座標を同一視しない。ただし、この純正律上の意味を代表元の優先順位には使用しない。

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

トネッツの辺は初期プリセットで `±(1,0)`、`±(0,1)`、`±(1,1)` とする。最後の辺は完全5度であり、三角形の頂点が短三和音・長三和音に対応する。短3度・長3度の直交グリッドだけを描いて、この接続関係を失わないようにする。

3×4の反復はピッチクラス表示の性質である。`(u+4,v)` や `(u,v+3)` は1オクターブ上がるため、絶対音高を扱うデータを12ノードに丸めない。無限の整数格子をモデルとし、画面に必要な有限範囲だけを列挙する。

### 4.3 半音階へ投影できる条件

整数ステップ基底 `(a,b)` では `step = au + bv`。すべての整数音高に届く条件は `gcd(|a|, |b|) = 1`。ピッチクラスだけを覆う条件 `gcd(a,b,12) = 1` では、オクターブを含むすべての音高への到達を保証できない。

幾何については、平面基底行列 `B` が正則なら、`w^T B = (a,b)` を満たす投影 `w` を求められる。ただし、それだけで整数格子が全半音を含むとは限らない。設定検証では「平面変換の非退化」と「音高への到達可能性」を別々に検証する。

本アプリの編集画面では、最終的な縦位置は音高で拘束する。自由な傾きの図をそのまま鍵盤の隣に置くのではなく、音高方向を揃える変換を通す。自由回転の分析表示を追加するなら編集表示とは別モードとする。

### 4.4 鍵盤・ピアノロール・MIDIからの逆写像

**入力時の表示上で、原点とのX座標の差が最小になる候補を選ぶ**。純正律の同調性から代表を選ぶ案は不採用とする。表示とは独立の固定された「基準横座標」も設けず、そのときの表示射影を使う。

比較するのは `abs(screenX(node)-screenX(origin))` であり、画面の左端やviewportの中心までの距離ではない。原点はプロジェクトの格子原点とする。このため、単なるパンと正の一様な横倍率変更では代表元は変わらず、図の傾き・シアー・表示基底を変えると変わり得る。

同一音高の候補に対して、原点との差を表す表示の線形形式を `X(z)` とする。同音の最小格子周期を `c` とすれば、候補 `z0+k c` の横座標は `X(z0)+k X(c)`。有効な表示では `X(c) != 0` なので、最小距離の候補を選べる。同距離なら表示上で左側、すなわち小さいXの候補を選ぶ。数値的に判別不能な退化表示はエラーとし、同調性や任意の格子ノルムで代用しない。

初期の12平均律・表示プリセットなら、次の候補から `abs(X)` が最小のものを選ぶ。

```text
d = n - n0
u = -d + 4k
v =  d - 3k              (k は整数)
X = 4u - 3v = -7d + 25k
```

入力・読込の開始時に、読込先の基底と現在の表示設定から代表選択用の不変な射影DTOを作る。MIDIファイルの全ノートには同じスナップショットを使用し、非同期読込中の表示変更によってファイルの途中から別の規則を使わない。鍵盤・ピアノロールからの作成もジェスチャ開始時の射影を使う。トネッツ図を非表示にしていても、その時点の有効な表示設定から射影を作る。

表示設定を変えてから同じMIDIを読み直すと、保存される座標が異なることは仕様として許容する。一方、表示変更だけで既存ノートを選び直さない。トネッツ図で直接押した座標、既存ノートの時間変更、音律変更でも保存済み座標を維持する。後続の音高移動は既存座標の差分を扱い、逆操作で元の座標へ戻ることを契約にする。

縦方向が同調性のある方向に見える配置、白鍵帯・黒鍵帯の並びの見やすさは、表示プリセット・表示基底の設計と利用者のフィードバックで扱う。オクターブ・五度候補の角度最小化による方向の自動推定は採用しない。代表選択の正しさと、表示の音楽的な読みやすさを別々に扱う。

### 4.5 非12平均律への拡張境界

一般の2生成元では、音高を対数周波数として計算する。

```text
log2(f / f0) = u * log2(P) + v * log2(Q)
```

等分律では `P = periodRatio^(a/N)`、`Q = periodRatio^(b/N)` としてステップを厳密な整数で扱える。純正律は生成元を有理比で保存し、周波数計算時だけ浮動小数点に変換する。毎ノートに計算済み周波数を保存する構成にはしない。

- ステップが存在しなくても、対数周波数という連続量への線形投影はできる。
- 純正律の整数格子が等間隔の半音階になる保証はない。一般の周波数やMIDI音高から格子点への厳密な逆写像も保証しない。
- したがって「音高に応じた高さに表示できること」と「通常の鍵盤の離散行へ厳密に入力できること」を別の能力として返す。
- 現在のUI・編集・MIDI経路は12平均律に限定する。コアの音高解決は等分律と2生成元比のモデルを扱い、19平均律・`P=2,Q=3` の回帰例も持たせる。非12平均律の鍵盤、近似入力、調律変更UIは後続フェーズとする。
- MIDI非対応の音高は、既定で近いノートへ丸めて書き出さない。将来のPitch Bend/MPE等は別の出力方針として追加する。

平均律の鍵盤は、オクターブに白鍵7つ(ダイアトニック)を置いて黒鍵を挿入する形を基本に考える。全音の間の5か所に黒鍵を2つずつ入れると17平均律、さらに半音の間のシ-ドとミ-ファにも1つずつ入れると19平均律、19平均律の黒鍵を2倍にすると31平均律になる。純正律ではピアノロールのY座標を整数の行で表せないので難しい。この拡張はかなり先で優先度も低く、作曲しても演奏できる環境が少ないので、具体的な設計は着手するときに考える。

表示の基底変更はノートに影響しない。一方、同じ座標を別の生成元・音律で解釈する操作は音楽データの変更であり、専用コマンド・Undoの対象とする。「周波数を保って座標を変換する」操作を追加する場合も別コマンドにし、整数格子の基底変換が厳密に可逆である条件と、変換不能なノートの扱いを明示する。

平均律を変えても保存済みの整数座標と基底の意味を保ち、代表元へ自動で移し直さない。生成元2・3の写像を変えたとき、採用中の格子が新しい音律の全ステップに到達するかは別に検証する。代表を表示Xで選べること自体は、目的音高への到達可能性を保証しない。

## 5. データモデルと不変条件

### 5.1 基本型

以下は公開契約の主要型であり、内部実装の指定ではない。`Brand` 型の値は検証済みコンストラクタ・デコーダからのみ生成する。コレクションと入れ子のレコードも深く読み取り専用とする。

```ts
type Brand<T, Name extends string> = T & { readonly __brand: Name };
type Tick = Brand<number, 'Tick'>;           // 非負の安全な整数
type TickDuration = Brand<number, 'TickDuration'>; // 正の安全な整数
type NoteId = Brand<string, 'NoteId'>;
type TrackId = Brand<string, 'TrackId'>;
type BasisId = Brand<string, 'BasisId'>;
type VoiceId = Brand<string, 'VoiceId'>;
type RunId = Brand<string, 'RunId'>;
type AudioSeconds = Brand<number, 'AudioSeconds'>;
type Velocity = Brand<number, 'Velocity'>;   // 1..127
type MidiNote = Brand<number, 'MidiNote'>;   // 0..127
type Result<T, E> =
  | Readonly<{ ok: true; value: T }>
  | Readonly<{ ok: false; error: E }>;
type Diagnostic = Readonly<{
  code: string;
  severity: 'info' | 'warning';
  message: string;
  noteIds: readonly NoteId[];
}>;

type LatticeCoord = Readonly<{ u: number; v: number }>; // 安全な整数
type Ratio = Readonly<{ numerator: number; denominator: number }>;
type PythagoreanMonzo = Readonly<{ two: number; three: number }>;
type BasisDefinition = Readonly<{
  id: BasisId;
  generators: readonly [PythagoreanMonzo, PythagoreanMonzo];
}>;
type RepresentativeProjection = Readonly<{
  basisId: BasisId;
  horizontalForm: readonly [number, number]; // 格子原点からの表示X差を求める線形形式
}>;
type Tuning =
  | Readonly<{
      kind: 'equal-step';
      originHz: number;
      periodRatio: Ratio;
      stepsPerPeriod: number;
      generatorSteps: readonly [number, number];
    }>
  | Readonly<{
      kind: 'generator-ratios';
      originHz: number;
      generators: readonly [Ratio, Ratio];
    }>;
type MusicalSpace = Readonly<{
  basis: BasisDefinition;
  tuning: Tuning;
}>;
type LatticePitch = Readonly<{
  basisId: BasisId;
  coord: LatticeCoord;
}>;
type Note = Readonly<{
  id: NoteId;
  trackId: TrackId;
  pitch: LatticePitch;
  start: Tick;
  duration: TickDuration;
  velocity: Velocity;
}>;
type Track = Readonly<{
  id: TrackId;
  name: string;
  midiChannel: number; // 0..15
}>;
type TempoPoint = Readonly<{ at: Tick; microsecondsPerQuarter: number }>;
type MeterPoint = Readonly<{ at: Tick; numerator: number; denominator: number }>;
type Project = Readonly<{
  schemaVersion: 1;
  title: string;
  ppq: number;
  space: MusicalSpace;
  tracks: readonly Track[];
  notes: readonly Note[];
  tempoMap: readonly TempoPoint[];
  meterMap: readonly MeterPoint[];
}>;
```

`Ratio` は正の安全な整数の分子・分母を既約にしたもの。`originHz`、倍率、計算結果は有限・正とする。基準となる純正律の生成元2・3は固定し、`PythagoreanMonzo` はその指数を表す。音律の比、基準周波数、基底IDと生成元の定義を保存し、ノートの整数座標の意味をファイル単独で復元できるようにする。

`RepresentativeProjection` は音楽データではなく、入力時の表示から作る不変の計算用DTO。Projectへは保存せず、ジェスチャ・MIDI読込の単位で注入する。coreはこの数値DTOだけを受け取り、DOM、React、現在の可変な表示ストアへ依存しない。

1プロジェクトに1つの音律・基底を持つ。将来のトラック別音律や音律変更イベントは形式のバージョンを上げて追加する。異なる基底の座標を暗黙に混在させない。

### 5.2 時間と編集の不変条件

- 時間の正本は四分音符あたりのtick数 `ppq` と整数tick。秒・小節位置・画面ピクセルは派生値。
- 新規プロジェクトは `DEFAULT_PPQ = 960`。MIDI読込時は元のPPQを引き継ぎ、既存の開始・長さを不要に量子化しない。初期のファイル交換はPPQ方式のSMFで表せる正のPPQ範囲に限定し、範囲はプロトコル定数で検証する。
- スナップの間隔は「四分音符の何分の何か」で設定し、プロジェクトのPPQから求める。整数tickで表せない場合、新規入力だけ最も近いtickへ丸め、最大0.5 tickの誤差があることを設定表示に出す。既存ノートを一括変更しない。
- `start >= 0`、`duration >= 1`、`start + duration` は安全な整数。ノートID・トラックIDは一意で、参照先は存在する。
- `tempoMap`・`meterMap` はtick順、tick 0から始まり、同時刻の重複を持たない。テンポは正、拍子の分母は対応する2のべき乗。曲中の変化を保持・再生・表示する。テンポ・拍子を編集するUIはP2とする。
- コマンドは全体が成功するか、状態を変えずにエラーとなる。部分編集を外部へ見せない。
- 同音高・同時刻のノートもIDで区別し、発音もノート単位のVoice IDで管理する。
- プロジェクトは確定した音楽データだけを持つ。選択・ヘッド・プレビュー・再生位置は含めない。

### 5.3 状態を4種類に分ける

| 状態 | 内容 | 保存・履歴 |
| --- | --- | --- |
| `Project` | 座標付きノート、音律、基底と生成元の定義、トラック、テンポ・拍子 | マスター保存、Undo/Redo対象 |
| `EditorSession` | 編集ヘッド、選択ID、編集対象トラック、分析表示の対象トラック、viewport、入力後の編集ヘッドの設定、スナップの設定 | 通常のマスターには含めない。編集トランザクションに付随するヘッド・選択はUndo/Redoで復元 |
| `ResolvedConfig` | テーマ、キーバインド、操作係数、表示・音源設定 | アプリ設定として別保存。プロジェクトの音律を上書きしない |
| Runtime | AudioContext、発音中ノード、DOM、タイマー、購読、ジェスチャ、ストアの現在値ポインタ | 永続化・Undo対象外。アダプタまたはランタイムに閉じ込める |

履歴はまず不変スナップショットを構造共有して持つ。1ドラッグを1件とし、プレビューや再生フレームを履歴に入れない。操作前後の選択・編集ヘッドも併記して、入力で編集ヘッドが動いてもUndoで入力前へ戻る。viewportの変更や通常のシークは単独では履歴に入れない。将来の差分履歴への変更はモジュール内部の問題とする。

TypeScriptの `readonly` だけを実行時の不変性保証とはしない。境界で所有権を確保し、開発・契約テストでは入力をdeep freezeして遷移を実行する。ミュータブルなライブラリ値・TypedArrayはアダプタでコピーし、コアへ共有しない。外部状態・現在時刻・乱数・ID生成は純粋関数内で取得せず、入力として渡す。

## 6. モジュール境界と依存方向

```mermaid
flowchart TD
  Bootstrap[composition: 構築・注入] --> UI[ui: React / SVG / 入力正規化]
  Bootstrap --> Runtime[runtime: ストア・副作用の実行]
  Bootstrap --> Adapters[adapters: 音声・ファイル・MIDI・設定保存]
  UI --> App[application: ジェスチャ・履歴・Scene・再生計画]
  Runtime --> App
  Runtime --> Ports[ports: 外部I/Oの契約]
  Adapters --> Ports
  Adapters --> Core[core: 音楽モデル・音律・幾何・編集・時間]
  App --> Core
  App --> Ports
```

矢印はソースコードの依存方向。外部I/Oはランタイムから注入したportで実行する。coreからapplication、React、ブラウザ、アダプタへの依存を禁止する。

```text
src/
  core/
    model/             型・値の構築・不変条件
    pitch/             音律、音高解決、格子の逆写像
    geometry/          平面変換、音高・時間の画面座標
    edit/              確定した編集コマンド
    timeline/          ヘッドとの交差、tick・秒変換
  application/
    interaction/       ジェスチャ、ショートカット解釈
    editor/            セッション、履歴、トランザクション
    scene/             3領域共通のViewModelと当たり判定
    transport/         再生状態と発音計画
    config/            設定の解決・検証
  ports/               Audio、File、MIDI入力、設定保存のinterface
  adapters/
    web-audio/
    browser-timers/
    smf/
    browser-files/
    project-json/      P1
    browser-settings/  P1
    web-midi/          P2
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
```

これは責務の置き場所である。P1、P2と注記したフォルダはまだなく、着手時に作る。モジュールの外からは公開エントリだけをimportし、内部ファイルへの参照を禁止する。依存方向、循環依存、coreからのDOM・React・I/O参照をlintで検査する。

## 7. 公開契約と契約テスト

以下のシグネチャに登場する入出力は、portのハンドルを除きdeep readonlyなDTOとする。`Point`、`Rect` はCSSピクセルの点・矩形、`Viewport` は表示矩形と時間・音高原点および倍率を表す。エラーは機械判定可能な `code` と対象・理由を持ち、表示文言から分岐しない。

### 7.1 model: 正しい値を構築する

```ts
declare function validateProject(input: unknown): Result<Project, readonly ValidationIssue[]>;
declare function makeNote(input: NoteInput, project: Project): Result<Note, NoteError>;
declare function makeTick(input: number): Result<Tick, ValueError>;
declare function makeDuration(input: number): Result<TickDuration, ValueError>;
```

`NoteInput` は `Note` と同じフィールドを持つ未検証の値、`ValidationIssue` は `path/code/message`。Projectの参照整合性まで検証する。音律の数学的妥当性と、現在のUIでその音律を編集できるかは区別する。想定内の不正データで例外を送出しない。

**契約テスト C01:** 負の時刻、長さ0、非有限値、安全整数超過、重複ID、存在しないトラック・基底、生成元定義の退化、無効な比・テンポを拒否する。音楽データの妥当性と表示射影の妥当性は別に検証する。正常値は検証しても意味が変わらず、入力を変更しない。

### 7.2 pitch: 音律と格子を解釈する

```ts
type ResolvedPitch = Readonly<{
  frequencyHz: number;
  log2Hz: number;
  stepFromOrigin: number | null;
}>;
type PitchCapabilities = Readonly<{
  hasDiscreteSteps: boolean;
  coversAllIntegerSteps: boolean;
  supportsStandardKeyboard: boolean;
}>;

declare function resolvePitch(space: MusicalSpace, pitch: LatticePitch): Result<ResolvedPitch, PitchError>;
declare function inspectPitchSpace(space: MusicalSpace): Result<PitchCapabilities, PitchError>;
declare function representGridStep(
  space: MusicalSpace,
  stepFromOrigin: number,
  projection: RepresentativeProjection
): Result<LatticePitch, PitchMappingError>;
declare function pitchFromMidi(
  space: MusicalSpace,
  note: MidiNote,
  reference: MidiPitchReference,
  projection: RepresentativeProjection
): Result<LatticePitch, PitchMappingError>;
declare function pitchToMidi(
  space: MusicalSpace,
  pitch: LatticePitch,
  reference: MidiPitchReference
): Result<MidiNote, PitchMappingError>;
```

`MidiPitchReference` は基準ノート番号・周波数と数値計算誤差用の許容差を持つ。初期値はA4=69、440Hz。許容差は浮動小数点誤差用であり、微分音を勝手に半音へ丸めるためには使わない。

`resolvePitch` はharmonic-matrixと同じ乗法モデルを対数領域で解釈する。等分律のステップは整数演算で求める。純正律では `stepFromOrigin = null`。基底不一致、計算範囲外、逆写像不能、標準鍵盤非対応はそれぞれ区別する。

`representGridStep` は整数の目標ステップを保ちながら、与えられた表示射影で原点とのX差が最小の座標を返す。同距離では小さい表示Xを選ぶ。射影の基底IDの不一致、同音周期のX差が0または数値的に判別不能になる射影、到達不能な音高は型付きエラーとする。浮動小数点の境界判定には、横倍率で規則が変わらないよう正規化した名前付きの数値許容差を使う。

`pitchFromMidi` の初期対応は12平均律かつ全半音へ到達可能な基底に限定する。MIDI音高を目標ステップへ変換した後、表示射影を明示的に渡して `representGridStep` を使用する。未対応音律、到達不能、無効な表示射影を区別する。`pitchToMidi` は任意の保存済み座標を音高へ変換し、表示上の代表へ書き換えない。

**契約テスト C02:** 周波数計算と代表元の契約を次の性質で保証する。

- 周波数比の乗法的な合成、初期基底の `(4,-3)` が12平均律で同音になること、全MIDIノートの `pitchToMidi(pitchFromMidi(n)) = n`。
- 表示X差の最小性、同距離なら左側を選ぶこと、負座標、同じ射影での決定性。
- パンと正の横倍率変更では同じ代表になること。表示のシアー・基底変更では、変更後のXに従って代表が変わり得ること。
- 同じ格子の整数座標を行列式±1の基底変換で書き換え、表示射影も一緒に変換したとき、同じ音楽上の点を選ぶこと。
- 代表元の作成後に表示を変更しても、保存済み座標・Undo履歴を書き換えないこと。MIDI読込中・ジェスチャ中は開始時の射影を使い続けること。
- 不一致の基底ID、同音周期のX差が0の退化射影、対応しない音律や到達不能な音高を拒否すること。同調性を根拠とした自動補正を行わないこと。
- 基底 `(5,10)` は全整数ステップを覆わないこと。生成元比 `2,3` の純正律では `(1,0)` が2倍、`(0,1)` が3倍、ステップはnullになること。参照実装の `(12,19)` で同音となる差分 `(19,-12)` が、`(19,30)` では1ステップ差、純正律では比 `2^19/3^12` になること。

### 7.3 geometry: 音楽と画面の座標を対応させる

```ts
type PitchAxis = Readonly<{ referenceHz: number; referenceY: number; pixelsPerOctave: number }>;
type TimeAxis = Readonly<{ originTick: Tick; originX: number; pixelsPerTick: number }>;

declare function buildTonnetzTransform(
  space: MusicalSpace,
  layout: TonnetzLayout,
  axis: PitchAxis
): Result<TonnetzTransform, GeometryError>;
declare function coordToPoint(transform: TonnetzTransform, coord: LatticeCoord): Point;
declare function representativeProjection(transform: TonnetzTransform): RepresentativeProjection;
declare function pointToLattice(transform: TonnetzTransform, point: Point): Readonly<{ u: number; v: number }>;
declare function tickToX(axis: TimeAxis, tick: Tick): number;
declare function xToTick(axis: TimeAxis, x: number, snap: SnapPolicy): Tick;
declare function spanFromDrag(dx: number, scale: number, policy: DurationPolicy): DragSpan;
```

`TonnetzLayout` は表示用横方向と原点、`TonnetzTransform` は検証済み可逆変換。縦方向は `referenceY - pixelsPerOctave * log2(f/referenceHz)` で拘束する。`pointToLattice` は実数の逆座標を返し、近傍の整数座標へ入力するかどうかは当たり判定の責務とする。

`representativeProjection` は現在の表示の横方向を取り出し、格子原点からのX差を求める不変DTOを返す。画面内の平行移動成分を含めず、表示の傾き・シアーは含める。applicationが入力開始時に取得してpitchへ渡す。表示の見やすさを理由に音高モデルを書き換える処理は行わない。

`SnapPolicy` はON/OFF・tick間隔・丸め方を持つ。丸め方は `nearest`(中点は未来側)と `floor` で、時間軸のシークは `nearest`、ピアノロールの入力の基準時刻は `floor` を使う。`DurationPolicy` は既定長・最小長・ドラッグ閾値を持つ。`DragSpan` はドラッグの向き(`forward` / `backward`)、長さ、ドラッグ閾値を超えたかどうかを持つ。時刻の0による打ち切りは押した時刻を知る `reduceGesture` の責務とする。横時間軸とトネッツの図形横軸を混ぜない。数値的に不安定な行列は、名前付きの最小正則性基準で拒否する。

**契約テスト C03:** 変換と逆変換が許容誤差内で往復する。3領域の同一音高が同じYになる。スナップOFFかつ整数で表せる長さでは、時間ズームを2倍にすると同じ `dx` の入力長は半分になる。スナップONではその後に量子化される。図の横倍率だけを変えても長さは変わらない。退化行列、負の倍率を拒否し、左右の向きと長さの対称性、クリック閾値、スナップ中点、1 tick境界を確認する。

### 7.4 edit / editor: 確定した変更と履歴を扱う

```ts
type EditCommand =
  | Readonly<{ type: 'insert-notes'; notes: readonly Note[] }>
  | Readonly<{ type: 'delete-notes'; ids: readonly NoteId[] }>
  | Readonly<{ type: 'replace-notes'; notes: readonly Note[] }>
  | Readonly<{ type: 'set-musical-space'; space: MusicalSpace }>;
type EditResult = Readonly<{
  project: Project;
  changed: boolean;
  affectedIds: readonly NoteId[];
}>;
type EditorState = Readonly<{
  project: Project;
  session: EditorSession;
  history: EditHistory;
}>;

declare function applyEdit(project: Project, command: EditCommand): Result<EditResult, EditError>;
declare function commitEdit(
  state: EditorState,
  command: EditCommand,
  after: EditSessionPatch
): Result<EditorState, EditError>;
declare function undo(state: EditorState): EditorState;
declare function redo(state: EditorState): EditorState;
```

`EditSessionPatch` は編集に付随する選択と編集ヘッドの更新だけを表す。`commitEdit` はProject、選択、ヘッド、履歴を原子的に更新する。再生中の編集禁止はapplicationで検査する。coreの編集関数は再生状態・DOM・キーボードを知らない。

削除対象・置換対象IDの不在は `UnknownNote` エラーとして全体を拒否する。`replace-notes` は既存IDを保持し、新規作成とは区別する。`set-musical-space` は同じ座標を新しい音律で解釈する明示的な変更で、必要な基底IDの付け替えを一括検証する。UIには露出していない。

表示設定の変更はProjectの編集コマンドにしない。新規入力で選ばれる代表元には影響するが、保存済みノートは書き換えない。音律変更時もノートを表示上の代表へ入れ直さない。

**契約テスト C04:** 作成・削除・変更の結果、失敗時の無変更、確定1回につき履歴1件、Undo/Redoによる座標・ID・選択・ヘッドの厳密な復元、Undo後の新規編集によるRedoの破棄、完全重複入力の無変更を保証する。元のスナップショットは以後も変化しない。将来の移調は符号反転した座標差分を逆操作とし、音高を戻しても別の同音座標へすり替わらないことを追加する。

### 7.5 interaction: 操作から編集意図を作る

```ts
type GestureInput =
  | Readonly<{ type: 'begin'; context: GestureStart }>
  | Readonly<{ type: 'move'; pointerId: number; point: Point }>
  | Readonly<{ type: 'end'; pointerId: number; point: Point }>
  | Readonly<{ type: 'cancel'; reason: CancelReason }>;
type GestureTransition = Readonly<{
  state: GestureState;
  preview: NotePreview | null;
  commit: GestureCommit | null;
  audition: AuditionRequest | null;
}>;

declare function reduceGesture(state: GestureState, input: GestureInput): GestureTransition;
declare function gestureHead(state: GestureState): Tick | null;
declare function resolveShortcut(chord: KeyChord, context: ShortcutContext, keymap: Keymap): ShortcutCommand | null;
```

`GestureStart` はpointer ID、開始点、固定した音高・倍率・設定、基準時刻、外から供給したNote IDを含む。基準時刻はトネッツ図・鍵盤では編集ヘッド、ピアノロールでは押したセルの左端である。ジェスチャ中に表示する編集ヘッドは `gestureHead` が `GestureState` から純粋に求め、ジェスチャ中でなければ `null` を返す。ランタイムはこの値をSceneにだけ渡す。確定までセッションの編集ヘッドは変えないので、キャンセルでは元の位置に戻り、Undoでも押す前の位置へ戻る。`GestureState` は `idle / active` の判別共用体。`NotePreview` は確定前の音高・向き・開始・長さ・押した点で、無効なプレビューでは長さが `null` になる。`GestureCommit` は編集コマンドと入力後のヘッド更新、`AuditionRequest` は開始・終了を識別する試聴要求である。

生のDOMイベントはUIでDTOへ正規化する。実際のcapture取得・解放と試聴は外側で行う。`end` の座標で最終長を計算し、最後の `move` が届かない場合も正しく確定する。同じ `end` の再送は2回目の編集を発生させない。

時間軸のドラッグはノートのジェスチャとは別の小さな遷移とする。押した時点のヘッドを保持し、moveとendでヘッドを更新し、キャンセルで元の位置へ戻す。ドラッグ中はノートのジェスチャと同じく、ズーム・スクロール・別ポインタの編集を開始しない。

キーバインドはキーから直接ノートを操作せず、`delete-selection`、`undo`、`seek-next-grid` 等の `ShortcutCommand` へ変換する。テキスト入力・IME変換中は編集ショートカットを実行しない。

**契約テスト C05:** 入力後の編集ヘッドの2つの設定(3つの入力元と左右のドラッグの組み合わせ)、座標とヘッドの固定、領域外へのドラッグ、最後のmove欠落、縦ずれ、別pointerの無視、二重end、全キャンセル経路、再生開始時のキャンセルを操作列で確認する。左ドラッグでは、押した時刻が終端になること、時刻0での打ち切り、余地がないときに確定しないことを確認する。ピアノロールでは左右どちらのドラッグでも基準時刻が同じであることを確認する。ジェスチャ中の編集ヘッドは、2つの設定、閾値の内外、ドラッグの途中で確認し、キャンセルとUndoで押す前の位置へ戻ることも確認する。時間軸のドラッグでは、ヘッドの追従、キャンセルでの復元、履歴が増えないことを確認する。move回数にかかわらず確定は最大1回、キャンセルは0回。入力元が異なっても同じ音高・ヘッド・長さなら音高・時間の編集結果は一致するが、トネッツ入力固有の座標は保持する。

### 7.6 timeline / scene / ui: 派生状態を表示する

```ts
declare function activeNotesAt(project: Project, tick: number): readonly Note[];
declare function tickToSeconds(project: Project, tick: number): number;
declare function secondsToTick(project: Project, seconds: number): number;
declare function buildScene(input: SceneInput): EditorScene;
declare function hitTest(scene: EditorScene, area: EditorArea, point: Point): Hit | null;

// UIモジュールの外向き契約。EditorViewPropsはsceneとonIntentだけを持つ。
declare function EditorView(props: EditorViewProps): React.ReactElement;
```

`SceneInput` はProject、セッション、プレビュー、現在の表示ヘッド、解決済み設定、表示領域の寸法を持つ。`EditorScene` はトネッツのノード・辺、鍵盤、音高の行、発光の帯、ノート矩形、時間軸、ヘッド、発光の段階と色を含む描画DTO。発光は第3.4節の断面の規則で求め、色はノートの色の番号として持つ。半発光は発光の段階に含めず、別の層として持つ。分析表示の対象トラックをノート表示と本発光へ一貫して適用し、編集対象トラックとは区別する。`Hit` は座標ノード・鍵盤音高・Note ID・時間軸・背景を区別する。ReactやSVGの型を含めない。

可視ノードは格子から列挙し、ノート名一覧を生成元にはしない。ラベルの綴り、色、ピッチクラスは座標・音律から派生させる。同じ音高を持つ座標の表示を途中で重複排除しない。

当たり判定は見えている形と同じ幾何・設定を使い、有限の当たり領域外ではnullを返す。近くにノードがあるだけで遠い背景クリックを入力にしない。重なったノートは描画の前後順と同じ順で選択し、後続フェーズで巡回選択を追加できるようHitに候補IDも持たせられる構造にする。

UIは描画と正規化した操作意図の通知を担当する。音高変換、編集確定、音源の起動、ファイル読込をコンポーネントから直接行わない。音高ラベル・長さ・選択状態を読み上げ可能にし、主要コマンドはボタンとキーボードからも操作できるようにする。

**契約テスト C06:** 開始を含み終端を含まない交差、同音複数ノートの削除後も残る発光、同音全ノードの発光、オクターブサブ発光との区別、3領域のY一致、可視領域境界、ノード外のnull、重複ノートの選択順を検証する。ヘッドと重ならない選択ノートが発光しないこと、発光の段階の優先順、発光の色がノートの色と一致することも確認する。半発光は、ヘッドの位置によらず表れること、発光の上に重なること、入力先トラックの色であること、無効なプレビューでも表れることを確認する。サブ発光は、同じピッチクラスの全ノードに付くこと、トネッツのノードだけに付くこと、作成中ノートからも半分の強さで生まれることを確認する。表示対象トラックの切替が3領域へ一貫して反映され、Projectを変更しないことも確認する。UI統合テストでは表示されたIDに対する選択・削除を確認し、SVGの要素構造そのものを契約にしない。

### 7.7 transport / AudioPort: 時間と発音を扱う

```ts
type TransportState =
  | Readonly<{ status: 'stopped' }>
  | Readonly<{
      status: 'playing';
      runId: RunId;
      startTick: Tick;
      audioStartedAt: AudioSeconds;
      project: Project; // 再生開始時の不変スナップショット
    }>;
type VoicePlan = Readonly<{
  voiceId: VoiceId;
  frequencyHz: number;
  velocity: Velocity;
  startsAt: AudioSeconds;
  endsAt: AudioSeconds;
}>;

declare function playbackTick(state: TransportState, now: AudioSeconds): number | null;
declare function planWindow(
  state: Extract<TransportState, { status: 'playing' }>,
  range: AudioTimeRange,
  options: PlaybackOptions
): readonly VoicePlan[];

interface AudioPort {
  ensureReady(): Promise<Result<void, AudioError>>;
  now(): AudioSeconds;
  schedule(run: RunId, voices: readonly VoicePlan[]): Result<void, AudioError>;
  cancelRun(run: RunId, at: AudioSeconds): void;
  stopAll(at: AudioSeconds): void;
  dispose(): void;
}
```

`AudioTimeRange` は半開区間 `[from,to)` と、再生開始直後の区間かどうかを持つ。`PlaybackOptions` は再生開始時の持続音を発音する方針等を持つ。Voice IDはRun IDとNote IDから衝突なく決める。同じ周波数の重複音も別voiceとする。

音声の正本クロックは `AudioContext.currentTime`。tickと秒の変換はテンポマップを用いる。再生ヘッドと発音計画はこのクロックから求め、描画の `requestAnimationFrame` は時刻の通知だけに使う。[Web Audioの時刻定義](https://www.w3.org/TR/webaudio/#dom-baseaudiocontext-currenttime)

ランタイムは、計画済み区間の終端から先へ短い先読み区間を追加する。タイマーは先読みを起動する手段であり、1回のcallbackを1拍と数えない。各voiceの開始・終了は音声側に予約する。初回区間では、開始ヘッドに重なっているノートを残りの時間だけ予約する。

停止・シーク・プロジェクト切替はRunを無効化し、予約済みの未来音も含めて解除する。古い非同期完了やタイマーはRun IDで無視する。再生開始直前の `ensureReady` 成功後にクロックを取得し、失敗時は停止のままとする。自然終端は最後のノート終端とし、空のProjectは停止状態を保つ。テンポマップは最後のテンポを後続時刻へ適用する。

`schedule` は同じRun/Voice IDの再送で多重発音しない。`cancelRun`、`stopAll`、`dispose` は冪等とする。`cancelRun` に未来の時刻を渡した後でも、より早い時刻で切り直せる。試聴も独立Runのvoiceとして予約し、押している間鳴らす。voiceの予約には終了時刻が要るので、長い上限の長さで予約し、離したときに止める。離した時点で下限の長さに達していなければ、達するまで鳴らす(`AuditionRequest` の `stop.mode = 'finish'`)。素早いクリックでも音高を確認できるようにするためである。キャンセルでは直ちに切る(`'cut'`)。下限まで鳴らしている音も、次の試聴・再生開始・解放で切る。短いリリースを含む音源パラメータは設定値とする。

非表示タブ・失焦でジェスチャと再生を停止し、AudioContextのsuspendや先読みの枯渇を検出しても停止する。バックグラウンドの連続再生を初期保証には含めない。

**契約テスト C07:** fake clockで一定テンポ・テンポ変更点の相互変換、ヘッド途中の持続音、区間境界のノート、同時和音・同音重複、予約の重複防止、停止後の未来音の不発、再生初期化失敗、古いRunの完了無視、未来の時刻を渡した `cancelRun` の切り直しを検証する。実ブラウザでは開始・終了・停止を短い音で確認する。波形の美しさは契約に含めない。

### 7.8 project-json / FilePort: 情報を失わず保存する

```ts
declare function decodeProject(text: string): Result<ProjectLoad, ProjectLoadError>;
declare function encodeProject(project: Project): Result<string, ProjectSaveError>;

interface MidiFileOpenPort {
  open(kind: 'midi'): Promise<Result<OpenedFile | null, FileError>>;
}
interface FilePort extends MidiFileOpenPort {
  open(kind: 'project' | 'midi'): Promise<Result<OpenedFile | null, FileError>>;
  save(file: SaveFile): Promise<Result<'saved' | 'cancelled', FileError>>;
}
```

`ProjectLoad` はProjectとdiagnostics、`OpenedFile` は名前と所有権を渡されたbytes、`SaveFile` は推奨名・MIME型・bytes。ファイルの選択・保存ダイアログとJSON/SMFの解釈を分離する。portはブラウザのFileやTauriのパスを公開型へ出さない。

現在は狭い契約である `MidiFileOpenPort` を注入し、`open('midi')` と読込結果の原子的な反映に必要な経路だけを実装している。JSON codec、`FilePort` の `open('project')`・`save` はP1で実装する。未提供の操作はUIに出さない。

マスターの拡張子は `.tonnetz.json`。第5節のProjectを保存し、ノートの座標、基底と生成元の定義、音律、PPQ、トラック、ベロシティ、テンポ・拍子を保持する。周波数・ピッチクラス・描画座標・強調は再計算する。読込時に現在の表示Xからノートの代表元を取り直さず、保存された座標をそのまま復元する。形式のバージョンは必須とする。

デコードは構文解析、バージョン判定、対応済み旧版があれば純粋な移行、構造・参照整合性の検証を終えてからProjectを返す。未知の新バージョンは拒否する。codecが扱える有効な音律と現在のUIが編集できる音律は別であり、applicationは編集能力を確認してから状態を置き換える。途中まで読み込んだProjectを現在の編集状態へ反映しない。

読込成功時は新しいProjectとして置き換え、再生・ジェスチャを終了し、選択・履歴をリセットする。未保存の音楽編集があるときの置換はアプリ内で確認する。キャンセル・失敗時は現在のProjectを保持する。ブラウザ初期実装はファイル選択とダウンロードで成立させ、特定ブラウザの直接ファイル書込APIを必須にしない。

**契約テスト C08:** `decodeProject(encodeProject(p))` が座標・音律・IDを含めて元のProjectと意味的に一致する。不正JSON、未知バージョン、参照切れをcodecが拒否し、UI非対応音律の編集開始をapplicationが拒否する。形式改訂時には旧版fixtureの移行を追加する。失敗・キャンセル時に現在の編集状態が失われないことを、ファイルportをfakeにして検証する。

### 7.9 smf: MIDIファイルを交換する

```ts
declare function importMidi(bytes: Uint8Array, options: MidiImportOptions): Result<MidiImport, MidiImportError>;
declare function exportMidi(project: Project, options: MidiExportOptions): Result<MidiExport, MidiExportError>;
```

`MidiImport` は新しいProjectとdiagnostics、`MidiExport` はbytesとdiagnostics。`MidiImportOptions` には採用する基底、読込開始時にその基底と現在の表示設定から作った `RepresentativeProjection`、ID生成用の決定的なseed/prefixを明示的に渡す。音高の逆写像はpitchモジュールへ委譲し、SMFアダプタに別の代表元選択を実装しない。同じbytes・optionsからは同じProjectを返すが、表示射影が変われば座標の異なる結果になり得る。`MidiExportOptions` は音高変換方針と、損失の扱いを指定する。既定は厳密変換であり、非対応音高はエラーとする。

`importMidi` は実装済みで、`exportMidi` はP1で実装する。読み込み、元のテンポ・拍子での再生、時刻に応じた3領域の強調を一続きの操作として提供する。

初期の対応範囲を次に限定する。

- SMF format 0/1、PPQ方式。format 2とSMPTE時間方式は型付きエラーとする。
- ノート、ベロシティ、テンポ、拍子、トラック名・チャンネルを扱う。読込は標準の12平均律Projectを新規作成する。
- PPQとノートのtick位置を保持する。note-on velocity 0はnote-offとして扱う。同一トラック・チャンネル・音高に重なるnote-onはFIFOで対応付ける。
- 未対応のCC、Program Change、Pitch Bend、SysEx等は黙って処理済みにせず、種類・件数をdiagnosticsに出す。sustain等を落とすと再生結果が変わる可能性も示す。初期版は任意のMIDIを無損失で往復するエディタとはしない。
- 補正できるデータは読み込み、種類ごとの件数と最初の位置を警告のdiagnosticsに出す。長さ0のノートは1 tickにする。対応するnote-offのないノートは、そのSMFトラックの最後のイベントの時刻で閉じる(同じ時刻なら1 tick)。同じtickの異なるテンポ・拍子はファイルの後の値を採る。これは実際の再生機の振る舞いに合わせた補正で、実ファイル394件のうち50件がこれらに該当した。
- RIFFで包んだRMID形式は、`data` チャンクのSMFを取り出して読む。
- 構文を解析できないデータ、format 2、SMPTE時間方式、対応範囲外のPPQは読込エラーとする。
- 書出しはformat 1とし、テンポ・拍子用トラックとノート用トラックを分ける。同tickでは同音のnote-offを次のnote-onより先に配置する。
- MIDIには格子座標・基底・表示設定を格納しない。MIDI再読込で座標の完全一致は保証せず、第4.4節の代表座標を再構成する。マスターの代用にはしない。
- 同一チャンネル・同一音高の時間的な重複は、SMFでvoiceの対応を一意に表現できないため、厳密書出しで拒否する。結合・別チャンネルへの展開は将来の明示的な変換方針とする。

SMFトラックとチャンネルの組を編集トラックへ割り当て、チャンネルごとの役割を黙って混ぜない。全トラックを保持し、分析表示を全体／対象トラックに切り替える最小のUIを用意する。表示対象の切替は再生対象の変更とは別に扱い、曲全体の再生を基本とする。編集対象を切り替えるUIはP1、トラックの作成・削除・並べ替え等はP2とする。それまでの暫定として、読み込んだ曲への入力先は打楽器でない先頭のトラックとする。分析表示を別のトラックに絞っていると、入力したノートは画面に表れない。GM打楽器チャンネルは音高入力と意味が異なるため、初期のトネッツ分析・編集対応外として画面で明示し、音高を持つトラックの表示に混ぜない。打楽器のデータは保持するが、初期の簡易音源では再生対象外とし、その制限も表示する。

**契約テスト C09:** format 0/1、複数トラック、異なるPPQ、テンポ変更、velocity 0、同tickの終了・開始、重複note-on、SMPTE拒否をfixtureで検証する。長さ0、未終了ノート、同tickのテンポ・拍子の競合の補正と警告、RMIDの展開も検証する。対応範囲の `export -> import` で音高・開始・長さ・ベロシティ・テンポ・拍子が一致する。座標が失われるケースには必ずdiagnosticsがあり、非12平均律・範囲外音高・曖昧な重複を黙って丸めない。

C09の読込側はC06・C07・C12と接続し、既存曲の読み込み、テンポ／拍子変化を含むシーク・再生、ヘッド上のノート集合と発光の一致を検証する。未対応イベントの通知、打楽器のデータ保持と分析・再生対象からの除外、読込失敗・キャンセル時の現状維持も対象とする。書き出しと往復変換のテストはP1で追加する。

### 7.10 config / ConfigStoragePort: カスタマイズを境界化する

```ts
declare function resolveConfig(defaults: AppConfig, userInput: unknown): ConfigResolution;
declare function applyConfigPatch(config: AppConfig, patch: ConfigPatch): Result<AppConfig, readonly ConfigIssue[]>;
declare function resolveNoteStyle(input: NoteStyleInput, theme: ThemeConfig): NoteStyle;

interface ConfigStoragePort {
  read(): Promise<Result<unknown, ConfigStorageError>>;
  write(config: AppConfig): Promise<Result<void, ConfigStorageError>>;
}
```

`ConfigResolution` は検証済み設定とdiagnostics。起動時の不正なユーザー設定は項目ごとに既定値へ戻し、無効な箇所を通知する。設定画面からの更新はパッチ全体を検証して原子的に適用する。単純なspreadで入れ子の既定値を消さない。

`NoteStyleInput` は音高・座標・選択・本発光・サブ発光・プレビュー等、`NoteStyle` は塗り・輪郭・発光・線種。色の計算はピュアな関数とし、SVGやCSSを参照しない。

**契約テスト C10:** 部分設定からの既定値補完、不明キー・未知バージョン、無効なズーム・比・OKLCH値、競合キーバインドを検証する。テーマ変更でProject・座標が変わらない。本発光が基底色に従い、サブ発光や選択が区別される。保存失敗時も現在の有効な設定を使って編集できる。

### 7.11 MidiInputPort / step-input: 外部デバイスから入力する

```ts
interface MidiInputPort {
  connect(deviceId: string): Promise<Result<void, MidiDeviceError>>;
  subscribe(listener: (event: MidiInputEvent) => void): () => void;
  listDevices(): Promise<Result<readonly MidiDeviceInfo[], MidiDeviceError>>;
  disconnect(): void;
}
declare function reduceStepInput(state: StepInputState, event: MidiInputEvent, context: StepInputContext): StepInputTransition;
```

デバイス列挙に対応状況・許可状態も含める。Web MIDIの非対応や拒否はファイル編集を妨げない。アプリ起動だけで接続許可を要求せず、デバイス入力の有効化から開始する。

`MidiInputEvent` はデバイスID・チャンネル・ノート・ベロシティ・受信時刻を持つ正規化したnote-on/off、接続喪失。初期はリアルタイム録音ではなくステップ入力とする。入力後の編集ヘッドが「始点に残す」のときは同じヘッドに既定長で入力し、「終点に移動」のときは最初のnote-onから全鍵を離すまでを1和音として、最後のnote-offで一度だけヘッドを進める。

`StepInputContext` に対象トラック・編集ヘッド・音律・設定・ID供給値を渡す。受信時刻を楽曲のtickへ暗黙に変換しない。接続喪失・停止・入力後の編集ヘッドの設定変更では保持状態と試聴を解除する。生MIDIバイトをapplicationへ漏らさない。

**契約テスト C11:** velocity 0、和音、同音再打鍵、チャンネル分離、接続喪失、全鍵解放時の一度だけの前進、許可拒否・未対応をfake入力で検証する。実機接続は別途手動チェックとして残す。

### 7.12 runtime: 組み立てとライフサイクル

```ts
interface EditorController {
  getSnapshot(): AppSnapshot;
  subscribe(listener: () => void): () => void;
  dispatch(intent: EditorIntent): void;
  dispose(): void;
}
declare function createEditor(initial: EditorInitialState, ports: EditorPorts): EditorController;
```

`EditorPorts` は音声・ファイル・設定・必要なフェーズのMIDI入力・ID生成をまとめた注入対象。`EditorIntent` はジェスチャ、編集、シーク、再生・停止、Undo/Redo、表示・設定変更、読込・保存を区別した意味的な要求。`AppSnapshot` は不変のEditorState、描画用のScene、再生・ジェスチャ・読込の状態、Undo/Redoの可否、通知を持つ。ジェスチャ中はSceneのヘッドだけが動き、EditorStateの編集ヘッドは確定まで変わらない。

`getSnapshot` は更新がない間は同じ参照を返す。購読解除は以後の通知を止める。`dispose` はタイマー・購読・予約音・試聴をすべて解除し、冪等とする。ファイルや音声の非同期完了は操作IDで照合し、古い読込結果や再生開始結果で新しい状態を上書きしない。

ランタイムは可変の現在値を所有するが、過去のsnapshotを書き換えない。UIの再マウントやReact Strict Modeで音源・購読が二重起動しないライフサイクルにする。

**契約テスト C12:** subscribe/unsubscribe、snapshot参照の安定、失敗通知、dispose後の無通知・無発音、古い非同期結果の破棄、連続する再生・停止・読込の順序をfake portで検証する。試聴は、押している間の保持、離したときの下限、キャンセル・次の試聴・再生開始・解放での停止を確認する。ジェスチャ中のヘッドがSceneにだけ表れ、キャンセルとUndoで押す前の位置へ戻ることも確認する。

## 8. カスタマイザビリティの方針

### 8.1 値の置き場所

値を「不変の定義」「アプリ設定」「プロジェクトの音楽的意味」に分ける。最初から編集UIを作る必要はないが、設定を使うモジュールへ明示的に渡す。

| 分類 | 内容 | 扱い |
| --- | --- | --- |
| プロトコル・数学上の定義 | MIDIのノート・チャンネル範囲、対数・単位の変換 | 名前付き定数。ユーザー設定にはしない |
| 音楽データ | 音律、基底と2・3生成元への対応、基準周波数、PPQ、テンポ・拍子 | Projectの値。表示テーマや図のシアーで更新しない |
| 操作設定 | キーマップ、スナップ、既定長、入力後の編集ヘッド、ドラッグ閾値 | `InteractionConfig`。初期は既定設定の注入、後で編集UIを追加 |
| 表示設定 | 表示基底・シアー、縦横倍率の範囲、ノード径、ラベル、辺、余白、領域幅、表示有無 | `ViewConfig`。基底・シアーは新規入力の表示Xによる代表選択にも影響する。既存ノートは更新しない |
| 配色 | OKLCHパレット、発光、背景、輪郭、サブ発光 | `ThemeConfig`。CSS変数も同じ設定から生成 |
| 音声 | 波形、ゲイン、エンベロープ、試聴の下限と上限の長さ、先読み幅・周期 | `AudioConfig`。音楽上のノート長と音源のリリースを混ぜない |
| テスト用の値 | 数値計算の許容誤差、境界ケースのfixture値 | テストの名前付き定数。製品の音楽データに混ぜず、UXの数値評価とは切り離す |

既定値は `composition/defaults` に集約し、`as const satisfies ...` 等で型検査する。CSS、テスト、変換関数に同じ値を重ねて直書きしない。ロジックの意味を持つ数値には名前・単位・根拠を付ける。式の0/1や添字まで無意味に定数化する必要はない。

### 8.2 初期値

以下は現在の既定値。値を変更するときは、既定値と該当契約テストを更新する。値の調整だけで解決しない場合は、操作や表示の設計自体も見直す。

| 定数・設定名 | 初期値・意味 |
| --- | --- |
| `DEFAULT_PPQ` | 960 tick/四分音符 |
| `DEFAULT_TEMPO_BPM` | 120 |
| `DEFAULT_METER` | 4/4 |
| `DEFAULT_ORIGIN_MIDI_NOTE` | 60=C4。HzはA4=440Hzとの関係から計算 |
| `DEFAULT_GENERATOR_STEPS` | `[3,4]` |
| `DEFAULT_BASIS_GENERATORS` | 2・3指数の生成元 `[(5,-3),(-6,4)]`。基底の意味を保存するための値で、同調性による代表選択には使わない |
| `DEFAULT_TONNETZ_HORIZONTAL` | `[4,-3]`。初期表示の横方向。実際の代表選択には現在の表示射影を使う |
| `DEFAULT_NOTE_LENGTH_QUARTERS` | 1/4四分音符=16分音符 |
| `DEFAULT_SNAP_QUARTERS` | 1/4四分音符 |
| `MIN_NOTE_DURATION_TICKS` | 1 |
| `DEFAULT_VELOCITY` | 96 |
| `DEFAULT_HEAD_AFTER_INSERT` | `drag-start`。始点に残す |
| `DEFAULT_DRAG_THRESHOLD_PX` | 4 CSS px |
| `DEFAULT_PITCH_ROW_HEIGHT_PX` | 半音あたり16 CSS px |
| `DEFAULT_PIXELS_PER_QUARTER` | 120 CSS px |
| `DEFAULT_AUDITION_MIN_SECONDS` | 0.3秒。短いクリックでも鳴らす下限 |
| `DEFAULT_AUDITION_MAX_SECONDS` | 60秒。押し続けても鳴らす上限 |
| `DEFAULT_SCHEDULE_AHEAD_SECONDS` | 0.1秒 |
| `DEFAULT_SCHEDULER_INTERVAL_MS` | 25 ms。先読み幅より短いことを検証 |
| `createDefaultTheme()` | ダーク。音階内外を明暗で分ける配色から開始 |

### 8.3 設定UIへの移行

現在UIに出している設定は、入力後の編集ヘッド、スナップのON/OFFと間隔、時間ズームである。3連符等を含むグリッドの変更と縦横の倍率はP1で扱う(第10.2節)。それ以外は次の項目を順次追加する。

- キーバインド: コマンドIDに対して割り当て、フォーカス文脈と競合を検証する。
- 配色: ダイアトニック、クロマチック色相環、調性、3つのdim7群等を選べるデータ駆動の方式とし、OKLCHで調整する。[CSS Color仕様](https://www.w3.org/TR/css-color-4/)
- 色の割当: ノートの色(トラック、ピッチクラス、ベロシティ等)と、発光の色(ノートの色、ピッチクラスの色の強調等)を選べるようにする。単色の発光は選択肢にしない。ピッチクラスへの色の割当の選択肢にスケールを含める。対象スケールの定義もデータとして扱う。
- レイアウト: 境界ドラッグによる幅変更、鍵盤・トネッツ図の非表示。非表示でもモデルや操作契約は変えない。
- 図形: 表示基底・ノード形・辺の表示。音楽的な基底・音律の変更とは別画面・別操作にする。図の左右の向きは既定のプリセットの選び方の問題で、プリセットを選ぶときに判断する。現在の `[4,-3]` では長3度が左上へ伸び、モック画像と左右が反転している。`DEFAULT_TONNETZ_HORIZONTAL` を `[-4,3]` にすれば揃う。

設定の追加は任意のコード実行プラグインを意味しない。最初は検証可能なデータと組込みの方針IDで表現する。設定スキーマにもバージョンを付け、マスターとは別に移行する。

## 9. 契約の検証と利用者による確認

### 9.1 契約をテストで保証する手順

各モジュールは次の順序で作る。

1. 公開型・前提条件・成功／失敗時の振る舞いを定義する。
2. 既知の入出力、境界、失敗時の無変更、所有権・不変性について契約テストを書く。
3. 最も単純な実装で通す。公開契約から見えない実装詳細は自由に変更してよい。
4. 実際の操作列でモジュールを接続し、単独テストで見落とす境界を検証する。

| 層 | 主な検証 | 方針 |
| --- | --- | --- |
| core | C01〜C04、時間の変換 | Node環境のVitestでDOMなしに実行 |
| 数学・不変性 | 座標と音高、逆写像、行列の往復、Undo/Redo | fast-checkで負座標・境界・整数範囲を含め、失敗seedを保存 |
| application | C05〜C07、C10〜C12 | fake clock・fake portと操作列で決定的に検証 |
| I/O | C08〜C09、各portのライフサイクル | 正常・異常fixtureと共通契約suite。外部ライブラリの型を期待値にしない |
| ブラウザ | 作成・領域外ドラッグ・キャンセル・削除・Undo/Redo・ズーム・再生停止・MIDI読込からの分析表示 | Playwrightで少数の重要経路を実行 |
| 利用者による確認 | 間接編集、既存曲の分析表示、再生・シーク、スクロール・ズームの使い心地 | 利用者本人が実際に触って確認する。数値評価は行わず、その後の設計判断はフィードバックに基づく |

期待値は別の同じアルゴリズムをテスト側に書いて計算しない。既知の和音・格子点・MIDI fixtureと、独立した数学的性質を使う。harmonic-matrixの `P=2,Q=3`、12平均律の `(p,q)=(12,19)` 等は回帰例に使うが、参考リポジトリをテストの実行時に呼び出さない。

チェック用スクリプトは `typecheck`、`lint`、`test:contracts`、`test:properties`、`test:e2e`、`build` で、`npm run check` がE2E以外をまとめて実行する。モジュールを増やした時点で該当する契約テストを必須にする。CIは未設定で、設定するときは型・lint・契約・性質・ビルドと重要なChromium E2Eを実行し、後続でFirefox/WebKitとネイティブ実機を追加する。網羅率の数字より、公開契約の漏れと失敗経路を重視する。

### 9.2 利用者による確認

UXと分析用途の有用性は、利用者本人が実際に触って判断する。操作回数、成功率、評点、所要時間比、性能の数値目標を評価条件にせず、定量的な比較実験や追加の評価参加者も求めない。確認する曲や使い方は利用者が選ぶ。エージェント側の評価値や既定の試行回数で、合格・保留・要件への差し戻しを自動決定しない。

機能を提供するときは、実行手順、提供機能、既知の制限を添える。想定した音高・開始・長さに確定する、3領域の位置が一致する、キャンセルで変更されない、停止後に音が残らない、読込曲の時刻と発光が対応する、といった契約上の正しさは自動テスト等で保証する。契約違反の不具合は修正するが、その結果をUXや分析用途の有用性の判定に置き換えない。

受け取ったフィードバックとそれに基づく変更をplan.mdへ反映し、公開契約を変更する場合は契約テストも更新する。concept.mdは利用者が管理する要件の正本として扱う。

## 10. 実装の状況と今後の作業

### 10.1 完成している範囲

PoCは完了し、次の範囲は実装済みである。`npm run check` と `npm run test:e2e` で検証している。

| 範囲 | 内容 | 契約 |
| --- | --- | --- |
| 数学と座標 | 音高モデル、初期基底、表示Xによる代表選択、正逆変換、同じYに並ぶ3領域 | C01〜C03 |
| 編集 | 編集ヘッド、トネッツ図・鍵盤・ピアノロールからの左右のドラッグ入力、ゴースト、入力後の編集ヘッドの設定、単一選択と削除、Undo/Redo | C04、C05 |
| 表示 | 断面、音高の帯、発光と半発光、サブ発光、ノートの色、縦スクロール、時間ズーム、時間軸のドラッグ | C06 |
| 音 | 試聴、再生・停止、再生ヘッドの強調 | C07、C12 |
| MIDI読み込みと分析 | SMF読込と補正、PPQ・複数トラック・テンポ／拍子変化の保持、全体／対象トラックの表示切替、曲中のシーク・縦横スクロール、再生と3領域の強調 | C09の読込側、C06・C07・C12の接続 |

未実装の契約は、C08、C09の書き出し側、C10、C11である。Zodも未導入で、マスターのcodecを実装するときに導入する。

### 10.2 今後の作業

次の段階はP1である。PoCでの修正はここで閉じ、残っている表示スタイルとジェスチャの細かい修正は、第11節で保留中の判断も含めてP1以降で扱う。

| 段階 | 作業と成果物 | 完了条件 |
| --- | --- | --- |
| P1: 保存と最低限の実用編集 | マスター保存・読込、MIDI書き出し、編集対象トラックの切替、ノート移動・リサイズ、範囲選択、矢印キー移動、グリッドの変更(3連符、スウィングを含む)、縦横別の倍率変更、既定長とガイド表示の調整、再生中の表示追従のオン・オフ、基本の設定保存 | C08、C09の書き出し側、C10と既存の契約の回帰が通る。座標を保つ保存往復と、対応MIDIの音楽的な往復を確認 |
| P2: 入力・シーケンサ機能 | MIDIデバイスのステップ入力、トラックの作成・削除等の管理、ベロシティ編集、テンポ・拍子編集、必要な選択操作 | C11、トラック・テンポ境界を含む回帰。外部鍵盤と実機確認 |
| P3: カスタマイズ | キーマップ編集、テーマ・OKLCH配色、色の割当、領域リサイズ・非表示、表示基底設定 | 設定の往復と検証、表示変更で音楽データが変化しないことを保証 |
| P4: 音律の編集UI | 非12平均律、純正律、対数周波数の行配置、対応する鍵盤・入力方針、明示的な音律変更、保存座標の表示。優先度は低く、かなり先に行う(第4.5節) | 投影能力・逆写像不能・MIDI出力方針を利用者が理解でき、座標の意味を保ったまま保存できる |
| P5: スタンドアローン | Tauri採否の検証、ネイティブファイル・必要なMIDI port、CLI、DAWからの起動 | 対象OSで単独起動、CLIによるファイル指定、保存と再読込、REAPER等からの外部エディタ起動を実測 |

P2以降の順序と設計は、利用者のフィードバックに応じて見直す。各段階の完了に、未着手の将来機能のテストを要求しない。

P1のグリッドと倍率は、たいていのピアノロールが備える基本機能として扱う。現在変えられるのは、スナップのON/OFF、1/1〜1/32音符のスナップ間隔、時間方向の倍率だけである。縦の倍率は3領域で共有し(第3.1節)、トネッツ図は行の高さから描くので図の大きさも一緒に変わる。スウィングではグリッドが等間隔でなくなるので、`SnapPolicy` の「tick間隔」と第3.2節の「長さはグリッドの整数倍」の前提を着手時に見直す。左右の矢印キーは現在シークに割り当てているので、ノート移動と両立する割当も着手時に決める。編集対象トラックの切替で、読み込んだ曲の入力先の暫定規則(第7.9節)を置き換える。

性能改善は計測後に行う。9268ノートの曲の再生は、本番ビルドで60fps、開発サーバで30〜40fpsである。Scene生成とSVG描画を分けて測り、まず可視範囲と不要な再計算を確認する。必要ならsceneを維持したままCanvas等へ変更する。ノート探索用インデックス、Worker、差分履歴、描画ライブラリの選定は、契約を変えずに改善できる内部事項として保留する。

デスクトップ化をDAWプラグイン化と同一視しない。初期の目標は外部エディタとしてのファイル指定起動と保存であり、音声のホスト同期、DAW内部の埋込UI、VST/AU、プラグインブリッジは別の要件とする。

辺・三角形からの和音入力、五度圏・半音圏の表示、リアルタイム録音、再生中編集、高品質音源、微分音MIDI出力は、この文書では動作を確約しない。追加時に公開契約と検証課題を定義し、既存の座標・時間・編集契約に接続する。

## 11. 未合意のまま採っている重要な設計判断

この節は、エージェントが利用者の指示も合意もなく決めて採用している判断を、利用者が一度に確認するための一覧である。本文に紛れた判断は利用者の確認をすり抜けるので、ここに集める。設計の記録ではないので、合意された判断はここに残さない。

運用規則は次のとおり。

1. **載せるもの:** エージェントが決めた判断のうち、利用者に見える振る舞い、音楽データの結果、または後の設計を縛るもの。
2. **載せないもの:** 利用者の指示や合意に由来するもの、それらから一意に導かれるもの、内部実装の選択、些事。前の3つは本文に書く。些事を載せないのは、重要な判断が埋もれないようにするためである。
3. **載せ方:** 判断の内容は本文に書き、ここには要約、理由、本文の節を書く。必要に応じて対抗案と影響する範囲も書く。本文へ書く変更と同じ変更でここへ載せる。コードにだけ入った判断も、見つけたら本文に書いて載せる。
4. **実装者:** `memos/` を編集しない実装者は判断を報告に書き、計画を更新する者が転記する。
5. **決め方:** 設計や実装の作業中に判断に迷ったら、利用者に逐一聞かずに決めて進め、ここに記録する。行は増えてよい。
6. **件数:** 上限は設けない。しばらく使ってみないと判断できないものは、保留のまま残してよい。未決の件数が多いことを理由に実装や追加を止めない。増えすぎたら重要度順に整理する。未決のままでは進められない事項があるときは、利用者に判断を求める。
7. **消し方:** 利用者が合意したら行を消し、本文はそのまま残す。却下されたら本文と実装を直し、行を消す。
8. **番号:** 消した番号は再利用しない。

| ID | 判断 | 理由 | 対抗案・影響 | 本文 |
| --- | --- | --- | --- | --- |
| U14 | 同じ色の発光に半発光を重ねても特別扱いしない。ノードの塗りは変わらず、帯だけ濃くなる。描画を見た利用者の判断を、P1以降まで保留する | 規則を増やさないため | 対抗案: 半発光に明るい色を使う。影響: ノードの半発光のスタイルだけ | 第3.4節 |
| U15 | ピアノロールの基準時刻を、向きによらず `floor` に揃える | クリックのセルと同じ位置になり、押した時点でヘッドの位置を決められるため | 対抗案: `nearest` に揃える。クリックのノートと押したセルがずれる。影響: 第3.2節、C05 | 第3.2節 |
| U16 | `drag-end` でドラッグ閾値を超えるまではヘッドを動かさず、クリックでは離したときにノートの終端へ動かす | 押しただけで既定長の先へヘッドが跳ぶと、左ドラッグでヘッドが逆向きに跳ぶため | 対抗案: 押した時点から既定長の終端へ動かす。影響: 第3.3節、C05 | 第3.3節 |
