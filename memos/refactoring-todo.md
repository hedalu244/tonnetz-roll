# リファクタリングの候補

整理で見送ったものと、後で扱うものを記録する。扱ったら行を消す。作業の番号が付いたものは、その作業で扱う([plan 第10.2節](plan.md#section-10-2))。

| 場所 | 問題 | 案 |
| --- | --- | --- |
| `src/core/model` の `ScaleDefinition.fifths` | `number` なので、-7〜7 以外の値を型で禁じない。pitch・timeline・runtime がそれぞれ実行時に範囲を確かめている | -7〜7 の literal union にし、計算で作る箇所は1つの型ガードを通す。音高・場面・runtime へ波及するので、単独のタスクで扱う |
| ベロシティの棒の描画の数値 | `src/ui/editor/VelocityRegion.tsx` の先端の円 `r={3}`、`src/application/scene/velocity.ts` のプレビューラベルの `x + 4`・`area.y + 11`・`y - 4` が直書き。ラベルの位置は文字の大きさに依存する | `ViewConfig` の描画の値にするか、ラベルの文字の大きさから式で導く。ロールのプレビューラベルの置き方と揃える |
| `src/application/interaction/gesture-types.ts` のノートの編集の開始値 | リサイズの `targets` が空でもよく、`grabbedId` が `targets` に含まれることも型で保証しない。移動の `grab` の対象も `targets`・`timelinePoints` に含まれるとは型から分からない。reducer は毎回 `find` し、見つからなければ何もしない | リサイズは空でない組(`readonly [NoteEditTarget, ...NoteEditTarget[]]`)と掴んだ対象そのものを持つ。移動のノートの掴みも ID ではなく対象を持つ。変化点だけの移動は空のノートの列を許す。runtime の開始と契約テストに及ぶので、単独のタスクで扱う |
| `src/application/scene/scene.ts` の `sameEditorAreaPreferences` による正規化 | 描画用の配置は部分の共有(`createPartSharing`)で前の参照を引き継ぐのに、公開の `geometry`(表示)は、トラック一覧の3項目だけが違う layout を同じとみなす正規化で参照を保っている。同じ目的の仕組みが2つある | 公開の `geometry` も部分の共有に通し、正規化と `application/editor/layout.ts` の `sameEditorAreaPreferences` を消す。`c06-scene-builder.test.ts` の `reuses editor scene sections when only track panel layout changes` が確かめる参照の維持を保つ |
| `src/application/scene/hit-test.ts` のポインタの移動ごとの当たり判定 | 時間軸の変化点は全件を filter・sort、ベロシティは全棒を map・filter・sort、ピアノロールは全ノートを filter・reverse し、移動ごとに中間の配列を作る。計算量は件数に比例するままで、確保だけが無駄 | 1回の走査で最良の候補(重なったノートは候補の列)を直接集める。距離・選択・描画順の優先の規則は今のとおり |
| `tests/properties/c10-mouse-bindings.test.ts` の `grouping default pointer places preserves every resolution` | 単独で約4秒掛かり、Vitest の既定の上限5秒に近い。並行の負荷で時間切れになったことがある(2026-11-17) | 試行の数か生成する割当の大きさを絞るか、この試験だけ上限を明示する。性質の網羅を落とさない範囲を確かめてから扱う |
| `src/application/transport/transport.ts` の `passthroughMessages` | 先読みの区間ごとに全トラックの全保持イベントを走査し、イベントごとに tick を秒へ変換する。CC やピッチベンドの多い曲では、25 ms ごとの先読みのたびに件数に比例した計算をする | 計画(`buildPlan`)と同じく、保持イベントを音声時刻の順に並べた列を再生の状態に持ち、区間の範囲を二分探索で取り出す。計測してから扱う(plan 第10.3節の原則8) |
| `src/runtime/midi-output.ts` の予定の走査 | ノートオフの予定の確かめと同じ音の重なりの確かめが、全 voice を毎回平らに並べて走査する | チャンネル・ノート番号ごとの索引と、ノートオフの時刻の順の列を持つ。voice の数が問題になってから扱う |
