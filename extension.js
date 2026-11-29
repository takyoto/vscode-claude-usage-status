// Show Claude Code plan usage (5-hour and weekly) in the VS Code status bar.
//
// 1. Treat an update of a conversation log under ~/.claude/projects/ as "Claude Code was active"
// 2. Wait until the writes stop, then run `claude -p /usage` (this uses no tokens)
// 3. Skip the run if minIntervalMinutes have not passed since the last run
const vscode = require("vscode");
const cp = require("child_process");
const fs = require("fs");
const os = require("os");
const path = require("path");

const SECTION = "claudeUsageStatus";
const QUIET_MS = 15 * 1000; // How long the logs must stay unchanged before fetching
const PATTERNS = {
  fiveHour: /Current session: (\d+)% used · resets (.+)/,
  sevenDay: /Current week \(all models\): (\d+)% used · resets (.+)/,
};

const MESSAGES = {
  en: {
    title: "**Claude usage**",
    fiveHour: "5-hour: {0} (resets {1})",
    sevenDay: "Weekly: {0} (resets {1})",
    fetched: "Fetched: {0}",
    justNow: "less than a minute ago",
    minutesAgo: "{0} min ago",
    nextFetch: "Next fetch allowed in: about {0} min",
    lastError: "Last error: {0}",
    clickToFetch: "Click to fetch now",
    tooSoon: "Fetched recently, so it will not fetch for about {0} more min (setting: {1})",
    parseError: "Could not read the usage from the /usage output",
    watchError: "Cannot watch the conversation logs: {0}",
  },
  ja: {
    title: "**Claude の使用率**",
    fiveHour: "5時間枠：{0}（リセット：{1}）",
    sevenDay: "週：{0}（リセット：{1}）",
    fetched: "取得：{0}",
    justNow: "1分以内",
    minutesAgo: "{0}分前",
    nextFetch: "次に取得できるまで：約{0}分",
    lastError: "前回のエラー：{0}",
    clickToFetch: "クリックで取得します",
    tooSoon: "前回の取得から間もないため、あと約{0}分は取得しません（設定：{1}）",
    parseError: "/usage の出力から使用率を読み取れませんでした",
    watchError: "会話ログを監視できません：{0}",
  },
};

let item;
let statePath; // Fetched result and last run time, shared by all VS Code windows
let running = false;
let activitySinceRun = false; // Whether Claude Code was active after the last run
let quietTimer;
let cooldownTimer;

function config() {
  return vscode.workspace.getConfiguration(SECTION);
}

function minIntervalMs() {
  return Math.max(1, config().get("minIntervalMinutes", 10)) * 60 * 1000;
}

// "auto" follows the VS Code display language: Japanese for "ja", English otherwise
function language() {
  const setting = config().get("language", "auto");
  if (setting === "en" || setting === "ja") return setting;
  return vscode.env.language.startsWith("ja") ? "ja" : "en";
}

function t(key, ...args) {
  const text = MESSAGES[language()][key] ?? MESSAGES.en[key];
  return text.replace(/\{(\d+)\}/g, (_, i) => String(args[Number(i)]));
}

function readState() {
  try {
    return JSON.parse(fs.readFileSync(statePath, "utf8"));
  } catch {
    return {};
  }
}

function writeState(patch) {
  const state = { ...readState(), ...patch };
  fs.mkdirSync(path.dirname(statePath), { recursive: true });
  fs.writeFileSync(statePath, JSON.stringify(state, null, 2));
  return state;
}

function msUntilAllowed() {
  return (readState().lastRunAt ?? 0) + minIntervalMs() - Date.now();
}

function runUsage() {
  const claude = config().get("claudePath", "claude");
  const command = `"${claude}" -p "/usage" --output-format json --no-session-persistence`;
  const options = { cwd: os.tmpdir(), timeout: 60 * 1000, windowsHide: true };
  return new Promise((resolve, reject) => {
    cp.exec(command, options, (err, stdout) => {
      if (err) return reject(err);
      try {
        resolve(JSON.parse(stdout).result);
      } catch (e) {
        reject(e);
      }
    });
  });
}

function parse(text) {
  const usage = {};
  for (const [key, pattern] of Object.entries(PATTERNS)) {
    const m = String(text).match(pattern);
    if (m) usage[key] = { percent: Number(m[1]), resets: m[2].trim() };
  }
  return usage;
}

