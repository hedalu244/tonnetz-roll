# Tonnetz Roll 公開型と契約

この文書は公開APIの型、成功・失敗時の振る舞い、契約テストの保証を定める。全体の案内は [plan.md](plan.md)、仕様は [spec.md](spec.md)、基本設計は [design.md](design.md) を参照する。

<a id="section-7"></a>
## 7. 公開契約と契約テスト

型とシグネチャの正本は各モジュールの `index.ts` である。ここには設計の材料になる主要なものと、型だけでは分からない保証を書く。実装済みの範囲では、契約テストの項目もテストコードを正本とし([第12節](plan.md#section-12))、番号と保証の要約だけを書く。テストは `tests/contracts/` と `tests/properties/` に契約番号から始まる名前で置く。

シグネチャに登場する入出力は、portのハンドルを除きdeep readonlyなDTOとする。`Point`、`Rect` はCSSピクセルの点・矩形を表す。エラーは機械判定可能な `code` と対象・理由を持ち、表示文言から分岐しない。

<a id="section-7-1"></a>
### 7.1 model: 正しい値を構築する

```ts
declare function validateProject(input: unknown): Result<Project, readonly ValidationIssue[]>;
declare function makeNote(input: NoteInput, project: Project): Result<Note, NoteError>;
declare function makeTick(input: number): Result<Tick, ValueError>;
declare function makeDuration(input: number): Result<TickDuration, ValueError>;
declare function nextTrackColor(tracks: readonly Pick<Track, 'color'>[], palette: readonly [OklchColor, ...OklchColor[]]): OklchColor;
```

`NoteInput` は `Note` と同じフィールドを持つ未検証の値、`ValidationIssue` は `path/code/message`。`nextTrackColor` は新しいトラックに与える色を、既定の色の並び(テーマの `trackPalette`)のうち `tracks` が使っている数の最も少ない色(同数なら並びの先の色)として返す。色は4成分の完全一致で数える([spec 第3.9節](spec.md#section-3-9))。Projectの参照整合性まで検証する。音律の数学的妥当性と、現在のUIでその音律を編集できるかは区別する。想定内の不正データで例外を送出しない。

**契約テスト C01:** 負の時刻、長さ0、非有限値、安全整数超過、重複ID、存在しないトラック、2と3の指数以外の項目を持つ音高、`tuning` 以外の項目を持つ音楽空間(前の形式の `basis` を含む)、無効な比・テンポを拒否する。音楽データの妥当性と表示射影の妥当性は別に検証する。正常値は検証しても意味が変わらず、入力を変更しない。[第5.4節](spec.md#section-5-4)の3つのマップの不変条件も検証し、空配列と途中から始まるマップを受理し、未指定区間へイベントを補わない。調号の余分なフィールドや未対応のスケール種別は受け付けない。

<a id="section-7-2"></a>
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

declare function resolvePitch(space: MusicalSpace, pitch: PythagoreanMonzo): Result<ResolvedPitch, PitchError>;
declare function inspectPitchSpace(space: MusicalSpace): Result<PitchCapabilities, PitchError>;
declare function monzoLog2Sizes(space: MusicalSpace): Result<MonzoForm, PitchError>; // 2と3が鳴るlog2の大きさ
declare function samePitchPeriod(space: MusicalSpace): Result<PythagoreanMonzo, PitchError>; // 12平均律は (19,-12)
declare function representGridStep(
  space: MusicalSpace,
  stepFromOrigin: number,
  projection: RepresentativeProjection
): Result<PythagoreanMonzo, PitchMappingError>;
declare function stepOffset(
  space: MusicalSpace,
  steps: number,
  projection: RepresentativeProjection
): Result<PythagoreanMonzo, PitchMappingError>;
declare function buildPitchSystem(space: MusicalSpace, definition: PitchSystemDefinition): Result<PitchSystem, PitchSystemError>;
declare function describeStep(system: PitchSystem, step: number, scale?: ScaleDefinition | null): Result<StepInfo, PitchSystemError>;
declare function spellPitchClass(system: PitchSystem, pitch: PythagoreanMonzo): string | null;
declare function fifthChainRange(space: MusicalSpace): Result<Readonly<{ length: number; minStart: number; maxStart: number }>, PitchError>;
declare function closeFifthChain(space: MusicalSpace, pitch: PythagoreanMonzo, start: number): Result<PythagoreanMonzo, PitchError>;
declare function formatPythagoreanPitchClass(pitch: PythagoreanMonzo): Result<string, PitchError>;
type IntervalName = Readonly<{
  direction: 'up' | 'down';
  number: number;     // 度数。1以上の安全な整数(複音程を含む)
  alteration: number; // 性質。度数の類の基準(完全か長)からのずれ
}>;
type IntervalNameError = Readonly<{ code: 'InvalidIntervalName' | 'OutOfRange'; message: string }>;
declare function nameInterval(interval: PythagoreanMonzo): Result<IntervalName, IntervalNameError>;
declare function intervalFromName(name: IntervalName): Result<PythagoreanMonzo, IntervalNameError>;
declare function isPerfectIntervalNumber(number: number): boolean; // 1・4・5度の類
declare function standardPitchClassInfo(pitchClass: number): Result<PitchClassInfo, PitchSystemError>;
declare function standardScaleName(scale: ScaleDefinition): Result<string, ScaleError>;
declare function scalePitchClasses(scale: ScaleDefinition): Result<readonly PitchClass[], ScaleError>;
```

`PitchSystemDefinition` は音名の基準(周波数・周期内の類・オクターブ)と編集可能な周波数範囲を持つ。`PitchSystem` は1stepの対数周波数、周期のstep数、編集可能な整数step範囲を返す。離散stepのない音律ではこれらをnullとする。`describeStep` は周期番号・周期内のstep・音名・鍵の形・色の添字・スケールの所属を返す。未対応の命名や配色の情報はnullとし、音律を12平均律へ丸めない。原点が基準の整数stepに一致しない12等分律でも体系の生成は成功する。

`resolvePitch` はharmonic-matrixと同じ乗法モデルを対数領域で解釈する([design 第4.1節](design.md#section-4-1))。等分律のステップ `generatorSteps[0]·two + generatorSteps[1]·three` は整数演算で求める。純正律では `stepFromOrigin = null`。計算範囲外、逆写像不能、標準鍵盤非対応はそれぞれ区別する。`samePitchPeriod` は等分律で同じ音高になる最小の差を返し、離散ステップのない音律では `NoDiscreteSteps` とする。

`representGridStep` は整数の目標ステップを保ちながら、与えられた表示射影で原点とのX差が最小の音高を返す。同距離では小さい表示Xを選ぶ。同音周期のX差が0または数値的に判別不能になる射影、到達不能な音高は型付きエラーとする。浮動小数点の境界判定には、横倍率で規則が変わらないよう正規化した名前付きの数値許容差を使う。

`stepOffset` は音高を整数の `steps` だけ動かす指数の差分を返す。正の値は `representGridStep` の結果を差分として使い、負の値は正の値の差分の符号を反転する(`-0` は作らない)。`0` は零ベクトルを返す。ジェスチャ中はジェスチャ開始時の射影を使う。

`spellPitchClass` は、原点がCの12平均律の体系で、音高の五度圏の位置 `three + 1` から綴りの音名(オクターブなし)を返す。文字は `FCGDAEB` の位置を7で割った余り、変化記号の数は7で割った商(正は♯、負は♭)で、4つまでは記号を重ね、5つ以上は `B♯×5` のように書く。ほかの体系では `null` を返す([spec 第3.18節](spec.md#section-3-18))。

`formatPythagoreanPitchClass` は同じ文字と変化記号の規則を、音律によらない原点Cの相対的な綴りとして返す。`fifthChainRange` は同音周期の3の指数の絶対値を `length`、`min(-1,6-length)` を `minStart`、`-1` を `maxStart` として返す。`closeFifthChain` は音高に同音周期の整数倍だけを加え、3の指数が `[start,start+length)` に入る一意の座標を返す。`start` は安全な整数ならスライダーの範囲外も受ける。離散ステップのない音律は `NoDiscreteSteps`、閉じる長さが0、不正な指数や安全整数に収まらない結果は `OutOfRange` とする。入力を変更せず、DTOを凍結する。C02は12平均律の6段階の既知の綴り、17・19・31平均律、負の指数、同音の座標と周期移動での同じ結果、音高の保存、境界とエラーを保証する。

`nameInterval` は3-limitの音程を方向・度数・性質に名付け、`intervalFromName` はその逆を返す。規則は[design 第4.6節](design.md#section-4-6)の音程の名前のとおりで、音律によらない(綴りの名前である)。`nameInterval` は1度を常に上行で返し、指数や度数が安全な整数に収まらなければ `OutOfRange` とする。`intervalFromName` は度数が1未満か安全な整数でない、性質が安全な整数でない名前を `InvalidIntervalName`、結果が安全な整数に収まらなければ `OutOfRange` とする。下行の1度は上行の性質を逆にした音程と同じになる。結果は凍結し、入力を変更しない。

`scalePitchClasses` は標準調号を検証し、[第5.4節](spec.md#section-5-4)の規則で所属音を昇順・重複なしで返す。

MIDIの変換は独立した `core/midi` から公開し、使用箇所を[design 第4.5節](design.md#section-4-5)の境界に限る。

```ts
declare function pitchFromMidi(space: MusicalSpace, note: MidiNote, reference: MidiPitchReference, projection: RepresentativeProjection): Result<PythagoreanMonzo, MidiPitchMappingError>;
declare function pitchToMidi(space: MusicalSpace, pitch: PythagoreanMonzo, reference: MidiPitchReference): Result<MidiNote, MidiPitchMappingError>;
```

`MidiPitchReference` は基準ノート番号・周波数と数値計算誤差用の許容差を持つ。初期値はA4=69、440Hz。許容差は浮動小数点誤差用であり、微分音を勝手に半音へ丸めるためには使わない。対応は全半音へ到達可能な12平均律に限定する。`pitchFromMidi` はMIDI音高を目標stepへ変換し、表示射影を明示的に渡して `representGridStep` を使用する。未対応音律、到達不能、無効な表示射影を区別する。`pitchToMidi` は任意の保存済み座標を変換し、表示上の代表へ書き換えない。

```ts
type MidiControlMessage =
  | Readonly<{ type: 'control-change'; controller: number; value: number }>
  | Readonly<{ type: 'program-change'; program: number }>
  | Readonly<{ type: 'pitch-bend'; value: number }>; // 0〜16383、8192が中央
declare function compactMidiControls(messages: readonly MidiControlMessage[]): readonly MidiControlMessage[];
```

`compactMidiControls` は1つのチャンネルへ届いた制御のメッセージの列を、同じ順に当てると元の列を全部当てたのと同じチャンネルの状態になる短い列に縮める。規則は[design 第13.3節](design.md#section-13-3)の保持イベントの追いかけのとおりで、値の範囲は確かめない(呼び出し元が確かめる)。縮めた列をもう一度縮めても同じ列になる。入力を変更せず、結果を凍結する。C07は既知の列(同じCCの繰り返し、バンクとプログラム、RPNの選択とデータ、SF2のNRPNの累積する選択、CC121の前後、選択のないデータ)を確かめ、性質試験で、全件を1件ずつ当てるチャンネルのモデルの状態が縮めた列と元の列で一致すること、縮めた列に足して縮め直しても一致すること、縮め直しで変わらないことを保証する。

**契約テスト C02:** 周波数比の乗法的な合成、全MIDIノートの `pitchToMidi(pitchFromMidi(n)) = n`、代表元の最小性と決定性、パンと正の横倍率変更での不変性、表示変更で保存済み座標・Undo履歴を書き換えないこと、退化射影と到達不能な音高の拒否、`stepOffset` の差分の正確さと符号反転を保証する。既定の形とJankóで、鍵盤から入れた音の既知の代表(D・E・F・A・C5は `(-3,2)`・`(-6,4)`・`(2,-1)`・`(-4,3)`・`(1,0)`、JankóのC5は `(-18,12)`)を確かめる。回帰例は同音の周期 `(19,-12)`、全整数ステップを覆わない `generatorSteps` の `(5,10)`、純正律の生成元比 `2/1, 3/1`、参照実装の `(12,19)` と `(19,30)`(19平均律で `(-1,1)` は11ステップ)である。12等分・19等分・非離散の体系と整数境界を検証する。綴りの音名は既知の例(`(16,-10)` E♭♭、`(-18,12)` B♯、`(19,-12)` D♭♭、`(13,-8)` F♭、5つ以上の記号)と、原点がCでない体系・19平均律での `null` を確かめる。音程の名前は既知の例(`(0,0)` 上行の完全1度、`(-3,2)` 長2度、`(8,-5)` 短2度、`(5,-3)` 短3度、`(-6,4)` 長3度、`(13,-8)` 減4度、`(2,-1)` 完全4度、`(-9,6)` 増4度、`(10,-6)` 減5度、`(-1,1)` 完全5度、`(18,-11)` 減6度、`(1,0)` 完全8度、`(6,-3)` 短10度、`(-11,7)` 増1度、`(11,-7)` 上行の減1度、`(-22,14)` 重増1度、`(-19,12)` 下行の減2度、`(19,-12)` 上行の減2度)の往復と不正な名前の拒否を、性質試験で指数±200の音程と上行・2度以上の名前の往復を確かめる。所属音は既知の調号と異名同音の調号で検証し、長調と自然短調の一致、スケールが代表座標を変えないことも保証する。

<a id="section-7-3"></a>
### 7.3 geometry: 音楽と画面の座標を対応させる

```ts
type PitchAxis = Readonly<{ referenceHz: number; referenceY: number; pixelsPerOctave: number }>;
type TimeAxis = Readonly<{ originTick: Tick; originX: number; pixelsPerTick: number }>;

type TonnetzAxis = Readonly<{
  interval: PythagoreanMonzo;
  horizontalPosition: number; // 横の位置。1ステップの高さが単位
  drawEdge: boolean;        // 軸の音程を辺として描くか
}>;
type TonnetzShape = Readonly<{
  axes: readonly [TonnetzAxis, TonnetzAxis];
  extraEdges: readonly PythagoreanMonzo[]; // 軸のほかに描く辺
  nodeSize: number; // 最も近いノードの間隔に対する直径の比
}>;
type ResolvedTonnetzShape = Readonly<{
  horizontalForm: MonzoForm;
  deformation: TonnetzDeformation;
  edges: readonly PythagoreanMonzo[]; // 描く軸(軸1、軸2の順)と追加の辺から、前と同じ辺を除いたもの
  nodeSize: number;
}>;
type TonnetzShapeError = Readonly<{
  code: 'InvalidShape' | 'ParallelAxes' | 'ZeroEdge' | 'DegenerateShape' | 'OutOfRange';
  message: string;
}>;
declare function isTonnetzShapeAxes(value: unknown): value is TonnetzShape['axes'];
declare function isTonnetzExtraEdges(value: unknown): value is TonnetzShape['extraEdges'];
declare function isTonnetzNodeSize(value: unknown): value is number;
declare function sameTonnetzEdge(a: PythagoreanMonzo, b: PythagoreanMonzo): boolean; // 同じか符号違い
declare function listRepeatedTonnetzEdges(shape: TonnetzShape): readonly number[]; // 図に引く辺から除く追加の辺の番号(0始まり、昇順)
declare function solveTonnetzHorizontalForm(axes: TonnetzShape['axes']): MonzoForm | null; // 2つの軸の式を解いた h。平行か非有限なら null
declare function resolveTonnetzShape(space: MusicalSpace, shape: TonnetzShape, deformation: TonnetzDeformation): Result<ResolvedTonnetzShape, TonnetzShapeError>; // 変形と組にして退化すれば DegenerateShape

type TonnetzDeformation = Readonly<{ mirrored: boolean; stretch: number; shear: number }>;
declare function isTonnetzStretch(value: unknown): value is number; // 有限の正数
declare function isTonnetzShear(value: unknown): value is number;   // 有限の数

type TonnetzLayout = Readonly<{
  horizontalForm: MonzoForm;
  horizontalScale: number;
  originX: number;
  deformation: TonnetzDeformation;
}>;
type TonnetzTransform = Readonly<{
  origin: Point;
  twoVector: Point;   // 2/1 の画面上の差
  threeVector: Point; // 3/1 の画面上の差
  projection: RepresentativeProjection;
  pitchAxis: PitchAxis;
  originLog2Hz: number;
  log2Sizes: MonzoForm;
}>;
declare function buildTonnetzTransform(
  space: MusicalSpace,
  layout: TonnetzLayout,
  axis: PitchAxis
): Result<TonnetzTransform, GeometryError>;
declare function pitchToPoint(transform: TonnetzTransform, pitch: PythagoreanMonzo): Point;
declare function representativeProjection(transform: TonnetzTransform): RepresentativeProjection;
declare function nearestNodeDistance(transform: TonnetzTransform): number | null; // 画素
declare function tickToX(axis: TimeAxis, tick: Tick): number;
declare function xToTick(axis: TimeAxis, x: number, snap: SnapPolicy): Tick;
declare function stepAtY(axis: PitchAxis, system: PitchSystem, y: number): Result<number, StepAtYError>;
declare function spanFromDrag(
  dx: number,
  scale: number,
  anchor: Tick,
  policy: DurationPolicy,
  alreadyDragged: boolean,
  anchorOffsetPx?: number
): DragSpan;
```

`TonnetzLayout` は表示用横方向と原点、`TonnetzTransform` は検証済みの正則な変換。縦方向は `referenceY - pixelsPerOctave * log2(f/referenceHz)` で拘束する。画面の点から音高への逆変換は持たず、ノードの入力は当たり判定がノードの音高を返す。

`stepAtY` はYに最も近いstepを返し、ちょうど2行の境界では低い音高の行を選ぶ。無効な軸・体系・座標、非離散の体系、編集可能範囲の外は型付きエラーとする。`pixelsPerOctave` は対数周波数1あたりの画素数であり、音律の周期をオクターブに限定しない。

`representativeProjection` は現在の表示の横方向を取り出し、格子原点からのX差を求める不変DTOを返す。画面内の平行移動成分を含めず、図の形は含める。applicationが入力開始時に取得してpitchへ渡す。

`resolveTonnetzShape` は[design 第4.6節](design.md#section-4-6)の形の定義を検証し、2つの軸の式 `h·interval = horizontalPosition` を解いた横の線形形式 `h` と、図に引く辺の並び(`drawEdge` が真の軸の音程を軸1、軸2の順に並べ、追加の辺を続け、前にある辺と同じか符号違いの辺を除いたもの)・ノードの大きさを返す。軸・追加の辺・ノードの大きさの判定は3つの述語と同じ規則で、2つの軸の行列式が0なら `ParallelAxes`、零の追加の辺は `ZeroEdge`、ほかの不正は `InvalidShape`、画面の変換が退化する形(等分律では同音の周期の横の長さ `h·c` が0)は `DegenerateShape`、`h` や変換が有限でなければ `OutOfRange` とする。同じ辺は軸とでも追加の辺どうしでも拒まない。音律の種類やステップ数では拒まない。図に引く辺の並びの順序は辺の番号(`TonnetzEdgeKind`)に対応する。結果は深く読み取り専用で、入力を変更しない。`listRepeatedTonnetzEdges` は、描く軸か前の追加の辺と `sameTonnetzEdge` で同じになる追加の辺の番号を返し、`resolveTonnetzShape` が並びから除く辺と一致する。描かない軸は比べない。形を検証せず、入力を変更せず、凍結した配列を返す。

`buildTonnetzTransform` は `layout.deformation` を、横の形式 `a·(σ·h·horizontalScale + s·pixelsPerOctave·ℓ)`(`σ` は反転の±1、`a` は伸縮、`s` はシアー、`ℓ` は `monzoLog2Sizes`)として `twoVector`・`threeVector` と射影に反映する。縦は変えない。伸縮が有限の正数でない、シアーが有限でない、反転が真偽値でない変形は `GeometryError` とする。伸縮は射影を正の数で倍にするだけなので代表を変えず、反転とシアーは代表を変える。`nearestNodeDistance` は `twoVector`・`threeVector` の張る画面の格子で最も近い2点の距離(画素)をラグランジュ・ガウスの簡約で返し、退化して求められなければ `null` を返す。

C03は5つのプリセットの定義と `h`、図に引く辺の並び(`drawEdge`、追加の辺、同じ辺の除去)、`listRepeatedTonnetzEdges` の既知の番号、直交と正三角形の軸と辺のベクトルが綴りどおりの形と一致すること、辺の角度、誤りの区別と拒否の例、`sameTonnetzEdge` の既知の例、19平均律と純正律での解決、変形の既知の値(反転・伸縮・シアーとその組合せ)、既定の直交の最も近いノードの間隔80 pxを、C02は5つのプリセットと綴りどおりの直交・正三角形の7つの形での代表の既知の値と、反転・シアーのもとでの代表の最小性と決定性、伸縮での代表の不変を保証する。

`SnapPolicy` の丸め方は `nearest`(中点は未来側)と `floor` で、時間軸のシークは `nearest`、ピアノロールの入力の基準時刻は既定で `floor` を使う。`spanFromDrag` は[第3.2節](spec.md#section-3-2)の規則で長さと向きを求める。`alreadyDragged` がtrueなら閾値以内の `dx` もドラッグとして扱い、`reach = dx + anchorOffsetPx` とする。`anchorOffsetPx` は押した点のXから基準時刻のXを引いた値で、ピアノロールの入力だけが渡す。クリックの長さはランタイムが基準時刻のセルまたは[第3.16節](spec.md#section-3-16)の入力設定と記憶から求めて渡す。時刻の0による打ち切りは押した時刻を知る `reduceGesture` の責務とする。数値的に不安定な行列は、名前付きの最小正則性基準で拒否する。

**契約テスト C03:** 変換と逆変換が許容誤差内で往復する。3領域の同一音高が同じYになる。スナップOFFかつ整数で表せる長さでは、時間ズームを2倍にすると同じ `dx` の入力長は半分になる。図の横倍率だけを変えても長さは変わらない。退化行列、負の倍率を拒否する。左右の向きと長さの対称性、クリック閾値、スナップ中点、1 tick境界、`spanFromDrag` の[第3.2節](spec.md#section-3-2)の規則を確認する。

<a id="section-7-4"></a>
### 7.4 edit / editor: 確定した変更と履歴を扱う

```ts
type EditCommand =
  | AtomicEditCommand
  | Readonly<{ type: 'compound'; commands: readonly AtomicEditCommand[] }>;
type AtomicEditCommand =
  | Readonly<{ type: 'insert-notes'; notes: readonly Note[] }>
  | Readonly<{ type: 'delete-notes'; ids: readonly NoteId[] }>
  | Readonly<{ type: 'replace-notes'; notes: readonly Note[] }>
  | Readonly<{ type: 'set-tracks'; tracks: readonly Track[]; deletedIds: readonly TrackId[] }>
  | Readonly<{ type: 'set-tempo-map'; tempoMap: readonly TempoPoint[] }>
  | Readonly<{ type: 'set-meter-map'; meterMap: readonly MeterPoint[] }>
  | Readonly<{ type: 'set-scale-map'; scaleMap: readonly ScalePoint[] }>;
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
declare function collapseEditsSince(
  current: EditorState,
  checkpoint: EditorState
): Result<EditorState, HistoryError>;
```

`collapseEditsSince` は、基準(`checkpoint`)より後に積んだ履歴の項目を1件に畳む。項目は基準のProject・選択・ヘッドから現在のものへの変化を表し、Redoの列は空にする。基準の履歴が現在の履歴の先頭と一致しない、または最初に積んだ項目の変更前のProjectが基準のProjectでないときは `InvalidHistoryCheckpoint` を返す。項目が増えていなければ現在の状態をそのまま返す。録音の終了で使う([design 第13.4節](design.md#section-13-4))。

`EditSessionPatch` は編集に付随する選択、編集ヘッド、編集対象トラックの更新だけを表す。`commitEdit` はProject、選択、ヘッド、履歴を原子的に更新する。coreの編集関数は再生状態・DOM・キーボードを知らない。

`EditSessionPatch` は `timelineSelection?: readonly TimelinePointRef[]` も持つ。`commitEdit` は、これがあればその値、なくて `selection` が `'affected'` なら空、それ以外なら編集前の値を変化点の選択にする。履歴の項目は編集前後の変化点の選択を持ち、Undo・Redoで戻す。

削除対象・置換対象IDの不在は `UnknownNote` エラーとして全体を拒否する。`replace-notes` は既存IDを保持し、新規作成とは区別する。移動、リサイズ、ベロシティ、クォンタイズ、キーボードでの編集はすべて `replace-notes` で表す。貼り付けと複製は `insert-notes` で表す。`compound` は分割や結合のように複数のコマンドを1件の履歴にまとめ、途中で失敗したら全体を拒否する。入れ子は型で作れず、型を持たない呼び出しの入れ子は `NestedCompound` で拒否する。`set-tracks` で消すトラックのノートも一緒に消す。

表示設定の変更はProjectの編集コマンドにしない。新規入力で選ばれる代表元には影響するが、保存済みノートは書き換えない。

`set-tempo-map`、`set-meter-map`、`set-scale-map` はマップ全体を検証して原子的に置き換え、ノートとヘッド・選択は保つ。受け取ったtickを丸めず、UI操作の対象位置はruntimeが[第3.14節](spec.md#section-3-14)・[第3.15節](spec.md#section-3-15)の規則で決める。変更の有無は明示イベントの内容で比較し、同じ内容への更新は履歴を増やさない。既定値への明示的な追加を、導出値と同じという理由で捨てない。Undo/Redoは未指定の状態も復元する。

`application/editor` はこのほかに、viewportの計算(ズーム、スクロール、パン、ページ送り、曲全体への調整、領域の配置)と、トラックの状態の判定([第3.9節](spec.md#section-3-9)の `shown`、`editable`、`audible`、選択の絞り込み)を公開する。

**契約テスト C04:** 作成・削除・変更の結果、失敗時の無変更、確定1回につき履歴1件、Undo/Redoによる座標・ID・選択・ヘッドの厳密な復元、Undo後の新規編集によるRedoの破棄、完全重複入力の無変更を保証する。元のスナップショットは以後も変化しない。移調は符号反転した座標差分を逆操作とし、音高を戻しても別の同音座標へすり替わらない。3つのマップの追加・置換・削除と、空のマップを含むUndo/Redoの厳密な復元も保証する。履歴の畳み込みは、基準より前の項目を保ち、1回のUndo/Redoで基準と現在のProject・選択・ヘッドを往復し、関係のない基準を拒否する。

<a id="section-7-5"></a>
### 7.5 interaction: 操作から編集意図を作る

```ts
type PointerModifiers = Readonly<{
  ctrl: boolean;
  shift: boolean;
  alt: boolean;
  meta: boolean;
  keys?: readonly string[]; // 押しているほかのキー。省略は空と同じ
}>;
type GestureModifiers = PointerModifiers;
type GestureOptions = Readonly<{
  duplicate: boolean;
  axis: 'free' | 'dominant' | 'initial' | 'time' | 'pitch';
  snap: boolean;
  selectionOperation: 'replace' | 'add' | 'remove' | 'toggle';
}>;
type GestureStart =
  | NoteInputStart                                    // kind: 'input'
  | NoteEditStart                                     // kind: 'move' | 'resize-start' | 'resize-end'
  | VelocityEditStart                                 // kind: 'velocity'
  | VelocityCurveStart                                // kind: 'velocity-curve'
  | MarqueeStart                                      // kind: 'marquee'
  | TimeRangeStart                                    // kind: 'time-range'
  | LoopRangeStart;                                   // kind: 'loop-range'
type GestureInput =
  | Readonly<{ type: 'begin'; context: GestureStart }>
  | Readonly<{ type: 'move'; pointerId: number; point: Point; options: GestureOptions }>
  | Readonly<{ type: 'end'; pointerId: number; point: Point; options: GestureOptions }>
  | Readonly<{ type: 'cancel'; reason: CancelReason }>;
type GestureTransition = Readonly<{
  state: GestureState;
  commit: GestureCommit | null;
  audition: AuditionRequest | null;
}>;

declare function reduceGesture(state: GestureState, input: GestureInput): GestureTransition;
declare function reduceHeadScrub(state: HeadScrubState, input: HeadScrubInput): HeadScrubTransition;
declare function gestureHead(state: GestureState): Tick | null;
declare function gesturePreviews(state: GestureState): readonly NotePreview[];
declare function gestureHiddenNoteIds(state: GestureState): readonly NoteId[];
declare function gestureMarquee(state: GestureState): Rect | null;
declare function gestureLoopRange(state: GestureState): LoopRange | null;
declare function gestureSelection(state: GestureState): readonly NoteId[] | null;
declare function gestureTimelineSelection(state: GestureState): readonly TimelinePointRef[] | null;
declare function gestureTimelineMaps(state: GestureState): TimelineMaps | null;
declare function gestureVelocities(state: GestureState): ReadonlyMap<NoteId, Velocity>;
declare function applyEditorSelectionOperation(
  base: EditorSelection,
  matches: EditorSelection,
  operation: GestureOptions['selectionOperation'],
): EditorSelection;
declare function headAfterEditTick(
  position: Tick | null,
  policy: PointerHeadAfterEdit,
  grid: GridMap,
  snap: boolean,
): Tick | null;
type EditorSelection = Readonly<{
  notes: readonly NoteId[];
  timelinePoints: readonly TimelinePointRef[];
}>;
declare function resolveShortcut(chord: KeyChord, context: ShortcutContext, keymap: Keymap): ShortcutCommand | null;
```

`GestureStart` はpointer ID、開始点と、押した時点で固定する倍率・設定・対象を持つ。入力、ノート編集、矩形・時間範囲の開始DTOは初期 `options` も持つ。開始DTOはoptionsを含め入力から独立して保持する。途中で設定や表示が変わっても対象と座標変換は変えず、補助操作だけを最新の意味的optionsから反映する。mouse全体・通常のsnap基準・消費した開始修飾はruntimeに保持する。ノートIDは外から供給する。`VelocityCurveStart` の棒の列は押した時点の選択とロックで決めるので、ジェスチャはマスクを知らない。

ジェスチャ中に表示する編集ヘッドは `gestureHead` が `GestureState` から純粋に求め、ジェスチャ中でなければ `null` を返す。ランタイムはこの値をSceneにだけ渡す。確定までセッションの編集ヘッドは変えないので、キャンセルでは元の位置に戻り、Undoでも押す前の位置へ戻る。範囲選択の `gestureHead` は常に `null` である。`NotePreview` は確定前のトラック・音高・向き・開始・長さ・押した点で、無効なプレビューでは長さが `null` になる。`gesturePreviews` の先頭がラベルの対象で、`gestureHiddenNoteIds` は確定するまで隠す元のノート、`gestureSelection` は範囲選択の途中の結果である。`gestureTimelineSelection` は範囲選択の途中の変化点の選択と、移動の閾値を越えた後の動かした後(複製では複製)の変化点の参照、`gestureTimelineMaps` は移動の閾値を越えた後の、変化点を動かした後のテンポ・拍子・調のマップで、どちらもほかの状態では `null` である。ノートの移動の開始値は、掴んだもの(`grab`: ノートか変化点)、動かす変化点、押した時点の3つのマップ、変化点を掴んだときは `null` になる音高の移動の値(行の高さ・音楽空間・代表射影)を持つ([design 第8.7節](design.md#section-8-7))。`applyEditorSelectionOperation` はノートと変化点の選択に同じ演算を当て、置換では一致のない側を空にする。`headAfterEditTick` は、既にあるノート・変化点を編集した位置から、編集動作の設定 `headAfterEdit` とスナップの状態でヘッドの行き先を求め、動かさないときは `null` を返す([spec 第3.3節](spec.md#section-3-3))。`GestureCommit` は `kind` で3つに分かれる。`edit` は編集コマンドとセッションの更新、`selection` は範囲選択などの選択だけのセッションの更新、`loop-range` はループの範囲(消すときは `null`)を持つ。`AuditionRequest` は開始・終了を識別する試聴要求である。

生のDOMイベントはUIでDTOへ正規化する。実際のcapture取得・解放と試聴は外側で行う。`end` の座標で最終長を計算し、最後の `move` が届かない場合も正しく確定する。同じ `end` の再送は2回目の編集を発生させない。

時間軸のドラッグはノートのジェスチャとは別の小さな遷移(`reduceHeadScrub`)とする。押した時点のヘッドを保持し、キャンセルで元の位置へ戻す。ドラッグ中はノートのジェスチャと同じく、ズーム・スクロール・別ポインタの編集を開始しない。

ノートのコマンド(`transposeNotes`、`shiftSelection`(ノートと変化点の時間の移動)、`resizeNoteEnds`、`duplicateNotes`、`pasteNotes`、`quantizeNotes`、`splitNotesAt`、`joinNotes`、`moveNotesToTrack`、`changeNoteVelocity`)は純粋関数で、`GestureCommit` を返す。変化がなければ `null` を返す。分割の対象(`notesCrossingHead`、ヘッドをまたぐノート)と貼り付け先(`resolvePasteDestinations`、ノートごとの行き先とコピー元が消えているかの印)も純粋関数として公開し、ランタイムはIDの数と貼り付けのロック解除の確認をこれらの結果から決める。

キーバインドはキーから直接ノートを操作せず、`delete-selection`、`undo`、`seek-next-grid` 等の `ShortcutCommand` へ変換する。[第3.6節](spec.md#section-3-6)のキーをそれぞれコマンドにする。コマンドの解決は再生状態を見ない。テキスト入力・IME変換中は編集ショートカットを実行しない。ダイアログが開いている間も実行せず、操作後に焦点がbodyへ戻った場合も同じように抑止する。ダイアログのボタンでSpaceを押したり、キーの候補を確定したりした後に背後の編集や再生が動くことを防ぐためである。

`KeyChord` の意味と同値判定、キー収集、ローカルなUI操作の優先、コマンド単位のキーリピート方針は[第8.5節](design.md#section-8-5)に従う。設定と解決で同じ正規化を使い、割当を変えても `ShortcutContext` による抑止を迂回しない。ジェスチャ中に許すコマンドは既存どおり `cancel` と `toggle-playback` だけで、ヘッドのスクラブ中はランタイムの既存制約も保つ。

**契約テスト C05:** 操作列で、入力後の編集ヘッドの2つの設定と入力元の組み合わせ、座標とヘッドの固定、領域外へのドラッグ、最後のmove欠落、縦ずれ、別pointerの無視、二重end、全キャンセル経路を確認する。move回数にかかわらず確定は最大1回、キャンセルは0回とする。入力元が異なっても同じ音高・ヘッド・長さなら音高・時間の編集結果は一致し、トネッツ入力固有の座標は保持する。ノートの編集、範囲選択、時間軸のドラッグ、ベロシティの先端とカーブは[第3.3節](spec.md#section-3-3)、[第3.6節](spec.md#section-3-6)、[第3.13節](spec.md#section-3-13)のとおりに確認する。性質テストでは、カーブの線分を途中で分割しても結果が1以内で一致すること、跨いでいない棒の値が変わらないことを確認する。

キー割当のカスタム割当・空配列・複数割当、英字大小・Space・Shift付き記号と4修飾キーの照合、フォーカス・IME・ジェスチャによる抑止もC05で保証する。DOM固有の収集・AltGraph・キーリピート・ローカル操作の優先はE2Eで確認する。E2Eでは、追加／置換からの即時収集、開始キーの解放待ち、候補取得後も続く入力と競合表示の更新、確定前の無変更をE2Eで保証する。候補の有無によらずEnter・Tab・Space・Escapeと修飾キー付きEscapeを収集し、ボタン操作・フォーカス移動・閉鎖を起こさないこと、確定・取消はマウス操作だけであること、外側クリック・失焦で取り消さず復帰で収集を再開することも確認する。

**マウスAPI:** [第8.7節](design.md#section-8-7)の型を使う。runtimeの共通の確定へ接続するため、進行中のジェスチャが解放時に確定する主編集を返す `gestureNoteCommit` と、`gesturePreviews` のIDごとの置き換え(省略可能な第2引数)も公開する。

```ts
declare function resolvePointerBinding(
  mouse: MousePreferences,
  input: PointerBindingInput,
): Result<ResolvedPointerBinding | null, PointerBindingError>;

declare function resolveGestureOptions(
  mouse: MousePreferences,
  input: GestureOptionInput,
): Result<GestureOptions, PointerBindingError>;

declare function planNoteOverlap(input: NoteOverlapInput): Result<NoteOverlapPlan, NoteOverlapError>;

declare function normalizeBindingKey(key: string): Result<string, ConfigIssue>;

declare function pointerBindingKeys(
  bindings: readonly PointerBinding[],
  gestureModifiers: readonly GestureModifierBinding[],
): readonly string[];
```

**ほかのキー:** 開始割当と補助割当は、修飾キーでないキーを1つまで `key` に持つ。`normalizeBindingKey` はキー割当と同じ規則でキーを検証し、[第8.7節](design.md#section-8-7)の正規形を返す。登録できないキーは `InvalidValue` とする。`PointerModifiers.keys` は押しているほかのキーで、解決は正規形で比べ、重複は1つとして扱う。正規化できない要素を含めば `InvalidPointerInput` とする。`ResolvedPointerBinding` は `consumedKeys: readonly string[]`(消費したほかのキーの正規形。同じ操作の候補が複数残れば和)を持ち、`GestureOptionInput` は省略可能な `consumedKeys` を受け取る。指定数は修飾キーの数に `key` の有無を足したもので、同じ指定数の異なる操作(効果)はShift・Ctrl・Meta・Alt・ほかのキーの順の強さで選ぶ。ほかのキーどうしは正規形のUTF-16の順で前のものを強いとする。完全一致の判定、補助の候補、`inspectMouseBindings` の修飾状態は、ほかのキーも修飾キーと同じく扱う。競合の `modifiers` は、その状態で押しているほかのキーを `keys` に持つ。`pointerBindingKeys` は開始割当と補助割当に現れるキーの正規形を、重複なく一定の順で返す。UIはこれをショートカットの保留に使う。

`PointerBindingInput` は開始文脈・トリガー・4つの生の修飾キーと押しているほかのキー、wheelの場合は正規化済みの両deltaを持つ。`ResolvedPointerBinding` は、入力の系統ごとの組(`PointerTriggerAction`)のまま、操作と実際に採用したトリガー、消費した開始修飾キーとほかのキーを持ち、未割当はnullとなる。ドラッグのズームの入力軸は、`isButtonPointerInput` で絞れば型から読める。wheelの実行は採用したトリガーのsourceから入力成分を決め、Shift等のキー名から推測しない。`GestureOptionInput` はscope・生の修飾キー・消費済み集合・開始時の編集設定を持つ。`GestureOptions` は複製の有無、軸の方針、有効なスナップのON/OFF、選択演算を表す。解決関数は設定の読込とパッチで確かめ済みの `MousePreferences` を受け取り、割当と補助割当を確かめ直さない。確かめるのは入力だけで、未対応の入力は `InvalidPointerInput`、解決不能な競合は `ConflictingPointerBinding` とし、配列の順で選ばない。開始割当は入力の場所を `contexts` に含むときだけ候補になり、その後の比較は場所ごとに1行ずつ書いた割当と同じ結果になる。補助割当も入力のscopeを `scopes` に含むときだけ候補になる。指定数が同じで異なる操作(効果)に決まる候補は上のキーの強さで選び、修飾キーとキーの組まで同じ候補が異なる操作(効果)に決まるときだけ `ConflictingPointerBinding` とする。完全一致の割当が選ばれ、消費した修飾キーとその操作の補助割当の修飾キー以外のキーが押されていれば、修飾キーの少ない割当へ移らずnullを返す。開始割当の解決で補助割当を見るのは、この補助キーを求めるためだけである。

`GestureInput` は生の修飾キーを持たず、runtimeが開始時の割当から解決した意味的な `options` を持つ。4つの生フラグは設定DTOと同じ `PointerModifiers` を正本とする。通常OFFでも一時snap ONが働き、押して開始した補助を解放すれば通常のsnapへ戻る。開始anchorは取り直さない。初回の軸は最初に閾値を超えた時点で保持し、後から初回固定を選んでも軸を取り直さない。入力の所有権、最後のmove欠落、二重end、最大1確定、取消時の無変更を保つ。`NoteInputStart` は `direction`(右のみの入力で負のreachを無効なプレビューにする)と `pitchTracking`(直接入力のYから音高と代表座標を求め、変わったときだけ試聴を切り替える。Sceneの行と同じ区切りを `midiNoteAtY` で求める)を持つ。`NoteEditStart` は移動とリサイズの判別可能なunionで、移動(`kind: 'move'`)だけが複製のID・行の高さ・`moveSnap`・音楽空間と代表射影・補助の `options` を、リサイズ(`kind: 'resize-start' | 'resize-end'`)だけが `resizeSnap / resizeCrossing / resizeMinimum` と最短長を持つ。ノート編集の状態も同じく分かれ、移動だけが複製・初回の軸・半音数を、リサイズだけが動いている端と次の端の位置を持つ。状態がどちらかは `isNoteMoveGesture` で判定する。単ノートの端を反転した後のプレビューの `direction` は、固定した端ではなく動いている端を示す。端の幅と左端の有効・無効は `SceneInput.noteEditing` から当たり判定へ渡す。`MarqueeStart`・`TimeRangeStart` は `selectionHit` を、`NoteInputStart` は `afterInputSelection` を持ち、`EditSessionPatch.selection` は `'add-affected'`(確定前の選択のうち残るものの後ろへ、まだ含まれない `affectedIds` を加える)を受け付ける。面積0の矩形・幅0の範囲は選択を変えない。ノートのクリック選択は押下時と解放時で同じ関数を使い、`selectedNoteClick` を反映する。選択の演算(置換・追加・除外・反転)は `applySelectionOperation(base, matches, operation)` として公開し、矩形・時間範囲の選択とruntimeのクリック選択が同じ演算を使う。反転は、元の選択の順から一致したものを除き、まだ含まれないものを一致の順に末尾へ足す。

`NoteOverlapInput` は変更前と主編集検証後のProject、補正を起こす変更済みID、主編集の全対象ID、補正方針を持つ。全対象IDによる保護は置換だけに使い、短縮では編集対象自身もNoteOnの時刻順で補正する。`NoteOverlapPlan` は補正なし(`none`)、短縮(`truncate`、短縮後のノート)、置換(`replace`、削除する既存ID)の判別可能なunionで、ID・時刻を内部で生成しない。短縮も削除も生じなければ `none` を返す。短縮は候補Projectの全NoteOnとIDを維持し、削除・分割を行わない。同時刻のNoteOnは両方を残す。Projectの音楽空間の相違や主対象の不在は `InvalidOverlapInput`、対象外音律は `UnsupportedPitchSpace` として拒否する。runtimeは主編集→補正の平らなcompoundを作り、`applyEdit` と `commitEdit` のシグネチャは変更せず、補正を含めて1回の原子的な確定にする。

**マウスの設定のC05・性質の検証:** 割当と補助の合成、開始修飾キーの消費、Ctrl/Metaの独立、配列順によらない決定、動的な複製・軸・スナップ・選択演算、入力設定と記憶、直接入力の音高追従、選択判定3方式、選択維持、単ノートの端反転と複数での非反転、複数リサイズの境界を保証する。移動本体は両スナップ方式と境界で開始差・音程差・長さを保ち、重なり保持なら確定後も保つ性質を検証する。既知の例としてグリッド120 tick、開始30と170の2音を使い、相対移動120なら150と290、掴んだ30を絶対位置120へ合わせる移動なら120と260になることを確認する。

重なりは[第3.16節](spec.md#section-3-16)の前後両方向・包含・同時刻・隣接の既知の区間例、複数の後続NoteOn、変更された主対象同士、完全重複・無変更で検証する。短縮は候補Projectの全NoteOn・ID・座標・ベロシティ・ノート数を保ち、対象となった異なるNoteOnの組が補正後に重ならず、無関係な既存ノート同士を一括補正しない性質を確認する。既存ノートと編集対象のラベルを入れ替えても、補正対象の同じ時間区間に対して同じ結果となること、入力のfreeze、候補の処理順によらない決定性も保証する。置換だけは主編集の全対象を保護する。実装の手順を期待値側へ写さない。

入力モーダルのE2Eでは、対象コマンド名だけの見出し、空の入力表示「キーを入力してください」、候補がない間は無効な「追加」／「置換」、入力とは別の行に保持する置換前のキーも確認する。置換前の表示を候補と混同せず、実際の入力後だけ操作を有効にする。キー収集・マウス操作の説明文は表示しない。

<a id="section-7-6"></a>
### 7.6 timeline / scene / ui: 派生状態を表示する

```ts
declare function activeNotesAt(project: Project, tick: number): readonly Note[];
declare function tickToSeconds(project: Project, tick: number, defaults: TimelineDefaults): number;
declare function secondsToTick(project: Project, seconds: number, defaults: TimelineDefaults): number;
declare function gridMap(project: Project, grid: GridSpec, defaults: TimelineDefaults): GridMap;
declare function gridLineAt(map: GridMap, tick: number, rounding: 'nearest' | 'floor'): Tick;
declare function gridCellAt(map: GridMap, tick: Tick): TickDuration;
declare function gridSteps(map: GridMap, tick: Tick, cells: number): Tick | null;
declare function gridSpanNear(map: GridMap, anchor: Tick, distance: number, direction: 1 | -1): number;
declare function barLineBefore(project: Project, tick: Tick, defaults: TimelineDefaults): Tick;
declare function barLineAfter(project: Project, tick: Tick, defaults: TimelineDefaults): Tick;
declare function effectiveMeterMap(project: Project, defaults: TimelineDefaults): readonly MeterPoint[];
declare function scaleAt(project: Pick<Project, 'scaleMap'>, tick: number, defaults: TimelineDefaults): Result<ScaleDefinition, ScaleError>;
declare function scaleSegments(
  project: Pick<Project, 'scaleMap'>,
  from: Tick,
  to: Tick,
  defaults: TimelineDefaults
): Result<readonly ScaleSegment[], ScaleError>;
declare function buildScene(input: SceneInput): EditorScene;
declare function createSceneBuilder(): (input: SceneInput) => EditorScene;
declare function hitTest(scene: EditorScene, area: EditorArea, point: Point): Hit | null;

// UIモジュールの外向き契約
declare function EditorView(props: EditorViewProps): React.ReactElement;
```

timelineはこのほかに、前後のグリッド線、範囲内の線の列挙、移動量の丸め、位置のテンポと拍子、tick以前の最後の変化点(`lastChangePointAtOrBefore`)、拍子からの拍と小節の長さ(`meterLengths`)、小節・拍の表記、最後のノートの終端、変化点の追加(マップへの挿入と同じtickの置き換え)、BPMと四分音符のマイクロ秒の換算(`bpmFromMicrosecondsPerQuarter`・`microsecondsPerQuarterFromBpm`)、ヘッドとの交差の索引を公開する。変化点の削除と移動は、選択と同じ単位で扱うため `application/editor` が持つ。

`GridMap` は小節と `GridSpec` から作るグリッド線の計算用DTOで、計算量は線の本数に比例させない。線はtickへ丸めた位置で比較するので、整数で表せないグリッドでも線の上のノートはそのセルに入る。`gridSteps` はグリッド線からの位置を保ったままセルの整数個分動かした時刻を返し、0より前なら `null` を返す。等間隔のグリッドでは `tick + cells * セルの長さ` になる。`gridSpanNear` は基準時刻からセルの整数個分の長さのうち、指定の距離に最も近いものを返す。線の表示、スナップ、ヘッドの移動は同じ関数を使う。

位置のテンポ・拍子、小節・拍、グリッド、tickと秒の変換は `TimelineDefaults` を受け取り、最初の明示イベントまでの計算用区間を導出する。空配列でも全時刻を計算でき、曲途中から初めて指定される場合も、先頭イベントを過去へ遡って適用しない。計算用の区間をProjectへ戻さない。拍子の区間を列挙するSceneと表示範囲の計算は `effectiveMeterMap` を使う。表示・メトロノーム・ループ・シーク・音声予約は同じ導出規則を使う。時間軸の変化点の印は明示イベントだけから作る。

`scaleAt` は有限・非負のtickを受け、再生ヘッドの小数tickも丸めず比較する。不正なtickと不正なマップは別のcodeで返す。`scaleSegments` は `[from, to)` をスケールが一定な半開区間へ分けて返し、`to` の変化点では長さ0の区間を作らない。

スケール照会に必要な曲情報は `scaleMap` だけとし、Project全体もそのまま渡せる。背景の再利用はスケールマップと表示範囲・配色・既定値に依存し、ノートだけの編集で背景の区間を作り直さない。

`SceneInput` はProject、`TimelineDefaults`、解決済みの配色、セッション、プレビューの列、隠すノート、編集中のベロシティ、範囲選択の矩形、表示ヘッド、再生ヘッド、表示設定(描画の定数)、解決済みのトネッツ図の形(`tonnetzShape: ResolvedTonnetzShape | null`。`null` ならトネッツ図を描かない)、MIDIの基準、表示領域の寸法、領域の大きさと表示(`layoutPreferences: LayoutPreferences`)を持つ。プレビューは実ノートまたは入力既定値のベロシティを持つ。`EditorScene` はReactやSVGの型を含まない描画DTOである。`createSceneBuilder` は `buildScene` と同じ結果を返し、前回と同じ入力の部分を再利用する。編集面の配置が読まないトラック一覧の3項目(`trackPanelWidthPx`・`trackPanelVisible`・`trackPanelMinimized`)だけが異なる `layoutPreferences` は前回と同じ入力として扱い、`geometry` とその他の部分の参照を保つ。部分の列(ノード・辺・鍵・行・ノート・グリッド線・小節線・変化点・ベロシティの棒)は、前回と値の等しい項目の参照を保ち、すべて等しければ列の参照も保つ。`SceneInput.layoutAnchor: Readonly<{ layoutPreferences: LayoutPreferences; size: SceneSize }> | null` は境界のドラッグの起点で、`null` でなければ部分の座標を起点の配置の領域の原点から描く座標で作り、`geometry.contentOffsets`(領域ごとの描画の座標から表示への平行移動。`tonnetz`・`keyboard`・`roll`・`ruler`・`velocity`)と `geometry.contentLayout`(描画の座標での領域の矩形)を返す。`geometry.layout` と軸は表示のままである。`null` なら平行移動は0、`contentLayout` は `layout` と同じ参照になる([design 第8.6節](design.md#section-8-6))。

```ts
declare function editorAreaLayout(view: ViewConfig, preferences: LayoutPreferences, size: SceneSize, velocityLane: AreaDisplay): EditorAreaLayout;
declare function velocityLaneDisplay(session: Pick<EditorSession, 'velocityLaneVisible' | 'velocityLaneMinimized'>): AreaDisplay; // 'shown' | 'minimized' | 'hidden'
declare function columnDisplays(preferences: LayoutPreferences): Readonly<{ trackPanel: AreaDisplay; tonnetz: AreaDisplay; keyboard: AreaDisplay }>;
declare function editorMinimumWidth(view: ViewConfig, preferences: LayoutPreferences): number;
declare const TIMELINE_LANE_VISIBILITY_KEYS: Readonly<{ tempo: 'tempoLaneVisible'; meter: 'meterLaneVisible'; scale: 'scaleLaneVisible' }>;
declare function visibleTimelineLanes(preferences: LayoutPreferences): readonly TimelineLane[]; // 上からの順
declare function layoutResizeRange(view: ViewConfig, areas: Pick<EditorAreaLayout, 'roll'>, key: LayoutSizeKey, displaySize: number): LayoutResizeRange;
```

`editorAreaLayout` はSVGの内側の領域を[design 第8.6節](design.md#section-8-6)の順で配置する。ピアノロールの最小幅を先に確保し、表示中のトネッツ図・鍵盤の順に希望幅(最小幅未満なら最小幅、鍵盤は最大幅を超えれば最大幅)まで割り当て、残りをピアノロールに渡す。非表示の領域は幅0で、最小幅も数えない。最小幅の合計も置けない寸法では、右から削って負の幅を作らない。`editorMinimumWidth` は表示中の領域の最小幅、ピアノロールの最小幅、スクロールバーの幅の和を返す。縦は、ルーラーとスクロールバーを除いた高さから、表示中のベロシティレーンへ、ピアノロールの最小の高さを先に確保したうえで希望の高さ(最小の高さ未満なら最小の高さ)まで割り当て、残りをピアノロール・トネッツ図・鍵盤の共通の高さにする。最小の高さの合計も置けない寸法では、ベロシティレーンに最小の高さ(それも置けなければ全部)を渡し、ピアノロールの高さを0まで減らして負にしない。非表示のレーンは高さ0である。Scene・viewport・当たり判定は同じ `layoutPreferences` から同じ配置を得る。Sceneの `geometry.layout` は `editorAreaLayout` の結果(スクロールバーの矩形を含む)をそのまま持つ。`layoutResizeRange` は境界のドラッグと矢印キーの範囲を返す。下限はその領域の最小の大きさ、上限は表示の大きさにピアノロールが最小の大きさを超える分(幅の境界では幅、ベロシティレーンでは高さ)を足した値で、鍵盤はさらに最大幅を超えず、上限は下限を下回らない。トラック一覧の表示の幅は画面の計測から渡す。

表示状態は、表示のフラグが偽なら `hidden`、真で最小化のフラグが真なら `minimized`、それ以外は `shown` とする。`minimized` の列とベロシティの行は `minimizedAreaSizePx` の固定の大きさで、ほかの領域の使える幅・高さから引き、縮めない。描画する矩形(`tonnetz`・`keyboard`・`velocity`)は `shown` のときだけ大きさを持つ。`EditorAreaLayout` は、時間軸の行 `rulerRows`(上からテンポ・拍子・調のレーンと小節の行。高さが足りなければレーンから詰め、小節の行を保つ)、列の見出し `columnHeaders`(小節の行の高さ)、最小化の帯 `minimizedStrips`、ベロシティレーンの最小化ボタン `velocityMinimizeButton`(レーンの右上)も返し、UIはこれらに部品を置く。`editorMinimumWidth` は `minimized` の列を帯の幅で数える。

Sceneの `ruler` は小節の列、レーンごとの `marks`(表示範囲の明示した変化点。文字の矩形は次の印の手前で切る)と `carried`(表示範囲の左端で効いている値。変化点がなければ `tick: null` の既定値)、ループ範囲(端のtickを含む)、文字の大きさと余白、変化点のダイアログの対象 `editorTarget`(`lane`・`tick`・`x`・位置の表記 `label`。ダイアログを閉じていれば `null`)を持つ。`editorTarget.x` は表示範囲の外でも切り詰めない。`SceneInput.timelineEditor`(`lane`・`at`)から作り、Sceneの再利用の判定に含める。`SceneInput.timelineMaps`(`TimelineMaps | null`)は、変化点を動かしている間のテンポ・拍子・調のマップで、`null` でなければレーンの `marks`・`carried` とその当たり判定をこのマップから作る。小節の列・グリッド・ノートの色は `project` のマップで作る。当たり判定は小節の行で `timeline`(`row`)とループの端 `loop-edge`(`edge`・`tick`)、レーンで `timeline-mark`(`tick`・`lane`。`carried` の変化点も同じ)と `timeline`(`row`)を返す。マウスの割当の場所は、`row` が `bars` の `timeline` が「小節の行」(`bar-row`)、レーンの `timeline` が「レーンの空白」(`timeline-lane`)、`timeline-mark` が「変化点」(`time-marker`)である。

発光は[第3.4節](spec.md#section-3-4)の断面の規則で求める。半発光は発光の段階に含めず、別の層として持ち、複数のプレビューがあれば音高ごとに持つ。表示中のトラックをノート表示と本発光へ一貫して適用し、編集対象トラックは常に表示に含める。編集対象トラックのノートを最前面に描き、発光の採用も同じ順で行う。

Sceneは断面の表示tickと、ノート・ゴースト・背景の各描画区間に対して所属音を解決し、鍵盤とトネッツの別々の方針、独立したノート本体、全領域共通の発光をそれぞれ解決する([第8.4節](design.md#section-8-4))。ノード・鍵・ノートの描画区間・帯・リング・プレビュー・ベロシティの棒は、第7.10節の純粋なスタイル関数が返す描画DTOを持ち、UIはこのDTOで塗る。ノードと鍵はスケール内外の判定を持ち、鍵と行の白鍵形／黒鍵形の区別とは別のフィールドにする。Sceneの再利用は配色・`scaleMap`・`TimelineDefaults` の変更も考慮し、過去や未来の区間にも古い色を残さない。

`SceneNoteRect` と時間方向の `ScenePreview` は `colorSegments` を持つ。各要素は `Readonly<{ from: Tick; to: Tick; rect: Rect; style: NoteStyle }>` で、ノートの時間範囲内の、スケールが一定な半開区間を表す。可視範囲と交わる区間だけを持ち、その左端より前の変化点からも有効なスケールを求める。ノート全体のIDと矩形は1つのまま持ち、当たり判定・選択・ラベル・輪郭・両端のハンドルには全体の矩形を使う。色の境界をリサイズ可能な端や別のノートとして返さない。

`PitchRow` は表示tickの `inScale` と `style: RowStyle`、可視時間方向の `colorSegments: readonly SceneRowSegment[]` を持つ。`SceneRowSegment` は `Readonly<{ from: Tick; to: Tick; rect: Rect; inScale: boolean; style: RowStyle }>` とし、可視範囲内の半開区間を表す。トネッツ背景には断面のスタイル、ロール背景には各区間のスタイルを使う。背景の分割は幾何と当たり判定を増やさない。

`Hit` はトネッツのノード、鍵盤、ノート、ピアノロールの背景、時間軸、時間軸の変化点の印、ベロシティの棒を区別する。ノートには掴んだ場所 `zone: 'body' | 'start' | 'end'` と、重なった候補のIDを持たせる。当たり判定は編集できるノートだけを見て、ロック中のノートの上は背景として返す。`velocity-stem` は編集できる棒の先端にだけ返し、それ以外は `null` を返す([第3.13節](spec.md#section-3-13))。

可視ノードは格子から列挙する。ラベルの綴り、色、ピッチクラスは座標・音律から派生させる。同じ音高を持つ座標の表示を途中で重複排除しない。

当たり判定は見えている形と同じ幾何・設定を使い、有限の当たり領域外ではnullを返す。重なったノートは描画の前後順と同じ順で選択する。`Hit` の候補IDは、巡回選択を追加するときの材料である。

UIは描画と正規化した操作意図の通知を担当する。音高変換、編集確定、音源の起動、ファイル読込をコンポーネントから直接行わない。音高ラベル・長さ・選択状態を読み上げ可能にし、主要コマンドはボタンとキーボードからも操作できるようにする。

**契約テスト C06:** 開始を含み終端を含まない交差、同音複数ノートの削除後も残る発光、同音全ノードの発光、オクターブサブ発光との区別、3領域のY一致、可視領域境界、ノード外のnull、重複ノートの選択順を検証する。[第3.4節](spec.md#section-3-4)の発光の規則、[第3.8節](spec.md#section-3-8)の図形の比例とラベルの省略、[第3.13節](spec.md#section-3-13)の棒の当たり判定、グリッド線と拍子の変化をまたぐ小節線も確認する。表示対象トラックの切替はProjectを変更しない。UI統合テストでは表示されたIDに対する選択・削除を確認し、SVGの要素構造そのものを契約にしない。空のマップと途中から始まるマップの時間計算と印、スケール変化点の前後と境界での断面、色分割(可視範囲の左端より前から続く音、変化点と一致する端、減光OFF)、色分割したノートの当たり判定、配色が発光の代表ノートと幾何を変えないことも確認する。非表示の領域の要素と当たり判定がなく、残った領域のY一致・横ドラッグの時間換算を保つことも確かめる。配置は、十分な幅、鍵盤だけを縮める幅、トネッツ図も縮める幅、最小幅の合計に満たない幅、トネッツ図・鍵盤の一方と両方の非表示、最大幅より広い鍵盤の希望幅を、独立に求めた値で確かめる。ベロシティの棒は、縦のスクロールで音高の行が外れたノートにも、開始位置がレーンの横幅に入れば描き、当たり判定を持つことを確かめる。Sceneの `velocity` は描くレーンの `area` を持ち、`geometry.velocityValueArea` はレーンから上端の余白(`ViewConfig.velocityLaneTopMarginPx`)を除いた値の領域を持つ。棒の先端は値の領域で値に線形に置く(127が上端、0が下端)。`velocity` は値の横線 `valueLines`(値と、棒の先端と同じ換算のY)を持つ。値は `ViewConfig.velocityLaneValueLines` から取り、その値の棒の先端と同じYになることを確かめる。レーンの縦線はピアノロールと横の範囲が同じなので `roll.gridLines` を使い、`velocity` には持たない。ランタイムは先端のドラッグ、カーブ、ノート本体に割り当てたベロシティのドラッグの開始に値の領域を渡し、ジェスチャは同じ領域で換算する。レーンを隠しているときの値の領域は、表示したときと同じ矩形とし、ノート本体のドラッグをレーンの表示によらず同じ換算にする。値127の先端の当たり判定がレーンの上端から余白の分だけ離れることも確かめる。境界の範囲は、4つの境界の下限と上限、ピアノロールが最小の大きさのときに広げられないこと、鍵盤の最大幅、狭い窓でも上限が下限を下回らないことを、既知の値で確かめる。トネッツ図を隠しても表示変換が残り、鍵盤からの入力の代表選択が変わらないことも確認する。縦の配置は、十分な高さ、ピアノロールだけを縮める高さ、ベロシティレーンも縮める高さ、最小の高さの合計に満たない高さ、ルーラーの下に最小の高さも残らない高さ、レーンの非表示、希望の高さが最小未満の場合を、独立に求めた値で確かめる。

<a id="section-7-7"></a>
### 7.7 transport / AudioPort: 時間と発音を扱う

```ts
type VoicePlan = Readonly<{
  voiceId: VoiceId;
  frequencyHz: number;
  velocity: Velocity;
  startsAt: AudioSeconds;
  endsAt: AudioSeconds;
}>;
type NoteVoicePlan = VoicePlan & Readonly<{ trackId: TrackId; pitch: PythagoreanMonzo }>;
type VoiceCut = Readonly<{ voiceId: VoiceId; at: AudioSeconds }>;
type LoopRequest = LoopRange | 'whole-song' | null;  // 範囲、曲全体、OFF

declare function startTransport(
  project: Project,
  startTick: Tick,
  runId: RunId,
  audioStartedAt: AudioSeconds,
  requestedLoop: LoopRequest,
  defaults: TimelineDefaults,
  endMode?: TransportEndMode  // 'song'(既定)| 'manual'
): PlayingState | null;
declare function continuePastSongEnd(state: PlayingState): PlayingState;
declare function playbackTick(state: TransportState, now: AudioSeconds): number | null;
declare function playbackPosition(
  state: TransportState,
  at: AudioSeconds
): Result<PlaybackPosition | null, PlaybackPositionError>;  // { tick: 小数, pass: 通し番号 }
declare function planWindow(
  state: PlayingState,
  range: AudioTimeRange,
  options: PlaybackOptions
): readonly VoicePlan[];
declare function retargetTransport(
  state: PlayingState,
  project: Project,
  now: AudioSeconds,
  requestedLoop: LoopRequest,
  defaults: TimelineDefaults
): PlayingState;
declare function samePlaybackInput(left: Project, right: Project): boolean;
declare function overlappingVoices(
  state: PlayingState,
  tracks: ReadonlySet<TrackId> | null,
  from: AudioSeconds,
  to: AudioSeconds
): readonly VoicePlan[];
declare function staleVoiceCuts(
  before: readonly VoicePlan[],
  after: readonly VoicePlan[],
  now: AudioSeconds
): readonly VoiceCut[];

interface AudioPort {
  ensureReady(): Promise<Result<void, AudioError>>;
  now(): AudioSeconds;
  schedule(run: RunId, voices: readonly VoicePlan[]): Result<void, AudioError>;
  cancelRun(run: RunId, at: AudioSeconds): void;
  cancelVoices(run: RunId, voices: readonly VoiceId[], at: AudioSeconds): void;
  stopAll(at: AudioSeconds): void;
  dispose(): void;
}

type SoundFontVoicePlan = VoicePlan & Readonly<{
  channel: number;
  percussion: boolean;
}>;
type SoundFontError = Readonly<{
  code: 'SoundFontUnavailable' | 'InvalidSoundFont' | 'SoundFontLoadFailed';
  message: string;
}>;
interface SoundFontPort {
  load(bytes: Uint8Array): Promise<Result<void, SoundFontError>>;
  unload(): void;
  schedule(run: RunId, voices: readonly SoundFontVoicePlan[]): Result<void, AudioError>;
  send(run: RunId, messages: readonly TimedMidiControlMessage[]): void;
  cancelControls(run: RunId, from: AudioSeconds): void;
  cancelRun(run: RunId, at: AudioSeconds): void;
  cancelVoices(run: RunId, voices: readonly VoiceId[], at: AudioSeconds): void;
  stopAll(at: AudioSeconds): void;
  dispose(): void;
}
```

`SoundFontPort` はRunごとのvoiceの予約、時刻付きの保持イベント(`TimedMidiControlMessage`。コントロールチェンジ・プログラムチェンジ・ピッチベンドだけで、ノートオン・オフは受けない)の送信、保持イベントの取消(`cancelControls` は `from` 以降)、voiceとRunの取消を持つ。`load` は今の音源を保ったまま読み込み、成功したときだけ切り替える。読込はファイルの中身を1回だけ写してWorkletへ渡し、入力の `Uint8Array` を変えない。adapterはvoiceごとに音源内の仮想チャンネルを割り当て、仮想チャンネルは元のMIDIチャンネルごとに分けて再利用する(元のチャンネルの異なるvoiceの間でCCの状態を持ち越さない)。voiceの開始には、元のチャンネルへ届いた保持イベントを `compactMidiControls` で縮めた記録を当てる(記録は保持イベントの種類の数に比例する長さに収まる)。同時刻のイベントは停止・取消、保持イベント、ノートオフ、ノートオンの順に処理し、同じ種類の中では登録順を保つ。

`TransportState` は停止か再生中で、再生中の `PlayingState` はRun、tickと音声時刻の対応の基準、基準の時点のループの周(`firstPass`)、計画の元にしたスナップショット、計画に用いた `TimelineDefaults`、計画を持つ。ループなしでは自然終端の音声時刻を持ち、ループ中はループの範囲を持って終端を持たない(`transportEnd` が `null`)。終わり方(`mode`)は、曲末で止まる `'song'` と、停止の操作まで続く `'manual'`(録音で使う)がある。`'manual'` はループがなくても終端を持たず、空の曲でも始められる。`retargetTransport` は終わり方を保ち、`continuePastSongEnd` は再生中の `'song'` を `'manual'` に変える(計画は同じ参照のまま)。

`playbackPosition` は音声時刻の再生位置を、丸めない tick と、張り直しをまたいで数えるループの周(`firstPass` を足した通し番号)で返す。`playbackTick` はその tick と同じ値である。音声時刻が有限の非負でなければ `InvalidAudioTime`、位置が安全な整数の範囲を超えれば `OutOfRange` を返す。停止中は `null`。既定値はその再生Runのtick・秒変換、小節、メトロノーム、ループの計算で共有し、マップがない場合も第7.6節の計算経路を使う。transportはイベントを追加しない。

**時刻:** 音声の正本クロックは `AudioContext.currentTime`。tickと秒の変換はテンポマップを用い、最後のテンポを後続時刻へ適用する。再生ヘッドと発音計画はこのクロックから求め、描画の `requestAnimationFrame` は時刻の通知だけに使う。[Web Audioの時刻定義](https://www.w3.org/TR/webaudio/#dom-baseaudiocontext-currenttime)

**計画:** `AudioTimeRange` は半開区間 `[from,to)` と、再生開始直後の区間かどうかを持つ。`PlaybackOptions` は再生開始時の持続音を発音する方針と、鳴らすトラックの集合を持つ。メトロノームのクリックは別の計画(`metronomeVoices`)で、ランタイムが設定を見て使うかを決める。鳴らすトラックは先読みのたびに[第3.9節](spec.md#section-3-9)の条件から求めて渡すので、再生の途中で変えられる。計画は開始時刻が区間に入るノートだけを拾うので、開始済みのノートは鳴らない。再生の長さはミュートによらず全トラックから求める。Voice IDはRun ID、Note ID、ノートの開始tick、ループの周から衝突なく決める。開始tickを含めるのは、発音中のノートを再生ヘッドの先へ動かしたときに、消えていく元のvoiceと移動先のvoiceを別のものとして予約するためである。同じ周波数の重複音も別voiceとする。

**先読み:** タイマーは先読みを起動する手段で、1回のcallbackを1拍と数えない。各voiceの開始・終了は音声側に予約する。初回区間では、開始ヘッドに重なっているノートを残りの時間だけ予約する。描画やGCでメインスレッドが止まっても、音声クロックと予約済みのvoiceは進み続ける。先読みを使い切った状態は異常ではなく、通知も停止もしない。停滞の間に開始時刻を過ぎたノートのうち、まだ終わっていないものは現在時刻から残りを鳴らし、終わったものは鳴らさない。

先読み幅は、通常の停滞が音に表れない長さにする。先読みを待つと切替の反映が遅れるので、ミュートの解除とメトロノームの切替は現在時刻から計画済み区間の終端までへ直ちに反映する。先読みを使い切った時点の切替でも[第3.9節](spec.md#section-3-9)の結果は変えず、切替より前に開始したノートは鳴らさない。

**再生中の編集([第3.12節](spec.md#section-3-12)):** ランタイムはスナップショットを公開するたびに、再生の計画の元になった `Project` と現在の `Project` の参照を比べ、ループの要求も値で比べる。どちらかが異なれば `retargetTransport` で計画と終端を作り直し、`overlappingVoices` と `staleVoiceCuts` で求めた差分だけを音声側へ渡す。`Run` は変えない。編集の経路は多いが、公開は全経路が通るので、ここを1つの入口にする。各編集コマンドから再生を呼ばない。ループの要求が同じで、`samePlaybackInput` が発音に関わる部分(PPQ、音律、トラック、ノート、テンポ、拍子)を同じと判定したときは、計画の元のスナップショットだけを差し替え、計画と音声の予約を作り直さない。調号だけの編集がこれに当たる。

`staleVoiceCuts` の結果は次のとおりである。同じIDのvoiceは、同じノートが同じ開始tickの同じ周で鳴るものを指す。

| `before` のvoice | `after` の同じIDのvoice | 結果 |
| --- | --- | --- |
| 開始前 | ない、または周波数・ベロシティ・開始・終了のいずれかが異なる | 現在時刻で切る。変更後のvoiceは予約し直す |
| 開始前 | すべて同じ | 何もしない |
| 開始済み | ない、または周波数が異なる | 現在時刻で切る |
| 開始済み | 終了が早まる | 新しい終了時刻で切る |
| 開始済み | その他 | 何もしない。延長とベロシティは次に鳴るときから効く |

`retargetTransport` の保証は次のとおりである。

- `tempoMap` の参照もループも変わらなければ基準を保つので、変わらないノートの予約時刻は完全に一致する。
- `tempoMap` が変わったときは、現在の再生位置のtickを保ったまま基準を現在時刻へ置き直す。再生ヘッドは飛ばない。開始前のリード時間の間は基準の音声時刻を保つ。
- ループの周は基準を置き直しても続けて数える(`firstPass`)。数え直すと、発音の残っている周とVoice IDが衝突するためである。
- `requestedLoop` が現在のループと同じなら、再生位置によらずループを保つ。異なるときの入り方は `startTransport` と同じで、[第3.12節](spec.md#section-3-12)のとおりである。通り過ぎた後に同じ要求で作り直しても、再びループへは入らない。
- `'whole-song'` は渡された `Project` からその都度範囲を求める。求めた範囲が現在と同じなら基準を保つ。範囲が変わり、再生位置が新しい終端以降なら、位置を始端へ移し、周を1つ進める。`startTransport` も開始位置が終端以降なら始端から始める。編集ヘッドは動かさない。
- 始端より前のノートを除くのは、折り返した後の周だけである。基準から最初の区間は、`firstPass` が0でなくても、再生位置から新しい始端までのノートも鳴らす。

**開始と停止:** 再生の開始と停止はジェスチャ、ステップ入力、試聴に触れない。再生の停止とプロジェクトの切替はRunを無効化し、予約済みの未来音も含めて解除する。古い非同期完了やタイマーはRun IDで無視する。再生開始直前の `ensureReady` 成功後にクロックを取得し、失敗時は停止のままとする。自然終端は最後のノート終端とし、空のProjectは停止状態を保つ。失焦とページの非表示ではジェスチャを取り消し、再生は続ける。AudioContextのsuspendを検出したら停止する。

**AudioPort:** `schedule` は同じRun/Voice IDの再送で多重発音しない。`cancelVoices` で開始前に切ったvoiceは、同じIDで予約し直せる。`cancelRun`、`stopAll`、`dispose` は冪等とする。`cancelRun` に未来の時刻を渡した後でも、より早い時刻で切り直せる。

**試聴:** 独立Runのvoiceとして予約し、押している間鳴らす。長い上限の長さで予約し、離したときに止める。離した時点で下限の長さに達していなければ、達するまで鳴らす(`AuditionRequest` の `stop.mode = 'finish'`)。素早いクリックでも音高を確認できるようにするためである。キャンセルでは直ちに切る(`'cut'`)。下限まで鳴らしている音も、次の試聴・解放で切る。

内蔵音源は `AudioConfig.safetySeconds` 以降に開始・取消を予約し、`minEnvelopeSeconds` 以上の直線で立ち上げ・減衰する。`voiceGain` と `limiter` は和音の余裕を決める。取消は早い時刻を優先し、取消時刻まで元の音量変化を保ち、その時点の値を明示的な始点として減衰後に停止する。`AuditionRequest` の `start`・`stop` はポインタの単音、`start-voice`・`stop-voice` はキーで識別する多声、`stop-all` は全試聴の取消を表す。各voiceは再生と独立し、非同期の初期化中に解放や取消が来ても別の鍵を失わない。C07は予定の安全幅と連続性、C11・C12は鍵ごとの試聴と最小時間、波形E2Eは開始・取消・停止の連続性と和音の音量を保証する。

**発音先:** `planWindow`・`overlappingVoices` が返すノートのvoiceは `NoteVoicePlan`(トラックと音高を持つ)で、メトロノームのvoiceは `VoicePlan` のままである。計画は打楽器トラックのノートも含み、鳴らすかどうかは `audibleTrackIds(project, session, destination)` が決める(実際の発音先が`'built-in'`なら打楽器を除き、`'soundfont'`または`'midi-device'`なら含める)。試聴の `start-voice` は行き先の `trackId` を持つ。MIDIへの変換は次の関数で行う([design 第13.3節](design.md#section-13-3))。

```ts
declare function passthroughMessages(
  state: PlayingState,
  range: AudioTimeRange,
  tracks: ReadonlySet<TrackId>
): readonly TimedMidiControlMessage[];
declare function voiceMidiNote(
  project: Project,
  voice: Pick<NoteVoicePlan, 'trackId' | 'pitch'>,
  reference: MidiPitchReference
): Result<Readonly<{ channel: number; note: MidiNote }>, MidiNoteTargetError>;
declare function silenceMessages(at: AudioSeconds): readonly TimedMidiOutputMessage[];
declare function passthroughChase(
  state: PlayingState,
  at: AudioSeconds,
  tracks: ReadonlySet<TrackId>
): readonly TimedMidiControlMessage[];
declare function passthroughChaseAt(
  project: Project,
  tick: Tick,
  at: AudioSeconds,
  tracks: ReadonlySet<TrackId>,
): readonly TimedMidiControlMessage[];
```

`passthroughMessages` は、区間に入る保持イベント(コントロールチェンジ・プログラムチェンジ・ピッチベンド)を、その音声時刻とトラックの `midiChannel` で返し、開始の区間とループの始端から始まる区間では、その位置より前の保持イベントを `compactMidiControls` で縮めた列(追いかけ)を区間の開始の時刻で返す。追いかけはチャンネルごとに、同じチャンネルの複数のトラックの保持イベントをtickの順(同じtickではトラックの順)にまとめて縮める。同じ時刻では追いかけを区間の保持イベントより先にし、トラックの順、トラックの中では元の並びの順に返す。`voiceMidiNote` はトラックがなければ `UnknownTrack`、音高を変換できなければ `pitchToMidi` のエラーを返す。`silenceMessages` は全チャンネルのAll Notes Offとペダルオフを返す。`passthroughChase` は、音声時刻 `at` の再生位置より前の保持イベントを、追いかけと同じ規則で `at` の時刻に返す(再生中の発音先の変更と、SoundFontでの保持イベントの送り直しに使う)。`passthroughChaseAt` はtickで指定した位置以前(同じtickを含む)の保持イベントを同じ規則で指定の音声時刻に返し、停止中のSoundFontの試聴で編集ヘッドの位置の音色と音量に合わせるのに使う(U276)。`transport/midi-output.ts` はMIDIの境界に置く。

**契約テスト C07:** fake clockで、テンポの相互変換、持続音、区間境界、同時和音・同音重複、予約の重複防止、停止後の未来音の不発、再生初期化失敗、古いRunの無視、ミュートとソロ、先読みの停滞、ループ、`retargetTransport` の保証、`staleVoiceCuts` の全行を検証する。`'manual'` の終わり方(空の曲、曲末の先、張り直しで保つこと、空のループ)、`continuePastSongEnd`、`playbackPosition` の小数のtickと通し番号の周、時刻の不正と範囲外も検証する。ノートのvoiceのトラックと音高、打楽器の計画と発音先ごとの扱い、保持イベントの時刻・チャンネル・値の換算・追いかけの値と順(再生の開始、ループの始端、切り替えの位置、CC121の前後)、同じ時刻のRPNの選択とデータの順、`voiceMidiNote`・`silenceMessages`・`passthroughChaseAt` も検証する。SoundFontのadapterは、読込の失敗・時間切れ・中断で前の音源を保つこと(前の音源がある置換の読込を含む)、読込の写しが1回で入力を変えないことと、予約の列の同時刻の順・二分探索の挿入・取消・停止・取り消した鍵の予約し直しをfakeで検証する。実ブラウザでは開始・終了・停止を短い音で確認し、メインスレッドを先読み幅より長く止めても再生が続くことを確認する。SoundFontは自作の小さなSF2をAudioWorkletで鳴らし、音量CC・ピッチベンド・音色・打楽器・ペダル中の1音の取消・停止後の無音を波形で確認する。

<a id="section-7-8"></a>
### 7.8 project-json / FilePort: 情報を失わず保存する

```ts
declare function decodeProject(text: string): Result<ProjectLoad, ProjectLoadError>;
declare function encodeProject(
  project: Project,
  trackViews: Readonly<Record<TrackId, TrackView>>
): Result<string, ProjectSaveError>;

interface FilePort {
  open(): Promise<Result<OpenedFile | null, FileError>>;  // MIDIとマスターを1つの選択で開く
  openSoundFont?(): Promise<Result<OpenedFile | null, FileError>>;  // SF2を選ぶ。バイナリは設定に保存しない
  save(
    file: SaveFile,
    target: 'current' | 'new' | 'export'
  ): Promise<Result<'saved' | 'cancelled', FileError>>;
}
interface AutosavePort {
  read(): Promise<Result<AutosaveRecord | null, AutosaveError>>;
  write(record: AutosaveRecord): Promise<Result<void, AutosaveError>>;
  clear(): Promise<Result<void, AutosaveError>>;
}
```

`ProjectLoad` はProject、`TrackView`、diagnostics、`OpenedFile` は名前と所有権を渡されたbytes、`SaveFile` は推奨名・MIME型・bytes。ファイルの選択・保存ダイアログとJSON/SMFの解釈を分離する。portはブラウザのFileやTauriのパスを公開型へ出さない。`target` の `current` は直前に開いた、または保存したファイルへの上書きで、`export` は保存先を覚えないMIDI書き出し用の保存である。上書きできない環境では `new` と同じに動く。新規作成とMIDIを開いた後は保存先がないので、ランタイムが `new` を渡す。開いたファイルがMIDIかマスターかは、ports の `openedFileKind(name)`(`.mid`・`.midi` はMIDI、`.json` はマスター、それ以外は対応しない)で拡張子から決め、ランタイムの読み分け、ドロップ、adapterの上書きの対象の判定が同じ関数を使う。adapterはマスターを開いたときだけ上書きの対象を覚え、MIDIを開いた後の `current` で `.mid` を上書きしない。

マスターの拡張子は `.tonnetz.json`。[第5節](spec.md#section-5)のProjectと `TrackView` を保存し、ノートの音高(2と3の指数 `{ two, three }`)、音律(`space = { tuning }`)、PPQ、トラック、ベロシティ、テンポ・拍子・調号を保持する。3つのマップは空配列と途中からの初指定をそのまま保存し、未指定区間へイベントを補わない。既定値の計算をしないので、`decodeProject` は初期値を受け取らない。描画設定と `TimelineDefaults` はマスターや自動保存のProjectへ格納しない。`TrackView` がないトラックは表示ON、ロックON、ミュートとソロOFFとして読む。周波数・ピッチクラス・描画座標・強調は再計算する。読込時に現在の表示Xからノートの代表元を取り直さず、保存された座標をそのまま復元する。形式のバージョンは必須とする。音高を2と3の指数へ移す前の形式(`space.basis` とノートの `pitch.basisId`・`pitch.coord` を持つ)は読み込まず、移行は作らない(U245)。

デコードは構文解析、バージョン判定、構造・参照整合性の検証を終えてからProjectを返す。現在のマスターは `formatVersion` と `schemaVersion` がともに `0` の形式だけを扱う([第1.1節](spec.md#section-1-1))。異なる `formatVersion` はUnknownVersion、現在の形式に合わないProjectはInvalidProjectとして拒否する。トラック色は必須で、nullや欠損を拒否し、有限値・範囲・読み取り専用の所有権も検証する。codecが扱える有効な音律と現在のUIが編集できる音律は別であり、applicationは編集能力を確認してから状態を置き換える。途中まで読み込んだProjectを現在の編集状態へ反映しない。

読込成功時は新しいProjectとして置き換え、再生・ジェスチャを終了し、選択・履歴をリセットする。未保存の音楽編集があるときの置換はアプリ内で確認する。キャンセル・失敗時は現在のProjectを保持する。

**契約テスト C08:** `decodeProject(encodeProject(p))` が座標・音律・IDを含めて元のProjectと意味的に一致し、`TrackView` も往復する。不正JSON、対応しないバージョン、参照切れ、必須データの欠損をcodecが拒否し、UI非対応音律の編集開始をapplicationが拒否する。失敗・キャンセル時に現在の編集状態が失われないことを、ファイルportをfakeにして検証する。転調と長調・短調の往復、自動保存からの復元、未指定と既定値の明示指定の区別も検証する。C12とE2Eでは、未指定のMIDIを読み込み、マスターへ保存・再読込してから書き出しても、3種類のメタイベントが増えないことを確かめる。

<a id="section-7-9"></a>
### 7.9 smf: MIDIファイルを交換する

```ts
declare function importMidi(bytes: Uint8Array, options: MidiImportOptions): Result<MidiImport, MidiImportError>;
declare function exportMidi(project: Project, options: MidiExportOptions): Result<MidiExport, MidiExportError>;
```

`MidiImport` は新しいProjectとdiagnostics、`MidiExport` はbytesとdiagnostics。`MidiImportOptions` には採用する音楽空間、読込開始時に現在の表示設定から作った `RepresentativeProjection`、MIDIの基準、ID生成用の決定的なprefix、題名、作るトラックに `nextTrackColor` で順に与える既定の色の並び `trackPalette`(読込を始めた時点のテーマの並び)を明示的に渡す。音高の逆写像はpitchモジュールへ委譲する。同じbytes・optionsからは同じProjectを返すが、表示射影が変われば座標の異なる結果になり得る。`exportMidi` は非対応音高をエラーとする。`MidiExportOptions` は同音の重なりの方針 `overlap: 'reject' | 'truncate'` を持つ。ファイルメニューの書き出しは `truncate` を渡す。

対応範囲は次のとおりである。

- SMF format 0/1、PPQ方式。
- ノート、ベロシティ、テンポ、拍子、調号、トラック名・チャンネルを扱う。読込は標準の12平均律Projectを新規作成する。
- PPQとノートのtick位置を保持する。note-on velocity 0はnote-offとして扱う。同一トラック・チャンネル・音高に重なるnote-onはFIFOで対応付ける。
- CC、Program Change、Pitch Bend、SysEx、メタイベント等はこのアプリの再生には使わないが、Projectに保持して書き出しで元の位置へ戻す。チャンネルイベントは対応する `Track.passthrough` へ、それ以外と対応するトラックがないものは `Project.conductorEvents` へ入れる。トラックのチャンネルを変えるとチャンネルイベントも追随する。ノートを動かしても保持イベントは動かない。種類と件数をdiagnosticsに出し、sustain等を再生しないため再生結果が変わる可能性も示す。書き出せない未知のイベントは無視して通知する。
- 補正できるデータは読み込み、種類ごとの件数と最初の位置を警告のdiagnosticsに出す。長さ0のノートは1 tickにする。対応するnote-offのないノートは、そのSMFトラックの最後のイベントの時刻で閉じる(同じ時刻なら1 tick)。同じtickの異なるテンポ・拍子・調号はファイルの後の値を採る。これは実際の再生機の振る舞いに合わせた補正である。
- RIFFで包んだRMID形式は、`data` チャンクのSMFを取り出して読む。
- 構文を解析できないデータ、format 2、SMPTE時間方式、対応範囲外のPPQは読込エラーとする。
- 書出しはformat 1とし、テンポ・拍子用トラックとノート用トラックを分ける。同tickでは同音のnote-offを次のnote-onより先に配置する。
- MIDIには2と3の指数・表示設定を格納しない。MIDI再読込で座標の完全一致は保証せず、[第4.4節](design.md#section-4-4)の代表座標を再構成する。
- 同一チャンネル・同一音高の時間的な重複は、SMFでvoiceの対応を一意に表現できないため、`overlap: 'reject'` では拒否する。`truncate` では先のノートを次のノートの開始で切り詰めて書き出し、件数と最初の位置をdiagnosticsに出す。編集画面では重なりを許しているので、書き出しのたびに失敗しないようUIは `truncate` を使う。結合・別チャンネルへの展開は将来の明示的な変換方針とする。

SMFトラックとチャンネルの組を編集トラックへ割り当て、チャンネルごとの役割を黙って混ぜない。全トラックを保持し、トラック一覧([第3.9節](spec.md#section-3-9))で表示と再生をトラックごとに切り替える。表示の切替は再生対象の変更とは別に扱う。読み込んだ曲の編集対象の初期値は打楽器でない先頭のトラックとする。GM打楽器チャンネルは音高入力と意味が異なるため、トネッツの分析・編集の対象外として画面で明示し、音高を持つトラックの表示に混ぜない。打楽器のデータは保持するが、簡易音源では再生対象外とし、その制限も表示する。

**契約テスト C09:** format 0/1、複数トラック、異なるPPQ、テンポ変更、velocity 0、同tickの終了・開始、重複note-on、SMPTE拒否、補正と警告、RMIDの展開をfixtureで検証する。対応範囲の `export -> import` で音高・開始・長さ・ベロシティ・テンポ・拍子・調号が一致する。座標が失われるケースには必ずdiagnosticsがあり、非12平均律・範囲外音高を黙って丸めない。読込はC06・C07・C12と接続し、既存曲の読み込み、テンポ／拍子変化を含むシーク・再生、ヘッド上のノート集合と発光の一致も検証する。全調号、転調、同tickの競合、不正な調号の保持、調号の二重出力がないこと、テンポ・拍子・調号のそれぞれの未指定・途中からの初指定・tick 0の既定値の明示の往復も検証する。

**調号とテンポ・拍子の交換:** 標準調号はKey Signatureメタイベント(`FF 59 02 sf mi`)で読み書きする。`sf` は−7〜7、`mi` は長調0・短調1とし、短調は自然短音階の所属音へ解釈する。テンポ・拍子と同じく曲全体で1本の `scaleMap` にし、format 1の書き出しではconductorトラックに置く。[SMF仕様の配布元](https://midi.org/standard-midi-files)、[採用ライブラリのイベント型](https://github.com/carter-thaxton/midi-file/blob/master/index.d.ts)

SMFの読込・書出しはテンポ・拍子・調号の明示イベントだけを扱う。未指定時の値を導出する `TimelineDefaults` や、配色の設定・テーマをMIDI入出力へ渡さない。例外として、作るトラックの色を決めるテーマの `trackPalette` だけを読込へ渡す。

- 読込は全SMFトラックから集め、同tickならSMFトラック番号、トラック内イベント順の順に見て最後の有効値を採る。異なる値が競合したら件数と位置を通知する。tick 0にイベントがなくても補わない。指定がないマップは空配列、初指定が曲途中ならそのtickを先頭にする。未指定は不正データや読込補正ではないので通知しない。
- 解釈済みの調号はpassthroughへ重複保持しない。不正な調号は元のイベントを保持して警告し、有効なスケールを置き換えない。
- 書出しはProjectのマップにある明示イベントだけを出し、計算用区間を列挙しない。既定値と等しい明示イベントも書く。同じtickではテンポ、拍子、調号の順に置く。調号は `scaleMap` を正本とし、passthroughに残った有効な調号は書かない。
- 一般音集合用の独自メタイベントは定義しない。Text等の未対応メタイベントは既存のpassthroughの契約で保持し、スケールとして解釈しない。

<a id="section-7-10"></a>
### 7.10 config / ConfigStoragePort: カスタマイズを境界化する

```ts
declare function resolveConfig(defaults: AppConfig, userInput: unknown): ConfigResolution;
declare function applyConfigPatch(config: AppConfig, patch: ConfigPatch): Result<AppConfig, readonly ConfigIssue[]>;
declare function applyLayoutPatch(layout: LayoutPreferences, patch: Partial<LayoutPreferences>): Result<LayoutPreferences, readonly ConfigIssue[]>;
declare function normalizeKeyChord(chord: KeyChord): Result<KeyChord, ConfigIssue>;
declare function sameKeyChord(left: KeyChord, right: KeyChord): boolean;
interface ConfigStoragePort {
  read(): Promise<Result<unknown, ConfigStorageError>>;
  write(config: unknown): Promise<Result<void, ConfigStorageError>>;
}
declare function resolveAppearance(preferences: AppearancePreferences, presets: ThemePresets): ResolvedAppearance;
declare function expandPitchClassPreset(preset: PitchClassPreset, params: PitchClassPresetParams): Result<PitchClassPalette, readonly ConfigIssue[]>;
declare function resolveSurfaceStyle(input: SurfaceStyleInput, target: 'keyboard' | 'tonnetz', appearance: ResolvedAppearance): Result<SurfaceStyle, StyleError>;
declare function resolveNoteStyle(input: NoteStyleInput, appearance: ResolvedAppearance): Result<NoteStyle, StyleError>;
declare function resolveGlowStyle(input: GlowStyleInput, appearance: ResolvedAppearance): Result<GlowStyle, StyleError>;
declare function resolveRowStyle(input: SurfaceStyleInput, appearance: ResolvedAppearance): Result<RowStyle, StyleError>;
declare function resolveAppearanceProfile(
  id: AppearanceProfileId,
  profiles: AppearanceProfiles,
  current: Pick<AppearancePreferences, 'themePreset' | 'themeOverrides' | 'pitchClassColors'>,
): Result<AppearanceProfile, readonly ConfigIssue[]>;
```

AppConfigは版、UserPreferences(`velocityLaneVisible`・`velocityLaneMinimized` を含む)、AppearancePreferences、キー割当、`mouse: MousePreferences`、`layout: LayoutPreferences`(3つの領域の幅、ベロシティレーンの高さ、トラック一覧・トネッツ図・鍵盤の表示と最小化、時間軸の3つのレーンの表示)を持つ。保存値にない項目は既定で補い、通知しない。トネッツ図の形は `tonnetzShape: TonnetzShape`(展開済みの定義)に、その変形は `tonnetzDeformation: TonnetzDeformation` に、綴りの音名の切り替えは `layout.tonnetzSpelledLabels` に保存する。P7・P8で発音先と遅延の補正を足す([design 第4.6節](design.md#section-4-6)・[第13節](design.md#section-13))。`ConfigPatch.layout` は `Partial<LayoutPreferences>` で、指定した項目だけを置き換える。`applyLayoutPatch` はlayoutだけに同じパッチを当て、`applyConfigPatch` のlayoutと同じ規則(未知キー、項目ごとの値の検証)で検証する。不正なら元のlayoutを変えずにissueを返し、同値なら元の参照を返す。境界のドラッグ中の表示用状態の検証に使い、設定全体を解決し直さない([design 第8.6節](design.md#section-8-6))。`GridSpec.kind` は `straight`・`triplet`・`swing` で、`swing` は裏の線の位置の2セルの組に対する割合(0..1、0.5で等間隔)とする([spec 第3.7節](spec.md#section-3-7))。マウスの割当の操作 `edit-timeline-point`(click・double-click、場所は `timeline-lane`・`time-marker`)のうち、単クリックの `edit-timeline-point` は `menu` と同じく同じ場所・ボタンの別のダブルクリック操作と併用できない。起動は不正項目を既定へ補完して通知し、更新はパッチ全体を原子的に検証する。保存失敗でも現在の有効な設定で編集できる。配色はapplication/config、スケールの意味はcore/pitch・timelineに置き、配色の設定からProjectを変えない。

対象別の設定と計算順は[第8.4節](design.md#section-8-4)。`SurfaceStyleInput` はピッチクラスと所属、NoteStyleInputはそれらにtrackColor・velocity・selected・previewを加える。GlowStyleInputはピッチクラス・所属・trackColor・velocity・level(preview/active/selected)を持つ。trackColorはノートのトラックの `Track.color` である。velocityは1〜127の入力とし、鍵盤・トネッツ・通常背景には渡さない。NoteStyleはfill/outline/label/opacity、GlowStyleはfill/label/opacity/backgroundOpacity、SurfaceStyleはfill/label/opacity、RowStyleはfill/opacityを持つ。塗りのalphaはfillに含め、opacity DTOへ重ねて計上しない。描画時にfill.alphaと対象opacity、さらにpreview/発光段階opacityを各1回適用する。StyleError.codeはInvalidPitchClass/InvalidColor/InvalidStyleInputを区別する。色計算は純粋でDOM・SVG・CSSに依存しない。D/Fは計算上の中間色で、DOM/SVG層は追加しない。

設定の保存版は `0` とし、版の運用は[第1.1節](spec.md#section-1-1)に従う。`version: 0` の現在のフィールドだけを読み、欠損項目は既定値で補う。不正項目は該当する検証単位を既定値へ戻し、未知キーは無視してdiagnosticsへ記録する。版が欠けている場合や `0` 以外の場合は設定全体を既定値へ戻し、UnknownVersionを通知する。更新パッチは現在の型で検証し、不正値や未知キーがあれば全体を拒否する。ThemeOverrides.partColorsなどの部分パッチは指定した葉だけを更新して兄弟を保ち、VelocityPreferencesのbaseまたはsound片方だけの更新も他方を保つ。キー割当・マウス・layoutも同じ版の運用と検証経路を使う。

キー割当の契約: `Keymap` は `Readonly<Record<ShortcutCommand, readonly KeyChord[]>>` を保ち、`ConfigPatch.keymap` は指定したコマンドの配列だけを置き換える。空配列を欠損として補完しない。同一コマンド内の同値なキーは重複を除き、異なるコマンド間の同値なキーは `ConflictingKey`、登録できないキーや不正な形は `InvalidValue` とする。未知項目は既存の `UnknownKey` で扱う。読込時は不正なコマンドの割当を組込み既定へ補完し、補完で生じた競合も解消して通知する。更新時は競合の解除・再割当・既定値復帰をパッチ全体の最終形で検証し、失敗なら有効値を保つ。競合先の表示には同じ同値判定で得たキーとすべての競合コマンドを使う。

キー割当のUIは、入力モーダル内で競合を先に表示し、利用者の確定時だけ競合キーの解除と割当を1パッチで検証する。全体の既定値復帰はUIの確認を経て同じパッチ経路を使う。

**契約テスト C10:** 対象別の独立性、未参照12色の描画不変、基調色・カスタム単色・none/track/PCの色源、4通りのvelocity checkbox状態、各強度の端点と2段混色・両テーマへの追随、none選択時の音強度とcheckbox保持、対象別の所属変調、alpha混色と透明色の非漏出・透明端点、共通発光の色と面/背景の不透明度、欠損項目の補完、非有限値・不正な形・未知キー・パッチ原子性と兄弟保持、対応しない版の既定値復帰、全体/単体プリセットの範囲、再起動後の復元、深くfreezeした入力の不変を保証する。独立した数学的期待値で検証し、2段の合成済み色を背景フェードへ変換しないことも確認する。既存のキー割当・一般設定の契約を保つ。

layoutのC10では、`layout` の欠損と項目ごとの補完(`velocityLaneHeightPx` だけを欠く保存値を含む)、幅と高さの非有限値・0以下・数以外と表示の真偽値以外を該当項目だけ既定へ戻すこと(診断のpathは `layout.<項目>`)、未知キーの無視と記録、`layout` が物でない場合の全体の既定化、パッチの不正値・未知キーによる全体の拒否、兄弟の項目と他の設定の保持、深い不変性を保証する。

キー割当のC10では、キーの正規化と不正値、重複の除去、欠損と割当解除の区別、競合パッチの拒否、原子的な割当交換と競合キーだけの解除、コマンド単位/全体の既定値復帰、配色・一般設定の保持を保証する。

**割当の型と許可:** `PointerBinding` は入力の系統(ボタン、ホイール、操作中の押下)ごとの組のunionで、系統の違う入力と操作の組(ホイールの矩形選択、入力軸のないドラッグのズーム等)は型と保存値のschemaで拒否する([第8.7節](design.md#section-8-7))。`PointerTriggerAction` はその系統ごとの `{ trigger, action }` の組である。開始割当は `contexts` に1つ以上の場所を、補助割当は `scopes` に1つ以上のscopeを持つ。

```ts
declare function allowedPointerContexts(input: PointerTriggerAction): readonly PointerContext[];
declare function allowedGestureScopes(effect: GestureModifierEffect): readonly GestureModifierScope[];
declare const POINTER_OPERATIONS: readonly PointerAction[];
declare const GESTURE_EFFECTS: readonly GestureModifierEffect[];
declare function isButtonPointerInput<T extends Readonly<{ trigger: PointerTrigger }>>(
  value: T,
): value is Extract<T, Readonly<{ trigger: ButtonPointerTrigger }>>;
```

`allowedPointerContexts` は入力と操作の組が働ける場所を、`allowedGestureScopes` は効果が働けるscopeを、それぞれ定義順で返す。`POINTER_OPERATIONS` と `GESTURE_EFFECTS` は割り当てられる操作と効果の一覧で、UIの選択肢の順に並ぶ。ズームは入力軸のない形で1つの操作とし、UIがドラッグの向きを選んだときに入力軸を足して問い合わせる。`isAllowedPointerBinding(binding)` は場所が1つ以上あり、すべての場所が `allowedPointerContexts(binding)` に含まれ、キーが正規化できるときだけ真を返す。`isAllowedGestureModifierBinding(binding)` はscopeが1つ以上あり、すべてのscopeが `allowedGestureScopes(binding.effect)` に含まれ、修飾キーかキーがあり、キーが正規化できるときだけ真を返す。`inspectMouseBindings(bindings, gestureModifiers)` は許可されない行の添字と、開始割当(場所・入力・wheelの成分・修飾状態・行)、単クリックとダブルクリック、補助の競合を構造化して返す。開始割当を場所ごとに、補助割当をscopeごとに展開して判定し、競合には競合した場所またはscopeと、展開前の割当の添字を返す。設定の読込・更新の検証も同じ関数を使う。CtrlとMetaに別の操作を割り当てても、Ctrl+Metaの状態ではキーの順でCtrlの割当を使い、競合にしない。

```ts
declare function normalizePointerBindings(
  bindings: readonly PointerBinding[],
): readonly PointerBinding[];
declare function normalizeGestureModifierBindings(
  bindings: readonly GestureModifierBinding[],
): readonly GestureModifierBinding[];
```

2つの関数は、各割当の場所またはscopeと修飾キーの重複を除いて定義順に並べる。割当の数と順は変えず、同じ入力(修飾キー)と操作(効果)の割当もまとめない。許可は検証せず、入力を変えず、深く凍結した配列を返す。正規化済みの配列に適用しても変わらない。設定の読込・更新はschemaの検証の後にこれらで正規化してから検査する。C10では、空の `contexts`・`scopes`、未知の場所・scope、許さない場所・scopeを含む割当を拒否することと、読込とパッチが同じ入力と操作(効果)の割当やすべてが同じ割当をまとめずに保つことと、正規形で同値なパッチがmouseの参照を保つことを保証する。

**マウスの設定のC10:** `ConfigPatch.mouse` の形と検証単位は[第8.7節](design.md#section-8-7)に従う。4修飾キーの全16状態とほかのキーの組で開始割当と補助を検証する。schemaを通らない値と許可されない割当は `InvalidValue`(「開始割当または補助割当に使えない値があります。」)、異なる操作(効果)へ解決される競合と単クリック・ダブルクリックの併用不能な編集は `ConflictingPointerBinding`(「開始割当または補助割当が競合しています。」)とし、パッチ全体を拒否する。読込ではどちらも割当と補助割当の2配列を既定へ戻す。診断の文に場所のIDや修飾キーの符号を入れない。候補7の方向は `forward / both` だけを受理し、見送った方式や設定項目を受理しない。欠損補完、空配列、未知キー、非有限値、負の幅・0以下の感度、不正な列挙値、全体と単体の復帰、兄弟保持、深い不変性と同値更新を保証する。`clickLength` は方式別の判別可能なunionで、固定音価の分子・分母は1以上の安全な整数だけを受理し、方式と合わない子のキーを拒否する。パッチはunionの値全体を置き換える。保存値は方針と割当だけとし、記憶値・追従の一時停止・DOMの状態を含めない。

```ts
declare const TONNETZ_SHAPE_PRESET_IDS: readonly ['orthogonal', 'triangular', 'wicki-hayden', 'wicki-hayden-vertical', 'janko']; // ダイアログの並びの順
type TonnetzShapePresetId = (typeof TONNETZ_SHAPE_PRESET_IDS)[number];
type TonnetzShapePresets = Readonly<Record<TonnetzShapePresetId, TonnetzShape>>; // 値は defaults.ts
declare function findTonnetzShapePreset(presets: TonnetzShapePresets, shape: TonnetzShape): TonnetzShapePresetId | null;
declare const TONNETZ_SHAPE_MAX_EXTRA_EDGES: 12;
declare function nextTonnetzExtraEdge(shape: TonnetzShape): PythagoreanMonzo | null; // 「辺を追加」で足す音程
declare function formatMonzoRatio(pitch: PythagoreanMonzo): string | null; // (5,-3) → "32/27"。指数の絶対値が256を超えたら null
type TonnetzIntervalView = Readonly<{ ratio: string | null; steps: number | null }>;
declare function describeTonnetzInterval(space: MusicalSpace, interval: PythagoreanMonzo): TonnetzIntervalView;
type TonnetzIntervalQuality = 'diminished' | 'minor' | 'perfect' | 'major' | 'augmented';
type TonnetzIntervalChoice = Readonly<{ id: string; name: IntervalName; quality: TonnetzIntervalQuality; interval: PythagoreanMonzo; view: TonnetzIntervalView }>; // id は `${度数}:${性質の値}`
declare function listTonnetzIntervalChoices(space: MusicalSpace): readonly TonnetzIntervalChoice[]; // 1〜8度の27個
declare function findTonnetzIntervalChoice(choices: readonly TonnetzIntervalChoice[], interval: PythagoreanMonzo): TonnetzIntervalChoice | null;
declare function retargetTonnetzAxis(shape: TonnetzShape, axisIndex: 0 | 1, interval: PythagoreanMonzo, drawnShape: TonnetzShape): TonnetzShape;
declare function arrangeTonnetzAxes(space: MusicalSpace, shape: TonnetzShape, arrangement: 'orthogonal' | 'triangular'): TonnetzShape | null;
declare function matchesTonnetzArrangement(space: MusicalSpace, shape: TonnetzShape, arrangement: 'orthogonal' | 'triangular'): boolean;
type TonnetzShapeIssue = TonnetzShapeError['code'] | 'TooManyEdges';
declare function inspectTonnetzShape(space: MusicalSpace, shape: TonnetzShape, deformation: TonnetzDeformation): TonnetzShapeIssue | null;
// 再公開: IntervalName(第7.2節)、listRepeatedTonnetzEdges(第7.3節)
```

`ConfigPatch.tonnetzShape` は `Partial<TonnetzShape>` で、指定した葉(`axes`・`extraEdges` は配列ごと、`nodeSize`)だけを更新し、ほかの設定を保つ。`ConfigPatch.tonnetzDeformation` は `Partial<TonnetzDeformation>` で、同じく指定した葉だけを更新する。読込時の欠損は既定値で補い、[第7.3節](#section-7-3)の述語に外れる欄と上限を超える追加の辺はその欄だけを既定へ戻す。前の形式 `{preset, shear, mirrored}` は未知の項目として既定へ戻す。軸に `drawEdge` がなく `edges` を持つ形式は、軸を既定へ戻し、`edges` を未知の項目として通知し、追加の辺を既定で補う。パッチでは不正値や未知キーがあれば全体を拒否する。runtimeは形と変形のどちらの更新も、更新後の形と変形の組を `resolveTonnetzShape` で確かめ、解決できなければ通知して変えない(形は「トネッツ図の形の設定が無効です。」、変形は「トネッツ図の変形の設定が無効です。」)。runtimeは今の曲の音律と設定から解いた結果を `SceneInput.tonnetzShape` として渡し、解けなければ `null` でトネッツ図を描かない。`inspectTonnetzShape` は編集中の形を今の変形と組にして、`resolveTonnetzShape` の誤りの種類と追加の辺の上限(`TooManyEdges`)で調べ、使える形なら `null` を返す。読込とパッチの検証と同じ規則を使う。`formatMonzoRatio` は `2^two·3^three` を既約の `分子/分母` で書き、指数の絶対値が256を超えれば `null` を返す。`describeTonnetzInterval` はダイアログの表示のために、音程の比(`formatMonzoRatio` と同じ)と曲の音律でのステップ数(離散ステップのない音律では `null`)を返す。`listTonnetzIntervalChoices` は[design 第4.6節](design.md#section-4-6)の音程の選択肢27個を、度数の順、同じ度数では性質の小さい順に、ID・上行の名前・性質・音程・表示とともに返す。結果は深く凍結する。`findTonnetzIntervalChoice` は同じ指数の選択肢を返し、なければ `null` を返す。`findTonnetzShapePreset` は `TONNETZ_SHAPE_PRESET_IDS` の順で、形が設定の値として等しい最初のプリセットのIDを返す。`nextTonnetzExtraEdge` は、追加の辺が上限未満なら、design 第4.6節の候補の順で、どの軸とも追加の辺とも同じ辺(符号違いを含む)でない最初の音程を返し、なければ `null` を返す。`retargetTonnetzAxis` は `shape` の軸の音程を置き換えた形を返し、`drawnShape`(図に出ている形)の軸から `solveTonnetzHorizontalForm` で `h` が解ければ、それを保つようその軸の横の位置を `h·interval`(12桁に丸める)にし、解けなければ横の位置を変えない。`arrangeTonnetzAxes` は2つの軸の横の位置を[design 第4.6節](design.md#section-4-6)の式で解き直した形を返し、軸の音程・`drawEdge`・追加の辺・ノードの大きさは変えない。軸のステップ数が求まらない音律では `null` を返す。どちらも入力を変更せず、結果を深く凍結する。`matchesTonnetzArrangement` は、`arrangeTonnetzAxes` の結果があり、その2つの軸の横の位置がどちらも `shape` の値と `|a − b| ≤ 10⁻⁹·max(1, |a|, |b|)` で等しいときだけ真を返す。C10はこの検証と深い不変性、同じ辺(描く軸と同じ追加の辺、符号違いの追加の辺どうし)を読込でもパッチでも受けること、`inspectTonnetzShape` の各理由と `null`、比の既知の値と上限の境界、選択肢の数・順・既知の値(減1度 `(11,-7)` は `2048/2187`・−1ステップ、完全5度は `3/2`・7ステップなど)と純正律でのステップ数の `null`、軸の選び直しで `h` が変わらないことと既知の横の位置(綴りどおりの直交の軸2を減4度にすると9.5、既定の直交の軸2を長3度にすると22)、配置で従来の4つのプリセットの横の位置が軸の音程から(今の横の位置によらず)再現されること・純正律での `null`、配置の一致の判定(プリセットと配置の結果で真、誤差の内と外の境界、もう一方の配置と純正律で偽)、プリセットの一致の判定、辺の候補の既知の値と上限、選択肢の検索の既知の値を、C12は形と変形の反映と保存、既存ノート・履歴・未保存判定の不変、入力開始時の射影の保持を保証する。

`layout.tonnetzFifthsStart` は五度列の開始位置を安全整数で保存する。欠損は無通知で既定値を補い、不正な保存値はその項目だけを補い、不正なパッチは全体を拒否する。application/configはUI用に `fifthChainRange` を再公開する。Sceneは、`tonnetzSpelledLabels` が偽のとき、今の音律の範囲に収めた開始位置で `closeFifthChain` と `formatPythagoreanPitchClass` を使ってノードのラベルだけを求める。真のときは従来の `spellPitchClass` を使う。閉じる位置でノードの座標・`noteName`・鍵の形・色の添字、鍵盤とピアノロールのラベルを変えない。C06は閉じる位置の反映と座標の不変、非12平均律での相対的な綴り、C10は補完とパッチ、C12は保存とProject・履歴・未保存判定の不変を保証する。

<a id="section-7-11"></a>
### 7.11 MidiInputPort / step-input / recording: 外部デバイスから入力する

```ts
interface AudioClockPort {
  sampleClock(): ClockSample;  // { audioTime: AudioSeconds; deviceMilliseconds: number }
}
interface MidiInputPort {
  listDevices(): Promise<Result<readonly MidiDeviceInfo[], MidiDeviceError>>;
  connect(deviceId: string): Promise<Result<void, MidiDeviceError>>;
  audioNow(): AudioSeconds;
  subscribe(listener: (event: MidiInputEvent) => void): () => void;
  disconnect(): void;
}
declare function reduceStepInput(state: StepInputState, event: MidiInputEvent, context: StepInputContext): StepInputTransition;
declare function stepInputCommitSize(state: StepInputState, event: MidiInputEvent): number | null;
declare function reduceRecording(
  state: RecordingState,
  event: Extract<MidiInputEvent, { type: 'note-on' | 'note-off' }>,
  context: RecordingContext
): RecordingTransition;
declare function finishRecording(state: RecordingState, context: RecordingClock & { trackId: TrackId }): RecordingTransition;
declare function recordingPreviews(state: RecordingState, context: RecordingClock & { trackId: TrackId }): readonly NotePreview[];
```

**時計:** `MidiInputEvent` の `receivedAt` は、portが機器の受信時刻を音声時刻へ直した値である。portは時計のport(`AudioClockPort`)からイベントごとに新しい対応の組を取る。`audioNow()` は「今」を同じ対応で返し、MIDIの許可を求めない。Web Audioのportが時計のportも兼ねる([design 第13.1節](design.md#section-13-1))。

**録音:** `RecordingContext` は受信時刻の再生位置(`PlaybackPosition`)、ループの範囲、行き先のトラック、音楽空間、代表射影、MIDIの基準を持つ。遷移はノート番号で鍵を区別してチャンネルを見ず、離したときにIDのないノート(`RecordedNoteDraft`)を返す。ループの周をまたいだ鍵は周ごとのノートに分ける。試聴の要求(キー `record:<ノート番号>`)とエラーも返す。runtimeがIDを与えて確定する([design 第13.4節](design.md#section-13-4))。

`stepInputCommitSize` は、そのイベントで和音を確定するときの確定するノートの数を返し、確定しないときは `null` を返す。ランタイムはこの数だけノートIDを用意してから `reduceStepInput` を呼ぶ。

非対応と許可の拒否は `MidiDeviceError` の `code` で区別する。Web MIDIの非対応や拒否はファイル編集を妨げない。アプリ起動だけで接続許可を要求せず、デバイス入力の有効化から開始する。

`MidiInputEvent` はデバイスID・チャンネル・ノート・ベロシティ・受信時刻を持つ正規化したnote-on/off、接続喪失。デバイスからの入力はステップ入力である。入力後の編集ヘッドが「始点に残す」のときは同じヘッドにグリッド1セルの長さで入力し、「終点に移動」のときは最初のnote-onから全鍵を離すまでを1和音として、最後のnote-offで一度だけヘッドを進める。どちらの設定でも、全鍵を離した時点で和音を1回の編集として確定する。押している間は半発光で示す。

`StepInputContext` に対象トラック・編集ヘッド・音律・設定・ID供給値を渡す。受信時刻を楽曲のtickへ暗黙に変換しない。接続喪失・切断・入力後の編集ヘッドの設定変更では保持状態と試聴を解除する。再生の開始と停止では解除しない。生MIDIバイトをapplicationへ漏らさない。

録音中は受信したノートをステップ入力に使わない。

**出力:** `MidiOutputPort` は入力と同じ形で、正規化したメッセージを音声時刻つきで送る([design 第13.3節](design.md#section-13-3))。

```ts
interface MidiOutputPort {
  listDevices(): Promise<Result<readonly MidiDeviceInfo[], MidiDeviceError>>;
  connect(deviceId: string): Promise<Result<void, MidiDeviceError>>;
  send(messages: readonly TimedMidiOutputMessage[]): void;  // { at: AudioSeconds; message: MidiOutputMessage }
  subscribe(listener: (event: MidiOutputEvent) => void): () => void;  // 接続中の機器の喪失
  disconnect(): void;
}
```

`MidiOutputMessage` はノートオン・ノートオフ・コントロールチェンジ・プログラムチェンジ・ピッチベンド(0〜16383、8192が中央)で、範囲外のメッセージは送らずに捨てる。そのうちノートを除く3つは `MidiControlOutputMessage`(`core/midi` の `MidiControlMessage` にチャンネルを足したもの)で、時刻付きのものを `TimedMidiControlMessage` とする。`send` は1回の呼び出しで時計の対応を1回取り、機器の時刻が今より前のメッセージは時刻なしで送る。接続していなければ何もしない。機器の送信の例外は外へ出さない。

**契約テスト C11:** velocity 0、和音、同音再打鍵、チャンネル分離、接続喪失、全鍵解放時の一度だけの前進、許可拒否・未対応をfake入力で検証する。時計の対応(出力の時刻の組、取れないときの代わり、負の時刻の0への丸め)、MIDI出力のport(バイト列、時刻の換算と今より前の即時の送信、範囲外の破棄、未接続と切断、接続の取消、送信の例外)と、録音の遷移(丸め、最短1 tick、和音、再打鍵、チャンネルを見ないこと、ループの周をまたぐ鍵、終了、音高のエラー、プレビュー)も検証する。実機接続は別途手動チェックとして残す。

<a id="section-7-12"></a>
### 7.12 runtime: 組み立てとライフサイクル

`EditorIntent` の `app-blurred` は窓の失焦を表し、ジェスチャ・試聴・ステップ入力の押鍵状態・レイアウトのプレビュー・開いたメニューと変化点のダイアログを取り消す。再生と録音は続ける。UIは窓の `blur` で通知する。ページの非表示(最小化・別のタブ・ほかの窓に覆われたとき)は、その前に窓の `blur` が届くので別の意図を持たず、再生と録音を続ける。

```ts
interface EditorController {
  getSnapshot(): AppSnapshot;
  subscribe(listener: () => void): () => void;
  dispatch(intent: EditorIntent): void;
  dispose(): void;
}
interface TimerPort {
  every(intervalMs: number, callback: () => void): () => void;
  after(delayMs: number, callback: () => void): () => void;
  onFrame(callback: () => void): () => void;
}
declare function createEditor(initial: EditorInitialState, ports: EditorPorts): EditorController;
```

`EditorPorts` は音声・タイマー・ファイル・自動保存・設定・MIDI入力・MIDI出力のport、JSONとSMFのcodec、ID生成をまとめた注入対象。`EditorIntent` はジェスチャ、編集、シーク、再生・停止、Undo/Redo、表示・設定変更、読込・保存を区別した意味的な要求で、ポインタの要求はボタンと修飾キーも持つ。`AppSnapshot` は不変のEditorState、描画用のScene、有効な配色、開いている変化点のダイアログの対象と値、再生・ジェスチャ・読込の状態、Undo/Redoの可否、未保存の有無、確認待ち、通知を持つ。ジェスチャ中はSceneのヘッドだけが動き、EditorStateの編集ヘッドは確定まで変わらない。クリップボードはランタイムの状態で、スナップショットには貼り付けの可否と、ロックの解除の確認待ちだけを出す。確認の結果は意図として受け取る。ブラウザの `TimerPort` は `every`・`after` をWorkerの時計で動かし、ページが非表示の間も間引かれない([design 第13.1節](design.md#section-13-1))。C11は、fakeのWorkerで開始・時刻の通知・取消・取消の後の通知の無視と、Workerを作れないときの主スレッドのタイマーへの切り替えを確かめる。

`EditorIntent` は `Readonly<{ type: 'update-keymap'; patch: Partial<Keymap> }>` を受け取り、`AppSnapshot` は `keymap: Keymap` を公開する。`InteractionConfig` にキー割当を重ねて持たず、ランタイムが設定を検証・反映し、UIはsnapshotの現在値で表示とショートカット解決を行う。組込み既定値はcompositionから復帰操作用に注入する。

`EditorIntent` は `Readonly<{ type: 'preview-layout'; patch: Partial<LayoutPreferences> }>`、`Readonly<{ type: 'update-layout'; patch: Partial<LayoutPreferences> }>`、`Readonly<{ type: 'cancel-layout-preview' }>` を受け取り、`AppSnapshot` は表示中の `layoutPreferences: LayoutPreferences` を公開する(保存形式の `AppConfig.layout` と同じ型。Sceneの配置済みの矩形 `geometry.layout` と区別するため、名前を変えている)。`preview-layout` は保存済みのlayoutへ `applyLayoutPatch` でパッチを当てて検証した値を表示用状態に置き、保存しない。表示用状態がなかったときは、その時点の保存済みのlayoutと編集面の大きさをSceneの `layoutAnchor` とし、表示用状態を捨てるか確定するまで保つ。不正なパッチは無視する。`update-layout` は `applyConfigPatch` で検証して保存し、表示用状態を捨てる。不正なら通知して有効値を保ち、同値なら保存を省く。`cancel-layout-preview` と `app-blurred` は表示用状態を捨てる。`preview-layout` と `update-layout` はジェスチャ中(`gestureActive`)は無視する。表示用状態がある間は `pointer-down`・`pointer-click-count`・`pointer-wheel`・`track-pointer-down`・`track-click-count` を無視する。表示中のlayoutが変わるたびに、Scene・当たり判定・viewportの範囲制限へ同じ値を使い、範囲を超えたviewportだけを窓のリサイズと同じく詰める。表示用状態はジェスチャに数えない。

`EditorIntent` は `set-velocity-lane-minimized`(`value`)、`close-timeline-editor`、`open-file`(MIDIとマスターを1つの選択で開く)も受け取る。トラック一覧・トネッツ図・鍵盤の最小化は `update-layout` のフラグで変える。`AppSnapshot` は下記の `timelineEditor` を公開する。起動時に自動保存の記録があれば、最初のsnapshotを返す前に確認なしで復元し、復元したProjectは未保存で保存先を持たない。変化点のダイアログはマウスの割当の操作「テンポ・拍子・調の編集」で開き、Projectの置き換え・`cancel-gesture`・`app-hidden`・`close-timeline-editor` で閉じる。

`AppSnapshot` は `recording: boolean`(録音中)と `sound: SoundPreferences` を公開し、`EditorIntent` は `update-sound`(`patch`)を受け取る。キー割当のコマンド `toggle-recording` で録音を切り替える。録音中は `canUndo`・`canRedo` を偽にし、`undo`・`redo` を無視する。再生の停止(ページの非表示、Projectの置き換え、`dispose` を含む)の前に録音を終える([design 第13.4節](design.md#section-13-4))。

`SoundOutput` は `'built-in' | 'soundfont' | 'midi-device'` で、`SoundPreferences` は `output` に加えて、再選択を案内するためのファイル名 `soundFontName: string | null` を持つ。SoundFontのファイルの中身は設定へ保存しない。`AppSnapshot.soundFont` は `{ status: 'empty' | 'loading' | 'ready'; name: string | null; error: string | null }` を公開し、`EditorIntent` は `load-soundfont`(ファイルを選んで読み込む)と `unload-soundfont` を受け取る。設定がSoundFontでも、読み込んだ音源がなければ今の発音先は `'built-in'` になる。読込中と読込の失敗では、前に読み込んだ音源があればそれを使い続ける。読込に成功すると `output` を `'soundfont'` に、`soundFontName` をそのファイル名にし、`unload-soundfont` は `output` を `'built-in'` に、`soundFontName` を `null` に戻す(U274)。`createSoundFontPort` は、`AudioPort` と共有する `AudioContext` と出力先のノードを非同期に返す関数を受け取る。Web Audioのportの `prepareOutput()` がその関数で、音声出力を準備してから `{ context, output }`(`output` は内蔵音源と共有するマスターの音量のノード)を返し、準備できなければ `AudioError` を返す。

`AppSnapshot` は出力機器の状態 `midiOutput`(入力の `midiInput` と同じ形)と、今の発音先 `soundDestination: SoundOutput`を公開し、`EditorIntent` は `connect-midi-output`(`deviceId`)と `disconnect-midi-output` を受け取る。`refresh-midi-devices` は入力と出力の一覧を更新し、覚えた名前の出力機器があれば接続する([design 第13.3節](design.md#section-13-3))。打楽器トラックのミュートとソロは、今の発音先が `'built-in'` の間は無効にし、`'soundfont'` と `'midi-device'` の間は有効にする(U275)。

`Track.color` は必須である([spec 第3.9節](spec.md#section-3-9))。テーマの `trackPalette` は新しいトラックに与える色の並びで、ランタイムはトラックの追加、新規作成、MIDIの読込で、その時点の有効な配色のテーマの `trackPalette` を使う。`EditorInitialState.createNewProject` はその並びを引数に受け取る。`set-track-color` の `color` はnullを取らない。`AppSnapshot.trackRows` の行は表示色 `color` を持つ。

テンポ・拍子・調の変化点の意図は、編集ヘッドではなくtickで対象を指す次の3つである。変化点の選択はセッションに持つ。

```ts
type TimelinePointValue =
  | Readonly<{ lane: 'tempo'; bpm: number }>
  | Readonly<{ lane: 'meter'; numerator: number; denominator: number }>
  | Readonly<{ lane: 'scale'; scale: ScaleDefinition }>;
type TimelinePointRef = Readonly<{ lane: TimelineLane; at: Tick }>;
type TimelineEditorSnapshot = Readonly<{
  mode: 'edit' | 'add';       // 開いた時点で at に value.lane の種類の変化点があれば edit
  at: Tick;
  value: TimelinePointValue;  // at で有効な値(edit では変化点の値)
}>;
// EditorIntent に足す
| Readonly<{ type: 'add-timeline-point'; at: Tick; value: TimelinePointValue }>
| Readonly<{ type: 'set-timeline-point'; at: Tick; value: TimelinePointValue }>
| Readonly<{ type: 'delete-timeline-point'; lane: TimelineLane; at: Tick }>
// AppSnapshot
timelineEditor: TimelineEditorSnapshot | null;
// EditorSession
timelineSelection: readonly TimelinePointRef[];
```

`add-timeline-point` は `at` に同じ種類の変化点がなければ加え(その位置で有効な値や既定値と同じ値でも明示した変化点として加える。[spec 第5.4節](spec.md#section-5-4))、加えた変化点を選んで、開いている追加のダイアログを閉じる。既にあれば何もしない。`set-timeline-point` は `at` の同じ種類の変化点の値を置き換え、なければ、または同じ値なら何もしない。`delete-timeline-point` は `at` の同じ種類の変化点を消し、なければ何もしない。どれも1回の編集で、ジェスチャ中は無視し、`at` をグリッドへ丸めない。値の範囲(テンポのBPM、拍子の分子と分母、標準調号)と `at`(0以上の安全な整数)が不正なら、通知して何もしない。ダイアログはこの3つの意図だけでProjectを変える。`edit` の対象の変化点がなくなれば(Undo等)、runtimeがダイアログを閉じる。

`EditorSession.timelineSelection` はノートの `selection` と独立で、存在し、表示中のレーンにある変化点だけを持つ([design 第8.7節](design.md#section-8-7)の `reconcileTimelineSelection`)。Sceneの時間軸の印と左端の値(`carried`)は、選ばれているかを `selected` で持つ。キー割当の「選択を削除」は選んだノートと変化点を1回の編集で消し、「すべて選択」は編集できるトラックの全ノートと表示中のレーンのすべての変化点を選び、「キャンセル」は取り消す操作がなければ両方の選択を空にする。`add-timeline-point` は加えた変化点だけを選び、ノートの選択を空にし、編集ヘッドを加えた位置へ動かす(1回の編集で、Undoで戻る)。`set-timeline-point` は編集動作の設定 `AppConfig.mouse.editing.headAfterEdit`(`position / nearest-grid / preserve`、既定は `nearest-grid`)に従ってヘッドを動かす。

ループ範囲のジェスチャ(`LoopRangeStart.fixedTick` を持つ)は、閾値を越えずに終わったら確定を出さず、ループの端で始めたときは反対の端のtickを丸めずに固定する。

`getSnapshot` は更新がない間は同じ参照を返す。`AppSnapshot.trackRows` は、Projectとセッションが変わらない間は、ほかの理由でsnapshotを作り直しても同じ参照を返す。購読解除は以後の通知を止める。`dispose` はタイマー・購読・予約音・試聴をすべて解除し、冪等とする。古い読込結果や再生開始結果で新しい状態を上書きしない。

ランタイムは可変の現在値を所有するが、過去のsnapshotを書き換えない。UIの再マウントやReact Strict Modeで音源・購読が二重起動しないライフサイクルにする。

**契約テスト C12:** subscribe/unsubscribe、snapshot参照の安定、失敗通知、dispose後の無通知・無発音、古い非同期結果の破棄、連続する再生・停止・読込の順序をfake portで検証する。試聴、ジェスチャ中のヘッド、再生中の編集([第3.12節](spec.md#section-3-12)の表の各行)、トラックの切替([第3.9節](spec.md#section-3-9))、クリップボード、キーボードでの編集、未保存の判定を、ランタイムの操作列で確認する。テンポ・拍子・調号について、[第3.14節](spec.md#section-3-14)の変更・削除・追加と、ダイアログの対象(押した変化点、スナップに従って丸めた押した位置)・表示値・変化点の有無の一致、グリッドに乗っていない変化点の変更・削除、ノートと変化点のまとめた選択(置換・追加・除外・反転、時間範囲選択、すべて選択、Undo・Redoでの復元)、選んだノートと変化点の削除と移動(ドラッグとキーボード、重なった変化点の置き換え、複製、確定前の表示とキャンセル)、既にあるノート・変化点を編集した後の編集ヘッドの3つの方式、表示値を変えない操作の無変更、入力・過去snapshotの不変性とUndo/Redoを保証する。配色の更新・保存・失敗時の継続・連続更新の保存順、配色と調号の更新で再生の予約を作り直さないことも確認する。SoundFontは、読込の成功・失敗・選択の取消・解除、読込中の前の音源の維持、dispose後の無読込、試聴・ステップ入力・録音のモニタの行き先、打楽器、ミュートでの保持イベントの取消とミュートの解除での送り直し、再生の開始とループの周ごとの音色の送信(周の始端の時刻)、読込の失敗の通知、再生中・試聴中の `dispose` の後にportを呼ばないことをfake portで確認する。

配色の更新要求とスケールの編集要求は別の意図にする。compositionから `TimelineDefaults` を注入し、照会・Scene・編集・transportへ同じ値を渡す。編集のダイアログの表示値と実際の変化点の有無を区別し、表示・シーク・再生・ダイアログの開閉・無変更の失焦ではProject・履歴・未保存状態を変えない。ダイアログの対象と値は `AppSnapshot.timelineEditor` で公開し、値は対象のtickで照会して小節線へ丸めない。配色の更新は `applyConfigPatch` を通して保存し、Projectと履歴に触れない。キー割当・マウス・layoutの設定も同じ検証・保存経路へ接続し、書込失敗時の編集継続、連続更新の保存順、再起動後の復元を検証する。

キー割当では、初期値と更新後のキー割当の公開、同値更新での参照保持・保存省略、不正パッチでの無変更、一般設定・配色と交互に更新した際の保持と保存順、保存失敗後も新しい割当を使えること、Project・履歴・未保存状態・過去snapshotの不変をC12で確認する。再生中の更新で再生状態と音声予約を変えないことも保証する。

キー割当のUIのE2Eでは、入力・候補更新・取消・全体復帰の確認表示だけでは有効値と保存内容が変わらず、確定時だけ更新することを確認する。子モーダルによる一覧操作の遮断、起点へのフォーカス復帰、KeyChordごとの行表示と読みやすさ、単体復帰の競合確認と全体復帰の承認／取消、閉じた後の実行と再起動後の復元も検証する。

**マウスの設定のC12:** `AppSnapshot.mouse` と `EditorIntent` の `update-mouse` は現在のAppConfigを唯一の有効値として公開・保存する。同値更新の省略、他設定との交互更新と保存順、保存失敗後の継続、過去snapshotの不変、Project・履歴・音声予約の無変更を保証する。更新をジェスチャ中に受けても進行中のmouseと開始用修飾の消費集合は保持し、次の操作から新しい設定を使う。`GestureInput.options` はruntimeが生の4修飾キーから解決する。

**領域の大きさのC12:** 表示用状態でsnapshotの `layoutPreferences` とSceneの配置が変わって保存されないこと、確定で1回だけ保存されること、取消・`app-blurred` で保存済みの値へ戻ること、不正なパッチと同値の確定、ジェスチャ中の無視、表示用状態の間の押下でノートもジェスチャも始まらないこと、保存失敗後の継続と再起動後の復元を確認する。どの操作でもProject・履歴・未保存状態・音声予約・追従の一時停止・過去snapshotを変えず、縦倍率・時間倍率と、範囲内のscrollY・scrollTickを保つことも保証する。ベロシティレーンの高さを下げてピアノロールが高くなり、下端までスクロールしていたscrollYが範囲を超える場合は、範囲の端へ詰めることを確かめる。

**ポインタの入力接続:** `pointer-down` は `area / point / pointerId / button / buttons / modifiers`、`pointer-move` と `pointer-up` は `point / pointerId / buttons / modifiers` を受ける。buttonはleft/middle/right、buttonsはDOMのビット集合(left=1、right=2、middle=4)、modifiersは独立した4フラグである。`pointer-wheel` は `area / point / deltaX / deltaY / modifiers` を受け、deltaはUIでCSSpxへ換算する。`pointer-click-count` は `area / point / pointerId / button / detail / modifiers` を受け、click/auxclickのdetailだけを使う。

`AppSnapshot.contextMenu` は `Readonly<{ point: Point; targetId: NoteId | null }> | null`。pointは編集面の座標で、UIが表示位置へ換算する。`close-context-menu` で閉じ、設定やProjectへ保存しない。snapshotの点は入力から複製して保持する。パン・ズームも `gestureActive` に含め、開始・終了を購読へ通知する。単発commandは既存のショートカット処理へ一度だけ渡す。

クリックとドラッグの候補、mouse、消費修飾、選択、Sceneの文脈は押下時に保持する。閾値で別の候補へ切り替えるときは暫定inputを取消し、元の点からドラッグを始める。同じinputの継続ではIDとanchorを保つ。最後の移動が解放時だけ届く場合と、buttonsから開始ボタンの解放を検出した場合も同じ確定経路を使う。追加ボタンの取消はmoveからも解決し、残るボタンの解放を新しいクリックにしない。回数通知は両方のクリックが有効な場合だけ最初の押下の対象・設定でdouble-clickを解決し、重複通知から再実行しない。編集中のwheelは視点を変えない。

**修飾キーのDOM接続:** `EditorIntent` は `Readonly<{ type: 'pointer-modifiers'; modifiers: PointerModifiers }>` を受ける。runtimeが所有中の最後の点を使って補助を再評価し、自動スクロールの補正を保つ。開始時のmodifiersと割当は書き換えず、主操作を再開始しない。keydown/upは共通の局所UI判定を通し、入力欄・ダイアログ・キー収集・色ピッカー・メニュー・IME・AltGraphを優先する。Altによるブラウザメニューを抑止する前にも必要な補助更新を届ける。

通常up後のlostcaptureはクリック履歴とmenuを保つ。所有外のpointercancel/lostcaptureは所有中の操作へ触れない。外部取消・失焦・非表示・Project置き換えでは操作とクリック履歴を消し、menuを閉じる。前の解放を受け取れなくても次の新規pointerdownで復旧する。Chromeでは左・中・右のnative double-click、chord、実lostcapture、領域外の解放を確認した。保存設定からのCtrl/Meta別のパン・ズーム、本体のリサイズ・ベロシティ、停止中ポインタでの補助更新と入力欄の抑止、wheelのline/page換算も `mouse-input.spec.ts` で保証する。

**トラック操作:** `EditorIntent` は `track-pointer-down`(`trackId / context / point / pointerId / button / buttons / modifiers`)、`track-pointer-move`・`track-pointer-up`(`pointerId / point / buttons / modifiers / toIndex`)、`track-pointer-cancel`(`pointerId`)、`track-click-count`(`trackId / context / pointerId / button / detail`)、`cancel-track-rename` を受ける。contextは `TrackPointerContext`(`track-row / track-visibility / track-solo`)、pointはクライアント座標で閾値だけに使う。`AppSnapshot` は `trackDrag: { trackId; toIndex } | null` と `renamingTrackId` を公開する。押下の時点でトラック一覧が最小化されていれば(`layoutPreferences.trackPanelMinimized`)、その押下の `track-row` の並べ替え(`reorder-track`)と改名(`rename-track`)の割当を実行せず、`trackDrag` は null のまま、`renamingTrackId` も変えない(最小化した一覧の色見本、[spec 第3.17節](spec.md#section-3-17))。C12で既定・変更割当、閾値、取消、最初の押下の設定による回数通知、無効な対象、最小化中の並べ替えと改名の抑止、改名状態の消去、履歴と過去snapshotの不変を確認する。

**追従・記憶・重なり補正のC06・C12・E2E:** snapshotは指定値を変えずに追従中／一時停止／OFFを区別する表示値 `followPlayback: on / suspended / off` を持ち、`resume-follow-playback` で一時停止だけを解除する。記憶値はruntime内に保持する。

C06では端の幅・左端無効の描画と当たり判定の一致、編集対象自身も含む短縮後のプレビュー、共有Yを確認する。C12では記憶の更新・取消・無変更・Project置き換え、リサイズと単独クリック選択による長さの記憶が記憶の方式でだけ働くこと、固定音価のm/n拍からのtick長、保存版0の既存データの補完と復元、兄弟設定の連続保存、保存失敗後の編集継続、再生追従の再開条件、固定座標と累積スクロール、主編集と補正の失敗時の原子性・Undo/Redoを確認する。編集対象を短縮しても発行済みIDと主編集のヘッドを保ち、記憶には補正後の長さを使うことも保証する。設定変更は音声予約を変更せず、再生中の主編集と補正は1回の更新として扱う。

E2Eでは、入力と選択の方針設定、前後どちらから重ねても前側が短縮されるプレビュー・確定・取消・Undo/Redo、置換、入力の自動スクロール、追従の停止と手動再開、マウス設定の確定・取消・競合解消・単体/全体復帰・再起動を確認する。`mouse-integration.spec.ts` は、ダイアログで変えた設定の編集への反映と再起動後の保持、音高追従と縦の自動スクロールでの3領域の共通Y、取消とNoteOnの保持、ダイアログ・入力欄の優先、再生中の移動による追従の一時停止と再開を、機能をまたいで確認する。
