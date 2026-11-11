# 割当の競合の表示の改修のタスク

2026-11-12の利用者のフィードバックによる、「マウス操作」の割当の子モーダルと削除の確認の競合の表示の改修。修飾状態ごとに並んでいた競合の行を、競合先の割当ごとの1行(操作名・入力・場所)にまとめ、確定ボタン1つで競合先を外せるようにする。正本は [design.md 第8.7節](design.md#section-8-7) の「競合」。経緯と未合意の判断は [plan.md 第10.2節](plan.md#section-10-2) とU125・U147〜U150。利用者の方針により、合意を待たずに実装し、利用者が実装を見てフィードバックする。

## 設計の要点

- **競合先ごとの1行:** 候補と競合する既存の割当(競合先)ごとに、操作名、一覧と同じ表記の入力、競合する場所を1行で示す。修飾状態(「Ctrl+Shift+Metaを押したとき」)は書かない。1つの競合先が、修飾キーを足した8通り×場所の数の行になっていた。
- **確定ボタンで外す:** 競合があれば確定ボタンを「競合先を外して追加」「競合先を外して変更」にし、押すと競合先から競合する場所を外して候補と1パッチで適用する。チェックボックスで競合先を選ばせない。外した陰から現れて候補と競合する割当も、確定の前の一覧に含める。
- **既存の割当どうしの競合:** 編集で元の場所や入力を外したときと削除したときに生じる、候補と関わらない競合は、関わる割当の組ごとに1行で示し、従来どおり外す割当をチェックボックスで選ばせる。
- **表のセル:** 場所・scopeの表の変更後の行で、候補が競合するセルを警告の色にする。
- **変えないもの:** `application/config` の公開API(`inspectMouseBindings` 等)と解決・検証の規則、保存形式、既定値、許可の規則、一覧の表、入力の種類と入力欄、重複・統合の規則、キーマップのダイアログ。

## 進め方と状態

コードとテストは新しいLunaセッションへ依頼する。主担当は設計、memosの更新、依頼、差分のレビュー、検査、承認した単位のコミットを担当し、製品コードとテストを直接書かない。修正はそのタスクのLunaに戻す。

| ID | タスク | 状態 | レビュー・検査・コミット |
| --- | --- | --- | --- |
| CF1 | 競合の表示と解消 | 完了 | 新しいLunaセッション。同じセッションで1回修正した。レビューで、画像で見つかった競合の行の列のずれと幅いっぱいの配置(`li` ごとの grid と `1fr`)を subgrid の内容幅の列に、ダイアログ既定の15pxの文字を13pxに、`p` の既定の余白を詰める形に直した。補助割当の子モーダルの、候補と関わらない補助割当どうしの競合の分岐(キーの組まで同じ割当だけが競合するので到達しない)を消し、`mouseBindingConflicts.ts` に重複していた場所・scopeの順の表をやめてページの `CONTEXTS`・`SCOPES` で並べる形にし、`gestureRowLabel`・`pointerRowLabel`・選択の切り替えを共有した。指示書の `useMemo` は、候補がレンダーごとに作られるため依存を安定させる手間に見合わず、子モーダルの操作時だけの計算なので求めなかった。消えた `expect` 13件は、修飾状態の文言、8件の行数、チェック前の確定ボタンの無効、チェックボックスの表示を確かめていたもので、競合先の行の内容・セルの印・確定ボタンの名前と有効の確かめへ置き換えたことを差分で確かめた。主担当の検査はcheck(契約1102件・性質50件・build)、mouse-settings・mouse-integration・mouse-input・mouse-keys・settingsのE2E 125件が通過 |

## 共通の依頼条件

- `AGENTS.md` と [tests/README.md](../tests/README.md) に従う。担当する1タスクだけを実装し、範囲外の機能、将来用の空実装、使わない抽象を足さない。ファイル編集ツールで編集する。
- `memos/` は編集も復元もしない。作業ツリーにある他者の変更を自分の変更として戻さない。ステージ、コミット、push、ブランチ操作をしない。
- 検査を通すためにテストを弱めない。`any`、`@ts-ignore`、`eslint-disable`、`.skip` を使わない。古い仕様を確かめていたテストは、新しい仕様の同じ強さの検証へ書き換え、削るなら理由を報告する。
- 過去のレビューで繰り返し見つかった次の点を避ける。
  - 既存の表示用ヘルパー(`pointerActionLabel`・`pointerInputLabel`・`contextLabel`・`scopeLabel`・`gestureEffectLabel`・`modifierLabel`・`displayBindingKey`、ボタンの表 `BUTTONS`)と同じ処理を新しく書く。
  - 同じ検証規則を二重に書く。競合の判定は `inspectMouseBindings` だけを使い、UIで修飾状態を列挙し直さない。
  - 同じ型を2か所に書く。移した型は元の定義を消す。
  - テストのためだけに内部関数をモジュールの公開入口へ足す。`src/ui/index.ts` は変えない。
  - UIの手順を書き換えるときに、名前で選んでいた行・ボタン・チェックボックスを全選択のループや正規表現・`.last()` へ変える、保存を待つpollを消す。
  - 表示を待たずに操作する、保存の完了を待たずに読み取るE2E。
  - 指示にない文言の変更。描画に使わない値をReactのstateに持つ。
  - テストの期待値を、指示にない形で書き換える。差分で removed の `expect` を数え、消した理由を報告する。
- 保存設定を注入するE2Eは、設定が受理されたこと(`expectSavedMousePreferencesAccepted` 等)も確かめる。
- 画像は `test-results/` に作業名を含まない名前で保存し、パスを報告する。
- UIの文言は日本語、識別子は英語、コメントは「なぜ」だけを少なく書く。
- 完了時は、変更ファイル、公開APIの変更、変えた挙動、設計にない判断、実行した検査コマンドと通過件数、未解決事項を短く報告する。主担当の修正依頼も同じセッションで扱う。
- Windowsでは、Vitestが `Cannot read properties of undefined (reading 'config')` で全件失敗したら、作業ディレクトリのドライブ文字が小文字の `c:` でないか確かめ、`C:` から流し直す。

## CF1: 競合の表示と解消

**目的:** 開始割当・操作中の取消・補助割当の子モーダルと削除の確認で、競合を競合先の割当ごとの1行で示し、候補と競合する割当を確定ボタン1つで外せるようにする。

**担当:** `src/ui/MouseBindingsPage.tsx`、新しい `src/ui/mouseBindingConflicts.ts`(競合の計画の純粋な関数)、`src/ui/AssignmentTable.tsx`(セルの競合の印)、`src/composition/styles.css`、`tests/e2e/mouse-settings.spec.ts`、`tests/e2e/mouse-integration.spec.ts`。

### 今の形と問題

`inspectMouseBindings` は、場所・入力・ホイールの成分・修飾状態(16通りと押しているほかのキー)ごとに競合を1件返す。開始割当の競合はキーの組まで同じ割当どうしでしか起きない(U132)が、その組に修飾キーを足した状態でも同じ割当が選ばれるので、1つの競合先が「8通り×場所の数」の件数になる。今の `renderPointerConflicts`・`renderGestureConflicts` はこれを1件ずつ「{場所}で{修飾キー} を押したとき（{入力}のとき）に競合があります」と並べ、その下に競合先ごとのチェックボックスを置く。候補をそのまま確定するには競合先をすべてチェックするしかないので、チェックボックスは選ぶ余地のない手間になっている。チェックの後で陰から現れた競合(下の連鎖)は一覧に出ず、確定ボタンが説明なしに無効のままになる。

主担当が一時スクリプトで確かめた例(既定の割当に対して):

- ピアノロールの空白に「パン（時間と音高）」のCtrl+左ドラッグを足すと、矩形選択のCtrl+左ドラッグとピアノロールの空白で競合し、`conflicts` は8件。ノート本体では競合しない(既定のノート移動は修飾キーなし)。
- ピアノロールの空白に Ctrl+右ダブルクリック のコマンドを足すと、メニューの右クリック(修飾キーなし、包含でCtrlでも働く)とクリック・ダブルクリックの競合になり8件。
- 既定に「中クリック → ノート入力」「Shift+中クリック → 元に戻す」(どちらもピアノロールの空白)を足した設定は競合がない。ここに「Shift+中ダブルクリック → スナップ切替」を足すと、まず元に戻すと競合する(8件)。元に戻すからピアノロールの空白を外すと、今度はノート入力の中クリックがShiftでも働いて競合する(8件)。ノート入力の中クリックも外すと競合がなくなる。既定に「元に戻す」の割当はない。

### 純粋な関数(`src/ui/mouseBindingConflicts.ts`)

`MouseBindingsPage.tsx` の `PointerEntry`・`GestureEntry` の型と `withoutPointerContexts`・`withoutGestureScopes` をこのファイルへ移して、ページはそれをimportする。表示の文言はここで作らず、構造だけを返す。目安:

```ts
type PointerConflict = Extract<MouseBindingConflict, { kind: 'start' | 'click-double-click' }>;
type GestureConflict = Extract<MouseBindingConflict, { kind: 'gesture' }>;

type ConflictReason =
  | Readonly<{ kind: 'same-input' }>
  | Readonly<{ kind: 'diagonal-wheel' }>
  | Readonly<{
      kind: 'click-double-click';
      button: 'left' | 'middle' | 'right';
      modifiers: PointerModifiers; // 重なる状態のうち押しているキーが最も少ないもの
      clickAction: PointerAction; // クリックの側の割当の操作
    }>;

type PointerOpponent = Readonly<{
  sourceIndex: number;
  binding: PointerBinding; // 外す前の割当
  contexts: readonly PointerContext[]; // 外す場所。PointerContextの定義順
  reason: ConflictReason;
}>;

type PointerConflictPlan = Readonly<{
  opponents: readonly PointerOpponent[]; // 見つけた順(下の繰り返しの回、同じ回の中はsourceIndexの昇順)
  candidateContexts: readonly PointerContext[]; // 候補が競合した場所(全回の和)
  entries: readonly PointerEntry[]; // 競合先から場所を外した後。場所がなくなった割当は除く。候補を含む
  exposedConflicts: readonly PointerConflict[]; // entries で残る、候補と関わらない競合。添字は entries の位置
}>;

function planPointerConflicts(
  entries: readonly PointerEntry[], // 既存(編集では元を除く)と、sourceIndex が null の候補1つ
  gestureModifiers: readonly GestureModifierBinding[],
): PointerConflictPlan;

type PointerConflictGroup = Readonly<{
  sourceIndices: readonly number[]; // 関わる既存の割当。昇順
  contexts: readonly PointerContext[];
  reason: ConflictReason;
}>;
function groupPointerConflicts(
  entries: readonly PointerEntry[],
  conflicts: readonly PointerConflict[],
): readonly PointerConflictGroup[];
```

`planPointerConflicts` の手順:

1. 外す場所の表 `removed: Map<sourceIndex, Set<PointerContext>>` を空で始める。
2. `entries` から `removed` の場所を外し(場所がなくなった割当は除く)、`inspectMouseBindings` で調べる。候補(sourceIndex が null)の添字を含む開始割当の競合(`start`・`click-double-click`)を集める。
3. なければ終える。あれば、各競合で次の割当を競合先とし、その割当の `removed` に競合の場所を足す。`start` では、操作が候補と異なる割当(操作は `normalizePointerBindings` で正規化した `action` のJSONで比べる)。`click-double-click` では、トリガーの種類(クリックかダブルクリックか)が候補と異なる割当。候補と同じ操作・同じ側の割当は外さない。
4. 新しく足した場所がなければ終える(競合が残れば、確定ボタンは下の最終の検査で無効になる)。あれば2へ戻る。回数の上限は、全割当の場所の数の和に1を足したものとする。
5. 理由: `start` でトリガーがホイールのとき、競合先と候補の `source` が異なれば `diagonal-wheel`、それ以外は `same-input`。`click-double-click` では、その競合先について集めた競合のうち押しているキー(4修飾キーの真の数と `keys` の数)が最も少ない状態の `modifiers` と、競合の `button`、クリックの側(候補がクリックなら候補、そうでなければ競合先)の操作を持つ。1つの競合先に種類の違う競合が混じれば `click-double-click` を優先する。
6. 最後の `entries` を調べ、候補の添字を含まない開始割当の競合を `exposedConflicts` として返す。

`groupPointerConflicts` は、競合を「種類と、関わる割当の sourceIndex の集合」でまとめ、場所を足し合わせる(sourceIndex が null の候補は集合に入れない)。理由は上と同じ規則で、`click-double-click` のクリックの側は、関わる割当のうちクリックの最初のものとする。`start` のホイールで関わる割当の `source` が異なれば `diagonal-wheel`。

補助割当は、目安として次の形とする。

```ts
type GestureOpponent = Readonly<{
  sourceIndex: number;
  binding: GestureModifierBinding;
  scopes: readonly GestureModifierScope[];
}>;
type GestureConflictPlan = Readonly<{
  opponents: readonly GestureOpponent[];
  candidateScopes: readonly GestureModifierScope[];
  entries: readonly GestureEntry[];
  pointerConflicts: readonly PointerConflict[]; // 最後の補助割当で開始割当どうしに生じる競合。添字は開始割当の配列の位置
}>;
function planGestureConflicts(
  bindings: readonly PointerBinding[],
  entries: readonly GestureEntry[],
): GestureConflictPlan;
function groupGestureConflicts(
  entries: readonly GestureEntry[],
  conflicts: readonly GestureConflict[],
): readonly Readonly<{ sourceIndices: readonly number[]; scopes: readonly GestureModifierScope[] }>[];
```

補助割当の競合先は、候補の添字を含む `gesture` の競合で、効果が候補と異なる割当とし、その scope を外す。手順は開始割当と同じ繰り返しでよい(キーの組まで同じ割当だけが競合するので、普通は1回で終わる)。

これらの関数は `inspectMouseBindings` を呼ぶので、ページでは候補・操作・設定が変わったときだけ計算する(`useMemo` 等)。

### 子モーダルの競合の欄(開始割当・操作中の取消)

`renderPointerConflicts`・`pointerConflictDescription` と、候補用の `pointerCandidateRemovalChoices` をやめる。`planPointerConflicts(candidateEntries, mouse.gestureModifiers)` の結果から、場所の表の下(今の競合の欄の位置)に次を描く。競合先も既存の割当どうしの競合もなければ、欄を出さない。

```
<section class="mouse-binding-conflicts" aria-label="割当の競合">
  <h3 class="mouse-binding-subsection-title">競合</h3>
  (競合先があるとき)
  <p role="status">次の割当と競合します。</p>
  <ul class="mouse-binding-conflict-list">
    <li class="mouse-binding-conflict"> 操作名 | 入力 | 場所 | 結果 / 理由 </li> ...
  </ul>
  <p>{案内}</p>
  (既存の割当どうしの競合があるとき)
  <p role="status">{既存どうしの導入}</p>
  <ul class="mouse-binding-conflict-list">
    <li class="mouse-binding-conflict"> 割当の組 | 場所 / 理由 </li> ...
  </ul>
  <ConflictChoices ... />
</section>
```

| 部分 | 文言 |
| --- | --- |
| 見出し | 競合 |
| 競合先の導入 | 次の割当と競合します。 |
| 競合先の行 | `pointerActionLabel`、`pointerInputLabel`、外す場所の `contextLabel` を「、」でつないだもの、の3つを別の要素に置く。外す場所が割当のすべての場所なら結果に「（割当を削除）」を置く。さらに、最終の `entries`(候補を含む)にその割当と同じ `actionGroupKey` の割当が残らないなら、代わりに「（この操作の割当がなくなります）」を置く |
| 理由(クリックとダブルクリック) | `{キー}+{ボタン}クリックで「{クリックの側の操作名}」が働くので、ダブルクリックと併用できません。`。キーの部分は `modifierLabel` で作り、「なし」のときは「キー+」を書かない。ボタンは `BUTTONS` の表記(左・中・右)。例:「Ctrl+右クリックで「メニュー」が働くので、ダブルクリックと併用できません。」 |
| 理由(ホイール) | 斜めに回すと両方が働きます。 |
| 理由(同じ入力) | 書かない |
| 案内(開始割当) | 競合先を残すには、入力を変えるか、表で色を付けた場所を外してください。 |
| 案内(操作中の取消) | 競合先を残すには、入力を変えてください。 |
| 既存どうしの導入(追加) | この追加で、次の割当どうしが競合します。外す割当を選んでください。 |
| 既存どうしの導入(編集) | この変更で、次の割当どうしが競合します。外す割当を選んでください。 |
| 既存どうしの行 | 関わる割当を `pointerRowLabel`(「操作名の入力」)で「と、」でつなぎ、場所を「、」でつないで別の要素に置く。理由は上と同じ規則で、その組の下に置く |
| 既存どうしの選択肢 | 今の `pointerRemovalChoices` の「…から…を外す」「…を削除する」をそのまま使う。最終の `entries` と `exposedConflicts` から作る |

- 競合先の行は、操作名・入力・場所の列が行をまたいで揃うように置く(subgrid等)。理由は場所の列の下に小さく置く。行を枠で囲まない。560px以下の窓では1列に積んでよい。
- 導入の「次の割当と競合します。」と「既存どうしの導入」は `--color-warning` の文字にする。ほかは通常の色、理由と案内は `mouse-setting-description` の大きさと色。
- `.mouse-binding-conflicts` の `max-height`・`overflow` を外す。子モーダル自体がスクロールするので入れ子のスクロールを作らない。`.mouse-binding-conflict` の枠と余白もやめる。
- 既存どうしの選択肢のチェックは今の `selectedRemovals` を使う。最終の候補は、`plan.entries` に選んだ選択肢の場所の外しを当てたものとする。

### 確定ボタン

- 名前: `plan.opponents` が1つ以上なら「競合先を外して追加」「競合先を外して変更」、なければ「追加」「変更」。
- 無効の条件: 今の条件の `remainingPointerInspection` を、最終の候補(上)の `inspectMouseBindings` に置き換える。競合・許可されない割当が残れば無効。
- 確定: 最終の候補から今と同じ方法でパッチを作る(編集では元の位置に候補を置き、ほかは sourceIndex ごとに最終の割当を置く。場所のなくなった割当は除く)。noopの扱い、フォーカスの戻し先は変えない。

### 場所・scopeの表のセル

- `AssignmentTableRow.states` の要素に省略可能な `conflict?: boolean` を足す。`AssignmentStateCell` は真なら `td` に `data-conflict="true"` を付ける。狭い窓の名前付きチェックボックスの `label` にも同じ属性を付ける。
- `pointerSelectionTable` の変更後の行で、`plan.candidateContexts` に含まれる場所を `conflict: true` にする。元の行には付けない。補助割当の `gestureSelectionTable` も `candidateScopes` で同じにする。
- 見た目: 背景を `--color-warning` を薄く混ぜた色、枠を `--color-warning` にする(例: `background: color-mix(in oklab, var(--color-warning) 22%, transparent); box-shadow: inset 0 0 0 2px var(--color-warning);`)。押せるセルの枠・焦点の輪・●と見分けられ、ダーク・ライトの両方で読めることを画像で確かめる。狭い窓の `label` は文字か枠を `--color-warning` にする。
- アクセシブル名は変えない(場所の名前のまま)。

### 補助割当の子モーダル

`renderGestureConflicts`・`gestureConflictDescription` と候補用の `gestureCandidateRemovalChoices` をやめ、`planGestureConflicts(mouse.bindings, gestureCandidateEntries)` で開始割当と同じ形にする。違いは次のとおり。

- `aria-label` は「補助割当の競合」のまま。
- 競合先の行は `gestureEffectLabel`、`modifierLabel`(キー)、外す scope の `scopeLabel`。結果は「（割当を削除）」、同じ `effectKey` の補助割当が残らないときは「（この効果の割当がなくなります）」。理由はない。
- 案内: 競合先を残すには、キーを変えるか、表で色を付けた操作を外してください。
- 確定ボタンは「競合先を外して追加」「競合先を外して変更」/「追加」「変更」。
- `pointerConflicts` があれば、競合先の下に `<p role="status">この補助割当で、次の開始割当どうしが競合します。キーか機能する操作を変えてください。</p>` と、`groupPointerConflicts` でまとめた行(開始割当の既存どうしの行と同じ形)を出す。選択肢は置かず、確定ボタンは無効にする。今はこの場合に説明なく無効になっている。

### 削除の確認

ダイアログの名前「削除の競合」と見出し「削除による競合」は変えない。導入を「この割当を削除すると、次の割当どうしが競合します。外す割当を選んでください。」にし、修飾状態ごとの行を、開始割当は `groupPointerConflicts`、補助割当は `groupGestureConflicts` でまとめた行(上の既存どうしの行と同じ形)に置き換える。チェックボックスと「削除」の無効の条件は今のまま。

### 消すもの

`pointerConflictDescription`・`gestureConflictDescription`・`renderPointerConflicts`・`renderGestureConflicts` の今の中身、候補用の `pointerCandidateRemovalChoices`・`gestureCandidateRemovalChoices`、使われなくなった型と関数。「…に競合があります」「を押したとき」の文言は残らない。

### テスト(`tests/e2e/mouse-settings.spec.ts`・`tests/e2e/mouse-integration.spec.ts`)

既存の試験の書き換え。どれも、修飾状態の文言や件数の代わりに、競合先の行の操作名・入力・場所と、確定ボタンの名前で確かめる。保存内容の確かめは今のまま残す。

- `previews conflicts and applies selected removals with a pointer candidate`: 競合の行が1つで「矩形選択」「Ctrl+左ドラッグ」「ピアノロールの空白」「（割当を削除）」を含むこと(矩形選択にはほかの割当が残る)、変更後の行のピアノロールの空白のセルが `data-conflict="true"` であること、競合の欄に「を押したとき」がないこと、「追加」という名前のボタンがなく「競合先を外して追加」が有効であることを確かめる。キャンセルで保存が変わらないこと、もう一度開いて「競合先を外して追加」で今と同じ保存内容になることは今のまま。
- `removes every conflicting location from the selected existing assignment`: チェックの代わりに、行「ノート入力」「左クリック」「鍵盤」を確かめて「競合先を外して追加」を押す。保存の確かめは今のまま。
- `resolves partial place conflicts and rejects edits with no places`: 1つ目は行「パン（時間と音高）」「中ドラッグ」「ピアノロールの空白、ノート本体、ノートの左端」で、結果の「（割当を削除）」「（この操作の割当がなくなります）」がどちらもないこと。2つ目は行「パン（時間と音高）」「中ドラッグ」「ノートの右端」に「（この操作の割当がなくなります）」があること(既定でパン（時間と音高）の割当はこの中ドラッグだけ)。どちらも「競合先を外して変更」で確定する。場所なしで確定できない確かめは今のまま。
- `resolves a helper conflict by removing only the candidate scope`: 行「一時スナップ: OFF」「Alt」「ノートの入力」を確かめて「競合先を外して追加」を押す。
- `deletes an existing helper row when every conflicting scope is selected`: 行「一時スナップ: OFF」「Alt」「ノートの入力、ノートの移動、ノートのリサイズ」に「（この効果の割当がなくなります）」があることを確かめて「競合先を外して追加」を押す(既定で一時スナップ: OFFの補助割当はこの1つだけ)。保存の確かめは今のまま。
- `shows conflicts exposed by removing a place during editing`: 競合の行(`.mouse-binding-conflict`)が1つで、「ノート入力の中クリック」「スナップ切替のShift+中ダブルクリック」「ピアノロールの空白」と、理由「Shift+中クリックで「ノート入力」が働くので、ダブルクリックと併用できません。」を含むこと。選択肢のラベル、「変更」の無効・有効、キャンセルでの無変更は今のまま。確定ボタンの名前が「変更」のままであること(競合先がないため)も確かめる。
- `confirms a deletion that exposes a pointer conflict`: 競合の行が1つで、上と同じ2つの割当・場所・理由を含むこと。ほかは今のまま。
- `mouse-integration.spec.ts` の `edits selection onto the keyboard after resolving its click conflict`: 1回目は行「ノート入力」「左クリック」「鍵盤」と「競合先を外して変更」が有効なことを確かめてキャンセル、2回目は「競合先を外して変更」で確定する。以降は今のまま。

新しい試験:

- **陰から現れる競合先と結果の表記:** 既定に「中クリック → ノート入力」「Shift+中クリック → 元に戻す」(ピアノロールの空白)を足した設定を注入し、受理を確かめる。「操作を追加」で「元に戻す」以外のコマンド(例: スナップ切替)、入力の種類「ダブルクリック」、Shiftを押しながら中ボタン、場所「ピアノロールの空白」を入れる。競合の行が2つで、1行目が「元に戻す」「Shift+中クリック」「ピアノロールの空白」「（この操作の割当がなくなります）」と理由「Shift+中クリックで「元に戻す」が働くので、ダブルクリックと併用できません。」、2行目が「ノート入力」「中クリック」「ピアノロールの空白」「（割当を削除）」と理由「Shift+中クリックで「ノート入力」が働くので、ダブルクリックと併用できません。」であること。「競合先を外して追加」で確定し、保存に候補があり、元に戻すと中クリックのノート入力がなく、左クリックのノート入力が残り、受理され `inspectMouseBindings` の競合がないことを確かめる。
- **自分の場所を外して競合先を残す:** 「操作を追加」で「パン（時間と音高）」、Ctrlを押しながら左ボタン(入力の種類はドラッグ)、場所「ピアノロールの空白」「ノート本体」。ピアノロールの空白のセルだけが `data-conflict="true"` で、ノート本体のセルにはないこと、案内の文があること。ピアノロールの空白を外すと競合の欄が消え、確定ボタンが「追加」になること。確定し、保存のCtrl+左ドラッグのパンがノート本体だけで、矩形選択のCtrl+左ドラッグがピアノロールの空白に残ることを確かめる。

画像: 1280pxと480pxの幅で、上の2つの新しい試験の競合の欄が出ている状態の子モーダル、ダーク・ライトの両テーマで1枚ずつ、削除の確認を1280pxで1枚、補助割当の競合を1280pxで1枚保存する。セルの色と行の揃い、狭い窓での折り返し、横スクロールのないことを確かめる。

検査: `npm run typecheck`、`npm run lint`、`npm run test:appearance`、`npx playwright test tests/e2e/mouse-settings.spec.ts tests/e2e/mouse-integration.spec.ts tests/e2e/mouse-input.spec.ts tests/e2e/mouse-keys.spec.ts --workers=1`。
