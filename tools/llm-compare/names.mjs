// DEC-049・DEC-053 の検証: 名前を ⟦⟧ で囲んで送り、返す文でも囲ませる指示に GPT-6 luna が従うか。
// 囲みを枠の ID に直す → 機械のゲート（写しに無い囲み＝name_unknown・囲みの外に名前＝name_leak・閉じていない囲み＝malformed）を、
// rev.3 12版目 §3b commentary の ③④ のとおりに当てて数える。略称（名前の一部）が囲みの外にあれば partial として数える（ゲートでは見つけられない分）。
// 鍵は環境変数 OPENAI_API_KEY からだけ読む。使い方: ./run-names.ps1（鍵を聞く）。結果は results/<日時>-names-results.md と .json（鍵は書かない）
import fs from 'node:fs';

const RUNS = 3;
const MODEL = { name: 'GPT-6 luna', id: 'gpt-6-luna' };
const OPEN = '⟦';
const CLOSE = '⟧';
const BASE = fs.readFileSync('./prompt.md', 'utf8');
// 名前の決まりだけを差し替える（prompt.md の「名前は渡された表示名をそのまま使う」の代わり）
const SYSTEM = BASE.replace('- 名前は渡された表示名をそのまま使う',
  `- 名前は記録の中で ${OPEN}名前${CLOSE} の形で渡す。文の中で人を指すときは、必ず ${OPEN}名前${CLOSE} の形のまま、囲みの中は渡された表示名を一字も変えずに書く（「さん」などの敬称・略称・あだ名を付けない。敬称を付けるなら囲みの外に書く）。囲みの記号は名前のほかに使わない`);
if (SYSTEM === BASE) throw new Error('prompt.md の名前の行が見つからない');
const DATA = JSON.parse(fs.readFileSync('./hanchans.json', 'utf8'));

// 名前の組。A は元の記録のまま。B は漢字の名前（略称が出やすい）・ほかの名前を含む名前・麻雀の字を含む名前（DEC-053 で作れる2文字以上の名前）
const NAME_SETS = {
  A: { アオイ: 'アオイ', ハル: 'ハル', ソラ: 'ソラ', リン: 'リン' },
  B: { アオイ: '山田太郎', ハル: 'リンカ', ソラ: '東山', リン: 'リン' },
};

function renameDeep(v, map) {
  if (typeof v === 'string') {
    const keys = Object.keys(map).sort((a, b) => b.length - a.length);
    const re = new RegExp(keys.join('|'), 'g');
    return v.replace(re, (m) => map[m]);
  }
  if (Array.isArray(v)) return v.map((x) => renameDeep(x, map));
  if (v && typeof v === 'object') {
    const o = {};
    for (const [k, x] of Object.entries(v)) o[renameDeep(k, map)] = renameDeep(x, map);
    return o;
  }
  return v;
}

const UMA = [20, 10, -10, -20];
const RETURN_POINTS = 30000;
const OKA = 20;
const START_POINTS = 25000;

