// 32_グループの設計_rev3.md §5 の11〜16 の検証（2026-10-18・4版目）。アプリのコードではない（設計が未確定のため実装は禁止）
// 回し方: (1) 作業用の空のフォルダで npm install @electric-sql/pglite@0.5.8
//         (2) 下書きの §3 の ```sql ブロックを draft.sql に書き出す
//         (3) node rev3_postgres_scenarios.mjs file:///<そのフォルダ>/node_modules/@electric-sql/pglite/dist/index.js <draft.sql>
// 結果は rev3_postgres_result.txt。1件でも期待と違えば終了コード1。
// 試していないこと: 並行の操作（§5 の14。PGlite は1接続）・RPC の大半（未実装。ここでは表・トリガー・判定の関数と、
//                   delete_account だけを本文のとおりに書いて試す）
// 6版目（DEC-007・008・010・011）: 役割は持ち主と見る人。卓モードは有料の人。判定は private.is_member・is_owner・can_table（本文 §3b）。
//   ログイン必須（匿名なし）・退会で持ち主を渡さない・持ち主のいないグループは引き継げる・課金者がいなくてもグループは消えない
// 7版目（2026-10-21。DEC-023〜032・相互レビュー C7・F7）: 舞台に session_events・ai_commentary_hanchans・hanchans.ended_at・
//   ai_commentary_usage.kind を足し、末尾の「22」で清算・自動清算・後から届いた半荘・清算を解ける人・ゴミ箱を試す。
//   判定の補助関数（v7Functions）は本文 §3d・§3b のとおりに書いたもので、RPC そのものではない
// 2026-10-21（DEC-058）: 進行中の卓がある日の自動清算は最後の保存から48時間・清算するときに卓も ended（auto_close_due・auto_close_one と「22」の場面）
// 8版目（2026-10-21。DEC-033〜038）: group_plans の store・bound_at・未結び（group_id NULL）・付け替えないトリガー、
//   circle_plan_reservations・billing_events・billing_syncs・ad_interstitials・ai_commentary_usage.count >= 0 を足し、
//   末尾の「23」で試す。can_table に (c) 未結びのサークルプランを持つ買った人 を足した
//   8版目のレビュー（C8・F8）: ai_commentary_usage・ai_commentary_hanchans を ai_commentary_attempts に置き換え、
//   billing_events に識別子と再試行の列、billing_syncs に app_user_id・rc_request_date を足した
// 9版目（DEC-040〜042）: billing_customers（課金用の乱数の ID）・group_plans を買った人で1行・段階・猶予・未結びの理由。
//   can_table の (b) は猶予を含む期限、(c) は未結びか結んだグループが消されている。末尾の「24」で試す。
//   検証のための補助 t_rc(u)（買った人の課金用の ID を作る）は本文の関数ではない
//   9版目のレビュー（C9・F9）: 1グループに結ばれている行は1つ（部分一意の索引）・last_group_id・expired・清算を解く判定は猶予を含む
// 10版目（DEC-044〜046）: groups.last_ai_commentary を ai_commentaries（前回の日の分・1グループ1日のトリガー・名前が変わったら消すトリガー）に置き換え、
//   ai_commentary_attempts.invoked を足した。舞台と物理削除・ゴミ箱の完全削除の順に ai_commentaries を足し、末尾の「25」で試す。
//   判定の補助 private.can_press_table_commentary（v10Functions）は本文 §3b の5つ目のとおりに書いたもので、RPC そのものではない
//   10版目のレビュー（C10・F10）: トリガー関数を security definer・search_path 空・public. 付きにした（既存のトリガー3つも）。
// 13版目（DEC-059・060・065）: 写しの CHECK に名前（map_while_pending）・止められた数は3まで・時効の pending の直し方。
// 13版目（DEC-059・060）: 表示名の CHECK を外し、試みに写しの決まり・直した数・止められた数を足した。「25」「25b」を直した
// 12版目（DEC-052〜054）: 30日残す形にし、commentary_target_ok・commentary_prune を commentary_day_ok に置き換えた。表示名は2文字以上・囲みの記号なし。
//   卓の日に手入力で足した半荘の実況は kind='manual' で半荘を指す。取っておく間は時刻（14日）で決める。
// 11版目（DEC-048〜051）: 表示名をグループで一意に。1グループ1日のトリガー・名前を消すトリガー・世代番号を外し、判定の補助 commentary_target_ok・commentary_prune を足した。
//   can_press_table_commentary は猶予の後の取っておく間は偽。「25」を書き直した
//   「25b」で、本文の RPC と同じ search_path の空の関数（t_sp_*。検証の補助）の中から文を足す・表示名を変える・所属を消すのを試す
// 14版目（2026-10-22。DEC-066〜069）: 書き手は持ち主1人（持ち主1人の部分一意の索引 group_memberships_one_owner）。can_table は「持ち主かつ個人プラン」
//   （お試し＝TBD-020 は関数の中にコメントだけ）。can_reopen は持ち主だけ。ゴミ箱は清算の前後にかかわらず deleted_at から30日（清算を解いた時刻の列を外した）。
//   can_press_table_commentary は①開いた本人・③その日の顔ぶれだけ。サークルプランの分岐（can_table (b)(c)・②・取っておく間）は凍結（本文 §3e）。
//   凍結した表（group_plans・circle_plan_reservations・group_plan_seats）は形が残るので、舞台に行を入れたまま形の場面（23・24）を残す。
//   判定の場面のうちサークルの分だけを外し、外した理由を各所に書いた。assign_plan_seat・release_plan_seat の写しも凍結で外した
// 15版目（2026-10-22。DEC-073）: ［引き継ぐ］（take_over_group）をやめた。写しの関数を外し、それを使う場面（19・22 の清算を解ける人・
// 15版目の追記（DEC-074）: can_press_table_commentary は持ち主のいない（読むだけの）グループで偽。末尾に場面を足した
//   14版目のレビュー C14-1・F14-1）を、持ち主がいなくなったグループは読むだけ（見る人は読めるが書けない・元の持ち主が戻っても持ち主に
//   ならない・ほかの見る人も書けない）を確かめる形に書き直した。上の6版目の「持ち主のいないグループは引き継げる」は15版目で使わない
// 16版目（2026-10-23。DEC-075・TBD-020 の 3・5・7・8）: お試し（最初の8半荘・アカウントごと）。表 table_trial_uses と live_tables.trial（本文 §3）、
//   判定 private.is_paid・table_trial_left・table_commentary_ok（本文 §3b）、写しの table_trial_on_save（save_hanchan の数えの部分）を足し、末尾の「28」で試す。
//   16版目のレビュー（C16・F16）: 実況の対象を半荘ごとに保存のときに決める（hanchans.table_detail。卓の印は変えない）・鍵は2つの引数の形・上限は名前付き定数・
//   再送とアカウントごとの場面を残りがある状態／持ち主のほかのグループで・通信断の最初の半荘を一続きで、に直した
// 17版目（2026-10-23。DEC-064・076）: グループ丸ごとのバックアップ。写しの export_group_backup・restore_group_backup と鍵の関数（本文 §3f）を
//   「29」で試す（pgcrypto を読み込む・Vault は表で作り物にする）。commentary_day_ok に「戻した日でない」を足した
// 18版目（2026-10-23。DEC-077）: 保存期間と定期の仕事。groups.deleted_reason・last_viewed_at・ownerless_at、所属のトリガーに読むだけの時刻と0人のときの消された状態、
//   写しの group_idle_due・group_mark_idle・group_purge_due・touch_group・restore_group・retention_cleanup を「30」で試す
// 19版目（2026-10-23。DEC-078）: 持ち主になれるグループの数（private.owned_groups_limit・owned_groups_count）。create_group の写しと、
//   restore_group・restore_group_backup の上限の確かめ（人の鍵）を「31」で試す
//   19版目の Fable のレビューの後（DEC-078 決定4 の変更・決定5）: 上限を超えた分は休止（private.group_active・can_write）・set_active_groups・
//   owned_groups_status・restore_group の持ち主の確かめをロックの後へ（F19-1）
//   20 の「無料の持ち主は卓を開けない」の場面は、お試しを使い切った持ち主の場面に直した（使っていない無料の持ち主はお試しで開ける）
import { readFileSync } from 'node:fs';
const [pgliteUrl, draftPath] = process.argv.slice(2);
const { PGlite } = await import(pgliteUrl);
const results = [];
const mark = (ok, name, detail = '') => { results.push(ok); console.log(`${ok ? '✓' : '✗'} ${name}${detail ? ' — ' + detail : ''}`); };

// 判定の関数（本文 §3b）。ユーザーは引数で受けず auth.uid() から取る。消されたグループでは偽
const judgeFunctions = `
  create schema private;
  create function private.is_member(g uuid) returns bool language sql stable security definer set search_path = '' as $f$
    select exists (select 1 from public.group_memberships m join public.groups gr on gr.id = m.group_id
                   where m.group_id = g and m.user_id = auth.uid() and gr.deleted_at is null)
  $f$;
  create function private.is_owner(g uuid) returns bool language sql stable security definer set search_path = '' as $f$
    select exists (select 1 from public.group_memberships m join public.groups gr on gr.id = m.group_id
                   where m.group_id = g and m.user_id = auth.uid() and m.role = 'owner' and gr.deleted_at is null)
  $f$;
  -- 本文 §3b の4つ目: 呼び手が個人プランを持つか（期限内）。広告・分析に使う。お試しは入れない（16版目・DEC-075 決定4）
  create function private.is_paid() returns bool language sql stable security definer set search_path = '' as $f$
    select exists (select 1 from public.user_entitlements e where e.user_id = auth.uid() and e.active and e.expires_at > now())
  $f$;
  -- 16版目（DEC-071・075）: お試しの上限 TABLE_TRIAL_HANCHANS（名前付き定数。16版目のレビュー F16 の検証の穴）と、残り＝上限 − 呼び手の数えた半荘の数（0 より小さくしない）
  create function private.table_trial_hanchans() returns int language sql immutable as $f$ select 8 $f$;
  create function private.table_trial_left() returns int language sql stable security definer set search_path = '' as $f$
    select greatest(0, private.table_trial_hanchans() - (select count(*) from public.table_trial_uses u where u.user_id = auth.uid()))::int
  $f$;
  -- 19版目（DEC-078）: 持ち主になれるグループの数（無料3・個人プラン10）と、呼び手が持ち主の消されていないグループの数
  create function private.owned_groups_limit_for(u uuid) returns int language sql stable security definer set search_path = '' as $f$
    select case when exists (select 1 from public.user_entitlements e where e.user_id = u and e.active and e.expires_at > now()) then 10 else 3 end
  $f$;
  create function private.owned_groups_limit() returns int language sql stable security definer set search_path = '' as $f$
    select private.owned_groups_limit_for(auth.uid())
  $f$;
  create function private.owned_groups_count() returns int language sql stable security definer set search_path = '' as $f$
    select count(*)::int from public.group_memberships m join public.groups gr on gr.id = m.group_id
      where m.user_id = auth.uid() and m.role = 'owner' and gr.deleted_at is null
  $f$;
  -- 19版目のレビューの後（DEC-078 決定4・2026-10-24）: そのグループが持ち主にとって上限の中か（超えた分は休止＝読むだけ）。
  --   持ち主の消されていないグループを「選んだもの（選んだ時刻の新しい順）→ 最後に開いた時刻の新しい順 → ID」で並べ、上限の数の中なら真。持ち主がいなければ偽
  create function private.group_active(g uuid) returns bool language sql stable security definer set search_path = '' as $f$
    with o as (select m.user_id from public.group_memberships m where m.group_id = g and m.role = 'owner'),
         r as (select m.group_id, row_number() over (order by m.active_picked_at desc nulls last, gr.last_viewed_at desc, gr.id) as rn
               from public.group_memberships m join public.groups gr on gr.id = m.group_id
               where m.user_id = (select user_id from o) and m.role = 'owner' and gr.deleted_at is null)
    select coalesce((select r.rn <= private.owned_groups_limit_for((select user_id from o)) from r where r.group_id = g), false)
  $f$;
  -- 書きの RPC の持ち主の判定（持ち主かつ休止でない）
  create function private.can_write(g uuid) returns bool language sql stable security definer set search_path = '' as $f$
    select private.is_owner(g) and private.group_active(g)
  $f$;
  -- 14版目（DEC-067 決定2・3）: 持ち主で、個人プランが期限内かお試しが残っている（16版目）。13版目までの (b)(c) は凍結（本文 §3e に元の式）
  create function private.can_table(g uuid) returns bool language sql stable security definer set search_path = '' as $f$
    select private.is_owner(g) and (private.is_paid() or private.table_trial_left() > 0)
  $f$;
  -- 16版目（DEC-075 決定3）: 卓の半荘に詳しい実況を作ってよいか。保存のときに決めた hanchans.table_detail を見る（レビュー C16 ALT-01。卓の印から毎回求めない）
  create function private.table_commentary_ok(hid uuid) returns bool language sql stable security definer set search_path = '' as $f$
    select coalesce((select h.table_detail from public.hanchans h where h.id = hid and h.source = 'table'), false)
  $f$;`;

// 10〜11版目の判定の補助関数（本文 §3b の5〜7つ目・DEC-045・048・050）
const v10Functions = `
  -- 15版目のレビュー ALT-01（本文 §3b の6つ目）: そのグループに持ち主がいるか
  create function private.has_owner(g uuid) returns bool language sql stable security definer set search_path = '' as $f$
    select exists (select 1 from public.group_memberships m where m.group_id = g and m.role = 'owner')
  $f$;
  create function private.can_press_table_commentary(hid uuid) returns bool language sql stable security definer set search_path = '' as $f$
    with x as (select s.group_id, s.id as sid, t.started_by from public.hanchans h join public.sessions s on s.id = h.session_id
               left join public.live_tables t on t.id = s.live_table_id where h.id = hid)
    -- 14版目: ①その卓を開いた本人・③その日の顔ぶれ。②（サークルの持ち主と席の人）と取っておく間は凍結（DEC-066。本文 §3e に元の式）
    -- 15版目（DEC-074 決定2）: 持ち主のいない（読むだけの）グループでは偽。15版目のレビュー ALT-01 で private.has_owner に寄せた
    select coalesce((select private.is_member(x.group_id)
      and private.has_owner(x.group_id) and (
      x.started_by = auth.uid()
      or exists (select 1 from public.session_players sp join public.group_players gp on gp.id = sp.player_id
                 where sp.session_id = x.sid and gp.linked_user_id = auth.uid())) from x), false)
  $f$;
  -- 12版目（DEC-052）: 対局日から30日の中・ゴミ箱でない。today は検証のため引数で受ける（本文は private.today_jst()）
  create function private.commentary_day_ok(sid uuid, today date) returns bool language sql stable security definer set search_path = '' as $f$
    -- 17版目（DEC-076 決定3）: バックアップから戻した日には作らない
    select coalesce((select s.deleted_at is null and s.restored_at is null and s.played_on >= today - 30 from public.sessions s where s.id = sid), false)
  $f$;`;

// 7版目の判定の補助関数（本文 §3d・§3b・DEC-029・030・032）。now は引数で受け、境界を試せるようにする
const v7Functions = `
  create function private.jst_next6(d date) returns timestamptz language sql immutable as $f$
    select ((d + 1) + time '06:00') at time zone 'Asia/Tokyo'
  $f$;
  -- 自動清算の条件（§3d）: 清算されていない・ゴミ箱でない・消されていないグループ・ゴミ箱でない半荘が1つ以上・①翌朝6時 JST・②最後の保存から6時間
  create function private.auto_close_due(sid uuid, at_now timestamptz) returns bool language sql stable as $f$
    select exists (select 1 from public.sessions s join public.groups g on g.id = s.group_id
      where s.id = sid and s.closed_at is null and s.deleted_at is null and g.deleted_at is null
        and exists (select 1 from public.hanchans h where h.session_id = s.id and h.deleted_at is null)
        and at_now >= private.jst_next6(s.played_on)
        -- DEC-058（2026-10-21）: その日の卓が進行中なら②は6時間でなく48時間（AUTO_CLOSE_LIVE_TABLE_HOURS）
        and at_now >= s.last_saved_at + case when exists (select 1 from public.live_tables t
                                                           where t.id = s.live_table_id and t.status = 'live')
                                             then interval '48 hours' else interval '6 hours' end)
  $f$;
  -- 自動清算の仕事の1件（§3d 仕事の書き方: グループの行を skip locked で取ってから見直す）
  create function private.auto_close_one(sid uuid, at_now timestamptz) returns bool language plpgsql as $f$
  declare g uuid;
  begin
    select group_id into g from public.sessions where id = sid;
    perform 1 from public.groups where id = g for update skip locked;
    if not found then return false; end if;
    perform 1 from public.sessions where id = sid for update;
    if not private.auto_close_due(sid, at_now) then return false; end if;
    update public.sessions set closed_at = at_now, closed_kind = 'auto', closed_by = null where id = sid;
    -- DEC-058 決定2: 進行中の卓が残る日を清算するときは卓も終える（TBD-015 (4)）
    update public.live_tables set status = 'ended', updated_at = at_now
      where id = (select live_table_id from public.sessions where id = sid) and status = 'live';
    insert into public.session_events (session_id, group_id, kind, at) values (sid, g, 'auto-closed', at_now);
    return true;
  end $f$;
  -- 清算の後に届いた半荘を受けるか（DEC-030）: 対局日の0時 JST ≦ ended_at ＜ closed_at・ended_at ≦ 受けた時刻＋5分
  create function private.late_arrival_ok(sid uuid, ended timestamptz, received timestamptz) returns bool language sql stable as $f$
    select coalesce((select s.closed_at is not null
        and ended >= (s.played_on::timestamp at time zone 'Asia/Tokyo')
        and ended < s.closed_at
        and ended <= received + interval '5 minutes'
      from public.sessions s where s.id = sid), false)
  $f$;
  -- 清算を解けるか（14版目・DEC-067 決定1）: そのグループの持ち主だけ。記録した人かどうかは見ない。持ち主がいなければ誰も解けない（15版目・DEC-073: 持ち主のいないグループは読むだけで、その後も誰も解けない）
  create function private.can_reopen(sid uuid) returns bool language sql stable security definer set search_path = '' as $f$
    select coalesce((select private.is_owner(s.group_id) from public.sessions s where s.id = sid), false)
  $f$;
  -- ゴミ箱の半荘を完全に消してよいか（DEC-028 決定3・14版目 DEC-069）: 清算の前後にかかわらず deleted_at から30日
  create function private.hanchan_purge_due(hid uuid, at_now timestamptz) returns bool language sql stable as $f$
    select exists (select 1 from public.hanchans h
      where h.id = hid and h.deleted_at is not null and at_now >= h.deleted_at + interval '30 days')
  $f$;
  -- 半荘の番号はサーバが付ける（F7-3）。ゴミ箱の半荘も番号を持ったまま
  create function private.next_idx(sid uuid) returns int language sql stable as $f$
    select coalesce(max(idx), 0) + 1 from public.hanchans where session_id = sid
  $f$;`;

async function fresh({ withReleaseTrigger = true, naiveRuleTrigger = false, crypto = false } = {}) {
  // 17版目: バックアップの場面だけ pgcrypto を読み込む（HMAC-SHA256）
  const db = crypto
    ? new PGlite({ extensions: { pgcrypto: (await import(pgliteUrl.replace(/index\.js$/, 'contrib/pgcrypto.js'))).pgcrypto } })
    : new PGlite();
  await db.exec(`create schema auth; create table auth.users (id uuid primary key default gen_random_uuid());
    create function auth.uid() returns uuid language sql stable as $f$ select nullif(current_setting('app.uid', true), '')::uuid $f$;`);
  const sql = readFileSync(draftPath, 'utf8').replace(/^```sql\n|```\n?$/gm, '');
  for (const st of sql.split(/;\s*\n/).map(s => s.trim()).filter(Boolean)) {
    if (/^(--[^\n]*\n?)*$/.test(st)) continue;
    await db.exec(st + ';');
  }
  // 本文 §3「default_rule_version_id は表を作った後に alter table で足す」
  await db.exec(`alter table groups add foreign key (default_rule_version_id) references rule_versions(id);`);
  // 検証の補助（9版目）: 買った人の課金用の ID を作って返す（本文の関数ではない）
  await db.exec(`create function t_rc(u uuid) returns text language sql as $f$ insert into billing_customers (rc_app_user_id, user_id) values ('rc-' || u::text, u) on conflict (rc_app_user_id) do update set user_id = excluded.user_id returning rc_app_user_id $f$;`);
  if (withReleaseTrigger) await db.exec(`
    create function players_release() returns trigger language plpgsql security definer set search_path = '' as $f$
    begin
      if new.linked_user_id is null and old.linked_user_id is not null then
        new.link_state := 'released'; new.linked_at := null;
      end if;
      return new;
    end $f$;
    create trigger players_release before update on group_players for each row execute function players_release();`);
  if (naiveRuleTrigger) await db.exec(`
    create function rv_frozen() returns trigger language plpgsql as $f$
    begin raise exception 'rule_versions are immutable'; end $f$;
    create trigger rv_frozen before update or delete on rule_versions for each row execute function rv_frozen();`);
  else await db.exec(`
    create function rv_frozen() returns trigger language plpgsql security definer set search_path = '' as $f$
    begin
      if tg_op = 'UPDATE' then
        if new.schema_version is distinct from old.schema_version or new.snapshot is distinct from old.snapshot
           or new.group_id is distinct from old.group_id then
          raise exception 'rule_versions are immutable';
        end if;
        return new;
      end if;
      if old.group_id is not null and exists (select 1 from public.groups g where g.id = old.group_id and g.deleted_at is not null) then
        return old;
      end if;
      raise exception 'rule_versions cannot be deleted';
    end $f$;
    create trigger rv_frozen before update or delete on rule_versions for each row execute function rv_frozen();`);
  await db.exec(judgeFunctions);
  await db.exec(v7Functions);
  await db.exec(v10Functions);
  // 本文 §1: 所属が消えたときの後始末（ロックの要らない分だけ。claim の申請者を NULL）
  await db.exec(`
    -- 10版目のレビュー（F10-1）: トリガー関数は security definer・search_path 空・public. 付き（search_path の空の RPC の中から起きても表が見つかるように）
    create function membership_gone() returns trigger language plpgsql security definer set search_path = '' as $f$
    begin
      update public.player_claims c set claimant_user_id = null
        from public.group_players p where c.player_id = p.id and p.group_id = old.group_id and c.claimant_user_id = old.user_id;
      -- 2026-10-21（DEC-061 決定3・レビュー FT5-5）: その人が開いた進行中の卓は終える。退会の cascade では started_by が先に NULL になりうるので、NULL の卓も終える（誰も続きを書けない）
      update public.live_tables set status = 'ended', updated_at = now()
        where group_id = old.group_id and status = 'live' and (started_by = old.user_id or started_by is null);
      -- 18版目（DEC-077 決定2）: 持ち主が消えたら読むだけになった時刻を付ける。所属が1人も残らなければ消された状態にする（だれも見られない）
      if old.role = 'owner' then
        -- 18版目のレビュー（F18-6）: 毎回付け直す（最後に持ち主がいなくなった時刻）
        update public.groups set ownerless_at = now() where id = old.group_id;
      end if;
      if not exists (select 1 from public.group_memberships m where m.group_id = old.group_id) then
        update public.groups set deleted_at = now(), deleted_reason = 'empty' where id = old.group_id and deleted_at is null;
      end if;
      return old;
    end $f$;
    create trigger membership_gone after delete on group_memberships for each row execute function membership_gone();`);
  // 本文 §3b: delete_account（グループの行のロック → auth.users の削除。持ち主は渡さない＝DEC-008 決定4）
  await db.exec(`
    create function delete_account(u uuid) returns void language plpgsql as $f$
    declare g record;
    begin
      for g in select gr.id from groups gr join group_memberships m on m.group_id = gr.id where m.user_id = u order by gr.id for update of gr loop
        null;
      end loop;
      delete from auth.users where id = u;
    end $f$;
    -- 14版目: assign_plan_seat / release_plan_seat（6〜13版目の写し）は凍結の RPC なので外した（DEC-066。本文 §3e）
    -- 本文 §3b: open_live_table（can_table＝有料かお試しの持ち主だけ。opened_paid を付ける）と、続きを受けるかの判定
    create function open_live_table(g uuid, lt uuid) returns void language plpgsql as $f$
    begin
      perform 1 from groups where id = g for update;
      if not private.can_table(g) then raise exception 'table mode requires a paid plan'; end if;
      -- 16版目（DEC-075 決定1）: 個人プランが無ければお試しの卓（開いただけでは数えない）
      insert into live_tables (id, group_id, started_by, status, opened_paid, trial, seq, rev, started_at, updated_at)
        values (lt, g, auth.uid(), 'live', true, not private.is_paid(), 1, 1, now(), now());
    end $f$;
    -- 2026-10-21（レビュー FT5-1）: 終えた卓へ後から届いた半荘を役割で受けるか（REV-PLAN-054）。status は見ない（put_live_table だけが ended で拒む）。清算との時刻は late_arrival_ok
    create function table_late_save_ok(lt uuid) returns bool language sql stable as $f$
      -- 14版目のレビュー（C14-1・F14-1）: 開いた本人でも、今の持ち主でなければ受けない（抜けて見る人として戻った元の持ち主を通さない。DEC-061 決定3・DEC-067 決定1）
      select exists (select 1 from live_tables t where t.id = lt and t.started_by = auth.uid() and t.opened_paid
                     and private.is_owner(t.group_id))
    $f$;
    create function table_continue_ok(lt uuid) returns bool language sql stable as $f$
      select exists (select 1 from live_tables t where t.id = lt and t.started_by = auth.uid() and t.status = 'live'
                     and private.is_owner(t.group_id)
                     and (t.opened_paid or private.can_table(t.group_id)))
    $f$;
    -- 本文 §3b: 通信断で開いた卓の最初の半荘（卓の行が無い）。その時点の can_table で決め、真なら opened_paid で行を作る
    create function first_offline_table_save(g uuid, lt uuid) returns void language plpgsql as $f$
    begin
      perform 1 from groups where id = g for update;
      if not private.can_table(g) then raise exception 'table mode requires a paid plan'; end if;
      insert into live_tables (id, group_id, started_by, status, opened_paid, trial, seq, rev, started_at, updated_at)
        values (lt, g, auth.uid(), 'live', true, not private.is_paid(), 1, 1, now(), now());
    end $f$;
    -- 16版目（DEC-075）: save_hanchan のお試しの数えの部分の写し（本文 §3b「お試しの数え」）。卓の半荘を新しく受けた後に呼ぶ。
    --   半荘の table_detail をここで決める: 有料で開いた卓は真で数えない・お試しの卓で今個人プランなら真で数えない（卓の印は変えない）・
    --   そうでなければ人の鍵（2つの引数の形。TRIAL_LOCK_CLASS）を最後に取ってから残りを見て、数えて真か、上限を超えて偽（半荘は受ける）
    --   16版目のレビュー（C16 ALT-01・F16-2）で、卓の印を false に戻す形と1つの引数の鍵をやめた。同じ半荘に2度呼んでも数えは1回（on conflict）
    create function table_trial_on_save(hid uuid) returns void language plpgsql as $f$
    declare t record; trial_lock_class constant int := 75;
    begin
      select lt.id, lt.trial into t from hanchans h join sessions s on s.id = h.session_id join live_tables lt on lt.id = s.live_table_id
        where h.id = hid and h.source = 'table';
      if not found then return; end if;
      if not t.trial or private.is_paid() then update hanchans set table_detail = true where id = hid; return; end if;
      perform pg_advisory_xact_lock(trial_lock_class, hashtext(auth.uid()::text));
      if exists (select 1 from table_trial_uses where hanchan_id = hid) then return; end if;
      if private.table_trial_left() > 0 then
        insert into table_trial_uses (hanchan_id, user_id) values (hid, auth.uid());
        update hanchans set table_detail = true where id = hid;
      end if;
    end $f$;
    -- 15版目（DEC-073）: take_over_group（6〜14版目の写し）は外した。本文 §3e の「外したもの」に元の文`);
  return db;
}
const one = async (db, q, p = []) => (await db.query(q, p)).rows[0];
// 拒否の理由まで判定する（REV-PLAN-024）。want は制約名かトリガーの文言
async function expectFail(db, name, want, q, p = []) {
  try { await db.query(q, p); mark(false, name, '通ってしまった'); }
  catch (e) {
    const msg = e.message.split('\n')[0];
    const ok = msg.includes(want);
    mark(ok, name, (ok ? '狙いどおり拒否: ' : `別の理由で拒否（期待: ${want}）: `) + msg);
  }
}
async function expectOk(db, name, q, p = []) {
  try { await db.query(q, p); mark(true, name); }
  catch (e) { mark(false, name, e.message.split('\n')[0]); }
}
const user = async db => (await one(db, `insert into auth.users default values returning id`)).id;
const count = async (db, q, p = []) => (await one(db, `select (${q})::int as n`, p)).n;
const as = async (db, u) => db.query(`select set_config('app.uid', $1, false)`, [u ?? '']);
const isOwner = async (db, g, u) => { await as(db, u); return (await one(db, `select private.is_owner($1) as v`, [g])).v; };
const isMember = async (db, g, u) => { await as(db, u); return (await one(db, `select private.is_member($1) as v`, [g])).v; };

