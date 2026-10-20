# 設計レビューの依頼: jong-key rev.3 の7版目（DEC-023〜031）

- 日付: 2026-10-20
- 対象: `C:\Users\tgppc\Documents\GitHub\jong-key\docs\30_データ仕様\32_グループの設計_rev3.md`（jong-key `2adfada`）。6版目（レビュー済み・`3b0d0cb`）からの差分は `git -C C:/Users/tgppc/Documents/GitHub/jong-key diff 3b0d0cb 2adfada -- docs/30_データ仕様/32_グループの設計_rev3.md`
- 種別: 設計（plan）レビュー。コードは無い
- 裁定先: Claude Code（jong-key の文書担当セッション）。確定は本人
- 保存先の断り: 6版目までの原文は tracker `docs/codex-reviews/` にあったが、今回は jong-key の `docs/90_開発管理/codex-reviews/` に置く（このセッションは tracker を書かない約束）

## 何が変わったか

6版目の後に本人が決めたこと（jong-key 台帳 `docs/00_プロジェクト管理/04_決定事項.md`。Grep で節を取る）:

- 6版目の後・7版目の前に足した小さい所（まとめてレビューしていない）: DEC-018 決定5（`join_group` の人数の上限）・DEC-019（`ai_commentary_usage.kind`）・DEC-015（`save_hanchan` の無料の制限を消した）・DEC-021（実況）
- **DEC-023**: 賞は tracker の自動計算を引き継ぐ。単位は P・点・チップ（P も初期版で出す）
- **DEC-024**: 打った記録は自動で保存。その日の終わりは［清算］（＝締め・`closed_at`）。押し忘れは自動で清算。記録はアカウントに付く
- **DEC-025〜027**: ルールの型は「一般」の1つ・画面の振り分け（レートは主）・途中流局は種類ごと（九種九牌・四風連打・四家立直・四槓散了）と本場
- **DEC-028**: 自動清算は対局日の翌朝6時（JST・サーバの時計）かつ最後の保存から6時間。手入力は半荘ごとに自動保存（ゲートを通らない打ちかけは端末だけ）。消した半荘・日はゴミ箱に30日。清算より前に打った半荘は清算の後に届いても受け「後から届いた」と残す
- **DEC-029**: 清算を解けるのはその日を記録した人（手入力の日は `sessions.created_by`・卓の日は `live_tables.started_by`）。サークルプランのグループは持ち主だけ。記録した人がいなければ持ち主
- **DEC-030**: 後から届いた半荘の判定は、端末の打ち終えた時刻をサーバの範囲（対局日の0時〜清算の時刻・受けた時刻より未来でない）で挟む
- **DEC-031**: 収支（スコア×レートの P）を出す。案は保存せず表示のときに版から出す
- 未決: TBD-015（自動清算の仕組み〔pg_cron か定期の Edge Function〕・最後の保存に数える操作・清算を解いた日・進行中の卓・知らせの宛先・ゴミ箱の細部・削除の通知・清算の後に受ける上限）・TBD-016（精算の事実・賞をサーバが計算するか）

7版目で変えた所: 新しい §3d／`session_events` の表／`sessions` の `closed_kind`・`closed_by`・`last_saved_at`・`deleted_at`・`deleted_by`／`hanchans` の `received_at`・`deleted_at`・`deleted_by`／`hands.abort_kind`／`hanchan_awards.unit` に `p`／`live_tables.received_at`／§3b の `save_hanchan`・`correct_hanchan`・`reopen_session`・`delete_*`・`restore_*`／§3 の連鎖の表（ゴミ箱・完全削除・退会の set null）／§2 の1・§4 (1)(5)(7)・§5 の21・22・§6

## 自己チェック（依頼する側。✓/✗＋根拠）