async function fetchUsage() {
  if (running) return;
  const wait = msUntilAllowed();
  if (wait > 0) {
    // Too soon: only schedule a fetch for when the interval has passed
    clearTimeout(cooldownTimer);
    cooldownTimer = setTimeout(() => activitySinceRun && fetchUsage(), wait + 1000);
    return;
  }

  running = true;
  activitySinceRun = false;
  // Record the run time before running, so failures are not retried right away
  writeState({ lastRunAt: Date.now() });
  render();
  try {
    const usage = parse(await runUsage());
    if (usage.fiveHour || usage.sevenDay) {
      writeState({ usage, fetchedAt: Date.now(), error: null });
    } else {
      writeState({ error: { key: "parseError" } });
    }
  } catch (e) {
    writeState({ error: { detail: String(e.message ?? e) } });
  } finally {
    running = false;
    render();
  }
}

function onClaudeActivity(filename) {
  if (!filename || !String(filename).endsWith(".jsonl")) return;
  activitySinceRun = true;
  clearTimeout(quietTimer);
  quietTimer = setTimeout(fetchUsage, QUIET_MS);
}

function minutesAgo(ms) {
  const min = Math.floor((Date.now() - ms) / 60000);
  return min < 1 ? t("justNow") : t("minutesAgo", min);
}

function errorText(error) {
  if (!error) return null;
  if (typeof error === "string") return error; // state.json written by an older version
  return error.key ? t(error.key, error.detail) : error.detail;
}

function render() {
  const state = readState();
  const u = state.usage;
  const pct = (x) => (x ? `${x.percent}%` : "-");

  if (running) {
    item.text = "$(sync~spin) Claude";
  } else if (u) {
    item.text = `$(pulse) 5h ${pct(u.fiveHour)} · 7d ${pct(u.sevenDay)}`;
  } else {
    item.text = "$(pulse) Claude -";
  }

  const max = Math.max(u?.fiveHour?.percent ?? 0, u?.sevenDay?.percent ?? 0);
  item.backgroundColor =
    max >= config().get("warnPercent", 80)
      ? new vscode.ThemeColor("statusBarItem.warningBackground")
      : undefined;

  const lines = [t("title"), ""];
  if (u) {
    lines.push(`- ${t("fiveHour", pct(u.fiveHour), u.fiveHour?.resets ?? "-")}`);
    lines.push(`- ${t("sevenDay", pct(u.sevenDay), u.sevenDay?.resets ?? "-")}`);
    lines.push("", t("fetched", minutesAgo(state.fetchedAt)));
  }
  const wait = msUntilAllowed();
  if (wait > 0) lines.push("", t("nextFetch", Math.ceil(wait / 60000)));
  const error = errorText(state.error);
  if (error) lines.push("", t("lastError", error));
  lines.push("", t("clickToFetch"));
  item.tooltip = new vscode.MarkdownString(lines.join("\n"));
}

function activate(context) {
  statePath = path.join(context.globalStorageUri.fsPath, "state.json");

  item = vscode.window.createStatusBarItem(vscode.StatusBarAlignment.Right, 100);
  item.command = "claudeUsageStatus.refresh";
  item.show();
  context.subscriptions.push(item);

  context.subscriptions.push(
    vscode.commands.registerCommand("claudeUsageStatus.refresh", () => {
      const wait = msUntilAllowed();
      if (wait > 0) {
        vscode.window.showInformationMessage(
          t("tooSoon", Math.ceil(wait / 60000), `${SECTION}.minIntervalMinutes`)
        );
        return;
      }
      activitySinceRun = true;
      fetchUsage();
    }),
    vscode.workspace.onDidChangeConfiguration((e) => {
      if (e.affectsConfiguration(SECTION)) render();
    })
  );

  // Watch the Claude Code conversation logs (written by both the CLI and the VS Code extension)
  const projectsDir = path.join(os.homedir(), ".claude", "projects");
  try {
    const watcher = fs.watch(projectsDir, { recursive: true }, (_event, filename) =>
      onClaudeActivity(filename)
    );
    context.subscriptions.push({ dispose: () => watcher.close() });
  } catch (e) {
    writeState({ error: { key: "watchError", detail: e.message } });
  }

  // Reflect results fetched by other windows
  fs.watchFile(statePath, { interval: 5000 }, () => render());
  context.subscriptions.push({ dispose: () => fs.unwatchFile(statePath) });

  // Refresh the "N min ago" text
  const ticker = setInterval(render, 60 * 1000);
  context.subscriptions.push({ dispose: () => clearInterval(ticker) });

  render();
  activitySinceRun = true;
  fetchUsage(); // Fetch once on startup (or just schedule it if it is too soon)
}

function deactivate() {
  clearTimeout(quietTimer);
  clearTimeout(cooldownTimer);
}

module.exports = { activate, deactivate };