// 1つのグループの舞台。全種類の子の行を入れる（REV-PLAN-025）。
// owner=持ち主（作った人）・second=2番目に入った見る人・member=見る人（枠とつながっている）・newbie=見る人（枠なし）
async function stage(db, label) {
  const owner = await user(db), second = await user(db), member = await user(db), newbie = await user(db);
  const g = (await one(db, `insert into groups (name, created_by) values ($1, $2) returning id`, [label, owner])).id;
  const t0 = Math.floor(Date.now() / 1000);
  for (const [u, role, i] of [[owner, 'owner', 0], [second, 'member', 1], [member, 'member', 2], [newbie, 'member', 3]])
    await db.query(`insert into group_memberships (group_id, user_id, role, joined_at) values ($1,$2,$3, to_timestamp($4))`, [g, u, role, t0 + i]);
  await db.query(`insert into user_entitlements (user_id, active, expires_at) values ($1, true, now() + interval '30 days')`, [second]);  // 個人プラン（持ち主ではない人）
  const plan = (await one(db, `insert into group_plans (purchaser_rc_id, product_id, member_limit, store, bound_at, store_subscription_id, group_id, purchaser_user_id, seats, expires_at) values (t_rc($3), 'circle_3', 20, 'play_store', now(), $1, $2, $3, 3, now() + interval '30 days') returning id`, [label + '-sub', g, owner])).id;
  await db.query(`insert into group_plan_seats (plan_id, group_id, user_id, assigned_by) values ($1, $2, $3, $4)`, [plan, g, member, owner]);  // サークルプランの枠
  const pl = [];
  for (const [i, u] of [[0, owner], [1, second], [2, member], [3, null]])
    pl.push((await one(db, `insert into group_players (group_id, display_name, color, link_state, linked_user_id, linked_at)
      values ($1, $2, '#000', $3, $4::uuid, case when $4::uuid is null then null else now() end) returning id`,
      [g, `${label}-P${i}`, u ? 'linked' : 'never', u])).id);
  const rv = (await one(db, `insert into rule_versions (group_id, schema_version, snapshot, created_by) values ($1, 1, '{"playerCount":4}', $2) returning id`, [g, owner])).id;
  await db.query(`insert into rule_version_labels (rule_version_id, name) values ($1, $2)`, [rv, label + 'のルール']);
  await db.query(`update groups set default_rule_version_id = $1 where id = $2`, [rv, g]);
  await db.query(`insert into invites (code_hmac, group_id, created_by, expires_at, max_uses) values ($1, $2, $3, now() + interval '7 days', 8)`, [label + '-code', g, owner]);
  const lt = (await one(db, `insert into live_tables (id, group_id, started_by, status, seq, rev, started_at, updated_at) values (gen_random_uuid(), $1, $2, 'ended', 1, 1, now(), now()) returning id`, [g, owner])).id;
  const s = (await one(db, `insert into sessions (group_id, live_table_id, played_on, rule_version_id, created_by) values ($1,$2,current_date,$3,$4) returning id`, [g, lt, rv, owner])).id;
  for (let i = 0; i < 4; i++) await db.query(`insert into session_players (session_id, group_id, player_id, roster_no) values ($1,$2,$3,$4)`, [s, g, pl[i], i]);
  const h = (await one(db, `insert into hanchans (client_hanchan_id, session_id, idx, source, calc_version, ended_at) values (gen_random_uuid(), $1, 1, 'table', 1, now()) returning id`, [s])).id;
  for (let i = 0; i < 4; i++) await db.query(`insert into hanchan_seats (hanchan_id, session_id, seat, player_id, raw_points) values ($1,$2,$3,$4,25000)`, [h, s, i, pl[i]]);
  for (let i = 0; i < 4; i++) await db.query(`insert into hanchan_awards (hanchan_id, seat, kind, unit, amount) values ($1,$2,'chip','chip',$3)`, [h, i, [2, -2, 0, 0][i]]);
  await db.query(`insert into hands (hanchan_id, hand_seq, round_wind, hand_number, honba, kind, win_type, loser_seat) values ($1, 1, 'east', 1, 0, 'win', 'ron', 1)`, [h]);
  for (let i = 0; i < 4; i++) await db.query(`insert into hand_players (hanchan_id, hand_seq, seat, riichi, naki) values ($1, 1, $2, false, false)`, [h, i]);
  await db.query(`insert into hand_wins (hanchan_id, hand_seq, win_order, winner_seat, win_points) values ($1, 1, 1, 0, 32000)`, [h]);
  await db.query(`insert into hanchan_yakuman (hanchan_id, seat, hand_seq, name) values ($1, 0, 1, '国士無双')`, [h]);
  await db.query(`insert into hanchan_revisions (hanchan_id, revision, before, calc_version, changed_by) values ($1, 0, '{}', 1, $2)`, [h, owner]);
  await db.query(`insert into ai_commentary_attempts (group_id, used_on, kind, hanchan_id, status, finished_at) values ($1, current_date, 'table', $2, 'done', now())`, [g, h]);  // 7版目 C7-4・8版目 C8-6
  await db.query(`insert into ai_commentary_attempts (group_id, used_on, kind, status, finished_at) values ($1, current_date, 'manual', 'done', now())`, [g]);
  await db.query(`insert into ai_commentaries (group_id, session_id, played_on, kind, hanchan_id, body) values ($1, $2, current_date, 'table', $3, '{}')`, [g, s, h]);  // 10版目
  await db.query(`insert into ai_commentaries (group_id, session_id, played_on, kind, body) values ($1, $2, current_date, 'manual', '{}')`, [g, s]);
  await db.query(`insert into session_events (session_id, group_id, kind, hanchan_id, revision, actor_user_id) values ($1, $2, 'corrected', $3, 0, $4)`, [s, g, h, owner]);  // 7版目
  const claimSecond = (await one(db, `insert into player_claims (player_id, claimant_user_id, method, status, decided_by) values ($1, $2, 'owner-link', 'linked', $3) returning id`, [pl[1], second, owner])).id;
  const claimMember = (await one(db, `insert into player_claims (player_id, claimant_user_id, method, status, decided_by) values ($1, $2, 'owner-link', 'linked', $3) returning id`, [pl[2], member, owner])).id;
  await db.query(`insert into join_attempts (user_id, succeeded) values ($1, false)`, [owner]);
  await db.query(`insert into circle_plan_reservations (user_id, group_id) values ($1, $2)`, [newbie, g]);  // 8版目
  await db.query(`insert into ad_interstitials (user_id, shown_on) values ($1, current_date)`, [newbie]);  // 8版目
  await db.query(`insert into billing_events (event_id, type, app_user_id, environment, processed_at, outcome) values ($1, 'INITIAL_PURCHASE', $2, 'PRODUCTION', now(), 'applied')`, [label + '-ev', owner]);
  await db.query(`insert into billing_syncs (app_user_id, user_id, event_id, rc_request_date) values ($1::text, $1::uuid, $2, now())`, [owner, label + '-ev']);
  return { g, plan, owner, second, member, newbie, pl, rv, lt, s, h, claimSecond, claimMember };
}

console.log('— 自-a: 枠の CHECK と外部キーの set null —');
{
  const db = await fresh({ withReleaseTrigger: false });
  const A = await stage(db, 'A');
  await expectFail(db, 'トリガー無しでは、連携中の人の所属を消すと CHECK で止まる（自-a の再現）', 'group_players_check',
    `delete from group_memberships where group_id = $1 and user_id = $2`, [A.g, A.member]);
}
{
  const db = await fresh();
  const A = await stage(db, 'A');
  await expectOk(db, 'トリガー有りでは、所属を消せる', `delete from group_memberships where group_id = $1 and user_id = $2`, [A.g, A.member]);
  const p = await one(db, `select link_state, linked_user_id, linked_at from group_players where id = $1`, [A.pl[2]]);
  mark(p.link_state === 'released' && p.linked_user_id === null && p.linked_at === null, '枠は released・連携の列は NULL', JSON.stringify(p));
}

console.log('— F-2: ルールの版の不変トリガー —');
{
  const db = await fresh({ naiveRuleTrigger: true });
  const A = await stage(db, 'A');
  await expectFail(db, '更新も削除も全部拒否するトリガーだと、版を作った人の退会が止まる（F-2 の再現）', 'rule_versions are immutable',
    `select delete_account($1)`, [A.owner]);
}
{
  const db = await fresh();
  const A = await stage(db, 'A');
  await expectFail(db, '絞ったトリガーでも、版の中身の書き換えは拒否する', 'rule_versions are immutable',
    `update rule_versions set snapshot = '{"playerCount":3}' where id = $1`, [A.rv]);
  await expectFail(db, '消されていないグループの版は消せない', 'rule_versions cannot be deleted', `delete from rule_versions where id = $1`, [A.rv]);
}

console.log('— 11: 退会（delete_account）—');
{
  const db = await fresh();
  const A = await stage(db, 'A');
  await expectOk(db, '持ち主（作成者・承認者・版の作成者・卓の開始者）の退会が通る', `select delete_account($1)`, [A.owner]);
  mark((await one(db, `select created_by from groups where id = $1`, [A.g])).created_by === null, 'groups.created_by が NULL');
  const nulls = await one(db, `select
    (select count(*) from group_plans where purchaser_user_id is not null)::int plan,
    (select count(*) from invites where created_by is not null)::int inv,
    (select count(*) from rule_versions where created_by is not null)::int rv,
    (select count(*) from live_tables where started_by is not null)::int lt,
    (select count(*) from sessions where created_by is not null)::int s,
    (select count(*) from hanchan_revisions where changed_by is not null)::int hr,
    (select count(*) from player_claims where decided_by is not null)::int dec,
    (select count(*) from join_attempts)::int ja`);
  mark(Object.values(nulls).every(v => v === 0), '作成者・開始者・訂正者・承認者が全部 NULL、参加の失敗の記録は消えた', JSON.stringify(nulls));
  mark((await one(db, `select snapshot from rule_versions where id = $1`, [A.rv])).snapshot.playerCount === 4, 'ルールの版の中身はそのまま');
  mark(await count(db, `select count(*) from hanchan_seats where hanchan_id = $1`, [A.h]) === 4, '半荘の着席4行（成績）は残る');
  mark(await count(db, `select count(*) from player_claims where id in ($1, $2)`, [A.claimSecond, A.claimMember]) === 2, '承認者が退会しても claim の行は消えない');
  const p0 = await one(db, `select link_state, linked_user_id from group_players where id = $1`, [A.pl[0]]);
  mark(p0.link_state === 'released' && p0.linked_user_id === null, '退会した人の枠は released', JSON.stringify(p0));
  const owners = (await db.query(`select user_id from group_memberships where group_id = $1 and role = 'owner'`, [A.g])).rows;
  mark(owners.length === 0, '最後の持ち主が退会しても、持ち主は自動で誰にも渡らない（DEC-008 決定4）');
  mark(await count(db, `select count(*) from group_memberships where group_id = $1`, [A.g]) === 3, 'グループと残りの所属者3人はそのまま');
}
console.log('— 15: 所属の削除・退会による後始末（RPC の経路は試していない。REV-PLAN-026）—');
for (const way of ['所属の行の削除（leave_group・remove_member が行う操作）', '退会（delete_account）']) {
  const db = await fresh();
  const A = await stage(db, 'A');
  const B = await stage(db, 'B');
  await db.query(`insert into group_memberships (group_id, user_id) values ($1, $2)`, [B.g, A.member]);
  const claimB = (await one(db, `insert into player_claims (player_id, claimant_user_id, method, status) values ($1, $2, 'owner-link', 'linked') returning id`, [B.pl[3], A.member])).id;
  const quit = way.startsWith('退会');
  if (quit) await db.query(`select delete_account($1)`, [A.member]);
  else await db.query(`delete from group_memberships where group_id = $1 and user_id = $2`, [A.g, A.member]);
  const cA = await one(db, `select claimant_user_id, decided_by from player_claims where id = $1`, [A.claimMember]);
  mark(cA && cA.claimant_user_id === null, `${way}: A の claim の行は残り、申請者だけ NULL`, JSON.stringify(cA));
  mark(cA && cA.decided_by === A.owner, `${way}: A の claim の承認者（持ち主）は残る`);
  const cB = await one(db, `select claimant_user_id from player_claims where id = $1`, [claimB]);
  mark(cB && (quit ? cB.claimant_user_id === null : cB.claimant_user_id === A.member),
    `${way}: B の claim の行は残り、申請者は${quit ? ' NULL' : 'そのまま'}`, JSON.stringify(cB));
  mark(!(await isMember(db, A.g, A.member)), `${way}: 抜けた人は A の所属者ではない`);
  mark((await isMember(db, B.g, A.member)) === !quit, `${way}: B の所属は${quit ? '消える' : '残る'}`);
}

console.log('— 19: 持ち主のいないグループは読むだけ（15版目・DEC-073。5〜14版目の「引き継ぐ」の場面は書き直した）—');
// 15版目（DEC-073）: ［引き継ぐ］はやめた。5〜14版目の「見る人が take_over_group で持ち主になれる」「持ち主1人の索引の下でも通る」
//   「持ち主がいると引き継げない」「所属していないと引き継げない」は、関数ごと無くなったので外した。代わりに、持ち主が0人のまま
//   誰も書けず（書きの RPC はどれも持ち主だけ。ここでは判定の関数と写しの RPC で見る）、読める（is_member）ことを確かめる
{
  const db = await fresh();
  const A = await stage(db, 'A');  // second は個人プランを持つ見る人
  const owners = async () => count(db, `select count(*) from group_memberships where group_id = $1 and role = 'owner'`, [A.g]);
  const writes = async u => {  // 書きの判定（持ち主・卓モード・清算を解く）がどれか真なら true
    await as(db, u);
    const v = await one(db, `select private.is_owner($1) as o, private.can_table($1) as t, private.can_reopen($2) as r`, [A.g, A.s]);
    return v.o || v.t || v.r;
  };
  await expectOk(db, '最後の持ち主が抜けるのは止めない（所属の行を消せる）', `delete from group_memberships where group_id = $1 and user_id = $2`, [A.g, A.owner]);
  mark(await owners() === 0, 'グループは持ち主なしで残る（誰にも渡らない）');
  mark(await count(db, `select count(*) from hanchans h join sessions s on s.id = h.session_id where s.group_id = $1`, [A.g]) === 1, '記録は消えない');
  mark(await isMember(db, A.g, A.second) && await isMember(db, A.g, A.member) && await isMember(db, A.g, A.newbie), '残った見る人は読める（is_member が真）');
  mark(!(await writes(A.second)) && !(await writes(A.member)) && !(await writes(A.newbie)), '残った見る人は誰も書けない（持ち主でない・卓モードも清算を解くのも偽。個人プランの人も）');
  await as(db, A.second);
  await expectFail(db, '個人プランの見る人も、読むだけのグループで卓を開けない', 'table mode requires a paid plan', `select open_live_table($1, gen_random_uuid())`, [A.g]);
  await expectFail(db, '個人プランの見る人も、通信断の卓の最初の半荘を送れない', 'table mode requires a paid plan', `select first_offline_table_save($1, gen_random_uuid())`, [A.g]);
  await expectFail(db, '持ち主になる RPC（take_over_group）は無い（DEC-073 決定1）', 'does not exist', `select take_over_group($1)`, [A.g]);
  // DEC-073 決定5: 元の持ち主が同じアカウントで入り直しても、持ち主にならない。所属は直接 INSERT する防御の確かめ（読むだけのグループには招待で入れない＝DEC-074 決定1。join_group は RPC で未実装。C15-3）
  await as(db, null);
  await db.query(`insert into group_memberships (group_id, user_id) values ($1, $2)`, [A.g, A.owner]);
  await db.query(`insert into user_entitlements (user_id, active, expires_at) values ($1, true, now() + interval '30 days')`, [A.owner]);  // paidOwner はこの場面より後で定義
  mark(await owners() === 0, '元の持ち主が入り直しても、持ち主は0人のまま（読むだけのまま）');
  mark(await isMember(db, A.g, A.owner) && !(await writes(A.owner)), '入り直した元の持ち主は読めるが、書けない（個人プランがあっても）');
  await as(db, A.owner);
  await expectFail(db, '入り直した元の持ち主は卓を開けない', 'table mode requires a paid plan', `select open_live_table($1, gen_random_uuid())`, [A.g]);
  await as(db, null);
}
{
  // 15版目（DEC-073）: 5〜14版目の「持ち主が消して抜けた後、残った所属者が引き継いで戻せる（REV-PLAN-050・F5-2）」は無くなった。
  //   持ち主がいないまま消されたグループは、誰も戻せない（restore_group は持ち主だけ。所属の表を直接読む＝F4-1）
  const db = await fresh();
  const A = await stage(db, 'A');
  await db.query(`update groups set deleted_at = now() where id = $1`, [A.g]);
  await db.query(`select delete_account($1)`, [A.owner]);
  mark(await count(db, `select count(*) from group_memberships where group_id = $1 and role = 'owner'`, [A.g]) === 0, '持ち主が消してから退会したグループは、持ち主0人のまま（誰も restore_group を呼べる立場にならない）');
  mark(await count(db, `select count(*) from group_memberships where group_id = $1`, [A.g]) === 3, '残った所属者（見る人3人）の所属は残る');
  await as(db, null);
}

console.log('— 20: 卓モードを使えるか（private.can_table。6版目。14版目で DEC-067 の形に）—');
// 14版目（DEC-067 決定2）: 卓モードは「持ち主かつ個人プラン（またはお試し＝TBD-020。検証では試せない）」。
//   6〜13版目の「持ち主でない個人プランの人は使える」「サークルプランの枠の人は使える」は反転した。
//   プランの枠を選ぶ場面（assign_plan_seat・release_plan_seat。6〜13版目の 468〜497 行）は、凍結の RPC なので判定の場面から外した（DEC-066）
// 16版目: お試しを使い切った形にする（数えた半荘を8行。半荘は作らない＝外部キーが無いので足せる）
const useUpTrial = async (db, u) => db.query(`insert into table_trial_uses (hanchan_id, user_id) select gen_random_uuid(), $1 from generate_series(1, 8)`, [u]);
const paidOwner = async (db, u, days = 30) => db.query(`insert into user_entitlements (user_id, active, expires_at) values ($1, true, now() + make_interval(days => $2))
  on conflict (user_id) do update set active = true, expires_at = excluded.expires_at`, [u, days]);
{
  const db = await fresh();
  const A = await stage(db, 'A');
  const B = await stage(db, 'B');
  const ct = async (u, g = A.g) => { await as(db, u); return (await one(db, `select private.can_table($1) as v`, [g])).v; };
  mark(await ct(A.owner), '無料の持ち主でも、お試しが残っていれば卓モードを使える（16版目・DEC-071）');
  await useUpTrial(db, A.owner);
  mark(!(await ct(A.owner)), '持ち主でも、有料でなくお試しを使い切っていれば卓モードは使えない（手入力は無料でできる。16版目で「お試しを使い切った」を足した）');
  mark(!(await ct(A.second)), '持ち主でない人は、個人プランを買っていてもこのグループで卓モードを使えない（DEC-067 決定2。6〜13版目の期待を反転）');
  mark(!(await ct(A.member)), 'サークルプランの枠の人も使えない（can_table の (b) は凍結。6〜13版目の期待を反転）');
  mark(!(await ct(A.newbie)), '見る人（無料）は卓モードを使えない');
  await paidOwner(db, A.owner);
  mark(await ct(A.owner), '有料の持ち主は卓モードを使える（DEC-067 決定2）');
  await db.query(`insert into group_memberships (group_id, user_id) values ($1, $2)`, [B.g, A.owner]);
  mark(!(await ct(A.owner, B.g)), '有料の持ち主でも、見る人として入ったほかのグループでは使えない');
  mark(!(await ct(A.second, B.g)), '所属していないグループでは使えない');
  await db.query(`update user_entitlements set expires_at = now() - interval '1 second' where user_id = $1`, [A.owner]);
  mark(!(await ct(A.owner)), '持ち主の個人プランの期限が切れると使えない');
  await paidOwner(db, A.owner);
  await db.query(`update user_entitlements set active = false where user_id = $1`, [A.owner]);
  mark(!(await ct(A.owner)), '持ち主の個人プランが取り消されると使えない');
  await paidOwner(db, A.owner);
  await db.query(`update groups set deleted_at = now() where id = $1`, [A.g]);
  mark(!(await ct(A.owner)), '消されたグループでは有料の持ち主でも使えない');
  await as(db, null);
}
{
  // DEC-011 決定4: 卓の途中で課金が切れても、その卓は終わりまで打てる。新しい卓は開けない（14版目: 開けるのは有料の持ち主）
  const db = await fresh();
  const A = await stage(db, 'A');
  const lt = '00000000-0000-0000-0000-0000000000a1';
  await as(db, A.newbie);
  await expectFail(db, '無料の人は卓モードの卓を開けない', 'table mode requires a paid plan', `select open_live_table($1, $2)`, [A.g, '00000000-0000-0000-0000-0000000000a0']);
  await as(db, A.second);
  await expectFail(db, '持ち主でない有料の人は卓を開けない（DEC-067 決定2）', 'table mode requires a paid plan', `select open_live_table($1, $2)`, [A.g, '00000000-0000-0000-0000-0000000000a3']);
  await useUpTrial(db, A.owner);
  await as(db, A.owner);
  await expectFail(db, 'お試しを使い切った無料の持ち主は卓を開けない（16版目）', 'table mode requires a paid plan', `select open_live_table($1, $2)`, [A.g, '00000000-0000-0000-0000-0000000000a4']);
  await paidOwner(db, A.owner);
  await expectOk(db, '有料の持ち主は卓を開ける', `select open_live_table($1, $2)`, [A.g, lt]);
  mark((await one(db, `select opened_paid from live_tables where id = $1`, [lt])).opened_paid === true, '開いた卓には opened_paid が付いている（F6-9）');
  await db.query(`update user_entitlements set expires_at = now() - interval '1 day' where user_id = $1`, [A.owner]);
  mark((await one(db, `select table_continue_ok($1) as v`, [lt])).v, '途中で課金が切れても、開いた本人はその卓を続けられる');
  await expectFail(db, '課金が切れた後は、新しい卓を開けない', 'table mode requires a paid plan', `select open_live_table($1, $2)`, [A.g, '00000000-0000-0000-0000-0000000000a2']);
  await as(db, A.second);
  mark(!(await one(db, `select table_continue_ok($1) as v`, [lt])).v, '有料の人でも、ほかの人が開いた卓の続きは書けない（開いた本人だけ。REV-PLAN-053）');
  await db.query(`delete from group_memberships where group_id = $1 and user_id = $2`, [A.g, A.owner]);
  await as(db, A.owner);
  mark(!(await one(db, `select table_continue_ok($1) as v`, [lt])).v, '開いた本人でも、グループを抜けたら続きは書けない（REV-PLAN-059）');
  await as(db, null);
}
{
  // F6-5: 通信断で開いた卓（行が無い）の最初の半荘。その時点で can_table が真なら opened_paid で作り、その後切れても続けられる
  const db = await fresh();
  const A = await stage(db, 'A');
  const lt = '00000000-0000-0000-0000-0000000000b1';
  await as(db, A.newbie);
  await expectFail(db, '通信断で開いた卓でも、最初の半荘の時点で無料なら受けない', 'table mode requires a paid plan', `select first_offline_table_save($1, $2)`, [A.g, lt]);
  await as(db, A.second);
  await expectFail(db, '通信断で開いた卓でも、持ち主でない有料の人の分は受けない（DEC-067 決定2）', 'table mode requires a paid plan', `select first_offline_table_save($1, $2)`, [A.g, lt]);
  await paidOwner(db, A.owner);
  await as(db, A.owner);
  await expectOk(db, '最初の半荘の時点で有料の持ち主なら、卓の行を作る', `select first_offline_table_save($1, $2)`, [A.g, lt]);
  mark((await one(db, `select opened_paid, started_by from live_tables where id = $1`, [lt])).opened_paid === true, '通信断の卓にも opened_paid が付く');
  await db.query(`update user_entitlements set expires_at = now() - interval '1 day' where user_id = $1`, [A.owner]);
  mark((await one(db, `select table_continue_ok($1) as v`, [lt])).v, 'その後持ち主の個人プランが切れても、開いた本人はその卓を続けられる');
  await db.query(`update groups set deleted_at = now() where id = $1`, [A.g]);
  mark(!(await one(db, `select table_continue_ok($1) as v`, [lt])).v, 'グループが消されたら、続きは書けない（REV-PLAN-059）');
  await as(db, null);
}

