// 32_グループの設計_rev3.md §5 の11〜15 の検証（2026-10-18）。アプリのコードではない（設計が未確定のため実装は禁止）
// 回し方: (1) 作業用の空のフォルダで npm install @electric-sql/pglite@0.5.8
//         (2) 下書きの §3 の ```sql ブロックを draft.sql に書き出す
//         (3) node rev3_postgres_scenarios.mjs file:///<そのフォルダ>/node_modules/@electric-sql/pglite/dist/index.js <draft.sql>
// 結果は rev3_postgres_result.txt（33/33）。並行の操作（§5 の14）は PGlite が1接続なので試していない
// §5 の11〜15 を実際の表で試す。下書きの §3 の DDL をそのまま流し、本文で文章だけの所（トリガー）を足す
import { readFileSync } from 'node:fs';
const [pgliteUrl, draftPath] = process.argv.slice(2);
const { PGlite } = await import(pgliteUrl);
const results = [];
const mark = (ok, name, detail = '') => { results.push(ok); console.log(`${ok ? '✓' : '✗'} ${name}${detail ? ' — ' + detail : ''}`); };

async function fresh({ withReleaseTrigger = true, naiveRuleTrigger = false } = {}) {
  const db = new PGlite();
  await db.exec(`create schema auth; create table auth.users (id uuid primary key default gen_random_uuid());`);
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
  // 本文 §1・§4 (3): 所属が消えたときの後始末（1つのトリガー）
  await db.exec(`
    create function membership_gone() returns trigger language plpgsql as $f$
    declare heir uuid;
    begin
      update player_claims c set claimant_user_id = null
        from group_players p where c.player_id = p.id and p.group_id = old.group_id and c.claimant_user_id = old.user_id;
      delete from claim_challenges where group_id = old.group_id and claimant_user_id = old.user_id and consumed_at is null;
      if old.role = 'owner'
         and exists (select 1 from groups where id = old.group_id and deleted_at is null)
         and not exists (select 1 from group_memberships where group_id = old.group_id and role = 'owner') then
        select user_id into heir from group_memberships where group_id = old.group_id
          order by (role = 'admin') desc, joined_at limit 1;
        if heir is not null then update group_memberships set role = 'owner' where group_id = old.group_id and user_id = heir; end if;
      end if;
      return old;
    end $f$;
    create trigger membership_gone after delete on group_memberships for each row execute function membership_gone();`);
  return db;
}
const one = async (db, q, p = []) => (await db.query(q, p)).rows[0];
async function expectFail(db, name, q, p = []) {
  try { await db.query(q, p); mark(false, name, '通ってしまった'); }
  catch (e) { mark(true, name, '拒否: ' + e.message.split('\n')[0]); }
}
async function expectOk(db, name, q, p = []) {
  try { await db.query(q, p); mark(true, name); }
  catch (e) { mark(false, name, e.message.split('\n')[0]); }
}
const user = async db => (await one(db, `insert into auth.users default values returning id`)).id;

