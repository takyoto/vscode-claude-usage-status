# Claude Usage Status

[English](README.md) | 日本語

Claude Code の使用率（5時間枠・週）を、VS Code のステータスバーに表示する拡張機能です。

ステータスバーの右下に `5h 17% · 7d 7%` のように表示されます。

> [!NOTE]
> Anthropic 公式の拡張機能ではありません。個人が作った非公式のツールです。

## 特徴

- **トークンを消費しない**：Claude Code に組み込まれた `/usage` コマンド（`claude -p "/usage"`）で取得します
- **ログイン情報を読まない**：取得は `claude` コマンドに任せます
- Claude Code を CLI で使っていても、VS Code 拡張機能で使っていても表示できます
- Claude Code が動いたとき（`~/.claude/projects/` の会話ログが更新されたとき）だけ取得します
- 取得は**最短でも10分に1回**です（設定で変更できます）

## 必要なもの

- VS Code 1.85 以降
- Claude Code（`claude` コマンド）に、claude.ai のサブスクリプション（Pro・Max など）でログインしていること
- パッケージするときだけ Node.js（`npx` を使います）

## インストール

```powershell
git clone https://github.com/takyoto/vscode-claude-usage-status.git
cd vscode-claude-usage-status
npx --yes @vscode/vsce@3.6.0 package
code --install-extension claude-usage-status-0.0.2.vsix
```

インストールしたら、コマンドパレットで「Developer: Reload Window」を実行してください。

## 設定

| 設定 | デフォルト | 内容 |
|---|---|---|
| `claudeUsageStatus.minIntervalMinutes` | 10 | 取得の最短間隔（分） |
| `claudeUsageStatus.warnPercent` | 80 | 5時間枠か週の使用率がこの値（%）以上で、警告色にする |
| `claudeUsageStatus.claudePath` | `claude` | `claude` コマンドのパス |
| `claudeUsageStatus.language` | `auto` | ツールチップやメッセージの言語。`auto`（VS Code の表示言語に合わせる）、`en`、`ja` |

設定画面の説明やコマンド名は、VS Code の表示言語（英語か日本語）に合わせて切り替わります。

ステータスバーの表示をクリックすると、その場で取得します（前回の取得から最短間隔が経っていないときは、残り時間を表示します）。

## しくみ

1. `~/.claude/projects/` の会話ログ（`.jsonl`）の更新を監視する
2. 書き込みが15秒止まったら、`claude -p "/usage" --output-format json --no-session-persistence` を実行する
3. 出力の `Current session: 17% used · resets ...` と `Current week (all models): 7% used · resets ...` から使用率を読み取る
4. 結果と実行時刻を拡張機能の保存場所（`globalStorageUri`）の `state.json` に書く（ウィンドウが複数あっても共有される）

## 注意

- **取得回数の制限**：使用率の取得には回数の制限があり、上限は公開されていません。制限にかかると Claude Code 本体の `/usage` も見られなくなる可能性があるので、最短間隔は短くしすぎないでください。
- **`/usage` の文言に依存**：`/usage` が出力する英語の文章を読み取っています。Claude Code のバージョンアップで文言が変わると使用率が更新されなくなり、ツールチップに「読み取れませんでした」というエラーが出ます。
- **動作確認**：Windows 11、VS Code 1.148.0、Claude Code 2.1.332 で確認しています。macOS・Linux では未確認です。

## アンインストール

```powershell
code --uninstall-extension local.claude-usage-status
```

## ライセンス

[MIT](LICENSE)
