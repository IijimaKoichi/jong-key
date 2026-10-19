// highlights.mjs を tracker の局ログの書き出し（wrangler d1 の --json の結果）に当てて数える。
// 使い方: node count-highlights.mjs <書き出しのフォルダ>
//   フォルダには rounds・results・hands・hplayers・hwins・yakuman の .json を置く（リポジトリには入れない）
import fs from 'node:fs';
import path from 'node:path';
import { pickHighlights } from './highlights.mjs';

const dir = process.argv[2];
if (!dir) { console.error('書き出しのフォルダを渡してください'); process.exit(1); }
const load = (n) => JSON.parse(fs.readFileSync(path.join(dir, `${n}.json`), 'utf8'))[0].results;
const rounds = load('rounds');
const results = load('results');
const hands = load('hands');
const hplayers = load('hplayers');
const hwins = load('hwins');
const yakuman = load('yakuman');

function normalize(r) {
  const res = results.filter((x) => x.round_id === r.id).sort((a, b) => a.seat - b.seat);
  const names = res.map((x) => x.name);
  const hs = hands.filter((h) => h.round_id === r.id).sort((a, b) => a.hand_seq - b.hand_seq).map((h) => {
    const ps = hplayers.filter((p) => p.round_id === r.id && p.hand_seq === h.hand_seq).sort((a, b) => a.seat - b.seat);
    const ws = hwins.filter((w) => w.round_id === r.id && w.hand_seq === h.hand_seq).sort((a, b) => a.win_order - b.win_order);
    return {
      seq: h.hand_seq, wind: h.round_wind, number: h.hand_number, honba: h.honba, kind: h.kind, winType: h.win_type,
      dealer: h.dealer_seat, loser: h.loser_seat,
      wins: ws.length ? ws.map((w) => ({ seat: w.winner_seat, points: w.win_points, pao: w.pao_seat }))
        : h.kind === 'win' ? [{ seat: h.winner_seat, points: h.win_points, pao: h.pao_seat }] : [],
      players: ps.map((p) => ({ seat: p.seat, riichi: !!p.riichi, riichiOrder: p.riichi_order, tenpai: p.tenpai })),
      start: ps.map((p) => p.start_points),
    };
  });
  const ys = yakuman.filter((y) => y.round_id === r.id).map((y) => ({
    name: y.name, isDouble: !!y.is_double, winType: y.win_type, player: y.player, from: y.from_player, handSeq: y.hand_seq,
  }));
  return { id: r.id, date: r.date, n: r.round_number, names, hands: hs, finalPoints: res.map((x) => x.raw_points),
    ranks: res.map((x) => x.rank), scores: res.map((x) => x.score), yakuman: ys };
}

const kinds = {};
let none = 0;
const lines = [];
const all = rounds.map(normalize);
let noneWithoutDay = 0;
for (const round of all) {
  const day = all.filter((x) => x.date === round.date && x.n <= round.n).sort((a, b) => a.n - b.n);
  const hl = round.hands.length ? pickHighlights(round, day) : [];
  if (round.hands.length && !pickHighlights(round).length) noneWithoutDay++;
  if (!hl.length) none++;
  for (const h of hl) kinds[h.kind] = (kinds[h.kind] ?? 0) + 1;
  lines.push(`- ${round.date} 第${round.n}回戦（${round.hands.length}局）: ${hl.length ? hl.map((h) => `［${h.kind}］${h.text}`).join(' ／ ') : '見どころなし'}`);
}
console.log(`回戦 ${rounds.length}・局 ${hands.length}・見どころの無い回戦 ${none}（その日の流れを入れる前は ${noneWithoutDay}）`);
console.log('種類ごと（枠に入った数。半荘の中3件＋その日の流れ1件）:', JSON.stringify(kinds));
console.log(lines.join('\n'));
