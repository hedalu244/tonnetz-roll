# 03: スケールとピッチクラスを背景へ反映する

## 契約

plan.md 第3.1・7.6・8.4節。ピアノロールの背景は各時刻のスケール所属で明暗を選び、変化点で時間分割する。トネッツ背景は表示tickの断面を使う。テーマ行色の上にPC色を薄く重ねる。

## 詳細設計

- configに `RowStyle = Readonly<{ fill: OklchValue; tint: OklchValue }>` と `resolveRowStyle(input: PitchClassStyleInput, appearance): Result<RowStyle, StyleError>` を追加。fillは所属によるtheme.rowLight/rowDark、tintは元のPC色でalphaにbackgroundTintOpacityを掛けたもの。idle/glow/velocity/減光スイッチの影響を受けない。
- SceneのPitchRowは音高の幾何とblack(鍵形状用)を保持し、表示tickの `inScale`/`style: RowStyle` と、`colorSegments: readonly SceneRowSegment[]` を追加。SceneRowSegmentは `from`/`to`/`rect`/`inScale`/`style`。これらをindexから型公開する。
- ロールの可視時間範囲を `scaleSegments` で分割し、各行で所属を解決する。可視左端の先行イベント・空map・途中初指定・境界ちょうど・横スクロール/ズームを扱う。rectは可視範囲にclipし、0幅を作らない。区間列挙をノート数や行数の分だけ繰り返さない。
- トネッツ背景は行の断面styleを使い、ロールはcolorSegmentsを使う。fillの矩形とtintの矩形を重ね、どちらも入力を遮らない。グリッド・音高帯・辺・ノートの下に描く。geometry/hitTestは従来の1行/1音のまま。
- 新しいstyle計算は既存の本/サブ/半発光・鍵帯にも反映されていることを確認する。代表音・優先順位・形状を変えない。labelが背景/発光の変化で不整合なら実際の塗りに合わせる最小の修正を行い、報告する。
- 特に鍵ラベルは現行UIが非発光のlabel色を固定している。暗い通常色＋明るい発光のプリセットでもラベルが読めるよう、Sceneの発光styleのlabelを必要な層で参照し、通常/本発光/半発光で確認する。
- メモ化の入力にscaleMap/appearance/timelineDefaults/viewport/displayHeadの必要な値を含め、古い背景を残さない。空データと表示範囲だけを処理する方針を保つ。

## 検証

C06でC major→F majorのB/Bbの所属反転、境界rect、非表示範囲の点、先行/不在のスケール、トネッツの停止/再生/プレビューヘッド、入力不変、当たり判定不変を検証。C10でtint 0/1・alpha乗算・変調独立と不正値を検証。E2Eで変化点の前後の背景と着色、テーマ切替、スクロール/ズーム後も継続することを確認する。既存の単一piano-rowを前提にするテストは幾何の基準要素を保つか意味的な選択へ直し、検証内容を維持する。

`npm run check` と `npm run test:e2e` を通す。コミットせず親へ報告する。
