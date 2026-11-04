# P3B 実装タスクと依頼文

## 共通の進め方

利用者の指示により、コーディングとテスト作成はLunaへタスクごとに新しいセッションで委譲する。主担当は詳細設計、依頼文、レビュー、検査結果の確認、コミットを担当する。以下を順番に実施し、前のタスクのレビューとコミットが済んでから次を始める。実装担当はステージ・コミット・ブランチ操作・pushを行わない。

正本は `design.md` 第8.5節、`contracts.md` のC05・C10・C12、`spec.md` 第3.6節。`concept.md` と `tonality.md` は編集しない。公開契約のテストを先に追加し、deep freezeした入力を使う。設定版は0を保つ。通常作業の検査は `../tests/README.md` に従う。各担当は変更ファイル、追加した契約、実行コマンドと通過件数、残る問題を報告する。主担当のレビュー指摘は同じタスク内で直す。

## 1. キーの正規化と設定検証

状態: 完了。主担当が共有処理・競合の最終形・入力不変性をレビュー済み。

依頼: `application/config` にキー正規化・同値判定をまとめ、設定の読込・パッチ検証・`resolveShortcut` が共有するように実装してください。UI・runtimeは変更しません。

- `normalizeKeyChord(chord: KeyChord): Result<KeyChord, ConfigIssue>` と `sameKeyChord(left: KeyChord, right: KeyChord): boolean` をconfigの公開エントリから提供する。前者は不正入力を `InvalidValue` で拒否し、Space表現を統一する。文字の大小の照合は後者でも統一する。名前付きキーの既存表現を壊さない。
- 空文字、修飾キー単独、Dead/Process/Unidentifiedを拒否する。空白文字をtrimしない。Ctrl/Shift/Alt/Metaはすべて厳密に照合し、Shift付き記号は実際のkey値を保つ。
- 同一コマンドの同値な重複は除く。別コマンドとの競合、欠損の補完、明示的な空配列、未知キー、読込時の競合補完、原子的なパッチの既存契約を保つ。
- C05/C10へ既知の入力例、正規化後の競合、空配列・重複、キーの交換、凍結入力の不変性を追加する。別コマンドのキーを解除して割り当て直す最終形のパッチも検証する。
- `npm run typecheck`、`npm run lint`、関連するC05/C10を実行する。defaults等の共有範囲に影響する場合は対応テストも選ぶ。

## 2. ランタイムの現在値と即時反映

状態: 完了。主担当が現在値の所有・参照保持・保存キュー・再生予約の不変をレビュー済み。

依頼: `EditorIntent` に `update-keymap` と `patch: Partial<Keymap>`、`AppSnapshot` に `keymap: Keymap` を追加し、既存の設定検証と保存キューへ接続してください。まだ設定画面は作りません。

- `runtime/settings.ts` が現在のAppConfigを所有する。検証成功後に即時反映し、無効なパッチはキーマップと保存内容を変えない。同値更新ではキーマップとsnapshotの参照を保ち、保存を増やさない。
- 一般設定・配色・キーマップを同じ現在値と書込キューで保存する。交互の更新で相互に設定を失わない。書込失敗でも新しい有効値で編集できる。
- `InteractionConfig.keymap` とAppの起動時 `keymap` propsを削除し、`useShortcuts` へsnapshotの現在値を渡す。新しい復帰用propsは設定画面を作るタスク4で追加する。
- キーマップの変更でProject・履歴・dirty・過去snapshot・再生状態・音声予約を変えない。初期値、購読通知、保存順、無変更、不正値、保存失敗をC12で検証する。
- `npm run typecheck`、`npm run lint`、関連するC12と共有型/defaultsの影響範囲を検査する。

## 3. 通常ショートカットのフォーカスとリピート

状態: 完了。主担当がフォーカス文脈・リピート方針・E2Eの独立した期待値をレビュー済み。

依頼: `useShortcuts` と編集面のフォーカスを設計第8.5節に揃え、保存済みカスタム割当を使うE2Eで実際の動作を確認してください。設定画面はまだ作りません。