{
  // 5版目の C-52: 課金者本人の退会で、課金の状態の行と枠が消える
  const db = await fresh();
  const A = await stage(db, 'A');
  await db.query(`select delete_account($1)`, [A.second]);
  mark(await count(db, `select count(*) from user_entitlements where user_id = $1`, [A.second]) === 0, '個人プランの人が退会すると、その人の課金の状態の行は cascade で消える');
  await db.query(`select delete_account($1)`, [A.member]);
  mark(await count(db, `select count(*) from group_plan_seats where user_id = $1`, [A.member]) === 0, 'プランの枠の人が退会すると、その枠の行は cascade で消える');
  mark(await count(db, `select count(*) from group_plans where group_id = $1`, [A.g]) === 1, 'プランそのもの（買った人のもの）は残る');
}

console.log('— 13: 他のグループの混入 —');
{
  const db = await fresh();
  const A = await stage(db, 'A');
  const B = await stage(db, 'B');
  await expectFail(db, 'A のセッションの顔ぶれに B の枠を入れる', 'session_players_group_id_player_id_fkey',
    `insert into session_players (session_id, group_id, player_id, roster_no) values ($1, $2, $3, 9)`, [A.s, A.g, B.pl[0]]);
  await expectFail(db, 'group_id を B と偽って A のセッションに入れる', 'session_players_session_id_group_id_fkey',
    `insert into session_players (session_id, group_id, player_id, roster_no) values ($1, $2, $3, 9)`, [A.s, B.g, B.pl[0]]);
  const h2 = (await one(db, `insert into hanchans (client_hanchan_id, session_id, idx, source, calc_version, ended_at) values (gen_random_uuid(), $1, 2, 'table', 1, now()) returning id`, [A.s])).id;
  await expectFail(db, 'A の半荘の着席に、session_id を B にして B の名簿の枠を座らせる（自-b）', 'hanchan_seats_hanchan_id_session_id_fkey',
    `insert into hanchan_seats (hanchan_id, session_id, seat, player_id) values ($1, $2, 0, $3)`, [h2, B.s, B.pl[0]]);
  await expectFail(db, 'A の半荘に、その日の顔ぶれにいない枠を座らせる', 'hanchan_seats_session_id_player_id_fkey',
    `insert into hanchan_seats (hanchan_id, session_id, seat, player_id) values ($1, $2, 0, $3)`, [h2, A.s, B.pl[0]]);
  await expectFail(db, '実在しない席に賞を付ける', 'hanchan_awards_hanchan_id_seat_fkey',
    `insert into hanchan_awards (hanchan_id, seat, kind, unit, amount) values ($1, 7, 'tobi', 'pt', 1)`, [A.h]);
  await expectFail(db, '存在しない局を指す役満', 'hanchan_yakuman_hanchan_id_hand_seq_fkey',
    `insert into hanchan_yakuman (hanchan_id, seat, hand_seq, name) values ($1, 0, 99, 'x')`, [A.h]);
  await expectOk(db, '局の記録が無い役満（hand_seq NULL）は入る', `insert into hanchan_yakuman (hanchan_id, seat, hand_seq, name) values ($1, 0, null, 'x')`, [A.h]);
  const ltB2 = (await one(db, `insert into live_tables (id, group_id, status, seq, rev, started_at, updated_at) values (gen_random_uuid(), $1, 'live', 1, 1, now(), now()) returning id`, [B.g])).id;
  await expectFail(db, 'A のセッションを、まだどこにもつながっていない B の進行卓につなぐ', 'sessions_live_table_id_group_id_fkey',
    `update sessions set live_table_id = $1 where id = $2`, [ltB2, A.s]);
  await expectOk(db, '1グループに未連携の枠（linked_user_id NULL）は何個あってもよい',
    `insert into group_players (group_id, display_name, color) values ($1,'xa','#000'), ($1,'ya','#000')`, [A.g]);
  await expectFail(db, '所属していない人を枠につなぐ', 'group_players_group_id_linked_user_id_fkey',
    `update group_players set link_state='linked', linked_user_id = $1 where id = $2`, [B.owner, A.pl[3]]);
  await expectOk(db, '[DB では防がない] B の版を A のセッションに指せる', `update sessions set rule_version_id = $1 where id = $2`, [B.rv, A.s]);
  await expectOk(db, '[DB では防がない] A の既定の版に B の版を指せる', `update groups set default_rule_version_id = $1 where id = $2`, [B.rv, A.g]);
  await db.query(`insert into sessions (group_id, client_session_id, played_on, rule_version_id) values ($1, '00000000-0000-0000-0000-000000000045', current_date, $2)`, [A.g, A.rv]);
  await expectFail(db, '手入力のセッションを同じ client_session_id で二重に作る（REV-PLAN-045）', 'sessions_client_session_id_key',
    `insert into sessions (group_id, client_session_id, played_on, rule_version_id) values ($1, '00000000-0000-0000-0000-000000000045', current_date, $2)`, [A.g, A.rv]);
  await expectFail(db, '所属していない人をプランの枠に入れる', 'group_plan_seats_group_id_user_id_fkey',
    `insert into group_plan_seats (plan_id, group_id, user_id) values ($1, $2, $3)`, [A.plan, A.g, B.second]);
  await expectFail(db, 'B のプランの枠を A のグループの枠として入れる', 'group_plan_seats_plan_id_group_id_fkey',
    `insert into group_plan_seats (plan_id, group_id, user_id) values ($1, $2, $3)`, [B.plan, A.g, A.newbie]);
  await expectFail(db, 'claim の method に決まっていない値を入れる', 'player_claims_method_check',
    `insert into player_claims (player_id, claimant_user_id, method, status) values ($1, $2, 'editor-link', 'linked')`, [A.pl[3], A.newbie]);
}

console.log('— 16: 2つの役割（private.is_member・private.is_owner。DEC-007）—');
{
  const db = await fresh();
  const A = await stage(db, 'A');
  const B = await stage(db, 'B');
  mark(await isOwner(db, A.g, A.owner), '作った人は持ち主');
  mark((await isMember(db, A.g, A.newbie)) && !(await isOwner(db, A.g, A.newbie)), '招待で入った人は所属者だが持ち主ではない（見る人）');
  mark(!(await isMember(db, A.g, B.owner)) && !(await isOwner(db, A.g, B.owner)), '別のグループの持ち主は、A では所属者でも持ち主でもない');
  mark(!(await isMember(db, A.g, null)), 'ログインしていない（auth.uid() が NULL）なら所属者ではない');
  // 14版目（DEC-066 決定2・DEC-067 決定1・4）: 6〜13版目の「任命された人も持ち主（持ち主は複数いてよい）」を反転。持ち主は1グループ1人で、2人目は索引で止まる
  await expectFail(db, '持ち主は1グループ1人（2人目を持ち主にすると部分一意の索引で止まる）', 'group_memberships_one_owner',
    `update group_memberships set role = 'owner' where group_id = $1 and user_id = $2`, [A.g, A.second]);
  await expectFail(db, '持ち主として2人目を新しく入れても止まる', 'group_memberships_one_owner',
    `insert into group_memberships (group_id, user_id, role) values ($1, $2, 'owner')`, [A.g, B.owner]);
  mark(!(await isOwner(db, A.g, A.second)) && await count(db, `select count(*) from group_memberships where group_id = $1 and role = 'owner'`, [A.g]) === 1, '止まった後も持ち主は1人のまま');
  await expectOk(db, 'ほかのグループの持ち主は別に1人ずついてよい（索引はグループごと）', `insert into group_memberships (group_id, user_id) values ($1, $2)`, [B.g, A.owner]);
  await db.query(`update groups set deleted_at = now() where id = $1`, [A.g]);
  mark(!(await isMember(db, A.g, A.owner)) && !(await isOwner(db, A.g, A.owner)), '消されたグループでは、所属していても所属者・持ち主にならない（書けない・見えない）');
  await as(db, null);
}

console.log('— 16: 所属の表の RLS は security definer の判定で書く（自分を読むポリシーは止まる）—');
for (const kind of ['inline', 'definer']) {
  const db = await fresh();
  const A = await stage(db, 'A');
  const B = await stage(db, 'B');
  const cond = kind === 'inline'
    ? `exists (select 1 from group_memberships m2 where m2.group_id = group_memberships.group_id and m2.user_id = auth.uid())`
    : `(select private.is_member(group_id))`;
  await db.exec(`alter table group_memberships enable row level security;
    create policy members_read on group_memberships for select using (${cond});
    create role app_user; grant usage on schema public, auth, private to app_user; grant select on all tables in schema public to app_user;
    grant execute on all functions in schema public, auth, private to app_user;`);
  await as(db, A.newbie);
  await db.exec(`set role app_user`);
  let rows = null, err = null;
  try { rows = (await db.query(`select group_id from group_memberships`)).rows; } catch (e) { err = e.message.split('\n')[0]; }
  await db.exec(`reset role`);
  if (kind === 'inline') mark(err !== null && err.includes('infinite recursion'), '（再現）所属の表のポリシーが所属の表を呼び手の権限で読むと、止まる（infinite recursion）', err || '通ってしまった');
  else {
    mark(err === null && rows.length === 4 && rows.every(r => r.group_id === A.g), 'security definer の判定なら、見る人には自分のグループの所属4行だけが見える（B の行は見えない）', err || `${rows.length} 行`);
    // 持ち主だけが読める表（invites）の RLS（F4-9）
    await db.exec(`alter table invites enable row level security;
      create policy owners_read on invites for select using ((select private.is_owner(group_id)));`);
    const seen = {};
    for (const [k, u] of [['owner', A.owner], ['viewer', A.newbie], ['anon', null]]) {
      await as(db, u);
      await db.exec(`set role app_user`);
      seen[k] = (await db.query(`select id from invites`)).rows.length;
      await db.exec(`reset role`);
    }
    mark(seen.owner === 1 && seen.viewer === 0 && seen.anon === 0, '持ち主だけが読める表（invites）は、持ち主1行・見る人0行・ログインしていない人0行', JSON.stringify(seen));
  }
}
{
  const db = await fresh();
  const A = await stage(db, 'A');
  await expectFail(db, '3版目の役割の値（editor）は入らない', 'group_memberships_role_check',
    `update group_memberships set role = 'editor' where group_id = $1 and user_id = $2`, [A.g, A.newbie]);
}

console.log('— 12: グループの削除 —');
{
  const db = await fresh();
  const A = await stage(db, 'A');
  await expectOk(db, 'soft delete（deleted_at を付ける）は通る', `update groups set deleted_at = now() where id = $1`, [A.g]);
  mark(await count(db, `select count(*) from hanchan_seats where hanchan_id = $1`, [A.h]) === 4, '着席はそのまま（何も消えない）');
}
const purge = [
  `update groups set default_rule_version_id = null where id = $1`,
  `delete from hanchan_revisions where hanchan_id in (select h.id from hanchans h join sessions s on s.id = h.session_id where s.group_id = $1)`,
  `delete from hanchan_yakuman where hanchan_id in (select h.id from hanchans h join sessions s on s.id = h.session_id where s.group_id = $1)`,
  `delete from hanchan_awards where hanchan_id in (select h.id from hanchans h join sessions s on s.id = h.session_id where s.group_id = $1)`,
  `delete from hand_wins where hanchan_id in (select h.id from hanchans h join sessions s on s.id = h.session_id where s.group_id = $1)`,
  `delete from hand_players where hanchan_id in (select h.id from hanchans h join sessions s on s.id = h.session_id where s.group_id = $1)`,
  `delete from hands where hanchan_id in (select h.id from hanchans h join sessions s on s.id = h.session_id where s.group_id = $1)`,
  `delete from hanchan_seats where session_id in (select id from sessions where group_id = $1)`,
  `delete from ai_commentary_attempts where hanchan_id in (select h.id from hanchans h join sessions s on s.id = h.session_id where s.group_id = $1)`,
  `delete from ai_commentaries where group_id = $1`,
  `delete from hanchans where session_id in (select id from sessions where group_id = $1)`,
  `delete from session_events where group_id = $1`,
  `delete from session_players where group_id = $1`,
  `delete from sessions where group_id = $1`,
  `delete from live_tables where group_id = $1`,
  `delete from player_claims where player_id in (select id from group_players where group_id = $1)`,
  `delete from group_plan_seats where group_id = $1`,
  `delete from circle_plan_reservations where group_id = $1`,
  `update group_plans set group_id = null, bound_at = null, unbound_reason = 'group_purged' where group_id = $1`,
  `update group_plans set last_group_id = null where last_group_id = $1`,
  `delete from group_players where group_id = $1`,
  `delete from group_memberships where group_id = $1`,
  `delete from invites where group_id = $1`,
  `delete from ai_commentary_attempts where group_id = $1`,
  `delete from rule_version_labels where rule_version_id in (select id from rule_versions where group_id = $1)`,
  `delete from rule_versions where group_id = $1`,
  `delete from groups where id = $1`,
];
{
  const db = await fresh();
  const A = await stage(db, 'A');
  await db.query(`update groups set deleted_at = now() where id = $1`, [A.g]);
  for (const q of purge.slice(1, -2)) await db.query(q, [A.g]);
  await expectFail(db, '①を飛ばすと、子を全部消した後でも版が消せない（既定の版 ↔ グループの循環）', 'groups_default_rule_version_id_fkey',
    `delete from rule_versions where group_id = $1`, [A.g]);
}
{
  const db = await fresh();
  const A = await stage(db, 'A');
  const B = await stage(db, 'B');
  const preset = (await one(db, `insert into rule_versions (group_id, schema_version, snapshot) values (null, 1, '{"playerCount":4}') returning id`)).id;
  const tables = ['groups', 'group_memberships', 'group_players', 'invites', 'player_claims', 'group_plan_seats', 'rule_versions', 'rule_version_labels',
    'live_tables', 'sessions', 'session_players', 'hanchans', 'hanchan_seats', 'hanchan_awards', 'hands', 'hand_players', 'hand_wins',
    'hanchan_yakuman', 'hanchan_revisions', 'ai_commentary_attempts', 'session_events', 'circle_plan_reservations', 'ai_commentaries'];
  const before = {};
  for (const t of tables) before[t] = await count(db, `select count(*) from ${t}`);
  const personBefore = { ent: await count(db, `select count(*) from user_entitlements`), ja: await count(db, `select count(*) from join_attempts`),
    ad: await count(db, `select count(*) from ad_interstitials`), be: await count(db, `select count(*) from billing_events`), bs: await count(db, `select count(*) from billing_syncs`) };
  await db.query(`update groups set deleted_at = now() where id = $1`, [A.g]);
  let failed = null;
  for (const q of purge) {
    try { await db.query(q, [A.g]); }
    catch (e) { failed = q.slice(0, 60) + ' / ' + e.message; break; }
  }
  mark(failed === null, '物理削除は ①既定の版を NULL → ②子から順 → ③版 → ④グループ の順で最後まで通る', failed || '');
  const after = {};
  for (const t of tables) after[t] = await count(db, `select count(*) from ${t}`);
  const bad = tables.filter(t => {
    const perGroup = t === 'rule_versions' ? (before[t] - 1) / 2 : before[t] / 2;
    return after[t] !== before[t] - perGroup || perGroup === 0;
  });
  mark(bad.length === 0, '全部の表で A の行だけが消え（どの表も1行以上あった）、B とプリセットは残る', bad.length ? 'ずれ: ' + bad.join(',') : '');
  mark(await count(db, `select count(*) from rule_versions where id = $1`, [preset]) === 1, 'プリセットの版は残る');
  const personAfter = { ent: await count(db, `select count(*) from user_entitlements`), ja: await count(db, `select count(*) from join_attempts`),
    ad: await count(db, `select count(*) from ad_interstitials`), be: await count(db, `select count(*) from billing_events`), bs: await count(db, `select count(*) from billing_syncs`) };
  mark(JSON.stringify(personBefore) === JSON.stringify(personAfter), '人の表（課金の状態・参加の失敗・広告・課金の通知と反映。8版目）は、グループの物理削除では消えない（F5-6）', JSON.stringify(personAfter));
  mark(await count(db, `select count(*) from hanchan_seats where hanchan_id = $1`, [B.h]) === 4, 'B の着席は残る');
  const pa = await one(db, `select group_id, unbound_reason from group_plans where id = $1`, [A.plan]);
  mark(pa.group_id === null && pa.unbound_reason === 'group_purged', 'グループの物理削除でサークルプランは消えず未結び（9版目・DEC-041 決定3）', JSON.stringify(pa));
  mark(await count(db, `select count(*) from group_plans where group_id = $1`, [B.g]) === 1, 'B のプランはそのまま');
}

console.log('— 22: 7版目の CHECK（DEC-024・027・028・F7-12）—');
{
  const db = await fresh();
  const A = await stage(db, 'A');
  await expectFail(db, '清算の時刻だけ付けて種類を付けないと止まる', 'sessions_check', `update sessions set closed_at = now() where id = $1`, [A.s]);
  await expectOk(db, '手で清算（時刻・種類・押した人）は通る', `update sessions set closed_at = now(), closed_kind = 'manual', closed_by = $2 where id = $1`, [A.s, A.owner]);
  await expectFail(db, '清算を解くときに押した人を残すと止まる（解いたら外す）', 'sessions_check',
    `update sessions set closed_at = null, closed_kind = null where id = $1`, [A.s]);
  // 14版目（DEC-069）: 清算を解いた時刻の列は外したので、解くのは3つを外すだけ
  await expectOk(db, '清算を解く（3つとも外す）は通る',
    `update sessions set closed_at = null, closed_kind = null, closed_by = null where id = $1`, [A.s]);
  mark(await count(db, `select count(*) from information_schema.columns where table_name = 'sessions' and column_name = 'reopened_at'`) === 0,
    '14版目の DDL に清算を解いた時刻の列は無い（DEC-069。この DDL で全部の場面を流す）');
  await expectFail(db, '自動清算に押した人を付けると止まる', 'sessions_check1',
    `update sessions set closed_at = now(), closed_kind = 'auto', closed_by = $2 where id = $1`, [A.s, A.owner]);
  await expectFail(db, '日: 消した人だけ付けて消した時刻を付けないと止まる', 'sessions_check2', `update sessions set deleted_by = $2 where id = $1`, [A.s, A.owner]);
  await expectFail(db, '半荘: 消した人だけ付けて消した時刻を付けないと止まる', 'hanchans_check', `update hanchans set deleted_by = $2 where id = $1`, [A.h, A.owner]);
  await expectFail(db, '半荘の打ち終えた時刻は必須（C7-5・F7-6）', 'ended_at',
    `insert into hanchans (client_hanchan_id, session_id, idx, source, calc_version) values (gen_random_uuid(), $1, 2, 'manual', 1)`, [A.s]);
  await expectFail(db, '和了の局に途中流局の種類を付けると止まる', 'hands_check',
    `insert into hands (hanchan_id, hand_seq, round_wind, hand_number, honba, kind, abort_kind) values ($1, 2, 'east', 2, 0, 'win', 'kyushu')`, [A.h]);
  await expectFail(db, '途中流局の局に種類が無いと止まる（DEC-027）', 'hands_check',
    `insert into hands (hanchan_id, hand_seq, round_wind, hand_number, honba, kind) values ($1, 2, 'east', 2, 0, 'abortive-draw')`, [A.h]);
  await expectOk(db, '途中流局の局に種類（九種九牌）を付けると通る',
    `insert into hands (hanchan_id, hand_seq, round_wind, hand_number, honba, kind, abort_kind) values ($1, 2, 'east', 2, 0, 'abortive-draw', 'kyushu')`, [A.h]);
  await expectFail(db, '途中流局の種類は決めた5つだけ', 'hands_abort_kind_check',
    `insert into hands (hanchan_id, hand_seq, round_wind, hand_number, honba, kind, abort_kind) values ($1, 3, 'east', 2, 1, 'abortive-draw', 'other')`, [A.h]);
  await expectOk(db, '賞の単位 P（p）は入る（DEC-023）', `insert into hanchan_awards (hanchan_id, seat, kind, unit, amount) values ($1, 0, 'tobi', 'p', 1000)`, [A.h]);
  await expectFail(db, '賞の単位は p・pt・chip だけ', 'hanchan_awards_unit_check',
    `insert into hanchan_awards (hanchan_id, seat, kind, unit, amount) values ($1, 0, 'tobi', 'yen', 1000)`, [A.h]);
  await expectFail(db, '実況は1半荘1回（done の行がある半荘に2本目の枠は取れない。C7-4・8版目は一意の索引）', 'ai_commentary_attempts_one_per_hanchan',
    `insert into ai_commentary_attempts (group_id, used_on, kind, hanchan_id, status) values ($1, current_date, 'table', $2, 'pending')`, [A.g, A.h]);
  mark(await count(db, `select count(*) from ai_commentary_attempts where hanchan_id = $1 and status = 'done'`, [A.h]) === 1, '2本目は前の行を変えない');
}

console.log('— 22: 7版目の列も退会で NULL（F7 の自己チェック #1）—');
{
  const db = await fresh();
  const A = await stage(db, 'A');
  const x = await user(db);
  // 14版目: A には持ち主がいる（持ち主1人の索引で2人目は止まる）ので、x は別のグループ X の持ち主にする（下の更新は直接の UPDATE なので所属は要らない）
  const X = (await one(db, `insert into groups (name, created_by) values ('X', $1) returning id`, [x])).id;
  await db.query(`insert into group_memberships (group_id, user_id, role) values ($1, $2, 'owner')`, [X, x]);
  await db.query(`update sessions set closed_at = now(), closed_kind = 'manual', closed_by = $2 where id = $1`, [A.s, x]);
  await db.query(`update hanchans set deleted_at = now(), deleted_by = $2 where id = $1`, [A.h, x]);
  await db.query(`insert into session_events (session_id, group_id, kind, actor_user_id) values ($1, $2, 'closed', $3)`, [A.s, A.g, x]);
  const s2 = (await one(db, `insert into sessions (group_id, played_on, rule_version_id, created_by, deleted_at, deleted_by) values ($1, current_date, $2, $3, now(), $3) returning id`, [A.g, A.rv, x])).id;
  await expectOk(db, '清算した人・消した人・記録の人の退会が通る', `select delete_account($1)`, [x]);
  const n = await one(db, `select
    (select count(*) from sessions where closed_by is not null or deleted_by is not null)::int s,
    (select count(*) from hanchans where deleted_by is not null)::int h,
    (select count(*) from session_events where actor_user_id = $1)::int e`, [x]);
  mark(n.s === 0 && n.h === 0 && n.e === 0, 'closed_by・sessions.deleted_by・hanchans.deleted_by・session_events.actor_user_id が NULL', JSON.stringify(n));
  mark(await count(db, `select count(*) from sessions where id = $1 and deleted_at is not null`, [s2]) === 1, 'ゴミ箱の日はゴミ箱のまま残る（消した時刻は残る）');
}

console.log('— 22: 自動清算（DEC-028 決定1・§3d）—');
{
  const db = await fresh();
  const A = await stage(db, 'A');
  const T = iso => iso;  // 時刻は全部 +09:00 で書く
  await db.query(`update sessions set played_on = '2026-10-19', last_saved_at = '2026-10-19T22:00:00+09:00' where id = $1`, [A.s]);
  const due = async at => (await one(db, `select private.auto_close_due($1, $2::timestamptz) as v`, [A.s, at])).v;
  mark((await one(db, `select private.jst_next6('2026-10-19') as v`)).v.toISOString() === '2026-10-19T21:00:00.000Z', '翌朝6時 JST は UTC で前日の21時', '');
  mark(await due(T('2026-10-20T05:59:00+09:00')) === false, '①の前（翌朝 5:59 JST）は清算しない');
  mark(await due(T('2026-10-20T06:00:00+09:00')) === true, '①ちょうど（6:00 JST）・最後の保存から8時間なら清算する');
  await db.query(`update sessions set last_saved_at = '2026-10-20T03:00:00+09:00' where id = $1`, [A.s]);
  mark(await due(T('2026-10-20T06:00:00+09:00')) === false, '夜中3時まで打った日は 6:00 では清算しない（②の前）');
  mark(await due(T('2026-10-20T08:59:00+09:00')) === false, '8:59 も清算しない');
  mark(await due(T('2026-10-20T09:00:00+09:00')) === true, '9:00（最後の保存から6時間）で清算する');
  await db.exec(`set timezone = 'America/New_York'`);
  mark(await due(T('2026-10-20T08:59:00+09:00')) === false && await due(T('2026-10-20T09:00:00+09:00')) === true, 'DB の時間帯を変えても同じ結果（C7-7）');
  await db.exec(`set timezone = 'UTC'`);
  await db.query(`update hanchans set deleted_at = now() where id = $1`, [A.h]);
  mark(await due(T('2026-10-21T09:00:00+09:00')) === false, '半荘が全部ゴミ箱の日（0件の日）は清算しない（F7-15）');
  await db.query(`update hanchans set deleted_at = null where id = $1`, [A.h]);
  await db.query(`update sessions set deleted_at = now() where id = $1`, [A.s]);
  mark(await due(T('2026-10-21T09:00:00+09:00')) === false, 'ゴミ箱の日は清算しない');
  await db.query(`update sessions set deleted_at = null where id = $1`, [A.s]);
  await db.query(`update groups set deleted_at = now() where id = $1`, [A.g]);
  mark(await due(T('2026-10-21T09:00:00+09:00')) === false, '消されたグループの日は清算しない');
  await db.query(`update groups set deleted_at = null where id = $1`, [A.g]);
  mark((await one(db, `select private.auto_close_one($1, '2026-10-20T09:00:00+09:00') as v`, [A.s])).v === true, '仕事の1件が清算する');
  const s = await one(db, `select closed_kind, closed_by from sessions where id = $1`, [A.s]);
  mark(s.closed_kind === 'auto' && s.closed_by === null, '自動の清算は closed_kind=auto・押した人は NULL', JSON.stringify(s));
  mark(await count(db, `select count(*) from session_events where session_id = $1 and kind = 'auto-closed'`, [A.s]) === 1, '変更の記録に auto-closed が1行');
  mark((await one(db, `select private.auto_close_one($1, '2026-10-20T10:00:00+09:00') as v`, [A.s])).v === false &&
    await count(db, `select count(*) from session_events where session_id = $1 and kind = 'auto-closed'`, [A.s]) === 1, '2回目は何もしない（記録も増えない）');
}

