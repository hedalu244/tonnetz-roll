# Tonnetz Roll エージェント向け作業規約

トネッツ図とピアノロールを組み合わせた MIDI エディタ。

- 要件の正本: `memos/concept.md`
- 仕様: `memos/spec.md` (旧 plan.md 第1・3・5節)
- 基本設計: `memos/design.md` (旧 plan.md 第2・4・6・8節と、発音とMIDI機器の第13節)。最終的に残る設計と現時点の未実装フラグだけを置く。確認手順・実装順・検証課題は `memos/plan.md` で管理する。
- 公開 API 契約: `memos/contracts.md` (旧 plan.md 第7節)
- 状況・作業順・作業の原則・未合意の判断: `memos/plan.md` (旧 plan.md 第9〜12節)。節番号は旧番号を維持する。P4以降の作業は通し番号(P4〜P12)で、未実装の設計には各文書で番号を付ける。
- リファクタリングの候補: `memos/refactoring-todo.md`
- 指示に含まれない仕様変更はしない。`concept.md` はユーザー管理文書であり編集しない。`memos/tonality.md` は不採用案の記録で、実装根拠にしない。

## 進め方

- 1セッション1タスク。指示された範囲だけを実装する。範囲外の機能、将来用の空実装、使わない抽象を足さない。
- 実装順とテストの進め方は `tests/README.md` に従う。
- コミット、push、ブランチ操作、ステージはしない。レビュー担当またはユーザーが扱う。
- 指示と計画が食い違うときは指示を優先する。計画にない判断が必要なら、計画の意図に最も近い案で進め、報告に書く。
- 検査を通すためにテストを弱めない。`any`、`@ts-ignore`、`eslint-disable`、`.skip` で逃げない。どうしても必要なら理由を報告する。
- シェルでソースを書き換えない。ファイル編集ツールを使う。

## 依存の向き

矢印は import の向き。`npm run lint` が検査する。

- `core` → `core` のみ。React・DOM・Web Audio・タイマー・現在時刻・乱数に触れない。
- `application` → `application`, `core`, `ports`
- `ports` → `core`
- `adapters` → `ports`, `core`
- `runtime` → `application`, `ports`, `core`
- `ui` → `application`。`core` は型だけ。
- `composition` → すべて

各モジュールの外からは `index.ts` だけを import する。パスエイリアスは使わず相対パスで書く。

## コードの書き方

- 公開関数は `Result` を返し、想定内の失敗で例外を投げない。エラーは機械判定できる `code` を持つ。
- 公開 DTO は深く読み取り専用。外部状態・時刻・乱数・ID は引数で受け取る。
- 設定値は `src/composition/defaults.ts` に集める。基本設計 `memos/design.md` 第8節を参照。
- コメントは少なく、日本語で「なぜ」だけを書く。何をしているかの説明は書かない。
- 識別子は英語。UI の文言は日本語。

## テスト

- `tests/contracts/`: 公開 API の振る舞い。ファイル名は `c02-pitch.test.ts` のように契約番号から始める。
- `tests/properties/`: fast-check による数学的性質。
- `tests/e2e/`: Playwright による重要な操作経路。
- 期待値は既知の値か独立した数学的性質で書く。実装と同じアルゴリズムをテスト側に書かない。
- テストの入力は deep freeze して渡し、入力を変更しないことも確かめる。
- 検査範囲、コマンド、master へ送る前の条件は `tests/README.md` に従う。

## 完了報告

最後の報告は次の項目だけを短く書く。

1. 実装したもの (主なファイルと公開 API)
2. 計画や指示と異なる判断、計画にない判断とその理由
3. 未解決の問題、既知の制限
4. 実行した検査コマンドとその結果 (通過件数)
