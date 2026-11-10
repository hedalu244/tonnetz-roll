# 開始割当の「何もしない」の廃止と完全一致のタスク

2026-11-10の利用者との検討で合意した、開始割当の解決規則の改修。「何もしない」の操作を廃止し、組合せを止めるときは止める操作の割当に完全一致を指定する。正本は [spec.md 第3.16節](spec.md#section-3-16) の「割当と操作の開始」、[design.md 第8.7節](design.md#section-8-7) の「設定DTOと所有」「入力の解決と競合」「設定ダイアログ」、[contracts.md](contracts.md) のP3B追加のマウスAPIとM14Aの割当の検査。経緯と未合意の判断は [plan.md 第10.2節](plan.md#section-10-2) とU132〜U134。

## 設計の要点

- **現状:** 開始割当は、必要な修飾キーをすべて押している割当のうち指定数の最も多いものを使い、修飾キーを足すと指定数の少ない割当へ落ちる。既定の「何もしない」9行のうち7行はこの落下を止めるため(例: 空白のCtrl+クリックを、Ctrl+ドラッグの矩形選択があるので止める)、1行は鍵盤の斜めホイールを止めるため、1行(時間軸の印の左ドラッグ)は未割当と同じで働きがない。
- **解決:** 入力の種類ごとに包含と指定数で選ぶ今の規則を保つ。クリックとドラッグのように種類の違う割当どうしは比べない。指定数が同じで異なる操作に決まるときはキーの順(Shift・Ctrl・Meta・Alt)で一意に選び、修飾キーの組まで同じ割当が異なる操作に決まるときだけを競合とする。補助割当の同じ種類の異なる効果も同じ順で選ぶ。
- **完全一致:** 開始割当に `exact?: boolean` を足す。完全一致の割当が選ばれ、消費した修飾キーとその操作の補助キー以外のキーが押されていれば、未割当(null)にする。指定数の少ない割当へは移らない。補助キーを求めるため `resolvePointerBinding` は補助割当を第2引数に受け取る。
- **既定値:** 「何もしない」9行を除いて46行にし、削除のダブルクリックと左右端のリサイズを完全一致にする(U134)。補助割当は変えない(Ctrl+Shift・Shift+Metaの選択演算の行はキーの順と同じ結果だが残す)。
- **旧形式:** [第1.1節](spec.md#section-1-1)に従い移行しない。`none` を含む保存値はschemaで拒否され、割当と補助割当が既定へ戻り通知が出る。

既定値で今と結果が変わる組合せ(13の場所×12の入力×16の修飾状態=2,496通りのうち、主担当の一時スクリプトによる見込み):

| 場所と入力 | 今 | 改修後 |
| --- | --- | --- |
| ノート本体・左右端の修飾キーつき左ダブルクリック(各15) | 削除 | 何もしない(完全一致) |
| ノートの左右端のCtrl・Meta(+Alt)の左ドラッグ(各6) | リサイズ | 何もしない(完全一致。Altだけなら一時スナップOFFでリサイズ) |
| ピアノロールの空白のCtrl・Meta+左クリック(12) | 何もしない | ノート入力 |
| 時間軸・印のCtrl・Meta+左クリック(各12) | 何もしない | ヘッドの移動 |
| 鍵盤のCtrl・Meta+左ドラッグ(12) | 何もしない | ノート入力 |
| ノート本体のShift+左ドラッグ(8) | 何もしない | 移動(Shiftは軸の補助) |
| ピアノロール・ノート・ベロシティのCtrl+横ホイール(各4) | 何もしない | 時間のパン |
| 鍵盤の斜めホイール(8)、Shift+縦ホイール(4) | 何もしない | 音高のパン |

## 進め方と状態

利用者の指示により、コードとテストはタスクごとに新しいLunaセッションへ依頼する。主担当は設計、memosの更新、依頼、差分のレビュー、検査、承認した単位のコミットを担当し、製品コードとテストを直接書かない。修正はそのタスクのLunaに戻す。ME1→ME2の順に、前のタスクのレビュー・修正・コミットを終えてから次を始める。

| ID | タスク | 状態 | レビュー・検査・コミット |
| --- | --- | --- | --- |
| ME1 | 解決規則・完全一致・既定値・runtime | 完了 | 新しいLunaセッション。同じセッションで2回修正した。レビューで、修飾キーの強さが重複したキーを数え過ぎるのを直した。次の試験も直した: 空白に置けない削除を使っていて何も確かめていなかった検査の試験、完全一致を外すと拒否される側のない試験、逆順だけの並べ替えの性質。新しい規則で競合が消えたため「競合が出ない」試験に変わっていた、場所を外す編集と削除の確認画面のE2Eは、単クリックとダブルクリックの併用の競合で元の目的どおりに書き直した。その2試験で、保存を待たない読み取りと、正規表現・`.last()` による選び方も直した。ベロシティのホイールの試験は、時間のパンで先頭のノートが画面外へ出るため2番目のノートを対象にした。トリガーを変えて一部の場所だけが外れる経路は「何もしない」なしでは作れないので、入力と場所の編集の試験は許される操作で手順を保つ形にした。変更前のコミットの解決関数と既定値に対し、2,496通りの結果が上の表のとおりに変わることを一時スクリプトで確かめた(差分0)。主担当の検査はcheck(契約1093件・性質49件・build)、ME1のE2E 131件が通過 |
| ME2 | 割当ページの完全一致の欄 | 完了 | 新しいLunaセッション。同じセッションで1回修正した。レビューで、競合の見出しに関係する割当の一覧を足していたのを戻した(指示書の「競合の説明」は削除候補のラベルを指していたが、書き方が曖昧だった)。完全一致のチェックボックスが修飾キーより右にずれていたのを揃え、位置と間隔の検証を加えた。Alt+ダブルクリックの試験が試験用の割当で動いていたのを、既定値と、既定値から削除の行の完全一致だけを除いた設定の対にした。Tabを最大12回押して完全一致に届くまで回す検証を、既存のキーボード操作の試験でMetaの次の完全一致をSpaceで付ける形に改めた。主担当の検査はcheck(契約1093件・性質49件・build)、ME2のE2E 69件が通過 |

## 共通の依頼条件

- `AGENTS.md` と [tests/README.md](../tests/README.md) に従う。担当する1タスクだけを実装し、範囲外の機能、将来用の空実装、使わない抽象を足さない。ファイル編集ツールで編集する。
- `memos/` は編集も復元もしない。作業ツリーにある他者の変更を自分の変更として戻さない。ステージ、コミット、push、ブランチ操作をしない。
- 検査を通すためにテストを弱めない。`any`、`@ts-ignore`、`eslint-disable`、`.skip` を使わない。古い仕様を確かめていたテストは、新しい仕様の同じ強さの検証へ書き換え、削るなら理由を報告する。
- 過去のレビューで繰り返し見つかった次の点を避ける。同じ検証規則を別ファイルへ二重に書く。テストのためだけに内部関数をモジュールの公開入口へ足す。設定値の範囲や既定値をUIやロジックへ直書きする(正本は `src/composition/defaults.ts` と `application/config` の検証)。検証で拒否される設定を保存データや試験へ注入して偶然通す。表示を待たずにキーを押す、保存の完了を待たずに再読込するE2E。UIの手順を書き換えるときに、名前で選んでいた行を全選択のループへ変える、保存を待つpollを消す、キーボードだけの経路を `focus()` で飛ばす。既存の表示用ヘルパーと同じ処理を新しいファイルに書く。
- 保存設定を注入するE2Eは、設定が受理されたこと(`expectSavedMousePreferencesAccepted` 等)も確かめる。
- 画像は `test-results/` に作業名を含まない名前で保存し、パスを報告する。
- UIの文言は日本語、識別子は英語、コメントは「なぜ」だけを少なく書く。
- 完了時は、変更ファイル、公開APIの変更、変えた挙動、設計にない判断、実行した検査コマンドと通過件数、未解決事項を短く報告する。主担当の修正依頼も同じセッションで扱う。

## ME1: 解決規則・完全一致・既定値・runtime

**目的:** `none` の操作を廃止し、開始割当に完全一致を足す。指定数が同じ異なる操作・効果をキーの順で選ぶ。既定値から「何もしない」を除き、削除とリサイズを完全一致にする。割当ページは型への最小の適合だけを行い、完全一致の欄と表示はME2で足す。

**担当:** `src/application/config/` の `config.ts`・`mouse-schema.ts`・`mouse-resolution.ts`・`index.ts`(必要なら `resolve.ts`)、`src/composition/defaults.ts`、`src/runtime/pointer.ts`・`src/runtime/track-pointer.ts`、`src/ui/MouseBindingsPage.tsx`(最小の適合だけ)、割当を書いている試験(`tests/contracts/` の `c05-mouse-bindings`・`c10-mouse-config`・`c10-mouse-inspection`・`c12-*`、`tests/properties/c10-mouse-bindings.test.ts`、`tests/e2e/` の `mouse-input`・`mouse-settings` と `mouse-preferences.ts`)。interaction・ほかのUIは変えない。

**型と公開関数:**

```ts
export type PointerBinding = Readonly<{
  contexts: readonly PointerContext[];
  trigger: PointerTrigger;
  modifiers: readonly ModifierKey[];
  exact?: boolean;
  action: PointerAction;
}>;
// PointerAction の kind から 'none' を除く。

export function resolvePointerBinding(
  bindings: readonly PointerBinding[],
  gestureModifiers: readonly GestureModifierBinding[],
  input: PointerBindingInput,
): Result<ResolvedPointerBinding | null, PointerBindingError>;
```

`resolveGestureOptions`・`inspectMouseBindings`・2つの正規化・2つの許可の関数のシグネチャは変えない。

**正規化・schema・許可:**

1. `normalizePointerBindings` は、`exact` が `true` のときだけ `exact: true` を残し、`false` と省略を同じ形(キーなし)にする。キーの位置は `modifiers` の後とする。ほかの正規化は変えない。
2. schemaの開始割当に `exact: z.boolean().optional()` を足す。`none` を操作の列挙から除く。`none` を含む保存値とパッチは現在の経路で `InvalidValue` になり、読込では割当と補助割当を既定へ戻して通知する。
3. 許可表(`allowedActions`)とトリガーの規則から `none` を除く。`active-gesture` は `cancel` だけを許す。`isAllowedPointerBinding` は `exact` が省略か真偽値のときだけ真を返す。完全一致はすべての場所・トリガー・操作で許す。

**解決(`resolvePointerBinding`):** 次の順に行い、開始割当の候補選びと補助割当の候補選びで同じキーの順の関数を共有する。

1. 入力の検証は現行どおり。加えて `gestureModifiers` が配列で、各要素が `isAllowedGestureModifierBinding` を満たさなければ `InvalidPointerInput`。
2. 候補は現行の `matches`(場所・トリガー・wheelのsource・必要な修飾キー)。候補がなければnull。
3. 指定数の最大を残し、wheelではsourceの優先を現行どおり適用する。
4. 残った候補が異なる操作に決まるときだけ、修飾キーの組の強さ(Shift=8、Ctrl=4、Meta=2、Alt=1の和)が最大の組の候補を残す。同じ指定数どうしでは、和の比較が「2つの組で違うキーのうち最も強いキーを含む組が勝つ」と一致する。なお異なる操作が残れば `ConflictingPointerBinding`。同じ操作の候補だけなら手順4で絞らない(消費する修飾キーは候補の和のまま)。
5. 消費する修飾キーは、残った候補の修飾キーの和(Ctrl・Shift・Alt・Metaの順)。
6. 残った候補のどれかが `exact: true` なら、許すキーを「消費する修飾キー」と「操作のscopeを `scopes` に含む補助割当の修飾キーの和」とする。操作のscopeは `input-note`→`input`、`move-note`→`move`、`resize-left`・`resize-right`→`resize`、`marquee`→`marquee`、`time-range`→`time-range` で、ほかの操作はscopeを持たない(許すキーは消費する修飾キーだけ)。押したキーに許すキー以外があればnullを返す。指定数の少ない候補は試さない。
7. 操作・採用したtrigger・消費する修飾キーを返す。

| 割当(場所は同じ。種類を書かない行はトリガーも同じ) | 押したキー | 結果 |
| --- | --- | --- |
| `[]` 入力(クリック)、`[ctrl]` 矩形選択(ドラッグ) | Ctrlでクリック | 入力(種類の違う割当は比べない) |
| `[shift]` A、`[ctrl]` B | Ctrl+Shift | A |
| `[ctrl]` A、`[meta]` B | Ctrl+Meta | A |
| `[meta]` A、`[alt]` B | Meta+Alt | A |
| `[ctrl, alt]` A、`[shift]` B | Ctrl+Shift+Alt | A(指定数が先) |
| `[ctrl]` A、`[ctrl]` B | Ctrl | `ConflictingPointerBinding` |
| `[ctrl]` A、`[meta]` A | Ctrl+Meta | A、消費はCtrl・Meta |
| `[]` リサイズ(完全一致)、補助 `[alt]` 一時スナップ(resize) | Alt | リサイズ、消費なし |
| 同上 | Ctrl | null |
| `[]` 削除(完全一致、ダブルクリック) | Alt | null |
| `[]` A、`[ctrl]` B(完全一致、scopeのない操作) | Ctrl+Shift | null(Aへ移らない) |

**補助(`resolveGestureOptions`):** 効果の種類ごとに指定数の最大を残し、異なる効果が残るときは手順4と同じ関数で最も強い組を選ぶ。なお異なる効果が残れば `ConflictingPointerBinding`。

**検査(`inspectMouseBindings`):** 開始割当の競合は、手順2〜4で `ConflictingPointerBinding` になる場所・トリガー・wheelの成分・修飾状態を返す。単クリックとダブルクリックの併用は、各修飾状態でクリックとダブルクリックを手順2〜6まで解決し、両方が操作に決まるときだけ現在の規則で判定する(`doubleAction.kind === 'none'` の除外は消す)。補助の競合も手順4の選び方の後に残る競合だけを返す。解決と検査で手順を二重に書かず、内部関数を共有する。

**既定値:** `createDefaultMousePreferences()` から `{ kind: 'none' }` の9行を除き、残りの46行の順を保つ。削除のダブルクリック(ノート本体・左右端)と、`resize-left`(左端)・`resize-right`(右端)のドラッグを `exact: true` にする。`pointerBinding` ヘルパーに完全一致を指定する手段を足す。補助割当・editing・navigationは変えない。

**runtime:** `resolvePointerBinding` のすべての呼び出しに、同じmouseの `gestureModifiers` を渡す(押下時に保持した `press.mouse` 等。新しい参照を読み直さない)。`none` を調べる分岐を消す。`pointer.ts` の `beginNoteEdit` は移動・リサイズ・ベロシティのドラッグでだけ呼ばれるので、`none` の分岐は消しても挙動が変わらないことを確かめて消す。wheelとトラックの経路は、nullの場合と同じく何もしない。

**割当ページ(最小の適合):** 見た目・文言・アクセシブル名は、「何もしない」が操作の選択肢から消えることのほかは変えない。追加の候補は `exact` を持たず、編集の候補は元の割当の `exact` を引き継ぐ(ME2で欄を足すまで変えられない)。候補と既存の割当の比較(無変更で閉じる判定、同じ入力と操作の判定、「統合」)は、正規化した割当で `exact` も含めて行う。

**テスト:**

- `tests/contracts/c05-mouse-bindings.test.ts`: 上の表の各行を既知の値で確かめ、割当の配列の順を入れ替えても同じ結果になること。wheelでsourceの優先の後にキーの順を使うこと(例: 同じ指定数の `y-or-x` と `y` の異なる操作はsourceの優先で決まる)。補助割当の引数が不正なら `InvalidPointerInput`。既定値の解決で、上の「既定値で今と結果が変わる組合せ」の表の各行から1つずつと、変わらない代表(空白の左クリック・Ctrl+左ドラッグ、ノート本体のCtrl+左ドラッグの消費なし、Ctrl+縦ホイールのズーム)を既知の値で確かめる。`none` を期待していた3つの試験は、未割当または完全一致で同じ意図を表す試験へ書き換える。`resolveGestureOptions` で、`[shift]` 追加と `[ctrl]` 反転だけの補助割当がCtrl+Shiftで追加になること、同じ組の異なる効果が競合になること。
- `tests/contracts/c10-mouse-inspection.test.ts`: CtrlとMetaに別の操作を割り当ててもCtrl+Metaで競合しないこと、修飾キーの組まで同じ異なる操作は競合すること。完全一致のダブルクリックで修飾キーを足した状態は、単クリックとの併用の競合にならないこと。`none` の割当を許可しないこと。`none` を使っていた2つの試験は同じ意図で書き換える。
- `tests/contracts/c10-mouse-config.test.ts`: `exact` の正規化(真は残り、偽と省略は同じ形)、真偽値以外の `exact` と `none` を含む読込・パッチの拒否と、読込での既定への復帰と通知。`exact` だけが違う同じ入力と操作の割当が別の行として保たれること。既定値が正規形で競合を持たないこと。`none` を使っていた6か所は、操作を他の許された操作へ替えるか、未割当で同じ意図を表す。
- `tests/properties/c10-mouse-bindings.test.ts`: 新しいシグネチャへ合わせ、ランダムな完全一致の指定を含めても、まとめた配列とまとめない配列の結果が一致すること(同じ入力に `exact` も含めてまとめる)。加えて、割当の配列の並べ替えで解決と検査の結果が変わらないことを確かめる。
- `c12-*` とE2Eの保存設定: `none` で組合せを止めていた試験は、割当を除くか完全一致で同じ意図を表す。意図を保てない場合は報告する。保存設定を注入するE2Eは受理も確かめる。
- `tests/e2e/mouse-settings.spec.ts`: 「何もしない」を選んでいた試験は、その場所と入力で許される別の操作へ替え、確かめていた手順(追加・編集・削除・競合・並び)を保つ。操作の並びの試験は「何もしない」を最後に置く期待を消し、定義順だけを確かめる。

**変えないもの:** 補助割当の既定値、編集動作・視点操作、interaction、割当ページの見た目と手順(「何もしない」が消えることを除く)、設定の版0。

**検査:** `npm run check`、`npx playwright test tests/e2e/mouse-settings.spec.ts tests/e2e/mouse-input.spec.ts tests/e2e/mouse-integration.spec.ts tests/e2e/navigation.spec.ts tests/e2e/selection.spec.ts tests/e2e/tracks.spec.ts tests/e2e/settings.spec.ts --workers=1`。

**主担当のレビュー:** 変更前のコミットの解決関数と既定値に対し、変更後の解決関数と既定値の結果を2,496通りで比べ、変わる組合せが上の表と一致することを一時スクリプトで確かめる。

## ME2: 割当ページの完全一致の欄

**目的:** 開始割当の追加・編集で完全一致を指定でき、一覧で完全一致の割当を見分けられるようにする。

**担当:** `src/ui/MouseBindingsPage.tsx`、必要なら `src/ui/AssignmentTable.tsx` とスタイル、`tests/e2e/mouse-settings.spec.ts`(と、アクセシブル名が変わる他のE2E)。

**欄:** 追加・編集のモーダルの入力の欄で、修飾キーの後に「完全一致」のチェックボックスを置き、その下に「ほかの修飾キーを押していると働きません。この操作の補助割当のキーは使えます。」を説明として置く(`aria-describedby` で結ぶ)。追加は外した状態で始め、編集は元の割当の値で始める。すべての場所・トリガー・操作で出す。変えると候補の競合と「同じ入力と操作の割当」の表示を他の欄と同じく更新する。操作中の取消の一覧の追加・編集も同じ欄を持つ。

**表示:** 入力の表記に、ズームの入力軸の後に「（完全一致）」を付ける(例: 「左ダブルクリック（完全一致）」「Ctrl+中ドラッグ（横）（完全一致）」)。一覧、編集の元の行、候補、競合の説明、アクセシブル名は同じ表記の関数を使う。

**テスト(`tests/e2e/mouse-settings.spec.ts`):** 既定の削除のダブルクリックとリサイズの行が「（完全一致）」と表示されること。完全一致を外して「変更」すると保存値から `exact` が消え、表示が変わること。追加で完全一致を付けると保存値が `exact: true` になること。完全一致だけが違う同じ入力と操作の割当には「統合」が出ず、同じものは出ること。完全一致だけを変えた候補が無変更で閉じないこと。キーボードだけでチェックボックスを操作できること。アクセシブル名が変わる既存の試験は名前の文字列を更新し、選び方は変えない。`tests/e2e/mouse-input.spec.ts` に、既定でAlt+ダブルクリックがノートを削除せず、完全一致を外した保存設定では削除することを足す。

**変えないもの:** 解決規則、既定値、ほかの欄と一覧の見た目。

**検査:** `npm run check`、`npx playwright test tests/e2e/mouse-settings.spec.ts tests/e2e/mouse-input.spec.ts tests/e2e/mouse-integration.spec.ts --workers=1`。

## レビュー・検査・コミットの記録

タスクの完了ごとに、上の状態の表へ記録する。
