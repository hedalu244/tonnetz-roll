# 子モーダルの入力欄の改修のタスク

2026-11-11の利用者のフィードバックによる、「マウス操作」の割当の子モーダルの改修。入力の種類を選択肢で選び、入力欄では実際のマウスとキーの操作でボタンとキーだけを入れ、入れた値を欄の中に書く。正本は [design.md 第8.7節](design.md#section-8-7) の「入力の種類と入力欄」「場所・scopeの欄」「割当ページ」。経緯と未合意の判断は [plan.md 第10.2節](plan.md#section-10-2) とU140〜U144。利用者の方針により、合意を待たずに実装し、利用者が実装を見てフィードバックする。

## 設計の要点

- **入力欄:** テキストの入力欄と同じ1行の大きさの枠。ボタンを使う種類ではボタンを押した時点でボタンとキーを取り、ホイールの種類ではホイールを回した時点でキーだけを取る。キーの押下だけでは欄を変えない(2026-11-12の利用者の指示、MC3。MC1では欄にフォーカスがあるときのキーの押下でキーの部分だけを置き換えていた)。枠の中に「Shift+左ボタン」「Ctrl+ホイール」と書く。断る通知はない。
- **除くもの:** ボタンのselect、キーの欄(表記と「外す」)、取得の大きな領域、「この操作には使えない入力です」、入力の種類の推し量り(クリック・ダブルクリック・ドラッグの判定、ホイールの向きの判定)。
- **入力の種類:** ラジオボタン1群。ホイールの向きとズームのドラッグの向きを含める。1択なら出さない。
- **配置と名前:** 操作・入力の種類・入力・完全一致を項目名と部品の2列にそろえる。場所の欄の見出しを「機能する場所」「機能する操作」にし、「編集面」の表を「ピアノロール・鍵盤・トネッツ図」にする。
- **変えないもの:** 解決規則、保存形式、既定値、許可の規則、一覧の表の構成、場所・scopeの表の部品と狭い窓の表示、競合・重複・統合の規則、確定の規則。

## 進め方と状態

コードとテストはタスクごとに新しいLunaセッションへ依頼する。主担当は設計、memosの更新、依頼、差分のレビュー、検査、承認した単位のコミットを担当し、製品コードとテストを直接書かない。修正はそのタスクのLunaに戻す。MC1→MC2→MC3→MC4の順に、前のタスクのレビュー・修正・コミットを終えてから次を始める。MC3・MC4は2026-11-12の利用者のフィードバックで足した。

| ID | タスク | 状態 | レビュー・検査・コミット |
| --- | --- | --- | --- |
| MC1 | 入力欄 | 完了 | 新しいLunaセッション。同じセッションで1回修正した。追加でボタンがない間も場所を選べるよう、場所の候補の計算だけ仮の左ボタンを使う判断を受け入れた(ボタンは許可の規則に現れない)。レビューで、入力欄のCSSが共有のselectの規則と同じ宣言を重ねていたのを共有の一覧だけにし、キーがないことを表示の「なし」との比較で判定していたのを状態で判定する形に、補助割当の追加でキーが空のとき変更後の行の見出しが「なし」だったのを空にし、2つのE2Eに重複していた欄の操作のヘルパーを `tests/e2e/mouse-preferences.ts` にまとめた。消えた `expect` 28件は、なくなった欄(ボタンのselect、キーの欄と「外す」、拒否の表示、ホイールの向きの推し量り)を確かめていたもので、同じ手順の新しい欄の確認へ置き換えたことを差分で確かめた。主担当の検査はcheck(契約1102件・性質50件・build)、mouse-settings・mouse-integration・mouse-input・mouse-keysのE2E 87件が通過 |
| MC2 | 入力の種類・配置・名前 | 完了 | 新しいLunaセッション。同じセッションで1回修正した。`SettingRow` を `src/ui/MouseSettingRow.tsx` へ移して編集動作のページと子モーダルで共有する判断と、入力欄の高さを入力の種類のselectとの比較から既知の31pxとの比較に変える判断を受け入れた(比べていたselectがなくなった)。ラジオボタンの群は場所の表の狭い窓の部品と同じクラスを使うので、選択肢の一覧の試験がクラス名で取っていたのを「入力の種類」の群に絞る形へ直した。消えた `expect` 26件は、なくなったselect(入力の種類・ホイールの向き・ドラッグの向き)、「入力の種類: ボタンを押す」、ホイール縦・横の説明、ノート移動の入力の種類へのTabを確かめていたもので、ラジオボタンの選択・一覧・説明の有無・1択の非表示の確認へ置き換えたことを差分で確かめた。主担当の検査はcheck(契約1102件・性質50件・build)、mouse-settings・mouse-integration・mouse-input・mouse-keys・settingsのE2E 120件が通過 |
| MC3 | キーの押下で入力欄を変えない | 完了 | 新しいLunaセッション。修正なし。製品コードの差分は `onKeyDown` の1行だけであることを確かめた。指示の3か所のほか、ボタンを入れた後にCtrl+Rを押していた `uses Tab and Ctrl+R to capture a key and finish an assignment` も、キーを押しながらボタンを押す手順に置き換えた(同じ「Ctrl+R+左ボタン」を確かめる)。消えた `expect` 3件は、キーの押下で欄が変わることを確かめていたもので、同じ位置で欄と変更後の行が変わらないことの確かめへ置き換えた。主担当の検査はcheck(契約1102件・性質50件・build)、mouse-settings・mouse-integration・mouse-input・mouse-keysのE2E 88件が通過 |
| MC4 | 子モーダルでEscを入れる | 完了 | 新しいLunaセッション。同じセッションで1回修正した。製品コードの差分が子モーダルのEscの抑止と `onKeyDown` の早期の戻りだけであることを確かめた。レビューで、新しい試験がEscを含む割当を保存した後の読込での受理を確かめていなかったのを、再読込して受理と両方の割当の残存を確かめる形にした。消えた `expect` はない。主担当の検査はcheck(契約1102件・性質50件・build)、mouse-settings・mouse-integration・mouse-input・mouse-keys・settingsのE2E 123件中122件が通過。落ちた `mouse-keys.spec.ts` の `keeps the default Space shortcut on keydown when no mouse binding uses it` は、ループなしの1ノートの再生が自然終端で止まるのを待つ前の確かめが間に合わない試験で、単独の15回でも2回落ちた。変更の経路(子モーダル)を通らないので、この作業とは無関係と判断した |

## 共通の依頼条件

- `AGENTS.md` と [tests/README.md](../tests/README.md) に従う。担当する1タスクだけを実装し、範囲外の機能、将来用の空実装、使わない抽象を足さない。ファイル編集ツールで編集する。
- `memos/` は編集も復元もしない。作業ツリーにある他者の変更を自分の変更として戻さない。ステージ、コミット、push、ブランチ操作をしない。
- 検査を通すためにテストを弱めない。`any`、`@ts-ignore`、`eslint-disable`、`.skip` を使わない。古い仕様を確かめていたテストは、新しい仕様の同じ強さの検証へ書き換え、削るなら理由を報告する。
- 過去のレビューで繰り返し見つかった次の点を避ける。
  - 既存の表示用ヘルパー(キーの表記の `modifierLabel`・`displayBindingKey`、ボタン・ホイールの表記の表、入力の表記の `pointerInputLabel`)と同じ処理を新しく書く。
  - 同じ検証規則を二重に書く。許可は `isAllowedPointerBinding`・`isAllowedGestureModifierBinding`、キーの正規化は `normalizeBindingKey` だけを使う。
  - テストのためだけに内部関数をモジュールの公開入口へ足す。
  - UIの手順を書き換えるときに、名前で選んでいた行・ボタン・チェックボックスを全選択のループや正規表現・`.last()` へ変える、保存を待つpollを消す、キーボードだけの経路を `focus()` や回数の決まらないTabのループで飛ばす。
  - 表示を待たずにキーを押す、保存の完了を待たずに読み取るE2E。
  - 指示にない文言の変更。描画に使わない値をReactのstateに持つ(押しているキーの追跡はrefで持つ)。`document`・`window` へのキーのリスナー(キーの追跡は子モーダルの要素に付ける。窓の `blur` だけは `window` でよい)。
  - テストの期待値を、指示にない形で書き換える。差分で removed の `expect` を数え、消した理由を報告する。
- 保存設定を注入するE2Eは、設定が受理されたこと(`expectSavedMousePreferencesAccepted` 等)も確かめる。
- 画像は `test-results/` に作業名を含まない名前で保存し、パスを報告する。
- UIの文言は日本語、識別子は英語、コメントは「なぜ」だけを少なく書く。
- 完了時は、変更ファイル、公開APIの変更、変えた挙動、設計にない判断、実行した検査コマンドと通過件数、未解決事項を短く報告する。主担当の修正依頼も同じセッションで扱う。
- Windowsでは、Vitestが `Cannot read properties of undefined (reading 'config')` で全件失敗したら、作業ディレクトリのドライブ文字が小文字の `c:` でないか確かめ、`C:` から流し直す。

## MC1: 入力欄

**目的:** 開始割当・操作中の取消・補助割当の子モーダルで、取得の領域とキーの欄とボタンのselectを、値を中に書く1つの入力欄に置き換える。入力の種類・ホイールの向き・ドラッグの向きのselectは今のまま残し、MC2でラジオボタンにする。

**担当:** `src/ui/MouseBindingsPage.tsx`(入力欄の部品は `src/ui/MouseBindingInputField.tsx` に分けてよい)、`src/composition/styles.css`、ドラッグ閾値の配線を外すための `src/ui/MouseSettingsDialog.tsx`・`src/ui/App.tsx`・`src/composition/main.tsx`、`tests/e2e/mouse-settings.spec.ts`・`tests/e2e/mouse-integration.spec.ts`。

**入力欄の部品:** 今の `MouseBindingInputCapture` と `BindingKeyField` を置き換える。目安のprops:

```ts
type BindingInputFieldProps = Readonly<{
  label: '入力' | 'キー';
  accepts: 'button' | 'wheel' | 'key';
  value: string | null; // 欄に書く値。null は空
  placeholder: string; // 空のときに枠の中に薄く書く
  description: string; // 欄の下の1行
  onButton?: (button: 'left' | 'middle' | 'right', chord: CapturedChord) => void;
  onKeys: (chord: CapturedChord) => void;
}>;
```

- 見た目は、子モーダルのselectと同じ高さの1行の枠で、テキストの入力欄に見えるようにする(入力欄の背景と枠、左寄せの文字、焦点の輪)。幅は子モーダルのselectと同じにする。破線の大きな面、中央寄せ、ボタンに見える見た目にしない。空のときは `placeholder` を説明文と同じ薄い色で枠の中に書く。
- フォーカスできる要素(`tabIndex=0`)とし、`role="group"`、アクセシブル名は `label`(見える項目名と結ぶ)、説明は `aria-describedby` で `description` と結ぶ。値の更新は読み上げられるようにする(中の `output` 等)。
- `accepts: 'button'`: 欄の上で左・中・右ボタンを押した時点(pointerdown、`pointerType` がmouse)で `onButton` を呼び、欄にフォーカスを移す。ほかのボタンは何もしない。離す・動かす・2回目を待たない。ドラッグ閾値・click・auxclickの回数・pointer captureを使わない。
- `accepts: 'wheel'`: 欄の上のホイールで `onKeys` を呼ぶ。回した向きは見ない。ボタンの押下は欄にフォーカスを移すだけ。
- `accepts: 'key'`: マウスの操作では値を変えない(押下は欄にフォーカスを移すだけ)。
- 欄にフォーカスがあるときのkeydownは、Tab・Shift+Tab・Escを除いて既定動作を抑止し、`onKeys` を呼ぶ。ただし `accepts: 'button'` で `value` が `null` のときは呼ばない。修飾キーのkeydownも呼ぶ(Ctrlだけを押したら「Ctrl」)。正規化できないキーは無視する。keyupでは値を変えない。
- `chord` の修飾キーはそのイベントの `ctrlKey` 等から取る。修飾キーでないキーは、欄の部品が属する子モーダル(`closest('dialog')`)のkeydown・keyupをcaptureで聞いて `code` ごとに追跡し、押しているもののうち最後に押した1つを使う。フォーカスの位置によらない。子モーダルのほかの要素のkeydownの既定動作は抑止しない。窓の `blur` と部品の取り外しで追跡を消す。欄の `blur` では消さない。
- 欄の上では、`contextmenu`、中ボタンの `mousedown`・`auxclick` の既定動作と、`wheel` の既定動作(passiveでないリスナー)を常に抑止する。
- 断る状態(`rejected`、`aria-invalid`、「この操作には使えない入力です」)を持たない。

**開始割当・操作中の取消のフォーム:**

- 状態のボタンを `'left' | 'middle' | 'right' | null` にする。追加は `null` から始め、編集は元のボタン(元がホイールなら `null`)から始める。`openCandidate` の既定の `'left'` をやめる。
- ボタンを使う種類(クリック・ダブルクリック・ドラッグ・操作中の取消)でボタンが `null` のとき、`pointerTrigger` と候補は `null` とし、「追加」「変更」を無効にする。ホイールの種類はボタンによらず候補を作る。
- 入力の種類のselectを変えても、ボタンとキーは保つ。`availableButtons` と、ボタンを許される最初の値へ戻す処理を消す。ボタンは許可の規則に現れないためで、確定ボタンの `isAllowedPointerBinding` の確認は残す。
- `pointerCaptureAllowed`・`capturePointerInput` の推し量りと拒否を消す。`onButton` はボタンとキー、`onKeys` はキーだけを候補に入れる。
- 入力欄の値: ボタンを使う種類は、キーがあれば「キー+」に続けて「左ボタン」「中ボタン」「右ボタン」。ボタンが `null` なら値も `null`。ホイールは「Ctrl+ホイール」、キーがなければ「ホイール」。キーの部分は一覧と同じ表記の関数で作る(「なし」を出さない)。
- 欄の位置は、入力の種類・ホイールの向き・ドラッグの向きの後、完全一致の前とする。ボタンのselectと、キーの欄を消す。
- 説明はdesign.mdの表の文言をそのまま使う。

| 種類 | `accepts` | `placeholder` | 説明 |
| --- | --- | --- | --- |
| クリック | button | ここでボタンを押してください | クリックに使うボタンを、ここで押してください。そのとき押しているキーも組み合わせます。 |
| ダブルクリック | button | 同上 | ダブルクリックに使うボタンを、ここで押してください。そのとき押しているキーも組み合わせます。 |
| ドラッグ | button | 同上 | ドラッグに使うボタンを、ここで押してください。そのとき押しているキーも組み合わせます。 |
| 操作中の取消 | button | 同上 | 操作中に押すボタンを、ここで押してください。そのとき押しているキーも組み合わせます。 |
| ホイール | wheel | (空にならない) | ここでホイールを回してください。そのとき押しているキーを組み合わせます。 |
| 補助割当 | key | ここでキーを押してください | 使うキーを、ここで押してください。同時に押したキーをまとめて使います。 |

- 操作中の取消の元と変更後の文字の行(`mouse-binding-original`、`mouse-binding-candidate-row`)は残す。変更後の行はボタンが `null` のとき今の「入力を選んでください」の代わりに何も書かないか行ごと出さない。
- 子モーダルを開いたときのフォーカスは、操作(効果)のselectがあればそれ、なければ入力欄とする(入力の種類のselectより入力欄を先にする)。

**補助割当のフォーム:** `accepts: 'key'`、項目名「キー」の入力欄にし、`BindingKeyField` を消す。値は「Alt」「Ctrl+R」、キーがなければ `null`。`onKeys` でキーを置き換える。キーの許可の確かめ(`captureGestureKey` の `allowed`)は拒否に使わず、確定ボタンの確認に残す。

**ドラッグ閾値の配線:** 入力欄はドラッグ閾値を使わなくなるので、`MouseBindingsPage`・`MouseSettingsDialog`・`App` の `dragThresholdPx` のpropsと、`main.tsx` の受け渡しを消す(MK3で足したもの)。編集面の閾値の注入は変えない。

**CSS:** 取得の領域(`mouse-binding-input-capture*`)とキーの欄(`mouse-binding-key-field`)の使わなくなったセレクタを消し、入力欄の規則を足す。ダイアログの文字と余白の規則(本文13px、説明12px)を保つ。

**テスト(`tests/e2e/mouse-settings.spec.ts`):** 入力欄は `editor.getByRole('group', { name: '入力', exact: true })`(補助割当は `'キー'`)で取り、値は `toHaveText` で確かめる。欄でボタンを押す小さなヘルパー(キーを押しながら欄の中央でボタンを押して離す)を1つ作り、各試験で使う。

- ノート移動の左ドラッグの編集: 開いたときに入力欄にフォーカスがあり、値が「左ボタン」。Spaceを押したまま欄で左ボタンを押すと「Space+左ボタン」、変更後の行が「Space+左ドラッグ」、「変更」で保存値の `key` が `Space`(今の試験を新しい手順に)。
- 修飾キーでないキーをフォーカスの位置によらず取ること: 完全一致のチェックボックスにフォーカスを置いたまま、Rを押しながら欄で左ボタンを押すと「R+左ボタン」になり、チェックボックスは変わらない。
- ノート入力の左クリックの編集: 欄でダブルクリックしても値は「左ボタン」、変更後の行は「左クリック」のまま(種類を推し量らない)。入力の種類のselectをダブルクリックにすると、値は「左ボタン」のまま変更後の行が「左ダブルクリック」になる。右ボタンを押すと「右ボタン」になり、ブラウザのメニューの既定動作が抑止される。中ボタンを押すと「中ボタン」になり、`mousedown` の既定動作が抑止される。
- 欄にフォーカスがある編集で、Ctrl+Rを押すと「Ctrl+R+左ボタン」、離しても戻らない。Ctrlだけを押すと「Ctrl+左ボタン」。Tabはフォーカスを次へ移し、Escは子モーダルを閉じて有効値を変えない。
- 操作の行の「追加」(例: ノート入力): 欄が空で枠の中に「ここでボタンを押してください」、場所を選んでも「追加」は無効、重複の案内が出ない。欄にフォーカスがあるままCtrlを押しても空のまま。Ctrlを押しながら左ボタンを押すと「Ctrl+左ボタン」になり「追加」が有効になる。
- ホイール: パン(時間)の追加で入力の種類をホイールにすると、欄は「ホイール」で、場所を選べば「追加」が有効。Ctrlを押しながら欄で横のホイールを回すと「Ctrl+ホイール」になり、ホイールの向きのselectは縦のまま変わらない。欄でボタンを押しても値は変わらない。ホイールの既定動作は抑止される。
- 断らないこと: ノート入力の編集で欄の上でホイールを回しても、値・入力の種類は変わらず、「この操作には使えない入力です」は出ない(今の拒否の試験をこの形に)。
- 補助割当の「効果を追加」で複製を選ぶと、キーの欄が空で「ここでキーを押してください」、「追加」は無効。Rを押すと「R」、欄でクリックしても「R」のまま、Ctrl+Shiftを押すと「Ctrl+Shift」。「キーを外す」のボタンはない。
- 操作中の取消の追加: 欄が空、中ボタンを押すと「中ボタン」、変更後の行が「中ボタンを押す」。
- 説明: クリック・ドラッグ・ホイール・操作中の取消・補助割当で、欄の説明が上の表の文言になること。
- 大きさ: 入力欄の高さが、同じ子モーダルの入力の種類のselectの高さ以下(1pxの誤差まで)であること。ボタンのselect(`getByLabel('ボタン', { exact: true })`)と「キーを外す」がないこと。
- 既存の試験でボタンのselectや `captureKeys` を使っていた手順は、欄でボタン(とキー)を押す手順に置き換え、確かめていた結果(保存値、表の印、競合、重複の案内等)は同じ強さで残す。追加でキーだけを入れていた手順は、キーを押しながらボタンを押す形にする。キーボードだけで追加していた試験(`uses Tab and Ctrl+R ...`)は、ボタンをマウスで入れたうえで、キーの変更・場所・確定をキーボードで行う形にする(ボタンの選択肢をなくしたので、キーボードだけでは追加できない。設計どおり)。`supports keyboard operation setup ...` も同じ考えで、キーボードで行える部分を保つ。
- `tests/e2e/mouse-integration.spec.ts` のボタンのselectと取得の領域を使う手順も同じく置き換える。

**変えないもの:** 入力の種類・ホイールの向き・ドラッグの向きのselect(MC2)、場所・scopeの表、完全一致、競合・重複・統合、一覧、解決規則、既定値、キーマップ、編集面とトラック一覧のキーの追跡。

**検査:** `npm run check`、`npx playwright test tests/e2e/mouse-settings.spec.ts tests/e2e/mouse-integration.spec.ts tests/e2e/mouse-input.spec.ts tests/e2e/mouse-keys.spec.ts --workers=1`。開始割当の編集(値あり)、操作の行の追加(空)、ホイールの追加、補助割当の追加(空とR)の子モーダルの画像を1280pxで保存する。

**主担当のレビュー:** 画像で入力欄の大きさと見え方(ボタンに見えないか、空の表示)を見る。消えた `expect` を数える。

## MC2: 入力の種類・配置・名前

**目的:** 入力の種類・ホイールの向き・ドラッグの向きのselectを1つのラジオボタン群にし、1択なら出さない。子モーダルを項目名と部品の2列にそろえ、場所・scopeの欄に見出しを付け、「編集面」の表の名前を改める。

**担当:** `src/ui/MouseBindingsPage.tsx`(必要なら `src/ui/AssignmentTable.tsx` の見出しの小さな変更)、`src/composition/styles.css`、`tests/e2e/mouse-settings.spec.ts`・`tests/e2e/mouse-integration.spec.ts`。

**入力の種類:**

- 選択肢は、選んだ操作がどこかの場所で許す入力を、次の順と名前で並べる。許すかどうかは今の `availableTriggerKinds`・`availableWheelSources`・`availableDragAxes` と同じく `isAllowedPointerBinding` で場所の和集合から求め、規則を足さない。

| 選択肢 | 入力 |
| --- | --- |
| クリック | `{ kind: 'click' }` |
| ダブルクリック | `{ kind: 'double-click' }` |
| ドラッグ | `{ kind: 'drag' }`(ズーム以外) |
| ドラッグ（横）、ドラッグ（縦） | ズームの `{ kind: 'drag' }` と `inputAxis: 'x' / 'y'` |
| ホイール縦、ホイール横、ホイール縦か横、ホイール縦横 | `{ kind: 'wheel', source: 'y' / 'x' / 'y-or-x' / 'xy' }` |

- 括弧は一覧の表記と同じ全角とする。
- `fieldset`(見える見出し「入力の種類」、アクセシブル名も同じ)の中に `input type="radio"` を横に並べ、狭い窓では折り返す。キーボードは標準のラジオボタンの操作(矢印キー)とする。
- 選択肢が1つの操作(ノート移動、メニュー、操作中の取消等)では、入力の種類の項目を出さない。「入力の種類: ボタンを押す」の文も消す。
- ホイール縦か横・ホイール縦横を選んでいるときだけ、選択肢の下に「縦の回転を使い、縦がなければ横を使います。」「縦と横の回転を両方使い、二軸に動かします。」を説明として1行出す。縦・横では出さない。
- 入力の種類のselect、ホイールの向きのselect、ドラッグの向きのselectを消す。種類・向き・軸を1つの値で持つか、今の3つの状態から導くかは任せるが、同じ選択を2つの状態に重ねて持たない。
- 操作を選び直して今の選択肢がなくなったときは、最初の選択肢へ移す(今の規則)。入力欄のボタンとキーは保つ(MC1)。

**配置:** 子モーダルの操作(追加のときだけ)・入力の種類・入力・完全一致を、編集動作のページと同じ、左に項目名、右に部品と説明の2列にする。今の `.mouse-setting-row`・`.mouse-setting-label`・`.mouse-setting-control`・`.mouse-setting-description` のクラスと規則を使い、子モーダルでは項目名の列を内容に合う幅(目安7em)に狭める。窓が狭いときは編集動作のページと同じ判定で項目名を部品の上に置く。完全一致は左に「完全一致」、右にチェックボックス(アクセシブル名「完全一致」)と説明とする。補助割当は効果(追加のときだけ)とキーを同じ2列にする。操作中の取消の元と変更後の文字の行は、入力欄の下に置く。

**場所・scopeの欄の見出しと表の名前:**

- 子モーダルの場所の表の上に見出し「機能する場所」、補助割当のscopeの表の上に「機能する操作」を置く。見出しの大きさは子モーダルの節の見出しに合わせる(本文より小さくしない)。
- `POINTER_TABLES` の編集面の表の名前を「ピアノロール・鍵盤・トネッツ図」、アクセシブル名を「ピアノロール・鍵盤・トネッツ図の開始割当」にする。一覧と子モーダルの両方に効き、両方の表に出る割当の「（…でも使う）」も同じ名前になる。トラック一覧の表と補助割当の表の名前は変えない。

**テスト(`tests/e2e/mouse-settings.spec.ts`、`tests/e2e/mouse-integration.spec.ts`):**

- 入力の種類のselectを使っていた手順を、`getByRole('radio', { name: 'ダブルクリック', exact: true })` 等の選択に置き換え、確かめていた結果を同じ強さで残す。選択肢の一覧を確かめていた試験は、ラジオボタンの名前の一覧で確かめる。
- 選択肢の既知の値: ノート入力はクリック・ダブルクリック・ドラッグ、パン(時間)はドラッグ・ホイール縦・ホイール横・ホイール縦か横、パン(時間と音高)はドラッグ・ホイール縦横、ズーム(時間)はドラッグ（横）・ドラッグ（縦）・ホイール縦・ホイール横・ホイール縦か横、ベロシティを変更はホイール縦・ホイール横・ホイール縦か横、コマンドはクリック・ダブルクリック。ノート移動・メニュー・操作中の取消では「入力の種類」の項目がないこと。
- ズームのドラッグの向きを変えていた試験は、ドラッグ（縦）のラジオボタンで同じ結果(保存値の `inputAxis`、一覧の「（縦）」)を確かめる。
- ホイールの向きの説明: ホイール縦か横・ホイール縦横で文言が出て、縦・横で出ないこと。
- キーボード: 入力の種類のラジオボタンを矢印キーで切り替えられ、変更後の行の表記が変わること。キーボードの試験の手順はTabの回数を名前で確かめながら保つ。
- 見出し: 開始割当の子モーダルに「機能する場所」、補助割当に「機能する操作」が出ること。一覧と子モーダルの表のアクセシブル名「編集面の開始割当」を「ピアノロール・鍵盤・トネッツ図の開始割当」に置き換え、旧名の表がないこと。
- 2列: 1280pxで、入力の種類・入力・完全一致の部品の左端が揃い、項目名が部品の左にあること。480pxで項目名が部品の上にあり、横スクロールが出ないこと(今の幅の試験を保つ)。

**変えないもの:** 入力欄の規則(MC1)、場所・scopeの表の部品と狭い窓の表示、一覧の構成、競合・重複・統合、解決規則、既定値。

**検査:** `npm run check`、`npx playwright test tests/e2e/mouse-settings.spec.ts tests/e2e/mouse-integration.spec.ts tests/e2e/mouse-input.spec.ts tests/e2e/mouse-keys.spec.ts tests/e2e/settings.spec.ts --workers=1`。開始割当の編集(ノート入力、パン(時間)、ズーム(時間)、ノート移動)、操作を追加、操作中の取消、補助割当の編集の子モーダルの画像を1280pxで、ノート入力の編集と補助割当の編集を480pxでも保存する。割当ページの上部の画像を1280pxで保存する。

**主担当のレビュー:** 画像で、選択肢の並び、1択で項目が消えること、2列の揃い、見出しを見る。

## MC3: キーの押下で入力欄を変えない

**目的:** 開始割当と操作中の取消の子モーダルの入力欄(項目名「入力」)を、キーの押下だけでは変えず、マウスの操作の時点で、そのとき押しているキーと操作したボタンで置き換える形にする。割当が実際に働くのもマウスの操作を起点とするので、入れ方をそれにそろえる(2026-11-12の利用者の指示)。正本は [design.md 第8.7節](design.md#section-8-7) の入力欄の規則。

**担当:** `src/ui/MouseBindingsPage.tsx`、`tests/e2e/mouse-preferences.ts`、`tests/e2e/mouse-settings.spec.ts`、`tests/e2e/mouse-integration.spec.ts`。

**詳細設計:** `BindingInputField` の `onKeyDown` だけを変える。`accepts` が `'button'`・`'wheel'` のときは、今と同じく伝播を止め、Tab・Escape以外の既定動作を抑止するが、`onKeys` を呼ばない。`accepts === 'button' && value === null` の分岐はこれに含まれるので消す。`accepts === 'key'`(補助割当の「キー」)は今のままとする。

| 欄 | 入力の種類 | 欄にフォーカスがあるときのキーの押下 | 欄の上のボタンの押下 | 欄の上のホイール |
| --- | --- | --- | --- | --- |
| 入力 | ボタンを使う種類 | 表記・状態とも変えない(既定動作は抑止) | そのボタンと押しているキーで置き換える(今のまま) | 変えない(今のまま) |
| 入力 | ホイールの種類 | 表記・状態とも変えない(既定動作は抑止) | フォーカスを移すだけ(今のまま) | 押しているキーで置き換える(今のまま) |
| キー | (補助割当) | 押しているキーで置き換える(今のまま) | 変えない(今のまま) | 変えない(今のまま) |

**変えないもの:** 押しているキーの追跡(子モーダルのkeydown・keyupのref、窓の `blur` での消去)、`onPointerDown`・`onWheel`、`BindingInputField` のpropsの名前と形、表記、placeholder、説明の文言、フォーカスの位置、補助割当の「キー」の欄。新しいstate・ref・リスナーを足さない。

**テスト:**

- `tests/e2e/mouse-preferences.ts` の `captureKeys` は補助割当の「キー」の欄だけに使うことになるので、`fieldName` の引数を除いて常に「キー」の欄を取る。呼び出しをすべて合わせる。
- 「入力」の欄にキーを押して値を入れていた手順を、`captureInputButton(page, dialog, button, keys)` でキーを押しながらボタンを押す手順に置き換え、確かめていた結果を保つ。
  - `mouse-integration.spec.ts` の `moves the view and zoom by the edited places with real drag gestures`: `captureKeys(page, editor, ['Shift'], '入力')` を `captureInputButton(page, editor, 'middle', ['Shift'])` にする。保存値が `['shift']` になることとその後の操作の確かめは保つ。
  - `mouse-settings.spec.ts` の `supports keyboard operation setup and returns focus after cancellation`: `captureInputButton(page, candidate, 'middle')` と `captureKeys(page, candidate, ['Alt'], '入力')` を `captureInputButton(page, candidate, 'middle', ['Alt'])` の1つにし、「Alt+中ボタン」を確かめる。続くTabの手順と確かめは保つ。
  - `records button presses without inferring click count and prevents defaults`: 冒頭の、欄にフォーカスがある状態でCtrl+Rを押して「Ctrl+R+左ボタン」、Ctrlを押して「Ctrl+左ボタン」になることを確かめていた部分を、新しい規則の確かめにする。Ctrl+Rを押して離した後も、Ctrlを押している間も、離した後も、欄は「左ボタン」、変更後の行は「左クリック」のままであること。続けてCtrlとRを押しながら欄で左ボタンを押すと「Ctrl+R+左ボタン」、キーなしで左ボタンを押すと「左ボタン」になること。以降は保つ。
- 新しい試験を `mouse-settings.spec.ts` に1つ足す(名前の例: `changes the input field only by mouse input`)。
  - ボタンを使う種類: ノート入力の左クリックの編集を開き、欄にフォーカスがあり「左ボタン」であること。Shiftを押している間と離した後、Space(修飾キーでないキー)を押して離した後に、欄が「左ボタン」、変更後の行が「左クリック」のままであること。Space の keydown の `defaultPrevented` が true であること(ホイールの試験と同じく `document` の捕捉リスナーで1回だけ読む)。Shiftを押しながら欄で中ボタンを押すと「Shift+中ボタン」、変更後の行が「Shift+中クリック」になり、その後Altを押して離しても変わらないこと。
  - ホイールの種類: パン(時間)のShift+ホイール縦か横の編集を開き、欄が「Shift+ホイール」であること。欄にフォーカスを置いてCtrlを押して離しても「Shift+ホイール」、変更後の行が「Shift+ホイール縦か横」のままであること。Ctrlを押しながら欄の上でホイールを回すと「Ctrl+ホイール」、変更後の行が「Ctrl+ホイール縦か横」になること。
  - 欄へのフォーカスは、ボタンを押すと値が変わるので、`focus()` かTabで移す。表示を待ってからキーを押す。
- 補助割当の「キー」の欄がキーの押下で変わることを確かめている既存の試験は変えずに通す。

**検査:** `npm run check`、`npx playwright test tests/e2e/mouse-settings.spec.ts tests/e2e/mouse-integration.spec.ts tests/e2e/mouse-input.spec.ts tests/e2e/mouse-keys.spec.ts --workers=1`。見た目は変わらないので画像は要らない。

**主担当のレビュー:** 消えた `expect` を数え、置き換え先があることを確かめる。`onKeyDown` 以外の製品コードに差分がないことを確かめる。

## MC4: 子モーダルでEscを入れる

**目的:** 割当の追加と編集の子モーダル(開始割当・操作中の取消・補助割当)をEscで閉じない形にし、Escをほかのキーと同じく割当のキーとして入れられるようにする。キーマップの入力モーダルと同じ扱いにそろえる(2026-11-12の利用者の指示)。正本は [design.md 第8.7節](design.md#section-8-7) の入力欄の規則と補助割当の子モーダル、判断はU145・U146。保存形式・解決・検証は `Escape` をすでに受け付けているので変えない。

**担当:** `src/ui/MouseBindingsPage.tsx`、`tests/e2e/mouse-settings.spec.ts`、`tests/e2e/mouse-keys.spec.ts`。

**詳細設計:**

- 割当の子モーダル(`ref={childDialog}` の `<dialog>`。開始割当と補助割当で共有)に `onKeyDownCapture` を足し、`event.key === 'Escape'` のkeydownの既定動作だけを抑止する。伝播は止めない(子モーダルのkeydownでのキーの追跡に届かせるため)。これでフォーカスの位置によらずEscで閉じなくなる。`onCancel` は今のまま残す(keydown以外の閉じる要求でReactの状態とずれないようにするため)。
- `BindingInputField` の `onKeyDown` の早期の戻りを `event.key === 'Tab'` だけにする。`accepts === 'key'`(補助割当の「キー」)ではEscもほかのキーと同じく `onKeys` に渡す。`'button'`・`'wheel'` はMC3のとおり欄を変えない。
- Escの表記は既存の `displayBindingKey` のまま(「Escape」「Ctrl+Escape」「Escape+左ボタン」)。キーマップの一覧と同じ表記である。新しい表記の関数を書かない。
- 確認の子モーダル(既定に戻す等、`ConfirmDialog` 相当の部品)と「マウス操作」のダイアログ本体は変えず、Escで閉じる。
- 表示の文言は変えない。

**テスト:**

- `mouse-settings.spec.ts` の `supports keyboard operation setup and returns focus after cancellation`: 冒頭の、Escで子モーダルが閉じてフォーカスが「開始割当に操作を追加」へ戻ることの確かめを、新しい規則にする。Escを押しても子モーダルが開いたままで、操作のselectにフォーカスが残ること。続けてTabで「キャンセル」へ移り(名前でフォーカスを確かめる)、Enterで閉じると、子モーダルがなく、本体が見え、「開始割当に操作を追加」にフォーカスが戻ること。以降は保つ。
- `records button presses without inferring click count and prevents defaults` の末尾: 欄にフォーカスがある状態でEscを押しても子モーダルが開いたままで、欄が「中ボタン」のままであること。「キャンセル」を押すと閉じ、「ノート入力の左クリックを編集」が見えること。
- 新しい試験を `mouse-settings.spec.ts` に1つ足す(名前の例: `takes Escape as a binding key in child modals`)。
  - 開始割当: ノート入力の左クリックの編集を開く。Escを押して離しても子モーダルが開いたままで、欄が「左ボタン」のままであること。Escを押しながら欄で左ボタンを押すと(`captureInputButton(page, editor, 'left', ['Escape'])`)、欄が「Escape+左ボタン」、変更後の行が「Escape+左クリック」になること。Tabを押しながら左ボタンを押すと「Tab+左ボタン」になること(U146の対抗案の説明の確かめ)。最後にEscで「Escape+左ボタン」へ戻し、「変更」で保存値のノート入力のクリックの割当の `key` が `Escape` になり(pollで待つ)、`expectSavedMousePreferencesAccepted` で受理を確かめる。
  - 補助割当: 「一時スナップ: OFFのAltを編集」を開く。`captureKeys(page, editor, ['Control', 'Escape'])` で欄が「Ctrl+Escape」、`captureKeys(page, editor, ['Escape'])` で「Escape」になり、子モーダルが開いたままであること。欄にフォーカスがある状態でTabを押すと、フォーカスが欄から移り、欄が「Escape」のままであること。「変更」で保存値の一時スナップ: OFFの補助割当が `key: 'Escape'`・`modifiers: []` になり、受理されること。
  - 確認の子モーダル: 補助割当の「既定に戻す」で開く確認の子モーダルが、Escで閉じること(何も戻さない)。
- `mouse-keys.spec.ts` に、`defers Space playback for a keyed pan and wheel, then runs on keyup alone` と同じ形で、Escの試験を1つ足す(名前の例: `defers Escape deselection for a keyed pan, then runs on keyup alone`)。保存設定で `roll-empty` の左ドラッグ・`key: 'Escape'` のパン(時間)を足し、受理を確かめる。ノートを1つ入れて選択された状態(`data-selected` 等、既存の試験が使う印)にする。Escを押している間は選択が残り、空白をドラッグするとパンし、Escを離しても選択が残ること。次にEscだけを押して離すと、押している間は選択が残り、離したときに選択が解除されること。
- 「入力」の欄でキーの押下が欄を変えないこと(MC3)、補助割当の「キー」の欄でほかのキーが入ることの既存の試験は変えずに通す。

**検査:** `npm run check`、`npx playwright test tests/e2e/mouse-settings.spec.ts tests/e2e/mouse-integration.spec.ts tests/e2e/mouse-input.spec.ts tests/e2e/mouse-keys.spec.ts tests/e2e/settings.spec.ts --workers=1`。見た目は変わらないので画像は要らない。

**主担当のレビュー:** 消えた `expect` を数え、置き換え先があることを確かめる。製品コードの差分が子モーダルのEscの抑止と `onKeyDown` の早期の戻りだけであることを確かめる。

## レビュー・検査・コミットの記録

タスクの完了ごとに、上の状態の表へ記録する。