// 1つのグループの舞台を作る
async function stage(db, label) {
  const owner = await user(db), admin = await user(db), member = await user(db), newbie = await user(db);
  const g = (await one(db, `insert into groups (name, created_by) values ($1, $2) returning id`, [label, owner])).id;
  const t0 = Math.floor(Date.now() / 1000);
  for (const [u, role, i] of [[owner, 'owner', 0], [admin, 'admin', 1], [member, 'member', 2], [newbie, 'member', 3]])
    await db.query(`insert into group_memberships (group_id, user_id, role, joined_at) values ($1,$2,$3, to_timestamp($4))`, [g, u, role, t0 + i]);
  const pl = [];
  for (const [i, u] of [[0, owner], [1, admin], [2, member], [3, null]])
    pl.push((await one(db, `insert into group_players (group_id, display_name, color, link_state, linked_user_id, linked_at)
      values ($1, $2, '#000', $3, $4::uuid, case when $4::uuid is null then null else now() end) returning id`,
      [g, `${label}-P${i}`, u ? 'linked' : 'never', u])).id);
  const rv = (await one(db, `insert into rule_versions (group_id, schema_version, snapshot, created_by) values ($1, 1, '{"playerCount":4}', $2) returning id`, [g, owner])).id;
  await db.query(`update groups set default_rule_version_id = $1 where id = $2`, [rv, g]);
  await db.query(`insert into invites (code_hmac, group_id, created_by, expires_at, max_uses) values ($1, $2, $3, now() + interval '7 days', 8)`, [label + '-code', g, owner]);
  const lt = (await one(db, `insert into live_tables (id, group_id, started_by, status, seq, rev, started_at, updated_at) values (gen_random_uuid(), $1, $2, 'ended', 1, 1, now(), now()) returning id`, [g, owner])).id;
  const s = (await one(db, `insert into sessions (group_id, live_table_id, played_on, rule_version_id, territory_k, algo_version, created_by) values ($1,$2,current_date,$3,25,'2.1',$4) returning id`, [g, lt, rv, owner])).id;
  for (let i = 0; i < 4; i++) await db.query(`insert into session_players (session_id, group_id, player_id, roster_no) values ($1,$2,$3,$4)`, [s, g, pl[i], i]);
  const h = (await one(db, `insert into hanchans (client_hanchan_id, session_id, idx, source, calc_version) values (gen_random_uuid(), $1, 1, 'table', 1) returning id`, [s])).id;
  for (let i = 0; i < 4; i++) await db.query(`insert into hanchan_seats (hanchan_id, session_id, seat, player_id, raw_points) values ($1,$2,$3,$4,25000)`, [h, s, i, pl[i]]);
  await db.query(`insert into hanchan_revisions (hanchan_id, revision, before, calc_version, changed_by) values ($1, 0, '{}', 1, $2)`, [h, owner]);
  await db.query(`insert into player_claims (player_id, claimant_user_id, method, status, decided_by) values ($1, $2, 'in-person', 'linked', $3)`, [pl[1], admin, owner]);
  await db.query(`insert into player_claims (player_id, claimant_user_id, method, status, decided_by) values ($1, $2, 'in-person', 'linked', $3)`, [pl[2], member, owner]);
  await db.query(`insert into claim_challenges (group_id, claimant_user_id, token_hmac, expires_at) values ($1, $2, $3, now() + interval '5 minutes')`, [g, newbie, label + '-tok']);
  await db.query(`insert into join_attempts (user_id, succeeded) values ($1, false)`, [owner]);
  return { g, owner, admin, member, newbie, pl, rv, lt, s, h };
}

