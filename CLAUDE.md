# 麻雀中毒 JONG-KEY Claude Code 指示書

@AGENTS.md

ルールの本体は AGENTS.md。このファイルは Claude Code 固有の運用のみを定める。

## Claude Code 固有の運用

- セッション開始時に**まず `PROJECT.md`（リポジトリ直下）を読む**。引き継ぎ・決定台帳・
  仕様書の場所はこのファイルの frontmatter が正
- 次に `docs/handover/` **直下**の `JONGKEY_handover_` で始まる最新日付ファイルを読み、
  前セッションの文脈を引き継ぐ
- **DEC/TBDの採番は自リポの台帳ファイルの最大値から採る**
  （tracker側・live側・Vantage側とは別の番号体系）
- 検証結果の主張には **VERIFIED**（実行して確認）/ **REASONED**（コードから導出）/
  **ASSUMED**（未確認）を付す。未実行の主張をVERIFIEDと書かない
- 移植元となる機能は`../mahjong-tracker`側のコード・仕様・決定事項を先に確認する
  （場当たり的に作り直さない）

## 複数PCで開発を続ける場合（2026-09-06〜）

- 会社PCと家PCの両方でこのリポジトリを開発する運用にしている。
  Claude Codeの**会話セッション履歴はPC・作業ディレクトリごとに独立しており、
  他のPCへは引き継がれない**。引き継がれるのはGit管理下のファイル
  （決定台帳・引き継ぎメモ・仕様書・コード。本ファイル・`AGENTS.md`も含む）のみ
- **別のPCで作業を再開するときは、何よりも先に `git pull` する**。
  引き継ぎメモ（`docs/handover/`）等の資料は、pullするまでそのPCには存在しない
- 作業の区切りには commit → push する。区切りが付く前でも、別PCへ移る前や
  長時間離れる前はWIPでもpushしておくと、もう一方のPCから進捗を確認できる
- グローバルの `~/.claude/CLAUDE.md`（個人の作業スタイル設定）はPCごとの個別ファイルで
  Gitに乗らないため、両方のPCで内容を揃えたい場合は手動でコピーする必要がある
  （本ファイル・`AGENTS.md`とは違い、Obsidian Vault（`Documents/GitHub`）にも表示されない。
  Vaultの外にあるため）
- **セッション開始時、このリポジトリの`git pull`に加えて、同じObsidian Vault
  （`Documents/GitHub/`）内の他の麻雀関連リポジトリ（`../mahjong-tracker`・
  `../mahjong-live`・`../mahjong-note`）も`git fetch`し、pull漏れ（ahead/behind）が無いか確認する**
  （2026-09-07・本人合意。mahjong-tracker側CLAUDE.mdに詳細）。Obsidian Vault自体は
  gitリポジトリではなく、Obsidian Sync・Obsidian Gitプラグインも導入しない方針にした
  （「1 vault = 1 リポジトリ」前提のツールで、独立した複数リポジトリが並ぶこの構成とは
  相性が悪く、`.git`ごと同期されて壊れる既知の問題がある）。この横断fetchチェックが
  実質的な安全網になる

## 参照の入口

- 仕様書の全体目次: `docs/00_INDEX.md`
- 決定事項: `docs/00_プロジェクト管理/04_決定事項.md`
- 移植元（仮実装・検証フェーズ。壊さない）: `../mahjong-tracker`
- 前身（開発停止・資産のみ）: `../mahjong-live`
