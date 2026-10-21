// DEC-049・DEC-053 の検証: 名前を ⟦⟧ で囲んで送り、返す文でも囲ませる指示に GPT-6 luna が従うか。
// 囲みを枠の ID に直す → 機械のゲート（写しに無い囲み＝name_unknown・囲みの外に名前＝name_leak・閉じていない囲み＝malformed）を、
// rev.3 12版目 §3b commentary の ③④ のとおりに当てて数える。略称（名前の一部）が囲みの外にあれば partial として数える（ゲートでは見つけられない分）。
// DEC-055: name_leak だけで落ちたら写しでそのまま直して通す（pass・repaired）。--rescore で保存済みの結果を数え直せる。
// 13版目（DEC-059・065）: 本番は名前を記号（⟦P1⟧〜）で送る（V3）。表記ゆれ（Ｐ１・p1）は揃えて直し、直せない記号の形が残れば落とす。
// 2回目（2026-10-21）: 囲みを付けない回への手当てを比べる。V0＝1回目の指示文・V1＝見直しの一文を足す・V2＝構造化出力（名前を別の要素で返させる）。
// 鍵は環境変数 OPENAI_API_KEY からだけ読む。使い方: ./run-names.ps1（鍵を聞く）。回数は NAMES_RUNS（既定 5）・形は NAMES_VARIANTS（既定 V0,V1,V2）。
// 結果は results/<日時>-names-<gpt|haiku>-results.md と .json（鍵は書かない。2026-10-21 20:32〜21:00 の分はモデル名なしのファイル名）
import fs from 'node:fs';

const RUNS = Number(process.env.NAMES_RUNS ?? 5);
// モデルは NAMES_MODEL で選ぶ（gpt＝GPT-6 luna〔既定〕・haiku＝Claude Haiku 5.5。compare.mjs と同じ呼び方）
const MODELS = {
  gpt: { name: 'GPT-6 luna', id: 'gpt-6-luna', key: 'OPENAI_API_KEY', tag: 'gpt' },
  haiku: { name: 'Claude Haiku 5.5', id: 'claude-haiku-5-5', key: 'ANTHROPIC_API_KEY', tag: 'haiku' },
};
const MODEL = MODELS[process.env.NAMES_MODEL ?? 'gpt'];
if (!MODEL) throw new Error(`NAMES_MODEL は ${Object.keys(MODELS).join('・')} のどれか`);
const OPEN = '⟦';
const CLOSE = '⟧';
const BASE = fs.readFileSync('./prompt.md', 'utf8');
const NAME_LINE = '- 名前は渡された表示名をそのまま使う';
if (!BASE.includes(NAME_LINE)) throw new Error('prompt.md の名前の行が見つからない');
const RULE_BRACKET = `- 名前は記録の中で ${OPEN}名前${CLOSE} の形で渡す。文の中で人を指すときは、必ず ${OPEN}名前${CLOSE} の形のまま、囲みの中は渡された表示名を一字も変えずに書く（「さん」などの敬称・略称・あだ名を付けない。敬称を付けるなら囲みの外に書く）。囲みの記号は名前のほかに使わない`;
const RULE_REVIEW = `- 書き終えたら返す前に、文の中の人の名前が1つ残らず ${OPEN}${CLOSE} で囲まれているか見直す。囲まれていない名前があれば囲んでから返す`;
const RULE_JSON = `- 名前は記録の中で ${OPEN}名前${CLOSE} の形で渡す。返すのは JSON で、文を前から順に segments に分けて入れる。人の名前は kind が "name" の要素の name に入れ（渡された表示名のどれか）、kind が "text" の要素の text には人の名前を書かない。text には囲みの記号を使わない。segments をつなげると1つの実況の文になるようにする（「さん」などの敬称を付けるなら text に書く）`;
const VARIANTS = {
  V0: { label: '1回目の指示文', system: BASE.replace(NAME_LINE, RULE_BRACKET) },
  V1: { label: '見直しの一文を足す', system: BASE.replace(NAME_LINE, `${RULE_BRACKET}\n${RULE_REVIEW}`) },
  V2: { label: '構造化出力（名前を別の要素で返す）', system: BASE.replace(NAME_LINE, RULE_JSON), json: true },
  // 4回目（2026-10-21）: 実況の言葉と重なる表示名への手当て
  V3: { label: '名前を記号（P1〜P4）で送り、表示するときに戻す', system: BASE.replace(NAME_LINE, RULE_BRACKET), codes: true },
  V4: { label: '言い換えの一文を足す（名前が実況の言葉と重なるときだけ）', system: BASE.replace(NAME_LINE, RULE_BRACKET), avoid: true },
};
// V4 の一文。名前の組から作る
const ruleAvoid = (names) => `- ${names.map((n) => `「${n}」`).join('')}は人の名前でもある。人を指すときは必ず ${OPEN}${CLOSE} で囲み、名前でない意味（順位・役・牌など）では使わず別の言い方（「首位」「1位」「最下位」「4位」「ドラ牌」など）にする`;
const USE = (process.env.NAMES_VARIANTS ?? 'V0,V1,V2').split(',').map((s) => s.trim()).filter(Boolean);
const DATA = JSON.parse(fs.readFileSync('./hanchans.json', 'utf8'));

