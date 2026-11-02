# 03: 対象別の配色モデルと設定画面

## 範囲と順序

plan.md 第3.4・7.6・7.10・8.4節。公開型→契約テスト→設定/純粋計算→Scene→設定UIの順に、一貫する新モデルへ変更する。旧モデルの互換alias・平坦な共有設定・暗黙のPC着色を残さない。旧UIを動かすための仮実装は作らず、このタスク内で消費側を接続する。

## 型と保存

plan8.4の型を採る。keyboard/tonnetz/backgroundはColorStylePreferences<SurfaceColorSource>、notesはNoteColorPreferences、glowはGlowColorPreferences。同じsource/solidColor/modulation/outsideScale/opacityを持ち、notes/glowだけに必要なvelocity等を追加する。

- sourceは面3対象でsolid/pitch-class、ノートと共通発光でsolid/pitch-class/track。単色のnullは対象別のテーマ既定色への追随。ResolvedAppearanceは設定本体にthemeとsolidColorsの解決済みmapを加える。入力と出力をdeep readonlyにし、入力参照を変更しない。
- ThemeColorsはrowBackgroundとidleSurfaceを使い、rowLight/rowDarkを廃止。ThemeConfig/OverridesはnotePaletteをtrackPaletteへ変更。旧ThemeConfigの発光opacityとpreviewNoteOpacityは新しい対象別設定へ移す。CSSの古いopacity変数も除去する。
- AppConfig v4。v1〜v3はpreferences/keymapを保ち、appearanceを丸ごと標準へ戻してAppearanceResetのdiagnosticを1件。未知版は拒否。旧色項目を推定変換しない。
- AppearancePatchは対象単位の部分更新とoutsideScaleの部分更新を許し、modulationは3成分完全置換。対象外の兄弟値を保ち、未知キー/無効値は全体拒否。startupは不正項目を補完。新しい構造の境界テストを先に用意する。
- L/C scale 0〜2、L offset−1〜1、opacity/alpha 0〜1。outsideScaleも同型のmodulationで、L=1やC=1の恒等調整を許す。overflowを拒否。

## スタイルとScene

- resolveSurfaceStyle(input,target,appearance)を公開し、SurfaceStyleInput/SurfaceStyleで鍵とノードを別ターゲットで解決する。resolvePitchClassStyleの「全てPC」という契約は廃止。
- resolveNoteStyleはfill/outline/label/opacityだけ。新しいresolveGlowStyleはfill/label/opacity/backgroundOpacity。NoteStyleInputはpc/inScale/解決済みtrackColor/velocity/selected/preview、GlowStyleInputはpc/inScale/trackColor/velocity/level(preview/active/selected)。trackColorIndexやNoteStyle.glowを残さない。
- 共通順序はsource→任意velocity→target modulation→任意outsideScale modulation→選択/段階→opacity。色相/alphaは変調で変えない。各対象のmodulation・outsideScaleは他の対象に作用しない。
- GlowStyle.opacityはglow.opacity×surfaceOpacity[level]、backgroundOpacityはglow.opacity×backgroundOpacity[level]。両者のfillは同じ。面は鍵盤・トネッツ・リング、背景はロール/トネッツの音高帯へ使う。通常面は発光の下に残し、発光opacity0で通常ノードを消さない。background通常設定を発光へ流用しない。
- 背景はRowStyle{fill,opacity}だけ。themeの画面背景の上に1色で描き、旧tint二重層を廃止。時間区間と断面のスケール判定・可視clip・ヒットの幾何・memoの参照依存は保つ。
- トラック色の解決は明示color→theme.trackPaletteの順。source=solid/pitch-classならtrackColorを使わない。Sceneのstyle cacheには新しいtarget/track色/段階等を漏れなく含め、古い色を残さない。音・代表ノート・段階優先・オクターブサブ発光の意味は保つ。
- PC色未参照なら、12色を任意に変更してもノート/鍵/ノード/背景/発光の全描画DTOが値として不変。参照の同一性を要求して余分なcacheを作る必要はない。PCによる音高のグループ分け自体は必要なので、サブ発光の意味を消さない。

