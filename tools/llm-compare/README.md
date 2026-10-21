# llm-compare（TBD-011 の検証用）

同じ架空の半荘の記録と見どころで、各社の安いモデルの AI 実況の文を比べる。使い捨て。

- 記録: `hanchans.json`（架空。名前も架空。点の合計は検算済み）
- 指示文: `prompt.md`
- 鍵は**環境変数からだけ**読む。ファイルに書かない（`.env` も使わない）。無い社は飛ばす
- 1モデルにつき 3半荘 × 3回。実際の量は1回 入力 600〜900・出力 200〜550 トークンで、1回 ¥0.1 未満（`docs/00_プロジェクト管理/08_費用の見積もり.md` §7）
- 和了した人・放銃した人・連荘・局の後のトップ・オーラス前の順位と順位の動きは、スクリプトが記録から出して渡す（判定はプログラム）

```
cd tools/llm-compare
npm install
# 次の行を実行し、「…の鍵:」と出たところで貼り付けて Enter（コマンドの行に貼らない）
$env:ANTHROPIC_API_KEY = Read-Host "Anthropic の鍵" -MaskInput
node compare.mjs
```

結果は `results/<日付>-<時刻>-results.md`（回すたびに別のファイル）（文と使った量）と `.json`。鍵は書き出さない。

## 名前の囲みの試し（DEC-049・DEC-053）

`./run-names.ps1`（OpenAI の鍵だけを聞く）→ `node names.mjs`。名前を `⟦⟧` で囲んで送り、返す文の囲みを rev.3 12版目のゲートで調べる。鍵なしで送る文とゲートの例だけ見るなら `node names.mjs --dry`。結果は `results/<日時>-names-results.md`・`.json`

2回目（2026-10-21）から、3つの形（V0 今の指示文・V1 見直しの一文・V2 構造化出力）を比べる。形は `$env:NAMES_VARIANTS = 'V2'` などで絞れる。回数は `NAMES_RUNS`（既定 5）

保存済みの結果を、今のゲート（DEC-055 の直しを含む）で数え直すなら `node names.mjs --rescore results/<日時>-names-results.json …`（API を呼ばない）

Claude Haiku 5.5 で回すなら `./run-names-haiku.ps1`（Anthropic の鍵だけを聞く。`NAMES_MODEL=haiku`・今の指示文 V0）。結果のファイル名にモデル（`gpt`・`haiku`）が入る