- IME・AltGraph・テキスト入力・ダイアログ・色ピッカー・コンテキストメニュー・処理済みイベントを抑止する。ジェスチャ中とスクラブ中の既存制約も保つ。
- ボタン・リンク等のEnter/Spaceと、編集面以外のTab移動を優先する。編集面をフォーカス可能にし、クリックでフォーカスを戻す。編集面の割当済みキーだけpreventDefaultする。
- リピートを認めるコマンドはseek-previous/next-grid、head-previous/next-bar、previous/next-edit-track、transpose、move-selection-left/right、shorten/lengthen-selection、velocityの各増減、undo/redo。それ以外は押下1回につき1回実行し、抑止したrepeatのブラウザ既定動作も漏らさない。
- `src/ui/shortcutCommands.ts` に全ShortcutCommandを網羅する日本語名とリピート可否の定義を置き、通常実行と次の設定画面で共有する。
- E2Eは既存の `settings.spec.ts` にまとめるか同じfiles群から実行可能にする。設定画面を前提にせず、localStorageへ現在形式のキーマップを入れて起動してよい。既定のSpace、カスタム割当、文字入力・IME・AltGraph・ローカルUI、キーの長押し、編集面のTab/Enter等を確認する。
- `npm run typecheck`、`npm run lint`、関連unit、`npm run test:e2e:files` と影響するediting/appearance/playbackのE2Eを実行する。

## 4. キーマップ設定画面

状態: 完了。基本UIと仕上げを2つのLunaセッションに分け、主担当が収集・競合・個別置換・表示とE2Eの期待値をレビュー済み。

依頼: ツールバーの「キーマップ」から開く設定ダイアログを実装してください。全コマンドの複数割当の追加・置換・削除、コマンド単位/全体の既定値復帰、競合解消と即時反映を提供します。

- 現在値はsnapshotから取得し、組込みの復帰値はcompositionから別途注入する。設定の一時状態はUIに置き、確定ごとに `update-keymap` を送る。既定割当が空のコマンドも一覧に出す。
- 置換は既存割当のindexを対象とし、同じコマンドのほかの割当を保つ。競合確認では対象コマンド・置換対象・望む最終配列を一時状態に保持し、候補を閉じても確認後の適用に必要な情報を失わない。単体復帰で複数のコマンドと競合する場合は全相手と対象キーを示す。
- 収集開始は明示的に行い、キーボード開始時は開始キーのkeyupを待つ。最初の有効なkeydownで候補を表示し、候補を確認して確定する。収集の開始・候補キーはkeyupまで消費し、キーリピートと既定のクリック・フォーカス移動・dialog取消へ漏らさない。
- 収集状態を「開始キーの解放待ち」「収集中」「候補確認」に分ける。Enter/Spaceによる開始はボタンのkeydownで扱い、既定のclickと二重に開始しない。修飾キーを先に離しても候補キーの解放を追えるようにする。keyupまでの抑止は候補確定やマウスによるダイアログ閉鎖より先に解除しない。
- Escapeと修飾キー付きEscapeを通常の候補にする。収集取消はマウスによるキャンセルボタンだけ。Enter/Spaceによるそのボタン操作、外側クリック、失焦では取り消さない。失焦中はキー取得を中断し、収集欄にフォーカスが戻れば再開する。IME/AltGraph/不正キーを候補にしない。
- ジェスチャ中は開かない。閉じると起点のボタンへフォーカスを戻し、確定済み変更は保つ。候補と収集状態は破棄する。
- 競合は同じ同値判定でキーと競合先を表示する。利用者が解除して割り当てると選んだ場合だけ、競合キーの解除と追加/置換を1パッチにする。競合先のほかのキーを残す。単体の既定値復帰でも同様に扱う。全体復帰はキーマップだけを更新する。重複追加は無変更にする。
- 一般的なキーマップ設定として一覧・現在の割当・候補・競合・操作が読み取れる日本語UIにする。使わない抽象や将来用の操作は追加しない。
- まず標準的なキーの追加・置換・削除、競合の取消と解消、復帰、Escape、閉じた直後の実際の編集とreload後の復元を `settings.spec.ts` で検証する。タスク5は追加の統合境界を担当するが、このタスク単体で機能を完成させる。
- `npm run typecheck`、`npm run lint`、関連unit、`npm run test:e2e:files` と影響するE2Eを実行する。

