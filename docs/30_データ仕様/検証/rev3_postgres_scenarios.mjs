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
  create function private.can_table(g uuid) returns bool language sql stable security definer set search_path = '' as $f$
    select exists (select 1 from public.group_memberships m join public.groups gr on gr.id = m.group_id
                   where m.group_id = g and m.user_id = auth.uid() and gr.deleted_at is null) and (
      exists (select 1 from public.user_entitlements e where e.user_id = auth.uid() and e.active and e.expires_at > now())
      or exists (
        select 1 from public.group_plans p
        join lateral (select s.user_id, row_number() over (order by s.assigned_at, s.user_id) as rn
                      from public.group_plan_seats s where s.plan_id = p.id) x on true
        where p.group_id = g and greatest(p.expires_at, coalesce(p.grace_until, p.expires_at)) > now() and x.user_id = auth.uid() and x.rn <= p.seats)
      or exists (select 1 from public.group_plans p left join public.groups pg on pg.id = p.group_id
        where p.purchaser_user_id = auth.uid() and greatest(p.expires_at, coalesce(p.grace_until, p.expires_at)) > now()
          and (p.group_id is null or pg.deleted_at is not null)))
  $f$;`;

// 10〜11版目の判定の補助関数（本文 §3b の5〜7つ目・DEC-045・048・050）
const v10Functions = `
  create function private.can_press_table_commentary(hid uuid) returns bool language sql stable security definer set search_path = '' as $f$
    with x as (select s.group_id, s.id as sid, t.started_by from public.hanchans h join public.sessions s on s.id = h.session_id
               left join public.live_tables t on t.id = s.live_table_id where h.id = hid)
    select coalesce((select private.is_member(x.group_id)
      and not exists (select 1 from public.group_plans p where p.group_id = x.group_id and greatest(p.expires_at, coalesce(p.grace_until, p.expires_at)) <= now()
        and greatest(p.expires_at, coalesce(p.grace_until, p.expires_at)) + interval '14 days' > now())  -- 取っておく間（HOLD_DAYS）は時刻で決める（F11-7）
      and (
      x.started_by = auth.uid()
      or case when exists (select 1 from public.group_plans p where p.group_id = x.group_id and greatest(p.expires_at, coalesce(p.grace_until, p.expires_at)) > now())
        then private.is_owner(x.group_id) or exists (
          select 1 from public.group_plans p
          join lateral (select s.user_id, row_number() over (order by s.assigned_at, s.user_id) as rn from public.group_plan_seats s where s.plan_id = p.id) y on true
          where p.group_id = x.group_id and greatest(p.expires_at, coalesce(p.grace_until, p.expires_at)) > now() and y.user_id = auth.uid() and y.rn <= p.seats)
        else exists (select 1 from public.session_players sp join public.group_players gp on gp.id = sp.player_id
          where sp.session_id = x.sid and gp.linked_user_id = auth.uid())
      end) from x), false)
  $f$;
  -- 12版目（DEC-052）: 対局日から30日の中・ゴミ箱でない。today は検証のため引数で受ける（本文は private.today_jst()）
  create function private.commentary_day_ok(sid uuid, today date) returns bool language sql stable security definer set search_path = '' as $f$
    select coalesce((select s.deleted_at is null and s.played_on >= today - 30 from public.sessions s where s.id = sid), false)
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
  -- 清算を解けるか（DEC-029）: サークルプランが期限内なら持ち主だけ。そうでなければ記録した人。記録した人がいなければ持ち主
  create function private.can_reopen(sid uuid) returns bool language sql stable security definer set search_path = '' as $f$
    with s as (
      select s.group_id, case when s.live_table_id is null then s.created_by else t.started_by end as recorder
      from public.sessions s left join public.live_tables t on t.id = s.live_table_id where s.id = sid)
    select case
      when exists (select 1 from public.group_plans p, s where p.group_id = s.group_id and greatest(p.expires_at, coalesce(p.grace_until, p.expires_at)) > now())
        then private.is_owner((select group_id from s))
      when exists (select 1 from s join public.group_memberships m on m.group_id = s.group_id and m.user_id = s.recorder)
        then (select recorder from s) = auth.uid() and private.is_member((select group_id from s))
      else private.is_owner((select group_id from s))
    end
  $f$;
  -- ゴミ箱の半荘を完全に消してよいか（DEC-028 決定3・DEC-032）: その日が清算されていない・greatest(deleted_at, reopened_at) から30日
  create function private.hanchan_purge_due(hid uuid, at_now timestamptz) returns bool language sql stable as $f$
    select exists (select 1 from public.hanchans h join public.sessions s on s.id = h.session_id
      where h.id = hid and h.deleted_at is not null and s.closed_at is null
        and at_now >= greatest(h.deleted_at, coalesce(s.reopened_at, h.deleted_at)) + interval '30 days')
  $f$;
  -- 半荘の番号はサーバが付ける（F7-3）。ゴミ箱の半荘も番号を持ったまま
  create function private.next_idx(sid uuid) returns int language sql stable as $f$
    select coalesce(max(idx), 0) + 1 from public.hanchans where session_id = sid
  $f$;`;

async function fresh({ withReleaseTrigger = true, naiveRuleTrigger = false } = {}) {
  const db = new PGlite();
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
    -- 本文 §3b: assign_plan_seat / release_plan_seat（そのプランを買った人で今所属している人。買った人がいないプランは持ち主）
    create function plan_manager_ok(pl uuid) returns bool language sql stable as $f$
      select exists (select 1 from group_plans p join groups gr on gr.id = p.group_id
        where p.id = pl and gr.deleted_at is null and (
          (p.purchaser_user_id = auth.uid() and exists (select 1 from group_memberships m where m.group_id = p.group_id and m.user_id = auth.uid()))
          or ((p.purchaser_user_id is null or not exists (select 1 from group_memberships m where m.group_id = p.group_id and m.user_id = p.purchaser_user_id))
              and exists (select 1 from group_memberships m where m.group_id = p.group_id and m.user_id = auth.uid() and m.role = 'owner'))))
    $f$;
    create function assign_plan_seat(pl uuid, u uuid) returns void language plpgsql as $f$
    declare g uuid;
    begin
      select group_id into g from group_plans where id = pl;
      perform 1 from groups where id = g for update;
      if not plan_manager_ok(pl) then raise exception 'not allowed to manage this plan'; end if;
      if not exists (select 1 from group_plans where id = pl and expires_at > now()) then raise exception 'plan expired'; end if;
      if (select count(*) from group_plan_seats where plan_id = pl) >= (select seats from group_plans where id = pl) then
        raise exception 'plan seats are full'; end if;
      insert into group_plan_seats (plan_id, group_id, user_id, assigned_by) values (pl, g, u, auth.uid());
    end $f$;
    create function release_plan_seat(pl uuid, u uuid) returns void language plpgsql as $f$
    declare g uuid;
    begin
      select group_id into g from group_plans where id = pl;
      perform 1 from groups where id = g for update;
      if not plan_manager_ok(pl) then raise exception 'not allowed to manage this plan'; end if;
      delete from group_plan_seats where plan_id = pl and user_id = u;
    end $f$;
    -- 本文 §3b: open_live_table（有料の人だけ。opened_paid を付ける）と、続きを受けるかの判定
    create function open_live_table(g uuid, lt uuid) returns void language plpgsql as $f$
    begin
      perform 1 from groups where id = g for update;
      if not private.can_table(g) then raise exception 'table mode requires a paid plan'; end if;
      insert into live_tables (id, group_id, started_by, status, opened_paid, seq, rev, started_at, updated_at)
        values (lt, g, auth.uid(), 'live', true, 1, 1, now(), now());
    end $f$;
    -- 2026-10-21（レビュー FT5-1）: 終えた卓へ後から届いた半荘を役割で受けるか（REV-PLAN-054）。status は見ない（put_live_table だけが ended で拒む）。清算との時刻は late_arrival_ok
    create function table_late_save_ok(lt uuid) returns bool language sql stable as $f$
      select exists (select 1 from live_tables t where t.id = lt and t.started_by = auth.uid() and t.opened_paid
                     and private.is_member(t.group_id))
    $f$;
    create function table_continue_ok(lt uuid) returns bool language sql stable as $f$
      select exists (select 1 from live_tables t where t.id = lt and t.started_by = auth.uid() and t.status = 'live'
                     and private.is_member(t.group_id)
                     and (t.opened_paid or private.can_table(t.group_id)))
    $f$;
    -- 本文 §3b: 通信断で開いた卓の最初の半荘（卓の行が無い）。その時点の can_table で決め、真なら opened_paid で行を作る
    create function first_offline_table_save(g uuid, lt uuid) returns void language plpgsql as $f$
    begin
      perform 1 from groups where id = g for update;
      if not private.can_table(g) then raise exception 'table mode requires a paid plan'; end if;
      insert into live_tables (id, group_id, started_by, status, opened_paid, seq, rev, started_at, updated_at)
        values (lt, g, auth.uid(), 'live', true, 1, 1, now(), now());
    end $f$;
    -- 本文 §3b: take_over_group（グループの行のロック → 持ち主がいないことを確かめる → 呼び手を持ち主に）
    create function take_over_group(g uuid) returns void language plpgsql as $f$
    begin
      perform 1 from groups where id = g for update;  -- 消されたグループでも引き継げる（REV-PLAN-050）
      if not found then raise exception 'group not found'; end if;
      if not exists (select 1 from group_memberships where group_id = g and user_id = auth.uid()) then raise exception 'not a member'; end if;
      if exists (select 1 from group_memberships where group_id = g and role = 'owner') then raise exception 'group already has an owner'; end if;
      update group_memberships set role = 'owner' where group_id = g and user_id = auth.uid();
    end $f$;`);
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