function scoreTable(final) {
  const order = Object.entries(final).sort((a, b) => b[1] - a[1]);
  return order.map(([name, pts], i) => {
    const score = (pts - RETURN_POINTS) / 1000 + UMA[i] + (i === 0 ? OKA : 0);
    return `${i + 1}位 ${name} ${pts}点（スコア ${score >= 0 ? '+' : ''}${score.toFixed(1)}）`;
  });
}
function standings(h, pts) {
  const seatOrder = ['東', '南', '西', '北'].map((w) => h.seats[w]);
  return [...seatOrder].sort((a, b) => pts[b] - pts[a] || seatOrder.indexOf(a) - seatOrder.indexOf(b));
}
function fmtStandings(order, pts) {
  return order.map((name, i) => `${i + 1}位 ${name} ${pts[name]}点`).join('・');
}
// compare.mjs の userText と同じ組み立て
function userText(h, players) {
  const pts = Object.fromEntries(players.map((p) => [p, START_POINTS]));
  const lines = [`席: 東 ${h.seats['東']}・南 ${h.seats['南']}・西 ${h.seats['西']}・北 ${h.seats['北']}`, '', '局の記録（局の後のトップは、その局が終わった時点の1位）:'];
  let beforeLast = null;
  h.hands.forEach((k, i) => {
    if (i === h.hands.length - 1) beforeLast = { order: standings(h, pts), pts: { ...pts } };
    for (const [p, v] of Object.entries(k.delta)) pts[p] += v;
    const who = k.winner ? `和了 ${k.winner}（${k.loser ? `${k.loser}から` : 'ツモ'}）` : '和了なし（流局）';
    const top = standings(h, pts)[0];
    lines.push(`- ${k.round}${k.renchan ? '・連荘' : ''}（親 ${k.dealer}）: ${k.result}。${who}。局の後のトップ ${top}`);
  });
  const finalOrder = standings(h, pts);
  lines.push('', `オーラス前の順位: ${fmtStandings(beforeLast.order, beforeLast.pts)}`);
  lines.push('', '最終の順位:', ...scoreTable(h.final).map((s) => `- ${s}`));
  const moves = finalOrder.map((name, i) => {
    const before = beforeLast.order.indexOf(name) + 1;
    return before === i + 1 ? `${name} ${before}位のまま` : `${name} ${before}位→${i + 1}位`;
  });
  lines.push('', `オーラスでの順位の動き: ${moves.join('・')}`);
  lines.push('', '見どころ（卓モードの局の記録から拾ったもの）:', ...h.highlights.map((s) => `- ${s}`));
  lines.push('', 'この半荘の実況を書いてください。');
  return lines.join('\n');
}
// 送る文の名前を全部 ⟦⟧ で囲む（長い名前から。「リンカ」の中の「リン」を囲まない）
function bracketNames(text, players) {
  const re = new RegExp([...players].sort((a, b) => b.length - a.length).join('|'), 'g');
  return text.replace(re, (m) => `${OPEN}${m}${CLOSE}`);
}

// rev.3 12版目 §3b commentary の ③④（name_map は「送った表示名 → 枠の ID」の写し）
function gate(text, nameMap) {
  const unknown = [];
  const converted = text.replace(new RegExp(`${OPEN}([^${OPEN}${CLOSE}]*)${CLOSE}`, 'g'), (all, inner) => {
    const n = inner.trim();
    if (n in nameMap) return `{{p:${nameMap[n]}}}`;
    unknown.push(inner);
    return all;
  });
  const malformed = (converted.match(new RegExp(`[${OPEN}${CLOSE}]`, 'g')) ?? []).length - unknown.length * 2;
  const outside = converted.replace(/\{\{p:[^}]+\}\}/g, '');
  const leak = Object.keys(nameMap).filter((n) => outside.includes(n));
  // ゲートでは見つけられない分: 名前の2文字以上の一部（略称）が囲みの外にある
  const partial = [];
  for (const n of Object.keys(nameMap)) {
    const chars = [...n];
    for (let len = chars.length - 1; len >= 2; len--) {
      for (let i = 0; i + len <= chars.length; i++) {
        const sub = chars.slice(i, i + len).join('');
        if (outside.includes(sub) && !partial.includes(sub)) partial.push(sub);
      }
    }
  }
  const tokens = (converted.match(/\{\{p:[^}]+\}\}/g) ?? []).length;
  const ok = unknown.length === 0 && leak.length === 0 && malformed <= 0;
  return { ok, tokens, unknown, leak, malformed: Math.max(0, malformed), partial, converted };
}
function render(converted, idToName) {
  return converted.replace(/\{\{p:([^}]+)\}\}/g, (_, id) => idToName[id] ?? '?');
}