console.log('— 22: 進行中の卓がある日の自動清算（DEC-058）—');
{
  const db = await fresh();
  const A = await stage(db, 'A');
  await db.query(`update sessions set played_on = '2026-10-19', last_saved_at = '2026-10-19T22:00:00+09:00' where id = $1`, [A.s]);
  await db.query(`update live_tables set status = 'live' where id = $1`, [A.lt]);
  const due = async at => (await one(db, `select private.auto_close_due($1, $2::timestamptz) as v`, [A.s, at])).v;
  mark(await due('2026-10-20T06:00:00+09:00') === false, '卓が進行中なら、翌朝6時・最後の保存から8時間でも清算しない');
  mark(await due('2026-10-21T21:59:00+09:00') === false, '最後の保存から48時間の前（47時間59分）は清算しない');
  mark(await due('2026-10-21T22:00:00+09:00') === true, '最後の保存から48時間で清算する');
  mark((await one(db, `select private.auto_close_one($1, '2026-10-21T22:00:00+09:00') as v`, [A.s])).v === true, '48時間の仕事の1件が清算する');
  mark((await one(db, `select status from live_tables where id = $1`, [A.lt])).status === 'ended', '清算するときに卓も ended にする（TBD-015 (4)）');
  mark(await count(db, `select count(*) from session_events where session_id = $1 and kind = 'auto-closed'`, [A.s]) === 1, '変更の記録は auto-closed の1行');
  mark((await one(db, `select private.late_arrival_ok($1, '2026-10-20T07:30:00+09:00', '2026-10-22T08:00:00+09:00') as v`, [A.s])).v === true,
    '翌朝に通信断のまま打った半荘（清算より前）は後から届いても受ける');
  mark((await one(db, `select private.late_arrival_ok($1, '2026-10-21T23:00:00+09:00', '2026-10-22T08:00:00+09:00') as v`, [A.s])).v === false,
    '48時間の清算より後に打った半荘は受けない');
  mark((await one(db, `select private.auto_close_one($1, '2026-10-21T23:00:00+09:00') as v`, [A.s])).v === false &&
    await count(db, `select count(*) from session_events where session_id = $1 and kind = 'auto-closed'`, [A.s]) === 1, '48時間の仕事の2回目は何もしない（FT5-16 (a)）');
  // FT5-1: 自動清算で卓が ended になった後も、開いた本人の後着の半荘は役割の判定を通る（REV-PLAN-054）。ほかの人は通らない
  await db.query(`update live_tables set opened_paid = true where id = $1`, [A.lt]);
  await as(db, A.owner);
  mark((await one(db, `select table_late_save_ok($1) as v`, [A.lt])).v === true && (await one(db, `select table_continue_ok($1) as v`, [A.lt])).v === false,
    '卓が ended の後: 開いた本人の後着の半荘は受け（table_late_save_ok）、盤面の続きは受けない（table_continue_ok）');
  await as(db, A.member);
  mark((await one(db, `select table_late_save_ok($1) as v`, [A.lt])).v === false, '開いた本人でない人の半荘は、卓が終わった後も受けない');
  await as(db, null);
  // FT5-16 (d)・CT5-6: 清算を解いた日は、卓が ended なら6時間で再び清算する
  await db.query(`update sessions set closed_at = null, closed_kind = null, last_saved_at = '2026-10-22T08:00:00+09:00' where id = $1`, [A.s]);  // 14版目: 解いた時刻の列は外した（DEC-069）
  mark((await one(db, `select private.auto_close_due($1, '2026-10-22T14:00:00+09:00'::timestamptz) as v`, [A.s])).v === true, '清算を解いた日（卓は ended）は解いた時から6時間で再び清算する');
  const B = await stage(db, 'B');
  await db.query(`update sessions set played_on = '2026-10-19', last_saved_at = '2026-10-19T22:00:00+09:00' where id = $1`, [B.s]);
  mark((await one(db, `select private.auto_close_due($1, '2026-10-20T06:00:00+09:00'::timestamptz) as v`, [B.s])).v === true, '卓を終えた日（ended）は今までどおり6時間で清算する');
  // FT5-5・DEC-061 決定3: 卓を開いた人がグループを抜けたら、その人の進行中の卓は終わり、日は6時間で清算される
  await db.query(`update live_tables set status = 'live' where id = $1`, [B.lt]);
  mark((await one(db, `select private.auto_close_due($1, '2026-10-20T06:00:00+09:00'::timestamptz) as v`, [B.s])).v === false, '（前提）卓が進行中なら6時間では清算しない');
  const opener = (await one(db, `select started_by from live_tables where id = $1`, [B.lt])).started_by;
  await db.query(`delete from group_memberships where group_id = $1 and user_id = $2`, [B.g, opener]);
  mark((await one(db, `select status from live_tables where id = $1`, [B.lt])).status === 'ended', '開いた人が抜けたら、その人の進行中の卓は ended になる');
  mark((await one(db, `select private.auto_close_due($1, '2026-10-20T06:00:00+09:00'::timestamptz) as v`, [B.s])).v === true, '抜けた人の卓の日は6時間で清算する');
}

console.log('— 22: 清算の後に届いた半荘（DEC-030）—');
{
  const db = await fresh();
  const A = await stage(db, 'A');
  await db.query(`update sessions set played_on = '2026-10-19', closed_at = '2026-10-20T09:00:00+09:00', closed_kind = 'auto' where id = $1`, [A.s]);
  const ok = async (ended, received = '2026-10-21T12:00:00+09:00') =>
    (await one(db, `select private.late_arrival_ok($1, $2::timestamptz, $3::timestamptz) as v`, [A.s, ended, received])).v;
  mark(await ok('2026-10-18T23:59:00+09:00') === false, '対局日の0時 JST より前に打った半荘は受けない');
  mark(await ok('2026-10-19T00:00:00+09:00') === true, '対局日の0時 JST ちょうどは受ける');
  mark(await ok('2026-10-20T02:30:00+09:00') === true, '日をまたいで夜中に打ち終えた半荘（清算より前）は受ける');
  mark(await ok('2026-10-20T09:00:00+09:00') === false, '清算の時刻ちょうどに打ち終えた半荘は受けない');
  mark(await ok('2026-10-20T08:00:00+09:00', '2026-10-20T07:00:00+09:00') === false, '受けた時刻より未来の打ち終えた時刻は受けない（端末の時計が進んでいる）');
  mark(await ok('2026-10-20T07:04:00+09:00', '2026-10-20T07:00:00+09:00') === true, '5分以内の進みは受ける');
  await db.query(`update sessions set closed_at = null, closed_kind = null where id = $1`, [A.s]);  // 14版目: 解いた時刻の列は外した（DEC-069）
  mark(await ok('2026-10-20T08:00:00+09:00') === false, '清算を解いている間は「後から届いた」にならない（普通の保存）');
  await db.query(`update sessions set closed_at = '2026-10-20T16:00:00+09:00', closed_kind = 'auto' where id = $1`, [A.s]);
  mark(await ok('2026-10-20T11:00:00+09:00') === true, '解いてまた清算した日は、1回目と2回目の間に打った半荘も受ける（最後の清算で見る＝F7-7）');
}

console.log('— 22: 清算を解ける人（14版目・DEC-067 決定1。6〜13版目の DEC-029 の場面は書き直した）—');
{
  // 14版目: 清算を解けるのはそのグループの持ち主1人。記録した人かどうか・サークルプランの有無（凍結）は見ない
  const db = await fresh();
  const A = await stage(db, 'A');  // 卓の日（live_table_id あり）。舞台のサークルプランは期限内のまま（凍結。判定に効かない）
  const can = async (u, sid = A.s) => { await as(db, u); return (await one(db, `select private.can_reopen($1) as v`, [sid])).v; };
  mark(await can(A.owner) === true, '持ち主は解ける（卓の日）');
  await db.query(`update live_tables set started_by = $2 where id = $1`, [A.lt, A.second]);
  mark(await can(A.second) === false && await can(A.owner) === true, '卓を開いた人（記録した人）でも、持ち主でなければ解けない');
  const manual = (await one(db, `insert into sessions (group_id, played_on, rule_version_id, created_by) values ($1, current_date, $2, $3) returning id`, [A.g, A.rv, A.second])).id;
  mark(await can(A.second, manual) === false && await can(A.owner, manual) === true, '手入力の日: その日を作った人でも、持ち主でなければ解けない。持ち主は解ける');
  mark(await can(A.newbie) === false && await can(null) === false, '見る人・ログインしていない人は解けない');
  await db.query(`update group_plans set expires_at = now() - interval '1 day' where id = $1`, [A.plan]);
  mark(await can(A.owner) === true && await can(A.second) === false, 'サークルプランの有無は見ない（凍結。DEC-029 決定2 を初版で使わない）');
  // 持ち主がいなくなった日: 誰も解けない。15版目（DEC-073）: 14版目の「［引き継ぐ］で持ち主になった人が解ける」は外した。読むだけのまま
  await db.query(`delete from group_memberships where group_id = $1 and user_id = $2`, [A.g, A.owner]);
  mark(await can(A.owner) === false && await can(A.second) === false && await can(A.newbie) === false, '持ち主が抜けた日: 誰も解けない（記録した人も）');
  await db.query(`insert into group_memberships (group_id, user_id) values ($1, $2)`, [A.g, A.owner]);
  mark(await can(A.owner) === false && await can(A.owner, manual) === false && await can(A.newbie) === false && await can(A.newbie, manual) === false,
    '元の持ち主が見る人として戻っても、誰も解けない（読むだけのまま＝DEC-073 決定5・DEC-070 決定2 の注記）');
  await as(db, null);
}

console.log('— 22: ゴミ箱と30日（DEC-028 決定3・14版目 DEC-069。6〜13版目の DEC-032 の場面は書き直した）—');
{
  // 14版目（DEC-069）: 清算の前後にかかわらず deleted_at から30日。13版目までの「清算の間は時計を止め、解いた時から数え直す」はやめた
  const db = await fresh();
  const A = await stage(db, 'A');
  const due = async at => (await one(db, `select private.hanchan_purge_due($1, $2::timestamptz) as v`, [A.h, at])).v;
  await db.query(`update hanchans set deleted_at = '2026-10-01T00:00:00+09:00', deleted_by = $2 where id = $1`, [A.h, A.owner]);
  mark(await due('2026-10-30T23:59:00+09:00') === false && await due('2026-10-31T00:00:00+09:00') === true, '清算していない日: 消してから30日で完全に消してよい');
  await db.query(`update sessions set closed_at = '2026-10-02T09:00:00+09:00', closed_kind = 'auto' where id = $1`, [A.s]);
  mark(await due('2026-10-30T23:59:00+09:00') === false && await due('2026-10-31T00:00:00+09:00') === true,
    '清算した日の中のゴミ箱も、消してから30日で完全に消してよい（時計を止めない＝DEC-069。13版目の期待を反転）');
  await db.query(`update sessions set closed_at = null, closed_kind = null where id = $1`, [A.s]);
  mark(await due('2026-10-31T00:00:00+09:00') === true, '清算を解いても数え直さない（消した時から30日のまま）');
  await db.query(`update hanchans set deleted_at = null, deleted_by = null where id = $1`, [A.h]);
  mark(await due('2027-01-01T00:00:00+09:00') === false, 'ゴミ箱から戻した半荘は消さない');
  mark((await one(db, `select private.next_idx($1) as v`, [A.s])).v === 2, '半荘の番号はサーバが付け、ゴミ箱の半荘の番号を使い回さない（F7-3）');
}

console.log('— 22: ゴミ箱の完全削除の順（§3 の連鎖の表）—');
{
  const db = await fresh();
  const A = await stage(db, 'A');
  const purgeHanchan = [
    `delete from hanchan_yakuman where hanchan_id = $1`, `delete from hand_wins where hanchan_id = $1`, `delete from hand_players where hanchan_id = $1`,
    `delete from hands where hanchan_id = $1`, `delete from hanchan_awards where hanchan_id = $1`, `delete from hanchan_seats where hanchan_id = $1`,
    `delete from hanchan_revisions where hanchan_id = $1`, `delete from ai_commentary_attempts where hanchan_id = $1`, `delete from ai_commentaries where hanchan_id = $1`, `delete from hanchans where id = $1`];
  await expectFail(db, '半荘を子より先に消すと外部キーで止まる', 'foreign key', `delete from hanchans where id = $1`, [A.h]);
  let failed = null;
  for (const q of purgeHanchan) { try { await db.query(q, [A.h]); } catch (e) { failed = q + ' / ' + e.message; break; } }
  mark(failed === null, '半荘は 役満 → 局の子 → 局 → 賞 → 着席 → 訂正の記録・実況の行 → 半荘 の順で消せる', failed || '');
  mark(await count(db, `select count(*) from session_events where session_id = $1`, [A.s]) === 1, '半荘だけ消したときは、日の変更の記録は残る');
  await expectOk(db, '半荘を消した後に purged を残せる', `insert into session_events (session_id, group_id, kind, hanchan_id) values ($1, $2, 'purged', $3)`, [A.s, A.g, A.h]);
  await expectFail(db, '日を記録より先に消すと外部キーで止まる', 'foreign key', `delete from sessions where id = $1`, [A.s]);
  await expectFail(db, '卓を日より先に消すと外部キーで止まる', 'foreign key', `delete from live_tables where id = $1`, [A.lt]);
  failed = null;
  for (const q of [`delete from ai_commentaries where session_id = $1`, `delete from session_events where session_id = $1`, `delete from session_players where session_id = $1`, `delete from sessions where id = $1`]) {
    try { await db.query(q, [A.s]); } catch (e) { failed = q + ' / ' + e.message; break; }
  }
  if (failed === null) { try { await db.query(`delete from live_tables where id = $1`, [A.lt]); } catch (e) { failed = 'live_tables / ' + e.message; } }
  mark(failed === null, '日は 変更の記録 → 顔ぶれ → 日 → 卓 の順で消せる', failed || '');
  await expectFail(db, '日を消した後は、その日の purged を残せない（記録は残らない＝F7-1）', 'foreign key',
    `insert into session_events (session_id, group_id, kind) values ($1, $2, 'purged')`, [A.s, A.g]);
}

console.log('— 23: 8版目の課金・予約・広告・実況の回数（DEC-033〜038）—');
{
  const db = await fresh();
  const A = await stage(db, 'A');
  const B = await stage(db, 'B');
  const buyer = await user(db);
  await db.query(`insert into group_memberships (group_id, user_id) values ($1, $2)`, [B.g, buyer]);
  // group_plans: 未結び・CHECK・付け替えない
  const unbound = (await one(db, `insert into group_plans (purchaser_rc_id, product_id, member_limit, unbound_reason, store, store_subscription_id, group_id, bound_at, purchaser_user_id, seats, expires_at)
    values (t_rc($1), 'circle_3', 20, 'never_bound', 'app_store', 'U-sub', null, null, $1, 3, now() + interval '30 days') returning id`, [buyer])).id;
  mark(!!unbound, '未結び（group_id・bound_at が NULL）のサークルプランを持てる（DEC-037 決定3）');
  await expectFail(db, 'グループに結んだのに bound_at が無いと CHECK で止まる', 'group_plans_check',
    `insert into group_plans (purchaser_rc_id, product_id, member_limit, store, store_subscription_id, group_id, bound_at, purchaser_user_id, seats, expires_at) values (t_rc($2), 'circle_3', 20, 'app_store', 'X-sub', $1, null, $2, 3, now() + interval '30 days')`, [B.g, B.second]);
  await expectFail(db, 'ストアは app_store・play_store だけ', 'group_plans_store_check',
    `insert into group_plans (purchaser_rc_id, product_id, member_limit, unbound_reason, store, store_subscription_id, group_id, bound_at, purchaser_user_id, seats, expires_at) values (t_rc($1), 'circle_3', 20, 'never_bound', 'web', 'W-sub', null, null, $1, 3, now() + interval '30 days')`, [B.member]);
  await expectFail(db, '未結びのプランに枠は付けられない（(plan_id, group_id) の外部キー）', 'foreign key',
    `insert into group_plan_seats (plan_id, group_id, user_id, assigned_by) values ($1, $2, $3, $3)`, [unbound, B.g, buyer]);
  // 14版目: can_table (c)（未結びのプランを買った人）の4場面は、(c) を凍結したので外した（DEC-066。本文 §3e）。表の形の場面は凍結の形として残す
  // 14版目で足した確かめ: 未結びの期限内のプランを買った人でも、持ち主でも有料でもなければ卓モードは使えない（(c) が判定に残っていないこと）
  await as(db, buyer);
  mark(!(await one(db, `select private.can_table($1) as v`, [B.g])).v, '未結びのサークルプランを買った人も、このグループで卓モードを使えない（(c) は凍結）');
  await as(db, null);
  await expectFail(db, '1グループに結ばれている行は1つ（B のプランがあるうちは2つ目を結べない。9版目のレビュー F9-7）', 'group_plans_one_per_group',
    `update group_plans set group_id = $1, bound_at = now(), unbound_reason = null where id = $2`, [B.g, unbound]);
  await db.query(`delete from group_plan_seats where plan_id = $1`, [B.plan]);
  await db.query(`update group_plans set group_id = null, bound_at = null, last_group_id = $2, unbound_reason = 'expired' where id = $1`, [B.plan, B.g]);
  await expectOk(db, '未結びのプランを後からグループに結べる（NULL → 値の1回）', `update group_plans set group_id = $1, bound_at = now(), unbound_reason = null where id = $2`, [B.g, unbound]);
  await expectFail(db, '結んだプランを別のグループへ付け替えると止まる（DEC-037 決定4）', 'group_plans are bound once',
    `update group_plans set group_id = $1 where id = $2`, [A.g, unbound]);
  await expectOk(db, '結んだプランを未結びに戻すのは通る（9版目・DEC-041。理由を付ける）',
    `update group_plans set group_id = null, bound_at = null, unbound_reason = 'slot_taken' where id = $1`, [unbound]);
  await expectOk(db, '前のグループへ戻す（NULL → 値）は通る（DEC-041 決定1）', `update group_plans set group_id = $1, bound_at = now(), unbound_reason = null where id = $2`, [B.g, unbound]);
  await expectOk(db, '同じグループで結び直す（通知の再送）は通る（F8-13）', `update group_plans set group_id = $1 where id = $2`, [B.g, unbound]);
  await expectOk(db, '結んだ後も期限と買った人は直せる（更新・付け替えの通知）', `update group_plans set expires_at = now() + interval '60 days', purchaser_user_id = $1 where id = $2`, [B.owner, unbound]);
  // circle_plan_reservations
  await expectFail(db, '所属していないグループは予約できない（所属への外部キー）', 'foreign key',
    `insert into circle_plan_reservations (user_id, group_id) values ($1, $2)`, [buyer, A.g]);
  await expectOk(db, '所属しているグループは予約できる', `insert into circle_plan_reservations (user_id, group_id) values ($1, $2)`, [buyer, B.g]);
  await expectFail(db, '予約は1人1件（2件目は主キーで止まる。RPC は上書きする）', 'circle_plan_reservations_pkey',
    `insert into circle_plan_reservations (user_id, group_id) values ($1, $2)`, [buyer, B.g]);
  await db.query(`delete from group_memberships where group_id = $1 and user_id = $2`, [B.g, buyer]);
  mark(await count(db, `select count(*) from circle_plan_reservations where user_id = $1`, [buyer]) === 0, 'グループを抜けたら、そのグループへの予約は消える');
  // ad_interstitials
  await expectFail(db, '全画面の広告は1人1日1回（同じ日の2行目は主キーで止まる）', 'ad_interstitials_pkey',
    `insert into ad_interstitials (user_id, shown_on) values ($1, current_date)`, [A.newbie]);
  await expectOk(db, '次の日は出せる', `insert into ad_interstitials (user_id, shown_on) values ($1, current_date + 1)`, [A.newbie]);
  // ai_commentary_attempts（8版目のレビュー C8-6・F8-5・ALT-02）
  const used = async g => count(db, `select count(*) from ai_commentary_attempts where group_id = $1 and used_on = current_date and kind = 'manual'
    and (status = 'done' or (status = 'pending' and started_at > now() - interval '5 minutes'))`, [g]);
  const pend = (await one(db, `insert into ai_commentary_attempts (group_id, used_on, kind, status) values ($1, current_date, 'manual', 'pending') returning id`, [B.g])).id;
  mark(await used(B.g) === 2, '手入力の日: done 1件＋取ったばかりの pending 1件で2回ぶん（3回目の枠は取れない）');
  await db.query(`update ai_commentary_attempts set started_at = now() - interval '10 minutes' where id = $1`, [pend]);
  mark(await used(B.g) === 1, '時効を過ぎた pending は数えない（落ちた試みが枠を塞がない）');
  await expectOk(db, '時効の pending は failed へ直せる', `update ai_commentary_attempts set status = 'failed', finished_at = now() where id = $1`, [pend]);
  await expectFail(db, 'pending でないのに終わった時刻が無いと CHECK で止まる', 'ai_commentary_attempts_check1',
    `insert into ai_commentary_attempts (group_id, used_on, kind, status) values ($1, current_date, 'manual', 'failed')`, [B.g]);
  await expectFail(db, '卓の日の試みは半荘を指す（手入力の日は指さない）', 'ai_commentary_attempts_check',
    `insert into ai_commentary_attempts (group_id, used_on, kind, status) values ($1, current_date, 'table', 'pending')`, [B.g]);
  await db.query(`update ai_commentary_attempts set status = 'failed' where hanchan_id = $1`, [B.h]);
  await expectOk(db, '卓の日: failed の後は同じ半荘でまた枠を取れる（DEC-033 の［もう一度作る］）',
    `insert into ai_commentary_attempts (group_id, used_on, kind, hanchan_id, status) values ($1, current_date, 'table', $2, 'pending')`, [B.g, B.h]);
  await expectFail(db, '卓の日: pending の間は同じ半荘で2本目を取れない', 'ai_commentary_attempts_one_per_hanchan',
    `insert into ai_commentary_attempts (group_id, used_on, kind, hanchan_id, status) values ($1, current_date, 'table', $2, 'pending')`, [B.g, B.h]);
  // billing_events
  await expectFail(db, '同じ event の id は二度入らない', 'billing_events_pkey',
    `insert into billing_events (event_id, type, app_user_id, environment) values ('A-ev', 'RENEWAL', 'x', 'PRODUCTION')`);
  await expectOk(db, 'TRANSFER の通知は app_user_id 無しで受け取れる（F8-1。項目は公式で確かめた）',
    `insert into billing_events (event_id, type, transferred_from, transferred_to, environment) values ('TR-ev', 'TRANSFER', '{old}', '{new}', 'PRODUCTION')`);
  await expectFail(db, 'TRANSFER は移動元と移動先を持つ', 'billing_events_check1',
    `insert into billing_events (event_id, type, environment) values ('TR2-ev', 'TRANSFER', 'PRODUCTION')`);
  await expectFail(db, 'TRANSFER 以外は app_user_id を持つ', 'billing_events_check2',
    `insert into billing_events (event_id, type, environment) values ('R2-ev', 'RENEWAL', 'PRODUCTION')`);
  await expectOk(db, '一時的な失敗は outcome を付けずに再試行の列だけ進める（C8-4・F8-3）',
    `update billing_events set attempts = attempts + 1, next_try_at = now() + interval '5 minutes', last_error = 'timeout' where event_id = 'TR-ev'`);
  mark(await count(db, `select count(*) from billing_events where processed_at is null and next_try_at <= now()`) === 0
    && await count(db, `select count(*) from billing_events where processed_at is null`) === 1, '再試行の待ちの行は、時刻が来るまで拾われない');
  await expectOk(db, 'SANDBOX の通知も受け取りは記録できる', `insert into billing_events (event_id, type, app_user_id, environment, processed_at, outcome) values ('S-ev', 'RENEWAL', 'x', 'SANDBOX', now(), 'skipped_sandbox')`);
  await expectFail(db, '環境は PRODUCTION・SANDBOX だけ', 'billing_events_environment_check',
    `insert into billing_events (event_id, type, app_user_id, environment) values ('T-ev', 'RENEWAL', 'x', 'TEST')`);
  await expectFail(db, '反映した時刻と結果は揃って入る', 'billing_events_check',
    `insert into billing_events (event_id, type, app_user_id, environment, processed_at) values ('P-ev', 'RENEWAL', 'x', 'PRODUCTION', now())`);
  await expectFail(db, '反映の記録は受け取った通知を指す', 'foreign key',
    `insert into billing_syncs (app_user_id, user_id, event_id, rc_request_date) values ($1::text, $1::uuid, 'no-such-ev', now())`, [A.owner]);
  await expectOk(db, '通知を保存期間で消しても反映の記録は残る（F8-9）', `delete from billing_events where event_id = 'B-ev'`);
  mark(await count(db, `select count(*) from billing_syncs where app_user_id = $1 and event_id is null`, [B.owner]) === 1, '反映の記録の event_id だけ NULL');
  // 退会
  await expectOk(db, '予約・広告・反映の記録がある人の退会が通る', `select delete_account($1)`, [A.newbie]);
  mark(await count(db, `select count(*) from circle_plan_reservations where user_id = $1`, [A.newbie]) === 0
    && await count(db, `select count(*) from ad_interstitials where user_id = $1`, [A.newbie]) === 0, '退会で予約と広告の行が消える');
  await expectOk(db, '反映の記録がある持ち主の退会も通る', `select delete_account($1)`, [A.owner]);
  mark(await count(db, `select count(*) from billing_syncs where event_id = 'A-ev' and user_id is null`) === 1, '反映の記録は残り、user_id だけ NULL');
  mark(await count(db, `select count(*) from billing_events where event_id = 'A-ev'`) === 1, '受け取った通知は退会で消えない（保存期間は TBD-006）');
}