// 名前の組。A は元の記録のまま。B は漢字の名前（略称が出やすい）・ほかの名前を含む名前・麻雀の字を含む名前（DEC-053 で作れる2文字以上の名前）
const NAME_SETS = {
  A: { アオイ: 'アオイ', ハル: 'ハル', ソラ: 'ソラ', リン: 'リン' },
  B: { アオイ: '山田太郎', ハル: 'リンカ', ソラ: '東山', リン: 'リン' },
  // C は実況の言葉と重なる名前（DEC-053 の MAHJONG_TERMS に入れなければ作れる）。4回目
  C: { アオイ: 'トップ', ハル: 'ラス', ソラ: 'ドラ', リン: 'リン' },
};
const SETS = (process.env.NAMES_SETS ?? 'A,B').split(',').map((s) => s.trim()).filter(Boolean);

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
// rev.3 13版目 §3b commentary ③④（C12-1〜3・F12-4・F12-10）
// ・LLM が {{p: を直接書いたら malformed で落とす
// ・写しにある名前（記号）かは Object.hasOwn で見る（constructor などを写しにあると見ない）
// ・DEC-055 の直しは③で作った参照の外の文だけに、正規表現にせず文字どおりに当てる。直した数を repairedCount に
// ・直した後にもう一度、参照の外に名前が残っていないか・参照が写しの ID だけかを見る
const REF = /\{\{p:[^}]*\}\}/g;
function splitRefs(text) {
  // 参照とそれ以外の文を分ける。[{ ref: true, s }, { ref: false, s }, ...]
  const parts = [];
  let last = 0;
  for (const m of text.matchAll(REF)) {
    if (m.index > last) parts.push({ ref: false, s: text.slice(last, m.index) });
    parts.push({ ref: true, s: m[0] });
    last = m.index + m[0].length;
  }
  if (last < text.length) parts.push({ ref: false, s: text.slice(last) });
  return parts;
}
function replaceLiteral(s, names, nameMap) {
  // 長い順に、文字どおりに置き換える。置き換えた所は参照になるので、後の名前で書き換えない
  let segs = [{ ref: false, s }];
  let count = 0;
  for (const n of names) {
    const next = [];
    for (const seg of segs) {
      if (seg.ref) { next.push(seg); continue; }
      const pieces = seg.s.split(n);
      pieces.forEach((piece, i) => {
        if (piece) next.push({ ref: false, s: piece });
        if (i < pieces.length - 1) { next.push({ ref: true, s: `{{p:${nameMap[n]}}}` }); count++; }
      });
    }
    segs = next;
  }
  return { s: segs.map((x) => x.s).join(''), count };
}
function gate(text, nameMap) {
  const has = (n) => Object.hasOwn(nameMap, n);
  const codeMode = Object.keys(nameMap).every((k) => /^P[0-9]+$/.test(k));
  const ids = new Set(Object.values(nameMap));
  // 閉じていない参照（{{p: だけ）も直書きとして落とす（C13-2）
  const rawRef = text.includes('{{p:');
  const unknown = [];
  const converted = text.replace(new RegExp(`${OPEN}([^${OPEN}${CLOSE}]*)${CLOSE}`, 'g'), (all, inner) => {
    const n0 = inner.trim();
    // DEC-065 決定1: 全角・小文字を揃えてから写しを引く（Ｐ１・p1 → P1）
    const n = has(n0) ? n0 : n0.normalize('NFKC').toUpperCase();
    if (has(n)) return `{{p:${nameMap[n]}}}`;
    unknown.push(inner);
    return all;
  });
  const malformed = (converted.match(new RegExp(`[${OPEN}${CLOSE}]`, 'g')) ?? []).length - unknown.length * 2 + (rawRef ? 1 : 0);
  const outsideOf = (t) => splitRefs(t).filter((x) => !x.ref).map((x) => x.s).join('');
  const outside = outsideOf(converted);
  const names = Object.keys(nameMap).sort((a, b) => b.length - a.length);
  const leak = names.filter((n) => outside.includes(n));
  // ゲートでは見つけられない分: 名前の2文字以上の一部（略称）が参照の外にある
  const partial = [];
  for (const n of names) {
    const chars = [...n];
    for (let len = chars.length - 1; len >= 2; len--) {
      for (let i = 0; i + len <= chars.length; i++) {
        const sub = chars.slice(i, i + len).join('');
        if (outside.includes(sub) && !partial.includes(sub)) partial.push(sub);
      }
    }
  }
  const tokens = (converted.match(REF) ?? []).length;
  // DEC-065 決定1: 参照の外に記号の形（表記ゆれを含む）が残っていないか
  const SYM = /[PpＰｐ][0-9０-９]+/g;
  const symOutside = (outside.match(SYM) ?? []);
  const ok = unknown.length === 0 && leak.length === 0 && malformed <= 0 && symOutside.length === 0;
  let repaired = null;
  let repairedCount = 0;
  if (!ok && unknown.length === 0 && malformed <= 0) {
    // 参照の外の文だけを直す
    repaired = splitRefs(converted).map((x) => {
      if (x.ref) return x.s;
      // 記号の写し（P1〜）なら、記号全体を取り出して揃えてから完全一致で引く（部分で置き換えない＝C13-1・ALT-03）。表示名の写し（比べの V0〜V2・V4）だけ文字どおりの置き換えを使う
      const r = codeMode ? { s: x.s, count: 0 } : replaceLiteral(x.s, names, nameMap);
      repairedCount += r.count;
      // 表記ゆれの記号を揃えて、写しにあれば直す（無ければそのまま残し、下の確かめで落とす）
      return r.s.split(/(\{\{p:[^}]*\}\})/).map((piece) => piece.startsWith('{{p:') ? piece : piece.replace(SYM, (m) => {
        const k = m.normalize('NFKC').toUpperCase();
        if (has(k)) { repairedCount++; return `{{p:${nameMap[k]}}}`; }
        return m;
      })).join('');
    }).join('');
  }
  const finalText = repaired ?? converted;
  // 直した後の確かめ: 参照は写しの ID だけ・参照の外に名前が残っていない
  const refsOk = (finalText.match(REF) ?? []).every((r) => ids.has(r.slice(4, -2)));
  const finalOutside = outsideOf(finalText);
  const stillLeak = names.some((n) => finalOutside.includes(n)) || /[PpＰｐ][0-9０-９]+/.test(finalOutside);
  const pass = (ok || repaired !== null) && refsOk && !stillLeak;
  const residual = partial.filter((sub) => finalOutside.includes(sub));
  return { ok: ok && refsOk, pass, repaired: repaired !== null, repairedCount, rawRef, symbolLeft: !pass && repaired !== null && /[PpＰｐ][0-9０-９]+/.test(finalOutside), tokens, unknown, leak, malformed: Math.max(0, malformed), partial, residual, converted: finalText };
}
function render(converted, idToName) {
  return converted.replace(/\{\{p:([^}]+)\}\}/g, (_, id) => idToName[id] ?? '?');
}

