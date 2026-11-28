# テストの実行

## 実装順

公開型と振る舞いの契約を先に決め、契約テストを書いてから最も単純な実装を行う。公開 API の契約テストは `tests/contracts/`、独立した数学的性質は `tests/properties/`、重要な操作経路は `tests/e2e/` に置く。契約番号に対応する名前を使う。

AudioWorklet の中で動く部品(`src/adapters/soundfont/queue.ts` と、port と Worklet の間の `protocol.ts` の型)は、主スレッドの公開の入口から呼べないので、`tests/contracts/c07-soundfont-*.test.ts` から直接 import する。

## 通常作業の検査

- `src/` に変更がない場合はテストを省略できる。ただしテスト定義、runner、依存、設定を変更した場合は、変更した範囲に対応する検証を行う。
- `src/` を変更した場合は `npm run typecheck` と `npm run lint` に加え、関連する unit テストを実行する。画面・CSS・操作に影響する変更では対応する E2E も実行する。
- unit テストは `npm run test:core`、`test:interaction`、`test:appearance`、`test:transport`、`test:io`、`test:runtime` で対象群を選ぶ。個別の `test:contracts` と `test:properties` も利用できる。
- `npm run test:related -- <変更した src ファイル...>` は Vitest の related 機能で、contracts と properties の双方から逆依存するテストを選ぶ。例: `npm run test:related -- src/core/pitch/index.ts`。依存情報の検出対象外や動的依存は選ばれない場合があるため、公開型・core・defaults・ports の変更では関連範囲を広げ、必要なら対象群を実行する。
- 下表の unit 群はテストファイル名による排他的な分類であり、ソース依存まで分離するものではない。公開型、core、scene、defaults など複数群に共有される変更では `test:related` の結果を確認し、必要に応じて複数群を実行する。
- Vitest の related 選択は unit テストだけを対象にする。UI や CSS の影響は拾わないため、画面変更では下記の対応 E2E を明示して実行する。

| unit コマンド              | 対象ファイル名     |
| -------------------------- | ------------------ |
| `npm run test:core`        | C01〜C04、timeline |
| `npm run test:interaction` | C05、C11           |
| `npm run test:appearance`  | C06、C10、defaults |
| `npm run test:transport`   | C07                |
| `npm run test:io`          | C08、C09           |
| `npm run test:runtime`     | C12                |

| E2E コマンド                  | 対象ファイル                                                                                                                                                                         |
| ----------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `npm run test:e2e:appearance` | appearance, appearance-layout, appearance-mixing, keyboard-appearance, glow, toolbar, tonnetz-shape                                                                                  |
| `npm run test:e2e:editing`    | indirect-input, note-edit, selection, navigation, scale, tracks, layout, area-resize, mouse-input, mouse-integration, timeline-lanes, area-display, mouse-keys                       |
| `npm run test:e2e:playback`   | playback, step-input, audio-envelope, soundfont-audio, recording, midi-output                                                                                                        |
| `npm run test:e2e:files`      | project-file, midi-analysis, settings, key-bindings, mouse-start-bindings, mouse-helper-bindings, mouse-binding-conflicts, mouse-binding-input, operation-settings, smoke, demo-song |

Playwright は `4174` の e2e mode サーバーと `4173` の通常サーバーを起動する。通常の `chrome` project は `4174` を使い、`.env.e2e` の `VITE_DEMO_SONG=off` によってデモ起動を無効にする。`demo` project は `4173` を使い、`demo-song.spec.ts` だけを実行してデモ起動を検証する。両サーバーとも CI 以外では既存サーバーを再利用する。

## master へ送る前

master へ送る前には `npm run check:full` を通す。これは `npm run check` と `npm run test:e2e` を実行する。通常作業で毎回 `check:full` や全 E2E を実行する必要はない。作業報告には実行したコマンドと結果を記し、省略した検査があれば理由を書く。

`release` へ送るのは、`check:full` を通した master のコミットだけとする。Pages へ配信するワークフローはビルドだけを行い、検査をしない。リリースで保存形式の版を上げたときは、公開済みの各版の保存データを読む契約テストを足す。手順は [plan.md 第10.7節](../memos/plan.md#section-10-7) に従う。

変更と対応するテスト・文書は1タスク単位にまとめ、無関係な変更を混ぜない。関連検査はコミット単位で済ませ、全件検査は master 統合前に行う。実装エージェントはコミット、ステージ、push、ブランチ操作を行わず、レビュー担当またはユーザーが扱う。