console.log('— 24: 9版目のサークルプラン（1グループ1つ・課金用の ID・猶予・戻る。DEC-040〜042）—');
{
  const db = await fresh();
  const A = await stage(db, 'A');
  const B = await stage(db, 'B');
  // 14版目: この節の判定の場面（can_table (b)(c)・DEC-029 の can_reopen）は凍結で外した（DEC-066・067。外した所に理由を書いた）。表の形の場面は残す
  // billing_customers
  const rcOwner = (await one(db, `select purchaser_rc_id from group_plans where id = $1`, [A.plan])).purchaser_rc_id;
  await expectFail(db, '買った人の行は1人1つ（同じ課金用の ID で2つ目は止まる）', 'group_plans_purchaser_rc_id_key',
    `insert into group_plans (purchaser_rc_id, product_id, member_limit, unbound_reason, store, store_subscription_id, purchaser_user_id, seats, expires_at) values ($1, 'circle_3', 20, 'never_bound', 'play_store', 'dup', $2, 3, now() + interval '30 days')`, [rcOwner, A.owner]);
  await expectFail(db, '未結びなのに理由が無いと CHECK で止まる', 'group_plans_check1',
    `insert into group_plans (purchaser_rc_id, product_id, member_limit, store, store_subscription_id, purchaser_user_id, seats, expires_at) values (t_rc($1), 'circle_3', 20, 'play_store', 'nr', $1, 3, now() + interval '30 days')`, [A.newbie]);
  await expectFail(db, '結んだのに理由が残ると CHECK で止まる', 'group_plans_check1',
    `insert into group_plans (purchaser_rc_id, product_id, member_limit, unbound_reason, store, store_subscription_id, group_id, bound_at, purchaser_user_id, seats, expires_at) values (t_rc($1), 'circle_3', 20, 'slot_taken', 'play_store', 'br', $2, now(), $1, 3, now() + interval '30 days')`, [B.newbie, B.g]);
  await expectFail(db, '結んだ値を別の値へ付け替えると止まる（DEC-041 決定3）', 'group_plans are bound once',
    `update group_plans set group_id = $1 where id = $2`, [B.g, A.plan]);
  await expectFail(db, '枠を消さずに未結びへ戻すと外部キーで止まる（先に枠を消す）', 'foreign key',
    `update group_plans set group_id = null, bound_at = null, unbound_reason = 'slot_taken' where id = $1`, [A.plan]);
  // 猶予
  await db.query(`update group_plans set expires_at = now() - interval '1 hour', grace_until = now() + interval '3 days' where id = $1`, [A.plan]);
  // 14版目: 「猶予の間は枠の人は卓モードを使える」（can_table (b)）は凍結で外した（DEC-066）
  const live = async g => count(db, `select count(*) from group_plans where group_id = $1 and greatest(expires_at, coalesce(grace_until, expires_at)) > now()`, [g]);
  mark(await live(A.g) === 1, '1グループ1つの検査の補助: 猶予の間は「期限内のプランがある」（ほかの持ち主は予約できない）');
  // 14版目: 猶予の間・後の can_reopen の2場面（DEC-029 決定1・2・C9-5）は外した。清算を解けるのは持ち主だけ（DEC-067 決定1。「22 清算を解ける人」で試す）
  await db.query(`update group_plans set grace_until = now() - interval '1 second' where id = $1`, [A.plan]);
  mark(await live(A.g) === 0, '猶予が過ぎたら「期限内のプラン」は無い（1グループ1つの検査の補助の境界。卓モードの判定の場面は can_table (b) の凍結で外した）');
  mark(await count(db, `select count(*) from group_plans where group_id = $1`, [A.g]) === 1, '切れても枠を空ける仕事が戻すまで、行はグループに結ばれたまま（ほかの人は結べない）');
  await db.query(`update group_plans set expires_at = now() + interval '30 days', grace_until = null where id = $1`, [A.plan]);
  // 14版目: 「段階を下げる」（席の古い順・can_table (b)）の2場面と「消されたグループ」（can_table (c)）の2場面は凍結で外した（DEC-066。本文 §3e）
  // 課金用の ID は1人1つ
  await expectFail(db, '同じ人に2つ目の課金用の ID は作れない（billing_customers.user_id の一意）', 'billing_customers_user_id_key',
    `insert into billing_customers (rc_app_user_id, user_id) values ('rc-other', $1)`, [A.owner]);
  // 前のグループへ戻す（last_group_id）
  await db.query(`delete from group_plan_seats where plan_id = $1`, [A.plan]);
  await expectOk(db, '枠を空ける仕事: 未結び（expired）へ戻し、前のグループを last_group_id に残す',
    `update group_plans set group_id = null, bound_at = null, last_group_id = $2, unbound_reason = 'expired' where id = $1`, [A.plan, A.g]);
  await expectOk(db, '買い直しで前のグループ（last_group_id）へ戻す（DEC-041 決定1）',
    `update group_plans set group_id = last_group_id, bound_at = now(), unbound_reason = null, expires_at = now() + interval '30 days' where id = $1`, [A.plan]);
  // 退会
  const rcSecond = await one(db, `select t_rc($1) as v`, [B.second]);
  await expectOk(db, '課金用の ID がある人の退会が通る', `select delete_account($1)`, [B.second]);
  mark(await count(db, `select count(*) from billing_customers where rc_app_user_id = $1 and user_id is null`, [rcSecond.v]) === 1,
    '退会で課金用の ID は残り、アカウントとの対応だけ切れる（DEC-042 決定2）');
}

console.log('— 25: 10〜11版目の実況（前回の日の分・清算していない日は残す・名前は枠の参照・押せる人・自動の呼び出し。DEC-044〜050）—');
{
  const db = await fresh();
  const A = await stage(db, 'A');
  const B = await stage(db, 'B');
  const rows = async g => count(db, `select count(*) from ai_commentaries where group_id = $1`, [g]);
  const cp = async (u, h) => { await as(db, u); return (await one(db, `select private.can_press_table_commentary($1) as v`, [h])).v; };
  const ok = async (sid, today = null) => (await one(db, `select private.commentary_day_ok($1, coalesce($2::date, current_date)) as v`, [sid, today])).v;
  const sess = async (g, rv, u, day, lt = null) => (await one(db, `insert into sessions (group_id, live_table_id, played_on, rule_version_id, created_by) values ($1, $2, $3::date, $4, $5) returning id`, [g, lt, day, rv, u])).id;
  // 対局日の写し・同じ対局日の2卓
  await db.query(`insert into ai_commentaries (group_id, session_id, played_on, kind, body) values ($1, $2, '2000-01-01', 'manual', '{}')`, [A.g, A.s]);
  mark(await count(db, `select count(*) from ai_commentaries where group_id = $1 and played_on = current_date`, [A.g]) === 3, '対局日は端末の値でなく、トリガーがセッションから写す');
  const lt2 = (await one(db, `insert into live_tables (id, group_id, started_by, status, seq, rev, started_at, updated_at) values (gen_random_uuid(), $1, $2, 'ended', 1, 1, now(), now()) returning id`, [A.g, A.second])).id;
  const s2 = await sess(A.g, A.rv, A.second, 'today', lt2);
  const h2 = (await one(db, `insert into hanchans (client_hanchan_id, session_id, idx, source, calc_version, ended_at) values (gen_random_uuid(), $1, 1, 'table', 1, now()) returning id`, [s2])).id;
  await expectOk(db, '同じ対局日のもう1つの卓の文も並べて残る',
    `insert into ai_commentaries (group_id, session_id, played_on, kind, hanchan_id, body) values ($1, $2, current_date, 'table', $3, '{}')`, [A.g, s2, h2]);
  // 30日（DEC-052）: 入れ替えは無く、どの日の文も並んで残る
  const sOld = await sess(A.g, A.rv, A.owner, '2000-01-01');
  const sY = await sess(A.g, A.rv, A.owner, 'yesterday');
  await db.query(`insert into ai_commentaries (group_id, session_id, played_on, kind, body) values ($1, $2, current_date, 'manual', '{}')`, [A.g, sY]);
  mark(await count(db, `select count(distinct played_on) from ai_commentaries where group_id = $1`, [A.g]) === 2, '別の日の文を足しても前の日の文は消えない（入れ替えは無い。日をまたいだ2卓・先週の分も並ぶ）');
  mark(await ok(sY) && await ok(A.s), '30日の中の日には作れる（昨日・今日）');
  mark(!(await ok(sOld)), '対局日が30日より前の日には作れない');
  mark(await ok(A.s, '2099-01-01') === false && await ok(A.s, null), '対局日から30日を過ぎると作れない（30日目までは作れる）');
  const d30 = await sess(A.g, A.rv, A.owner, '2000-01-31');
  mark(await ok(d30, '2000-03-01') && !(await ok(d30, '2000-03-02')), '境界: 対局日＋30日の日までは作れ、その次の日は作れない');
  await db.query(`update sessions set deleted_at = now() where id = $1`, [sY]);
  mark(!(await ok(sY)), 'ゴミ箱の日には作れない');
  await db.query(`update sessions set deleted_at = null where id = $1`, [sY]);
  await db.query(`delete from ai_commentaries where group_id = $1 and played_on < current_date - 30`, [A.g]);
  mark(await count(db, `select count(*) from ai_commentaries where group_id = $1`, [A.g]) === 5, '30日を過ぎた文を消す仕事（played_on < 今日-30）は、30日の中の文を消さない');
  // 卓の日に手入力で足した半荘（DEC-053 決定1）
  const hm = (await one(db, `insert into hanchans (client_hanchan_id, session_id, idx, source, calc_version, ended_at) values (gen_random_uuid(), $1, 2, 'manual', 1, now()) returning id`, [s2])).id;
  await expectOk(db, '卓の日に手入力で足した半荘の実況は kind=manual でその半荘を指せる',
    `insert into ai_commentaries (group_id, session_id, played_on, kind, hanchan_id, body) values ($1, $2, current_date, 'manual', $3, '{}')`, [A.g, s2, hm]);
  await expectOk(db, 'その試みも kind=manual で半荘を指せる',
    `insert into ai_commentary_attempts (group_id, used_on, kind, hanchan_id, status, finished_at) values ($1, current_date, 'manual', $2, 'done', now())`, [A.g, hm]);
  // 13版目（DEC-060 決定2・F12-7・F12-11）
  await expectFail(db, '卓の日に手入力で足した半荘も1半荘1回（done の後に2本目の枠は取れない）', 'ai_commentary_attempts_one_per_hanchan',
    `insert into ai_commentary_attempts (group_id, used_on, kind, hanchan_id, status) values ($1, current_date, 'manual', $2, 'pending')`, [A.g, hm]);
  const hx2 = (await one(db, `insert into hanchans (client_hanchan_id, session_id, idx, source, calc_version, ended_at) values (gen_random_uuid(), $1, 3, 'manual', 1, now()) returning id`, [s2])).id;
  await expectOk(db, '[DB では防がない] kind=table で source=manual の半荘を指せる（RPC が断る）',
    `insert into ai_commentaries (group_id, session_id, played_on, kind, hanchan_id, body) values ($1, $2, current_date, 'table', $3, '{}')`, [A.g, s2, hx2]);
  // 13版目（DEC-059・CT5-1・FT5-2）: 写しは生成の間だけ・直した数と止められた数
  await expectOk(db, 'pending の試みは写し（記号 → 枠の ID）を持てる',
    `insert into ai_commentary_attempts (group_id, used_on, kind, status, name_map) values ($1, current_date, 'manual', 'pending', '{"P1":"x"}')`, [A.g]);
  await expectFail(db, 'done・failed の試みに写しを残すと CHECK で止まる', 'ai_commentary_attempts_map_while_pending',
    `insert into ai_commentary_attempts (group_id, used_on, kind, status, finished_at, name_map) values ($1, current_date, 'manual', 'failed', now(), '{"P1":"x"}')`, [A.g]);
  await expectFail(db, '直した数は負にならない', 'ai_commentary_attempts_repaired_count_check',
    `insert into ai_commentary_attempts (group_id, used_on, kind, status, finished_at, repaired_count) values ($1, current_date, 'manual', 'done', now(), -1)`, [A.g]);
  await expectOk(db, '止められた数（invalid_prompt）を持てる・入力は持たない',
    `insert into ai_commentary_attempts (group_id, used_on, kind, status, finished_at, refused_count) values ($1, current_date, 'manual', 'failed', now(), 2)`, [A.g]);
  // 13版目のレビュー（F13-1・F13-7）
  await expectFail(db, '止められた数は1回の呼び出しの中なので3まで', 'ai_commentary_attempts_refused_count_check',
    `insert into ai_commentary_attempts (group_id, used_on, kind, status, finished_at, refused_count) values ($1, current_date, 'manual', 'failed', now(), 4)`, [A.g]);
  const stale = (await one(db, `insert into ai_commentary_attempts (group_id, used_on, kind, status, name_map, started_at) values ($1, current_date, 'manual', 'pending', '{"P1":"x"}', now() - interval '10 minutes') returning id`, [A.g])).id;
  await expectFail(db, '時効の pending を写しを残したまま failed に直すと止まる', 'ai_commentary_attempts_map_while_pending',
    `update ai_commentary_attempts set status = 'failed', finished_at = now() where id = $1`, [stale]);
  await expectOk(db, '時効の pending は写しを NULL にして failed に直せる（F13-1）',
    `update ai_commentary_attempts set status = 'failed', finished_at = now(), name_map = null where id = $1`, [stale]);
  mark(await rows(B.g) === 2, 'ほかのグループの文には効かない');
  // 表の守り
  await expectFail(db, '卓の日の文は1半荘1行', 'ai_commentaries_one_per_hanchan',
    `insert into ai_commentaries (group_id, session_id, played_on, kind, hanchan_id, body) values ($1, $2, current_date, 'table', $3, '{}')`, [B.g, B.s, B.h]);
  await expectFail(db, '卓の日の文は半荘を指す', 'ai_commentaries_check',
    `insert into ai_commentaries (group_id, session_id, played_on, kind, body) values ($1, $2, current_date, 'table', '{}')`, [B.g, B.s]);
  await expectFail(db, 'ほかのグループのセッションは指せない', 'foreign key',
    `insert into ai_commentaries (group_id, session_id, played_on, kind, body) values ($1, $2, current_date, 'manual', '{}')`, [B.g, A.s]);
  const hx = (await one(db, `insert into hanchans (client_hanchan_id, session_id, idx, source, calc_version, ended_at) values (gen_random_uuid(), $1, 9, 'table', 1, now()) returning id`, [A.s])).id;
  await expectFail(db, 'ほかのセッションの半荘は指せない', 'foreign key',
    `insert into ai_commentaries (group_id, session_id, played_on, kind, hanchan_id, body) values ($1, $2, current_date, 'table', $3, '{}')`, [A.g, sY, hx]);
  await expectFail(db, '文を残したまま半荘を消すと外部キーで止まる（ゴミ箱の完全削除の順）', 'foreign key',
    `delete from hanchans where id = $1`, [B.h]);
  // 名前は枠の参照（DEC-049）: 表示名を変えても・連携が外れても・退会しても消えない
  await db.query(`update group_players set display_name = 'B-新' where id = $1`, [B.pl[3]]);
  await db.query(`delete from group_memberships where group_id = $1 and user_id = $2`, [B.g, B.member]);
  await db.query(`select delete_account($1)`, [B.second]);
  mark(await rows(B.g) === 2, '表示名の変更・連携している人が抜ける・退会では文は消えない（DEC-049。名前は枠の参照）');
  // 実況の試みの invoked
  await expectFail(db, '手入力の試みに auto は無い（押したときだけ）', 'ai_commentary_attempts_check2',
    `insert into ai_commentary_attempts (group_id, used_on, kind, status, invoked) values ($1, current_date, 'manual', 'pending', 'auto')`, [A.g]);
  await db.query(`update ai_commentary_attempts set status = 'failed' where hanchan_id = $1`, [A.h]);
  await expectOk(db, '卓の日の試みは auto で取れる',
    `insert into ai_commentary_attempts (group_id, used_on, kind, hanchan_id, status, invoked) values ($1, current_date, 'table', $2, 'pending', 'auto')`, [A.g, A.h]);
  mark(await count(db, `select count(*) from ai_commentary_attempts where hanchan_id = $1`, [A.h]) === 2, '1半荘の試みは、状態を問わず行の数で数える（failed 1＋pending 1＝2行）');
  // 14版目: サークルのグループの押せる人（②・DEC-045 決定2・DEC-050 決定2）と取っておく間（DEC-050 決定3）の5場面は凍結で外した（DEC-066。本文 §3e）。
  //   代わりに、結ばれたサークルプランがあっても（期限内・取っておく間とも）押せるのは①開いた本人と③その日の顔ぶれだけ、を確かめる
  //   （A。持ち主＝卓を開いた人・member＝顔ぶれ・second＝顔ぶれ・newbie＝枠なし）
  mark(await cp(A.owner, A.h) && await cp(A.member, A.h) && await cp(A.second, A.h) && !(await cp(A.newbie, A.h)),
    '結ばれたサークルプランがあっても（凍結）、押せるのは開いた本人とその日の顔ぶれ。枠の無い人は押せない');
  mark(await cp(A.second, h2), '卓を開いた本人は押せる（①）');
  await db.query(`update group_plans set expires_at = now() - interval '1 hour', grace_until = now() - interval '1 second' where id = $1`, [A.plan]);
  mark(await cp(A.owner, A.h) && await cp(A.second, A.h), '猶予の後の取っておく間でも押せる（取っておく間は凍結。13版目の期待を反転）');
  // 個人プランの卓（サークルプランの無いグループ。C を作る）
  const C = await stage(db, 'C');
  await db.query(`delete from group_plan_seats where plan_id = $1`, [C.plan]);
  await db.query(`update group_plans set group_id = null, bound_at = null, unbound_reason = 'slot_taken' where id = $1`, [C.plan]);
  const lt4 = (await one(db, `insert into live_tables (id, group_id, started_by, status, seq, rev, started_at, updated_at) values (gen_random_uuid(), $1, $2, 'ended', 1, 1, now(), now()) returning id`, [C.g, C.second])).id;
  const s4 = await sess(C.g, C.rv, C.second, 'today', lt4);
  for (const [i, n] of [[1, 0], [2, 1]]) await db.query(`insert into session_players (session_id, group_id, player_id, roster_no) values ($1,$2,$3,$4)`, [s4, C.g, C.pl[i], n]);
  const h4 = (await one(db, `insert into hanchans (client_hanchan_id, session_id, idx, source, calc_version, ended_at) values (gen_random_uuid(), $1, 1, 'table', 1, now()) returning id`, [s4])).id;
  mark(await cp(C.second, h4) && await cp(C.member, h4), '個人プランの卓: 卓を開いた人とその日の顔ぶれ（無料の人も）は押せる（DEC-045 決定1）');
  mark(!(await cp(C.owner, h4)) && !(await cp(C.newbie, h4)), '個人プランの卓: 持ち主でも、その日に卓にいなければ押せない');
  await db.query(`delete from group_memberships where group_id = $1 and user_id = $2`, [C.g, C.member]);
  mark(!(await cp(C.member, h4)), 'グループを抜けた顔ぶれは押せない');
  await db.query(`update groups set deleted_at = now() where id = $1`, [C.g]);
  mark(!(await cp(C.second, h4)), '消されたグループでは卓を開いた人も押せない');
}

console.log('— 25b: 10版目のレビュー（search_path の空の RPC の中のトリガー・消さない操作。C10-1・F10-1・F10-12・F10-14）—');
{
  const db = await fresh();
  const A = await stage(db, 'A');
  const rows = async g => count(db, `select count(*) from ai_commentaries where group_id = $1`, [g]);
  // 本文 §3b の RPC と同じ set search_path = '' を持つ関数（検証の補助。RPC そのものではない）
  await db.exec(`
    create function t_sp_rename(pid uuid, nm text) returns void language plpgsql security definer set search_path = '' as $f$ begin update public.group_players set display_name = nm where id = pid; end $f$;
    create function t_sp_leave(g uuid, u uuid) returns void language plpgsql security definer set search_path = '' as $f$ begin delete from public.group_memberships where group_id = g and user_id = u; end $f$;
    create function t_sp_put(g uuid, s uuid) returns void language plpgsql security definer set search_path = '' as $f$ begin insert into public.ai_commentaries (group_id, session_id, played_on, kind, body) values (g, s, current_date, 'manual', '{}'); end $f$;`);
  await expectOk(db, 'search_path が空の関数の中から文を足せる（対局日のトリガーが通る）', `select t_sp_put($1, $2)`, [A.g, A.s]);
  mark(await rows(A.g) === 3, '足した文が入った');
  await expectOk(db, 'search_path が空の関数の中から枠の表示名を変えられる', `select t_sp_rename($1, 'A-新')`, [A.pl[3]]);
  await expectOk(db, 'search_path が空の関数の中から、連携している人の所属を消せる（所属の後始末・枠の released のトリガーが通る）', `select t_sp_leave($1, $2)`, [A.g, A.member]);
  await db.query(`update group_players set archived_at = now() where id = $1`, [A.pl[1]]);
  mark(await rows(A.g) === 3, '表示名の変更・連携が外れる・アーカイブで文は消えない（DEC-049）');
  // 同じ対局日に手入力の日と卓の日の文が並ぶ（F10-14 の 7）
  const sm = (await one(db, `insert into sessions (group_id, played_on, rule_version_id, created_by) values ($1, current_date, $2, $3) returning id`, [A.g, A.rv, A.owner])).id;
  await expectOk(db, '同じ対局日の手入力のセッションの文も並べて残る（kind が混ざる）',
    `insert into ai_commentaries (group_id, session_id, played_on, kind, body) values ($1, $2, current_date, 'manual', '{}')`, [A.g, sm]);
  mark(await count(db, `select count(distinct kind) from ai_commentaries where group_id = $1`, [A.g]) === 2, '手入力と卓の文が同じ日に並ぶ');
  // 表示名はグループで一意（DEC-051）
  await expectFail(db, '同じグループに同じ表示名の枠は作れない（アーカイブした枠も数える）', 'group_players_group_id_display_name_key',
    `insert into group_players (group_id, display_name, color) values ($1, 'A-P1', '#000')`, [A.g]);
  await expectFail(db, 'ほかの枠と同じ表示名へは変えられない', 'group_players_group_id_display_name_key',
    `update group_players set display_name = 'A-P0' where id = $1`, [A.pl[2]]);
  const G2 = (await one(db, `insert into groups (name) values ('G2') returning id`)).id;
  mark((await one(db, `select ai_commentary_enabled as v from groups where id = $1`, [G2])).v === true, '新しいグループは AI 実況を既定で使う（13版目・DEC-062）');
  await expectOk(db, '1文字の表示名も作れる（13版目・DEC-059 で DEC-053 決定2 を外した）',
    `insert into group_players (group_id, display_name, color) values ($1, '南', '#000')`, [A.g]);
  await expectOk(db, '囲みの記号を含む表示名も作れる（DEC-059 で DEC-053 決定3 を外した。LLM へは記号で送る）',
    `insert into group_players (group_id, display_name, color) values ($1, '⟦太郎⟧', '#000')`, [A.g]);
  await expectOk(db, '前後の空白・全角半角が違えば別の名前として通る（DEC-051 の今の読み。空白は RPC が落とす）', `insert into group_players (group_id, display_name, color) values ($1, 'Ａ-P0', '#000')`, [A.g]);
  await db.exec(`create function t_sp_rebind(pid uuid) returns void language plpgsql security definer set search_path = '' as $f$ begin update public.group_plans set expires_at = expires_at + interval '1 day' where id = pid; end $f$;`);
  await expectOk(db, 'search_path が空の関数の中から group_plans を直せる（付け替えないトリガーが通る）', `select t_sp_rebind($1)`, [A.plan]);
  await expectOk(db, 'ほかのグループなら同じ表示名でよい', `insert into group_players (group_id, display_name, color) values ($1, 'A-P0', '#000')`, [G2]);
}

console.log('— 14版目のレビュー（C14-1・F14-1）: 持ち主が抜けた後、元の持ち主が見る人として戻ったときの卓（15版目・DEC-073 で引き継がない形に）—');
// 15版目（DEC-073）: 14版目の「見る人が引き継ぐ」「新しい持ち主も前の人の卓には足さない」は、［引き継ぐ］が無くなったので外した。
//   代わりに、ほかの見る人もその卓に足せない・グループは持ち主0人のまま、を見る。元の持ち主は戻っても後着の半荘を足せない、は残した
{
  const db = await fresh();
  const A = await stage(db, 'A');
  const lt = '00000000-0000-0000-0000-0000000000c1';
  await paidOwner(db, A.owner);
  await as(db, A.owner);
  await expectOk(db, '有料の持ち主が卓を開く', `select open_live_table($1, $2)`, [A.g, lt]);
  mark((await one(db, `select table_late_save_ok($1) as v`, [lt])).v === true, '持ち主のままなら、開いた本人の後着の半荘は受ける');
  await as(db, null);
  await db.query(`delete from group_memberships where group_id = $1 and user_id = $2`, [A.g, A.owner]);
  mark((await one(db, `select status from live_tables where id = $1`, [lt])).status === 'ended', '持ち主が抜けたら卓は ended（DEC-061 決定3）');
  await db.query(`insert into group_memberships (group_id, user_id) values ($1, $2)`, [A.g, A.owner]);
  mark(await count(db, `select count(*) from group_memberships where group_id = $1 and role = 'owner'`, [A.g]) === 0, '元の持ち主は見る人として戻れるが、持ち主は0人のまま（DEC-073 決定5）');
  await as(db, A.owner);
  mark((await one(db, `select table_late_save_ok($1) as v`, [lt])).v === false, '見る人として戻った元の持ち主の、自分が開いた卓への後着の半荘は受けない（DEC-061 決定3・DEC-067 決定1・DEC-073 決定5）');
  mark((await one(db, `select table_continue_ok($1) as v`, [lt])).v === false, '見る人として戻った元の持ち主は、卓の続きも書けない');
  await as(db, A.newbie);
  mark((await one(db, `select table_late_save_ok($1) as v`, [lt])).v === false && (await one(db, `select table_continue_ok($1) as v`, [lt])).v === false, 'ほかの見る人も、その卓には足せない（開いた本人でも持ち主でもない）');
  await as(db, null);
}

