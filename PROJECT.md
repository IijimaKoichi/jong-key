---
project_id: jong-key
project_name: 麻雀中毒 JONG-KEY（公開版・React Native/Expo + Supabase）
handover_dir: docs/handover
handover_prefix: JONGKEY_handover_
handover_scope: direct_children_only
decision_ledger: docs/00_プロジェクト管理/04_決定事項.md
decision_ledger_location: self
bug_ledger: docs/90_開発管理/95_バグ管理.md
spec_root: docs
spec_index: docs/00_INDEX.md
---

# プロジェクト宣言（PROJECT.md）

このファイルは**エージェントが最初に読む機械可読な宣言**。
引き継ぎメモ・決定台帳・仕様書がどこにあるかを、このリポジトリについて一意に定める。

`handover` / `log-decision` / `log-bug` スキルは、**ハードコードされたパスではなく
このファイルの frontmatter を正**として読むこと。

## 「最新の引き継ぎ」の定義

> `docs/handover/` の**直下**にある、`JONGKEY_handover_` で始まるファイルのうち、**日付が最新のもの**。

## 決定台帳はこのリポジトリ内にある（`decision_ledger_location: self`）

- 正データ: **`docs/00_プロジェクト管理/04_決定事項.md`**（仕様書と同居）
- 2026-09-06新設。DEC/TBD番号はDEC-001から採番する（mahjong-tracker・mahjong-live・
  Vantageの台帳とは別の独立した番号体系）

**採番の注意**: 台帳の DEC/TBD 番号は**この台帳ファイルの最大値**から採る。
他プロジェクトの台帳とは番号体系が別であり、混同すると採番がずれる。

## 本プロジェクトの位置づけ

- 「麻雀中毒 JONG-KEY」は公開・課金を前提とした配布版アプリ（`../mahjong-tracker`
  決定台帳 DEC-107・DEC-108・DEC-156・DEC-166参照）。技術はReact Native (Expo) +
  Supabase（DEC-166。2026-09-06にFlutter+Firebaseから変更）
- 前身は `../mahjong-live`（雀録Live・Capacitor版）。開発停止（mahjong-tracker DEC-121）。
  資産は削除しないが、技術が異なるため直接のコード移植はできない。
  仕様書・テストケース・決定台帳経由で個別に流用判断する
- 新機能は原則として**まず `../mahjong-tracker` で仮実装・検証**してから、
  ここへ移植する（点棒管理システム・戦況システム等。詳細は
  `../mahjong-tracker/docs/70_卓モード仕様/00_統合ロードマップ.md`）
- 2026-09-06時点、本リポジトリはまだ**空のプロジェクト骨格のみ**（コード未着手）

## バグ台帳

`docs/90_開発管理/95_バグ管理.md`。修正したバグを `BUG-NNN` で記録する。

## 関連

- `AGENTS.md`（AI共通ルール）／`CLAUDE.md`（Claude Code固有の運用）
- 上流（仮実装・検証フェーズ）: `../mahjong-tracker`
- 前身（開発停止・資産のみ）: `../mahjong-live`
