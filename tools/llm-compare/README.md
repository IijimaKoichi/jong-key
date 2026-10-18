# llm-compare（TBD-011 の検証用）

同じ架空の半荘の記録と見どころで、各社の安いモデルの AI 実況の文を比べる。使い捨て。

- 記録: `hanchans.json`（架空。名前も架空。点の合計は検算済み）
- 指示文: `prompt.md`
- 鍵は**環境変数からだけ**読む。ファイルに書かない（`.env` も使わない）。無い社は飛ばす
- 費用の見込み: 4モデル × 3半荘 × 2回 で約 ¥9（`docs/00_プロジェクト管理/08_費用の見積もり.md`）

```
cd tools/llm-compare
npm install
# PowerShell の例（鍵は自分で入れる。履歴に残したくなければ Read-Host -AsSecureString などで）
$env:ANTHROPIC_API_KEY = "..."; $env:OPENAI_API_KEY = "..."; $env:GEMINI_API_KEY = "..."
node compare.mjs
```

結果は `results/<日付>-results.md`（文と使った量）と `.json`。鍵は書き出さない。