console.log('— 15版目（DEC-074 決定2）: 読むだけのグループでは、見る人が新しく実況を作れない —');
{
  const db = await fresh();
  const A = await stage(db, 'A');
  const press = async (u) => { await as(db, u); const v = (await one(db, `select private.can_press_table_commentary($1) as v`, [A.h])).v; await as(db, null); return v; };
  let presser = null;
  for (const u of [A.second, A.member, A.newbie]) { if (await press(u)) { presser = u; break; } }
  mark(presser !== null, '持ち主がいる間は、その日の顔ぶれの見る人が［実況を作る］を押せる');
  await db.query(`delete from group_memberships where group_id = $1 and user_id = $2`, [A.g, A.owner]);
  mark(presser !== null && (await press(presser)) === false, '持ち主が抜けて読むだけになったら、同じ人でも押せない（DEC-074 決定2）');
}

console.log('— 15版目のレビュー（ALT-01・C15-1〜3）: private.has_owner —');
{
  const db = await fresh();
  const A = await stage(db, 'A');
  const B = await stage(db, 'B');
  const ho = async (g) => (await one(db, `select private.has_owner($1) as v`, [g])).v;
  mark(await ho(A.g) === true && await ho(B.g) === true, '持ち主のいるグループで has_owner は真');
  await db.query(`delete from group_memberships where group_id = $1 and user_id = $2`, [A.g, A.owner]);
  mark(await ho(A.g) === false && await ho(B.g) === true, '持ち主が抜けたグループだけ偽（ほかのグループは変わらない）');
}

console.log('— 28: 16版目（DEC-075）: 卓モードのお試し（最初の8半荘・アカウントごと）—');
// 試していないこと: 同時に2つの保存が残り1を見る場面（人の鍵の働き。PGlite は1接続＝§5 の14 と同じ）・save_hanchan の「保存済み」の判定
//   （client_hanchan_id の照合は写していない。ここの再送は table_trial_on_save を2度呼ぶ形）
// 卓の日のセッションと、その卓の半荘を作る補助（save_hanchan の受け付けの写しではない。数えの部分だけを table_trial_on_save で呼ぶ）
const trialKit = async (db, G) => {
  // 通信断の卓の最初の半荘: 卓の行を作る → セッション → 半荘 → 数える、を1つの文（1つのトランザクション）で行う（16版目のレビュー C16-3）
  await db.exec(`create or replace function t_offline_first(g uuid, lt uuid, rv uuid, owner uuid) returns uuid language plpgsql as $f$
    declare sid uuid; hid uuid;
    begin
      perform first_offline_table_save(g, lt);
      insert into sessions (group_id, live_table_id, played_on, rule_version_id, created_by) values (g, lt, current_date, rv, owner) returning id into sid;
      insert into hanchans (client_hanchan_id, session_id, idx, source, calc_version, ended_at) values (gen_random_uuid(), sid, 1, 'table', 1, now()) returning id into hid;
      perform table_trial_on_save(hid);
      return hid;
    end $f$;`);
  return {
    left: async u => { await as(db, u); return (await one(db, `select private.table_trial_left() as v`)).v; },
    ok: async (u, hid) => { await as(db, u); return (await one(db, `select private.table_commentary_ok($1) as v`, [hid])).v; },
    daySession: async lt => (await one(db, `insert into sessions (group_id, live_table_id, played_on, rule_version_id, created_by) values ($1,$2,current_date,$3,$4) returning id`, [G.g, lt, G.rv, G.owner])).id,
    save: async (u, sid, source = 'table') => {
      const h = (await one(db, `insert into hanchans (client_hanchan_id, session_id, idx, source, calc_version, ended_at) values (gen_random_uuid(), $1, private.next_idx($1), $2, 1, now()) returning id`, [sid, source])).id;
      await as(db, u); await db.query(`select table_trial_on_save($1)`, [h]); return h;
    },
    offlineFirst: async (u, lt) => { await as(db, u); return (await one(db, `select t_offline_first($1, $2, $3, $4) as v`, [G.g, lt, G.rv, G.owner])).v; },
  };
};
const trialUsed = async (db, u) => count(db, `select count(*) from table_trial_uses where user_id = $1`, [u]);
{
  const db = await fresh();
  const A = await stage(db, 'A');
  const k = await trialKit(db, A);
  mark(await k.left(A.owner) === 8, '使っていない人のお試しの残りは8（DEC-071 決定1）');
  mark((await one(db, `select private.table_trial_hanchans() as v`)).v === 8, '上限は名前付き定数（TABLE_TRIAL_HANCHANS）から（F16 の検証の穴）');
  await as(db, A.owner);
  mark((await one(db, `select private.is_paid() as v`)).v === false && (await one(db, `select private.can_table($1) as v`, [A.g])).v === true,
    'お試しの人は卓モードを使えるが、is_paid は偽のまま（広告なし・分析は付かない＝DEC-075 決定4）');
  const lt1 = '00000000-0000-0000-0000-000000001601';
  await expectOk(db, '無料の持ち主がお試しで卓を開ける', `select open_live_table($1, $2)`, [A.g, lt1]);
  const t1 = await one(db, `select opened_paid, trial from live_tables where id = $1`, [lt1]);
  mark(t1.opened_paid === true && t1.trial === true, 'お試しで開いた卓は opened_paid と trial が付く（DEC-075 決定1）');
  mark(await k.left(A.owner) === 8, '卓を開いただけでは数えない（数えるのは半荘の保存）');
  const s1 = await k.daySession(lt1);
  const hs = [await k.save(A.owner, s1)];
  await as(db, A.owner);
  await db.query(`select table_trial_on_save($1)`, [hs[0]]);
  mark(await trialUsed(db, A.owner) === 1 && await k.left(A.owner) === 7, '同じ半荘をもう一度数えない（残りがあるときの再送。16版目のレビュー C16-2）');
  // アカウントごと（C16-2）: 同じ人が持ち主のほかのグループでも、残りは同じ数
  const C = (await one(db, `insert into groups (name, created_by) values ('C', $1) returning id`, [A.owner])).id;
  await as(db, null);
  await db.query(`insert into group_memberships (group_id, user_id, role) values ($1, $2, 'owner')`, [C, A.owner]);
  mark(await k.left(A.owner) === 7, 'ほかのグループで持ち主でも、残りはアカウントで1つ（7のまま）');
  for (let i = 0; i < 7; i++) hs.push(await k.save(A.owner, s1));
  mark(await k.left(A.owner) === 0, '卓の半荘を8つ保存したら残りは0');
  await as(db, A.owner);
  mark((await one(db, `select private.can_table($1) as v`, [C])).v === false, '使い切った人は、自分が持ち主のほかのグループでもお試しで卓を開けない（アカウントごと）');
  const h9 = await k.save(A.owner, s1);
  mark(await count(db, `select count(*) from hanchans where session_id = $1 and source = 'table'`, [s1]) === 9 && await trialUsed(db, A.owner) === 8,
    '上限を超えて届いた9半荘目も記録として受け、数えない（DEC-075 決定3）');
  mark(await k.ok(A.owner, hs[7]) === true && await k.ok(A.owner, h9) === false, '詳しい実況は8半荘目までで、9半荘目には作らない（DEC-075 決定3）');
  await as(db, A.owner);
  mark((await one(db, `select table_continue_ok($1) as v`, [lt1])).v === true, '使い切っても、その卓の続き（盤面）は受ける（8半荘目の終局で選ぶまで卓を終えない＝C16-1）');
  await expectFail(db, '使い切ったら新しい卓は開けない', 'table mode requires a paid plan', `select open_live_table($1, gen_random_uuid())`, [A.g]);
  await expectFail(db, '使い切ったら通信断の卓の最初の半荘も受けない', 'table mode requires a paid plan', `select first_offline_table_save($1, gen_random_uuid())`, [A.g]);
  const hm = await k.save(A.owner, s1, 'manual');
  mark(await count(db, `select count(*) from table_trial_uses where hanchan_id = $1`, [hm]) === 0, '卓の日に手入力で足した半荘は数えない');
  await expectFail(db, '手入力の半荘に table_detail は付けられない（CHECK）', 'hanchans_check',
    `update hanchans set table_detail = true where id = $1`, [hm]);
  // 卓の途中で個人プランにした（C16-1・C16 ALT-01・DEC-075 決定4）: 同じ卓を続け、買った後の半荘から詳しい実況。前の上限超えは偽のまま
  await as(db, null);
  await paidOwner(db, A.owner);
  const h10 = await k.save(A.owner, s1);
  mark((await one(db, `select trial from live_tables where id = $1`, [lt1])).trial === true && await trialUsed(db, A.owner) === 8,
    '途中で個人プランにしても、卓の印（trial）は変えず、その後の半荘は数えない');
  mark(await k.ok(A.owner, h10) === true && await k.ok(A.owner, h9) === false,
    '買った後の半荘は詳しい実況の対象で、買う前に上限を超えた半荘は対象にならない（C16 Q-1・ALT-01）');
  await as(db, null);
  await db.query(`update user_entitlements set expires_at = now() - interval '1 day' where user_id = $1`, [A.owner]);
  mark(await k.ok(A.owner, h10) === true, 'その後に課金が切れても、保存のときに決めた対象は変わらない（table_detail は後から変えない）');
  // ゴミ箱の30日・グループの物理削除で半荘が消えても戻さない（DEC-075 決定2。半荘への外部キーを cascade で張ると落ちる）
  await as(db, null);
  await db.query(`delete from ai_commentary_attempts where hanchan_id = $1`, [hs[0]]);
  await db.query(`delete from hanchans where id = $1`, [hs[0]]);
  mark(await k.left(A.owner) === 0, 'ゴミ箱の完全削除で数えた半荘が消えても、お試しは戻らない（DEC-075 決定2）');
  const B = await stage(db, 'B');
  mark(await k.left(B.owner) === 8, 'ほかの人のお試しは減らない（アカウントごと）');
  await as(db, null);
}
{
  // 有料で開いた卓は数えない（途中で課金が切れても）・課金が切れた後はお試しで開ける（DEC-075 決定1）
  const db = await fresh();
  const A = await stage(db, 'A');
  const k = await trialKit(db, A);
  await paidOwner(db, A.owner);
  await as(db, A.owner);
  const lt = '00000000-0000-0000-0000-000000001611';
  await db.query(`select open_live_table($1, $2)`, [A.g, lt]);
  mark((await one(db, `select trial from live_tables where id = $1`, [lt])).trial === false, '有料の持ち主が開いた卓は trial が付かない');
  const s = await k.daySession(lt);
  const hPaid = await k.save(A.owner, s);
  await as(db, null);
  await db.query(`update user_entitlements set expires_at = now() - interval '1 day' where user_id = $1`, [A.owner]);
  const hLapsed = await k.save(A.owner, s);
  mark(await k.left(A.owner) === 8, '有料で開いた卓の半荘は、途中で課金が切れた後の分も数えない（DEC-075 決定1）');
  mark(await k.ok(A.owner, hPaid) === true && await k.ok(A.owner, hLapsed) === true, '有料で開いた卓は、課金が切れた後の半荘も詳しい実況の対象（DEC-011 決定4）');
  await as(db, A.owner);
  const lt2 = '00000000-0000-0000-0000-000000001612';
  await expectOk(db, '課金が切れた持ち主は、お試しが残っていればお試しで卓を開ける', `select open_live_table($1, $2)`, [A.g, lt2]);
  await k.save(A.owner, await k.daySession(lt2));
  mark(await k.left(A.owner) === 7, 'お試しの卓の半荘は数える');
  await as(db, null);
}
{
  // 通信断で開いた卓の最初の半荘（卓の行を作る → 数える を一続きで。C16-3）・残り1で2卓・退会（決定5）・印の CHECK
  const db = await fresh();
  const A = await stage(db, 'A');
  const k = await trialKit(db, A);
  await db.query(`insert into table_trial_uses (hanchan_id, user_id) select gen_random_uuid(), $1 from generate_series(1, 7)`, [A.owner]);
  await as(db, A.owner);
  const la = '00000000-0000-0000-0000-000000001621', lb = '00000000-0000-0000-0000-000000001622';
  await expectOk(db, '残り1でも卓を開ける（オンラインの1卓目）', `select open_live_table($1, $2)`, [A.g, la]);
  const hb = await k.offlineFirst(A.owner, lb);
  mark((await one(db, `select trial from live_tables where id = $1`, [lb])).trial === true, '通信断で開いた卓も、個人プランが無ければお試しの卓');
  mark(await k.left(A.owner) === 0 && await k.ok(A.owner, hb) === true, '通信断の卓の最初の半荘は、卓の行を作るのと同じトランザクションで数える（最後の1を使う）');
  const ha = await k.save(A.owner, await k.daySession(la));
  mark(await k.ok(A.owner, ha) === false && await trialUsed(db, A.owner) === 8,
    '後から保存した1卓目の半荘は記録として受け、数えず、詳しい実況も作らない（8半荘を超えて数えない）');
  await as(db, null);
  await expectFail(db, 'お試しの印は opened_paid の卓にだけ付く（opened_paid なしの trial は作れない）', 'live_tables_check',
    `insert into live_tables (id, group_id, status, opened_paid, trial, seq, rev, started_at, updated_at) values (gen_random_uuid(), $1, 'live', false, true, 1, 1, now(), now())`, [A.g]);
  await db.query(`select delete_account($1)`, [A.owner]);
  mark(await trialUsed(db, A.owner) === 0, '退会したら数えた行も消える（作り直したアカウントは8に戻る。割り切る＝DEC-075 決定5）');
}

console.log('— 29: 17版目（DEC-064・076）: グループ丸ごとのバックアップ（DB の関数で署名・新しいグループに戻す）—');
// 試していないこと: Supabase の Vault（ここでは vault.decrypted_secrets を表で作り物にした）・PostgREST が受ける本文の大きさ・
//   本当の大きさ（20MB の上限）での時間。署名は PGlite の pgcrypto（Node の createHmac と同じ値 [VERIFIED]）
const backupFunctions = `
  create schema if not exists extensions;
  create extension if not exists pgcrypto schema extensions;
  create schema if not exists vault;
  create table vault.decrypted_secrets (name text primary key, decrypted_secret text not null);
  -- 本文 §3f: 鍵を読むのはこの2つだけ（security definer）
  create function private.backup_signing_key(kid text) returns bytea language sql stable security definer set search_path = '' as $f$
    select decode(s.decrypted_secret, 'hex') from vault.decrypted_secrets s where s.name = 'backup_signing_key:' || kid
  $f$;
  create function private.backup_current_kid() returns text language sql stable security definer set search_path = '' as $f$
    select s.decrypted_secret from vault.decrypted_secrets s where s.name = 'backup_signing_current_kid'
  $f$;
  create function private.backup_sig(kid text, ptxt text, k bytea) returns text language sql immutable set search_path = '' as $f$
    select encode(extensions.hmac(convert_to('jong-key-group-backup.v1.' || kid || '.' || ptxt, 'UTF8'), k, 'sha256'), 'hex')
  $f$;
  -- 名前付き定数（本文 §3f の BACKUP_MAX_BYTES・RESTORES_PER_DAY）。検証では大きさの上限を差し替えて試す
  create function private.backup_max_bytes() returns int language sql immutable as $f$ select 20000000 $f$;
  create function private.restores_per_day() returns int language sql immutable as $f$ select 5 $f$;
  -- 17版目のレビュー（C17-4・F17-3）: 鍵を返す関数は public・anon・authenticated から実行の権限を外す（ほかの判定の関数と違う）
  revoke execute on function private.backup_signing_key(text) from public;
  revoke execute on function private.backup_current_kid() from public;
  revoke execute on function private.backup_sig(text, text, bytea) from public;
  -- 本文 §3b・§3f: export_group_backup。持ち主だけ・1つの問い合わせで組み立てる・ゴミ箱の半荘とゴミ箱の日を入れない
  create function export_group_backup(g uuid) returns jsonb language plpgsql security definer set search_path = '' as $f$
  declare p jsonb; ptxt text; kid text; k bytea;
  begin
    if not private.is_owner(g) then raise exception 'only the owner can export'; end if;
    select jsonb_build_object(
      'exported_at', now(),
      'group', jsonb_build_object('name', gr.name),
      'players', coalesce((select jsonb_agg(jsonb_build_object('ref', gp.id, 'display_name', gp.display_name, 'color', gp.color, 'archived', gp.archived_at is not null) order by gp.id)
                   from public.group_players gp where gp.group_id = g), '[]'),
      'rules', coalesce((select jsonb_agg(jsonb_build_object('ref', rv.id, 'schema_version', rv.schema_version, 'snapshot', rv.snapshot, 'name', l.name, 'note', l.note) order by rv.id)
                 from public.rule_versions rv left join public.rule_version_labels l on l.rule_version_id = rv.id
                 where rv.group_id = g
                    or rv.id in (select s.rule_version_id from public.sessions s where s.group_id = g and s.deleted_at is null)
                    or rv.id = gr.default_rule_version_id), '[]'),
      'default_rule', gr.default_rule_version_id,
      'sessions', coalesce((select jsonb_agg(jsonb_build_object(
          'ref', s.id, 'played_on', s.played_on, 'table', s.live_table_id is not null, 'rule', s.rule_version_id, 'ended_at', s.ended_at,
          'roster', (select jsonb_agg(jsonb_build_object('player', sp.player_id, 'no', sp.roster_no) order by sp.roster_no) from public.session_players sp where sp.session_id = s.id),
          'hanchans', (select jsonb_agg(jsonb_build_object(
              'idx', h.idx, 'source', h.source, 'calc_version', h.calc_version, 'started_at', h.started_at, 'ended_at', h.ended_at,
              'seats', (select jsonb_agg(jsonb_build_object('seat', x.seat, 'player', x.player_id, 'raw_points', x.raw_points, 'rank', x.rank, 'score', x.score, 'points', x.points, 'box_under', x.box_under) order by x.seat)
                        from public.hanchan_seats x where x.hanchan_id = h.id),
              'awards', coalesce((select jsonb_agg(jsonb_build_object('seat', a.seat, 'kind', a.kind, 'unit', a.unit, 'amount', a.amount) order by a.seat, a.kind, a.unit)
                        from public.hanchan_awards a where a.hanchan_id = h.id), '[]'),
              'hands', coalesce((select jsonb_agg(jsonb_build_object('seq', hd.hand_seq, 'round_wind', hd.round_wind, 'hand_number', hd.hand_number, 'honba', hd.honba, 'kind', hd.kind,
                          'abort_kind', hd.abort_kind, 'win_type', hd.win_type, 'loser_seat', hd.loser_seat,
                          'players', coalesce((select jsonb_agg(jsonb_build_object('seat', hp.seat, 'riichi', hp.riichi, 'naki', hp.naki, 'tenpai', hp.tenpai, 'delta', hp.delta) order by hp.seat)
                                     from public.hand_players hp where hp.hanchan_id = h.id and hp.hand_seq = hd.hand_seq), '[]'),
                          'wins', coalesce((select jsonb_agg(jsonb_build_object('order', w.win_order, 'winner', w.winner_seat, 'points', w.win_points, 'score_id', w.score_id, 'pao', w.pao_seat) order by w.win_order)
                                     from public.hand_wins w where w.hanchan_id = h.id and w.hand_seq = hd.hand_seq), '[]')) order by hd.hand_seq)
                        from public.hands hd where hd.hanchan_id = h.id), '[]'),
              'yakuman', coalesce((select jsonb_agg(jsonb_build_object('seat', y.seat, 'hand_seq', y.hand_seq, 'name', y.name, 'detail', y.detail) order by y.id)
                        from public.hanchan_yakuman y where y.hanchan_id = h.id), '[]')) order by h.idx)
            from public.hanchans h where h.session_id = s.id and h.deleted_at is null)) order by s.played_on, s.id)
        from public.sessions s where s.group_id = g and s.deleted_at is null
          and exists (select 1 from public.hanchans h2 where h2.session_id = s.id and h2.deleted_at is null)), '[]')
    ) into p from public.groups gr where gr.id = g;
    ptxt := p::text;
    -- 17版目のレビュー（C17-5・F17-2）: 書き出すときも同じ上限で見る（戻せないファイルを渡さない）
    if octet_length(ptxt) > private.backup_max_bytes() then raise exception 'backup too large'; end if;
    kid := private.backup_current_kid();
    k := private.backup_signing_key(kid);
    -- F17-1: 鍵が引けなければ書き出さない
    if kid is null or k is null then raise exception 'backup signing key is not set'; end if;
    return jsonb_build_object('format', 'jong-key-group-backup', 'format_version', 1, 'kid', kid, 'payload', ptxt,
      'sig', private.backup_sig(kid, ptxt, k));
  end $f$;
  -- 本文 §3f: restore_group_backup。署名をこの関数の中で確かめ、全部を1つのトランザクションで作る。ゲートに1つでも通らなければ全部作らない
  create function restore_group_backup(f jsonb, req uuid) returns uuid language plpgsql security definer set search_path = '' as $f$
  declare ptxt text; kid text; k bytea; p jsonb; g uuid; nid uuid; pm jsonb := '{}'; rm jsonb := '{}';
          e jsonb; r jsonb; sj jsonb; hj jsonb; hd jsonb; sid uuid; lt uuid; hid uuid; n int; snap jsonb; ex record;
          restore_lock_class constant int := 76;
  begin
    if auth.uid() is null then raise exception 'login required'; end if;
    -- 17版目のレビュー（F17-5）: 要求の ID は必須
    if req is null then raise exception 'restore request id is required'; end if;
    -- C17-2・F17-7: 要求の ID の鍵を取ってから探す（同時の送り直しは1本ずつ。2本目は1本目のグループを返す）
    perform pg_advisory_xact_lock(restore_lock_class, hashtext(req::text));
    select id, created_by, restore_sig, deleted_at into ex from public.groups where restore_request_id = req;
    if found then
      -- F17-4: 同じ人・同じファイルのときだけ送り直しと見なす。F17-6: 消したグループは返さない
      if ex.created_by is distinct from auth.uid() or ex.restore_sig is distinct from f->>'sig' then raise exception 'restore request id is taken'; end if;
      if ex.deleted_at is not null then raise exception 'restored group was deleted'; end if;
      return ex.id;
    end if;
    -- 19版目（DEC-078）: 人の鍵を取ってから、持ち主のグループの数の上限を見る（戻したグループも数える）
    perform pg_advisory_xact_lock(78, hashtext(auth.uid()::text));
    if private.owned_groups_count() >= private.owned_groups_limit() then raise exception 'too many owned groups'; end if;
    -- DEC-076 決定8: 1人1日（日本時間）5回まで。失敗した回はロールバックで残らないので数えない
    if (select count(*) from public.groups where created_by = auth.uid() and restored_at is not null
          and (restored_at at time zone 'Asia/Tokyo')::date = (now() at time zone 'Asia/Tokyo')::date) >= private.restores_per_day() then
      raise exception 'too many restores today'; end if;
    if f->>'format' is distinct from 'jong-key-group-backup' or f->>'format_version' is distinct from '1' then raise exception 'unknown backup format'; end if;
    kid := f->>'kid'; ptxt := f->>'payload';
    -- 大きい本文を HMAC する前に上限で止める
    if ptxt is null or octet_length(ptxt) > private.backup_max_bytes() then raise exception 'backup too large or empty'; end if;
    -- F17-11: kid は [A-Za-z0-9_-]+ だけ
    if kid is null or kid !~ '^[A-Za-z0-9_-]+$' then raise exception 'unknown backup key'; end if;
    k := private.backup_signing_key(kid);
    if k is null then raise exception 'unknown backup key'; end if;
    if private.backup_sig(kid, ptxt, k) is distinct from f->>'sig' then raise exception 'backup signature mismatch'; end if;
    p := ptxt::jsonb;
    insert into public.groups (name, created_by, restored_at, restore_request_id, restore_sig) values (p->'group'->>'name', auth.uid(), now(), req, f->>'sig') returning id into g;
    insert into public.group_memberships (group_id, user_id, role) values (g, auth.uid(), 'owner');
    for e in select * from jsonb_array_elements(p->'players') loop
      insert into public.group_players (group_id, display_name, color, archived_at)
        values (g, e->>'display_name', e->>'color', case when (e->>'archived')::bool then now() end) returning id into nid;
      pm := pm || jsonb_build_object(e->>'ref', nid);
    end loop;
    for e in select * from jsonb_array_elements(p->'rules') loop
      insert into public.rule_versions (group_id, schema_version, snapshot, created_by)
        values (g, (e->>'schema_version')::int, e->'snapshot', auth.uid()) returning id into nid;
      if e->>'name' is not null then insert into public.rule_version_labels (rule_version_id, name, note) values (nid, e->>'name', e->>'note'); end if;
      rm := rm || jsonb_build_object(e->>'ref', nid);
    end loop;
    if p->>'default_rule' is not null then
      update public.groups set default_rule_version_id = (rm->>(p->>'default_rule'))::uuid where id = g;
    end if;
    for sj in select * from jsonb_array_elements(p->'sessions') loop
      lt := null;
      if (sj->>'table')::bool then
        lt := gen_random_uuid();
        insert into public.live_tables (id, group_id, status, opened_paid, trial, seq, rev, started_at, updated_at)
          values (lt, g, 'ended', false, false, 0, 0, coalesce((sj->'hanchans'->0->>'started_at')::timestamptz, (sj->'hanchans'->0->>'ended_at')::timestamptz), now());
      end if;
      insert into public.sessions (group_id, live_table_id, played_on, rule_version_id, ended_at, closed_at, closed_kind, restored_at, created_by)
        values (g, lt, (sj->>'played_on')::date, (rm->>(sj->>'rule'))::uuid, (sj->>'ended_at')::timestamptz, now(), 'restored', now(), auth.uid()) returning id into sid;
      select rv.snapshot into snap from public.rule_versions rv join public.sessions s on s.rule_version_id = rv.id where s.id = sid;
      n := coalesce((snap->>'playerCount')::int, 4);
      for r in select * from jsonb_array_elements(sj->'roster') loop
        insert into public.session_players (session_id, group_id, player_id, roster_no) values (sid, g, (pm->>(r->>'player'))::uuid, (r->>'no')::int);
      end loop;
      for hj in select * from jsonb_array_elements(sj->'hanchans') loop
        insert into public.hanchans (client_hanchan_id, session_id, idx, source, calc_version, started_at, ended_at, table_detail)
          values (gen_random_uuid(), sid, (hj->>'idx')::int, hj->>'source', (hj->>'calc_version')::int, (hj->>'started_at')::timestamptz, (hj->>'ended_at')::timestamptz, false)
          returning id into hid;
        for r in select * from jsonb_array_elements(hj->'seats') loop
          insert into public.hanchan_seats (hanchan_id, session_id, seat, player_id, raw_points, rank, score, points, box_under)
            values (hid, sid, (r->>'seat')::int, (pm->>(r->>'player'))::uuid, (r->>'raw_points')::int, (r->>'rank')::int, (r->>'score')::numeric, (r->>'points')::int, (r->>'box_under')::bool);
        end loop;
        for r in select * from jsonb_array_elements(hj->'awards') loop
          insert into public.hanchan_awards (hanchan_id, seat, kind, unit, amount) values (hid, (r->>'seat')::int, r->>'kind', r->>'unit', (r->>'amount')::numeric);
        end loop;
        for hd in select * from jsonb_array_elements(hj->'hands') loop
          insert into public.hands (hanchan_id, hand_seq, round_wind, hand_number, honba, kind, abort_kind, win_type, loser_seat)
            values (hid, (hd->>'seq')::int, hd->>'round_wind', (hd->>'hand_number')::int, (hd->>'honba')::int, hd->>'kind', hd->>'abort_kind', hd->>'win_type', (hd->>'loser_seat')::int);
          for r in select * from jsonb_array_elements(hd->'players') loop
            insert into public.hand_players (hanchan_id, hand_seq, seat, riichi, naki, tenpai, delta)
              values (hid, (hd->>'seq')::int, (r->>'seat')::int, (r->>'riichi')::bool, (r->>'naki')::bool, (r->>'tenpai')::bool, (r->>'delta')::int);
          end loop;
          for r in select * from jsonb_array_elements(hd->'wins') loop
            insert into public.hand_wins (hanchan_id, hand_seq, win_order, winner_seat, win_points, score_id, pao_seat)
              values (hid, (hd->>'seq')::int, (r->>'order')::int, (r->>'winner')::int, (r->>'points')::int, r->>'score_id', (r->>'pao')::int);
          end loop;
        end loop;
        for r in select * from jsonb_array_elements(hj->'yakuman') loop
          insert into public.hanchan_yakuman (hanchan_id, seat, hand_seq, name, detail) values (hid, (r->>'seat')::int, (r->>'hand_seq')::int, r->>'name', r->>'detail');
        end loop;
        -- §3c のゲート（着席の数と席・素点の欠け・素点の合計〔版に持ち点があるとき〕・賞は (kind, unit) ごとに全席ありで合計0）
        if (select count(*) <> n or count(distinct seat) <> n or min(seat) <> 0 or max(seat) <> n - 1 or count(raw_points) <> n
            from public.hanchan_seats where hanchan_id = hid) then raise exception 'backup gate failed: seats'; end if;
        if snap ? 'startPoints' and (select sum(raw_points) from public.hanchan_seats where hanchan_id = hid) <> (snap->>'startPoints')::int * n then
          raise exception 'backup gate failed: raw points'; end if;
        -- C17-1: スコアが全席そろって合計0（丸めの残差は1位に吸収してから保存する＝tracker 61章。計算をし直さずに残差を見る）
        if (select count(score) <> n or coalesce(sum(score), 0) <> 0 from public.hanchan_seats where hanchan_id = hid) then
          raise exception 'backup gate failed: score'; end if;
        if exists (select 1 from public.hanchan_awards where hanchan_id = hid group by kind, unit having count(*) <> n or sum(amount) <> 0) then
          raise exception 'backup gate failed: awards'; end if;
      end loop;
    end loop;
    return g;
  end $f$;`;
