// Claude Code の使用率（5時間枠・週）をステータスバーに表示する拡張機能。
//
// 1. ~/.claude/projects/ の会話ログが更新されたら「Claude が動いた」とみなす
// 2. 動きが止まってから少し待ち、claude -p /usage を実行する（トークンは消費しない）
// 3. 前回の実行から minIntervalMinutes 分が経っていなければ実行しない
const vscode = require("vscode");
const cp = require("child_process");
const fs = require("fs");
const os = require("os");
const path = require("path");

const SECTION = "claudeUsageStatus";
const QUIET_MS = 15 * 1000; // 会話ログの書き込みが止まってから取得するまでの待ち時間
const PATTERNS = {
  fiveHour: /Current session: (\d+)% used · resets (.+)/,
  sevenDay: /Current week \(all models\): (\d+)% used · resets (.+)/,
};

let item;
let statePath; // 取得結果と最後に実行した時刻。VS Code のウィンドウが複数あっても共有される
let running = false;
let activitySinceRun = false; // 前回の実行のあとに Claude が動いたか
let quietTimer;
let cooldownTimer;

function config() {
  return vscode.workspace.getConfiguration(SECTION);
}

function minIntervalMs() {
  return Math.max(1, config().get("minIntervalMinutes", 10)) * 60 * 1000;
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
    // 間隔が空いていないときは、空いた時点で取得するように予約だけする
    clearTimeout(cooldownTimer);
    cooldownTimer = setTimeout(() => activitySinceRun && fetchUsage(), wait + 1000);
    return;
  }

  running = true;
  activitySinceRun = false;
  // 失敗したときも連続で実行しないように、実行する前に時刻を記録する
  writeState({ lastRunAt: Date.now() });
  render();
  try {
    const usage = parse(await runUsage());
    if (usage.fiveHour || usage.sevenDay) {
      writeState({ usage, fetchedAt: Date.now(), error: null });
    } else {
      writeState({ error: "/usage の出力から使用率を読み取れませんでした" });
    }
  } catch (e) {
    writeState({ error: String(e.message ?? e) });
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
  return min < 1 ? "1分以内" : `${min}分前`;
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

  const lines = ["**Claude の使用率**", ""];
  if (u) {
    lines.push(`- 5時間枠：${pct(u.fiveHour)}（リセット：${u.fiveHour?.resets ?? "-"}）`);
    lines.push(`- 週：${pct(u.sevenDay)}（リセット：${u.sevenDay?.resets ?? "-"}）`);
    lines.push("", `取得：${minutesAgo(state.fetchedAt)}`);
  }
  const wait = msUntilAllowed();
  if (wait > 0) lines.push("", `次に取得できるまで：約${Math.ceil(wait / 60000)}分`);
  if (state.error) lines.push("", `前回のエラー：${state.error}`);
  lines.push("", "クリックで取得します");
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
          `前回の取得から間もないため、あと約${Math.ceil(wait / 60000)}分は取得しません（設定：${SECTION}.minIntervalMinutes）`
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

  // Claude Code の会話ログを監視する（CLI でも拡張機能でも書き込まれる）
  const projectsDir = path.join(os.homedir(), ".claude", "projects");
  try {
    const watcher = fs.watch(projectsDir, { recursive: true }, (_event, filename) =>
      onClaudeActivity(filename)
    );
    context.subscriptions.push({ dispose: () => watcher.close() });
  } catch (e) {
    writeState({ error: `会話ログを監視できません：${e.message}` });
  }

  // 別のウィンドウが取得した結果も反映する
  fs.watchFile(statePath, { interval: 5000 }, () => render());
  context.subscriptions.push({ dispose: () => fs.unwatchFile(statePath) });

  // 「○分前」の表示を更新する
  const ticker = setInterval(render, 60 * 1000);
  context.subscriptions.push({ dispose: () => clearInterval(ticker) });

  render();
  activitySinceRun = true;
  fetchUsage(); // 起動時に1回（間隔が空いていなければ予約だけ）
}

function deactivate() {
  clearTimeout(quietTimer);
  clearTimeout(cooldownTimer);
}

module.exports = { activate, deactivate };
