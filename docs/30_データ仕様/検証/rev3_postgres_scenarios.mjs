// 32_グループの設計_rev3.md §5 の11〜16 の検証（2026-10-18）。アプリのコードではない（設計が未確定のため実装は禁止）
// 回し方: (1) 作業用の空のフォルダで npm install @electric-sql/pglite@0.5.8
//         (2) 下書きの §3 の ```sql ブロックを draft.sql に書き出す
//         (3) node rev3_postgres_scenarios.mjs file:///<そのフォルダ>/node_modules/@electric-sql/pglite/dist/index.js <draft.sql>
// 結果は rev3_postgres_result.txt。1件でも期待と違えば終了コード1。
// 試していないこと: 並行の操作（§5 の14。PGlite は1接続）・RPC の大半（未実装。ここでは表・トリガー・判定の関数と、
//                   delete_account・assign/release_editor_seat だけを本文のとおりに書いて試す）
// 3版目（DEC-006）: 役割は持ち主・打てる人（can_record）・締め直せる人（can_finalize）・見る人。関数は本文 §3 のコメントのとおり
import { readFileSync } from 'node:fs';
const [pgliteUrl, draftPath] = process.argv.slice(2);
const { PGlite } = await import(pgliteUrl);
const results = [];
const mark = (ok, name, detail = '') => { results.push(ok); console.log(`${ok ? '✓' : '✗'} ${name}${detail ? ' — ' + detail : ''}`); };

// 判定の関数（本文 §3）。definer=false にすると呼び手の権限で動く（REV-PLAN-031 の再現用）
const editorFunctions = (definer) => `
  create schema private;
  create function private.can_finalize(g uuid, u uuid) returns bool language sql stable ${definer ? 'security definer' : ''} set search_path = '' as $f$
    select exists (select 1 from public.group_memberships m where m.group_id = g and m.user_id = u) and (
      exists (select 1 from public.user_entitlements e where e.user_id = u and e.active and e.expires_at > now())
      or exists (
        select 1 from (select s.user_id, row_number() over (order by s.assigned_at, s.user_id) as rn
                       from public.group_editor_seats s where s.group_id = g) x
        where x.user_id = u
          and x.rn <= coalesce((select sum(p.seats) from public.group_plans p where p.group_id = g and p.expires_at > now()), 0)))
  $f$;
  create function private.can_record(g uuid, u uuid) returns bool language sql stable ${definer ? 'security definer' : ''} set search_path = '' as $f$
    select private.can_finalize(g, u) or (
      exists (select 1 from public.group_memberships m where m.group_id = g and m.user_id = u and m.is_free_editor)
      and not exists (select 1 from public.group_memberships m where m.group_id = g and private.can_finalize(g, m.user_id)))
  $f$;`;