async function backupDb() {
  const db = await fresh({ crypto: true });
  await db.exec(backupFunctions);
  await db.query(`insert into vault.decrypted_secrets values ('backup_signing_key:k1', $1), ('backup_signing_current_kid', 'k1')`, ['11'.repeat(32)]);
  return db;
}
// 舞台に足す: 手入力の日（ゴミ箱の半荘を1つ含む）とゴミ箱の日
async function addManualDays(db, A) {
  const mk = async (deleted) => {
    const s = (await one(db, `insert into sessions (group_id, played_on, rule_version_id, created_by, deleted_at) values ($1, current_date - 1, $2, $3, $4) returning id`, [A.g, A.rv, A.owner, deleted ? new Date() : null])).id;
    for (let i = 0; i < 4; i++) await db.query(`insert into session_players (session_id, group_id, player_id, roster_no) values ($1,$2,$3,$4)`, [s, A.g, A.pl[i], i]);
    const hs = [];
    for (let k = 1; k <= 2; k++) {
      const h = (await one(db, `insert into hanchans (client_hanchan_id, session_id, idx, source, calc_version, ended_at) values (gen_random_uuid(), $1, $2, 'manual', 1, now()) returning id`, [s, k])).id;
      for (let i = 0; i < 4; i++) await db.query(`insert into hanchan_seats (hanchan_id, session_id, seat, player_id, raw_points, rank, score, box_under) values ($1,$2,$3,$4,$5,$6,$7,false)`,
        [h, s, i, A.pl[i], [40000, 30000, 20000, 10000][i], i + 1, [50, 10, -20, -40][i]]);
      hs.push(h);
    }
    return { s, hs };
  };
  const live = await mk(false);
  await db.query(`update hanchans set deleted_at = now() where id = $1`, [live.hs[1]]);  // ゴミ箱の半荘
  const trashed = await mk(true);                                                        // ゴミ箱の日（半荘には印が無い）
  return { live, trashed };
}
// 舞台の卓の半荘にスコアを付ける（stage は素点だけ。戻すゲートでスコアの合計0を見る＝17版目のレビュー C17-1）
const scoreStage = async (db, G) => db.query(`update hanchan_seats set score = (array[30, 10, -10, -30])[seat + 1] where hanchan_id = $1`, [G.h]);
const restore = async (db, u, file, req = null) => { await as(db, u); return (await one(db, `select restore_group_backup($1, coalesce($2::uuid, gen_random_uuid())) as v`, [file, req])).v; };
const exportAs = async (db, u, g) => { await as(db, u); return (await one(db, `select export_group_backup($1) as v`, [g])).v; };
{
  const db = await backupDb();
  const A = await stage(db, 'A');
  await scoreStage(db, A);
  const days = await addManualDays(db, A);
  await expectFail(db, '持ち主でない人は書き出せない（DEC-064 決定1）', 'only the owner can export', `select set_config('app.uid', $1, false), export_group_backup($2)`, [A.second, A.g]);
  const file = await exportAs(db, A.owner, A.g);
  mark(file.format === 'jong-key-group-backup' && file.format_version === 1 && file.kid === 'k1' && /^[0-9a-f]{64}$/.test(file.sig), '持ち主は書き出せる（包みと署名）');
  const p = JSON.parse(file.payload);
  mark(p.sessions.length === 2 && p.sessions.every(s => s.ref !== days.trashed.s), 'ゴミ箱の日は入らない（半荘に印が無くても日の印で外す＝DEC-074 決定6）');
  mark(p.sessions.find(s => s.ref === days.live.s).hanchans.length === 1, 'ゴミ箱の半荘は入らない（DEC-064 決定2）');
  mark(!file.payload.includes(A.owner) && !file.payload.includes(A.second), 'アカウントの ID は入らない（DEC-064 決定2）');
  const groupsBefore = await count(db, `select count(*) from groups`);
  const g1 = await restore(db, A.newbie, file);
  mark(g1 !== A.g && await count(db, `select count(*) from groups`) === groupsBefore + 1, '書き出した本人でなくても戻せて、新しいグループができる（DEC-064 決定4・DEC-073 決定4）');
  mark(await count(db, `select count(*) from group_memberships where group_id = $1 and user_id = $2 and role = 'owner'`, [g1, A.newbie]) === 1
    && await count(db, `select count(*) from group_memberships where group_id = $1`, [g1]) === 1, '戻した人が1人だけの持ち主になる');
  mark(await count(db, `select count(*) from group_players where group_id = $1`, [g1]) === 4
    && await count(db, `select count(*) from group_players where group_id = $1 and link_state = 'never' and linked_user_id is null`, [g1]) === 4, '枠は表示名だけで、だれにもつながない（戻した人の枠も作らない）');
  const cnt = async (g, tbl, via) => count(db, `select count(*) from ${tbl} x ${via} where s.group_id = $1`, [g]);
  const viaH = `join hanchans h on h.id = x.hanchan_id join sessions s on s.id = h.session_id`;
  const srcWhere = `and s.deleted_at is null and h.deleted_at is null`;
  const src = async (tbl) => count(db, `select count(*) from ${tbl} x ${viaH} where s.group_id = $1 ${srcWhere}`, [A.g]);
  const dst = async (tbl) => count(db, `select count(*) from ${tbl} x ${viaH} where s.group_id = $1`, [g1]);
  let same = true;
  for (const tbl of ['hanchan_seats', 'hanchan_awards', 'hands', 'hand_players', 'hand_wins', 'hanchan_yakuman']) if (await src(tbl) !== await dst(tbl)) same = false;
  mark(same && await count(db, `select count(*) from hanchans h join sessions s on s.id = h.session_id where s.group_id = $1`, [g1]) === 2, '着席・賞・局・局の子・和了・役満の数が、書き出したもの（ゴミ箱を除く）と同じ');
  mark((await one(db, `select sum(x.score)::int as v from hanchan_seats x join hanchans h on h.id = x.hanchan_id join sessions s on s.id = h.session_id where s.group_id = $1`, [g1])).v
     === (await one(db, `select sum(x.score)::int as v from hanchan_seats x join hanchans h on h.id = x.hanchan_id join sessions s on s.id = h.session_id where s.group_id = $1 and s.deleted_at is null and h.deleted_at is null`, [A.g])).v,
     'スコアは署名の付いた値をそのまま入れる');
  const ss = (await db.query(`select closed_kind, closed_by, closed_at is not null as c, restored_at is not null as r, live_table_id from sessions where group_id = $1 order by played_on`, [g1])).rows;
  mark(ss.every(s => s.closed_kind === 'restored' && s.closed_by === null && s.c && s.r), '戻した日は清算済み（closed_kind=restored・closed_by なし）で、戻した日の印が付く');
  const tday = ss.find(s => s.live_table_id);
  mark(!!tday && (await one(db, `select status, opened_paid, trial, state is null as n from live_tables where id = $1`, [tday.live_table_id])).status === 'ended'
    && ss.filter(s => s.live_table_id).length === 1, '卓の日は終えた卓の行を作ってつなぐ（手入力の日に化けない）');
  mark(await count(db, `select count(*) from hanchans h join sessions s on s.id = h.session_id where s.group_id = $1 and h.table_detail`, [g1]) === 0
    && await count(db, `select count(*) from table_trial_uses where user_id = $1`, [A.newbie]) === 0, '戻した半荘は詳しい実況の対象にならず、お試しも数えない（戻しは保存ではない）');
  const anyDay = (await one(db, `select id from sessions where group_id = $1 limit 1`, [g1])).id;
  mark((await one(db, `select private.commentary_day_ok($1, current_date) as v`, [anyDay])).v === false, '戻した日には新しく実況を作らない（DEC-076 決定3）');
  const dr = await one(db, `select g.default_rule_version_id as d, rv.group_id as rg from groups g join rule_versions rv on rv.id = g.default_rule_version_id where g.id = $1`, [g1]);
  mark(dr && dr.rg === g1, '既定の版は、このグループの版として写したものを指す');
  // 2回目（別の要求）と送り直し（同じ要求）
  const req = '00000000-0000-0000-0000-00000000a017';
  const g2 = await restore(db, A.newbie, file, req);
  mark(g2 !== g1, '同じファイルを2回戻すと、別の新しいグループになる（ID がぶつからない＝DEC-064 決定4）');
  mark(await restore(db, A.newbie, file, req) === g2, '同じ人の同じ要求の ID なら、前に作ったグループを返す（送り直し）');
  await as(db, A.member);
  await expectFail(db, 'ほかの人が同じ要求の ID を使うと断る', 'restore request id is taken', `select restore_group_backup($1, $2)`, [file, req]);
  mark(await count(db, `select count(*) from hanchans h join sessions s on s.id = h.session_id where s.group_id = $1 ${srcWhere}`, [A.g]) === 2, '書き出した元のグループは変わらない');
  // 書き換え・鍵
  await as(db, A.newbie);
  const before = await count(db, `select count(*) from groups`);
  await expectFail(db, '中身を1字でも書き換えたら戻せない', 'backup signature mismatch', `select restore_group_backup($1, gen_random_uuid())`, [{ ...file, payload: file.payload.replace('"raw_points": 40000', '"raw_points": 40100') }]);
  await expectFail(db, '署名を書き換えても戻せない', 'backup signature mismatch', `select restore_group_backup($1, gen_random_uuid())`, [{ ...file, sig: file.sig.replace(/^./, c => c === '0' ? '1' : '0') }]);
  await expectFail(db, '鍵の名前を付け替えても戻せない（署名に kid が入る）', 'unknown backup key', `select restore_group_backup($1, gen_random_uuid())`, [{ ...file, kid: 'k9' }]);
  await expectFail(db, '知らない形式の版は戻せない', 'unknown backup format', `select restore_group_backup($1, gen_random_uuid())`, [{ ...file, format_version: 2 }]);
  mark(await count(db, `select count(*) from groups`) === before, '戻せなかったときは何も作らない');
  await as(db, null);
  await db.query(`insert into vault.decrypted_secrets values ('backup_signing_key:k2', $1) on conflict do nothing`, ['22'.repeat(32)]);
  await db.query(`update vault.decrypted_secrets set decrypted_secret = 'k2' where name = 'backup_signing_current_kid'`);
  mark((await exportAs(db, A.owner, A.g)).kid === 'k2', '鍵を替えたら、新しい書き出しは新しい鍵で署名する');
  mark(!!(await restore(db, A.newbie, file)), '鍵を替えても、前の鍵の署名のファイルを戻せる（前の鍵を残す）');
  await as(db, null);
  await db.query(`delete from vault.decrypted_secrets where name = 'backup_signing_key:k1'`);
  await paidOwner(db, A.newbie);  // 19版目（DEC-078）: newbie はここまでに3つ戻しているので、無料の上限より先に鍵の確かめを見るため個人プランにする
  await as(db, A.newbie);
  await expectFail(db, '前の鍵を消したら、その鍵のファイルは戻せない（鍵が漏れたとき）', 'unknown backup key', `select restore_group_backup($1, gen_random_uuid())`, [file]);
  await as(db, null);
}
{
  // 書き出せない場面（DEC-076 決定4・DEC-073）と、ゲート（DEC-076 決定2）
  const db = await backupDb();
  const A = await stage(db, 'A');
  await scoreStage(db, A);
  const B = await stage(db, 'B');
  await scoreStage(db, B);
  await db.query(`update groups set deleted_at = now() where id = $1`, [A.g]);
  await as(db, A.owner);
  await expectFail(db, '消したグループは、保存期間の中でも書き出せない（先に戻す＝DEC-076 決定4）', 'only the owner can export', `select export_group_backup($1)`, [A.g]);
  await as(db, null);
  await db.query(`delete from group_memberships where group_id = $1 and user_id = $2`, [B.g, B.owner]);
  await as(db, B.second);
  await expectFail(db, '持ち主のいない（読むだけの）グループは、だれも書き出せない', 'only the owner can export', `select export_group_backup($1)`, [B.g]);
  // ゲート: 署名は合っているが賞の合計が0でない中身（計算の決まりが変わったとき）
  const C = await stage(db, 'C');
  await scoreStage(db, C);
  await as(db, null);
  await db.query(`update hanchan_awards set amount = amount + 1 where hanchan_id = $1 and seat = 0`, [C.h]);
  const bad = await exportAs(db, C.owner, C.g);
  await as(db, C.newbie);
  const before = await count(db, `select count(*) from groups`);
  await expectFail(db, '署名が合っていても、ゲート（賞の合計が0）に通らない半荘があれば戻さない', 'backup gate failed: awards', `select restore_group_backup($1, gen_random_uuid())`, [bad]);
  mark(await count(db, `select count(*) from groups`) === before, '1つでも通らなければ全部作らない（DEC-076 決定2）');
  await as(db, null);
  // 素点の合計（版に持ち点があるとき）
  await db.query(`update hanchan_awards set amount = amount - 1 where hanchan_id = $1 and seat = 0`, [C.h]);
  const rv2 = (await one(db, `insert into rule_versions (group_id, schema_version, snapshot, created_by) values ($1, 1, '{"playerCount":4,"startPoints":30000}', $2) returning id`, [C.g, C.owner])).id;
  await db.query(`update sessions set rule_version_id = $1 where id = $2`, [rv2, C.s]);
  const bad2 = await exportAs(db, C.owner, C.g);
  await as(db, C.newbie);
  await expectFail(db, '素点の合計が持ち点×人数と合わない半荘があれば戻さない', 'backup gate failed: raw points', `select restore_group_backup($1, gen_random_uuid())`, [bad2]);
  await as(db, null);
}
{
  // 17版目のレビュー（C17・F17）と DEC-076 決定6〜8 の場面
  const db = await backupDb();
  const A = await stage(db, 'A');
  await scoreStage(db, A);
  const unused = (await one(db, `insert into rule_versions (group_id, schema_version, snapshot, created_by) values ($1, 1, '{"playerCount":4,"memo":"unused"}', $2) returning id`, [A.g, A.owner])).id;
  await db.query(`insert into rule_version_labels (rule_version_id, name) values ($1, 'まだ使っていない版')`, [unused]);
  const file = await exportAs(db, A.owner, A.g);
  mark(JSON.parse(file.payload).rules.some(r => r.ref === unused), 'どの日も使っていないグループの版も書き出す（DEC-076 決定7・C17-3・F17-8）');
  await as(db, A.newbie);
  await expectFail(db, '要求の ID は必須（NULL は断る＝F17-5）', 'restore request id is required', `select restore_group_backup($1, null)`, [file]);
  const req = '00000000-0000-0000-0000-00000000b017';
  const g1 = await restore(db, A.newbie, file, req);
  mark(await count(db, `select count(*) from rule_versions rv join rule_version_labels l on l.rule_version_id = rv.id where rv.group_id = $1 and l.name = 'まだ使っていない版'`, [g1]) === 1, '使っていない版も戻る');
  mark((await one(db, `select l.started_at = coalesce(h.started_at, h.ended_at) as v from live_tables l join sessions s on s.live_table_id = l.id join hanchans h on h.session_id = s.id where s.group_id = $1 order by h.idx limit 1`, [g1])).v === true,
    '戻した卓の行の始めた時刻は、その日の最初の半荘の時刻（F17-10）');
  // 同じ要求の ID で別のファイル（F17-4）
  await as(db, null);
  await db.query(`update group_players set color = '#111' where id = $1`, [A.pl[0]]);
  const file2 = await exportAs(db, A.owner, A.g);
  await as(db, A.newbie);
  await expectFail(db, '同じ要求の ID で別のファイルを送ると断る（黙って前のグループを返さない）', 'restore request id is taken', `select restore_group_backup($1, $2)`, [file2, req]);
  // 消したグループの送り直し（F17-6）
  await as(db, null);
  await db.query(`update groups set deleted_at = now() where id = $1`, [g1]);
  await as(db, A.newbie);
  await expectFail(db, '戻したグループを消した後の送り直しは、消したと返す（消したグループの ID を返さない）', 'restored group was deleted', `select restore_group_backup($1, $2)`, [file, req]);
  // 鍵の名前の形（F17-11）・スコアのゲート（C17-1）
  await expectFail(db, '鍵の名前に区切りの「.」は使えない', 'unknown backup key', `select restore_group_backup($1, gen_random_uuid())`, [{ ...file, kid: 'k1.x' }]);
  await as(db, null);
  await db.query(`update hanchan_seats set score = score + 1 where hanchan_id = $1 and seat = 0`, [A.h]);
  const badScore = await exportAs(db, A.owner, A.g);
  await db.query(`update hanchan_seats set score = score - 1 where hanchan_id = $1 and seat = 0`, [A.h]);
  await as(db, A.newbie);
  await expectFail(db, 'スコアの合計が0でない（丸め後の残差が残った）半荘があれば戻さない（C17-1）', 'backup gate failed: score', `select restore_group_backup($1, gen_random_uuid())`, [badScore]);
  // 1人1日5回まで（DEC-076 決定8）。g1 は消したが今日の1回に数える。失敗した回は数えない
  //   19版目（DEC-078）: 無料は持ち主のグループが3つまでなので、この場面の newbie は個人プランにする
  await as(db, null);
  await paidOwner(db, A.newbie);
  let made = 1;
  for (let i = 0; i < 4; i++) { await restore(db, A.newbie, file); made++; }
  mark(made === 5, '同じ日に5回までは戻せる（失敗した回は数えない）');
  await as(db, A.newbie);
  await expectFail(db, '6回目は断る（1人1日5回まで）', 'too many restores today', `select restore_group_backup($1, gen_random_uuid())`, [file]);
  mark(!!(await restore(db, A.member, file)), 'ほかの人の回数とは別');
  // 書き出しの上限（C17-5・F17-2）と鍵の設定漏れ（F17-1）
  await as(db, null);
  await db.exec(`create or replace function private.backup_max_bytes() returns int language sql immutable as $f$ select 100 $f$;`);
  await as(db, A.owner);
  await expectFail(db, '書き出すときも大きさの上限を見る（戻せないファイルを渡さない）', 'backup too large', `select export_group_backup($1)`, [A.g]);
  await as(db, null);
  await db.exec(`create or replace function private.backup_max_bytes() returns int language sql immutable as $f$ select 20000000 $f$;`);
  await db.query(`delete from vault.decrypted_secrets where name = 'backup_signing_current_kid'`);
  await as(db, A.owner);
  await expectFail(db, '今の鍵の名前が無ければ書き出さない（F17-1）', 'backup signing key is not set', `select export_group_backup($1)`, [A.g]);
  await as(db, null);
  await db.query(`insert into vault.decrypted_secrets values ('backup_signing_current_kid', 'k9')`);
  await as(db, A.owner);
  await expectFail(db, '今の鍵の名前が指す鍵が無ければ書き出さない（F17-1）', 'backup signing key is not set', `select export_group_backup($1)`, [A.g]);
  await as(db, null);
  await db.query(`update vault.decrypted_secrets set decrypted_secret = 'k1' where name = 'backup_signing_current_kid'`);
  // 鍵を返す関数はログインした人の役割から呼べない（C17-4・F17-3）
  await db.exec(`create role authenticated; grant usage on schema private to authenticated; grant usage on schema public to authenticated;`);
  await db.exec(`set role authenticated`);
  await expectFail(db, 'ログインした人の役割から、鍵を返す関数は呼べない', 'permission denied for function backup_signing_key', `select private.backup_signing_key('k1')`);
  await expectFail(db, 'ログインした人の役割から、署名の関数も呼べない', 'permission denied for function backup_sig', `select private.backup_sig('k1', 'x', '\\x00'::bytea)`);
  await db.exec(`reset role`);
  await as(db, null);
}

