# 設計レビューの依頼: jong-key rev.3 の8版目（DEC-033〜038）

- 日付: 2026-10-21
- 対象: `C:\Users\tgppc\Documents\GitHub\jong-key\docs\30_データ仕様\32_グループの設計_rev3.md`（jong-key `497f559`）。7版目（レビュー済み・検証済み `3757631`）からの差分は `git -C C:/Users/tgppc/Documents/GitHub/jong-key diff 3757631 497f559 -- docs/`
- 種別: 設計（plan）レビュー。アプリのコードは無い（検証スクリプト `docs/30_データ仕様/検証/rev3_postgres_scenarios.mjs` は表と制約を試すもの）
- 裁定先: Claude Code（jong-key の文書担当セッション）。確定は本人

## 何が変わったか

7版目の後に決めたこと（jong-key 台帳 `docs/00_プロジェクト管理/04_決定事項.md`。Grep で節を取る）:

- **DEC-033**: AI 実況が失敗したら自動で1〜2回やり直し、だめなら出さずに［もう一度作る］。失敗した回は1日2回に数えず、前回の文も消さない
- **DEC-034**: 課金の受け口は RevenueCat の webhook → Edge Function。ヘッダと HMAC の両方を確かめる・受けたら記録して 200・反映は `GET /subscribers` で取り直した今の状態から・SANDBOX は本番に入れない・付け替えは「移す」・サークルプランの買った人も移る・ファミリー共有はオフ
- **DEC-035**: 広告は成績・一覧のバナーと、無料の AI 実況を開くときの全画面（1人1日1回・アカウントごとにサーバで数える）
- **DEC-036**（確定）: 収支 ＝ (score＋点の賞)×レート＋(チップの差枚＋チップの賞)×チップの単価。**P の賞は含めない**。ボーナス込み＝収支＋P の賞。判定は収支
- **DEC-037**: 決定1〜3 は確定（サークルプランは1人1つ・買う前に予約・結べなければ未結びで持ち買った人が後で選ぶ・未結びの間も卓モードを使える）。**決定4・5 は案**
- **DEC-038**: 決定1・2 は確定（全画面の広告は実況の文を返せたときだけ出し、その時点で数える）。**決定3 は案**

8版目で変えた所: §2 の1（収支の式）／§3 `user_entitlements`（コメント）・`group_plans`（`store`・`bound_at`・`group_id` を NULL 可・付け替えないトリガー）・`circle_plan_reservations`・`billing_events`・`billing_syncs`・`ai_commentary_usage.count >= 0`・`ad_interstitials`・`can_table` の (c)／§3 の連鎖の表（所属が消える・退会・物理削除）／§3b の読める人・`reserve_circle_plan`・`bind_circle_plan`・`billing_webhook`・`commentary` の応答・課金の状態の段落／§4 (8)／§5 の23／§6

## 自己チェック（依頼する側。✓/✗＋根拠）

| # | 項目 | 結果 | 根拠 |
|---|---|---|---|
| 1 | 新しい表・列を、外部キーの約束・連鎖の表・§3b の読める人・§5・§6 に同じ変更で足した（型10・F4-10） | ✓ | 連鎖の表3行・読める人2行・§5 の23・§6 の3行を足した |
| 2 | `auth.users` を指す新しい列は cascade か set null | ✓ | `circle_plan_reservations`・`ad_interstitials` は cascade、`billing_syncs.user_id` は set null。`billing_events.app_user_id` は外部キーなしの文字列 |
| 3 | 8版目の DDL を PGlite で流した | ✓ [VERIFIED] | `検証/rev3_postgres_scenarios.mjs` の「23」。189/189（7版目の160件を含む）。付け替えないトリガーを外すと2件・回数の CHECK を外すと1件落ちる |
| 4 | 物理削除の順に新しい表を入れた | ✓ [VERIFIED] | 予約を枠の後・プランの前に。全部の表で対象のグループの行だけが消え、広告・通知・反映の表は残った |
| 5 | RPC（予約・結ぶ・5つ未満の検査・予約の上書き・`TRANSFER`）と Edge Function | ✗ | 未実装で試していない（§5 の23 の注記） |
| 6 | RevenueCat の `original_transaction_id` が Google Play の更新で変わらない | ✗ [ASSUMED] | 公式の event の項目の説明は「元の取引の transaction_id」とだけ書く |
| 7 | ストアの「1人1つ」の前提 | ✓ [VERIFIED] | Apple（1つの購読グループで同時に1つ）・Google（`ITEM_ALREADY_OWNED`）。DEC-037 の事実に URL |
| 8 | ストアをまたいだ「1人1つ」 | ✗ | App Store と Google Play で1つずつ買えば2つ持てる（DEC-037「知られている穴」） |
| 9 | 7版目の式（収支に P の賞）を全部直した | ✓ | grep「＋ P の賞」で §2 の1 と TBD-016 だけ（どちらも DEC-036 で直した旨を書いた） |

