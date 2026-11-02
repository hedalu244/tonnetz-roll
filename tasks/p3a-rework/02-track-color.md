# 02: トラック色を曲のメタデータへ加える

## 公開契約

plan.md 第3.9・5・7.8節。core/modelに深readonlyのOklchColor(l/c/h/alpha)とColorError、makeOklchColor(unknown): Resultを公開する。L/alphaは0〜1、Cは非負、Hは有限値を[0,360)へ正規化。不明な色成分・不足・非有限値を拒否する。application/configのOklchValueはこの型を再公開し、二重定義を残さない。設定境界のdiagnostics生成と、coreの値検証は責務を分ける。

Trackにrequiredなcolor: OklchColor | nullを追加し、colorIndexを自動色の番号として保つ。Project.schemaVersionとJSON envelope.formatVersionは5。新規・MIDI読込はcolor:null。JSON v1〜v4の曲は保持し、v4→v5で各Track.color:nullを補う。未知版は拒否する。

## 詳細設計

- model validation、editのset-tracksの同値判定・検証・所有権、defaults、SMF importer、fixturesのTrack生成箇所を揃える。明示色をdeep clone/freezeし、入力参照を変更・凍結しない。
- JSONで明示色を往復し、無効色を拒否する。旧v3→v4移行中のvalidateProjectが現行schema版を仮定する点に注意し、既存の調号移行を壊さない。
- MIDI書出しは色イベントを作らず、色だけを変えた同じ曲から同じMIDIバイト列を得る。再読込はcolor:nullでよい。
- EditorIntentにset-track-color(trackId, color|null)を加え、makeOklchColorで検証してset-tracksで1編集。未知ID・無変更はProject/履歴不変、不正色は通知して不変。Undo/Redo・dirty・autosaveへ接続する。色だけでヘッド・選択・音・再生予約を変えない。
- application/configへresolveTrackColor(track, theme): Resultを公開。明示色を優先し、nullなら既存notePalette[colorIndex % length]を使う。テーマのpalette名はタスク03でtrackPaletteへ揃える。
- このタスクでは現行NoteStyleInputへ実際に使用するtrackColorオプションを加え、Sceneから明示色を渡せるようにする。トラック色モードではその色を優先し、null/不在は既存index経路を使う。03の最終モデルでは解決済みtrackColorのみへ整理する。
- TrackRowにも色を出し、一覧の色帯が明示色へ追随する最小の描画変更を行う。色を編集するUIは04。

## 検証

C01/C04/C08/C09/C10/C12で値の境界、正規化、入力不変、JSON新旧の往復と不正色、MIDIへの不出力、明示色/自動色/テーマ変更、Undo/Redoと1編集、同値更新、不正/未知ID、未保存とautosave、色だけで発音予約が変わらないことを検証する。既存ファイル移行の検証を弱めない。単色/PCの色源がトラック色変更に影響されないことも確認する。

npm run check と npm run test:e2e を実行。親へ報告し、コミットせず待機する。
