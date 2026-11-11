# ほかのキー・入力の取得・見た目の調整のタスク

2026-11-11の利用者の指示による、マウスの割当の改修。修飾キーとしてCtrl・Shift・Alt・Meta以外のキーを1つまで使えるようにし、子モーダルで実際のマウスとキーの操作から入力を取り、「マウス操作」のダイアログと子モーダルの見た目を分かりやすくする。正本は [spec.md 第3.16節](spec.md#section-3-16) の「割当と操作の開始」、[design.md 第8.7節](design.md#section-8-7) の「設定DTOと所有」「入力の解決と競合」「設定ダイアログ」、[contracts.md](contracts.md) のP3B追加のマウスAPIの「ほかのキー」。経緯と未合意の判断は [plan.md 第10.2節](plan.md#section-10-2) とU135〜U139。

## 設計の要点

- **ほかのキー:** 開始割当と補助割当に `key?: string` を足す。値はキーマップと同じ論理キーで、正規形は `' '`→`'Space'`、1文字は小文字、ほかの名前はそのまま。1つの割当が持つ修飾キーでないキーは1つまで。入力の `PointerModifiers` は押しているほかのキーを `keys?` に持つ。
- **解決:** `key` を持つ割当はそのキーを押しているときだけ候補になり、指定数に1を足す。同じ指定数の異なる操作はShift・Ctrl・Meta・Alt・ほかのキーの順の強さで選び、ほかのキーどうしは正規形のUTF-16の順で前を強くする(U135)。消費するキーは `consumedKeys` として返し、補助の候補から除く。完全一致はほかのキーも修飾キーと同じく扱う。検証は16の修飾状態に、空・割当に現れるキー1つずつ・2つずつの組を掛けて列挙する。
- **UIのキーの追跡:** 押しているほかのキーをUIの1か所で `code` ごとに追跡し、編集面とトラック一覧のポインタの意図へ渡す。マウスの割当に使うキーのショートカットは離したときに実行し、その間にマウスを使ったら実行しない(U136)。
- **入力の取得:** 子モーダルの入力の欄の先頭に取得の領域を置き、キーを押しながらのクリック・ダブルクリック・ドラッグ・ホイール・ボタンの押下を入力に置き換える。修飾キーのチェックボックスは、キーの表記と「なし」のボタンに替える。選択肢の欄は残す(U137・U138)。
- **見た目:** ダイアログ全体の文字を大きくして余白を詰め、意味のまとまりの間を少し空ける。子モーダルの場所・scopeの欄を一覧と同じ表の行にする(U139)。
- **変えないもの:** 既定の割当と補助割当、キーマップの形式と既定値、設定の版0。

## 進め方と状態

利用者の指示により、コードとテストはタスクごとに新しいLunaセッションへ依頼する。主担当は設計、memosの更新、依頼、差分のレビュー、検査、承認した単位のコミットを担当し、製品コードとテストを直接書かない。修正はそのタスクのLunaに戻す。MK1→MK5の順に、前のタスクのレビュー・修正・コミットを終えてから次を始める。

| ID | タスク | 状態 | レビュー・検査・コミット |
| --- | --- | --- | --- |
| MK1 | ほかのキーの型・解決・検査・runtime | 完了 | 新しいLunaセッション。同じセッションで1回修正した。レビューで、キーの正規化を共有したついでにキーマップの1文字のキーまで小文字にしていた(キーマップの試験の期待値も書き換えていた)のを、拒否の規則と `' '`→`Space` だけを内部の関数で共有する形に戻した。補助割当の「同じ修飾キーと効果の行」の文言の書き換えと、E2Eで子モーダルをクラスで取っていたのを直した。変更前のコミットの解決関数と既定値に対し、2,496通りの結果が変わらず `consumedKeys` がすべて空であることを一時スクリプトで確かめた。主担当の検査はcheck(契約1102件・性質50件・build)、MK1のE2E 70件が通過 |
| MK2 | UIのキーの追跡とショートカットの保留 | 未着手 | |
| MK3 | 入力の取得とキーの欄 | 未着手 | |
| MK4 | ダイアログの文字と余白 | 未着手 | |
| MK5 | 子モーダルの場所・scopeの表 | 未着手 | |

## 共通の依頼条件

- `AGENTS.md` と [tests/README.md](../tests/README.md) に従う。担当する1タスクだけを実装し、範囲外の機能、将来用の空実装、使わない抽象を足さない。ファイル編集ツールで編集する。
- `memos/` は編集も復元もしない。作業ツリーにある他者の変更を自分の変更として戻さない。ステージ、コミット、push、ブランチ操作をしない。
- 検査を通すためにテストを弱めない。`any`、`@ts-ignore`、`eslint-disable`、`.skip` を使わない。古い仕様を確かめていたテストは、新しい仕様の同じ強さの検証へ書き換え、削るなら理由を報告する。
- 過去のレビューで繰り返し見つかった次の点を避ける。
  - 同じ検証規則を別ファイルへ二重に書く。キーの正規化は `application/config` の1つの関数だけで行う。
  - テストのためだけに内部関数をモジュールの公開入口へ足す。
  - 設定値の範囲や既定値をUIやロジックへ直書きする(正本は `src/composition/defaults.ts` と `application/config` の検証)。
  - 検証で拒否される設定を保存データや試験へ注入して偶然通す。
  - 表示を待たずにキーを押す、保存の完了を待たずに再読込・読み取りをするE2E。
  - UIの手順を書き換えるときに、名前で選んでいた行を全選択のループや正規表現・`.last()` へ変える、保存を待つpollを消す、キーボードだけの経路を `focus()` や回数の決まらないTabのループで飛ばす。
  - 既存の表示用ヘルパーと同じ処理を新しいファイルに書く。
  - テストの対象を、実際の既定値ではなく試験用の割当で確かめる。
- 保存設定を注入するE2Eは、設定が受理されたこと(`expectSavedMousePreferencesAccepted` 等)も確かめる。
- 画像は `test-results/` に作業名を含まない名前で保存し、パスを報告する。
- UIの文言は日本語、識別子は英語、コメントは「なぜ」だけを少なく書く。
- 完了時は、変更ファイル、公開APIの変更、変えた挙動、設計にない判断、実行した検査コマンドと通過件数、未解決事項を短く報告する。主担当の修正依頼も同じセッションで扱う。
- Windowsでは、Vitestが `Cannot read properties of undefined (reading 'config')` で全件失敗したら、作業ディレクトリのドライブ文字が小文字の `c:` でないか確かめ、`C:` から流し直す。

## MK1: ほかのキーの型・解決・検査・runtime

**目的:** 開始割当と補助割当にほかのキーを1つまで持たせ、解決・検証・runtimeで扱う。UIは型への最小の適合だけを行い、キーを押している状態の追跡はMK2、キーを指定する欄はMK3で足す。

**担当:** `src/application/config/` の `config.ts`・`key-chord.ts`・`mouse-schema.ts`・`mouse-resolution.ts`・`index.ts`(必要なら `resolve.ts`)、`src/runtime/pointer.ts`・`src/runtime/track-pointer.ts`、`src/ui/MouseBindingsPage.tsx`(最小の適合だけ)と、キーの表示関数を共有するための `src/ui/` の小さな変更、`tests/contracts/` の `c05-mouse-bindings`・`c10-mouse-config`・`c10-mouse-inspection`・`c12-runtime`、`tests/properties/c10-mouse-bindings.test.ts`、`tests/e2e/mouse-settings.spec.ts`。

**型と公開関数:** contracts.mdの「ほかのキー」のとおり。

```ts
type PointerBinding = Readonly<{ contexts; trigger; modifiers; key?: string; exact?: boolean; action }>;
type GestureModifierBinding = Readonly<{ scopes; modifiers; key?: string; effect }>;
type PointerModifiers = Readonly<{ ctrl; shift; alt; meta; keys?: readonly string[] }>;
type ResolvedPointerBinding = Readonly<{ action; trigger; consumedModifiers; consumedKeys: readonly string[] }>;
// GestureOptionInput に consumedKeys?: readonly string[] を足す。
declare function normalizeBindingKey(key: string): Result<string, ConfigIssue>;
declare function pointerBindingKeys(bindings, gestureModifiers): readonly string[];
```

`resolvePointerBinding`・`resolveGestureOptions`・`inspectMouseBindings`・2つの正規化・2つの許可の関数のシグネチャは変えない。

**正規化・schema・許可:**

1. `normalizeBindingKey` は `key-chord.ts` に置き、`normalizeKeyChord` と同じ拒否の規則(空、修飾キーの名前、Dead・Process・Unidentified)を共有する。規則を2か所に書かない。正規形は `' '`→`'Space'`、1文字のキーは小文字、ほかの名前はそのまま。
2. `normalizePointerBindings`・`normalizeGestureModifierBindings` は `key` を正規形にし、キーの位置は `modifiers` の後とする。`key` のない割当にキーを足さない。
3. schemaの開始割当と補助割当に `key: z.string().optional()` を足す。正規化できないキーを含む保存値とパッチは `InvalidValue` とし、読込では割当と補助割当を既定へ戻して通知する(現在の経路)。
4. `isAllowedPointerBinding`・`isAllowedGestureModifierBinding` は、`key` が省略か正規化できる文字列のときだけ真を返す。補助割当は修飾キーと `key` のどちらか1つ以上を要する。
5. `key` だけが違う同じ入力と操作の割当は別の行として保つ。正規形が同じキーは同じ入力とする。

**解決:** ME1の手順を次のように広げる。新しい手順を別に書かず、今の候補選びと強さの比較の関数を広げる。

1. 入力の検証に、`modifiers.keys` が省略か文字列の配列で、各要素が正規化できることを加える。満たさなければ `InvalidPointerInput`。重複は1つとして扱う。
2. 候補は今の条件に加え、`key` があれば正規形が押しているキーに含まれる割当とする。
3. 指定数は修飾キーの数に、`key` があれば1を足したものとする。
4. 強さはShift・Ctrl・Meta・Alt・ほかのキーの順で、2つの組で違うキーのうち最も強いキーを含む組を選ぶ。ほかのキーどうしは正規形のUTF-16の順で前を強くする。ほかのキーを含むと重みの和では表せないので、組の比較として書く。
5. 消費する修飾キーとキーは候補の和とする(`consumedKeys` は正規形を一定の順で)。
6. 完全一致は、押したほかのキーのうち、消費するキーと、その操作のscopeの補助割当の `key` 以外のものがあればnullにする。
7. `resolveGestureOptions` は、`consumedKeys` を除いた押しているキーで補助の候補を選び、指定数と強さは開始と同じ関数を使う。

| 割当(場所・トリガーは同じ) | 押したキー | 結果 |
| --- | --- | --- |
| `[]`+Space A | Space | A、消費はSpace |
| `[]`+Space A | なし | null(Aは候補にならない) |
| `[ctrl]` A、`[]`+Space B | Ctrl+Space | A(修飾キーが強い) |
| `[]`+Space A、`[]`+r B | Space+R | A(`'Space'` が `'r'` より前) |
| `[ctrl]`+Space A、`[ctrl, shift]` B | Ctrl+Shift+Space | B(指定数が同じでShiftが強い) |
| `[]`+Space A、`[]`+Space B | Space | `ConflictingPointerBinding` |
| `[]`+Space A(完全一致、移動) | Space+R | null |
| 同上、補助 `[]`+r の複製(move) | Space+R | A |
| `[]`+r A | `keys: ['R']` | A(大文字と小文字を区別しない) |
| `[]`+Space A | `keys: [' ']` | A |

**検査:** `inspectMouseBindings` は、場所・トリガーごとに、16の修飾状態と、空・その場所・トリガー(単クリックとダブルクリックの検証では両方)の割当に現れるキー1つずつ・2つずつの組を掛けて列挙する。競合の `modifiers` は、その状態で押しているキーを `keys` に正規形で持つ。キーがない状態では `keys` を持たないか空とし、どちらかに揃える。補助の競合も同じ列挙で求める。解決と検査で手順を二重に書かない。

**`pointerBindingKeys`:** 開始割当と補助割当に現れる `key` の正規形を、重複なく正規形の順で返す。

**runtime:** `consumedModifiers` を持つすべての所で `consumedKeys` も同じく持ち、補助の解決へ渡す。押下時に保持する修飾状態は `keys` も含めて保持し、ダブルクリックは最初の押下の `keys` で解決する。`pointer-modifiers` の `keys` の変化で補助を再評価する経路は、今の修飾キーと同じものを使う。

**割当ページ(最小の適合):** 入力の表記に、修飾キーの後でトリガーの前にキーを足す(「Space+左ドラッグ」「Ctrl+R+左クリック」)。補助割当の表記も同じ(「Space」「Ctrl+R」)。キーの表示はキーマップと同じ関数(1文字の英字を大文字にする)を共有し、2か所に書かない。競合の説明の修飾状態にもキーを書く(「Ctrl+Space を押したとき」)。編集の候補は元の割当の `key` を引き継ぎ(MK3で欄を足すまで変えられない)、追加の候補は `key` を持たない。候補と既存の割当の比較(無変更の判定、同じ入力と操作の判定、「統合」)は正規化した割当で `key` も含める。一覧の入力の並びの「キーの少ない順」は `key` を数に含める。

**テスト:**

- `c05-mouse-bindings`: 上の表の各行を既知の値で確かめ、割当の配列の順を入れ替えても同じ結果になること。`keys` の不正な形(文字列でない要素、正規化できないキー)が `InvalidPointerInput` になること。補助で、開始に消費したキーを補助に使わないこと、`[]`+r の補助と `[shift]` の補助が指定数1で強さの順(Shift)に選ばれること。`normalizeBindingKey` の既知の値(`' '`→`Space`、`R`→`r`、`ArrowUp` はそのまま、`Shift`・`Dead`・空は拒否)。
- `c10-mouse-config`: `key` の正規化(読込・パッチ)、正規化できない `key` の拒否と読込での既定への復帰、キーだけの補助割当の受理と、修飾キーもキーもない補助割当の拒否、`key` だけが違う割当が別の行として保たれること。
- `c10-mouse-inspection`: 同じキーの組の異なる操作だけが競合し、競合の `keys` に押しているキーが入ること。`[]`+r のクリック(入力)と `[]`+s のダブルクリック(コマンド)で、R+Sの状態に単クリックとダブルクリックの競合が出ること(2つずつの組の列挙)。割当に現れないキーでは新しい競合が出ないこと。`pointerBindingKeys` の既知の値。
- `tests/properties/c10-mouse-bindings.test.ts`: 小さなキーの集合(例: Space・r・s)からランダムに `key` を付けても、まとめた配列とまとめない配列、並べ替えた配列の解決と検査の結果が一致すること。
- `c12-runtime`: `modifiers.keys` にSpaceを持つ押下で、Space+左ドラッグのパンの割当が働くこと。開始にSpaceを消費したとき、Spaceの補助割当を使わないこと。ジェスチャ中の `pointer-modifiers` でキーの補助(例: 移動中のrで複製)が効き、離せば戻ること。ダブルクリックは最初の押下のキーで解決すること。
- `tests/e2e/mouse-settings.spec.ts`: キーを持つ開始割当と補助割当を保存設定に入れ、受理され、一覧に「Space+左ドラッグ」等と表示されること。編集で場所だけを変えても `key` が保たれること。

**変えないもの:** 既定値、キーマップ、編集動作・視点操作、ダイアログの見た目と手順(表記にキーが加わることを除く)、DOMのキーの追跡(MK2)。

**検査:** `npm run check`、`npx playwright test tests/e2e/mouse-settings.spec.ts tests/e2e/mouse-input.spec.ts tests/e2e/mouse-integration.spec.ts --workers=1`。

**主担当のレビュー:** キーのない割当では解決の結果が変わらないことを、変更前のコミットの解決関数と既定値に対し、2,496通りで比べて確かめる。

## MK2: UIのキーの追跡とショートカットの保留

**目的:** 押しているほかのキーを編集面とトラック一覧の操作へ渡し、マウスの割当に使うキーのショートカットを離したときに実行する(U136)。

**担当:** `src/ui/useShortcuts.ts`、`src/ui/useEditorPointerInput.ts`、`src/ui/TrackPanel.tsx`、キーの追跡を置く `src/ui/` の小さなモジュール、必要なら `src/ui/App.tsx`、`tests/e2e/` の新しいspec(例: `mouse-keys.spec.ts`)と既存のE2E。

**キーの追跡:** design.mdの「入力の解決と競合」のとおり、UIの1か所に置く。

- keydownは、ショートカットと同じ局所UIの判定(`locallyOwnedKeyboardEvent` と入力欄・IMEの判定)を通ったものだけを記録する。判定を2か所に書かない。
- 修飾キーでなく `normalizeBindingKey` で正規化できるキーを、`code` をキーにして押したときの正規形で記録し、同じ `code` のkeyupで外す。`code` が空なら正規形で代用する。keyupは局所UIの判定によらず外す。
- `blur`、`visibilitychange` で非表示になったとき、ダイアログを開いたとき(局所UIの判定で記録しなくなる時点)に全部を外す。
- `useEditorPointerInput` の押下・移動・解放・ホイール・回数の意図と、`TrackPanel` の意図の `modifiers.keys` に、その時点の集合を入れる(空なら省略してよいが、どちらかに揃える)。
- ジェスチャ中に集合が変われば `pointer-modifiers` を送る。修飾キーの変化で送っている今の経路を広げ、別の経路を作らない。

**ショートカットの保留:** マウスの割当に使うキーは、現在のmouseから `pointerBindingKeys` で求める。

- keydown(リピートでない)で、そのキーの正規形がマウスの割当に使うキーに含まれ、`resolveShortcut` がコマンドを返すときは、実行せずに保留し、既定動作を抑止する。押したときにジェスチャ中なら保留もしない(実行しない)。
- 保留中のキーのリピートは実行せず抑止する。
- 保留は、そのキーを押している間に編集面かトラック一覧で `pointer-down` か `pointer-wheel`・`track-pointer-down` を送ったとき、失焦・非表示になったときに捨てる。
- 保留中のキーの keyup で、捨てられていなければ保留したコマンドを実行する。実行の可否(局所UI、ダイアログ)は keyup の時点でも確かめる。
- マウスの割当に使わないキーは今のまま。

**テスト(E2E):** 保存設定でピアノロールの空白に「Space+左ドラッグ」のパン(時間)を足し、受理を確かめてから行う。

- Spaceを押したまま空白をドラッグすると視点が動き、再生の状態は変わらない(Spaceを離した後も)。
- Spaceを押して離すだけなら、離した後に再生が切り替わる。押しただけの時点では切り替わらない。
- Spaceを押したままホイールを回してから離しても、再生は切り替わらない。
- Spaceを押したまま窓の `blur` を起こしてから離し、続けて左ドラッグすると、Spaceのパンではなく通常の割当(既定の入力)になる。
- 入力欄にフォーカスがあるときにSpaceを押しても追跡しない(入力欄の文字入力は今のまま)。
- 補助割当にキー(例: 移動のrで複製)を足し、移動中にRを押すと複製になり、離すと戻る。Rのショートカットがあれば実行されない。
- トラック一覧: キーを持つトラックの割当(例: R+左クリックでこのトラックだけをソロ)が働く。
- 既定値では、Spaceの再生の切り替えが押したときに起きる(今のまま)。

**変えないもの:** 解決規則、既定値、キーマップの形式と既定値、`resolveShortcut` のシグネチャ、ダイアログ。

**検査:** `npm run check`、`npx playwright test tests/e2e/mouse-keys.spec.ts tests/e2e/mouse-input.spec.ts tests/e2e/mouse-integration.spec.ts tests/e2e/navigation.spec.ts tests/e2e/selection.spec.ts tests/e2e/tracks.spec.ts tests/e2e/playback.spec.ts tests/e2e/settings.spec.ts tests/e2e/indirect-input.spec.ts --workers=1`。playback.specの `shows preview glow...` と `changing the snap interval blurs...` は変更と無関係に断続的に失敗することがあるので、失敗したら単独で流し直して報告する。

## MK3: 入力の取得とキーの欄

**目的:** 子モーダルで、キーとマウスを実際に操作して入力を取れるようにし、修飾キーのチェックボックスを置き換える。

**担当:** `src/ui/MouseBindingsPage.tsx`(取得の部品を分けるなら `src/ui/` の新しいファイル)、`src/composition/styles.css`、`tests/e2e/mouse-settings.spec.ts`(と、アクセシブル名・欄が変わる他のE2E)。

**欄:** design.mdの「入力の取得」のとおり。開始割当・操作中の取消・補助割当の追加と編集のすべての子モーダルに置く。補助割当はキーだけを取得し、マウスの操作は取得しない。

- 取得の領域は入力の欄の先頭のフォーカスできる要素とし、アクセシブル名を「入力を取る」、案内を説明として結ぶ。
- クリック・ダブルクリック・ドラッグの判定は、ドラッグ閾値に編集面と同じ注入値を使い、ダブルクリックは click・auxclick の detail で判定する。時刻の閾値を足さない。
- ドラッグの向きの欄(ズーム)は取得で変えない。
- 取得した入力・キーが操作や場所の許可を満たさないときの判定は、ほかの欄の選択肢と同じ許可の関数を使い、規則を足さない。取得で場所の選択が許されなくなる場合は、選択肢を変えたときと同じ規則に従う。
- キーの欄は「キー」の見出し、現在の表記、「なし」のボタン。修飾キーのチェックボックスを消す。
- ホイールの向きの欄の下に、選んだ値の意味の1行を出す。
- 取得の領域の上でだけ、ブラウザのメニュー・中ボタンの自動スクロール・ホイールのスクロールとズーム・キーの既定動作を抑止し、子モーダルの外の操作は変えない。

**テスト(`tests/e2e/mouse-settings.spec.ts`):**

- 「ノート移動」の編集で、領域にフォーカスしてSpaceを押したまま左ドラッグすると、候補が「Space+左ドラッグ」になり、「変更」で保存値の `key` が `Space`(正規形)になる。
- 領域で左クリックすると「左クリック」、続けて2回目を押すと「左ダブルクリック」になる(許される操作で)。
- 領域で縦のホイール、横のホイール、両成分のホイールを起こすと、縦・横・縦か横(二軸パンでは縦横)になる。
- 右クリックでブラウザのメニューが出ず、「右クリック」になる。
- 操作中の取消の追加で、中ボタンを押すと「中ボタンを押す」になる。
- キーボードだけで、Tabで領域へ移り、Ctrl+Rを押すとキーが「Ctrl+R」になり、選択肢の欄で入力の種類を選んで追加できる。「なし」でキーが外れる。
- 許されない入力(例: ノート入力にホイール)では欄が変わらず「この操作には使えない入力です」が出る。
- 補助割当の追加で、領域でRを押すとキーが「R」になり、マウスの操作では変わらない。
- TabとEscは取得されず、それぞれフォーカスの移動と子モーダルを閉じる操作になる。
- ホイールの向きの説明が選んだ値に応じて変わる。
- 修飾キーのチェックボックスを使っていた既存の試験は、取得の領域のキー操作か選択肢で同じ手順を保つ。名前での選び方は変えない。

**変えないもの:** 解決規則、既定値、一覧の見た目、場所の欄(MK5)。

**検査:** `npm run check`、`npx playwright test tests/e2e/mouse-settings.spec.ts tests/e2e/mouse-input.spec.ts tests/e2e/mouse-integration.spec.ts --workers=1`。取得の領域を含む子モーダルの画像を、開始割当・補助割当で1枚ずつ保存する。

## MK4: ダイアログの文字と余白

**目的:** 「マウス操作」のダイアログの文字を大きくして文字に対する余白を詰め、意味のまとまりの間の余白を少し大きめに残す。

**担当:** `src/composition/styles.css`、必要なら `src/ui/MouseBindingsPage.tsx`・`src/ui/MouseSettingsDialog.tsx`・`src/ui/AssignmentTable.tsx` の構造の小さな変更、`tests/e2e/mouse-settings.spec.ts`。

**規則:** design.mdの「文字と余白」のとおり。値は目安で、画像で確かめて決める。

- 表の本文と行のボタンは `--type-control-label`、表の見出しと説明は12pxとし、ダイアログの中で12px未満の文字を使わない。
- 操作(効果)のまとまりの中の行を詰め、まとまりの間に区切り線と少しの余白を置く。表と表、節と節の間は見出しの上に余白を取る。
- 操作中の取消の一覧の行のボタンを、表の行のボタンと同じ大きさにする。
- 編集動作・視点操作のページの兄弟・親子・節の間隔を詰め、説明を部品に近づける。
- 子モーダル(今の形)の文字と余白も同じ規則にする。
- ノートの説明図など、描画の大きさに結び付いた要素は変えない。

**テスト:** ダイアログの3ページと子モーダルで、表示中の文字要素の計算済みの `font-size` が12px以上であることを確かめる試験を足す。1280・720・480pxの幅で横スクロールが出ないことを確かめる今の試験を保つ。変更前と変更後の画像を、割当ページの上部と下部、編集動作、視点操作、子モーダルについて1280pxで保存し、割当ページは720・480pxも保存する。

**変えないもの:** 表の構成と列、文言、操作の手順、子モーダルの欄の構成(MK3・MK5)。

**検査:** `npm run check`、`npx playwright test tests/e2e/mouse-settings.spec.ts tests/e2e/mouse-integration.spec.ts tests/e2e/settings.spec.ts --workers=1`。

**主担当のレビュー:** 変更前と変更後の画像を並べて見て、文字の大きさ、まとまりの見分け、窓の幅ごとの収まりを確かめる。

## MK5: 子モーダルの場所・scopeの表

**目的:** 子モーダルの場所・scopeの欄を一覧の1行と同じ表の部品にし、元と変更後をその2行で示す。

**担当:** `src/ui/MouseBindingsPage.tsx`、`src/ui/AssignmentTable.tsx`、`src/composition/styles.css`、`tests/e2e/mouse-settings.spec.ts`(と、場所の欄を操作している他のE2E)。

**欄:** design.mdの「場所・scopeの欄」のとおり。

- 一覧の表の部品(`AssignmentTable.tsx`)を共有し、子モーダル用に表の構造を書き直さない。見出し・列の並び・印・3つの状態は一覧と同じにする。
- 押せるセルはチェックボックスとして読み上げ、名前を場所(scope)の名前にする。今の試験が使う「ピアノロールの空白」等の名前を保つ。
- 編集は元の行と変更後の行、追加は変更後の行だけ。行の見出しに入力の表記を置く。元の行は押せない。
- その操作で使える場所のない表は出さない(ノート移動の編集で空の「トラック一覧」が出なくなる)。
- 狭い窓で表が収まらないときは、元の行を場所の名前の列挙、変更後の行を名前付きのチェックボックスにする(U139)。切り替える幅は一覧の狭い窓の表示と同じ判定を使う。
- 競合がないときは競合の欄を出さず、「競合はありません。」と書かない。
- 子モーダルの幅は表が一覧と同じ列幅で収まる幅とする。

**テスト(`tests/e2e/mouse-settings.spec.ts`):** 編集で元と変更後の2行が出て、元の行の印が元の場所、変更後の行の印が選んだ場所を示すこと。使えない場所のセルが薄く塗られ、押せないこと。キーボードだけでセルを切り替えられること(Tabで移り、Spaceで切り替える)。ノート移動の編集でトラック一覧の表が出ないこと。追加は1行だけ出ること。競合がないときに競合の欄も「競合はありません。」も出ないこと。480pxの幅で名前の列挙とチェックボックスに切り替わり、横スクロールが出ないこと。補助割当の子モーダルも同じ形になること。場所のチェックボックスを名前で選んでいた既存の試験は、名前での選び方を保つ。

**変えないもの:** 解決規則、既定値、一覧の表示、入力の欄(MK3)、文字と余白の規則(MK4)。

**検査:** `npm run check`、`npx playwright test tests/e2e/mouse-settings.spec.ts tests/e2e/mouse-input.spec.ts tests/e2e/mouse-integration.spec.ts --workers=1`。開始割当の編集・追加、補助割当の編集の子モーダルの画像を1280pxと480pxで保存する。

## レビュー・検査・コミットの記録

タスクの完了ごとに、上の状態の表へ記録する。
