# 麻雀中毒 JONG-KEY 引き継ぎメモ — 卓モードのお試しの数え方（DEC-075・rev.3 16版目）（2026-10-23）

- From: Claude Code（tracker の作業フォルダから jong-key の文書だけを触ったセッション）
- To: 次の Claude Code のセッション（新しいチャット）
- 凡例: 各項目に［確定］／［未確定］を付ける。**［未確定］は実装禁止**。事実には [VERIFIED]／[REASONED]／[ASSUMED]
- 前の引き継ぎ: `JONGKEY_handover_claudecode_20261022.md`（DEC-066〜074・個人プラン先行の前提。最後の「新しいチャットはここから」が今も前提）

## 0. 新しいチャットはここから

1. `git pull`（`../mahjong-tracker`・`../mahjong-live` も `git fetch` で ahead/behind を確かめる）
2. 決まっていること: **DEC-001〜075**。グループの設計は **rev.3 16版目**（相互レビュー C16・F16 反映済み）。検証 **335/335** [VERIFIED: PGlite 0.5.8・`docs/30_データ仕様/検証/rev3_postgres_scenarios.mjs` の冒頭の手順]
3. **TBD-020 はすべて解消**（1・2・4・6＝DEC-071、3・5・7・8＝DEC-075）。次の番号は **DEC-076・TBD-023**

## 1. このセッションで決めたこと［確定］（中身は台帳の DEC-075 が正）

- お試しは「お試しで開いた卓（`live_tables.trial`）の半荘をサーバが新しく受けたとき」に数える。有料で開いた卓・手入力・訂正・再送は数えない。DEC-071 決定3 に注記（印は数え方のため。実況の話は変えない）
- 数えた分はゴミ箱・物理削除で戻さない（`table_trial_uses` は半荘への外部キーを持たない）
- 上限を超えて届いた半荘は記録として受け、詳しい実況は作らない。実況の画面は `trial_over` で理由を出す
- 8半荘目の終局で［個人プランにして続ける］［卓を終える］。買えば同じ卓で続け、実況は買った後の半荘から（半荘ごとに保存のときに `hanchans.table_detail` を決めて後から変えない＝Codex ALT-01）
- お試しは卓モードだけ（`is_paid()` に入れない＝広告は出る・分析は付かない）
- 退会して作り直すとお試しが戻る・購入の反映の遅れで1半荘使う → どちらも割り切る
- 費用は1人約 ¥0.3（悪い場合 ¥1.6）[REASONED]

## 2. 変えたファイル

| ファイル | 中身 |
|---|---|
| `docs/00_プロジェクト管理/04_決定事項.md` | DEC-075（決定1〜8）・TBD-020 解消・DEC-071 の注記 |
| `docs/30_データ仕様/32_グループの設計_rev3.md` | 16版目（§3 `live_tables.trial`・`hanchans.table_detail`・`table_trial_uses`／§3b 判定・お試しの数え・人の鍵〔2つの引数・`TRIAL_LOCK_CLASS`〕・`table_trial_status`・`commentary`・`commentary_status`／連鎖の表／§5 の28） |
| `docs/30_データ仕様/31_データ棚卸し表.md` | D-61 |
| `docs/30_データ仕様/検証/rev3_postgres_scenarios.mjs`・`rev3_postgres_result.txt` | 判定の写し・数えの写し `table_trial_on_save`・「28」。20 の「無料の持ち主は卓を開けない」は「お試しを使い切った持ち主」に |
| `docs/90_開発管理/codex-reviews/2026-10-23-01-rev3-v16*`・`LEDGER.md` | 依頼文・Codex と Fable の原文・裁定（C16・F16） |

## 3. 未確定・未検証

- ［未確定］画面の文（「お試し 残り N 半荘」・8半荘目の終局の案内・`trial_over` の文）
- [ASSUMED] RPC（`save_hanchan`・`commentary`・`commentary_status`・`table_trial_status`）は未実装。検証は表・判定の関数と数えの部分の写しまで
- 試していない: 同時に2つの保存が残り1を見る場面（人の鍵）・`save_hanchan` の「保存済み」の照合（PGlite は1接続）
- 壊して落ちるか [VERIFIED]: 印を付けない・有料の卓も数える・途中で買っても対象にしない・実況で対象を見ない・上限を見ない・`is_paid` にお試しを入れる・半荘への cascade の外部キー→ レビュー反映後の形で 16・2・2・3・5件 ✗（`is_paid` は反映前に13件・cascade は1件）。生き残り1件: 再送の確かめを `on conflict do nothing` だけにしても同じ動き（どちらも二重に数えない）

## 4. 残りのタスク（順は本人と決める）

1. T1: DEC-063・064（バックアップ）の Edge Function（書き出し・戻す・署名の鍵）を rev.3 へ
2. TBD-006: 保存期間（読むだけのグループの起点・`table_trial_uses` の残し方＝D-61）
3. T5（Supabase を作るとき）・T6（実況の指示文の本番の版）
4. 本人の宿題: TBD-001（法律の質問票）・TBD-002（INPIT へ電話）・TBD-004（シンボル）

## 運用

- このセッションは tracker の作業フォルダから動かした。コミットはパス指定（`.agents/`・`tools/llm-compare/results/dry-run-empty.json` は別の作業の未追跡ファイルで触っていない）
- Codex は `-m gpt-6-astra`（回す前に本人の了承）。今回 100,354 tokens

## 追記（同日・T1＝バックアップを rev.3 17版目へ。DEC-076）

- 決まっていること: **DEC-001〜076**・rev.3 **17版目**（相互レビュー C17・F17 反映済み）・検証 **383/383** [VERIFIED: PGlite 0.5.8＋pgcrypto]。次の番号は **DEC-077・TBD-024**
- ［確定］DEC-076: 署名は DB の関数（`export_group_backup`・`restore_group_backup`。鍵は Vault・HMAC-SHA256）・ゲートに1つでも通らなければ全部戻さない（スコアの合計0も見る）・戻した日には実況を作らない（清算を解いて足しても）・消したグループと読むだけのグループは書き出せない・暗号化しない・上限（20MB）を超えたら書き出さずに知らせる・版は全部書き出す・戻すのは1人1日5回まで。CSV は DEC-016 決定4 の持ち出し、個人のバックアップは端末で組み立てる
- ［未確定］TBD-023（グループを作る数の上限）・§3f の［案］（ファイルの形・鍵の名前・鍵の替え方・ステージングと本番で鍵を別に・画面の文）
- 未検証: rev.3 §5 の30（Vault を security definer から読む・PostgREST の本文の大きさ・既定の権限で `revoke` が外れたままか）。同時の送り直し（要求の ID の鍵）は PGlite の1接続では試せない
- 原文と裁定: `docs/90_開発管理/codex-reviews/2026-10-23-02-rev3-v17*`・`LEDGER.md` の C17・F17。Codex 100,844 tokens
- **残りのタスク**: TBD-006（保存期間）・TBD-023・T5（Supabase を作るとき。§5 の10・14・17・21・30）・T6（実況の指示文の本番の版）・本人の宿題 TBD-001・002・004

