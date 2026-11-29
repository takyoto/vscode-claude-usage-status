# Claude Usage Status

English | [日本語](README_ja.md)

A VS Code extension that shows your Claude Code plan usage (5-hour and weekly limits) in the status bar.

It appears in the bottom-right of the status bar like `5h 17% · 7d 7%`.

> [!NOTE]
> This is not an official Anthropic extension. It is an unofficial tool made by an individual.

## Features

- **No token usage**: usage is fetched with the built-in `/usage` command of Claude Code (`claude -p "/usage"`)
- **Never reads your credentials**: fetching is left to the `claude` command
- Works whether you use Claude Code in the CLI or in the VS Code extension
- Fetches only when Claude Code has been active (when a conversation log under `~/.claude/projects/` is updated)
- Fetches **at most once every 10 minutes** (configurable)

## Requirements

- VS Code 1.85 or later
- Claude Code (the `claude` command), signed in with a claude.ai subscription (Pro, Max, etc.)
- Node.js, only for packaging (uses `npx`)

## Install

```powershell
git clone https://github.com/takyoto/vscode-claude-usage-status.git
cd vscode-claude-usage-status
npx --yes @vscode/vsce@3.6.0 package
code --install-extension claude-usage-status-0.0.2.vsix
```

After installing, run "Developer: Reload Window" from the Command Palette.

## Settings

| Setting | Default | Description |
|---|---|---|
| `claudeUsageStatus.minIntervalMinutes` | 10 | Minimum interval between fetches (minutes) |
| `claudeUsageStatus.warnPercent` | 80 | Show a warning color when the 5-hour or weekly usage is at or above this percentage |
| `claudeUsageStatus.claudePath` | `claude` | Path to the `claude` command |
| `claudeUsageStatus.language` | `auto` | Language of the tooltip and messages: `auto` (follow the VS Code display language), `en`, or `ja` |

The settings UI and command names follow the VS Code display language (English or Japanese).

Click the status bar item to fetch right away. If the minimum interval has not passed since the last fetch, it shows the remaining time instead.

## How it works

1. Watch conversation logs (`.jsonl`) under `~/.claude/projects/` for updates
2. After writes have stopped for 15 seconds, run `claude -p "/usage" --output-format json --no-session-persistence`
3. Read the usage from `Current session: 17% used · resets ...` and `Current week (all models): 7% used · resets ...` in the output
4. Save the result and the run time to `state.json` in the extension's storage (`globalStorageUri`), shared across VS Code windows

## Notes

- **Rate limits**: fetching usage is rate limited, and the limit is not published. If you hit it, the `/usage` command in Claude Code itself may also stop showing usage for a while, so do not set the minimum interval too short.
- **Depends on the `/usage` output text**: the extension parses the English text printed by `/usage`. If a Claude Code update changes the wording, the usage stops updating and the tooltip shows a "Could not read the usage" error.
- **Tested on**: Windows 11, VS Code 1.148.0, Claude Code 2.1.332. Not tested on macOS or Linux.

## Uninstall

```powershell
code --uninstall-extension local.claude-usage-status
```

## License

[MIT](LICENSE)
