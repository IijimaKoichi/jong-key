// TBD-011: 同じ半荘の記録と見どころで、各社の安いモデルの実況の文を比べる。
// 鍵は環境変数からだけ読む（ANTHROPIC_API_KEY・OPENAI_API_KEY・GEMINI_API_KEY）。無い社は飛ばす。
// 使い方: npm install → node compare.mjs   結果は results/ に書く（鍵は書かない）
import fs from 'node:fs';
import Anthropic from '@anthropic-ai/sdk';

const RUNS = 3;
const MAX_TOKENS = 16000;
const SYSTEM = fs.readFileSync('./prompt.md', 'utf8');
const DATA = JSON.parse(fs.readFileSync('./hanchans.json', 'utf8'));
const UMA = [20, 10, -10, -20];
const RETURN_POINTS = 30000;
const OKA = 20;

function scoreTable(final) {
  const order = Object.entries(final).sort((a, b) => b[1] - a[1]);
  return order.map(([name, pts], i) => {
    const score = (pts - RETURN_POINTS) / 1000 + UMA[i] + (i === 0 ? OKA : 0);
    return `${i + 1}位 ${name} ${pts}点（スコア ${score >= 0 ? '+' : ''}${score.toFixed(1)}）`;
  });
}

const START_POINTS = 25000;

// 点の多い順。同点は席の順（東から）
function standings(h, pts) {
  const seatOrder = ['東', '南', '西', '北'].map((w) => h.seats[w]);
  return [...seatOrder].sort((a, b) => pts[b] - pts[a] || seatOrder.indexOf(a) - seatOrder.indexOf(b));
}

function fmtStandings(order, pts) {
  return order.map((name, i) => `${i + 1}位 ${name} ${pts[name]}点`).join('・');
}

// 和了した人・放銃した人・連荘・局の後のトップ・オーラス前の順位は、プログラムが記録から出して渡す（判定はプログラム）
function userText(h) {
  const pts = Object.fromEntries(DATA.players.map((p) => [p, START_POINTS]));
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

const anthropic = process.env.ANTHROPIC_API_KEY ? new Anthropic() : null;

async function callClaude(model, text) {
  const res = await anthropic.messages.create({
    model,
    max_tokens: MAX_TOKENS,
    output_config: { effort: 'low' },
    system: SYSTEM,
    messages: [{ role: 'user', content: text }],
  });
  const out = res.content.filter((b) => b.type === 'text').map((b) => b.text).join('');
  return { text: out, stop: res.stop_reason, usage: res.usage };
}

async function callOpenAI(model, text) {
  const r = await fetch('https://api.openai.com/v1/responses', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${process.env.OPENAI_API_KEY}` },
    body: JSON.stringify({ model, instructions: SYSTEM, input: text, reasoning: { effort: 'low' } }),
  });
  const j = await r.json();
  if (!r.ok) throw new Error(`${r.status} ${JSON.stringify(j.error ?? j)}`);
  const out = (j.output ?? []).filter((o) => o.type === 'message')
    .flatMap((o) => o.content ?? []).filter((c) => c.type === 'output_text').map((c) => c.text).join('');
  return { text: out, stop: j.status, usage: j.usage };
}

async function callGemini(model, text) {
  const r = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'x-goog-api-key': process.env.GEMINI_API_KEY },
    body: JSON.stringify({ systemInstruction: { parts: [{ text: SYSTEM }] }, contents: [{ role: 'user', parts: [{ text }] }] }),
  });
  const j = await r.json();
  if (!r.ok) throw new Error(`${r.status} ${JSON.stringify(j.error ?? j)}`);
  const c = j.candidates?.[0];
  const out = (c?.content?.parts ?? []).map((p) => p.text ?? '').join('');
  return { text: out, stop: c?.finishReason, usage: j.usageMetadata };
}

const MODELS = [
  { name: 'Claude Haiku 5.5', id: 'claude-haiku-5-5', key: 'ANTHROPIC_API_KEY', call: callClaude },
  { name: 'GPT-6 luna', id: 'gpt-6-luna', key: 'OPENAI_API_KEY', call: callOpenAI },
  // gemini-2.5-flash-lite は新しい利用者には使えない（2026-10-19 に 404。案内は 3.5 Flash-Lite）
  { name: 'Gemini 3.5 Flash-Lite', id: 'gemini-3.5-flash-lite', key: 'GEMINI_API_KEY', call: callGemini },
  { name: 'Gemini 3.1 Flash-Lite', id: 'gemini-3.1-flash-lite', key: 'GEMINI_API_KEY', call: callGemini },
];

const results = [];
for (const m of MODELS) {
  if (!process.env[m.key]) { console.log(`飛ばした: ${m.name}（${m.key} が無い）`); continue; }
  for (const h of DATA.hanchans) {
    for (let run = 1; run <= RUNS; run++) {
      const t0 = Date.now();
      try {
        const r = await m.call(m.id, userText(h));
        results.push({ model: m.name, hanchan: h.id, run, ms: Date.now() - t0, chars: [...r.text].length, ...r });
        console.log(`${m.name} ${h.id} #${run}: ${[...r.text].length}字 ${Date.now() - t0}ms`);
      } catch (e) {
        results.push({ model: m.name, hanchan: h.id, run, error: String(e.message ?? e) });
        console.log(`${m.name} ${h.id} #${run}: エラー ${e.message ?? e}`);
      }
    }
  }
}

const now = new Date();
const stamp = `${now.toLocaleDateString('sv-SE')}-${now.toTimeString().slice(0, 5).replace(':', '')}`; // 手元の日時（YYYY-MM-DD-HHMM）。回すたびに別のファイル
fs.writeFileSync(`./results/${stamp}-results.json`, JSON.stringify(results, null, 2));
const md = [`# 実況の比べ（${stamp}）`, ''];
for (const h of DATA.hanchans) {
  md.push(`## ${h.label}（${h.id}）`, '', '```', userText(h), '```', '');
  for (const r of results.filter((x) => x.hanchan === h.id)) {
    md.push(`### ${r.model} #${r.run}`, '', r.error ? `エラー: ${r.error}` : `${r.text}\n\n（${r.chars}字・${r.ms}ms・終わり方 ${r.stop}・使った量 ${JSON.stringify(r.usage)}）`, '');
  }
}
fs.writeFileSync(`./results/${stamp}-results.md`, md.join('\n'));
console.log(`書いた: results/${stamp}-results.md`);
