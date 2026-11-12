# 操作設定のダイアログのタスク

2026-11-12の利用者の指示による、キー割当・マウス割当・編集動作・視点操作を1つの「操作設定」ダイアログの4つのタブにする作業。画面の表示だけでなく、ソースコード・ファイル名・CSSのクラス名・テストの構成も4つのページの構成にそろえ、2つのダイアログだった形を残さない。正本は [design.md 第8.3節](design.md#section-8-3) の「操作設定のダイアログ」、[第8.5節](design.md#section-8-5)、[第8.7節](design.md#section-8-7) の「設定のページ」。経緯と未合意の判断は [plan.md 第10.2節](plan.md#section-10-2) とU151・U153〜U156。利用者の方針により、合意を待たずに実装し、利用者が実装を見てフィードバックする。

## 設計の要点

- **1つのダイアログ:** ツールバーの「操作設定」から開く。見出し「操作設定」と「閉じる」、「キー割当」「マウス割当」「編集動作」「視点操作」の4つのタブ、ページ、フッターの「操作設定をすべて既定に戻す」で構成する。
- **開いている間だけページを描く:** 開いている間は4つのページを描き、選んでいないタブのページを隠す。閉じている間はページを描かない。クリックの長さの方式ごとの値と、キー割当でkeyupまで消費するキーはダイアログが持ち、タブの切り替えと閉鎖で消さない。
- **開いたときのページ:** 起動中に最後に表示したページ。起動後の最初は「キー割当」(U153)。
- **全体の復帰:** 「操作設定をすべて既定に戻す」はキー割当とマウスの設定をまとめて戻す(U154)。キー割当・開始割当・補助割当の全体の復帰は各ページに置く。既定に戻す確認の子モーダルは1つの部品にする。
- **子モーダル:** ページと種類によらず画面の上から一定の位置に置く(U151)。
- **変えないもの:** 保存形式と公開のDTO・意図(`AppConfig.keymap`・`AppConfig.mouse`・`update-keymap`・`update-mouse`・`AppSnapshot`、U155)、`application`・`runtime` の公開API、既定値、キー割当とマウス割当の規則、各ページの項目と操作、配色のダイアログ。

## 進め方と状態

コードとテストは新しいLunaセッションへ依頼する。主担当は設計、memosの更新、依頼、差分のレビュー、検査、承認した単位のコミットを担当し、製品コードとテストを直接書かない。修正はそのタスクのLunaに戻す。

| ID | タスク | 状態 | レビュー・検査・コミット |
| --- | --- | --- | --- |
| OS1 | テストの再編 | 完了 | 新しいLunaセッション。修正なし。主担当が試験名ごとに本体を比べ、再編の前後で試験名268件と `expect` 2259件が同じで、本体の差が開く手順の置き換え(`openOperationSettings`)と `installSettings` の改名だけであることを確かめた。開く手順を残したのは、ツールバーのボタンへのフォーカスの戻り・ジェスチャ中に開かないこと・開いた直後のタブを確かめる5件。主担当の検査はtypecheck・lint、関連E2E 104件中102件が通過。落ちた `mouse-integration.spec.ts` の `suspends playback follow while moving a note and resumes after one undo` は、本体も製品コードも変わっておらず、単独・逐次の4回は通り、4並列では4回とも落ちた。Undo後のノートの画面上のxを元と比べるので、負荷で再生が進んで追従のページ送りが起きると485pxずれる。`keeps input pitch and all three pitch areas aligned during vertical auto-scroll` も並列でだけ落ちる |
| OS2 | 1つのダイアログへの統合 | 完了 | 新しいLunaセッション。同じセッションで1回修正した。指示書の「4つのページを常に描く」は主担当の誤りで、編集動作の説明図が編集面と同じ `.piano-note-shape` で描かれるため、閉じたダイアログに常にノートが残り、ページ全体でノートを数える試験(18のspec)を壊すものだった。Lunaは担当のspecだけを流して `.editor-svg` に絞る書き換えで通していた。修正で、開いている間だけページを描き、keyupまで消費するキーの追跡をダイアログへ移し、絞り込みを戻した。閉じている間にページがDOMにないことの確かめを足した。指示書の「キーマップ」「マウス操作」のボタンがないことの確かめも、試験に旧名を残すので主担当の誤りとして消した。ほかに何もしない `onCancel` と背景のクリックの処理、別名の関数、同じ形の4つのtabpanelの包みを直した。クラス名は指示書の表の読み方の違いで `.operation-settings-row-*`・`.key-binding-capture-*` になったが、一貫しているので受け入れた。クリックの長さの値は、ページからダイアログへ更新を返す形に変わったが、ダイアログの外から変わる経路がないので結果は同じ。消えた `expect` 23件は、旧名・旧文言・旧クラスの確かめと子モーダルの中央の確かめで、新しい名前と上端の位置の確かめへ置き換えたことを差分で確かめた。主担当の検査はcheck(契約1102件・性質50件・build)、全E2E 275件が4並列で通過 |
| OS3 | キー割当のページの文字と余白・子モーダルの見た目 | 完了 | 新しいLunaセッション。同じセッションで1回修正した。子モーダルの枠・余白(14px)・文字(13px)・見出し(18px)・確定のボタン(高さ22px)を共通の `.operation-settings-child-dialog` に1か所で持たせ、キー割当の入力の色付きの枠と、既定に戻す確認の18pxの余白をやめた。マウス割当の子モーダルの確定のボタンも高さ22pxになったが、子モーダルも行のボタンと同じ規則にそろえる第8.3節に合うので受け入れた。レビューで、幅480pxのキー割当の一覧で、コマンドの中の間隔(10px)がコマンドの間(約5px)より広く、「追加」が次のコマンドに近く見えることを画像で見つけ、まとまりの間をマウス割当の表と同じ区切り線と上6pxにし、中を2pxに詰めた。消えた `expect` はない。主担当の検査はcheck(契約1102件・性質50件・build)、key-bindings・operation-settings・mouse-bindings・appearance-layout・settings・mouse-integrationのE2E 108件が通過 |

## 共通の依頼条件

- `AGENTS.md` と [tests/README.md](../tests/README.md) に従う。担当する1タスクだけを実装し、範囲外の機能、将来用の空実装、使わない抽象を足さない。ファイル編集ツールで編集する。ファイルの移動・改名は、新しいファイルを書いて古いファイルを消す形でよい。
- `memos/` は編集も復元もしない。作業ツリーにある他者の変更を自分の変更として戻さない。ステージ、コミット、push、ブランチ操作をしない。
- 検査を通すためにテストを弱めない。`any`、`@ts-ignore`、`eslint-disable`、`.skip` を使わない。古い仕様を確かめていたテストは、新しい仕様の同じ強さの検証へ書き換え、削るなら理由を報告する。
- 過去のレビューで繰り返し見つかった次の点を避ける。
  - 同じ処理・同じ型・同じ定数を2か所に書く。移した関数・型・定数は元の定義を消す。テストの共有の処理は `tests/e2e/*.ts` の共有モジュールへ置き、specごとに複製しない。
  - テストのためだけに内部関数をモジュールの公開入口へ足す。`src/ui/index.ts` は変えない。
  - UIの手順を書き換えるときに、名前で選んでいた行・ボタン・チェックボックスを全選択のループや正規表現・`.last()` へ変える、保存を待つpollを消す、キーボードの経路を `focus()` で飛ばす。
  - 表示を待たずに操作する、保存の完了を待たずに読み取るE2E。
  - 指示にない文言の変更。描画に使わない値をReactのstateに持つ。
  - テストの期待値を、指示にない形で書き換える。差分で removed の `expect` を数え、消した理由を報告する。
  - CSSを共有するときに既存クラスの付与とセレクタの併記を両方行う。共有元の `max-height`・`overflow` を受けて入れ子のスクロールを作る。変数のある余白をpxで直書きする。
- 保存設定を注入するE2Eは、設定が受理されたこと(`expectSavedMousePreferencesAccepted` 等)も確かめる。
- 画像は `test-results/` に作業名を含まない名前で保存し、パスを報告する。
- UIの文言は日本語、識別子は英語、コメントは「なぜ」だけを少なく書く。
- 完了時は、変更ファイル、公開APIの変更、変えた挙動、設計にない判断、実行した検査コマンドと通過件数、未解決事項を短く報告する。主担当の修正依頼も同じセッションで扱う。
- Windowsでは、Vitestが `Cannot read properties of undefined (reading 'config')` で全件失敗したら、作業ディレクトリのドライブ文字が小文字の `c:` でないか確かめ、`C:` から流し直す。
- E2Eの `tests/e2e/playback.spec.ts` の `shows preview glow...`、`tests/e2e/indirect-input.spec.ts` の `changing the snap interval blurs...`、`tests/e2e/mouse-keys.spec.ts` の `keeps the default Space shortcut...` は変更と無関係に断続的に失敗する。これらだけが落ちたら単独で流し直し、報告に書く。

## OS1: テストの再編

**目的:** OS2でダイアログを1つにする前に、E2Eのファイルを4つのページの構成へ分け、ダイアログを開く手順を1つの共有の関数にまとめる。製品コードは変えない。OS2の差分を、意味のある変更だけに絞るためである。

**担当:** `tests/e2e/settings.spec.ts`、`tests/e2e/mouse-settings.spec.ts`(消す)、新しい `tests/e2e/key-bindings.spec.ts`・`tests/e2e/mouse-bindings.spec.ts`・`tests/e2e/operation-settings.spec.ts`・`tests/e2e/operation-settings.ts`、`tests/e2e/mouse-integration.spec.ts`、`tests/e2e/appearance-layout.spec.ts`、`package.json` の `test:e2e:files`、`tests/README.md` の表。`src/` は変えない。

### ファイルの分け方

試験の本体は、下の「開く手順」の置き換えを除いて変えない。試験名も変えない(試験名の変更はOS2)。試験の順序はファイルの中で元の順を保つ。

| 元 | 移す試験 | 先 |
| --- | --- | --- |
| `settings.spec.ts` | `restores the editing head preference and grid after reload`、`restores keymap, palette, and general preferences after reload` | `settings.spec.ts` に残す |
| `settings.spec.ts` | `opens keymap settings and assigns Escape from immediate capture` から末尾まで(キー割当の試験) | `key-bindings.spec.ts`。`setKeymap` もここへ移し、`settings.spec.ts` からは消す |
| `mouse-settings.spec.ts` | `opens two pages, applies click length, and returns focus on close` から `keeps mouse settings text at least 12px and fits the assignment page` まで(ダイアログ全体と編集動作・視点操作の試験) | `operation-settings.spec.ts` |
| `mouse-settings.spec.ts` | `shows, edits, and adds exact start bindings` から末尾まで(マウス割当の試験) | `mouse-bindings.spec.ts`。`SURFACE_TABLE`・`selectLightTheme`・`captureConflictDialog` もここへ移す |

`mouse-settings.spec.ts` は消す。`installSettings` は両方の新しいファイルで使うので、`tests/e2e/operation-settings.ts` へ `installSavedSettings(page, mouse = defaults.mouse, keymap = defaults.keymap)` として移す(中身は変えない)。ほかに両方で使う関数があれば同じモジュールへ移す。1つのファイルでだけ使う関数はそのファイルに置く。

### 開く手順の共有の関数(`tests/e2e/operation-settings.ts`)

```ts
export type OperationSettingsPageName =
  | 'キー割当'
  | 'マウス割当'
  | '編集動作'
  | '視点操作';

export async function openOperationSettings(
  page: Page,
  pageName: OperationSettingsPageName,
): Promise<Locator>;
```

OS1の時点の中身は今の2つのダイアログを開く。OS2で中身だけを1つのダイアログへ替える。

- `'キー割当'`: `getByTestId('keymap-open')` を押し、`getByRole('dialog', { name: 'キーマップ設定' })` が見えるのを待って返す。
- それ以外: `getByTestId('mouse-settings-open')` を押し、`getByRole('dialog', { name: 'マウス操作' })` が見えるのを待つ。タブ(`'マウス割当'` は今の名前の `'割当'`、ほかは同じ名前。`exact: true`)を押し、`aria-selected` が `'true'` になるのを待って、ダイアログを返す。

試験の中で「ツールバーのボタンを押す → ダイアログを取る → (必要なら)タブを押す」の組は、この関数の1回の呼び出しに置き換える。再読込の後に開き直す箇所も同じ。置き換えるのは開く手順だけで、その後の操作と `expect` は変えない。

次の試験では、開く手順そのものを確かめているので、置き換えずに残す。ほかにも開く手順を確かめている試験があれば残し、報告に書く。

- ツールバーのボタンを変数に取り、フォーカスの戻り・押せないこと・キーボードで開くことを確かめる試験(`opens two pages, applies click length, and returns focus on close`、`does not open during a pointer gesture`、`input modal blocks background pointer actions and returns focus to the toolbar` 等)。
- 開いた直後に選ばれているタブ(`aria-selected`)を確かめる箇所。

### その他

- `package.json` の `test:e2e:files` を、`settings`・`key-bindings`・`mouse-bindings`・`operation-settings`(と既存の `project-file`・`midi-analysis`・`smoke`)にする。`tests/README.md` の表も同じにする。
- `mouse-integration.spec.ts`・`appearance-layout.spec.ts` の開く手順も、上の規則で置き換える。

### 確かめること

- 再編の前後で、`tests/e2e/` のすべての spec の試験名の集まりが同じであること。主担当は試験名ごとに本体を比べるので、開く手順の置き換え以外の差を作らない。
- 試験ごとの `expect` の数の変化を報告する。開く手順の中にあった `expect`(ダイアログの表示の確かめ等)を共有の関数へ移した分だけが減ってよい。
- 検査: `npm run typecheck`、`npm run lint`、`npx playwright test tests/e2e/settings.spec.ts tests/e2e/key-bindings.spec.ts tests/e2e/mouse-bindings.spec.ts tests/e2e/operation-settings.spec.ts tests/e2e/mouse-integration.spec.ts tests/e2e/appearance-layout.spec.ts`。

## OS2: 1つのダイアログへの統合

**目的:** キー割当とマウスの設定の2つのダイアログを、4つのタブを持つ1つの「操作設定」ダイアログにする。ファイル・コンポーネント・CSSのクラス・テストIDを4つのページの構成に改める。

**担当:** `src/ui/` の下の表のファイル、`src/ui/App.tsx`、`src/composition/styles.css`、`src/runtime/settings.ts` と `src/application/config/resolve.ts` の通知の文言、OS1で分けたE2Eと `tests/e2e/operation-settings.ts`、`mouse-integration.spec.ts`、`appearance-layout.spec.ts`。

### ファイル

| 新しいファイル | 中身 | 元 |
| --- | --- | --- |
| `src/ui/OperationSettingsDialog.tsx` | ダイアログ本体(下の「ダイアログ」) | `MouseSettingsDialog.tsx` の外枠・タブ・全体の復帰、`KeymapDialog.tsx` の外枠 |
| `src/ui/KeyBindingsPage.tsx` | キー割当のページ | `KeymapDialog.tsx` の一覧・子モーダル |
| `src/ui/MouseBindingsPage.tsx` | マウス割当のページ(既存のファイル) | 下の変更だけ |
| `src/ui/EditingPage.tsx` | 編集動作のページ。選択肢の定数と `withClickLengthVariant` を含む | `MouseSettingsDialog.tsx` の編集動作のタブの中身 |
| `src/ui/NavigationPage.tsx` | 視点操作のページ。`AxisResponseControl` と選択肢の定数を含む | `MouseSettingsDialog.tsx` の視点操作のタブの中身 |
| `src/ui/SettingControls.tsx` | `SettingRow`・`ResetButton`・`SelectControl`・`NumberControl`・`CheckboxControl` と `Choice` 型 | `MouseSettingRow.tsx` と `MouseSettingsDialog.tsx` |
| `src/ui/EditingDiagrams.tsx` | `SelectionHitDiagram`・`OverlapDiagram` | `MouseSettingsDiagrams.tsx` の改名 |
| `src/ui/RestoreConfirmDialog.tsx` | 既定に戻す確認の子モーダル(下の「既定に戻す確認」) | `MouseBindingsPage.tsx` の `MouseRestoreDialog` |
| `src/ui/dialogFocus.ts` | `mayRestoreChildFocus` | `KeymapDialog.tsx` と `MouseBindingsPage.tsx` に重複していた関数 |

`KeymapDialog.tsx`・`MouseSettingsDialog.tsx`・`MouseSettingRow.tsx`・`MouseSettingsDiagrams.tsx` は消す。中身はできるだけそのまま移し、移すついでに処理を書き換えない。

### ダイアログ(`OperationSettingsDialog`)

props は次のとおり。App は今の2つのダイアログに渡していた値をこれへ渡す。

```ts
type Props = Readonly<{
  open: boolean;
  keymap: Keymap;
  defaultKeymap: Keymap;
  mouse: MousePreferences;
  defaultMouse: MousePreferences;
  defaultClickLengths: PointerClickLengthVariants;
  appearance: ResolvedAppearance;
  trackColor: OklchValue | null;
  gestureActive: boolean;
  onIntent: (intent: EditorIntent) => void;
  onClose: () => void;
}>;
type OperationSettingsPage =
  | 'key-bindings'
  | 'mouse-bindings'
  | 'editing'
  | 'navigation';
```

- **開閉:** 今の2つと同じく、`open && !gestureActive` で `showModal()`、`!open || gestureActive` で閉じる。開いたときに開いた要素を覚え、閉じたらそこへフォーカスを戻す。閉じたら `onClose()` を呼ぶ。
- **子のイベントを扱わない:** Reactは `<dialog>` の `cancel`・`close` を入れ子の親のハンドラにも伝える。子モーダルの取消や閉鎖でダイアログ全体を閉じないよう、ダイアログの `onCancel`・`onClose` は `event.target === event.currentTarget` のときだけ扱う。今の `MouseSettingsDialog` は子が `stopPropagation` することに頼っていたが、キー割当の子モーダルはしないので、この確かめが要る。
- **見出しと閉じる:** `<header className="operation-settings-header">` に `<h2 id="operation-settings-title">操作設定</h2>` と「閉じる」。ダイアログは `aria-labelledby="operation-settings-title"`。
- **タブ:** `role="tablist"`、`aria-label="操作設定のページ"`。タブは「キー割当」「マウス割当」「編集動作」「視点操作」の順で、id は `operation-settings-tab-{page}`、`aria-controls` は `operation-settings-panel-{page}`。押したとき、矢印キー・Home・Endの扱いは今の `handleTabKeyDown` のまま。
- **ページ:** 開いている間(`open && !gestureActive`)は4つのページを描き、閉じている間は描かない(レビューで改めた。下の表のOS2の行)。keyupまで消費するキーの追跡(`consumed` と window のリスナー)はダイアログが持ち、`KeyBindingsPage` へ登録の関数 `consumeUntilKeyup` を渡す。各ページを `<div role="tabpanel" id="operation-settings-panel-{page}" aria-labelledby="operation-settings-tab-{page}" tabIndex={0} hidden={page !== id}>` で包む。ページのコンポーネントは自分の外側に `role="tabpanel"` やページの名前の `aria-label` を持たない(今の `MouseBindingsPage` の `aria-label="割当"` は消す)。`hidden` がページのCSSの `display` に負けないよう、`.operation-settings-content > [role='tabpanel'][hidden] { display: none; }` を置く。
- **開いたときのページ:** ページの state を開閉で戻さない(今の `setPage('bindings')` を消す)。初期値は `'key-bindings'`(U153)。
- **スクロール:** ページの内容は `.operation-settings-content` の1つの領域でスクロールする。タブでページを切り替えたら、その領域の `scrollTop` を0にする。キー割当の一覧に専用のスクロール領域を作らない(今の `.keymap-list` の `max-height`・`overflow` を消す)。
- **クリックの長さの値:** `clickLengthVariants` の state はダイアログが持ち、`EditingPage` へ値と更新の関数を渡す。初期値と全体の復帰での扱いは今の `MouseSettingsDialog` のまま。
- **全体の復帰:** フッターに「操作設定をすべて既定に戻す」を置く。押すと既定に戻す確認を、見出し「操作設定をすべて既定に戻す」、本文「キー割当・マウス割当・編集動作・視点操作をすべて既定に戻します。」で出す。「戻す」で `{ type: 'update-keymap', patch: defaultKeymap }` と `{ type: 'update-mouse', patch: defaultMouse }` を送り、`clickLengthVariants` を `defaultClickLengths` に戻す(U154)。新しい意図は足さない。

### キー割当のページ(`KeyBindingsPage`)

props は `keymap`、`defaultKeymap`、`scrollContainer: RefObject<HTMLElement | null>`(ダイアログの `.operation-settings-content`)、`onIntent`。根の要素は `<div className="key-bindings-page">`。

- `KeymapDialog` から、外側の `<dialog>`・見出し・フッター・「閉じる」・開閉とツールバーへのフォーカスの戻り・親の `onCancel`/`onClick`・`close()` を消す。収集の状態、開始キーの解放待ち、`consumed` の追跡とその window のリスナー、子モーダル(入力・既定キーの競合)、子モーダルを閉じた後のフォーカスの戻りはそのまま移す。
- スクロール位置の保存と復元(`inputScrollTop`)は `scrollContainer.current` の `scrollTop` を使う。今の親の `onPointerDownCapture` は、ページの根の要素の `onPointerDownCapture` にし、一覧(`.key-binding-list`)の中の押下で保存する。
- フォーカスを戻す行・ボタンを探す範囲は、ダイアログ全体からページの根の要素に替える。`mayRestoreChildFocus` は `dialogFocus.ts` のものを、ページの根の `closest('dialog')` を親として使う。
- 一覧の下に「キー割当を既定に戻す」のボタンを置く。押すと既定に戻す確認を、見出し「キー割当を既定に戻す」、本文「すべてのキー割当を既定に戻します。マウス割当・編集動作・視点操作は変わりません。」で出し、「戻す」で今と同じく `{ type: 'update-keymap', patch: defaultKeymap }` を送る。今の「すべて既定に戻す」の子モーダル(`restoreAllDialog`)は消す。一時操作の `'restore-all'` は確認の開閉の state として残してよい。
- 文言の名詞の「割り当て」を「割当」にする。「割り当てなし」→「割当なし」、「は次の割り当てと競合します:」(2か所)→「は次の割当と競合します:」。動詞の「割り当てます」「すでに割り当てられています」は変えない。ほかの文言は変えない。

### マウス割当のページ(`MouseBindingsPage`)

- 根の要素の `aria-label="割当"` を消す。
- `MouseRestoreDialog` を `RestoreConfirmDialog` に替える。本文は「場所と操作中の取消を含む、すべての開始割当を既定に戻します。キー割当・補助割当・編集動作・視点操作は変わりません。」「すべての補助割当を既定に戻します。キー割当・開始割当・編集動作・視点操作は変わりません。」とする。見出しは今の「開始割当を既定に戻す」「補助割当を既定に戻す」のまま。
- `mayRestoreChildFocus` を `dialogFocus.ts` から使う。`SettingRow` を `SettingControls.tsx` から使う。クラス名を下の表で改める。ほかは変えない。

### 既定に戻す確認(`RestoreConfirmDialog`)

props は `open`、`title`、`message`、`opener: RefObject<HTMLElement | null>`、`onConfirm`、`onClose`。今の `MouseRestoreDialog` の振る舞い(開いたら「キャンセル」へフォーカス、Escで取消、外側のクリックでは閉じない、閉じたら `opener` へフォーカス)と、`<h2>{title}</h2><p>{message}</p>` と「戻す」「キャンセル」のボタンをそのまま使う。クラスは `operation-settings-child-dialog operation-settings-confirm-dialog` とし、幅は今のキー割当の子モーダルと同じ `min(520px, calc(100vw - 32px))` にする(今の `MouseRestoreDialog` はマウス割当の子モーダルの1120pxの幅を受けていた)。ダイアログ全体の復帰、キー割当の復帰、開始割当・補助割当の復帰の4か所すべてでこれを使う。

### 子モーダルの位置

すべての子モーダルが共通に持つ `.operation-settings-child-dialog` に、今の `.mouse-binding-child-dialog` の `margin: max(16px, 6vh) auto auto` を移し、画面の上から一定の位置に置く(U151)。ページごとの子モーダルのクラス(`.mouse-binding-child-dialog`・`.key-binding-capture`)は `margin` を持たない。今の `.keymap-capture` の `margin: 8px 0` は消す。子モーダルの幅は今のまま(マウス割当の子モーダルは表の幅、ほかは520px)。

### CSSのクラスとID

旧から新へ1対1で改める。値は変えない(OS3で変える)。CSSの変数 `--mouse-settings-section-gap`・`--mouse-setting-label-width` も `--operation-settings-section-gap`・`--operation-settings-label-width` にする。

| 旧 | 新 |
| --- | --- |
| `.mouse-settings-dialog` | `.operation-settings-dialog` |
| `.mouse-settings-header`・`-tabs`・`-content`・`-footer` | `.operation-settings-header`・`-tabs`・`-content`・`-footer` |
| `.mouse-settings-section`・`.mouse-settings-rows` | `.operation-settings-section`・`.operation-settings-rows` |
| `.mouse-setting-row`(`--child`)・`-label`・`-control`・`-description`・`-group`・`-number`・`-reset` | `.operation-settings-row`(`--child`)・`-label`・`-control`・`-description`・`-group`・`-number`・`-reset` |
| `.mouse-checkbox-field` | `.operation-settings-checkbox` |
| `.keymap-child-dialog`・`.keymap-child-actions` | `.operation-settings-child-dialog`・`.operation-settings-child-actions` |
| `.mouse-settings-restore-dialog`・`-restore-actions`・`.keymap-restore-all` | 消す(`RestoreConfirmDialog` の `.operation-settings-confirm-dialog` と共通のクラス) |
| `.keymap-dialog`・`.keymap-header`・`.keymap-footer` | 消す |
| `.keymap-dialog button` | `.key-bindings-page button`(値は同じ) |
| `.keymap-list`・`-row`・`-bindings`・`-binding`・`-actions` | `.key-binding-list`・`-row`・`-chords`・`-chord`・`-actions` |
| `.keymap-capture`・`-original`・`-candidate-row`・`-conflict-message` | `.key-binding-capture`・`-original`・`-candidate-row`・`-conflict-message` |
| `.mouse-select-field` | `.mouse-binding-select-field` |
| `.mouse-fixed-length-ratio`・`.mouse-selection-control` | `.editing-fixed-length-ratio`・`.editing-selection-control` |
| `.mouse-selection-diagram`・`.mouse-overlap-diagrams`・`-example`・`-arrow`・`-legend`・`-legend-item` | `.editing-selection-diagram`・`.editing-overlap-diagrams`・`-example`・`-arrow`・`-legend`・`-legend-item` |
| `.mouse-axis-table`・`-cell`・`-reverse`・`-reset`・`.mouse-auto-scroll-options` | `.navigation-axis-table`・`-cell`・`-reverse`・`-reset`・`.navigation-auto-scroll-options` |
| id `mouse-settings-title`・`mouse-settings-tab-*`・`mouse-settings-panel-*`、`keymap-dialog-title`・`keymap-restore-all-title`・`mouse-settings-restore-title` | `operation-settings-title`・`operation-settings-tab-*`・`operation-settings-panel-*`。ほかは消す |
| `data-testid="keymap-open"`・`"mouse-settings-open"` | `data-testid="operation-settings-open"` |

`.mouse-binding-*` と `.mouse-bindings-page` はマウス割当のページの名前なので変えない。改めた後、`src/` と `tests/` に `keymap-`・`mouse-settings`・`mouse-setting-`・`mouse-axis`・`mouse-overlap`・`mouse-selection`・`mouse-fixed`・`mouse-auto`・`mouse-checkbox`・`mouse-select-field` のクラス名・IDが残っていないことを確かめる(`AppConfig.keymap`・`Keymap`・`update-keymap` 等のデータの名前は残す)。

### App とツールバー

- ツールバーの「キーマップ」「マウス操作」の2つのボタンを、「配色」の次の「操作設定」の1つ(`data-testid="operation-settings-open"`)にする。ジェスチャ中は押しても開かない(今と同じ)。
- `keymapDialogOpen`・`mouseDialogOpen` を1つの state にし、`OperationSettingsDialog` を1つ置く。

### 通知の文言

- `src/runtime/settings.ts` の「キーマップの設定が無効です。」→「キー割当の設定が無効です。」
- `src/application/config/resolve.ts` の「キーマップの形式が不正です。」→「キー割当の形式が不正です。」
- マウスの設定の通知は変えない。

### テスト

`openOperationSettings` の中身を、`getByTestId('operation-settings-open')` を押し、`getByRole('dialog', { name: '操作設定' })` が見えるのを待ち、`getByRole('tab', { name: pageName, exact: true })` を押して `aria-selected` が `'true'` になるのを待ち、ダイアログを返す形にする。開く手順を残した試験は、新しいボタン・ダイアログ・タブの名前に改める。

- 4つのページが同じダイアログの中にあり、隠したページの要素もDOMに残る。`getByRole` は隠した要素を拾わないが、`locator('.クラス')`・`getByText` は拾う。複数のページにまたがって一致して strict mode で落ちる、または数が変わる箇所は、`dialog.getByRole('tabpanel', { name: 'ページ名' })` に絞る。期待値は変えない。
- クラス名・テストIDを上の表で改める。文言の「割り当てなし」「次の割り当てと競合します」を改める。
- 試験名の変更: `opens two pages, applies click length, and returns focus on close` → `opens four pages, applies click length, and returns focus on close`、`restores keymap, palette, and general preferences after reload` → `restores key bindings, palette, and general preferences after reload`、`opens keymap settings and assigns Escape from immediate capture` → `opens key bindings and assigns Escape from immediate capture`、`adds, replaces, and removes a keymap binding` → `adds, replaces, and removes a key binding`、`restores one command and the whole keymap without overwriting unrelated bindings` → `restores one command and all key bindings without overwriting unrelated bindings`、`keymap bindings stay distinct, readable, and operable at desktop and narrow widths` → `key bindings stay distinct, readable, and operable at desktop and narrow widths`、`input cancellation preserves keymap list scroll position` → `input cancellation preserves key binding list scroll position`、`restores all mouse settings only after confirmation and keeps the keymap` → `restores all operation settings only after confirmation`、`keeps mouse settings text at least 12px and fits the assignment page` → `keeps operation settings text at least 12px and fits the mouse binding page`、`fits both pages at 1280px, 720px, and 480px` → `fits the editing and navigation pages at 1280px, 720px, and 480px`。ほかの試験名は変えない。

書き換える試験:

- `opens four pages, ...`(`operation-settings.spec.ts`): ツールバーに「操作設定」があり「キーマップ」「マウス操作」がないこと。4つのタブがこの順にあること。最初に開くと「キー割当」が選ばれ、そのページだけが見えること。矢印キー・Home・Endでタブを移れること(4つで循環する)。編集動作のページで閉じて開き直すと、編集動作が選ばれていること(U153)。再読込の後は「キー割当」に戻ること。閉じたら「操作設定」へフォーカスが戻ること。今のクリックの長さの確かめはそのまま残す。
- `restores all operation settings only after confirmation`: 今の確かめ(取消では変わらない、承認でマウスの設定が戻る、確認の最初のフォーカス)を保ち、「キーマップは保つ」の確かめを、承認でキー割当も既定に戻ること(保存値と一覧の表示)に替える(U154)。取消ではキー割当も変わらないことを確かめる。配色を変えないことも確かめる。
- キー割当の全体の復帰の試験(`restores one command and all key bindings ...` 等): 新しいボタン「キー割当を既定に戻す」、確認の見出し「キー割当を既定に戻す」・本文・「戻す」に改める。確かめの強さは変えない。マウスの設定を変えないことを1つ足す。
- 開始割当・補助割当の復帰の試験: 本文の文言を新しいものに改める。

足す試験(`operation-settings.spec.ts`):

1. 子モーダルの取消でダイアログが閉じない: キー割当で「キー割当を既定に戻す」を開いてEscで取り消す、入力の子モーダルを「キャンセル」で閉じる、既定キーの競合の子モーダルをEscで取り消す、マウス割当で「操作を追加」の子モーダルを「キャンセル」で閉じる、編集動作でダイアログ全体の復帰の確認をEscで取り消す。どの後も「操作設定」のダイアログが開いたままで、選んでいたタブも変わらないこと。
2. タブを切り替えるとページの内容が先頭へスクロールする: マウス割当で内容を下までスクロールし、編集動作へ切り替えると `.operation-settings-content` の `scrollTop` が0であること。
3. 子モーダルの位置: キーの入力、既定に戻す確認、マウス割当の子モーダルの上端が、画面の上から同じ位置(`max(16px, 6vh)`)にあること。1280×900と480×1100で確かめる。
4. タブを切り替えてもkeyupまで消費するキーを保つ: 今の `consumes a held candidate key through confirmation and dialog close` と同じ手順で、確定した後、キーを押したまま「マウス割当」のタブへ切り替えてからダイアログを閉じ、キーを離してもショートカットが実行されないこと。手順の共有が要れば `key-bindings.spec.ts` の中の関数にせず、`tests/e2e/operation-settings.ts` へ移して両方から使う。

検査: `npm run check`、`npx playwright test tests/e2e/settings.spec.ts tests/e2e/key-bindings.spec.ts tests/e2e/mouse-bindings.spec.ts tests/e2e/operation-settings.spec.ts tests/e2e/mouse-integration.spec.ts tests/e2e/mouse-input.spec.ts tests/e2e/mouse-keys.spec.ts tests/e2e/appearance-layout.spec.ts`。1280×900・720×900・480×1100の各ページと子モーダル(キーの入力、既定に戻す確認、マウス割当の追加)の画像を保存して報告する。

## OS3: キー割当のページの文字と余白・子モーダルの見た目

**目的:** キー割当のページと子モーダルを、ほかのページと同じ文字と余白の規則([第8.3節](design.md#section-8-3))にそろえる(U156)。構造と振る舞いは変えない。

**担当:** `src/composition/styles.css`、必要なら `src/ui/KeyBindingsPage.tsx` のクラスの付与だけ、`tests/e2e/key-bindings.spec.ts` の配置の確かめ。

- 一覧: コマンド名・キー表記・「置換」「削除」「追加」「既定に戻す」を `var(--type-control-label)`(13px)にする。行のボタンはマウス割当の一覧の行のボタン(`.mouse-binding-press-group` のボタン)と同じ `min-height: 22px` と `padding: var(--space-control-micro) calc(2 * var(--space-control-micro))` にする。セレクタは併記せず、キー割当の一覧のセレクタに同じ値を書く。行の上下の余白は `var(--space-control-micro)` 程度、行と行の間は区切り線、コマンドの中の割当の間は `var(--space-control-micro)` 程度に詰める。列の位置の規則([第8.5節](design.md#section-8-5)の「一覧の列は…」)と狭い窓の縦並びは保つ。一覧と「キー割当を既定に戻す」の間は、マウス割当のページの一覧と「既定に戻す」の間と同じにする。
- 子モーダル: キーの入力と既定キーの競合の子モーダルの、`padding`・`border`・`border-radius`・見出しの大きさを、マウス割当の子モーダルと同じにする(今の `.keymap-capture` の色付きの枠をやめ、共通の `.operation-settings-child-dialog` で持つ)。中の文は13px、ボタンはマウス割当の子モーダルのボタンと同じ大きさにする。キー表示は本文以上の大きさを保つ([第8.5節](design.md#section-8-5))。既定に戻す確認も同じ枠と余白にする。
- 既存の `key bindings stay distinct, readable, and operable at desktop and narrow widths` の配置の確かめ(列・折り返し・横スクロールなし・キーの文字が本文以上)は変えずに通す。文字の大きさの確かめを、一覧のコマンド名・キー表記・行のボタンが13pxで12px未満がないことへ広げる(`keeps operation settings text at least 12px ...` にキー割当のページを足してもよい)。
- 1280×900・720×900・480×1100のキー割当のページ、入力の子モーダル(追加・置換・競合あり)、既定キーの競合、既定に戻す確認の画像を保存して報告する。主担当が画像で、マウス割当のページと文字・ボタン・行の余白がそろっていること、はみ出しのないことを確かめる。

検査: `npm run typecheck`、`npm run lint`、`npx playwright test tests/e2e/key-bindings.spec.ts tests/e2e/operation-settings.spec.ts tests/e2e/appearance-layout.spec.ts tests/e2e/settings.spec.ts`。
