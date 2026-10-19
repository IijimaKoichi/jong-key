// TBD-011・DEC-021: 卓モードの局の記録から、半荘の実況に渡す「見どころ」を拾う（試作）。
// 判定はプログラム（AGENTS.md）。文は短い事実だけにし、言い回しは LLM に任せる。
// 入力は tracker の局ログ（docs/30_データ仕様/34_局ログデータモデル.md）を席の名前つきにした形（normalize は count-highlights.mjs）。

const WIND = { east: '東', south: '南', west: '西', north: '北' };
const MAX_HIGHLIGHTS = 3; // 半荘の中の見どころ
const MAX_DAY_HIGHLIGHTS = 1; // その日の流れは別の枠（本人・2026-10-19）

// 点の名前（本場・供託を含まない打点。子／親）
const LIMIT_NAMES = [
  { child: 32000, dealer: 48000, name: '役満' },
  { child: 24000, dealer: 36000, name: '三倍満' },
  { child: 16000, dealer: 24000, name: '倍満' },
  { child: 12000, dealer: 18000, name: '跳満' },
  { child: 8000, dealer: 12000, name: '満貫' },
];

// 見どころの重み（大きいほど先に出す）
const WEIGHT = {
  yakuman: 100,
  lastHandComeback: 80,
  lastToTop: 60,
  bigDirectHit: 55,
  multiRon: 45,
  bust: 40,
  riichiBattle: 35,
  pao: 35,
  renchan: 25,
  bigTsumo: 25,
  closeFinish: 20,
  bigLead: 15,
  // その日の流れ（半荘をまたぐ）
  dayLongStreak: 50,
  dayStreak: 30,
  dayLeaderChange: 28,
};
const BIG_HIT_MIN_CHILD = 8000; // 満貫以上の直撃を拾う
const BIG_TSUMO_MIN_CHILD = 12000; // ツモは跳満以上
const CLOSE_FINISH_SPREAD = 5000; // 1位と4位の差がこれ以下なら接戦
const BIG_LEAD_MARGIN = 30000; // 1位と2位の差がこれ以上なら独走
const RENCHAN_MIN = 3; // 同じ親が続けて和了した回数
const ALL_LAST_HAND = { wind: 'south', number: 4 }; // オーラスと呼ぶ局（東南戦）
const LONG_STREAK = 3; // この回数以上の連続トップは重みを上げる

export function handLabel(h) {
  return `${WIND[h.wind] ?? ''}${h.number}局${h.honba > 0 ? `${h.honba}本場` : ''}`;
}

function limitName(points, isDealer) {
  for (const l of LIMIT_NAMES) if (points >= (isDealer ? l.dealer : l.child)) return l.name;
  return null;
}

// 点の多い順の名前（同点は席の順）
function order(points) {
  return Object.keys(points).map(Number).sort((a, b) => points[b] - points[a] || a - b);
}

/**
 * その日の流れ（同じ日の連続トップ・その日の通算トップの入れ替わり）。人は名前で突き合わせる
 * @param {{names: string[], ranks: number[], scores: number[]}[]} dayRounds 同じ日の回戦を古い順に、今の回戦まで
 * @returns {{kind: string, weight: number, text: string}[]}
 */
export function pickDayHighlights(dayRounds) {
  const out = [];
  if (dayRounds.length < 2) return out;
  const topOf = (r) => r.names[r.ranks.indexOf(1)];
  const current = dayRounds[dayRounds.length - 1];
  const top = topOf(current);
  let streak = 0;
  for (let i = dayRounds.length - 1; i >= 0 && topOf(dayRounds[i]) === top; i--) streak++;
  if (streak >= 2) {
    const kind = streak >= LONG_STREAK ? 'dayLongStreak' : 'dayStreak';
    out.push({ kind, weight: WEIGHT[kind], text: `${top}がこの日${streak}連続トップ` });
  }
  const total = (rounds) => {
    const sum = {};
    for (const r of rounds) r.names.forEach((n, i) => { sum[n] = (sum[n] ?? 0) + r.scores[i]; });
    return Object.keys(sum).sort((a, b) => sum[b] - sum[a])[0];
  };
  const before = total(dayRounds.slice(0, -1));
  const after = total(dayRounds);
  if (before !== after) {
    out.push({ kind: 'dayLeaderChange', weight: WEIGHT.dayLeaderChange, text: `この半荘で${after}がこの日の通算トップに（${before}を抜いた）` });
  }
  return out;
}

/**
 * @param {{names: string[], hands: Array<object>, finalPoints: number[], yakuman: Array<object>}} round
 * @param {{names: string[], ranks: number[], scores: number[]}[]} [dayRounds] 同じ日の回戦（今の回戦まで）。渡せばその日の流れも拾う
 * @returns {{kind: string, weight: number, text: string}[]} 半荘の中の見どころを重みの大きい順に最大 MAX_HIGHLIGHTS 件、続けてその日の流れを最大 MAX_DAY_HIGHLIGHTS 件
 */
