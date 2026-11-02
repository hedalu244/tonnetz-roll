# 04: トラック色の共通ピッカーと最終UX確認

## 範囲

01のColorField、02のset-track-color、03の新しい色源モデルを接続する。plan.md 第3.9・8.4節。

## 詳細設計

- TrackPanelの並べ替え用の色帯はドラッグ操作を保つ。別のラベル付き色見本buttonで共通ColorFieldを開き、独自の色入力や別実装を作らない。折畳み時も既存操作と衝突させない。
- 見本の表示色はapplication/configで解決したTrackRowの色を使い、UIでpaletteの剰余計算を重複させない。TrackRowは明示色の有無/自動色へ戻せる情報も持つ。
- 色源を参照するnotes/glow、一覧の色帯へ、確定したトラック色が一貫して反映される。単色/PCの対象を変更しない。themeを変えても明示色は保ち、自動色だけtheme.trackPaletteに追随する。
- 「自動色に戻す」でcolor:null。colorIndexを再採番しない。
- 共通ColorFieldに必要な確定コールバックを加え、設定画面は従来の即時onChange、TrackPanelは途中のlocal draftと確定を使い分ける。rangeを動かしている間はピッカーと見本だけをpreviewし、pointerup/key操作終了で最後の値を1回のset-track-colorへ送る。数値は失焦/Enterで1回。連続同値と確定後のblurで履歴を重複させない。
- Escape/外側クリックはピッカーを閉じ、確定済みの色を取り消さない。未確定のrange draftは確定せず捨てる。キャンセル/閉じる/再表示時に古いdraftを残さない。曲全体の未確定色preview用のruntime状態は増やさない。
- rangeのpointercancel/予期しないcapture喪失も未確定操作の取消とする。キーボードのキーリピートはkeyupまでを1操作とし、数値欄への移動や別見本への切替で未確定rangeを数値確定と誤認しない。確定済みの後のblurは履歴を増やさない。
- 再生フレーム等でTrackRowが同じ色の新しい参照へ作り直されても、操作中のdraftを消さない。正本の色成分や対象IDが変わった場合、閉じた場合、取消時に同期する。オブジェクト参照だけのeffect同期へ依存しない。
- modal外のトラックpickerでも、数値/rangeのキー操作や見本のSpace/Enterをエディタの再生・ノート編集へ誤配送しない。共通部品のEscapeによる見本へのfocus復帰を保つ。
- トラック色は曲編集なのでJSON/autosave/Undoへ、配色設定はAppConfigだけへ保存される。実際のGUIから両者の境界を確認する。

## 検証と目視

E2Eでトラック追加・色pickerのnumeric/range・1操作1Undo・Redo・自動色復帰・並べ替えとの独立・JSON保存/再読込・MIDI色非出力・notes/glowの反映を確認する。色を変えても再生を止めず、音の予約を作り直さないことはC12で保証。単色/PCモードのノート色は不変。共通pickerのfocus/画面端/C>0.4も保つ。

親の目視レビュー用に、スケール重視の標準、カラフルな分析、keyboardとtonnetzを別の色源にした画面、ノートと発光を別色源にした画面、トラック色picker、popup内の数値入力を一時フォルダへ撮影し、絶対パスを先に報告する。画像はリポジトリへ加えない。

npm run check と npm run test:e2e を通し、親へ4項目で報告。コミットせず待機する。