console.log('— 19: 持ち主のいないグループを引き継ぐ（DEC-008 決定3・4。5版目）—');
{
  const db = await fresh();
  const A = await stage(db, 'A');
  await expectOk(db, '最後の持ち主が抜けるのは止めない（所属の行を消せる）', `delete from group_memberships where group_id = $1 and user_id = $2`, [A.g, A.owner]);
  mark(await count(db, `select count(*) from group_memberships where group_id = $1 and role = 'owner'`, [A.g]) === 0, 'グループは持ち主なしで残る');
  await as(db, A.newbie);
  await expectOk(db, '見る人が［引き継ぐ］を押すと持ち主になれる', `select take_over_group($1)`, [A.g]);
  mark(await isOwner(db, A.g, A.newbie), '引き継いだ人は持ち主');
  await as(db, A.member);
  await expectFail(db, '持ち主がいるグループは、ほかの人が引き継げない（同時に押す場合は §5 の14。試していない）', 'group already has an owner', `select take_over_group($1)`, [A.g]);
  const B = await stage(db, 'B');
  await as(db, B.newbie);
  await expectFail(db, '所属していないグループは引き継げない', 'not a member', `select take_over_group($1)`, [A.g]);
  await as(db, null);
}
{
  // REV-PLAN-050・F5-2: 持ち主が消して抜けた後、残った所属者が引き継いで戻せる
  const db = await fresh();
  const A = await stage(db, 'A');
  await db.query(`update groups set deleted_at = now() where id = $1`, [A.g]);
  await db.query(`select delete_account($1)`, [A.owner]);
  await as(db, A.second);
  await expectOk(db, '持ち主がいないまま消されたグループも、残った所属者が引き継げる', `select take_over_group($1)`, [A.g]);
  const o = await one(db, `select role from group_memberships where group_id = $1 and user_id = $2`, [A.g, A.second]);
  mark(o.role === 'owner', '引き継いだ人は持ち主になり、restore_group を呼べる立場になる');
  await as(db, null);
}