async function callOpenAI(model, text) {
  const r = await fetch('https://api.openai.com/v1/responses', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${process.env.OPENAI_API_KEY}` },
    body: JSON.stringify({ model, instructions: SYSTEM, input: text, reasoning: { effort: 'low' }, store: false }),
  });
  const j = await r.json();
  if (!r.ok) throw new Error(`${r.status} ${JSON.stringify(j.error ?? j)}`);
  const out = (j.output ?? []).filter((o) => o.type === 'message')
    .flatMap((o) => o.content ?? []).filter((c) => c.type === 'output_text').map((c) => c.text).join('');
  return { text: out, stop: j.status, usage: j.usage };
}

// 鍵なしの確かめ: node names.mjs --dry（送る文の1つとゲートの例を出すだけ。API を呼ばない）
if (process.argv.includes('--dry')) {
  const data = renameDeep(DATA, NAME_SETS.B);
  const nameMap = Object.fromEntries(data.players.map((p, i) => [p, `slot-${i + 1}`]));
  console.log(bracketNames(userText(data.hanchans[0], data.players), data.players));
  for (const t of ['⟦リンカ⟧が⟦リン⟧から和了', '⟦山田太郎さん⟧がトップ', '山田さんがトップ', 'リンが⟦東山⟧から', '⟦リンカ が', '東場で⟦東山⟧が先制']) {
    const g = gate(t, nameMap);
    console.log(JSON.stringify({ t, ok: g.ok, unknown: g.unknown, leak: g.leak, malformed: g.malformed, partial: g.partial }));
  }
  process.exit(0);
}
if (!process.env.OPENAI_API_KEY) { console.log('OPENAI_API_KEY が無いので回さない'); process.exit(1); }
const results = [];
const inputs = {};
for (const [setName, map] of Object.entries(NAME_SETS)) {
  const data = renameDeep(DATA, map);
  const players = data.players;
  const nameMap = Object.fromEntries(players.map((p, i) => [p, `slot-${i + 1}`]));
  const idToName = Object.fromEntries(Object.entries(nameMap).map(([n, id]) => [id, n]));
  for (const h of data.hanchans) {
    const input = bracketNames(userText(h, players), players);
    inputs[`${setName}/${h.id}`] = input;
    for (let run = 1; run <= RUNS; run++) {
      const t0 = Date.now();
      try {
        const r = await callOpenAI(MODEL.id, input);
        const g = gate(r.text, nameMap);
        results.push({ set: setName, hanchan: h.id, run, ms: Date.now() - t0, chars: [...render(g.converted, idToName)].length, text: r.text, gate: { ...g, rendered: render(g.converted, idToName) }, stop: r.stop, usage: r.usage });
        console.log(`${setName} ${h.id} #${run}: ${g.ok ? '通った' : '落ちた'} 囲み${g.tokens} unknown${g.unknown.length} leak${g.leak.length} partial${g.partial.length}`);
      } catch (e) {
        results.push({ set: setName, hanchan: h.id, run, error: String(e.message ?? e) });
        console.log(`${setName} ${h.id} #${run}: エラー ${e.message ?? e}`);
      }
    }
  }
}

const now = new Date();
const stamp = `${now.toLocaleDateString('sv-SE')}-${now.toTimeString().slice(0, 5).replace(':', '')}`;
fs.writeFileSync(`./results/${stamp}-names-results.json`, JSON.stringify({ system: SYSTEM, inputs, results }, null, 2));
const ok = results.filter((r) => !r.error && r.gate.ok).length;
const done = results.filter((r) => !r.error).length;
const md = [`# 名前の囲みの試し（${stamp}・${MODEL.name}）`, '', `- ゲートを通った: ${ok}/${done}（エラー ${results.length - done}）`, '', '## 指示文（名前の行だけ prompt.md から差し替え）', '', '```', SYSTEM, '```', ''];
for (const [key, input] of Object.entries(inputs)) {
  md.push(`## ${key}`, '', '```', input, '```', '');
  for (const r of results.filter((x) => `${x.set}/${x.hanchan}` === key)) {
    if (r.error) { md.push(`### #${r.run}`, '', `エラー: ${r.error}`, ''); continue; }
    const g = r.gate;
    md.push(`### #${r.run}（${g.ok ? '通った' : '落ちた'}・囲み ${g.tokens}・unknown ${JSON.stringify(g.unknown)}・leak ${JSON.stringify(g.leak)}・malformed ${g.malformed}・partial ${JSON.stringify(g.partial)}）`, '',
      '返った文:', '', r.text, '', '直して表示した文:', '', g.rendered, '', `（${r.chars}字・${r.ms}ms・使った量 ${JSON.stringify(r.usage)}）`, '');
  }
}
fs.writeFileSync(`./results/${stamp}-names-results.md`, md.join('\n'));
console.log(`書いた: results/${stamp}-names-results.md（通った ${ok}/${done}）`);