async function fresh({ withReleaseTrigger = true, naiveRuleTrigger = false, definer = true } = {}) {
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
  if (withReleaseTrigger) await db.exec(`
    create function players_release() returns trigger language plpgsql as $f$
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
    create function rv_frozen() returns trigger language plpgsql as $f$
    begin
      if tg_op = 'UPDATE' then
        if new.schema_version is distinct from old.schema_version or new.snapshot is distinct from old.snapshot
           or new.group_id is distinct from old.group_id then
          raise exception 'rule_versions are immutable';
        end if;
        return new;
      end if;
      if old.group_id is not null and exists (select 1 from groups g where g.id = old.group_id and g.deleted_at is not null) then
        return old;
      end if;
      raise exception 'rule_versions cannot be deleted';
    end $f$;
    create trigger rv_frozen before update or delete on rule_versions for each row execute function rv_frozen();`);
  await db.exec(editorFunctions(definer));
  // 本文 §1: 所属が消えたときの後始末（ロックの要らない分だけ。claim の申請者を NULL）
  await db.exec(`
    create function membership_gone() returns trigger language plpgsql as $f$
    begin
      update player_claims c set claimant_user_id = null
        from group_players p where c.player_id = p.id and p.group_id = old.group_id and c.claimant_user_id = old.user_id;
      return old;
    end $f$;
    create trigger membership_gone after delete on group_memberships for each row execute function membership_gone();`);
  // 本文 §3b: delete_account（グループの行のロック → 持ち主と無料の1人の移譲 → auth.users の削除）
  await db.exec(`
    create function delete_account(u uuid) returns void language plpgsql as $f$
    declare g record; heir uuid; was_free bool;
    begin
      for g in select gr.id from groups gr join group_memberships m on m.group_id = gr.id where m.user_id = u order by gr.id for update of gr loop
        heir := null;
        select m.is_free_editor into was_free from group_memberships m where m.group_id = g.id and m.user_id = u;
        if exists (select 1 from group_memberships m where m.group_id = g.id and m.user_id = u and m.role = 'owner')
           and not exists (select 1 from group_memberships m where m.group_id = g.id and m.user_id <> u and m.role = 'owner') then
          select m.user_id into heir from group_memberships m where m.group_id = g.id and m.user_id <> u
            order by private.can_finalize(g.id, m.user_id) desc, m.joined_at limit 1;
          if heir is not null then update group_memberships set role = 'owner' where group_id = g.id and user_id = heir; end if;
        end if;
        if was_free then
          update group_memberships set is_free_editor = false where group_id = g.id and user_id = u;
          if heir is not null then update group_memberships set is_free_editor = true where group_id = g.id and user_id = heir; end if;
        end if;
      end loop;
      delete from auth.users where id = u;
    end $f$;`);
  // 本文 §3b: プランの枠（選ぶときは上限を数える・外すときは数えない）
  await db.exec(`
    create function assign_editor_seat(g uuid, u uuid) returns void language plpgsql as $f$
    begin
      perform 1 from groups where id = g for update;
      if (select count(*) from group_editor_seats where group_id = g) >=
         coalesce((select sum(seats) from group_plans where group_id = g and expires_at > now()), 0) then
        raise exception 'editor seats are full';
      end if;
      insert into group_editor_seats (group_id, user_id) values (g, u);
    end $f$;
    create function release_editor_seat(g uuid, u uuid) returns void language plpgsql as $f$
    begin
      perform 1 from groups where id = g for update;
      delete from group_editor_seats where group_id = g and user_id = u;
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
const fin = async (db, g, u) => (await one(db, `select private.can_finalize($1, $2) as v`, [g, u])).v;
const rec = async (db, g, u) => (await one(db, `select private.can_record($1, $2) as v`, [g, u])).v;

// 1つのグループの舞台。全種類の子の行を入れる（REV-PLAN-025）。
// owner=持ち主で無料の1人・newbie=見る人（editor より先に入った。移譲の順を判別させる。F3-7）・editor=個人で課金・member=プランの枠
async function stage(db, label, { paid = true } = {}) {
  const owner = await user(db), newbie = await user(db), editor = await user(db), member = await user(db);
  const g = (await one(db, `insert into groups (name, created_by) values ($1, $2) returning id`, [label, owner])).id;
  const t0 = Math.floor(Date.now() / 1000);
  for (const [u, role, i] of [[owner, 'owner', 0], [newbie, 'member', 1], [editor, 'member', 2], [member, 'member', 3]])
    await db.query(`insert into group_memberships (group_id, user_id, role, joined_at) values ($1,$2,$3, to_timestamp($4))`, [g, u, role, t0 + i]);
  await db.query(`update group_memberships set is_free_editor = true where group_id = $1 and user_id = $2`, [g, owner]);
  if (paid) {
    await db.query(`insert into user_entitlements (user_id, active, expires_at) values ($1, true, now() + interval '30 days')`, [editor]);
    await db.query(`insert into group_plans (store_subscription_id, group_id, purchaser_user_id, seats, expires_at) values ($1, $2, $3, 3, now() + interval '30 days')`, [label + '-sub1', g, owner]);
    await db.query(`insert into group_editor_seats (group_id, user_id, assigned_by) values ($1, $2, $3)`, [g, member, owner]);
  }
  const pl = [];
  for (const [i, u] of [[0, owner], [1, editor], [2, member], [3, null]])
    pl.push((await one(db, `insert into group_players (group_id, display_name, color, link_state, linked_user_id, linked_at)
      values ($1, $2, '#000', $3, $4::uuid, case when $4::uuid is null then null else now() end) returning id`,
      [g, `${label}-P${i}`, u ? 'linked' : 'never', u])).id);
  const rv = (await one(db, `insert into rule_versions (group_id, schema_version, snapshot, created_by) values ($1, 1, '{"playerCount":4}', $2) returning id`, [g, owner])).id;
  await db.query(`insert into rule_version_labels (rule_version_id, name) values ($1, $2)`, [rv, label + 'のルール']);
  await db.query(`update groups set default_rule_version_id = $1 where id = $2`, [rv, g]);
  await db.query(`insert into invites (code_hmac, group_id, created_by, expires_at, max_uses) values ($1, $2, $3, now() + interval '7 days', 8)`, [label + '-code', g, owner]);
  const lt = (await one(db, `insert into live_tables (id, group_id, started_by, status, seq, rev, started_at, updated_at) values (gen_random_uuid(), $1, $2, 'ended', 1, 1, now(), now()) returning id`, [g, owner])).id;
  const s = (await one(db, `insert into sessions (group_id, live_table_id, played_on, rule_version_id, territory_k, algo_version, created_by) values ($1,$2,current_date,$3,25,'2.1',$4) returning id`, [g, lt, rv, owner])).id;
  for (let i = 0; i < 4; i++) await db.query(`insert into session_players (session_id, group_id, player_id, roster_no) values ($1,$2,$3,$4)`, [s, g, pl[i], i]);
  const h = (await one(db, `insert into hanchans (client_hanchan_id, session_id, idx, source, calc_version) values (gen_random_uuid(), $1, 1, 'table', 1) returning id`, [s])).id;
  for (let i = 0; i < 4; i++) await db.query(`insert into hanchan_seats (hanchan_id, session_id, seat, player_id, raw_points) values ($1,$2,$3,$4,25000)`, [h, s, i, pl[i]]);
  for (let i = 0; i < 4; i++) await db.query(`insert into hanchan_awards (hanchan_id, seat, kind, unit, amount) values ($1,$2,'chip','chip',$3)`, [h, i, [2, -2, 0, 0][i]]);
  await db.query(`insert into hands (hanchan_id, hand_seq, round_wind, hand_number, honba, kind, win_type, loser_seat) values ($1, 1, 'east', 1, 0, 'win', 'ron', 1)`, [h]);
  for (let i = 0; i < 4; i++) await db.query(`insert into hand_players (hanchan_id, hand_seq, seat, riichi, naki) values ($1, 1, $2, false, false)`, [h, i]);
  await db.query(`insert into hand_wins (hanchan_id, hand_seq, win_order, winner_seat, win_points) values ($1, 1, 1, 0, 32000)`, [h]);
  await db.query(`insert into hanchan_yakuman (hanchan_id, seat, hand_seq, name) values ($1, 0, 1, '国士無双')`, [h]);
  await db.query(`insert into hanchan_revisions (hanchan_id, revision, before, calc_version, changed_by) values ($1, 0, '{}', 1, $2)`, [h, owner]);
  await db.query(`insert into ai_commentary_usage (group_id, used_on, count) values ($1, current_date, 1)`, [g]);
  const claimEditor = (await one(db, `insert into player_claims (player_id, claimant_user_id, method, status, decided_by) values ($1, $2, 'editor-link', 'linked', $3) returning id`, [pl[1], editor, owner])).id;
  const claimMember = (await one(db, `insert into player_claims (player_id, claimant_user_id, method, status, decided_by) values ($1, $2, 'editor-link', 'linked', $3) returning id`, [pl[2], member, owner])).id;
  await db.query(`insert into join_attempts (user_id, succeeded) values ($1, false)`, [owner]);
  return { g, owner, editor, member, newbie, pl, rv, lt, s, h, claimEditor, claimMember };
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
  await expectOk(db, '持ち主（作成者・承認者・版の作成者・卓の開始者・無料の1人）の退会が通る', `select delete_account($1)`, [A.owner]);
  mark((await one(db, `select created_by from groups where id = $1`, [A.g])).created_by === null, 'groups.created_by が NULL');
  const nulls = await one(db, `select
    (select count(*) from group_plans where purchaser_user_id is not null)::int plan,
    (select count(*) from group_editor_seats where assigned_by is not null)::int seat,
    (select count(*) from invites where created_by is not null)::int inv,
    (select count(*) from rule_versions where created_by is not null)::int rv,
    (select count(*) from live_tables where started_by is not null)::int lt,
    (select count(*) from sessions where created_by is not null)::int s,
    (select count(*) from hanchan_revisions where changed_by is not null)::int hr,
    (select count(*) from player_claims where decided_by is not null)::int dec,
    (select count(*) from join_attempts)::int ja`);
  mark(Object.values(nulls).every(v => v === 0), '作成者・開始者・訂正者・承認者・プランの購入者・枠を選んだ人が全部 NULL、参加の失敗の記録は消えた', JSON.stringify(nulls));
  mark((await one(db, `select snapshot from rule_versions where id = $1`, [A.rv])).snapshot.playerCount === 4, 'ルールの版の中身はそのまま');
  mark(await count(db, `select count(*) from hanchan_seats where hanchan_id = $1`, [A.h]) === 4, '半荘の着席4行（成績）は残る');
  mark(await count(db, `select count(*) from player_claims where id in ($1, $2)`, [A.claimEditor, A.claimMember]) === 2, '承認者が退会しても claim の行は消えない');
  const p0 = await one(db, `select link_state, linked_user_id from group_players where id = $1`, [A.pl[0]]);
  mark(p0.link_state === 'released' && p0.linked_user_id === null, '退会した人の枠は released', JSON.stringify(p0));
  const heir = await one(db, `select user_id, is_free_editor from group_memberships where group_id = $1 and role = 'owner'`, [A.g]);
  mark(heir && heir.user_id === A.editor, '先に入った見る人ではなく、締め・直せる人の中で一番古い人が持ち主になった（F3-7）');
  mark(heir && heir.is_free_editor === true, '無料の1人の印も、新しい持ち主へ移った（前の人の印を先に外すので索引に当たらない。REV-PLAN-030）');
}
{
  const db = await fresh();
  const A = await stage(db, 'A', { paid: false });
  await db.query(`select delete_account($1)`, [A.owner]);
  const heir = await one(db, `select user_id, is_free_editor from group_memberships where group_id = $1 and role = 'owner'`, [A.g]);
  mark(heir && heir.user_id === A.newbie && heir.is_free_editor, '課金者のいないグループでは、所属の中で一番古い人が持ち主と無料の1人になった');
  mark(await rec(db, A.g, A.newbie), '新しい無料の1人は打てる');
}

console.log('— 15: 所属の削除・退会による後始末（RPC の経路は試していない。REV-PLAN-026）—');
for (const way of ['所属の行の削除（leave_group・remove_member が行う操作）', '退会（delete_account）']) {
  const db = await fresh();
  const A = await stage(db, 'A');
  const B = await stage(db, 'B');
  await db.query(`insert into group_memberships (group_id, user_id) values ($1, $2)`, [B.g, A.member]);
  const claimB = (await one(db, `insert into player_claims (player_id, claimant_user_id, method, status) values ($1, $2, 'editor-link', 'linked') returning id`, [B.pl[3], A.member])).id;
  await db.query(`insert into group_editor_seats (group_id, user_id, assigned_by) values ($1, $2, $3)`, [B.g, A.member, B.owner]);
  await db.query(`insert into group_editor_seats (group_id, user_id, assigned_by) values ($1, $2, $3)`, [A.g, A.newbie, A.owner]);
  const quit = way.startsWith('退会');
  if (quit) await db.query(`select delete_account($1)`, [A.member]);
  else await db.query(`delete from group_memberships where group_id = $1 and user_id = $2`, [A.g, A.member]);
  const cA = await one(db, `select claimant_user_id, decided_by from player_claims where id = $1`, [A.claimMember]);
  mark(cA && cA.claimant_user_id === null, `${way}: A の claim の行は残り、申請者だけ NULL`, JSON.stringify(cA));
  mark(cA && cA.decided_by === A.owner, `${way}: A の claim の承認者（持ち主）は残る`);
  const cB = await one(db, `select claimant_user_id from player_claims where id = $1`, [claimB]);
  mark(cB && (quit ? cB.claimant_user_id === null : cB.claimant_user_id === A.member),
    `${way}: B の claim の行は残り、申請者は${quit ? ' NULL' : 'そのまま'}`, JSON.stringify(cB));
  const seats = await one(db, `select
    (select count(*) from group_editor_seats where group_id = $1 and user_id = $2)::int "a",
    (select count(*) from group_editor_seats where group_id = $3 and user_id = $2)::int "b",
    (select count(*) from group_editor_seats where group_id = $1 and user_id = $4)::int "other"`, [A.g, A.member, B.g, A.newbie]);
  const want = quit ? { a: 0, b: 0, other: 1 } : { a: 0, b: 1, other: 1 };
  mark(JSON.stringify(seats) === JSON.stringify(want),
    `${way}: プランの枠は、その人の A の分${quit ? 'と B の分' : 'だけ'}が消える。別の人の枠は残る`, JSON.stringify(seats));
  mark(!(await rec(db, A.g, A.member)), `${way}: 抜けた人は A で打てない`);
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
  const h2 = (await one(db, `insert into hanchans (client_hanchan_id, session_id, idx, source, calc_version) values (gen_random_uuid(), $1, 2, 'table', 1) returning id`, [A.s])).id;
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
    `insert into group_players (group_id, display_name, color) values ($1,'x','#000'), ($1,'y','#000')`, [A.g]);
  await expectFail(db, '所属していない人を枠につなぐ', 'group_players_group_id_linked_user_id_fkey',
    `update group_players set link_state='linked', linked_user_id = $1 where id = $2`, [B.owner, A.pl[3]]);
  await expectOk(db, '[DB では防がない] B の版を A のセッションに指せる', `update sessions set rule_version_id = $1 where id = $2`, [B.rv, A.s]);
  await expectOk(db, '[DB では防がない] A の既定の版に B の版を指せる', `update groups set default_rule_version_id = $1 where id = $2`, [B.rv, A.g]);
  await expectFail(db, '所属していない人をプランの枠に選ぶ', 'group_editor_seats_group_id_user_id_fkey',
    `insert into group_editor_seats (group_id, user_id) values ($1, $2)`, [A.g, B.editor]);
  mark(!(await fin(db, A.g, B.editor)), '別のグループで課金している人でも、所属していないグループでは締め・直せない（F3-7）');
}

console.log('— 16: 役割（can_record・can_finalize。DEC-006）—');
{
  const db = await fresh();
  const A = await stage(db, 'A');
  mark(await fin(db, A.g, A.editor), '個人で課金している人は締め・直せる');
  mark(await fin(db, A.g, A.member), 'プランの枠に選ばれた人は締め・直せる');
  mark(!(await rec(db, A.g, A.newbie)), '見る人は打てない');
  mark(!(await rec(db, A.g, A.owner)), '課金者がいるグループでは、無料の1人（持ち主）は打てない');
  const extra = [];
  for (let i = 0; i < 2; i++) {
    const u = await user(db);
    await db.query(`insert into group_memberships (group_id, user_id) values ($1, $2)`, [A.g, u]);
    await db.query(`select assign_editor_seat($1, $2)`, [A.g, u]);
    extra.push(u);
  }
  const over = await user(db);
  await db.query(`insert into group_memberships (group_id, user_id) values ($1, $2)`, [A.g, over]);
  await expectFail(db, 'プランの席数（3）が埋まったら、4人目は選べない', 'editor seats are full', `select assign_editor_seat($1, $2)`, [A.g, over]);
  await db.query(`insert into group_editor_seats (group_id, user_id, assigned_at) values ($1, $2, now() + interval '1 minute')`, [A.g, over]);
  mark((await fin(db, A.g, extra[1])) && !(await fin(db, A.g, over)), '（直接入れた）4人目は、席数を超えた新しい方なので締め・直せない');
  await db.query(`insert into group_plans (store_subscription_id, group_id, seats, expires_at) values ('A-sub2', $1, 3, now() + interval '30 days')`, [A.g]);
  mark(await fin(db, A.g, over), 'プランを2つにすると（6席）、4人目も締め・直せる');
  await expectFail(db, '同じストアの契約を2回入れて席を二重に数える（REV-PLAN-032）', 'group_plans_store_subscription_id_key',
    `insert into group_plans (store_subscription_id, group_id, seats, expires_at) values ('A-sub2', $1, 3, now() + interval '30 days')`, [A.g]);
  await db.query(`update group_plans set expires_at = now() - interval '1 day' where store_subscription_id = 'A-sub2'`);
  await expectOk(db, 'プランが減って席が余っていても、1人ずつ外せる（REV-PLAN-029）', `select release_editor_seat($1, $2)`, [A.g, over]);
  await expectOk(db, 'もう1人も外せる', `select release_editor_seat($1, $2)`, [A.g, extra[1]]);
  await db.query(`update group_plans set expires_at = now() - interval '1 day' where group_id = $1`, [A.g]);
  mark(!(await fin(db, A.g, A.member)), 'プランが全部切れると、枠の人は締め・直せない');
  mark(await count(db, `select count(*) from group_editor_seats where group_id = $1`, [A.g]) === 2, 'プランが切れても枠の行は消えない');
  await db.query(`update user_entitlements set expires_at = now() - interval '1 day' where user_id = $1`, [A.editor]);
  mark(!(await fin(db, A.g, A.editor)), '個人の課金が切れると締め・直せない');
  mark(await rec(db, A.g, A.owner), '締め・直せる人がいなくなると、無料の1人（持ち主）が打てる');
  mark(!(await fin(db, A.g, A.owner)), '無料の1人は締め・直せない（REV-PLAN-028・F3-1）');
  await expectFail(db, '無料の1人を同じグループに2人置く', 'group_memberships_one_free_editor',
    `update group_memberships set is_free_editor = true where group_id = $1 and user_id = $2`, [A.g, A.newbie]);
  await expectFail(db, '課金の期限を NULL（期限なし）にはできない', 'null value in column "expires_at"',
    `update user_entitlements set expires_at = null where user_id = $1`, [A.editor]);
  await expectFail(db, 'claim の method に決まっていない値を入れる', 'player_claims_method_check',
    `insert into player_claims (player_id, claimant_user_id, method, status) values ($1, $2, 'in-person', 'linked')`, [A.pl[3], A.newbie]);
}

console.log('— 16: 判定の関数は security definer が要る（RLS を有効にして、見る人の権限で呼ぶ。REV-PLAN-031・F3-6）—');
for (const definer of [false, true]) {
  const db = await fresh({ definer });
  const A = await stage(db, 'A');
  // 課金者は個人の課金（editor）だけにする。プランの枠の人がいると、課金の表が読めなくても「課金者がいる」と判定されて再現にならない
  await db.query(`delete from group_editor_seats where group_id = $1`, [A.g]);
  await db.exec(`alter table user_entitlements enable row level security;
    create policy own on user_entitlements for select using (user_id = auth.uid());
    create role app_user; grant usage on schema public, auth, private to app_user; grant select on all tables in schema public to app_user;
    grant execute on all functions in schema public, auth, private to app_user;`);
  await db.query(`select set_config('app.uid', $1, false)`, [A.owner]);
  await db.exec(`set role app_user`);
  const v = (await one(db, `select private.can_record($1, $2) as v`, [A.g, A.owner])).v;
  await db.exec(`reset role`);
  if (definer) mark(v === false, 'security definer なら、持ち主の権限で呼んでも、他人の課金が見えて「無料の1人は打てない」と正しく判定する');
  else mark(v === true, '（再現）呼び手の権限で動く関数だと、他人の課金が見えず、課金者がいるのに無料の1人を「打てる」と誤判定する');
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
  `delete from hanchans where session_id in (select id from sessions where group_id = $1)`,
  `delete from session_players where group_id = $1`,
  `delete from sessions where group_id = $1`,
  `delete from live_tables where group_id = $1`,
  `delete from player_claims where player_id in (select id from group_players where group_id = $1)`,
  `delete from group_editor_seats where group_id = $1`,
  `delete from group_plans where group_id = $1`,
  `delete from group_players where group_id = $1`,
  `delete from group_memberships where group_id = $1`,
  `delete from invites where group_id = $1`,
  `delete from ai_commentary_usage where group_id = $1`,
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
  const tables = ['groups', 'group_memberships', 'group_players', 'invites', 'player_claims', 'group_editor_seats', 'group_plans', 'rule_versions', 'rule_version_labels',
    'live_tables', 'sessions', 'session_players', 'hanchans', 'hanchan_seats', 'hanchan_awards', 'hands', 'hand_players', 'hand_wins',
    'hanchan_yakuman', 'hanchan_revisions', 'ai_commentary_usage'];
  const before = {};
  for (const t of tables) before[t] = await count(db, `select count(*) from ${t}`);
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
  mark(await count(db, `select count(*) from hanchan_seats where hanchan_id = $1`, [B.h]) === 4, 'B の着席は残る');
}

console.log(`\n${results.filter(Boolean).length}/${results.length} が期待どおり`);
if (results.some(r => !r)) process.exit(1);