## defaultsとプリセット

createAppearanceProfiles/resolveAppearanceProfileを用意し、AppearanceProfile/AppearanceProfileId/AppearanceProfilesを公開する。古いNoteAppearance等の名称とresolverは整理して置換する。

- scale「スケールを重視（標準）」: 全対象PC未参照。鍵/ノードsolid null・mod恒等・外ON(L .45/C1)、背景solid null・mod恒等・外ON(L scale1/offset−.04/C1)、opacity1。notes/glowはtrack・mod恒等・外OFF、velocity none。previewNote opacity .42、glow surface preview .45/active1/selected1、背景preview .12/active .22/selected .34。単色の明示値はすべてnull。
- ThemeのidleSurfaceは既存の単色L .86/C .01/H260、rowBackgroundは従来のrowLight。dark/light双方で背景単色nullが追随することを確認。
- pitch-class「ピッチクラスで分析」: 12色はfifths L .74/C .13/H25、鍵/ノードはPCとmod(.65,0,.55)・外ON(.7,0,.8)、背景PC・mod恒等・外ON(.7,0,.8)・opacity .12。notesはPC・mod恒等・外ON(.7,0,.8)、glowはPC・mod(.25,.75,1)・外ON(.7,0,.8)。他は標準。
- track-glow「カラフルとトラック発光」: 分析profileのnotes/glowだけtrackへ変更。
- 標準の12色もfifthsの色分けを保持するが参照しない。PC単体プリセットからmonoを削除し、呼出しでも無効IDとして拒否する。手動で同じ色を設定することは妨げない。
- 全体profileは全5対象・12色を原子的に上書きし、theme/trackPalette/Projectの明示トラック色を保つ。PC単体プリセットは12色だけ。値はdefaults.tsから注入する。

## 設定UI

「全体の配色」→「表示対象」→「共通発光」→「分析用ピッチクラス」の順等で見つけやすくまとめる。テーマは独立。keyboard/tonnetz/background/notesは同じ構成のfieldsetで、対象名・色源・単色見本・スケール外を調整をすぐ操作できるようにする。通常/所属のL/C変調やopacity/velocityは対象名付きの詳細へ畳む。glowは1箇所だけで同じ基本項目と面/背景の各段階opacityを編集する。background glowを背景通常設定の中へ重複させない。

単色の見本は共通ColorFieldを使い、色源がsolidのときに表示する。nullの表示はsolidColorsから得て、sourceやopacityだけの変更でnullを明示色に置換しない。「テーマの既定色に戻す」でnullへ。PCの数値はポップ外に置かず、12色は見本グリッド。単体生成の基準色も01の部品を使う。

対象の基本行は色源・見本・既定への復帰を近接させ、所属調整と詳細を続ける。全体プリセットも選択と適用を同じ行へ置き、通常幅で複数対象を見渡せる密度にする。詳細の3成分や面/背景の3段階は比較しやすく並べ、短い数値欄と対象名付きのラベルを使う。窓幅に応じて折り返し、既定の白いfieldset枠や重複ラベルで視線を散らさない。

## 検証

C10と性質テストは対象独立・未参照PC不変・単色のトラック非依存・任意の対象だけPCを参照・背景所属OFF・ノート/発光独立・全領域共通glow fill/異なるopacityを保証する。旧モデルの結合を期待するテストは新契約に置き換える。C06/C12でSceneの時間区間、断面、サブ/半発光、cache更新、設定変更でProject/履歴/音が変わらないことを確認する。

E2Eで標準と分析profile、各色源、対象ごとの独立切替、nullのテーマ追随と明示単色固定、背景ON/OFF・opacity、共通発光、保存/reload、profile再適用を操作する。期待値は既知値か不変性とし、実装と同じ式をテストへ書かない。npm run check と npm run test:e2e を通す。

設定画面の標準/分析profile、対象ごとの基本操作と折り畳んだ詳細、popup内の数値入力を親が目視できるよう一時フォルダへ撮影し、絶対パスを報告する。画像はリポジトリへ加えない。