## 本人に聞く4点（案のまま。レビューで判断の材料が欲しい）

1. **付け替え**（DEC-037 決定4）: 一度結んだサークルプランを別のグループへ付け替えない案。1人1つなので、結んだグループが消された・買った人が抜けた・別のグループを支えたくなったとき、今の期間が終わるまで動かせず買い直せない。付け替えを許すなら、どんな制限（回数・間隔・席の枠の扱い・DEC-018 の5つまで）が要るか
2. **App User ID**（DEC-037 決定5）: RevenueCat の App User ID に Supabase Auth のユーザーの UUID をそのまま使う案。退会・匿名化（DEC-003 決定5）・`TRANSFER`・`aliases` との関係で問題が無いか
3. **日本時間**（DEC-038 決定3）: `ad_interstitials.shown_on` と `ai_commentary_usage.used_on` を日本時間の日付にする案。サーバの時計・日をまたぐ実況・海外にいる人
4. **広告を誰に出すか**: 今の設計では、全画面の広告は `commentary` を呼んだ人にだけ出る。ほかの所属者が保存された前回の分（`groups.last_ai_commentary`）を開くときには出ない。DEC-035 の「無料の AI 実況を開くとき」がどちらを指すと読むべきか、どちらにしたら何が要るか

## 読む資料

1. 対象（上）。とくに §3 の `user_entitlements`〜`billing_syncs`・`ai_commentary_usage`〜`ad_interstitials`・連鎖の表・§3b の読める人と RPC の表・課金の状態の段落・§4 (8)・§5 の20・23
2. 台帳の DEC-010・DEC-011・DEC-014・DEC-018・DEC-019・DEC-021・DEC-033〜038・TBD-006・TBD-016・TBD-017（Grep で節を取る。全文は読まない）
3. `docs/00_プロジェクト管理/09_実況の障害時・課金・広告の案.md` の §2（課金）・§6（広告）
4. 棚卸し表 `docs/30_データ仕様/31_データ棚卸し表.md` の D-08〜D-10・D-17・D-18・D-53・D-57
5. 検証スクリプトの「23」と `can_table`（`judgeFunctions`）
6. 必要なら7版目のレビューの原文と裁定（同じフォルダの `2026-10-20-01-rev3-v7-plan.md`・`LEDGER.md`。読むだけ）

**読まないもの**: `../mahjong-tracker/backups/` 配下（本番の書き出し・バックアップ。`*.sql`・`*.json`）は**一切開かない・一覧も取らない・集計しない**。`.dev.vars`・`.env*` も開かない。**どのリポジトリのファイルも変更しない**。

## 見てほしい観点

1. **DEC-033〜038 との食い違い**: 本文に古い前提（受け口は TBD-007・買う対象のグループはクライアントの申告・収支に P の賞）が残っていないか
2. **課金の受け口**: 受け取り → 反映の流れの穴（同じ event の再送・届く順番・反映の失敗の再試行・`unknown_user`・`aliases`・`TRANSFER` でサークルプランの買った人を移すとき・返金・SANDBOX）。`billing_events`・`billing_syncs` の形で足りるか
3. **サークルプランの予約と未結び**: 予約 → 購入 → 反映の競合（同時に5つ目と6つ目・予約を上書きした直後に購入が届く・抜けた直後・グループが消された後）。未結びのプランで卓モードを使える `can_table` の (c) の抜け（卓を開いた後に結んだら・切れたら）。`bind_circle_plan` の検査
4. **実況の回数と失敗**: 枠を先に取って失敗で戻す形の穴（戻す前に落ちた・やり直しの1〜2回）。`ai_commentary_hanchans` の `failed` との関係
5. **広告**: `show_interstitial` の判定（有料の人＝`can_table` の (a)〜(c) がどこかのグループで真）・1日1回の数え方・失敗の回
6. **退会と保存期間**: `billing_events.app_user_id` が残ること（DEC-003 決定5 の匿名化）・`billing_syncs`・予約・広告の行
7. **本人に聞く4点**（上）: それぞれの案の穴と、別の案
8. 検査の穴: §5 の23 に足すべきシナリオ

## 出力形式

`[P1/P2/P3] タイトル — 節（§・表・RPC 名）`、何が起きるか（再現の筋）、直し方の案。本人に聞く4点は `[Q1]〜[Q4]` で意見を書く。指摘が無ければ「指摘なし」。総評は不要。
