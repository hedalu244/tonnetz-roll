# 02: 状態別配色の契約と全体プリセット

## 契約

plan.md 第7.10・8.4節。今回はconfig・純粋style・defaults・それらの契約テストまで。新しいUIと背景SVGは次タスクとする。

## 公開型と設定

- `ColorModulation`: readonly `lightnessScale`/`lightnessOffset`/`chromaScale`。係数0〜2、オフセット−1〜1。部分パッチはオブジェクト全体を置換し、不完全な値は拒否する。
- AppearancePreferences/Patch/ResolvedAppearanceへ `dimOutOfScaleKeys`、`outsideScaleChromaRatio`、`idleModulation`、`glowModulation`、`backgroundTintOpacity` を追加。既存の減光L比等は保持。
- AppConfigをv3へ。v1/v2を受け、既存の値は保持し追加だけ補完する。未知版は従来どおり拒否。defaults/fixtures/保存契約の版を揃える。
- 既定は両変調が(1,0,1)、鍵減光ON、スケール外彩度比1、背景着色0.12。他の値は従来を保つ。
- `NoteAppearance = Omit<AppearancePreferences, 'themePreset' | 'themeOverrides'>`、`NoteAppearancePreset = 'classic' | 'pitch-lightness' | 'track-lightness'`、`NoteAppearancePresets = Readonly<Record<NoteAppearancePreset, NoteAppearance>>` を公開。
- `resolveNoteAppearancePreset(preset, presets): Result<NoteAppearance, readonly ConfigIssue[]>` を公開。注入された値を検証し、不正ID/値を拒否、返却値をdeep freezeする。展開値をAppearancePatchとして1回適用できる。テーマを含めない。
- `createNoteAppearancePresets()` をdefaultsから公開する。classicは既定の音設定。後二者は五度圏順12色相(L .74/C .13/H 25開始)、idle (.65,0,.55)、glow (.25,.75,1)、背景 .12、両減光ON、L減光 .7/C減光 .8、velocityなしと従来の最小比。pitch-lightnessはピッチクラス源、track-lightnessはトラック源。数値の正本はdefaultsに置く。

## 純粋な色計算

- 変調はLの線形変換＋0〜1 clamp、Cの乗算、H/alpha保持。`resolvePitchClassStyle`: palette→idle→鍵減光がONで外ならL/C減光→label。
- `resolveNoteStyle.fill`: source→velocity→ノート減光→選択強調。`.glow`: source→velocity→glow変調→ノート減光→発光段階強調。fillとglowを独立に算出する。labelは実際に発光へ使う色に従う。既存の選択・opacity・代表音規則を保つ。
- 不正な変調・比率の公開style入力はInvalidStyleInput等の既存codeで拒否する。DOM/CSS依存を加えない。
- 有限の入力Cでも変調乗算がInfinityになる場合はInvalidColor等で拒否し、非有限色を返さない。
- 起動は不正項目を補完しdiagnostics、patchは全体拒否。入れ子の未知キーも診断。現在の値・入力を変更しない。

## 検証

C10でv1/v2→v3、保存復元、境界/非有限/未知キー、原子的拒否と部分更新保持、独立スイッチ、L/C/H/alphaの既知値、clamp、fill/glowの独立、presetのテーマ不変と全音項目上書き・再適用を確認。性質テストは恒等変換、減光OFF、L/C非負等の独立した性質を確認する。組込みpitch-lightnessの同一PC/同一所属で発光Lが通常Lを十分上回ること、classicが無彩色通常と有彩色トラック発光を保つことを確認する。スケール内外双方・両テーマ・velocity端点も考慮。

`npm run check` を通す。既存UIを壊さない。必要なfixturesと版に従うE2Eの更新も対象だが、無関係な実装を広げない。コミットせず親へ報告する。
