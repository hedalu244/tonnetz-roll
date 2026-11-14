# リファクタリングの候補

コード全体の整理(2026-11-13)と P3C の範囲の整理(2026-11-14)で見送ったものと、後で扱うものを記録する。扱ったら行を消す。

| 場所 | 問題 | 案 |
| --- | --- | --- |
| `src/core/model` の `ScaleDefinition.fifths` | `number` なので、-7〜7 以外の値を型で禁じない。pitch・timeline・runtime がそれぞれ実行時に範囲を確かめている | -7〜7 の literal union にし、計算で作る箇所は1つの型ガードを通す。音高・場面・runtime へ波及するので、単独のタスクで扱う |
| `src/core/pitch` の `pitchOffset` | 契約の引数は半音だが、実装は格子の整数ステップとして扱うので、非12平均律では半音にならない。いまの編集は12平均律だけなので表に出ない | P4 で非12平均律の編集を設計するときに、半音か格子のステップかを決め、名前か挙動をそろえる |
| `src/application/scene/scene.ts` の `createSceneBuilder` | `memoizeLast` で包んだ描画関数が長い位置引数を取る(`buildVelocityStems` は13個)。同じ型の引数の順を取り違えても型で気づけない | 各描画関数を名前つきの入力 DTO にする。`memoizeLast` は引数ごとに参照を比べるので、memo の鍵(個別の参照)と描画関数の入力を分ける。scene のすべての部品に及ぶので、単独のタスクで扱う |
| ベロシティの棒の描画の数値 | `src/ui/editor/VelocityRegion.tsx` の先端の円 `r={3}`、`src/application/scene/velocity.ts` のプレビューラベルの `x + 4`・`area.y + 11`・`y - 4` が直書き。ラベルの位置は文字の大きさに依存する | `ViewConfig` の描画の値にするか、ラベルの文字の大きさから式で導く。ロールのプレビューラベルの置き方と揃える |
| `src/runtime/pointer-gesture-start.ts` の `beginNoteEdit` | ドラッグの操作の種類(`resize-left` など)からノートのジェスチャの種類(`resize-start` など)への対応を、入れ子の三項演算子で書いている | 対応の表(`Record`)か、操作の種類の `switch` にする |
| `tests/e2e` の要素の座標の補助 | `boundingBox()` が `null` なら失敗させる処理と中心座標を求める処理が、glow・indirect-input・keyboard-appearance・navigation・selection・area-resize の各 spec に別々にある | `tests/e2e` の共有の補助(`layout-geometry.ts` を広げる)に `boundsOf`・`centerOf` を置き、各 spec から使う |