// V2 の形: segments は「text の要素」か「name の要素（名前は渡した表示名の enum）」の並び
// strict の決まり（公式 2026-10-21 に確かめた）: ルートは object・全部 required・additionalProperties false・anyOf は中で使える
function segmentSchema(players) {
  return {
    type: 'object',
    properties: {
      segments: {
        type: 'array',
        items: {
          anyOf: [
            { type: 'object', properties: { kind: { type: 'string', enum: ['text'] }, text: { type: 'string' } }, required: ['kind', 'text'], additionalProperties: false },
            { type: 'object', properties: { kind: { type: 'string', enum: ['name'] }, name: { type: 'string', enum: players } }, required: ['kind', 'name'], additionalProperties: false },
          ],
        },
      },
    },
    required: ['segments'],
    additionalProperties: false,
  };
}
// V2 の返事を V0・V1 と同じ「⟦名前⟧ 入りの文」に組み直す（同じゲートに通すため）
function joinSegments(raw) {
  const j = JSON.parse(raw);
  return j.segments.map((s) => (s.kind === 'name' ? `${OPEN}${s.name}${CLOSE}` : s.text)).join('');
}

// Claude（compare.mjs の callClaude と同じ。構造化出力の V2 はこのスクリプトでは試さない）
async function callClaude(model, system, text, players, json) {
  if (json) throw new Error('Claude では V2（構造化出力）を試さない');
  const { default: Anthropic } = await import('@anthropic-ai/sdk');
  const client = new Anthropic();
  const res = await client.messages.create({ model, max_tokens: 16000, output_config: { effort: 'low' }, system, messages: [{ role: 'user', content: text }] });
  const out = res.content.filter((b) => b.type === 'text').map((b) => b.text).join('');
  return { raw: out, text: out, stop: res.stop_reason, usage: res.usage };
}