console.log('— 20: 卓モードを使えるか（private.can_table。DEC-010・011。6版目）—');
{
  const db = await fresh();
  const A = await stage(db, 'A');
  const B = await stage(db, 'B');
  const ct = async (u, g = A.g) => { await as(db, u); return (await one(db, `select private.can_table($1) as v`, [g])).v; };
  mark(await ct(A.second), '個人プランの人は卓モードを使える（持ち主でなくてよい）');
  mark(await ct(A.member), 'サークルプランの枠の人は卓モードを使える');
  mark(!(await ct(A.owner)), '持ち主でも、有料でなければ卓モードは使えない（手入力は無料でできる）');
  mark(!(await ct(A.newbie)), '見る人（無料）は卓モードを使えない');
  mark(!(await ct(A.member, B.g)), 'A のプランの枠の人は、所属していない B では使えない');
  await db.query(`insert into group_memberships (group_id, user_id) values ($1, $2)`, [B.g, A.member]);
  mark(!(await ct(A.member, B.g)), 'A のプランの枠は B には効かない（B に所属しても B の枠ではない）');
  // プランの枠を選べるのは買った人だけ・上限・外す（プランごと）
  const extra = [];
  for (let i = 0; i < 3; i++) { const u = await user(db); await db.query(`insert into group_memberships (group_id, user_id) values ($1, $2)`, [A.g, u]); extra.push(u); }
  await as(db, A.second);
  await expectFail(db, 'プランを買っていない人は枠を選べない', 'not allowed to manage this plan', `select assign_plan_seat($1, $2)`, [A.plan, extra[0]]);
  await as(db, A.owner);
  await expectOk(db, '買った人は枠を選べる（2人目）', `select assign_plan_seat($1, $2)`, [A.plan, extra[0]]);
  await expectOk(db, '買った人は枠を選べる（3人目）', `select assign_plan_seat($1, $2)`, [A.plan, extra[1]]);
  await expectFail(db, '席数（3）が埋まったら4人目は選べない', 'plan seats are full', `select assign_plan_seat($1, $2)`, [A.plan, extra[2]]);
  await expectOk(db, '席が埋まっていても、買った人は1人ずつ外せる', `select release_plan_seat($1, $2)`, [A.plan, extra[1]]);
  mark(!(await ct(extra[1])), '外された人は使えない');
  // F6-4: 切れたプランの枠は、別のプランの席を塞がない
  await db.query(`update group_plans set expires_at = now() - interval '1 day' where id = $1`, [A.plan]);
  // 9版目: 1グループに結ばれている行は1つ。切れた行は枠を空ける仕事が未結び（expired）へ戻してから、次の人が結ぶ
  await db.query(`delete from group_plan_seats where plan_id = $1`, [A.plan]);
  await db.query(`update group_plans set group_id = null, bound_at = null, last_group_id = $2, unbound_reason = 'expired' where id = $1`, [A.plan, A.g]);
  const y = extra[2];
  await db.query(`insert into user_entitlements (user_id, active, expires_at) values ($1, false, now())`, [y]);
  const plan2 = (await one(db, `insert into group_plans (purchaser_rc_id, product_id, member_limit, store, bound_at, store_subscription_id, group_id, purchaser_user_id, seats, expires_at) values (t_rc($2), 'circle_2', 20, 'play_store', now(), 'A-sub2', $1, $2, 2, now() + interval '30 days') returning id`, [A.g, y])).id;
  await as(db, y);
  await expectOk(db, '新しいプラン（2席）を買った人は、切れたプランの枠の人数に関係なく選べる（1人目）', `select assign_plan_seat($1, $2)`, [plan2, extra[0]]);
  await expectOk(db, '（2人目）', `select assign_plan_seat($1, $2)`, [plan2, A.newbie]);
  mark((await ct(extra[0])) && (await ct(A.newbie)) && !(await ct(A.member)), '新しいプランの枠の人だけが使え、切れたプランの枠の人は使えない');
  // REV-PLAN-057: 買った人が抜けたら、持ち主が代わりに選べる。抜けた買った人は選べない
  await db.query(`delete from group_memberships where group_id = $1 and user_id = $2`, [A.g, y]);
  await as(db, y);
  await expectFail(db, 'グループを抜けた買った人は、もう枠を選べない', 'not allowed to manage this plan', `select release_plan_seat($1, $2)`, [plan2, A.newbie]);
  await as(db, A.owner);
  await expectOk(db, '買った人がいないプランは、持ち主が代わりに枠を外せる', `select release_plan_seat($1, $2)`, [plan2, A.newbie]);
  await expectOk(db, '持ち主が代わりに枠を選べる', `select assign_plan_seat($1, $2)`, [plan2, extra[1]]);
  await as(db, A.newbie);
  await expectFail(db, '見る人は代わりに選べない', 'not allowed to manage this plan', `select assign_plan_seat($1, $2)`, [plan2, A.newbie]);
  await db.query(`update user_entitlements set active = false where user_id = $1`, [A.second]);
  mark(!(await ct(A.second)), '個人プランが取り消されると使えない');
  await as(db, null);
}
{
  // DEC-011 決定4: 卓の途中で課金が切れても、その卓は終わりまで打てる。新しい卓は開けない
  const db = await fresh();
  const A = await stage(db, 'A');
  const lt = '00000000-0000-0000-0000-0000000000a1';
  await as(db, A.newbie);
  await expectFail(db, '無料の人は卓モードの卓を開けない', 'table mode requires a paid plan', `select open_live_table($1, $2)`, [A.g, '00000000-0000-0000-0000-0000000000a0']);
  await as(db, A.second);
  await expectOk(db, '有料の人は卓を開ける', `select open_live_table($1, $2)`, [A.g, lt]);
  mark((await one(db, `select opened_paid from live_tables where id = $1`, [lt])).opened_paid === true, '開いた卓には opened_paid が付いている（F6-9）');
  await db.query(`update user_entitlements set expires_at = now() - interval '1 day' where user_id = $1`, [A.second]);
  mark((await one(db, `select table_continue_ok($1) as v`, [lt])).v, '途中で課金が切れても、開いた本人はその卓を続けられる');
  await expectFail(db, '課金が切れた後は、新しい卓を開けない', 'table mode requires a paid plan', `select open_live_table($1, $2)`, [A.g, '00000000-0000-0000-0000-0000000000a2']);
  await as(db, A.member);
  mark(!(await one(db, `select table_continue_ok($1) as v`, [lt])).v, '別の有料の人でも、ほかの人が開いた卓の続きは書けない（開いた本人だけ。REV-PLAN-053）');
  await db.query(`delete from group_memberships where group_id = $1 and user_id = $2`, [A.g, A.second]);
  await as(db, A.second);
  mark(!(await one(db, `select table_continue_ok($1) as v`, [lt])).v, '開いた本人でも、グループを抜けたら続きは書けない（REV-PLAN-059）');
  await as(db, null);
}
{
  // F6-5: 通信断で開いた卓（行が無い）の最初の半荘。その時点で有料なら opened_paid で作り、その後切れても続けられる
  const db = await fresh();
  const A = await stage(db, 'A');
  const lt = '00000000-0000-0000-0000-0000000000b1';
  await as(db, A.newbie);
  await expectFail(db, '通信断で開いた卓でも、最初の半荘の時点で無料なら受けない', 'table mode requires a paid plan', `select first_offline_table_save($1, $2)`, [A.g, lt]);
  await as(db, A.member);
  await expectOk(db, '最初の半荘の時点で有料なら、卓の行を作る', `select first_offline_table_save($1, $2)`, [A.g, lt]);
  mark((await one(db, `select opened_paid, started_by from live_tables where id = $1`, [lt])).opened_paid === true, '通信断の卓にも opened_paid が付く');
  await db.query(`update group_plans set expires_at = now() - interval '1 day' where group_id = $1`, [A.g]);
  mark((await one(db, `select table_continue_ok($1) as v`, [lt])).v, 'その後プランが切れても、開いた本人はその卓を続けられる');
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
  await db.query(`update group_memberships set role = 'owner' where group_id = $1 and user_id = $2`, [A.g, A.second]);
  mark(await isOwner(db, A.g, A.second), '任命された人も持ち主（持ち主は複数いてよい）');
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
  await expectOk(db, '清算を解く（3つとも外し、reopened_at を付ける）は通る',
    `update sessions set closed_at = null, closed_kind = null, closed_by = null, reopened_at = now() where id = $1`, [A.s]);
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
  await db.query(`insert into group_memberships (group_id, user_id, role) values ($1, $2, 'owner')`, [A.g, x]);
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
  await db.query(`update sessions set closed_at = null, closed_kind = null, reopened_at = '2026-10-22T08:00:00+09:00', last_saved_at = '2026-10-22T08:00:00+09:00' where id = $1`, [A.s]);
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
  await db.query(`update sessions set closed_at = null, closed_kind = null, reopened_at = '2026-10-20T10:00:00+09:00' where id = $1`, [A.s]);
  mark(await ok('2026-10-20T08:00:00+09:00') === false, '清算を解いている間は「後から届いた」にならない（普通の保存）');
  await db.query(`update sessions set closed_at = '2026-10-20T16:00:00+09:00', closed_kind = 'auto' where id = $1`, [A.s]);
  mark(await ok('2026-10-20T11:00:00+09:00') === true, '解いてまた清算した日は、1回目と2回目の間に打った半荘も受ける（最後の清算で見る＝F7-7）');
}