## 5. 統合境界の検証と文書の確定

状態: 依頼準備済み。

依頼: 実装済みP3Bを設計と照合し、残る境界の回帰テストと必要な修正を実施してください。新機能を追加するタスクではありません。

- 収集開始に使ったEnter/Spaceのkeyup、Tab/Enter/Space/Escapeと修飾キー付きEscape、開始/候補キーのrepeat、キャンセルボタンのマウス操作とキーボード非取消、外側クリック・失焦と復帰を検証する。
- IME/AltGraph/修飾キー単独、既定値復帰時の競合と取消、既定で空のコマンド、cancelの割当解除、配色・一般設定を変えた後のキーマップ復元を確認する。既存テストで十分な項目は重複追加しない。
- ローカルな色ピッカー/メニュー操作、ジェスチャと再生中の編集を壊していないことを関連テストで確認し、問題があればP3Bの範囲で修正する。
- `design.md`、`spec.md`、`contracts.md` の未実装表示と `plan.md` 第10節を実際の状態に揃える。完了した着手時メモは現行設計・制限・検証に整理する。利用者が明示的に合意していないU91〜U94は勝手に消さない。
- `npm run check` と関連するfiles/editing/appearance/playbackのE2Eを実行する。全件E2Eは統合レビューで必要と判断した場合に主担当が実行する。

## レビューとコミットの記録

- 設計文書: `0469d0c`。`git diff --check` と相対リンク94件を確認済み。既存のC05-shortcut/C10-config/C12-settingsは3ファイル50件通過。
- 詳細設計とこの依頼文: 主担当が準備。各タスクの実装開始前に現在のコードと依頼文を照合し、必要なら依頼を補足する。
- タスク1: Lunaの実装をレビューし、大小文字の照合範囲とUnicode空白の扱い、競合・空配列のテスト、入力のfreezeを修正。`npm run typecheck`、`npm run lint`、`npm run test:interaction` 113件、`npm run test:appearance` 192件が通過。主担当のC05-shortcut/C10-config再検査46件と `git diff --check` も通過。
- タスク1コミット: `08fd044`。
- タスク2: Lunaの実装をレビューし、同値更新でsnapshot全体の参照と購読通知を保つテストを補強。`npm run typecheck`、`npm run lint`、`npm run test:runtime` 272件、補強後のC12-settings 14件が通過。主担当のdefaults 7件、settings/smokeのE2E 2件、`git diff --check` も通過。
- タスク2コミット: `5e65648`。
- タスク3: Lunaの実装をレビューし、第二ポインタの無視、IME/AltGraph/処理済みイベントを個別に検証する期待値、ボタンの実際の状態変化を補強。`npm run typecheck`、`npm run lint`、interaction 113件、files E2E 18件、editing E2E 55件が通過。同じ実装のappearance E2E 48件とplayback E2E 12件も通過。既存tracksのSpace操作は新しいフォーカス契約に合わせて編集面へ戻す前提を追加し、トラックの検証内容を維持した。
- タスク3コミット: `a1dd2bc`。
- タスク4: 初稿では競合確認後の適用、収集の状態遷移、解放までの抑止が未完成だったためコミットせず、新しいLunaセッションで完成。個別の置換対象、複数コマンドとの復帰競合、mouseのみの収集取消、window失焦/復帰、repeat可能コマンドによる解放前後の検証をレビューした。`npm run typecheck`、`npm run lint`、interaction 113件、appearance 192件、runtime 272件、files E2E 27件、editing E2E 55件、appearance E2E 48件、playback E2E 12件が通過。最後の判定集約と全体復帰の無効化後もtypecheck/lint/settings E2E 14件が通過。主担当が1280px/720px幅の表示と `git diff --check` を確認済み。