export function pickHighlights(round, dayRounds = []) {
  const { names, hands, finalPoints } = round;
  const found = [];
  const add = (kind, text) => found.push({ kind, weight: WEIGHT[kind], text });
  const seats = names.map((_, i) => i);

  // 局ごとの頭の持ち点からの順位（最後は最終の素点）
  const startOrders = hands.map((h) => order(Object.fromEntries(seats.map((s) => [s, h.start[s]]))));
  const finalOrder = order(Object.fromEntries(seats.map((s) => [s, finalPoints[s]])));
  const top = finalOrder[0];

  // 役満（局が分からない古い記録も、役満の記録だけで出す）
  for (const y of round.yakuman) {
    const h = hands.find((x) => x.seq === y.handSeq);
    const where = h ? `${handLabel(h)}、` : '';
    const dealer = h && names[h.dealer] === y.player ? '親で' : '';
    const how = y.winType === 'tsumo' ? 'ツモ' : `${y.from}からロン`;
    add('yakuman', `${where}${y.player}が${dealer}${y.name}を${how}（役満${y.isDouble ? '・ダブル' : ''}）`);
  }

  // オーラスで1位が入れ替わった
  if (hands.length >= 2) {
    const lastStart = startOrders[startOrders.length - 1];
    const last = hands[hands.length - 1];
    const isAllLast = last.wind === ALL_LAST_HAND.wind && last.number === ALL_LAST_HAND.number;
    if (lastStart[0] !== top) {
      add('lastHandComeback', `${isAllLast ? 'オーラス' : `最後の${handLabel(last)}`}で${names[top]}が${lastStart.indexOf(top) + 1}位から逆転トップ。${names[lastStart[0]]}は1位から${finalOrder.indexOf(lastStart[0]) + 1}位へ`);
    }
  }

  // 一度ラス目になった人がトップ（東1局の頭は全員同点なので除く）
  if (hands.length >= 2) {
    const wasLast = startOrders.slice(1).findIndex((o) => o[o.length - 1] === top);
    if (wasLast >= 0) add('lastToTop', `${names[top]}は${handLabel(hands[wasLast + 1])}の時点でラス目だったが、最後はトップ`);
  }

  let renchanRun = 0;
  const riichiBattles = [];
  hands.forEach((h, i) => {
    const wins = h.wins ?? [];
    if (h.kind === 'win') {
      // 複数ロン・包
      if (wins.length >= 2) add('multiRon', `${handLabel(h)}、${names[h.loser]}の放銃に${wins.map((w) => names[w.seat]).join('と')}が同時にロン`);
      for (const w of wins) {
        const isDealer = w.seat === h.dealer;
        const lim = limitName(w.points, isDealer);
        if (w.pao != null) add('pao', `${handLabel(h)}、${names[w.seat]}の和了は${names[w.pao]}の包（責任払い）`);
        // 役満は上で出した（局の分からない古い記録は、和了者と点で同じ和了と見なす）
        const yakumanHere = round.yakuman.some((y) => y.handSeq === h.seq
          || (y.handSeq == null && y.player === names[w.seat] && lim === '役満'));
        if (yakumanHere) continue;
        if (h.winType === 'ron' && w.points >= (isDealer ? BIG_HIT_MIN_CHILD * 1.5 : BIG_HIT_MIN_CHILD)) {
          const rankW = startOrders[i].indexOf(w.seat) + 1;
          const rankL = startOrders[i].indexOf(h.loser) + 1;
          add('bigDirectHit', `${handLabel(h)}、${rankW}位の${names[w.seat]}が${rankL}位の${names[h.loser]}から${isDealer ? '親の' : ''}${lim}${w.points}を直撃`);
        } else if (h.winType === 'tsumo' && w.points >= (isDealer ? BIG_TSUMO_MIN_CHILD * 1.5 : BIG_TSUMO_MIN_CHILD)) {
          add('bigTsumo', `${handLabel(h)}、${names[w.seat]}が${isDealer ? '親の' : ''}${lim}をツモ`);
        }
      }
      // リーチ対決（2人以上がリーチし、リーチした人が和了）
      const riichi = h.players.filter((p) => p.riichi).sort((a, b) => (a.riichiOrder ?? 9) - (b.riichiOrder ?? 9));
      const winnerRiichi = wins.find((w) => riichi.some((p) => p.seat === w.seat));
      if (riichi.length >= 2 && winnerRiichi) {
        const first = riichi[0].seat;
        const role = winnerRiichi.seat === first ? '先制リーチ' : '追っかけリーチ';
        const vs = h.winType === 'ron' && riichi.some((p) => p.seat === h.loser) ? `、リーチした${names[h.loser]}から直撃` : '';
        riichiBattles.push({ hit: !!vs, text: `${handLabel(h)}、${riichi.map((p) => names[p.seat]).join('・')}のリーチ対決。${role}の${names[winnerRiichi.seat]}が和了${vs}` });
      }
      // 親の連荘（親が和了して続けた回数）
      renchanRun = wins.some((w) => w.seat === h.dealer) ? renchanRun + 1 : 0;
      if (renchanRun === RENCHAN_MIN) add('renchan', `${names[h.dealer]}が親で${RENCHAN_MIN}回続けて和了して連荘`);
    } else {
      renchanRun = 0;
    }
  });

  // リーチ対決はよく起きるので、1半荘に1件だけ出す
  const battle = [...riichiBattles].reverse().sort((a, b) => Number(b.hit) - Number(a.hit))[0];
  if (battle) add('riichiBattle', battle.text);

  // トビ・接戦・独走
  const busted = seats.filter((s) => finalPoints[s] < 0);
  if (busted.length) add('bust', `${busted.map((s) => names[s]).join('と')}がトビで終了`);
  const spread = finalPoints[top] - finalPoints[finalOrder[finalOrder.length - 1]];
  if (spread <= CLOSE_FINISH_SPREAD) add('closeFinish', `1位と4位の差が${spread}点の接戦`);
  const lead = finalPoints[top] - finalPoints[finalOrder[1]];
  if (lead >= BIG_LEAD_MARGIN) add('bigLead', `${names[top]}が2位に${lead}点差をつける独走`);

  const inRound = found.sort((a, b) => b.weight - a.weight).slice(0, MAX_HIGHLIGHTS);
  const day = pickDayHighlights(dayRounds).sort((a, b) => b.weight - a.weight).slice(0, MAX_DAY_HIGHLIGHTS);
  return [...inRound, ...day];
}