console.log('— 22: 清算を解ける人（DEC-029）—');
{
  const db = await fresh();
  const A = await stage(db, 'A');  // 舞台のサークルプランは期限内。卓の日（live_table_id あり）・卓を開いたのは owner
  const can = async (u, sid = A.s) => { await as(db, u); return (await one(db, `select private.can_reopen($1) as v`, [sid])).v; };
  // 卓の日の開いた人を member（持ち主でない有料の人）にする
  await db.query(`update live_tables set started_by = $2 where id = $1`, [A.lt, A.member]);
  mark(await can(A.owner) === true && await can(A.member) === false, 'サークルプランが期限内: 持ち主は解ける・卓を開いた人（持ち主でない）は解けない');
  await db.query(`update group_plans set expires_at = now() - interval '1 day' where id = $1`, [A.plan]);
  mark(await can(A.member) === true && await can(A.owner) === false && await can(A.newbie) === false,
    'プランが無い: 卓を開いた人だけが解ける（持ち主・ほかの人は解けない）');
  const manual = (await one(db, `insert into sessions (group_id, played_on, rule_version_id, created_by) values ($1, current_date, $2, $3) returning id`, [A.g, A.rv, A.second])).id;
  mark(await can(A.second, manual) === true && await can(A.owner, manual) === false, '手入力の日: その日を作った人が解ける（持ち主でなくなっていても）');
  await db.query(`delete from group_memberships where group_id = $1 and user_id = $2`, [A.g, A.second]);
  mark(await can(A.second, manual) === false && await can(A.owner, manual) === true, '作った人が抜けた日: 持ち主が代わりに解ける・抜けた人は解けない');
  await as(db, A.owner);
  await db.query(`select delete_account($1)`, [A.member]);
  mark(await can(A.newbie) === false && await can(A.owner) === true, '卓を開いた人が退会した日（started_by が NULL）: 持ち主が解ける');
}

