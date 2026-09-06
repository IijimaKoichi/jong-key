# jong-key 引き継ぎメモ — リポジトリ新設・プロジェクト骨格の構築（2026-09-06）

From: Claude Code（本セッション） / To: 次セッション（Claude Code / Claude.ai）

各項目に［確定］／［未確定］を明記。［未確定］は実装禁止。

## 1. 対象ファイル（このセッションで作成したもの）

- `PROJECT.md`・`AGENTS.md`・`CLAUDE.md`（新規）
- `docs/00_INDEX.md`・`docs/00_プロジェクト管理/01_プロジェクト概要.md`・
  `docs/00_プロジェクト管理/04_決定事項.md`（DEC-001）・
  `docs/90_開発管理/95_バグ管理.md`（新規・空）
- `.claude/skills/jong-key-playbook/SKILL.md`・`.claude/skills/team-lessons/SKILL.md`（新規）
- `.gitignore`
- GitHubリポジトリ `IijimaKoichi/jong-key`（非公開）を新規作成

## 2. 確定事項（DEC登録済み）

- ［確定・DEC-001］本リポジトリは`../mahjong-tracker` DEC-108・DEC-166を受けて新設した
  配布版アプリの開発拠点。技術はReact Native (Expo) + Supabase

## 3. 未確定事項

なし（このセッションでは骨格構築のみ。仕様・機能の決定はまだ無い）

## 4. タスクリスト

| # | 内容 | 状態 |
|---|---|---|
| T1 | `../mahjong-tracker`側で進行中の卓モード統合（DEC-157実装・REVIEW_TRIAGEのA/B/C要判断）が
  ある程度固まってから、こちらへの移植方針を具体化する | 未着手 |
| T2 | Expoプロジェクトの実体（`npx create-expo-app`等）はまだ作っていない。
  移植する機能が固まってから着手する（現時点で骨格だけ作るのは時期尚早と判断） | 未着手 |

## 5. 本番コードへコピー禁止の項目

- なし（まだコードが存在しない）

## 6. 未検証事項

- なし

## 7. 人間側の宿題

- なし。次に何を移植するかは`../mahjong-tracker`側の進捗次第

## 8. 正式仕様書への転記候補

- `../mahjong-tracker/docs/70_卓モード仕様/`にある点棒管理・戦況システムの設計資料は、
  移植が具体化した時点でこちらの`docs/20_画面UI仕様/`・`docs/30_データ仕様/`・
  `docs/60_処理仕様/`へ分割転記する