async function callOpenAI(model, system, text, players, json) {
  const body = { model, instructions: system, input: text, reasoning: { effort: 'low' }, store: false };
  if (json) body.text = { format: { type: 'json_schema', name: 'commentary', schema: segmentSchema(players), strict: true } };
  const r = await fetch('https://api.openai.com/v1/responses', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${process.env.OPENAI_API_KEY}` },
    body: JSON.stringify(body),
  });
  const j = await r.json();
  if (!r.ok) throw new Error(`${r.status} ${JSON.stringify(j.error ?? j)}`);
  const parts = (j.output ?? []).filter((o) => o.type === 'message').flatMap((o) => o.content ?? []).filter((c) => c.type === 'output_text').map((c) => c.text);
  const out = json ? parts[parts.length - 1] ?? '' : parts.join('');
  // 応答の形を残す（V2 で JSON として読めない返事の原因を見るため）
  const shape = { outputTypes: (j.output ?? []).map((o) => o.type), textParts: parts.length, format: j.text?.format?.type ?? null, incomplete: j.incomplete_details ?? null };
  let joined;
  try { joined = json ? joinSegments(out) : out; } catch (e) { const err = new Error(`json_invalid: ${e.message}`); err.raw = parts; err.shape = shape; err.usage = j.usage; throw err; }
  return { raw: out, text: joined, stop: j.status, usage: j.usage, shape };
}

// 保存済みの結果をゲートで数え直す: node names.mjs --rescore results/<ファイル>.json ...（API を呼ばない）
if (process.argv.includes('--rescore')) {
  const files = process.argv.slice(process.argv.indexOf('--rescore') + 1);
  const maps = Object.fromEntries(Object.entries(NAME_SETS).map(([k, m]) => {
    const players = renameDeep(DATA, m).players;
    return [k, Object.fromEntries(players.map((p, i) => [p, `slot-${i + 1}`]))];
  }));
  const rows = [];
  for (const f of files) {
    const j = JSON.parse(fs.readFileSync(f, 'utf8'));
    for (const r of j.results) {
      if (r.error) continue;
      const v = r.variant ?? 'V0';
      // V3 は記号（P1〜）で送ったので、写しは記号 → 枠の ID。表示は組の名前で戻す
      const shownNames = Object.values(NAME_SETS[r.set]);
      const nm = v === 'V3' ? Object.fromEntries(shownNames.map((_, i) => [`P${i + 1}`, `slot-${i + 1}`])) : maps[r.set];
      const g = gate(r.text, nm);
      const idToName = Object.fromEntries(shownNames.map((n, i) => [`slot-${i + 1}`, n]));
      const rendered = render(g.converted, idToName);
      rows.push({ file: f, v, set: r.set, hanchan: r.hanchan, run: r.run, ok: g.ok, pass: g.pass, repaired: g.repaired, unknown: g.unknown.length, malformed: g.malformed, partial: g.residual, rendered });
    }
  }
  const by = {};
  for (const r of rows) { const k = `${r.file.split('/').pop()} ${r.v}`; by[k] ??= { n: 0, ok: 0, pass: 0, repaired: 0, residual: 0 }; by[k].n++; if (r.partial.length) by[k].residual++; if (r.ok) by[k].ok++; if (r.pass) by[k].pass++; if (r.repaired) by[k].repaired++; }
  console.log(JSON.stringify(by, null, 1));
  for (const r of rows.filter((x) => x.repaired)) console.log(`直した: ${r.v} ${r.set} ${r.hanchan} #${r.run} partial ${JSON.stringify(r.partial)}
  ${r.rendered.slice(0, 160)}`);
  for (const r of rows.filter((x) => !x.pass)) console.log(`通らない: ${r.v} ${r.set} ${r.hanchan} #${r.run} unknown ${r.unknown} malformed ${r.malformed}`);
  process.exit(0);
}
// 鍵なしの確かめ: node names.mjs --dry（送る文の1つ・ゲートの例・V2 の組み直しを出すだけ。API を呼ばない）
if (process.argv.includes('--dry')) {
  const data = renameDeep(DATA, NAME_SETS.B);
  const nameMap = Object.fromEntries(data.players.map((p, i) => [p, `slot-${i + 1}`]));
  console.log(bracketNames(userText(data.hanchans[0], data.players), data.players));
  for (const t of ['⟦リンカ⟧が⟦リン⟧から和了', '⟦山田太郎さん⟧がトップ', '山田さんがトップ', 'リンが⟦東山⟧から', '⟦リンカ が', '東場で⟦東山⟧が先制']) {
    const g = gate(t, nameMap);
    console.log(JSON.stringify({ t, ok: g.ok, pass: g.pass, repaired: g.repaired, unknown: g.unknown, leak: g.leak, malformed: g.malformed, partial: g.partial, converted: g.converted }));
  }
  // 13版目の穴の例（C12-1〜3・F12-4・F12-10）。ID は本番と同じ UUID の形
  const uuidMap = { ab: '3fab12cd-0000-4000-8000-000000000001', 'A+': '3fab12cd-0000-4000-8000-000000000002', P1: '3fab12cd-0000-4000-8000-000000000003' };
  for (const t of ['⟦ab⟧が先行し、abが勝利', 'A+が勝利', '{{p:山田太郎}}がトップ', '⟦constructor⟧が和了', 'P1が⟦P1⟧から', 'Ｐ１がトップ', 'p1が⟦ｐ１⟧から和了', 'P9がトップ', '好調だった{{p:unknown']) {
    const g = gate(t, uuidMap);
    console.log(JSON.stringify({ t, ok: g.ok, pass: g.pass, repairedCount: g.repairedCount, rawRef: g.rawRef, unknown: g.unknown, malformed: g.malformed, converted: g.converted }));
  }
  // C13-1: 記号の写し（P1〜P4・P1〜P10）での部分一致
  const m4 = { P1: 'id-1', P2: 'id-2', P3: 'id-3', P4: 'id-4' };
  const m10 = Object.fromEntries(Array.from({ length: 10 }, (_, i) => [`P${i + 1}`, `id-${i + 1}`]));
  for (const [t, m] of [['P10がトップ', m4], ['P1０がトップ', m10], ['P1さんが和了', m4], ['⟦P10⟧と⟦P1⟧', m10]]) {
    const g = gate(t, m);
    console.log(JSON.stringify({ t, map: Object.keys(m).length, pass: g.pass, converted: g.converted }));
  }
  const seg = JSON.stringify({ segments: [{ kind: 'name', name: 'リンカ' }, { kind: 'text', text: 'が親で四暗刻。' }, { kind: 'text', text: 'リンは4位' }] });
  console.log(joinSegments(seg), JSON.stringify(gate(joinSegments(seg), nameMap).leak));
  console.log(JSON.stringify(segmentSchema(data.players)).slice(0, 200));
  { const m = NAME_SETS.C; const shown = Object.values(m);
    const d = renameDeep(DATA, Object.fromEntries(Object.keys(m).map((o, i) => [o, `${OPEN}${shown[i]}${CLOSE}`])));
    console.log('--- C の送る記録（名前の所だけ囲む）'); console.log(userText(d.hanchans[1], d.players).split('\n').slice(0, 4).join('\n')); console.log(ruleAvoid(shown));
    const dc = renameDeep(DATA, Object.fromEntries(Object.keys(m).map((o, i) => [o, `${OPEN}P${i + 1}${CLOSE}`])));
    console.log('--- V3 の送る記録'); console.log(userText(dc.hanchans[1], dc.players).split('\n').slice(0, 4).join('\n')); }
  for (const v of USE) console.log(v, VARIANTS[v].label, VARIANTS[v].system.split('\n').filter((l) => l.includes(OPEN)).join(' / ').slice(0, 120));
  process.exit(0);
}
if (!process.env[MODEL.key]) { console.log(`${MODEL.key} が無いので回さない`); process.exit(1); }
const call = MODEL.tag === 'haiku' ? callClaude : callOpenAI;
const results = [];
const inputs = {};
for (const v of USE) {
  const variant = VARIANTS[v];
  for (const setName of SETS) {
    const map = NAME_SETS[setName];
    // 名前を入れる所だけを囲む（記録の中の「トップ」などの普通の言葉は囲まない）。V3 は記号を名前の代わりに送る
    const shown = Object.values(map);
    const sent = variant.codes ? shown.map((_, i) => `P${i + 1}`) : shown;
    const origs = Object.keys(map);
    const data = renameDeep(DATA, Object.fromEntries(origs.map((o, i) => [o, `${OPEN}${sent[i]}${CLOSE}`])));
    const players = data.players;
    const nameMap = Object.fromEntries(sent.map((p, i) => [p, `slot-${i + 1}`]));
    const idToName = Object.fromEntries(shown.map((n, i) => [`slot-${i + 1}`, n]));
    const system = variant.avoid ? `${variant.system}\n${ruleAvoid(shown)}` : variant.system;
    for (const h of data.hanchans) {
      const input = userText(h, players);
      inputs[`${v}/${setName}/${h.id}`] = input;
      for (let run = 1; run <= RUNS; run++) {
        const t0 = Date.now();
        try {
          const r = await call(MODEL.id, system, input, sent, variant.json);
          const g = gate(r.text, nameMap);
          // 囲みの外にそのまま出た名前（記号）の出現と前後。名前として使ったか普通の言葉として使ったかは読んで決める
          const bare = [];
          const outsideRaw = r.text.replace(new RegExp(`${OPEN}[^${OPEN}${CLOSE}]*${CLOSE}`, 'g'), (m) => '□'.repeat([...m].length));
          for (const n of sent) { let i = -1; while ((i = outsideRaw.indexOf(n, i + 1)) >= 0) bare.push({ name: n, at: r.text.slice(Math.max(0, i - 8), i + n.length + 8) }); }
          results.push({ variant: v, set: setName, hanchan: h.id, run, ms: Date.now() - t0, chars: [...render(g.converted, idToName)].length, raw: r.raw, text: r.text, bare, gate: { ...g, rendered: render(g.converted, idToName) }, stop: r.stop, usage: r.usage });
          console.log(`${v} ${setName} ${h.id} #${run}: ${g.ok ? '通った' : g.pass ? '直して通した' : '落ちた'} 囲み${g.tokens} unknown${g.unknown.length} leak${g.leak.length} partial${g.partial.length}`);
        } catch (e) {
          results.push({ variant: v, set: setName, hanchan: h.id, run, error: String(e.message ?? e), raw: e.raw ?? null, shape: e.shape ?? null, usage: e.usage ?? null });
          console.log(`${v} ${setName} ${h.id} #${run}: エラー ${e.message ?? e}`);
        }
      }
    }
  }
}

const now = new Date();
const stamp = `${now.toLocaleDateString('sv-SE')}-${now.toTimeString().slice(0, 5).replace(':', '')}`;
fs.writeFileSync(`./results/${stamp}-names-${MODEL.tag}-results.json`, JSON.stringify({ model: MODEL.name, variants: Object.fromEntries(USE.map((v) => [v, VARIANTS[v]])), inputs, results }, null, 2));
const md = [`# 名前の囲みの試し（${stamp}・${MODEL.name}・各 ${RUNS} 回）`, ''];
for (const v of USE) {
  const rs = results.filter((r) => r.variant === v);
  const done = rs.filter((r) => !r.error);
  md.push(`- ${v}（${VARIANTS[v].label}）: ゲートを通った ${done.filter((r) => r.gate.ok).length}/${done.length}・エラー ${rs.length - done.length}・略称 ${done.filter((r) => r.gate.partial.length).length} 本`);
}
md.push('');
for (const v of USE) {
  md.push(`## ${v}（${VARIANTS[v].label}）`, '', '### 指示文', '', '```', VARIANTS[v].system, '```', '');
  for (const [key, input] of Object.entries(inputs).filter(([k]) => k.startsWith(`${v}/`))) {
    md.push(`### ${key}`, '');
    for (const r of results.filter((x) => `${x.variant}/${x.set}/${x.hanchan}` === key)) {
      if (r.error) { md.push(`#### #${r.run}`, '', `エラー: ${r.error}`, '', `応答の形: ${JSON.stringify(r.shape)}`, '', '返った文（部分ごと）:', '', '```', ...(r.raw ?? []).map((x, i) => `[${i}] ${x}`), '```', ''); continue; }
      const g = r.gate;
      md.push(`#### #${r.run}（${g.ok ? '通った' : '落ちた'}・囲み ${g.tokens}・unknown ${JSON.stringify(g.unknown)}・leak ${JSON.stringify(g.leak)}・malformed ${g.malformed}・partial ${JSON.stringify(g.partial)}）`, '',
        '返った文:', '', r.text, '', '直して表示した文:', '', g.rendered, '', `（${r.chars}字・${r.ms}ms・使った量 ${JSON.stringify(r.usage)}）`, '');
    }
  }
}
md.push('## 送った記録', '');
for (const [key, input] of Object.entries(inputs)) md.push(`### ${key}`, '', '```', input, '```', '');
fs.writeFileSync(`./results/${stamp}-names-${MODEL.tag}-results.md`, md.join('\n'));
console.log(`書いた: results/${stamp}-names-${MODEL.tag}-results.md`);