console.log('— 22: ゴミ箱と30日（DEC-028 決定3・DEC-032）—');
{
  const db = await fresh();
  const A = await stage(db, 'A');
  const due = async at => (await one(db, `select private.hanchan_purge_due($1, $2::timestamptz) as v`, [A.h, at])).v;
  await db.query(`update hanchans set deleted_at = '2026-10-01T00:00:00+09:00', deleted_by = $2 where id = $1`, [A.h, A.owner]);
  mark(await due('2026-10-30T23:59:00+09:00') === false && await due('2026-10-31T00:00:00+09:00') === true, '清算していない日: 消してから30日で完全に消してよい');
  await db.query(`update sessions set closed_at = '2026-10-02T09:00:00+09:00', closed_kind = 'auto' where id = $1`, [A.s]);
  mark(await due('2026-12-31T00:00:00+09:00') === false, '清算された日の中のゴミ箱は、30日を過ぎても消さない（時計を止める＝DEC-032）');
  await db.query(`update sessions set closed_at = null, closed_kind = null, reopened_at = '2026-12-31T00:00:00+09:00' where id = $1`, [A.s]);
  mark(await due('2027-01-29T23:59:00+09:00') === false && await due('2027-01-30T00:00:00+09:00') === true, '清算を解いたら、その時から30日を数え直す');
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
  // can_table (c)
  const ct = async (u, g) => { await as(db, u); return (await one(db, `select private.can_table($1) as v`, [g])).v; };
  mark(await ct(buyer, B.g), '未結びのプランを買った人は、所属しているグループで卓モードを使える（can_table の (c)）');
  mark(!(await ct(buyer, A.g)), '所属していないグループでは使えない');
  mark(!(await ct(B.newbie, B.g)), '買っていない見る人は使えない');
  await db.query(`update group_plans set expires_at = now() - interval '1 second' where id = $1`, [unbound]);
  mark(!(await ct(buyer, B.g)), '未結びのプランが切れたら使えない');
  await db.query(`update group_plans set expires_at = now() + interval '30 days' where id = $1`, [unbound]);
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
  const ct = async (u, g) => { await as(db, u); return (await one(db, `select private.can_table($1) as v`, [g])).v; };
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
  mark(await ct(A.member, A.g), '支払いの猶予の間は、期限が過ぎても枠の人は卓モードを使える（DEC-041 決定2）');
  const live = async g => count(db, `select count(*) from group_plans where group_id = $1 and greatest(expires_at, coalesce(grace_until, expires_at)) > now()`, [g]);
  mark(await live(A.g) === 1, '1グループ1つの検査の補助: 猶予の間は「期限内のプランがある」（ほかの持ち主は予約できない）');
  await db.query(`update group_plans set grace_until = now() - interval '1 second' where id = $1`, [A.plan]);
  const manual = (await one(db, `insert into sessions (group_id, live_table_id, played_on, rule_version_id, created_by) values ($1, null, current_date, $2, $3) returning id`, [A.g, A.rv, A.member])).id;
  await db.query(`update group_plans set grace_until = now() + interval '3 days' where id = $1`, [A.plan]);
  await as(db, A.member);
  mark(!(await one(db, `select private.can_reopen($1) as v`, [manual])).v, '猶予の間も「サークルプランのグループ」＝記録した人でも持ち主でなければ清算を解けない（C9-5）');
  await db.query(`update group_plans set grace_until = now() - interval '1 second' where id = $1`, [A.plan]);
  await as(db, A.member);
  mark((await one(db, `select private.can_reopen($1) as v`, [manual])).v, '猶予が過ぎたら記録した人が解ける（DEC-029 決定1）');
  mark(!(await ct(A.member, A.g)) && await live(A.g) === 0, '猶予が過ぎたら卓モードは使えない（枠は猶予の後14日まで結ばれたまま＝DEC-043 決定3）');
  mark(await count(db, `select count(*) from group_plans where group_id = $1`, [A.g]) === 1, '切れても枠を空ける仕事が戻すまで、行はグループに結ばれたまま（ほかの人は結べない）');
  await db.query(`update group_plans set expires_at = now() + interval '30 days', grace_until = null where id = $1`, [A.plan]);
  // 段階を下げる
  const extra = await user(db);
  await db.query(`insert into group_memberships (group_id, user_id) values ($1, $2)`, [A.g, extra]);
  await db.query(`insert into group_plan_seats (plan_id, group_id, user_id, assigned_by, assigned_at) values ($1, $2, $3, $4, now() + interval '1 minute')`, [A.plan, A.g, extra, A.owner]);
  mark(await ct(extra, A.g), '3席のうち2人目は使える');
  await db.query(`update group_plans set seats = 1, product_id = 'circle_1' where id = $1`, [A.plan]);
  mark((await ct(A.member, A.g)) && !(await ct(extra, A.g)), '段階を下げて席が減ると、選ばれた順の新しい人から外れる（9版目の案）');
  await db.query(`update group_plans set seats = 3, product_id = 'circle_3' where id = $1`, [A.plan]);
  // 消されたグループ
  await db.query(`update groups set deleted_at = now() where id = $1`, [A.g]);
  await db.query(`insert into group_memberships (group_id, user_id) values ($1, $2)`, [B.g, A.owner]);
  mark(await ct(A.owner, B.g), '結んだグループが消されている間、買った人はほかの所属グループで卓モードを使える（DEC-041 決定4）');
  await db.query(`update groups set deleted_at = null where id = $1`, [A.g]);
  mark(!(await ct(A.owner, B.g)), 'グループが戻されたら、プランは元のグループのもの（ほかのグループでは使えない）');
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
  // 押せる人: サークルプランのグループ（A。持ち主＝卓を開いた人・member＝席の人・second＝個人プランで顔ぶれ・newbie＝無料で枠なし）
  mark(await cp(A.owner, A.h) && await cp(A.member, A.h), 'サークルのグループ: 持ち主と席の人は押せる（DEC-045 決定2）');
  mark(!(await cp(A.second, A.h)) && !(await cp(A.newbie, A.h)), 'サークルのグループ: 席でない顔ぶれ（個人プランの人も）と枠の無い人は押せない');
  mark(await cp(A.second, h2), 'サークルのグループでも、卓を開いた本人（個人プラン）は押せる（DEC-050 決定2）');
  await db.query(`update group_plans set expires_at = now() - interval '1 hour', grace_until = now() + interval '3 days' where id = $1`, [A.plan]);
  mark(await cp(A.owner, A.h) && !(await cp(A.second, A.h)), '支払いの猶予の間はサークルのグループのまま');
  await db.query(`update group_plans set grace_until = now() - interval '1 second' where id = $1`, [A.plan]);
  mark(!(await cp(A.owner, A.h)) && !(await cp(A.member, A.h)) && !(await cp(A.second, h2)), '猶予の後の取っておく間は、持ち主・席の人・卓を開いた人も押せない（DEC-050 決定3）');
  await db.query(`update group_plans set grace_until = now() - interval '14 days 1 second', expires_at = now() - interval '20 days' where id = $1`, [A.plan]);
  mark(await cp(A.second, A.h) && !(await cp(A.newbie, A.h)), '取っておく14日を過ぎたら、枠を空ける仕事が遅れて結ばれたままでも個人プランの卓の決まり（顔ぶれ）に戻る（F11-7）');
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

console.log(`\n${results.filter(Boolean).length}/${results.length} が期待どおり`);
if (results.some(r => !r)) process.exit(1);