console.log('— 自-a: 枠の CHECK と外部キーの set null —');
{
  const db = await fresh({ withReleaseTrigger: false });
  const A = await stage(db, 'A');
  await expectFail(db, 'トリガー無しでは、連携中の人の所属を消すと CHECK で止まる（自-a の再現）',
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
  await expectFail(db, '更新も削除も全部拒否するトリガーだと、版を作った人の退会が止まる（F-2 の再現）', `delete from auth.users where id = $1`, [A.owner]);
}
{
  const db = await fresh();
  const A = await stage(db, 'A');
  await expectFail(db, '絞ったトリガーでも、版の中身の書き換えは拒否する', `update rule_versions set snapshot = '{"playerCount":3}' where id = $1`, [A.rv]);
  await expectFail(db, '消されていないグループの版は消せない', `delete from rule_versions where id = $1`, [A.rv]);
}

console.log('— 11: 退会（auth.users の削除）—');
{
  const db = await fresh();
  const A = await stage(db, 'A');
  await expectOk(db, 'owner（作成者・承認者・版の作成者・卓の開始者）の退会が通る', `delete from auth.users where id = $1`, [A.owner]);
  const g = await one(db, `select created_by from groups where id = $1`, [A.g]);
  mark(g.created_by === null, 'groups.created_by が NULL');
  const nulls = await one(db, `select
    (select count(*) from invites where created_by is not null)::int inv,
    (select count(*) from rule_versions where created_by is not null)::int rv,
    (select count(*) from live_tables where started_by is not null)::int lt,
    (select count(*) from sessions where created_by is not null)::int s,
    (select count(*) from hanchan_revisions where changed_by is not null)::int hr,
    (select count(*) from player_claims where decided_by is not null)::int dec,
    (select count(*) from join_attempts)::int ja`);
  mark(Object.values(nulls).every(v => v === 0), '作成者・開始者・訂正者・承認者が全部 NULL、参加の失敗の記録は消えた', JSON.stringify(nulls));
  const rv = await one(db, `select snapshot from rule_versions where id = $1`, [A.rv]);
  mark(rv && rv.snapshot.playerCount === 4, 'ルールの版の中身はそのまま');
  const seats = await one(db, `select count(*)::int n from hanchan_seats where hanchan_id = $1`, [A.h]);
  mark(seats.n === 4, '半荘の着席4行（成績）は残る');
  const p0 = await one(db, `select link_state, linked_user_id from group_players where id = $1`, [A.pl[0]]);
  mark(p0.link_state === 'released' && p0.linked_user_id === null, '退会した人の枠は released', JSON.stringify(p0));
  const heir = await one(db, `select user_id from group_memberships where group_id = $1 and role = 'owner'`, [A.g]);
  mark(heir && heir.user_id === A.admin, '一番古い admin が owner になった');
}

console.log('— 15: 所属が消える3つの経路の後始末 —');
for (const way of ['leave_group（本人が抜ける）', 'remove_member（owner が外す）', '退会']) {
  const db = await fresh();
  const A = await stage(db, 'A');
  const B = await stage(db, 'B');
  // A の member が B にも所属して claim を持つ形（他のグループの記録が巻き込まれないかを見る）
  await db.query(`insert into group_memberships (group_id, user_id) values ($1, $2)`, [B.g, A.member]);
  await db.query(`insert into player_claims (player_id, claimant_user_id, method, status) values ($1, $2, 'in-person', 'linked')`, [B.pl[3], A.member]);
  await db.query(`insert into claim_challenges (group_id, claimant_user_id, token_hmac, expires_at) values ($1, $2, 'm-tok-A', now() + interval '5 minutes')`, [A.g, A.member]);
  if (way === '退会') await db.query(`delete from auth.users where id = $1`, [A.member]);
  else await db.query(`delete from group_memberships where group_id = $1 and user_id = $2`, [A.g, A.member]);
  const left = await one(db, `select
    (select count(*) from player_claims c join group_players p on p.id = c.player_id where p.group_id = $1 and c.claimant_user_id = $2)::int "claimsA",
    (select count(*) from claim_challenges where group_id = $1 and claimant_user_id = $2)::int "chA",
    (select count(*) from player_claims c join group_players p on p.id = c.player_id where p.group_id = $3 and c.claimant_user_id = $2)::int "claimsB"`, [A.g, A.member, B.g]);
  const expectB = way === '退会' ? 0 : 1;
  mark(left.claimsA === 0 && left.chA === 0 && left.claimsB === expectB,
    `${way}: A の claim の申請者と未使用の印が片付き、B の記録は${way === '退会' ? 'B でも片付く' : '残る'}`, JSON.stringify(left));
}

console.log('— 13: 他のグループの混入 —');
{
  const db = await fresh();
  const A = await stage(db, 'A');
  const B = await stage(db, 'B');
  await expectFail(db, 'A のセッションの顔ぶれに B の枠を入れる', `insert into session_players (session_id, group_id, player_id, roster_no) values ($1, $2, $3, 9)`, [A.s, A.g, B.pl[0]]);
  await expectFail(db, 'group_id を B と偽って A のセッションに入れる', `insert into session_players (session_id, group_id, player_id, roster_no) values ($1, $2, $3, 9)`, [A.s, B.g, B.pl[0]]);
  const h2 = (await one(db, `insert into hanchans (client_hanchan_id, session_id, idx, source, calc_version) values (gen_random_uuid(), $1, 2, 'table', 1) returning id`, [A.s])).id;
  await expectFail(db, 'A の半荘の着席に、session_id を B にして B の名簿の枠を座らせる（自-b）', `insert into hanchan_seats (hanchan_id, session_id, seat, player_id) values ($1, $2, 0, $3)`, [h2, B.s, B.pl[0]]);
  await expectFail(db, 'A の半荘に、その日の顔ぶれにいない枠を座らせる', `insert into hanchan_seats (hanchan_id, session_id, seat, player_id) values ($1, $2, 0, $3)`, [h2, A.s, B.pl[0]]);
  await expectFail(db, '実在しない席に賞を付ける', `insert into hanchan_awards (hanchan_id, seat, kind, unit, amount) values ($1, 7, 'chip', 'chip', 1)`, [A.h]);
  await expectFail(db, '存在しない局を指す役満', `insert into hanchan_yakuman (hanchan_id, seat, hand_seq, name) values ($1, 0, 99, 'x')`, [A.h]);
  await expectOk(db, '局の記録が無い役満（hand_seq NULL）は入る', `insert into hanchan_yakuman (hanchan_id, seat, hand_seq, name) values ($1, 0, null, 'x')`, [A.h]);
  const ltB2 = (await one(db, `insert into live_tables (id, group_id, status, seq, rev, started_at, updated_at) values (gen_random_uuid(), $1, 'live', 1, 1, now(), now()) returning id`, [B.g])).id;
  await expectFail(db, 'A のセッションを、まだどこにもつながっていない B の進行卓につなぐ', `update sessions set live_table_id = $1 where id = $2`, [ltB2, A.s]);
  await expectOk(db, '1グループに未連携の枠（linked_user_id NULL）は何個あってもよい',
    `insert into group_players (group_id, display_name, color) values ($1,'x','#000'), ($1,'y','#000')`, [A.g]);
  await expectFail(db, '所属していない人を枠につなぐ', `update group_players set link_state='linked', linked_user_id = $1 where id = $2`, [B.owner, A.pl[3]]);
  await expectOk(db, '[RPC で見る所] B の版を A のセッションに指せてしまう（外部キーでは止まらない）', `update sessions set rule_version_id = $1 where id = $2`, [B.rv, A.s]);
  await expectOk(db, '[RPC で見る所] A の既定の版に B の版を指せてしまう', `update groups set default_rule_version_id = $1 where id = $2`, [B.rv, A.g]);
}

console.log('— 12: グループの削除 —');
{
  const db = await fresh();
  const A = await stage(db, 'A');
  await expectOk(db, 'soft delete（deleted_at を付ける）は通る', `update groups set deleted_at = now() where id = $1`, [A.g]);
  const n = await one(db, `select count(*)::int n from hanchan_seats where hanchan_id = $1`, [A.h]);
  mark(n.n === 4, '着席はそのまま（何も消えない）');
}
{
  const db = await fresh();
  const A = await stage(db, 'A');
  await db.query(`update groups set deleted_at = now() where id = $1`, [A.g]);
  const steps = [
    `update groups set default_rule_version_id = null where id = $1`,
    `delete from hanchan_revisions where hanchan_id in (select h.id from hanchans h join sessions s on s.id = h.session_id where s.group_id = $1)`,
    `delete from hanchan_yakuman where hanchan_id in (select h.id from hanchans h join sessions s on s.id = h.session_id where s.group_id = $1)`,
    `delete from hanchan_awards where hanchan_id in (select h.id from hanchans h join sessions s on s.id = h.session_id where s.group_id = $1)`,
    `delete from hands where hanchan_id in (select h.id from hanchans h join sessions s on s.id = h.session_id where s.group_id = $1)`,
    `delete from hanchan_seats where session_id in (select id from sessions where group_id = $1)`,
    `delete from hanchans where session_id in (select id from sessions where group_id = $1)`,
    `delete from session_players where group_id = $1`,
    `delete from sessions where group_id = $1`,
    `delete from live_tables where group_id = $1`,
    `delete from player_claims where player_id in (select id from group_players where group_id = $1)`,
    `delete from claim_challenges where group_id = $1`,
    `delete from group_players where group_id = $1`,
    `delete from group_memberships where group_id = $1`,
    `delete from invites where group_id = $1`,
    `delete from ai_commentary_usage where group_id = $1`,
    `delete from rule_version_labels where rule_version_id in (select id from rule_versions where group_id = $1)`,
    `delete from rule_versions where group_id = $1`,
    `delete from groups where id = $1`,
  ];
  // 循環の確認: ①（既定の版を NULL）だけを飛ばして②まで進めてから版を消す
  for (const q of steps.slice(1, -2)) await db.query(q, [A.g]);
  await expectFail(db, '①を飛ばすと、子を全部消した後でも版が消せない（既定の版 ↔ グループの循環）', `delete from rule_versions where group_id = $1`, [A.g]);
  let failed = null;
  for (const q of steps) { try { await db.query(q, [A.g]); } catch (e) { failed = q.slice(0, 60) + ' / ' + e.message; break; } }
  mark(failed === null, '物理削除は ①既定の版を NULL → ②子から順 → ③版 → ④グループ の順で最後まで通る', failed || '');
  const left = await one(db, `select count(*)::int n from groups`);
  mark(left.n === 0, 'グループは消えた');
}

console.log(`\n${results.filter(Boolean).length}/${results.length} が期待どおり`);