console.log('— 30: 18版目（DEC-077）: 保存期間と定期の仕事（消したグループ90日・読むだけは1年・所属者0人・運用の記録）—');
// 試していないこと: 定期の仕事の置き場（pg_cron か Edge Function＝TBD-015 (5)・§5 の21）・push の知らせ・skip locked の同時（1接続）
const retentionFunctions = `
  -- 本文 §3g の名前付き定数
  create function private.group_purge_days() returns int language sql immutable as $f$ select 90 $f$;
  create function private.readonly_idle_days() returns int language sql immutable as $f$ select 365 $f$;
  create function private.readonly_notice_days() returns int language sql immutable as $f$ select 30 $f$;
  create function private.purge_notice_days() returns int language sql immutable as $f$ select 7 $f$;
  create function private.ai_pending_timeout() returns interval language sql immutable as $f$ select interval '10 minutes' $f$;
  create function private.auto_close_live_table_hours() returns int language sql immutable as $f$ select 48 $f$;
  -- 読むだけのグループを消された状態にしてよいか（持ち主がいない・最後に開いた時刻と読むだけになった時刻の遅い方から1年＋1日。
  --   ＋1日は touch_group が1日1回しか書かない分＝18版目のレビュー C18-2）
  create function private.group_idle_due(g uuid, at_now timestamptz) returns bool language sql stable security definer set search_path = '' as $f$
    select coalesce((select gr.deleted_at is null and not private.has_owner(g)
      and greatest(gr.last_viewed_at, coalesce(gr.ownerless_at, gr.last_viewed_at)) + make_interval(days => private.readonly_idle_days() + 1) <= at_now
      from public.groups gr where gr.id = g), false)
  $f$;
  -- 知らせを出してよいか（消された状態にする30日前から。同じ期限で送ったら二度送らない＝C18-1・F18-1）
  create function private.group_idle_notice_due(g uuid, at_now timestamptz) returns bool language sql stable security definer set search_path = '' as $f$
    select private.group_idle_due(g, at_now + make_interval(days => private.readonly_notice_days()))
      and coalesce((select gr.idle_notified_at is null or gr.idle_notified_at < greatest(gr.last_viewed_at, coalesce(gr.ownerless_at, gr.last_viewed_at))
                    from public.groups gr where gr.id = g), false)
  $f$;
  -- 持ち主が消したグループの「あと7日」（DEC-077 決定7）。消した時刻より後に送っていれば二度送らない
  create function private.group_purge_notice_due(g uuid, at_now timestamptz) returns bool language sql stable security definer set search_path = '' as $f$
    select coalesce((select gr.deleted_reason = 'owner'
      and gr.deleted_at + make_interval(days => private.group_purge_days() - private.purge_notice_days()) <= at_now
      and gr.deleted_at + make_interval(days => private.group_purge_days()) > at_now
      and (gr.purge_notified_at is null or gr.purge_notified_at < gr.deleted_at)
      from public.groups gr where gr.id = g), false)
  $f$;
  -- 定期の仕事の1件: グループの行を skip locked で取ってから見直し、消された状態にする
  create function private.group_mark_idle(g uuid, at_now timestamptz) returns bool language plpgsql security definer set search_path = '' as $f$
  begin
    perform 1 from public.groups where id = g for update skip locked;
    if not found then return false; end if;
    if not private.group_idle_due(g, at_now) then return false; end if;
    update public.groups set deleted_at = at_now, deleted_reason = 'idle' where id = g;
    return true;
  end $f$;
  -- 完全に消してよいか（どの理由でも、消された状態になってから90日）
  create function private.group_purge_due(g uuid, at_now timestamptz) returns bool language sql stable security definer set search_path = '' as $f$
    select coalesce((select gr.deleted_at is not null and gr.deleted_at + make_interval(days => private.group_purge_days()) <= at_now
      from public.groups gr where gr.id = g), false)
  $f$;
  -- 本文 §3b: touch_group（所属している人。1日の中なら読むだけで返し、進めるときだけロックを取って見直す＝F18-7・C18-3）
  create function touch_group(g uuid) returns void language plpgsql security definer set search_path = '' as $f$
  begin
    if not private.is_member(g) then raise exception 'not a member'; end if;
    if exists (select 1 from public.groups where id = g and last_viewed_at >= now() - interval '1 day') then return; end if;
    perform 1 from public.groups where id = g for update;
    if not private.is_member(g) then raise exception 'not a member'; end if;
    update public.groups set last_viewed_at = now() where id = g and deleted_at is null and last_viewed_at < now() - interval '1 day';
  end $f$;
  -- 本文 §3b: restore_group（持ち主が消したグループだけ・90日の中）
  create function restore_group(g uuid) returns void language plpgsql security definer set search_path = '' as $f$
  begin
    -- 19版目（DEC-078）: 戻すと持ち主のグループの数に入るので、人の鍵 → グループの行の順で取ってから見る。
    --   持ち主の確かめもグループの行を取った後（F19-1: 先に見ると、同時に抜けた元の持ち主が読むだけのグループを戻せる）
    perform pg_advisory_xact_lock(78, hashtext(auth.uid()::text));
    perform 1 from public.groups where id = g for update;
    if not exists (select 1 from public.group_memberships m where m.group_id = g and m.user_id = auth.uid() and m.role = 'owner') then
      raise exception 'only the owner can restore'; end if;
    if private.owned_groups_count() >= private.owned_groups_limit() then raise exception 'too many owned groups'; end if;
    if not exists (select 1 from public.groups gr where gr.id = g and gr.deleted_reason = 'owner'
                   and gr.deleted_at + make_interval(days => private.group_purge_days()) > now()) then
      raise exception 'cannot restore'; end if;
    update public.groups set deleted_at = null, deleted_reason = null where id = g;
  end $f$;
  -- 本文 §3g: 運用の記録を消す定期の仕事（1日1回）
  create function private.retention_cleanup(at_now timestamptz) returns void language plpgsql security definer set search_path = '' as $f$
  declare today date := (at_now at time zone 'Asia/Tokyo')::date;
  begin
    -- F18-9: 時効を過ぎた pending を先に failed・写し NULL に直す（次の呼び出しが来ない半荘の pending が残り続けない）
    update public.ai_commentary_attempts set status = 'failed', finished_at = at_now, name_map = null
      where status = 'pending' and started_at < at_now - private.ai_pending_timeout();
    -- F18-3: 日の行が無いまま48時間盤面が届かない進行中の卓は終える（自動清算が当たらない）
    update public.live_tables t set status = 'ended', updated_at = at_now
      where t.status = 'live' and t.updated_at < at_now - make_interval(hours => private.auto_close_live_table_hours())
        and not exists (select 1 from public.sessions s where s.live_table_id = t.id);
    delete from public.ad_interstitials where shown_on < today - 7;
    delete from public.ai_commentary_attempts where used_on < today - 30 and status <> 'pending';
    delete from public.join_attempts where attempted_at < at_now - interval '30 days';
    delete from public.invites where greatest(expires_at, coalesce(revoked_at, expires_at)) < at_now - interval '30 days';
    delete from public.billing_syncs where synced_at < at_now - interval '1 year';
    delete from public.billing_events where processed_at < at_now - interval '1 year';
    update public.live_tables set state = null where status = 'ended' and state is not null and updated_at < at_now - interval '7 days';
  end $f$;`;
{
  const db = await fresh();
  await db.exec(retentionFunctions);
  const A = await stage(db, 'A');
  const B = await stage(db, 'B');
  const at = (days) => new Date(Date.now() + days * 86400000).toISOString();
  const idle = async (g, d) => (await one(db, `select private.group_idle_due($1, $2::timestamptz) as v`, [g, at(d)])).v;
  const g1 = await one(db, `select ownerless_at, deleted_at from groups where id = $1`, [A.g]);
  mark(g1.ownerless_at === null && g1.deleted_at === null, '持ち主がいる間は ownerless_at が付かない');
  await db.query(`update groups set last_viewed_at = now() - interval '5 years' where id = $1`, [B.g]);
  mark(await idle(B.g, 0) === false, '持ち主がいるグループは、5年だれも開かなくても消さない（DEC-077 決定2・3）');
  // 持ち主が抜けて読むだけになる
  await db.query(`update groups set last_viewed_at = now() - interval '2 years' where id = $1`, [A.g]);
  await db.query(`delete from group_memberships where group_id = $1 and user_id = $2`, [A.g, A.owner]);
  mark((await one(db, `select ownerless_at is not null as v from groups where id = $1`, [A.g])).v, '持ち主が抜けたら、読むだけになった時刻（ownerless_at）が付く');
  mark(await idle(A.g, 365) === false && await idle(A.g, 367) === true,
    '最後に開いたのが2年前でも、読むだけになった時から1年（＋1日）は残す（遅い方から数える＝F15 Q-2・C18-2）');
  mark((await one(db, `select private.group_idle_notice_due($1, $2::timestamptz) as v`, [A.g, at(337)])).v === true
    && (await one(db, `select private.group_idle_notice_due($1, $2::timestamptz) as v`, [A.g, at(335)])).v === false, '消された状態にする30日前から知らせる');
  // 二度送らない（C18-1・F18-1）
  await db.query(`update groups set idle_notified_at = now() where id = $1`, [A.g]);  // 送った時刻（起点より後）
  mark((await one(db, `select private.group_idle_notice_due($1, $2::timestamptz) as v`, [A.g, at(338)])).v === false, '送ったら、同じ期限ではもう送らない');
  // 開けば延びる（1日1回まで）
  await db.query(`update groups set ownerless_at = now() - interval '400 days', last_viewed_at = now() - interval '400 days' where id = $1`, [A.g]);
  mark(await idle(A.g, 0) === true, '読むだけで400日だれも開かなければ、消された状態にしてよい');
  await as(db, A.second);
  await db.query(`select touch_group($1)`, [A.g]);
  mark(await idle(A.g, 0) === false && await idle(A.g, 367) === true, '所属者が開けば last_viewed_at が進み、そこから1年残る');
  mark((await one(db, `select private.group_idle_notice_due($1, $2::timestamptz) as v`, [A.g, at(337)])).v === true, '開かれて延びた後、また期限が近づいたら、もう一度知らせる');
  const lv = (await one(db, `select last_viewed_at from groups where id = $1`, [A.g])).last_viewed_at;
  await db.query(`select touch_group($1)`, [A.g]);
  mark((await one(db, `select last_viewed_at from groups where id = $1`, [A.g])).last_viewed_at.getTime() === lv.getTime(), '同じ日にもう一度開いても書かない（1日1回まで）');
  await expectFail(db, '所属していない人は touch_group を呼べない', 'not a member', `select set_config('app.uid', $1, false), touch_group($2)`, [B.owner, A.g]);
  await as(db, null);
  // 定期の仕事で消された状態にし、90日で完全に消してよくなる
  await db.query(`update groups set ownerless_at = now() - interval '400 days', last_viewed_at = now() - interval '400 days' where id = $1`, [A.g]);
  mark((await one(db, `select private.group_mark_idle($1, now()) as v`, [A.g])).v === true
    && (await one(db, `select deleted_reason from groups where id = $1`, [A.g])).deleted_reason === 'idle', '読むだけで1年だれも開かないグループは、消された状態（idle）になる');
  mark((await one(db, `select private.group_purge_due($1, $2::timestamptz) as v`, [A.g, at(89)])).v === false
    && (await one(db, `select private.group_purge_due($1, $2::timestamptz) as v`, [A.g, at(91)])).v === true, '消された状態から90日で完全に消してよくなる');
  await as(db, A.second);
  await expectFail(db, '読むだけで消されたグループは、残った所属者にも戻せない（持ち主がいない）', 'only the owner can restore', `select restore_group($1)`, [A.g]);
  await as(db, null);
  // 所属者が0人になる
  for (const u of [B.owner, B.second, B.member]) await db.query(`delete from group_memberships where group_id = $1 and user_id = $2`, [B.g, u]);
  mark((await one(db, `select deleted_at is null as v from groups where id = $1`, [B.g])).v, '1人でも残っていれば消された状態にしない');
  await db.query(`delete from group_memberships where group_id = $1 and user_id = $2`, [B.g, B.newbie]);
  mark((await one(db, `select deleted_reason from groups where id = $1`, [B.g])).deleted_reason === 'empty', '最後の所属が消えたら、消された状態（empty）になる（だれも見られない）');
}
{
  // 持ち主が消したグループ（DEC-077 決定1）と、退会で0人になったグループ
  const db = await fresh();
  await db.exec(retentionFunctions);
  const A = await stage(db, 'A');
  const B = await stage(db, 'B');
  await db.query(`update groups set deleted_at = now(), deleted_reason = 'owner' where id = $1`, [A.g]);
  await as(db, A.owner);
  await expectOk(db, '持ち主が消したグループは、90日の中なら持ち主が戻せる', `select restore_group($1)`, [A.g]);
  await as(db, null);
  await db.query(`update groups set deleted_at = now() - interval '91 days', deleted_reason = 'owner' where id = $1`, [A.g]);
  await as(db, A.owner);
  await expectFail(db, '90日を過ぎたら戻せない（バックアップからだけ）', 'cannot restore', `select restore_group($1)`, [A.g]);
  await as(db, null);
  // 持ち主が消したグループの「あと7日」（DEC-077 決定7）
  await db.query(`update groups set deleted_at = now() - interval '84 days', deleted_reason = 'owner', purge_notified_at = null where id = $1`, [A.g]);
  const pn = async () => (await one(db, `select private.group_purge_notice_due($1, now()) as v`, [A.g])).v;
  mark(await pn() === true, '持ち主が消したグループは、完全に消す7日前から持ち主へ知らせる');
  await db.query(`update groups set purge_notified_at = now() where id = $1`, [A.g]);
  mark(await pn() === false, '送ったら二度送らない');
  await db.query(`update groups set deleted_at = now() - interval '82 days' where id = $1`, [A.g]);
  mark(await pn() === false, '7日前より前は送らない');
  await db.query(`update groups set deleted_at = now() - interval '84 days', purge_notified_at = now() - interval '100 days' where id = $1`, [A.g]);
  mark(await pn() === true, '戻してまた消したら、新しい期限でもう一度知らせる（送った時刻が消した時刻より前）');
  await db.query(`update groups set deleted_at = now(), deleted_reason = 'idle' where id = $1`, [A.g]);
  await as(db, A.owner);
  await expectFail(db, '持ち主が消したもの（owner）でなければ、持ち主でも戻せない（運用で付けた理由の守り）', 'cannot restore', `select restore_group($1)`, [A.g]);
  await as(db, null);
  for (const u of [B.second, B.member, B.newbie]) await db.query(`delete from group_memberships where group_id = $1 and user_id = $2`, [B.g, u]);
  await db.query(`select delete_account($1)`, [B.owner]);
  const b = await one(db, `select deleted_reason, ownerless_at is not null as o from groups where id = $1`, [B.g]);
  mark(b.deleted_reason === 'empty' && b.o, '最後の1人（持ち主）が退会しても、消された状態（empty）になり読むだけの時刻も付く');
}
{
  // 運用の記録（DEC-077 決定4）
  const db = await fresh();
  await db.exec(retentionFunctions);
  const A = await stage(db, 'A');
  const u = A.newbie;
  await db.query(`delete from ad_interstitials`);
  await db.query(`insert into ad_interstitials values ($1, current_date - 8), ($1, current_date - 6)`, [u]);
  await db.query(`insert into join_attempts (user_id, attempted_at, succeeded) values ($1, now() - interval '31 days', false), ($1, now() - interval '29 days', false)`, [u]);
  await db.query(`insert into invites (code_hmac, group_id, expires_at, max_uses) values ('old', $1, now() - interval '31 days', 1), ('recent', $1, now() - interval '29 days', 1)`, [A.g]);
  await db.query(`insert into billing_events (event_id, type, app_user_id, environment, processed_at, outcome) values ('ev-old', 'RENEWAL', 'x', 'PRODUCTION', now() - interval '13 months', 'applied'), ('ev-wait', 'RENEWAL', 'x', 'PRODUCTION', null, null)`);
  await db.query(`update billing_events set received_at = now() - interval '2 years' where event_id = 'ev-wait'`);
  await db.query(`insert into ai_commentary_attempts (group_id, used_on, kind, status, finished_at) values ($1, current_date - 31, 'manual', 'done', now()), ($1, current_date - 29, 'manual', 'done', now())`, [A.g]);
  await db.query(`insert into ai_commentary_attempts (group_id, used_on, kind, status) values ($1, current_date - 40, 'manual', 'pending')`, [A.g]);
  await db.query(`insert into ai_commentary_attempts (group_id, used_on, kind, status, started_at, name_map) values ($1, current_date - 5, 'manual', 'pending', now() - interval '1 day', '{"P1":"x"}')`, [A.g]);
  const staleLt = (await one(db, `insert into live_tables (id, group_id, started_by, status, seq, rev, started_at, updated_at, state) values (gen_random_uuid(), $1, $2, 'live', 1, 1, now(), now() - interval '49 hours', '{}') returning id`, [A.g, A.owner])).id;
  const freshLt = (await one(db, `insert into live_tables (id, group_id, started_by, status, seq, rev, started_at, updated_at, state) values (gen_random_uuid(), $1, $2, 'live', 1, 1, now(), now() - interval '47 hours', '{}') returning id`, [A.g, A.owner])).id;
  await db.query(`update live_tables set status = 'ended', state = '{}', updated_at = now() - interval '8 days' where id = $1`, [A.lt]);
  await db.query(`select private.retention_cleanup(now())`);
  mark(await count(db, `select count(*) from ad_interstitials where user_id = $1`, [u]) === 1, '広告を出した日は7日で消す');
  mark(await count(db, `select count(*) from join_attempts where user_id = $1`, [u]) === 1, '参加の失敗は30日で消す');
  mark(await count(db, `select count(*) from invites where code_hmac in ('old', 'recent')`) === 1, '招待コードは期限の後30日で消す');
  mark(await count(db, `select count(*) from billing_events where event_id = 'ev-old'`) === 0 && await count(db, `select count(*) from billing_events where event_id = 'ev-wait'`) === 1,
    '課金の通知は反映から1年で消し、反映の待ちは消さない');
  mark(await count(db, `select count(*) from billing_syncs`) === 1, '課金の取り直しの記録は1年の中なら残す');
  mark(await count(db, `select count(*) from ai_commentary_attempts where group_id = $1 and used_on < current_date - 30 and status <> 'pending'`, [A.g]) === 0
    && await count(db, `select count(*) from ai_commentary_attempts where group_id = $1 and used_on = current_date - 29`, [A.g]) === 1, 'AI 実況の試みは30日で消す');
  const fixed = await one(db, `select status, name_map from ai_commentary_attempts where group_id = $1 and used_on = current_date - 5`, [A.g]);
  mark(fixed.status === 'failed' && fixed.name_map === null, '時効を過ぎた pending は failed・写し NULL に直す（F18-9）');
  mark(await count(db, `select count(*) from ai_commentary_attempts where group_id = $1 and used_on = current_date - 40 and status = 'pending'`, [A.g]) === 1,
    '時効の前の pending は、30日を過ぎていても消さない');
  mark((await one(db, `select status from live_tables where id = $1`, [staleLt])).status === 'ended' && (await one(db, `select status from live_tables where id = $1`, [freshLt])).status === 'live',
    '半荘が届かないまま48時間盤面も届かない進行中の卓は終え、48時間の中なら終えない（F18-3）');
  const lt = await one(db, `select state, status from live_tables where id = $1`, [A.lt]);
  mark(lt.state === null && lt.status === 'ended', '終えた卓の盤面は7日で NULL にし、行は残す');
  mark(await count(db, `select count(*) from hanchans h join sessions s on s.id = h.session_id where s.group_id = $1`, [A.g]) === 1, '記録（半荘）は運用の記録の掃除で消えない');
}

console.log('— 31: 19版目（DEC-078）: 持ち主になれるグループの数（無料3・個人プラン10）—');
// 試していないこと: 同時に2つ作る場面（人の鍵の働き。1接続）
const createGroupFn = `
  -- 本文 §3b: set_active_groups・owned_groups_status（19版目のレビューの後・DEC-078 決定4・5）
  create function set_active_groups(ids uuid[]) returns void language plpgsql security definer set search_path = '' as $f$
  begin
    perform pg_advisory_xact_lock(78, hashtext(auth.uid()::text));
    if coalesce(array_length(ids, 1), 0) > private.owned_groups_limit() then raise exception 'too many active groups'; end if;
    if exists (select 1 from unnest(ids) x(id) where not exists (select 1 from public.group_memberships m join public.groups gr on gr.id = m.group_id
               where m.group_id = x.id and m.user_id = auth.uid() and m.role = 'owner' and gr.deleted_at is null)) then
      raise exception 'not your group'; end if;
    update public.group_memberships set active_picked_at = null where user_id = auth.uid() and role = 'owner';
    update public.group_memberships set active_picked_at = now() where user_id = auth.uid() and role = 'owner' and group_id = any(ids);
  end $f$;
  create function owned_groups_status() returns jsonb language sql stable security definer set search_path = '' as $f$
    select jsonb_build_object('count', private.owned_groups_count(), 'limit', private.owned_groups_limit(), 'paid', private.is_paid(),
      'active', coalesce((select jsonb_agg(m.group_id order by m.group_id) from public.group_memberships m join public.groups gr on gr.id = m.group_id
                          where m.user_id = auth.uid() and m.role = 'owner' and gr.deleted_at is null and private.group_active(m.group_id)), '[]'))
  $f$;
  -- 本文 §3b: create_group の写し（数の上限と持ち主の所属まで。自分の枠・既定の版は省く）
  create function create_group(nm text) returns uuid language plpgsql security definer set search_path = '' as $f$
  declare g uuid;
  begin
    if auth.uid() is null then raise exception 'login required'; end if;
    perform pg_advisory_xact_lock(78, hashtext(auth.uid()::text));
    if private.owned_groups_count() >= private.owned_groups_limit() then raise exception 'too many owned groups'; end if;
    insert into public.groups (name, created_by) values (nm, auth.uid()) returning id into g;
    insert into public.group_memberships (group_id, user_id, role) values (g, auth.uid(), 'owner');
    return g;
  end $f$;`;
{
  const db = await fresh();
  await db.exec(retentionFunctions);
  await db.exec(createGroupFn);
  const A = await stage(db, 'A');
  const u = A.newbie;  // A には見る人として入っている
  const mk = async (n) => { await as(db, u); return (await one(db, `select create_group($1) as v`, [n])).v; };
  const gs = [];
  for (let i = 0; i < 3; i++) gs.push(await mk('free' + i));
  mark(gs.length === 3, '無料でも3つまで作れる（見る人として入っているグループは数えない）');
  await as(db, u);
  await expectFail(db, '無料で4つ目は作れない', 'too many owned groups', `select create_group('free3')`);
  await as(db, null);
  await db.query(`update groups set deleted_at = now(), deleted_reason = 'owner' where id = $1`, [gs[0]]);
  mark(!!(await mk('after-delete')), '消したグループは数えないので、消すと作れる');
  await as(db, u);
  await expectFail(db, '上限のときは、消したグループを戻せない（戻すと数に入る）', 'too many owned groups', `select restore_group($1)`, [gs[0]]);
  await as(db, null);
  await paidOwner(db, u);
  for (let i = 0; i < 6; i++) await mk('paid' + i);
  await as(db, u);
  mark((await one(db, `select private.owned_groups_count() as v`)).v === 9, '個人プランなら上限が10になる（今9）');
  await expectOk(db, '個人プランなら消したグループを戻せる（10になる）', `select restore_group($1)`, [gs[0]]);
  await expectFail(db, '個人プランでも11は持てない', 'too many owned groups', `select create_group('paid11')`);
  await as(db, null);
  await db.query(`update user_entitlements set expires_at = now() - interval '1 day' where user_id = $1`, [u]);
  await as(db, u);
  mark((await one(db, `select private.owned_groups_count() as v`)).v === 10, '個人プランが切れても、今の10のグループはそのまま（DEC-078 決定4）');
  await expectFail(db, '切れた後は新しく作れない（上限は無料の3）', 'too many owned groups', `select create_group('lapsed')`);
  await as(db, null);
}
{
  // バックアップから戻すのも数える（DEC-078 決定2）
  const db = await backupDb();
  const A = await stage(db, 'A');
  await scoreStage(db, A);
  const file = await exportAs(db, A.owner, A.g);
  await as(db, null);
  for (let i = 0; i < 3; i++) await db.query(`insert into groups (id, name, created_by) values (gen_random_uuid(), $1, $2)`, ['own' + i, A.newbie])
    .then(async () => db.query(`insert into group_memberships (group_id, user_id, role) select id, $1, 'owner' from groups where name = $2`, [A.newbie, 'own' + i]));
  await as(db, A.newbie);
  await expectFail(db, '無料で3つ持っていたら、バックアップから戻せない（戻したグループも数える）', 'too many owned groups', `select restore_group_backup($1, gen_random_uuid())`, [file]);
  await as(db, null);
}

{
  // 19版目のレビューの後（DEC-078 決定4・5）: 上限を超えた分は休止（読むだけ）。選び直し・入り直し・減らすで戻る
  const db = await fresh();
  await db.exec(retentionFunctions);
  await db.exec(createGroupFn);
  const A = await stage(db, 'A');
  const u = A.newbie;
  await paidOwner(db, u);
  const gs = [];
  for (let i = 0; i < 5; i++) { await as(db, u); gs.push((await one(db, `select create_group($1) as v`, ['g' + i])).v); }
  await as(db, null);
  for (let i = 0; i < 5; i++) await db.query(`update groups set last_viewed_at = now() - make_interval(days => $2) where id = $1`, [gs[i], 10 - i]);  // g4 が最近
  const cw = async (g) => { await as(db, u); return (await one(db, `select private.can_write($1) as v`, [g])).v; };
  const ws = async () => { const r = []; for (const g of gs) r.push(await cw(g)); return r.join(','); };
  mark(await ws() === 'true,true,true,true,true', '個人プランの間は5つとも書ける');
  await as(db, null);
  await db.query(`update user_entitlements set expires_at = now() - interval '1 day' where user_id = $1`, [u]);
  mark(await ws() === 'false,false,true,true,true', 'プランが切れたら、最近開いた3つだけ書け、残りは休止（読むだけ）');
  await as(db, A.second);
  mark(await isMember(db, gs[0], u) === true, '休止のグループも所属者は見られる（消えない）');
  await as(db, u);
  await expectOk(db, '使うグループを選べる（上限の数まで）', `select set_active_groups($1)`, [[gs[0], gs[1], gs[2]]]);
  mark(await ws() === 'true,true,true,false,false', '選んだ3つが書け、ほかは休止');
  await as(db, u);
  await expectFail(db, '上限を超えて選べない', 'too many active groups', `select set_active_groups($1)`, [[gs[0], gs[1], gs[2], gs[3]]]);
  await expectFail(db, '自分が持ち主でないグループは選べない', 'not your group', `select set_active_groups($1)`, [[A.g]]);
  const st = (await one(db, `select owned_groups_status() as v`)).v;
  mark(st.count === 5 && st.limit === 3 && st.paid === false && st.active.length === 3, '数・上限・使えるグループを返す（画面の「3/3」と休止の印）');
  await as(db, null);
  await db.query(`delete from group_memberships where group_id = $1 and user_id = $2`, [gs[4], u]);  // 持ち主が抜ける（見る人もいないので empty）
  await db.query(`insert into group_memberships (group_id, user_id) values ($1, $2)`, [gs[3], A.second]);
  await db.query(`delete from group_memberships where group_id = $1 and user_id = $2`, [gs[3], u]);  // 持ち主が抜けて読むだけ（見る人が残る）
  await as(db, u);
  mark((await one(db, `select private.owned_groups_count() as v`)).v === 3, '持ち主が抜けた（読むだけの）グループは、元の持ち主の数に入らない（F19 の検証の穴 a）');
  mark(await cw(gs[0]) && await cw(gs[1]) && await cw(gs[2]), '上限の数まで減ったら全部書ける');
  await as(db, null);
  await db.query(`update groups set deleted_at = now(), deleted_reason = 'owner' where id = $1`, [gs[2]]);
  await paidOwner(db, u);
  for (let i = 0; i < 2; i++) { await as(db, u); gs.push((await one(db, `select create_group($1) as v`, ['h' + i])).v); }
  await as(db, null);
  await db.query(`update user_entitlements set expires_at = now() - interval '1 day' where user_id = $1`, [u]);
  await as(db, u);
  await expectFail(db, '上限を超えている間は、消したグループを戻せない（個人プランに入れば戻せる＝F19 Q-1）', 'too many owned groups', `select restore_group($1)`, [gs[2]]);
  await as(db, null);
  await paidOwner(db, u);
  await as(db, u);
  await expectOk(db, '個人プランに入り直せば戻せる', `select restore_group($1)`, [gs[2]]);
  mark(await cw(gs[0]) && await cw(gs[2]) && await cw(gs[5]) && await cw(gs[6]), '個人プランに入り直せば、休止だったグループもすぐ書ける');
  await as(db, null);
}
{
  // F19 の検証の穴 b: 送り直し（同じ要求の ID）は、上限を超えていても前のグループを返す
  const db = await backupDb();
  const A = await stage(db, 'A');
  await scoreStage(db, A);
  const file = await exportAs(db, A.owner, A.g);
  const req = '00000000-0000-0000-0000-00000000c019';
  const g1 = await restore(db, A.newbie, file, req);
  await as(db, null);
  for (let i = 0; i < 2; i++) await db.query(`insert into groups (id, name, created_by) values (gen_random_uuid(), $1, $2)`, ['own' + i, A.newbie])
    .then(async () => db.query(`insert into group_memberships (group_id, user_id, role) select id, $1, 'owner' from groups where name = $2`, [A.newbie, 'own' + i]));
  mark(await restore(db, A.newbie, file, req) === g1, '上限（3）に達していても、同じ要求の送り直しは前のグループを返す');
}

console.log(`\n${results.filter(Boolean).length}/${results.length} が期待どおり`);
if (results.some(r => !r)) process.exit(1);
