# Tonnetz Roll 公開型と契約

この文書は公開APIの型、成功・失敗時の振る舞い、契約テストの保証を定める。全体の案内は [plan.md](plan.md)、仕様は [spec.md](spec.md)、基本設計は [design.md](design.md) を参照する。

<a id="section-7"></a>
## 7. 公開契約と契約テスト

型とシグネチャの正本は各モジュールの `index.ts` である。ここには設計の材料になる主要なものと、型だけでは分からない保証を書く。実装済みの範囲では、契約テストの項目もテストコードを正本とし([第12節](plan.md#section-12))、番号と保証の要約だけを書く。テストは `tests/contracts/` と `tests/properties/` に契約番号から始まる名前で置く。

公開DTOはportのハンドルを除きdeep readonlyとし、APIは入力を変更しない。想定内の失敗を `Result` で返す関数は例外を投げず、エラーは機械判定可能な `code` と対象・理由を持つ。`Point` と `Rect` はCSSピクセルの点・矩形を表す。

<a id="section-7-1"></a>
### 7.1 model: 正しい値を構築する

```ts
type Brand<T, Name extends string> = T & { readonly __brand: Name };
type Tick = Brand<number, 'Tick'>;
type TickDuration = Brand<number, 'TickDuration'>;
type NoteId = Brand<string, 'NoteId'>;
type TrackId = Brand<string, 'TrackId'>;
type VoiceId = Brand<string, 'VoiceId'>;
type RunId = Brand<string, 'RunId'>;
type AudioSeconds = Brand<number, 'AudioSeconds'>;
type Velocity = Brand<number, 'Velocity'>;
type MidiNote = Brand<number, 'MidiNote'>;
type Result<T, E> =
  | Readonly<{ ok: true; value: T }>
  | Readonly<{ ok: false; error: E }>;
type Diagnostic = Readonly<{
  code: string;
  severity: 'info' | 'warning';
  message: string;
  noteIds: readonly NoteId[];
}>;
type Ratio = Readonly<{ numerator: number; denominator: number }>;
type PythagoreanMonzo = Readonly<{ two: number; three: number }>;
type MonzoForm = Readonly<{ two: number; three: number }>;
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
type MusicalSpace = Readonly<{ tuning: Tuning }>;
type Note = Readonly<{
  id: NoteId;
  trackId: TrackId;
  pitch: PythagoreanMonzo;
  start: Tick;
  duration: TickDuration;
  velocity: Velocity;
}>;
type OklchColor = Readonly<{ l: number; c: number; h: number; alpha: number }>;
type Track = Readonly<{
  id: TrackId;
  name: string;
  midiChannel: number;
  color: OklchColor;
  passthrough: readonly PassthroughEvent[];
}>;
type PassthroughEvent = Readonly<{
  tick: Tick;
  event: Readonly<{ type: string } & Record<string, unknown>>;
}>;
type TrackView = Readonly<{
  visible: boolean;
  locked: boolean;
  muted: boolean;
  soloed: boolean;
}>;
type TempoPoint = Readonly<{ at: Tick; microsecondsPerQuarter: number }>;
type MeterPoint = Readonly<{ at: Tick; numerator: number; denominator: number }>;
type Project = Readonly<{
  schemaVersion: 0;
  title: string;
  ppq: number;
  space: MusicalSpace;
  tracks: readonly Track[];
  notes: readonly Note[];
  tempoMap: readonly TempoPoint[];
  meterMap: readonly MeterPoint[];
  scaleMap: readonly ScalePoint[];
  conductorEvents: readonly PassthroughEvent[];
}>;

declare function makeOklchColor(value: unknown): Result<OklchColor, ColorError>;
```

```ts
declare function validateProject(input: unknown): Result<Project, readonly ValidationIssue[]>;
declare function makeNote(input: NoteInput, project: Project): Result<Note, NoteError>;
declare function makeTick(input: number): Result<Tick, ValueError>;
declare function makeDuration(input: number): Result<TickDuration, ValueError>;
declare function nextTrackColor(tracks: readonly Pick<Track, 'color'>[], palette: readonly [OklchColor, ...OklchColor[]]): OklchColor;
```

`NoteInput` は `Note` と同じフィールドを持つ未検証の値、`ValidationIssue` は `path/code/message`。`nextTrackColor` は新しいトラックに与える色を、既定の色の並び(テーマの `trackPalette`)のうち `tracks` が使っている数の最も少ない色(同数なら並びの先の色)として返す。色は4成分の完全一致で数える([spec 第3.9節](spec.md#section-3-9))。Projectの参照整合性まで検証する。音律の数学的妥当性と、現在のUIでその音律を編集できるかは区別する。想定内の不正データで例外を送出しない。

**契約テスト C01:** モデル値の範囲・構造・参照整合性とマップの不変条件を検証する。不正値を拒否し、正常値の意味と入力を保つことを保証する。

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
type RepresentativeProjection = Readonly<{
  horizontalForm: MonzoForm;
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

`PitchSystemDefinition` は音名の基準と編集可能周波数範囲を持つ。`PitchSystem` はstep幅・周期step数・編集可能step範囲を返し、離散stepがない場合はnullとする。`describeStep` は周期・step・音名・鍵形・色添字・スケール所属を返し、未対応情報はnullとする。音律を12平均律へ丸めず、原点が整数stepにない12等分律も構築できる。

`resolvePitch` は乗法モデルを対数領域で解釈し、等分律のstepを整数演算で求める([design 第4.1節](design.md#section-4-1))。純正律では `stepFromOrigin` がnull。範囲外、逆写像不能、標準鍵盤非対応を区別する。`samePitchPeriod` は等分律で同じ音高になる最小差を返し、離散stepがない場合は `NoDiscreteSteps` とする。

`representGridStep` は目標stepを保ち、表示射影で原点とのX差が最小の音高を返す。同距離では小さいXを選ぶ。周期のX差が0・判別不能な射影と到達不能な音高は型付きエラーとし、境界には倍率に依存しない正規化済み許容差を使う。

`stepOffset` はstep数に対応する指数差分を返す。負数は正数の差分を符号反転し、`-0` は作らず、0は零ベクトルを返す。ジェスチャ中は開始時の射影を使う。

`spellPitchClass` は原点Cの12平均律に限り、`three + 1` の五度圏位置からオクターブなしの綴りを返す。文字は `FCGDAEB`、変化記号は7での商で決め、5つ以上は `B♯×5` の形式にする。他の体系ではnullを返す([spec 第3.18節](spec.md#section-3-18))。

`formatPythagoreanPitchClass` は音律によらない原点Cからの相対的な綴りを返す。`fifthChainRange` は周期内の3の指数範囲を返し、`closeFifthChain` は同音周期の整数倍を加えて3の指数を指定区間へ収める。`start` は安全整数なら表示範囲外も受ける。離散stepなしは `NoDiscreteSteps`、閉じられない長さ・指数・結果は `OutOfRange` とする。

`nameInterval` と `intervalFromName` は3-limitの音程と方向・度数・性質の名前を相互変換する。規則は音律に依存しない([design 第4.6節](design.md#section-4-6))。1度は上行で表し、下行の1度は性質を逆にした上行と同じ。範囲外は `OutOfRange`、不正な名前は `InvalidIntervalName` とする。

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

`compactMidiControls` は1つのチャンネルへ届いた制御の列を、同じ順に適用したときの状態を保つ短い列へ縮める。規則は[design 第13.3節](design.md#section-13-3)に従い、値の範囲は呼び出し元が検証する。縮小は冪等で、入力を変更せず、結果を凍結する。

**契約テスト C02:** 音高解決、代表選択、綴り、音程名、スケール照会、MIDI変換の境界と決定性を検証する。表示変更が保存済みの座標や履歴を変えず、失敗時に不正な音律・射影・音高を区別することを保証する。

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
}>;
type ResolvedTonnetzShape = Readonly<{
  horizontalForm: MonzoForm;
  deformation: TonnetzDeformation;
  edges: readonly PythagoreanMonzo[]; // 描く軸(軸1、軸2の順)と追加の辺から、前と同じ辺を除いたもの
}>;
type TonnetzShapeError = Readonly<{
  code: 'InvalidShape' | 'ParallelAxes' | 'ZeroEdge' | 'DegenerateShape' | 'OutOfRange';
  message: string;
}>;
declare function isTonnetzShapeAxes(value: unknown): value is TonnetzShape['axes'];
declare function isTonnetzExtraEdges(value: unknown): value is TonnetzShape['extraEdges'];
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

`TonnetzLayout` は表示用横方向と原点、`TonnetzTransform` は検証済みの正則変換を表す。縦位置は `referenceY - pixelsPerOctave * log2(f/referenceHz)` で決める。画面点から音高への逆変換はなく、ノード入力は当たり判定が返す音高を使う。

`stepAtY` は最寄りstepを返し、行境界では低い音高を選ぶ。無効な軸・体系・座標、非離散体系、編集範囲外は型付きエラーとする。`pixelsPerOctave` は対数周波数あたりの画素数で、音律の周期をオクターブに限定しない。

`representativeProjection` は現在の図形の横方向から格子原点との差を求める不変DTOを返す。画面の平行移動は含めず、図形は含める。applicationは入力開始時に取得してpitchへ渡す。

`resolveTonnetzShape` は形を検証し、軸から解いた横の形式 `h`、変形、描く辺を返す([design 第4.6節](design.md#section-4-6))。辺は描く軸を軸順に並べ、追加辺を続けて同じか符号違いの辺を除き、番号は `TonnetzEdgeKind` に対応する。同じ辺は形の検証時に拒否しない。平行軸は `ParallelAxes`、零の追加辺は `ZeroEdge`、その他の不正は `InvalidShape`、画面上の退化(等分律では周期の横幅 `h·c` が0)は `DegenerateShape`、有限範囲外は `OutOfRange` とする。音律の種類やstep数では拒否しない。結果はdeep readonlyで入力を変えない。`listRepeatedTonnetzEdges` は描く軸と先行する追加辺に重複する追加辺の番号を返す。描かない軸は比較せず、形を検証しない。入力を変えず、凍結した配列を返す。

`buildTonnetzTransform` は横方向を `a·(σ·h·horizontalScale + s·pixelsPerOctave·ℓ)`(`σ` は反転の±1、`a` は伸縮、`s` はシアー、`ℓ` は `monzoLog2Sizes`)で変形し、`twoVector`・`threeVector` と射影に反映する。縦位置は変えない。伸縮は有限の正数、シアーは有限値、反転は真偽値とし、不正なら `GeometryError`。伸縮は代表を変えず、反転とシアーは変え得る。`nearestNodeDistance` は画面上の格子で最短の2点間距離を返し、退化して求められなければnull。


`SnapPolicy` は `nearest`(中点は未来側)と `floor`。時間シークは `nearest`、入力の基準時刻は既定で `floor`。`spanFromDrag` は[spec 第3.2節](spec.md#section-3-2)に従い、`alreadyDragged` なら閾値内でもドラッグとし、`dx + anchorOffsetPx` を到達量に使う。offsetは押下点と基準時刻のX差で、ピアノロール入力だけが渡す。クリック長はruntimeが基準セルまたは設定・記憶から渡し、tick 0での打切りは `reduceGesture` が行う。不安定な行列は名前付き正則性基準で拒否する。

**契約テスト C03:** 座標変換の往復、領域間の音高一致、図形の検証と変形、代表選択、時間スナップおよびドラッグ長の境界を保証する。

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

`collapseEditsSince` はcheckpoint後の履歴を1項目に畳み、Redoを空にする。履歴の境界または最初の変更前Projectがcheckpointと合わなければ `InvalidHistoryCheckpoint`、項目が増えていなければ現在状態を返す([design 第13.4節](design.md#section-13-4))。

`EditSessionPatch` は選択・ヘッド・編集対象トラックの更新を表し、`timelineSelection` も持つ。`commitEdit` はProjectとsessionを原子的に更新し、変化点選択は明示値、`selection: 'affected'` なら空、それ以外なら編集前の値とする。履歴は編集前後の選択を保持し、Undo/Redoで戻す。coreの編集関数は再生状態・DOM・キーボードを参照しない。

削除・置換対象IDがなければ `UnknownNote` で全体を拒否する。`replace-notes` は既存IDの編集、`insert-notes` は新規作成、`compound` は複数操作の原子的な履歴項目を表す。入れ子のcompoundは型で作れず、実行時にも `NestedCompound` で拒否する。`set-tracks` は削除トラックのノートも削除する。

表示設定はProjectの編集にせず、新規入力の代表元にのみ反映する。map更新は全体を検証して原子的に置換し、ノート・ヘッド・選択を保つ。tickは丸めず、同値更新は履歴を増やさないが、既定値と同じ明示イベントも保持する。Undo/Redoは未指定の状態を含め復元する([第3.14節](spec.md#section-3-14)、[第3.15節](spec.md#section-3-15))。

`application/editor` はviewportのズーム・スクロール・パン・ページ送り・全曲表示・配置と、トラックの `shown`・`editable`・`audible` 判定、選択の絞り込みも公開する([spec 第3.9節](spec.md#section-3-9))。

**契約テスト C04:** 編集の成功・失敗、原子的な確定、履歴のUndo/Redoと畳み込み、選択・ヘッド・座標・IDの復元を保証する。編集前のProjectとsnapshotは変更しない。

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

`GestureStart` はpointer ID・開始点・対象と、押下時に固定する倍率・設定・初期optionsを持つ。表示や設定変更で対象と座標変換は変えず、補助操作だけ最新の意味的optionsを使う。runtimeがmouse全体・通常snap・消費済み開始修飾を保持し、ノートIDは呼び出し元が供給する。VelocityCurveStartの対象棒は押下時の選択とロックで決める。

`gestureHead` はgesture中だけ表示用headを返し、範囲選択では常にnull。確定までsession headは変えず、取消・Undoで開始位置へ戻る。`NotePreview` は確定前のtrack・pitch・方向・開始・長さ・押下点を持ち、無効なら長さがnull。先頭previewをラベルに使い、`gestureHiddenNoteIds` は元ノートを隠し、`gestureSelection` は範囲選択の途中結果を返す。`gestureTimelineSelection` は範囲選択または移動後の点選択、`gestureTimelineMaps` は変化点移動後のmapを返し、その他はnull。移動開始値は掴んだ対象、移動点、押下時の3mapとpitch用の行高・音楽空間・射影を持つ([design 第8.7節](design.md#section-8-7))。`applyEditorSelectionOperation` はノート・点に同じ演算を適用する。`headAfterEditTick` は編集位置・設定・snapからheadを求め、維持時はnull([spec 第3.3節](spec.md#section-3-3))。`GestureCommit` は edit・selection・loop-range の3種で、`AuditionRequest` は試聴の開始・終了を表す。

UIはDOM eventをDTOへ正規化し、captureと試聴を外で扱う。最終長は `end` の点から求め、最後のmove欠落に対応する。同じendの再送は再確定しない。

時間軸ドラッグは `reduceHeadScrub` で扱い、押下時のheadを保持して取消で戻す。gesture中はズーム・スクロール・別pointer編集を開始しない。

`transposeNotes`・`shiftSelection`・`resizeNoteEnds`・`duplicateNotes`・`pasteNotes`・`quantizeNotes`・`splitNotesAt`・`joinNotes`・`moveNotesToTrack`・`changeNoteVelocity` は純粋関数で、`GestureCommit` を返し、無変更ならnull。`notesCrossingHead` と `resolvePasteDestinations` も純粋関数で、runtimeは結果からID数と貼付けのロック解除確認を決める。

KeyChordはキーを直接編集へ結びつけず、再生状態に依存しない `ShortcutCommand` に解決する([spec 第3.6節](spec.md#section-3-6))。テキスト入力・IME・dialog中と、操作後にfocusがbodyへ戻った状態では編集shortcutを抑止する。

KeyChordの同値と収集は[design 第8.5節](design.md#section-8-5)、UI優先とキーリピートは[spec 第3.17節](spec.md#section-3-17)に従う。設定と解決で同じ正規化を行い、割当変更でも `ShortcutContext` の抑止を保つ。gesture中に許すのは `cancel` と `toggle-playback`、head scrub中はruntimeの制約に従う。

**契約テスト C05:** ジェスチャの確定・取消、入力元ごとの一貫性、選択・ベロシティ・ショートカットの解決を保証する。重なり補正は設定に従って決定し、主編集と原子的に確定する。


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

**ほかのキー:** 開始・補助割当の `key` は修飾キー以外を最大1つ持つ。`normalizeBindingKey` は登録可能性を検証して正規形を返し、不可なら `InvalidValue`。`PointerModifiers.keys` は正規化して重複を除き、無効要素は `InvalidPointerInput`。解決結果の `consumedKeys` は消費した他キーの正規形で、同じ操作に残る候補の和を持つ。候補の強さは指定数(修飾キー数+keyの有無)、次にShift・Ctrl・Meta・Alt、他キーの正規形のUTF-16順で決める。検査の修飾状態も他キーを含み、競合情報は `keys` に含める。`pointerBindingKeys` は現れるキーの正規形を重複なく一定順で返し、UIはshortcut保留に使う。

`PointerBindingInput` はcontext・trigger・4修飾キー・他キーを持ち、wheelは正規化済みdeltaを含む。`ResolvedPointerBinding` は型判別可能な `PointerTriggerAction`、採用trigger、消費修飾・他キーを返し、未割当はnull。wheel成分はtrigger sourceで決め、キー名から推測しない。`GestureOptionInput` はscope・修飾キー・消費済み集合・開始時設定を持ち、解決結果 `GestureOptions` は複製・軸・snap・選択演算を表す。

解決関数は検証済み `MousePreferences` を使い、入力だけを検証する。未対応入力は `InvalidPointerInput`、同一指定の異なる操作へ解決する競合は `ConflictingPointerBinding`。候補は割当のcontexts/scopesに入力が含まれる場合だけとし、配列順には依存しない。指定数と修飾キーの強さで選び、完全一致の候補が選ばれた後、消費されない他キーが残っても弱い割当へ戻らずnullを返す。開始割当時に補助割当を見るのは消費キーを決めるためだけである。

`GestureInput` は生の修飾キーではなく、runtimeが解決した意味的な `options` を持つ。補助snap解除で通常snapへ戻ってもanchorは変えず、初回軸は最初の閾値超過時に固定する。所有権・move欠落・二重end・最大1確定・取消時無変更を保つ。`NoteInputStart` は右方向制約と、`midiNoteAtY` でSceneと同じ行境界を使うpitch追従を持ち、音高が変わったときだけ試聴を切り替える。`NoteEditStart` と状態はmove/resizeのunionである。moveだけが複製ID・行高・`moveSnap`・音楽空間・代表射影・optionsを持ち、resizeだけが `resizeSnap`・`resizeCrossing`・`resizeMinimum`・最短長を持つ。move状態だけが複製・初回軸・半音数を、resize状態だけが動く端と次端を持ち、`isNoteMoveGesture` で判別する。端反転後のpreview方向は動く端を示し、ハンドル幅と左端の有効性は `SceneInput.noteEditing` からhit testへ渡す。Marquee/TimeRangeは `selectionHit`、NoteInputは `afterInputSelection` を持つ。`add-affected` は残る選択の後ろに未選択のaffected IDsを加える。面積・幅0は選択を変えない。クリック選択はdown/upで同じ関数を使い、`selectedNoteClick` を反映する。公開選択演算は置換・追加・除外・反転を扱い、矩形・時間範囲・クリックで共用する。反転では元の順から一致要素を除き、未選択の一致要素を末尾へ足す。

`NoteOverlapInput` は変更前と主編集検証後のProject、補正を起こす変更済みID、主編集の全対象ID、補正方針を持つ。全対象IDによる保護は置換だけに使い、短縮では編集対象自身もNoteOnの時刻順で補正する。`NoteOverlapPlan` は補正なし(`none`)、短縮(`truncate`、短縮後のノート)、置換(`replace`、削除する既存ID)の判別可能なunionで、ID・時刻を内部で生成しない。短縮も削除も生じなければ `none` を返す。短縮は候補Projectの全NoteOnとIDを維持し、削除・分割を行わない。同時刻のNoteOnは両方を残す。Projectの音楽空間の相違や主対象の不在は `InvalidOverlapInput`、対象外音律は `UnsupportedPitchSpace` として拒否する。runtimeは主編集→補正の平らなcompoundを作り、`applyEdit` と `commitEdit` のシグネチャは変更せず、補正を含めて1回の原子的な確定にする。

<a id="section-7-6"></a>
### 7.6 timeline / scene / ui: 派生状態を表示する

```ts
type PitchClass = 0 | 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9 | 10 | 11;
type ScaleDefinition = Readonly<{
  fifths: number;
  mode: 'major' | 'minor';
}>;
type ScalePoint = Readonly<{ at: Tick; scale: ScaleDefinition }>;
type ScaleError = Readonly<{
  code: 'InvalidScale' | 'InvalidScaleMap' | 'InvalidTick';
  message: string;
}>;
type TimelineDefaults = Readonly<{
  tempo: Readonly<{ microsecondsPerQuarter: number }>;
  meter: Readonly<{ numerator: number; denominator: number }>;
  scale: ScaleDefinition;
}>;
```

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

timelineは `gridLineAfter`・`gridLineBefore`・`gridLinesIn`・`gridShiftNear`・`gridShiftAtLeast`・`timeGridLines`・`tempoAt`・`meterAt`・`lastChangePointAtOrBefore`・`meterLengths`・`longestBarTicks`・`barBeatAt`・`lastNoteEnd`・`withTempoPoint`・`withMeterPoint`・`withScalePoint`・`bpmFromMicrosecondsPerQuarter`・`microsecondsPerQuarterFromBpm` なども公開する。点の削除・移動はselectionと同じ単位なので `application/editor` が扱う。

`GridMap` は小節と `GridSpec` から作り、線数に比例しない計算を行う。線はtickへ丸めて比較する。`gridSteps` は線からの位相を保ったセル移動を返し、tick 0より前はnull。`gridSpanNear` は指定距離に最も近いセル数の長さを返す。表示・snap・head移動は同じgrid関数を使う。

位置計算は `TimelineDefaults` を受け取り、最初の明示eventまでの計算区間を導出する。空mapでも計算でき、途中からの初指定を過去へ適用せず、導出区間をProjectへ保存しない。表示・metronome・loop・seek・予約は同じ規則を使い、時間軸の印は明示eventだけから作る。

`scaleAt` は有限・非負tickを受け、小数tickも丸めず比較する。不正tickと不正mapは別code。`scaleSegments` は `[from,to)` を一定スケールの半開区間に分け、長さ0の区間を作らない。照会に必要なのは `scaleMap` だけでProject全体も受けられる。背景再利用はmap・表示範囲・配色・defaultsに依存し、ノートだけの編集では区間を作り直さない。

`SceneInput` は `project`・`timelineMaps`・`timelineDefaults`・`timelineEditor`・`appearance`・`session`・`previews`・`hiddenNoteIds`・`velocityPreview`・`marquee`・`displayHead`・`playHead`・`view`・`tonnetzShape`・`tonnetzDisplay`・`noteEditing`・`pitchSystem`・`size`・`layoutPreferences`・`layoutAnchor` を持つ。`tonnetzShape` と `layoutAnchor` はnullを許す。`tonnetzDisplay` はノードの表示設定を持つ。preview velocityは実ノート値か入力既定値。`EditorScene` はReact/SVGに依存しないDTO。`createSceneBuilder` は `buildScene` と同じ結果を返し、node/edge/key/row/note/grid/bar/time-marker/velocity列の等しい項目と配列参照を再利用する。`trackPanelWidthPx`・`trackPanelVisible`・`trackPanelMinimized` だけの変更ではgeometryを作り直さない。layoutAnchorがあれば起点layoutと寸法でcontent座標を作り、領域別 `contentOffsets`(tonnetz/keyboard/roll/ruler/velocity)と `contentLayout` を返す一方、`geometry.layout` と軸は表示位置を保つ。anchorなしではoffsetsは0、`contentLayout` は `layout` と同じ参照([design 第8.6節](design.md#section-8-6))。

```ts
declare function editorAreaLayout(view: ViewConfig, preferences: LayoutPreferences, size: SceneSize, velocityLane: AreaDisplay): EditorAreaLayout;
declare function velocityLaneDisplay(session: Pick<EditorSession, 'velocityLaneVisible' | 'velocityLaneMinimized'>): AreaDisplay; // 'shown' | 'minimized' | 'hidden'
declare function columnDisplays(preferences: LayoutPreferences): Readonly<{ trackPanel: AreaDisplay; tonnetz: AreaDisplay; keyboard: AreaDisplay }>;
declare function editorMinimumWidth(view: ViewConfig, preferences: LayoutPreferences): number;
declare const TIMELINE_LANE_VISIBILITY_KEYS: Readonly<{ tempo: 'tempoLaneVisible'; meter: 'meterLaneVisible'; scale: 'scaleLaneVisible' }>;
declare function visibleTimelineLanes(preferences: LayoutPreferences): readonly TimelineLane[]; // 上からの順
declare function layoutResizeRange(view: ViewConfig, areas: Pick<EditorAreaLayout, 'roll'>, key: LayoutSizeKey, displaySize: number): LayoutResizeRange;
```

`editorAreaLayout` はrollの最小幅を先に取り、表示中のtonnetz・keyboardへ順に希望幅を割り当てる(各最小幅を守り、keyboardは最大幅まで)。残りをrollへ渡し、非表示領域は0幅。収まらなければ右側から縮め、負幅を作らない。`editorMinimumWidth` は表示領域の最小幅・roll最小幅・scrollbar幅の和。縦はruler/scrollbarを除き、roll最小高を確保してからvelocity laneの希望高を配分し、残りをroll/tonnetz/keyboardで共有する。狭い場合はvelocityへ最小高(可能な範囲)を渡し、rollを0まで縮める。非表示laneは0高。Scene・viewport・hit testは同じlayoutを使い、`geometry.layout` はscrollbarも含む。

`layoutResizeRange` は境界drag/arrowの範囲を返す。下限は領域の最小寸法、上限は表示寸法にrollの最小寸法を超える余裕を加え、keyboardの最大幅も守る。上限が下限未満になることはない。track panel幅は画面計測値を受け取る。

表示状態はhidden/minimized/shown。minimized列とvelocity行は固定の `minimizedAreaSizePx` で他領域から差し引き、縮めない。tonnetz/keyboard/velocityの描画矩形はshown時だけ持つ。`EditorAreaLayout` はtempo/meter/scale/bar行の `rulerRows`(不足時もbar行を保つ)、見出し、最小化帯、velocity最小化buttonを返す。最小幅計算ではminimized列を帯幅で数える。

`ruler` はbar列、各laneの明示markと左端の有効値 `carried`(なければ既定値・tick null)、両端を含むloop範囲、文字寸法、任意の `editorTarget`(lane/tick/x/label)を持つ。target xは表示範囲外でもclampしない。`timelineEditor` はScene再利用判定に含む。変化点移動中は `timelineMaps` でmarks/carried/hitを作り、bar列・grid・note色はProject mapを使う。Hitはbar/lane行・loop端・timeline markを区別し、マウス割当のbar-row/timeline-lane/time-markerへ対応する。

発光は[spec 第3.4節](spec.md#section-3-4)の断面規則に従う。半発光は別層で音高ごとに持つ。`tonnetzDisplay.pitchClassGlow` が偽なら、トネッツ図の各ノードの `subGlow` と `previewSubGlow` はnullになる。表示対象trackをnoteと発光に一貫して適用し、編集対象trackは表示に含めて最前面・同じ採用順にする。

Sceneは表示tick・ノート/ghost/background区間のscale所属を解決し、keyboardとtonnetzの方針、note本体、共通発光を別々に作る([design 第8.4節](design.md#section-8-4))。描画要素は第7.10節のpure style関数のDTOを持つ。node/keyのscale所属は鍵形と別field。再利用判定は配色・scaleMap・defaultsの変更も見て、古い色を残さない。

`SceneNoteRect` と時間方向の `ScenePreview` は `colorSegments: readonly Readonly<{ from: Tick; to: Tick; rect: Rect; style: NoteStyle }>[]` を持つ。各segmentは可視範囲と交わるscale一定の半開区間で、左端より前の変化点も反映する。noteのID・全体矩形は1つで、hit/選択/label/outline/handleは全体矩形を使う。色境界を端や別noteとして返さない。

`PitchRow` は表示tickの `inScale`/`style` と `colorSegments: readonly SceneRowSegment[]` を持つ。`SceneRowSegment` は `Readonly<{ from: Tick; to: Tick; rect: Rect; inScale: boolean; style: RowStyle }>`。tonnetz背景は断面style、roll背景は区間styleを使い、分割でgeometry/hitを増やさない。

`Hit` はtonnetz node、key、note、roll背景、timeline row/mark、loop edge、velocity stemを区別する。noteは `zone: 'body' | 'start' | 'end'` と重なった候補IDを持ち、編集可能noteだけを対象にする(locked noteは背景)。timeline hitはbar/lane row、loop端はedge/tick、markはtick/laneを持つ。`velocity-stem` は編集可能棒の先端だけ、それ以外はnull([spec 第3.13節](spec.md#section-3-13))。可視nodeは格子から列挙し、label/色/pitch classは座標と音律から派生する。同音座標を重複排除しない。Hit testは表示形状と同じgeometry/settingsを使い、有限領域外はnull、重なりnoteは描画順で返す。候補IDは巡回選択の材料。UIは描画と正規化intent通知を担い、音高変換・編集確定・音源起動・file読込を直接行わない。音高/長さ/選択を読み上げ可能にし、主要操作はbuttonとkeyboardも使える。

`Scene.velocity.area` は描画するレーンの矩形、`geometry.velocityValueArea` は上端の余白を除いた値の領域を表す。値はこの領域に線形に配置し、127を上端、0を下端とする。`velocity.valueLines` は `ViewConfig.velocityLaneValueLines` の値を同じ換算で置き、レーンの縦線は `roll.gridLines` を使う。ベロシティ編集は表示中の有無によらず同じ値の領域で換算する。

**契約テスト C06:** Sceneの時間・音高・発光・色・配置と、当たり判定の一致を保証する。部分更新の再利用、非表示領域、スケール変化点、ベロシティ表示と編集領域の整合も検証する。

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
declare function seekTransport(
  state: PlayingState,
  destination: Tick,
  runId: RunId,
  audioStartedAt: AudioSeconds,
  requestedLoop: LoopRequest
): Result<PlayingState | null, Readonly<{ code: 'OutOfRange'; message: string }>>;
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

`SoundFontPort` はRunごとのvoice予約、CC/Program/Pitch Bendの時刻付き送信、保持イベントの `from` 以降の取消、voice/Run取消を持つ。`load` は既存音源を保ち、成功時だけ切替える。adapterはbytesを一度コピーし、入力を変えない。voiceごとに仮想channelを割り当て、元channel別に分けて再利用し、voice間でCC状態を持ち越さず、開始時にcompact済み保持イベントを適用する。同時刻の順は停止/取消、保持イベント、note-off、note-onで、各種内は登録順。

`TransportState` は停止または再生中。`PlayingState` はRun、tick/audio時刻の基準、基準周 `firstPass`、計画元snapshot・defaults・voice計画を持つ。非loop時は自然終端、loop時は範囲を持ち `transportEnd` はnull。modeは曲末停止の `song` と手動停止まで続く `manual`。manualは空曲でも始められる。retargetはmodeを保ち、`continuePastSongEnd` はsongをmanualへ変え計画参照を保つ。

`seekTransport` は現在のProject・defaults・modeを保ち、指定tickと新Run ID・音声時刻を基準に再計画する。song modeでloop外の自然終端以降ならnull、manualは空曲・曲末でも続く。whole-songは終端以降を始端へ戻し、明示loopは終端ちょうどで始端へ移り、終端より後ではloopを外す。明示loop始端前からのseekは初回だけそこから始端まで鳴らす。初回の重なる持続音は残長で計画し、MIDI保持イベントのchase境界はseek tickを使う。既に再生中の空loopは維持する。

`playbackPosition` は丸めないtickと張り直しをまたぐ通しloop周を返し、`playbackTick` は同じtickを返す。音声時刻が有限・非負でなければ `InvalidAudioTime`、安全整数を超えれば `OutOfRange`、停止中はnull。Run内のtick/秒・bar・metronome・loopは同じdefaultsを使い、第7.6節の規則に従う。transportはeventを追加しない。

**時刻:** 音声の正本クロックは `AudioContext.currentTime`。tickと秒の変換はテンポマップを用い、最後のテンポを後続時刻へ適用する。再生ヘッドと発音計画はこのクロックから求め、描画の `requestAnimationFrame` は時刻の通知だけに使う。[Web Audioの時刻定義](https://www.w3.org/TR/webaudio/#dom-baseaudiocontext-currenttime)

**計画:** `AudioTimeRange` は半開区間と再生直後フラグ、`PlaybackOptions` は開始時に重なる音を鳴らす方針とtrack集合を持つ。metronomeは別計画。鳴らすtrackは先読みごとに[spec 第3.9節](spec.md#section-3-9)から渡し、再生中も変更できる。区間内で開始するnoteだけを拾い、開始済みnoteは鳴らさない。曲長はmuteによらず全trackから求める。Voice IDはRun・Note・開始tick・loop周から一意にし、同周波数の重複音も別voice。

**先読み:** timerは処理起動用で、callback数を拍として扱わない。voice開始/終了はaudio側へ予約する。初回は開始headと重なるnoteを残り時間だけ予約する。main thread停止中もaudio clockと予約voiceは進み、先読み切れで停止・通知しない。遅延中に開始時刻を過ぎ、未終了のnoteは今から残りを鳴らし、終了済みは鳴らさない。

先読み幅は通常の停滞を隠す長さにする。mute解除とmetronome切替は計画済み区間の終端まで即時反映し、先読み切れ中も[spec 第3.9節](spec.md#section-3-9)の結果を保ち、切替前に開始したnoteは鳴らさない。

**再生中の編集([spec 第3.12節](spec.md#section-3-12)):** snapshot作成時にProject参照とloop要求を比較し、変更があれば `retargetTransport` で計画/終端を更新し、`overlappingVoices`・`staleVoiceCuts` の差分だけAudioPortへ送る。Runは維持する。loop要求が同じで、`samePlaybackInput` がPPQ・音律・track・note・tempo・meterを同じと判定すれば計画/予約を作り直さず、計画元snapshotだけを更新する(例: scaleMapのみの変更)。

`staleVoiceCuts` は、未開始voiceが消失または周波数・velocity・開始/終了の変更であれば今切り、同一なら維持する。開始済みvoiceは消失/周波数変更なら今切り、終了短縮なら新しい終了時刻で切る。それ以外は維持し、延長とvelocity変更は次の発音から効く。同一IDは同じnote・開始tick・loop周を指す。

`retargetTransport` はtempoMap参照もloopも同じなら基準と予約時刻を保つ。tempo変更時は現在tickを保って基準を現在時刻へ置き直し(開始前リード中は基準時刻を保つ)、`firstPass` は継続する。loop要求が現状と同じなら常にloopを保ち、別の要求はstart時と同じ入り方で適用する。同じ要求を通過後に再適用しても再入場しない。`whole-song` はProjectから都度範囲を求め、範囲変更で位置が新終端以降なら始端へ移して周を1進める。start位置も終端以降なら始端から始め、編集headは動かさない。loop始端前のnoteを除くのは折返し後だけで、初回区間は現在位置から始端までを鳴らす。

**開始と停止:** 再生開始/停止はgesture・step input・auditionに触れない。停止・Project置換はRunを無効にして未来予約も解除し、古いasync完了/timerはRun IDで無視する。開始直前の `ensureReady` 成功後にclockを取得し、失敗なら停止のまま。自然終端は最後のnote終端、空Projectは開始しない。blur/非表示ではgestureを取り消し再生を続ける。AudioContext suspendは停止する。

**AudioPort:** 同じRun/Voice IDのscheduleは多重発音しない。開始前にcancelしたvoiceは同じIDで再予約できる。cancelRun/stopAll/disposeは冪等で、cancelRunは既存時刻より早い時刻へ切り直せる。

**試聴:** 独立Runで予約し、押下中に鳴らす。解放時に最小長へ達していなければ達するまで鳴らす(`stop.mode: 'finish'`)、取消は即時cut。下限まで鳴っている音も次の試聴/解放で切る。

内蔵音源は `safetySeconds` 以降に予約し、`minEnvelopeSeconds` 以上で直線envelopeを適用する。`voiceGain`/`limiter` は和音余裕を決める。取消は最早時刻を優先し、そこまでの音量変化を保ってから減衰・停止する。audition intentのstart/stopはpointer単音、start-voice/stop-voiceはkey単位、stop-allは全試聴。各voiceは再生と独立し、async準備中の取消でも他voiceを失わない。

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

`passthroughMessages` は区間内のCC/Program/Pitch Bendを時刻・track channel付きで返す。再生開始/loop始端ではそれ以前の保持eventをcompactし区間開始時刻にchaseする。Chaseはchannelごとにtrackをまとめ、tick順(同tickはtrack順)、同時刻では区間eventより先。track内順も保つ。`voiceMidiNote` は未知trackを `UnknownTrack`、pitch変換失敗は `pitchToMidi` のerrorで返す。`silenceMessages` は全channelのAll Notes Offとpedal off。`passthroughChase` は再生位置より前、`passthroughChaseAt` は指定tick以前(同tickを含む)の保持eventを指定時刻に返す。後者は停止中SoundFont試聴で編集head位置の音色/音量を使う(U276)。MIDI変換境界は `transport/midi-output.ts`。

**契約テスト C07:** 再生位置と音声時刻、発音計画、ループ・張り直し・編集追従、予約の取消、発音先ごとのMIDI保持イベントを保証する。音源の切替・試聴も含め、失敗や古い非同期結果が現行の発音を壊さないことを検証する。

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

**契約テスト C08:** マスターの符号化・復号でProjectとTrackViewの意味を保ち、不正データを拒否する。失敗や取消で現在状態を変えず、自動保存の復元と未指定値・明示値を区別する。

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

SMFのトラックとチャンネルは編集トラックに分けて保持する。読み込み直後の編集対象は打楽器でない先頭トラックとする。表示・編集・再生のトラック別規則と打楽器の発音先による扱いは[spec 第3.9節](spec.md#section-3-9)を参照する。

**調号とテンポ・拍子の交換:** 標準調号はKey Signatureメタイベント(`FF 59 02 sf mi`)で読み書きする。`sf` は−7〜7、`mi` は長調0・短調1とし、短調は自然短音階の所属音へ解釈する。テンポ・拍子と同じく曲全体で1本の `scaleMap` にし、format 1の書き出しではconductorトラックに置く。[SMF仕様の配布元](https://midi.org/standard-midi-files)、[採用ライブラリのイベント型](https://github.com/carter-thaxton/midi-file/blob/master/index.d.ts)

SMFの読込・書出しはテンポ・拍子・調号の明示イベントだけを扱う。未指定時の値を導出する `TimelineDefaults` や、配色の設定・テーマをMIDI入出力へ渡さない。例外として、作るトラックの色を決めるテーマの `trackPalette` だけを読込へ渡す。

- 読込は全SMFトラックから集め、同tickならSMFトラック番号、トラック内イベント順の順に見て最後の有効値を採る。異なる値が競合したら件数と位置を通知する。tick 0にイベントがなくても補わない。指定がないマップは空配列、初指定が曲途中ならそのtickを先頭にする。未指定は不正データや読込補正ではないので通知しない。
- 解釈済みの調号はpassthroughへ重複保持しない。不正な調号は元のイベントを保持して警告し、有効なスケールを置き換えない。
- 書出しはProjectのマップにある明示イベントだけを出し、計算用区間を列挙しない。既定値と等しい明示イベントも書く。同じtickではテンポ、拍子、調号の順に置く。調号は `scaleMap` を正本とし、passthroughに残った有効な調号は書かない。
- 一般音集合用の独自メタイベントは定義しない。Text等の未対応メタイベントは既存のpassthroughの契約で保持し、スケールとして解釈しない。

**契約テスト C09:** 対応するSMFの読込・書出しと補正の診断を保証する。往復で対応範囲の音楽データを保ち、未対応の音高や形式を黙って丸めない。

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

AppConfigは版、UserPreferences、AppearancePreferences、キー割当、`mouse: MousePreferences`、`layout: LayoutPreferences`を持つ。保存値にない項目は既定で補い、通知しない。トネッツ図の形・変形・ノードの表示設定は `tonnetzShape`・`tonnetzDeformation`・`tonnetzDisplay` に、綴りの音名の切り替えは `layout.tonnetzSpelledLabels` に保存する([design 第4.6節](design.md#section-4-6))。`ConfigPatch.layout` は指定した項目だけを置き換える。`applyLayoutPatch` はlayoutだけを同じ規則で検証し、不正なら元の値を変えずにissueを返し、同値なら元の参照を返す。境界のドラッグ中の表示用状態の検証に使う([design 第8.6節](design.md#section-8-6))。`GridSpec.kind` は `straight`・`triplet`・`swing` で、`swing` は2セルの組で裏の線を置く割合を表す([spec 第3.7節](spec.md#section-3-7))。同じ場所・ボタンの単クリック `edit-timeline-point` と別のダブルクリック操作は併用できない。起動時は不正項目を既定値へ補って通知し、更新時はパッチ全体を原子的に検証する。保存失敗でも現在の有効な設定で編集できる。配色はapplication/config、スケールの意味はcore/pitch・timelineに置き、配色の設定からProjectを変えない。

対象別の設定と計算順は[第8.4節](design.md#section-8-4)。`SurfaceStyleInput` はピッチクラスと所属、NoteStyleInputはそれらにtrackColor・velocity・selected・previewを加える。GlowStyleInputはピッチクラス・所属・trackColor・velocity・level(preview/active/selected)を持つ。trackColorはノートのトラックの `Track.color` である。velocityは1〜127の入力とし、鍵盤・トネッツ・通常背景には渡さない。NoteStyleはfill/outline/label/opacity、GlowStyleはfill/label/opacity/backgroundOpacity、SurfaceStyleはfill/label/opacity、RowStyleはfill/opacityを持つ。塗りのalphaはfillに含め、opacity DTOへ重ねて計上しない。描画時にfill.alphaと対象opacity、さらにpreview/発光段階opacityを各1回適用する。StyleError.codeはInvalidPitchClass/InvalidColor/InvalidStyleInputを区別する。色計算は純粋でDOM・SVG・CSSに依存しない。D/Fは計算上の中間色で、DOM/SVG層は追加しない。

設定の保存版は `1` とし、版の運用は[第1.1節](spec.md#section-1-1)に従う。`version: 1` の保存値を読み、欠損項目は既定値で補う。`version: 0`(v0.1.0・v0.2.0の形式)の保存値は、解析の前に版1の形へ移してから同じ規則で読む。移行の規則は[design 第8.4節](design.md#section-8-4)の「版0からの移行」とし、移行そのものはdiagnosticsを出さない。読んだ設定は版1として返し、次の保存から版1で書く。不正項目は該当する検証単位を既定値へ戻し、未知キーは無視してdiagnosticsへ記録する。版が欠けている場合や `0`・`1` 以外の場合は設定全体を既定値へ戻し、UnknownVersionを通知する。更新パッチは現在の型で検証し、不正値や未知キーがあれば全体を拒否する。ThemeOverrides.partColorsなどの部分パッチは指定した葉だけを更新して兄弟を保ち、VelocityPreferencesのbaseまたはsound片方だけの更新も他方を保つ。キー割当・マウス・layoutも同じ版の運用と検証経路を使う。

キー割当の契約: `Keymap` は `Readonly<Record<ShortcutCommand, readonly KeyChord[]>>` を保ち、`ConfigPatch.keymap` は指定したコマンドの配列だけを置き換える。空配列を欠損として補完しない。同一コマンド内の同値なキーは重複を除き、異なるコマンド間の同値なキーは `ConflictingKey`、登録できないキーや不正な形は `InvalidValue` とする。未知項目は既存の `UnknownKey` で扱う。読込時は不正なコマンドの割当を組込み既定へ補完し、補完で生じた競合も解消して通知する。更新時は競合の解除・再割当・既定値復帰をパッチ全体の最終形で検証し、失敗なら有効値を保つ。競合先の表示には同じ同値判定で得たキーとすべての競合コマンドを使う。

**割当の型と許可:** `PointerBinding` は入力の系統(ボタン、ホイール、操作中の押下)ごとの組のunionで、系統の違う入力と操作の組(ホイールの矩形選択、入力軸のないドラッグのズーム等)は型と保存値のschemaで拒否する([第8.7節](design.md#section-8-7))。`PointerTriggerAction` はその系統ごとの `{ trigger, action }` の組である。開始割当は `contexts` に1つ以上の場所を、補助割当は `scopes` に1つ以上のscopeを持つ。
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

2つの関数は、各割当の場所またはscopeと修飾キーの重複を除いて定義順に並べる。割当の数と順は変えず、同じ入力と操作の割当もまとめない。許可は検証せず、入力を変えず、深く凍結した配列を返す。正規化は冪等で、設定の読込・更新ではschema検証後に適用する。

`ConfigPatch.mouse` の形と検証単位は[design 第8.7節](design.md#section-8-7)に従う。schema不正や許可されない割当は `InvalidValue`、異なる操作へ解決される競合と併用不能な単クリック・ダブルクリックは `ConflictingPointerBinding` とし、パッチ全体を拒否する。読込時は割当と補助割当を既定値へ戻す。`direction` は `forward / both` に限る。`clickLength` は方式別の判別可能なunionで、固定音価の分子・分母は1以上の安全な整数とし、方式に合わない子のキーを拒否する。パッチはunion全体を置き換える。保存値は方針と割当だけを持ち、記憶値・追従の一時停止・DOMの状態は含めない。

```ts
declare const TONNETZ_SHAPE_PRESET_IDS: readonly ['orthogonal', 'triangular', 'wicki-hayden', 'wicki-hayden-vertical', 'janko']; // ダイアログの並びの順
type TonnetzShapePresetId = (typeof TONNETZ_SHAPE_PRESET_IDS)[number];
type TonnetzShapePresets = Readonly<Record<TonnetzShapePresetId, TonnetzShape>>; // 値は defaults.ts
type TonnetzDisplayPreferences = Readonly<{
  nodeSize: number; // 最も近いノードの間隔に対する直径の比。有限の正数
  pitchClassGlow: boolean; // ピッチクラス単位のサブ発光を表示するか
  ringWidthRatio: number; // ノード半径に対するリングの線幅。有限の正数で上限以下
  labelFontRatio: number; // ノード半径に対するラベルの文字サイズ。有限の正数
  labelMinFontPx: number; // ラベルを表示する文字サイズの下限。0以上の有限のCSSピクセル
}>;
declare const TONNETZ_RING_WIDTH_RATIO_MAX: 0.5;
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

`ConfigPatch.tonnetzShape`、`ConfigPatch.tonnetzDeformation`、`ConfigPatch.tonnetzDisplay` は指定した葉だけを更新する。読込時に `tonnetzDisplay.nodeSize` が欠けていれば、保存値の旧キー `tonnetzShape.nodeSize` を引き継ぐ。その他の欠損や不正な欄は既定値で補い、パッチの不正値や未知キーは全体を拒否する。runtimeは形と変形を現在の音律に対して `resolveTonnetzShape` で検証し、解決した形をSceneへ渡す。解けない形は設定を変えず、Sceneでは `null` として図を描かない。`inspectTonnetzShape` は同じ規則と辺数上限を調べ、利用可能なら `null` を返す。

`formatMonzoRatio` は `2^two·3^three` を既約分数で返し、指数の絶対値が256を超える場合は `null` を返す。`describeTonnetzInterval` は比と音律内のstep数(離散stepがなければ `null`)を返す。`listTonnetzIntervalChoices` は27個の選択肢を度数・性質の順で返し、結果を深く凍結する。検索関数は一致がなければ `null` を返す。`findTonnetzShapePreset` はプリセットIDの定義順で最初に一致する形を返し、`nextTonnetzExtraEdge` は上限未満なら既存の辺と重ならない最初の候補を返す。

`retargetTonnetzAxis` は音程を置き換え、図に表示中の形から横の形式 `h` が解けるときは横位置を `h·interval` に合わせて12桁へ丸める。`arrangeTonnetzAxes` は直交または正三角形の式で2軸の横位置を求め直し、軸の音程・描画設定・追加辺・ノードサイズを保つ。離散stepのない音律では `null` を返す。`matchesTonnetzArrangement` は両軸の横位置が相対誤差 `10⁻⁹·max(1, |a|, |b|)` 以内で一致するとき真を返す。これらの関数は入力を変更せず、DTOを深く凍結する。

`layout.tonnetzFifthsStart` は五度列の開始位置を安全整数で保存する。欠損は無通知で既定値を補い、不正な保存値はその項目だけを補い、不正なパッチは全体を拒否する。application/configはUI用に `fifthChainRange` を再公開する。`tonnetzSpelledLabels` が偽なら、Sceneは今の音律の範囲に収めた開始位置で `closeFifthChain` と `formatPythagoreanPitchClass` を使ってノードのラベルを求める。真なら `spellPitchClass` を使う。閉じる位置はノード座標・`noteName`・鍵の形・色の添字・鍵盤とロールのラベルを変えない。

`UserPreferences` は再生中の小節移動基準、ヘッド移動時のシーク、ノート入力後のシークを持つ。旧保存値では既定値で補い、不正な型は該当項目の診断を返して既定値を使う。`update-playback-navigation` は3項目のreadonly partial patchを受け、sessionへ反映して通常の設定保存経路で保存する。設定変更自体は再生runを変えない。

**契約テスト C10:** 外観スタイルの計算、設定とキー割当の読込・更新、割当の許可・競合・正規化を保証する。不正なパッチは全体を拒否し、読込時の補完と有効な設定の保持を検証する。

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

**契約テスト C11:** MIDI入力の正規化、時計の対応、ステップ入力・録音の和音とループ処理、MIDI出力の時刻と失敗時の扱いを保証する。

<a id="section-7-12"></a>
### 7.12 runtime: 組み立てとライフサイクル

`app-blurred` はジェスチャ・試聴・ステップ入力の押鍵・layout preview・メニュー・変化点ダイアログを解除し、再生と録音は続ける。UIはwindow blurで通知し、ページ非表示用の別intentは持たない。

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

`EditorPorts` は音声・タイマー・ファイル・自動保存・設定・MIDI入出力のport、JSONとSMFのcodec、ID生成を受け取る。`EditorIntent` はジェスチャ、編集、シーク、再生、表示・設定変更、読込・保存の意味的な要求を表す。`AppSnapshot` は不変のEditorState、Scene、配色、ダイアログ、再生・ジェスチャ・読込の状態、Undo/Redoの可否、未保存状態、確認待ち、通知を持つ。ジェスチャ中はSceneのヘッドだけを更新し、編集ヘッドは確定まで変えない。クリップボードはランタイムが保持し、snapshotは貼り付け可否とロック解除の確認待ちを示す。TimerPortのブラウザ実装は[design 第13.1節](design.md#section-13-1)を参照する。

`update-keymap` は `Partial<Keymap>` を受け、snapshotは有効な `Keymap` を公開する。ランタイムが設定を検証し、UIはsnapshotの値で表示・解決する。既定値はcompositionから注入する。

`preview-layout`、`update-layout`、`cancel-layout-preview` は `Partial<LayoutPreferences>` を扱い、snapshotは表示中の `layoutPreferences` を公開する。Previewは保存値に `applyLayoutPatch` を適用して表示し、保存しない。最初のpreview時の保存値と面寸法を `Scene.layoutAnchor` に保持し、不正値は無視する。Updateは `applyConfigPatch` で検証・保存し、不正時は通知して有効値を保ち、同値なら保存しない。Cancelとblurはpreviewを破棄する。Gesture中はpreview/updateを無視し、preview中はポインタ・トラック操作の開始を無視する。Scene・当たり判定・viewportは同じlayoutを使い、範囲外のviewportだけを詰める。Previewはgestureに数えない。

`update-tonnetz-display` は `Partial<TonnetzDisplayPreferences>` を受け取り、`applyConfigPatch` で検証した設定をSceneと設定ダイアログへ反映し、設定ストレージへ保存する。

そのほか `set-velocity-lane-minimized`、`close-timeline-editor`、`open-file` を受ける。領域の最小化は `update-layout` で指定する。起動時の自動保存は最初のsnapshotより前に復元し、復元Projectは未保存で保存先を持たない。変化点ダイアログは割当操作で開き、Project置換・gesture取消・blur・close intentで閉じる。

snapshotは `recording` と `sound` を公開し、`update-sound` は設定patchを受ける。`toggle-recording` で録音を切り替え、録音中はUndo/Redoを無効にする。再生停止・Project置換・disposeの前に録音を終える([design 第13.4節](design.md#section-13-4))。

`SoundOutput` は `'built-in' | 'soundfont' | 'midi-device'`。`SoundPreferences` は `output` と再選択用の `soundFontName` を持ち、ファイル内容は保存しない。snapshotのSoundFont状態はstatus/name/errorを公開し、`load-soundfont`・`unload-soundfont` を受ける。音源未読込時はbuilt-inを使い、読込中・失敗時は前の音源を保つ。成功時はoutput/nameを更新し、unloadでbuilt-in/nullに戻す(U274)。`createSoundFontPort` はAudioPortと共有するAudioContext/outputを非同期に用意し、準備失敗を `AudioError` で返す。

snapshotは `midiOutput` と `soundDestination` を公開し、`connect-midi-output`・`disconnect-midi-output` を受ける。Refreshは入力・出力一覧を更新し、記憶した名前の機器へ接続する([design 第13.3節](design.md#section-13-3))。打楽器のmute/soloはbuilt-inでは無効、SoundFont/MIDI出力では有効(U275)。

`Track.color` は必須([spec 第3.9節](spec.md#section-3-9))。新規作成・追加・MIDI読込は現在のテーマの `trackPalette` を使い、`createNewProject` にその配列を渡す。`set-track-color` はnullを受けず、snapshotのtrack rowは表示色を持つ。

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

`add-timeline-point` は同種の点がなければ追加し、値が導出値と同じでも明示イベントとして保持する([spec 第5.4節](spec.md#section-5-4))。既存なら無変更。`set` は既存点だけ置換し、未存在または同値なら無変更。`delete` は既存点だけ削除する。各操作は1編集で、gesture中は無視し、tickを丸めない。不正な値や負・非整数tickは通知して無変更。これらのintentだけがdialogからProjectを変更し、編集対象の消失時は閉じる。

`timelineSelection` はノート選択と独立し、表示中レーンの既存点だけを持つ([design 第8.7節](design.md#section-8-7))。Sceneは印とcarried値の選択状態を示す。選択削除・全選択・cancelはノートと点選択を一貫して扱う。点の追加はその点だけを選択し、ノート選択を空にしてヘッドを移す(Undo可能)。点の更新後のヘッド位置は `headAfterEdit` に従う。

`LoopRangeStart.fixedTick` を持つループ範囲gestureは、閾値未満なら確定せず、ループ端から始めた場合は反対端のtickを丸めずに固定する。

変更がなければ `getSnapshot` は同じ参照を返し、Project/sessionが同じなら `trackRows` も参照を保つ。購読解除は以後の通知を止める。冪等な `dispose` はタイマー・購読・予約音・試聴を解除し、古い非同期結果は新しい状態を上書きしない。

ランタイムは可変の現在値を所有するが、過去snapshotを変更しない。UI再マウントで音源や購読を二重起動しない。

**契約テスト C12:** controllerのsnapshot・通知・disposeと非同期処理の順序を保証する。再生、編集、設定、読込、保存、試聴、録音をまたぐ操作で状態・履歴・過去snapshotを保つことを検証する。

再生中の前後小節は `UserPreferences.barNavigationFromPlaybackHead` が有効ならコマンド時のAudioPort時計を基準とする。これに加えて `UserPreferences.seekPlaybackOnHeadMove` が有効で非録音なら、前小節は小節頭から現在位置までの楽曲時間に応じて、現在位置以下で最も近い小節頭またはその直前の小節頭へ移動する。閾値以下(境界を含む)では直前へ移り、超過時は現在小節頭へ移る。判定は毎回の現在位置だけを使い、1操作で見送る小節頭は最大1つである。次小節には閾値を適用しない。グリッド移動は常に編集ヘッド基準である。`seekPlaybackOnHeadMove` が有効なら小節/グリッド移動、先頭/末尾、時間軸位置指定の確定時に新runへシークし、録音中は共通gateで抑止する。ドラッグ途中・取消、ノート/変化点編集、Undo/Redoではシークしない。計画成功後は旧再生runだけを取り消し新しい初回予約を作る。計画の失敗では旧runを保ち、新runの予約失敗では通知して再生を停止する。再生停止副作用と出力先全体の停止を呼ばず、通常のseekでは試聴runを保つ。

`playFromInsertedNotes` は再生中にノート入力・貼付・複製・MIDIステップ入力が確定したとき、主commandに含まれる新規ノートの最小startへ1回シークする。重なり補正前の主入力を使い、完全重複のno-op確定にも適用する。既存編集、取消、失敗、Undo/Redo、録音中はシークしない。入力後の編集ヘッド位置はこのシークと独立する。

配色の更新とスケールの編集は別の意図とする。compositionから注入する同じ `TimelineDefaults` を照会・Scene・編集・transportで使う。表示・シーク・再生・ダイアログの開閉はProject・履歴・未保存状態を変えず、ダイアログの値は対象tickで照会し、小節線へ丸めない。配色と設定の更新は `applyConfigPatch` を通し、Projectと履歴を変えない。

キー割当は現在の設定をsnapshotに公開し、同値更新を省き、不正パッチでは有効値を保つ。ほかの設定との更新順と保存失敗にかかわらず最新の有効値を使い、Project・履歴・再生予約は変えない。


`AppSnapshot.mouse` と `update-mouse` は現在のAppConfigを唯一の有効値として公開・保存する。同値更新は省き、保存失敗でも最新の有効値を使う。ジェスチャ中の更新は進行中の割当と開始時の消費集合を保ち、次の操作から適用する。`GestureInput.options` はruntimeが生の4修飾キーから解決する。

layoutのプレビューはsnapshotとSceneへ反映するが保存せず、確定時だけ保存する。取消または失焦で保存値へ戻し、ジェスチャ中は更新しない。配置変更はProject・履歴・未保存状態・音声予約を変えず、表示範囲外になったviewportだけを範囲内へ戻す。

**ポインタの入力接続:** `pointer-down` は `area / point / pointerId / button / buttons / modifiers`、`pointer-move` と `pointer-up` は `point / pointerId / buttons / modifiers` を受ける。buttonはleft/middle/right、buttonsはDOMのビット集合(left=1、right=2、middle=4)、modifiersは独立した4フラグである。`pointer-wheel` は `area / point / deltaX / deltaY / modifiers` を受け、deltaはUIでCSSpxへ換算する。`pointer-click-count` は `area / point / pointerId / button / detail / modifiers` を受け、click/auxclickのdetailだけを使う。

`contextMenu` は編集面座標と任意のnote IDを持ち、`close-context-menu` で閉じる。設定・Projectへ保存せず、snapshotは入力点を複製する。パン・ズームは `gestureActive` として通知し、単発commandはショートカット処理へ一度だけ渡す。

クリック・ドラッグ候補、mouse、修飾キー、選択、Scene文脈は押下時に固定する。閾値で候補を変える場合は暫定入力を取消し、元の点から開始する。同じ入力はIDとanchorを保ち、最後の移動がup時だけ届いても一度だけ確定する。buttonsで解放を検出し、追加ボタン取消は残りの解放を新規クリックにしない。double-clickは両クリックが有効なとき最初の押下時の設定で一度だけ解決する。編集中のwheelは視点を変えない。

`pointer-modifiers` はruntime所有の最後の点から補助を再評価し、自動スクロールを補正する。開始時の修飾・割当と主操作は変えない。keydown/upでは入力欄・dialog・キー収集・色picker・menu・IME・AltGraphを優先し、Altのbrowser menu抑止より前に必要な補助更新を行う。

通常up後のlostcaptureはクリック履歴とmenuを保つ。所有外のpointercancel/lostcaptureは所有中の操作へ触れない。外部取消・失焦・非表示・Project置き換えでは操作とクリック履歴を消し、menuを閉じる。前の解放を受け取れなくても次の新規pointerdownで復旧する。

**トラック操作:** `EditorIntent` は `track-pointer-down`(`trackId / context / point / pointerId / button / buttons / modifiers`)、`track-pointer-move`・`track-pointer-up`(`pointerId / point / buttons / modifiers / toIndex`)、`track-pointer-cancel`(`pointerId`)、`track-click-count`(`trackId / context / pointerId / button / detail`)、`cancel-track-rename` を受ける。contextは `TrackPointerContext`(`track-row / track-visibility / track-solo`)、pointはクライアント座標で閾値だけに使う。`AppSnapshot` は `trackDrag: { trackId; toIndex } | null` と `renamingTrackId` を公開する。押下時にトラック一覧が最小化されていれば、その `track-row` の並べ替えと改名を実行せず、`trackDrag` と `renamingTrackId` は変えない([spec 第3.17節](spec.md#section-3-17))。

**追従・記憶・重なり補正:** snapshotは指定値と別に `followPlayback: on / suspended / off` を示し、`resume-follow-playback` は一時停止だけを解除する。記憶値はruntime内に保持する。

編集対象を短縮しても発行済みIDと主編集のヘッドを保ち、記憶には補正後の長さを使う。設定変更は音声予約を変えず、再生中の主編集と補正は1回の更新として扱う。