| # | 項目 | 結果 | 根拠 |
|---|---|---|---|
| 1 | 新しい `auth.users` を指す列が全部 set null で、退会の連鎖の一覧に載っている | ✓ | `closed_by`・`sessions.deleted_by`・`hanchans.deleted_by`・`session_events.actor_user_id` を §3 の退会の行に足した |
| 2 | 物理削除（グループ）とゴミ箱の完全削除の順が外部キーの向きと合う | ✓ [REASONED] | `session_events`→`sessions`→`live_tables` の順で書いた。PGlite で流していない |
| 3 | 7版目の DDL を PGlite で流した | ✗ | 6版目の 102/102 には入っていない（§5 の22） |
| 4 | §3b の読める表に新しい表を足した | ✓ | `session_events` を「所属している人」に |
| 5 | 6版目の「締めた後は受けない」の記述を全部変えた | ✓ | grep「締めを解いてから」「REV-PLAN-041」「自動では締め」で残りを確かめた |
| 6 | 自動清算の定期の仕事が §3b のロックの順・消されたグループの約束に従う | ✓（文だけ） | §3b の for update の一覧に足した |
| 7 | Supabase で pg_cron・定期の Edge Function が使える | ✗ [ASSUMED] | §5 の21 |
| 8 | `closed_at` と `closed_kind` の CHECK が reopen（両方 NULL に戻す）と矛盾しない | ✓ [REASONED] | |

## 読む資料

1. 対象（上）。とくに §3 の連鎖の表・`sessions`・`hanchans`・`session_events`・§3b の `save_hanchan`・`reopen_session`・`delete_*`・§3c の末尾・§3d・§4 (1)(5)
2. 台帳の DEC-011・DEC-012・DEC-023〜031・TBD-014〜016（Grep で節を取る。全文は読まない）
3. 棚卸し表 `docs/30_データ仕様/31_データ棚卸し表.md` の D-21・D-28・D-33〜35・D-41・D-43
4. 必要なら6版目のレビューの原文と裁定（tracker `docs/codex-reviews/2026-10-18-06-*.md`・`LEDGER.md` の 2026-10-18 の行。読むだけ）

**読まないもの**: tracker の `backups\` 配下（本番の書き出し・バックアップ。`*.sql`・`*.json`）は一切開かない・集計しない。`.dev.vars`・`.env*` も開かない。**どのリポジトリのファイルも変更しない**。

## 見てほしい観点

1. **DEC-023〜031 との食い違い**: 本文に古い前提（自動では締めない・締めた後は受けない・金額を持たない・持ち主だけが解く）が残っていないか
2. **自動清算**: 条件（翌朝6時 JST かつ最後の保存から6時間）の SQL の書き方・`played_on` の決め方との関係・`last_saved_at` を進める操作の抜け・清算を解いた後・進行中の卓・並行（保存と自動清算がぶつかる）
3. **清算の後に届いた半荘（DEC-030）**: 判定の穴（端末の時計・清算を解いてまた清算した日・手入力の日が端末だけにあって後から届く・`client_hanchan_id` の再送）・`session_events` との整合
4. **清算を解ける人（DEC-029）**: 「サークルプランのグループ」の判定（期限内のプランの有無）・記録した人の判定（`created_by`／`started_by`・NULL・所属していない）・手入力と卓が混ざった日（卓の日に持ち主が手入力で足した場合の「記録した人」）
5. **ゴミ箱**: 日と半荘の二重の印・集計の view・完全削除の順・Realtime の削除の通知・戻すときの条件・30日と清算の関係
6. **賞・レート・収支**: `hanchan_awards.unit` の `p` とゲート（単位ごとの合計0）・点の賞と `score` の二重計上・収支を保存しない案の再現性（版が変わらない前提）
7. **6版目の後の小さい追加**（上の DEC-015・018・019・021 の所）
8. 検査の穴: §5 の22 で PGlite に足すべきシナリオの案

## 出力形式

`[P1/P2/P3] タイトル — 節（§・表・RPC 名）`、何が起きるか（再現の筋）、直し方の案。指摘が無ければ「指摘なし」。総評は不要。
