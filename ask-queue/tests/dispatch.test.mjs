import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { addCandidate, createStore, updateItem } from "../scripts/aq.mjs";
import { execJob, sessionName, settingsFile, tick, trustJobsFolder, trustSkillFolder, snapshotRepo } from "../scripts/dispatch.mjs";
import { decide, makeContext } from "../scripts/guard.mjs";
import { fakeBgClaude } from "./helpers.mjs";

const AQ = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "scripts", "aq.mjs");
process.env.ASK_QUEUE_POLL_MS = "50";

function setup(count = 1, job = {}) {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), "aq-dispatch-"));
  const store = createStore(home);
  store.init();
  const config = store.config();
  config.slack = { userId: "U1", selfDmId: "D1" };
  config.report = { off: true }; // real clock: no weekly report card on Fridays
  fs.writeFileSync(store.paths.config, JSON.stringify(config));
  for (let n = 1; n <= count; n += 1) {
    addCandidate(store, { title: `Job ${n}`, source: { kind: "manual" }, fingerprints: [`m:${n}`] });
    updateItem(store, `AQ-${n}`, { status: "scoping", patch: { card: { channelId: "D1", ts: `${n}.5` }, job: { brief: "Write a.txt", ...job } } });
    updateItem(store, `AQ-${n}`, { status: "ready" });
  }
  return { home, store };
}

// A stand-in for `claude`: logs its args, then behaves as FAKE_MODE says.
function fakeClaude(home, mode) {
  const file = path.join(home, `fake-claude-${mode}.mjs`);
  fs.writeFileSync(
    file,
    `#!/usr/bin/env node
import fs from "node:fs";
import { execFileSync } from "node:child_process";
fs.appendFileSync(${JSON.stringify(path.join(home, "calls.jsonl"))}, JSON.stringify({ args: process.argv.slice(2), cwd: process.cwd() }) + "\\n");
const id = process.env.ASK_QUEUE_JOB;
if (${JSON.stringify(mode)} === "report") execFileSync("node", [${JSON.stringify(AQ)}, "update", id, "--status", "review"]);
if (${JSON.stringify(mode)} === "fail") process.exit(3);
if (${JSON.stringify(mode)} === "report-hang") {
  execFileSync("node", [${JSON.stringify(AQ)}, "update", id, "--status", "review"]);
  setInterval(() => {}, 1000);
}
if (${JSON.stringify(mode)} === "hang") setInterval(() => {}, 1000);
`,
  );
  fs.chmodSync(file, 0o755);
  return fakeBgClaude(home, file);
}

const calls = (home) =>
  fs.readFileSync(path.join(home, "calls.jsonl"), "utf8").trim().split("\n").map((line) => JSON.parse(line));

test("tick starts at most workers.max and queues the rest, in order", () => {
  const { home, store } = setup(7);
  const spawned = [];
  const result = tick({ home, spawnSupervisor: (_h, id) => spawned.push(id), alive: () => true });
  assert.deepEqual(result.started, ["AQ-1", "AQ-2", "AQ-3", "AQ-4", "AQ-5"]);
  assert.deepEqual(result.waiting, ["AQ-6", "AQ-7"]);
  assert.deepEqual(spawned, result.started);
  const job = store.getItem("AQ-1").job;
  assert.equal(store.getItem("AQ-1").status, "working");
  assert.match(job.sessionId, /^[0-9a-f-]{36}$/);
  assert.ok(fs.readFileSync(path.join(job.dir, "brief.md"), "utf8").includes("Write a.txt"));
  assert.ok(fs.existsSync(job.workDir));
  assert.deepEqual(JSON.parse(fs.readFileSync(settingsFile(home, "AQ-1"), "utf8")), { env: { ASK_QUEUE_HOME: home, ASK_QUEUE_ITEM: "AQ-1" } });
  assert.ok(!fs.existsSync(path.join(job.dir, "settings.json")), "guard settings stay out of the writable job folder");
});

test("daily cap leaves work queued with one notice", () => {
  const { home, store } = setup(2);
  fs.writeFileSync(path.join(home, "workers.json"), JSON.stringify({ day: new Date().toISOString().slice(0, 10), runs: 100 }));
  const result = tick({ home, spawnSupervisor: () => {}, alive: () => true });
  assert.deepEqual(result.started, []);
  assert.match(store.getItem("AQ-1").job.notice, /limit/);
  assert.equal(store.getItem("AQ-1").status, "ready");
});

test("a dead worker is restarted once by itself, then moved to review with a notice", () => {
  const { home, store } = setup(1);
  tick({ home, spawnSupervisor: () => {}, alive: () => true });
  updateItem(store, "AQ-1", { patch: { job: { pid: 999999 } }, internal: true });
  let result = tick({ home, spawnSupervisor: () => {}, alive: () => false });
  assert.deepEqual(result.reaped, ["AQ-1"]);
  assert.deepEqual(result.started, ["AQ-1"], "the first loss restarts the session with no word from the user");
  assert.equal(store.getItem("AQ-1").job.notice ?? null, null);
  assert.match(store.getItem("AQ-1").job.nudge, /automatic/);
  updateItem(store, "AQ-1", { patch: { job: { pid: 999999 } }, internal: true });
  result = tick({ home, spawnSupervisor: () => {}, alive: () => false });
  assert.deepEqual(result.started, []);
  assert.equal(store.getItem("AQ-1").status, "review");
  assert.match(store.getItem("AQ-1").job.notice, /stopped unexpectedly/);
});

test("tick never starts a second supervisor while the card's last one is alive", () => {
  const { home, store } = setup(1);
  const spawned = [];
  const spawnSupervisor = (_h, id) => spawned.push(id);
  tick({ home, spawnSupervisor, alive: () => true });
  // The session set its status before its turn ended (its supervisor still watches it), and the user replied.
  updateItem(store, "AQ-1", { patch: { job: { pid: 4242 } }, internal: true });
  updateItem(store, "AQ-1", { status: "review", internal: true });
  updateItem(store, "AQ-1", { status: "ready", internal: true });
  let result = tick({ home, spawnSupervisor, alive: () => true });
  assert.deepEqual(result.started, []);
  assert.deepEqual(result.waiting, ["AQ-1"]);
  assert.equal(store.getItem("AQ-1").status, "ready");
  assert.deepEqual(spawned, ["AQ-1"], "one supervisor only");
  result = tick({ home, spawnSupervisor, alive: () => false });
  assert.deepEqual(result.started, ["AQ-1"], "it starts once the old supervisor is gone");
});

test("tick stops waiting behind a supervisor that is alive but stuck", () => {
  const { home, store } = setup(1);
  tick({ home, spawnSupervisor: () => {}, alive: () => true });
  updateItem(store, "AQ-1", { patch: { job: { pid: 4242 } }, internal: true });
  updateItem(store, "AQ-1", { status: "review", internal: true });
  updateItem(store, "AQ-1", { status: "ready", internal: true });
  const soon = () => new Date(Date.now() + 3 * 60_000);
  assert.deepEqual(tick({ home, spawnSupervisor: () => {}, alive: () => true, clock: soon }).waiting, ["AQ-1"]);
  const later = () => new Date(Date.now() + 10 * 60_000);
  const result = tick({ home, spawnSupervisor: () => {}, alive: () => true, clock: later });
  assert.deepEqual(result.started, ["AQ-1"], "the reply is never stuck for good");
});

test("repo work gets a git worktree on a new local branch", () => {
  const repo = fs.mkdtempSync(path.join(os.tmpdir(), "aq-repo-"));
  const git = (...args) => execFileSync("git", ["-C", repo, ...args], { stdio: "pipe" });
  git("init", "-q");
  fs.writeFileSync(path.join(repo, "x.txt"), "x");
  git("add", ".");
  git("-c", "user.email=t@t", "-c", "user.name=t", "commit", "-qm", "init");
  const { home, store } = setup(1, { repo });
  tick({ home, spawnSupervisor: () => {}, alive: () => true });
  const job = store.getItem("AQ-1").job;
  assert.match(job.branch, /^aq\/AQ-1-job-1$/);
  assert.equal(job.repoDir, path.join(job.workDir, "repo"));
  assert.ok(fs.existsSync(path.join(job.repoDir, "x.txt")));
});

test("a worktree starts from an aq-backup snapshot of uncommitted and new files, never secrets", () => {
  const repo = fs.mkdtempSync(path.join(os.tmpdir(), "aq-repo-"));
  const git = (...args) => execFileSync("git", ["-C", repo, ...args], { encoding: "utf8", stdio: "pipe" }).trim();
  git("init", "-q", "-b", "main");
  fs.writeFileSync(path.join(repo, "x.txt"), "x");
  git("add", ".");
  git("-c", "user.email=t@t", "-c", "user.name=t", "commit", "-qm", "init");
  const head = git("rev-parse", "HEAD");
  fs.writeFileSync(path.join(repo, "x.txt"), "changed");
  fs.writeFileSync(path.join(repo, "new.txt"), "new");
  fs.writeFileSync(path.join(repo, ".env"), "SECRET=1");
  fs.writeFileSync(path.join(repo, "credentials.json"), "{}");

  const first = snapshotRepo(repo, "AQ-1");
  assert.equal(first.pushed, false, "no origin: logged, not fatal");
  assert.equal(git("rev-parse", "aq-backup"), first.sha);
  assert.equal(git("rev-parse", `${first.sha}^`), head);
  assert.equal(git("show", `${first.sha}:x.txt`), "changed");
  assert.equal(git("show", `${first.sha}:new.txt`), "new");
  assert.throws(() => git("show", `${first.sha}:.env`));
  assert.throws(() => git("show", `${first.sha}:credentials.json`));
  assert.equal(git("rev-parse", "HEAD"), head, "main untouched");
  assert.equal(git("status", "--porcelain"), "M x.txt\n?? .env\n?? credentials.json\n?? new.txt", "index and files untouched");

  assert.equal(snapshotRepo(repo, "AQ-2").sha, first.sha, "nothing changed: no new commit");
  fs.writeFileSync(path.join(repo, "new.txt"), "newer");
  const second = snapshotRepo(repo, "AQ-3");
  assert.equal(git("rev-parse", `${second.sha}^`), first.sha, "one rolling branch: each snapshot on top of the last");

  const { home, store } = setup(1);
  const config = store.config();
  config.repoEdit = { roots: [repo] };
  fs.writeFileSync(store.paths.config, JSON.stringify(config));
  tick({ home, spawnSupervisor: () => {}, alive: () => true });
  const job = store.getItem("AQ-1").job;
  assert.equal(job.base, second.sha, "every card gets a worktree from the latest snapshot");
  assert.equal(fs.readFileSync(path.join(job.repoDir, "new.txt"), "utf8"), "newer");
});

test("exec: a session saved under the old dontAsk guard restarts with bypassPermissions, keeping its history", async () => {
  const { home, store } = setup(1);
  process.env.ASK_QUEUE_HOME = home;
  const claudeBin = fakeClaude(home, "report");
  tick({ home, spawnSupervisor: () => {}, alive: () => true });
  await execJob("AQ-1", { home, claudeBin });
  updateItem(store, "AQ-1", { patch: { job: { bgMode: null, followUp: "go on" } }, internal: true });
  updateItem(store, "AQ-1", { status: "ready" });
  tick({ home, spawnSupervisor: () => {}, alive: () => true });
  await execJob("AQ-1", { home, claudeBin });
  const [, second] = calls(home);
  assert.equal(second.args[second.args.indexOf("--permission-mode") + 1], "bypassPermissions", "restarted with the new options");
  assert.ok(second.args.includes("--resume"), "history carries over");
  assert.equal(store.getItem("AQ-1").job.bgMode, "bypassPermissions");
});

test("a bad repo sends the item back to scoping with a notice", () => {
  const { home, store } = setup(1, { repo: "/nonexistent/repo" });
  const result = tick({ home, spawnSupervisor: () => {}, alive: () => true });
  assert.deepEqual(result.failed, ["AQ-1"]);
  assert.equal(store.getItem("AQ-1").status, "scoping");
  assert.match(store.getItem("AQ-1").job.notice, /Couldn't start/);
});

test("exec: first run uses --session-id, a follow-up resumes the same session", async () => {
  const { home, store } = setup(1);
  process.env.ASK_QUEUE_HOME = home;
  const claudeBin = fakeClaude(home, "report");
  tick({ home, spawnSupervisor: () => {}, alive: () => true });
  await execJob("AQ-1", { home, claudeBin });
  const sessionId = store.getItem("AQ-1").job.sessionId;
  assert.equal(store.getItem("AQ-1").status, "review");
  assert.equal(store.getItem("AQ-1").job.pid, null);

  updateItem(store, "AQ-1", { patch: { job: { followUp: "make it shorter" } } });
  updateItem(store, "AQ-1", { status: "ready" });
  tick({ home, spawnSupervisor: () => {}, alive: () => true });
  await execJob("AQ-1", { home, claudeBin });
  const [first, second] = calls(home);
  assert.ok(first.args.includes("--bg") && !first.args.includes("--resume"));
  assert.equal(first.args[first.args.indexOf("--name") + 1], "AQ-1 Job 1");
  assert.equal(first.args[first.args.indexOf("--permission-mode") + 1], "bypassPermissions");
  assert.deepEqual(second.args.slice(0, 3), ["--bg", "--resume", sessionId], "same session, saved options");
  assert.match(second.args.at(-1), /make it shorter/);
  assert.equal(first.args.at(-2), "--", "the prompt can't be read as a flag value");
  assert.equal(fs.realpathSync(first.cwd), fs.realpathSync(store.getItem("AQ-1").job.workDir));
  assert.equal(store.getItem("AQ-1").job.followUp, null);
});

test("exec: a run that ends without a status is asked once to finish, then goes to review with a notice", async () => {
  const { home, store } = setup(1);
  const claudeBin = fakeClaude(home, "fail");
  tick({ home, spawnSupervisor: () => {}, alive: () => true });
  await execJob("AQ-1", { home, claudeBin });
  let item = store.getItem("AQ-1");
  assert.equal(item.status, "ready", "queued again by itself");
  assert.equal(item.job.notice ?? null, null, "no notice for the user yet");
  assert.match(item.job.nudge, /without setting/);
  tick({ home, spawnSupervisor: () => {}, alive: () => false });
  await execJob("AQ-1", { home, claudeBin });
  item = store.getItem("AQ-1");
  assert.equal(item.status, "review");
  assert.match(item.job.notice, /twice without saving a result/);
  assert.equal(item.job.autoRetries, 0, "the next reply gets a fresh retry");
  const prompt = calls(home).at(-1).args.at(-1);
  assert.match(prompt, /automatic nudge, not a reply from the user/, "the retry prompt says nobody replied");
  assert.match(prompt, /never a yes/);
});

test("exec: a session that fails to start is retried once by itself, then reported", async () => {
  const { home, store } = setup(1);
  const claudeBin = path.join(home, "broken-claude.sh");
  fs.writeFileSync(claudeBin, "#!/usr/bin/env bash\necho boom >&2\nexit 1\n");
  fs.chmodSync(claudeBin, 0o755);
  tick({ home, spawnSupervisor: () => {}, alive: () => true });
  await execJob("AQ-1", { home, claudeBin });
  let item = store.getItem("AQ-1");
  assert.equal(item.status, "ready");
  assert.equal(item.job.notice ?? null, null);
  assert.equal(item.job.autoRetries, 1);
  tick({ home, spawnSupervisor: () => {}, alive: () => false });
  await execJob("AQ-1", { home, claudeBin });
  item = store.getItem("AQ-1");
  assert.equal(item.status, "review");
  assert.match(item.job.notice, /failed twice/);
});

test("exec: a good run clears the retry count", async () => {
  const { home, store } = setup(1);
  tick({ home, spawnSupervisor: () => {}, alive: () => true });
  await execJob("AQ-1", { home, claudeBin: fakeClaude(home, "fail") });
  assert.equal(store.getItem("AQ-1").job.autoRetries, 1);
  tick({ home, spawnSupervisor: () => {}, alive: () => false });
  await execJob("AQ-1", { home, claudeBin: fakeClaude(home, "report") });
  const item = store.getItem("AQ-1");
  assert.equal(item.status, "review");
  assert.equal(item.job.autoRetries, 0);
  assert.equal(item.job.notice ?? null, null);
});

const bgEntries = (home) =>
  fs.readdirSync(path.join(home, "fake-bg")).map((f) => JSON.parse(fs.readFileSync(path.join(home, "fake-bg", f), "utf8")));

test("exec: a supervisor whose run was taken over writes nothing and stops nothing", async () => {
  const { home, store } = setup(1);
  const claudeBin = fakeClaude(home, "hang");
  tick({ home, spawnSupervisor: () => {}, alive: () => true });
  const done = execJob("AQ-1", { home, claudeBin });
  // Another run now owns the card (a later run number), as when two supervisors overlapped.
  setTimeout(() => updateItem(store, "AQ-1", { patch: { job: { runs: 2 } }, internal: true }), 400);
  await done;
  const item = store.getItem("AQ-1");
  assert.equal(item.status, "working", "the other run's status is untouched");
  assert.equal(item.job.notice ?? null, null, "no failure notice");
  const [entry] = bgEntries(home);
  assert.ok(entry.pid, "the session it no longer owns is left running");
  execFileSync(claudeBin, ["stop", entry.id]);
  assert.match(fs.readFileSync(path.join(item.job.dir, "log.txt"), "utf8"), /another run took over/);
});

test("exec: a reply that waits behind a session that already reported takes over after a short wait", async () => {
  const { home, store } = setup(1);
  process.env.ASK_QUEUE_HANDOVER_MS = "200";
  const claudeBin = fakeClaude(home, "report-hang");
  tick({ home, spawnSupervisor: () => {}, alive: () => true });
  const done = execJob("AQ-1", { home, claudeBin });
  // The session set review but its turn goes on; then the user replies.
  const reply = setInterval(() => {
    if (store.getItem("AQ-1").status !== "review") return;
    clearInterval(reply);
    updateItem(store, "AQ-1", { patch: { job: { followUp: "[9.1] go with B" } }, status: "ready", internal: true });
  }, 50);
  await done;
  delete process.env.ASK_QUEUE_HANDOVER_MS;
  const item = store.getItem("AQ-1");
  assert.equal(item.status, "ready", "the reply stays queued");
  assert.equal(item.job.followUp, "[9.1] go with B");
  assert.equal(item.job.pid, null, "the old supervisor let go");
  assert.equal(item.job.notice ?? null, null);
  assert.equal(bgEntries(home)[0].pid, null, "the old turn was stopped so the reply can resume the session");
  const result = tick({ home, spawnSupervisor: () => {}, alive: () => false });
  assert.deepEqual(result.started, ["AQ-1"]);
});

test("exec: stop kills the worker", async () => {
  const { home, store } = setup(1);
  tick({ home, spawnSupervisor: () => {}, alive: () => true });
  const done = execJob("AQ-1", { home, claudeBin: fakeClaude(home, "hang") });
  setTimeout(() => updateItem(store, "AQ-1", { patch: { job: { stopRequested: "now" } }, internal: true }), 300);
  await done;
  assert.equal(store.getItem("AQ-1").status, "review");
  assert.match(store.getItem("AQ-1").job.notice, /^Stopped/);
  assert.equal(store.getItem("AQ-1").job.stopRequested, null);
});

test("worker guard: job folder only, own thread only, no push or network", () => {
  const { home, store } = setup(1);
  tick({ home, spawnSupervisor: () => {}, alive: () => true });
  const ctx = makeContext(home, "AQ-1");
  const work = store.getItem("AQ-1").job.workDir;
  const call = (tool_name, tool_input, cwd = work) => decide({ tool_name, tool_input, cwd }, ctx).decision;

  assert.equal(call("Write", { file_path: path.join(work, "a.txt") }), "allow");
  assert.equal(call("Write", { file_path: path.join(home, "memory", "people.md") }), "allow");
  assert.equal(call("Write", { file_path: path.join(home, "memory", "notes.json") }), "deny");
  assert.equal(call("Write", { file_path: path.join(home, "items", "AQ-1.json") }), "deny");
  assert.equal(call("Write", { file_path: settingsFile(home, "AQ-1") }), "deny");
  assert.equal(call("Read", { file_path: path.join(home, "memory", "people.md") }), "allow");
  assert.equal(call("Read", { file_path: path.join(home, "items", "AQ-1.json") }), "deny");
  assert.equal(call("Bash", { command: "python3 analysis.py | head -5" }), "allow");
  assert.equal(call("Bash", { command: `node ${AQ} update AQ-1 --status review` }), "allow");
  assert.equal(call("Bash", { command: "git add . && git commit -m wip" }), "allow");
  assert.equal(call("Bash", { command: "git push origin HEAD" }), "deny");
  assert.equal(call("Bash", { command: "curl https://example.com" }), "deny");
  assert.equal(call("Bash", { command: "cat ~/.config/ask-queue/slack-token" }), "deny");
  assert.equal(call("Bash", { command: "cat /etc/passwd" }), "deny");
  assert.equal(call("Bash", { command: "cat ../../items/AQ-1.json" }), "deny");
  assert.equal(call("Bash", { command: "ls" }, home), "deny");
  assert.equal(call("WebFetch", { url: "https://x" }), "deny");
  assert.equal(call("Agent", { prompt: "x" }), "deny");

  const send = "mcp__claude_ai_Slack__slack_send_message";
  assert.equal(call(send, { channel_id: "D1", thread_ts: "1.5", message: "🤖 AQ-1 done" }), "allow");
  assert.equal(call(send, { channel_id: "D1", message: "🤖 top level" }), "deny");
  assert.equal(call(send, { channel_id: "C9", thread_ts: "1.5", message: "hi" }), "deny");
  assert.equal(call("mcp__claude_ai_Slack__slack_send_message_draft", { channel_id: "C9" }), "allow");
  assert.equal(call("mcp__claude_ai_Gmail__send_message", {}), "deny");
  const react = "mcp__claude_ai_Slack__slack_add_reaction";
  assert.equal(call(react, { channel_id: "D1", message_ts: "9.1", emoji: "eyes" }), "allow");
  assert.equal(call(react, { channel_id: "C9", message_ts: "9.1", emoji: "eyes" }), "deny");
});

test("sessionName: card id and the first whole words of the title, at most 30 chars", () => {
  assert.equal(sessionName({ id: "AQ-7", title: "David:  tip to\nfilter" }), "AQ-7 David: tip to filter");
  assert.equal(sessionName({ id: "AQ-12", title: "Sam: present your payments findings?" }), "AQ-12 Sam: present");
  assert.equal(sessionName({ id: "AQ-9", title: "Lee: " + "x".repeat(40) }), "AQ-9 Lee");
  assert.equal(sessionName({ id: "AQ-8", title: "x".repeat(100) }), "AQ-8");
  assert.ok(sessionName({ id: "AQ-8", title: "word ".repeat(40) }).length <= 30);
});

test("trustJobsFolder: trusts jobs/ once, and not at all under a trusted parent", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "aq-trust-"));
  const file = path.join(dir, ".claude.json");
  fs.writeFileSync(file, JSON.stringify({ keep: 1, projects: { "/elsewhere": { hasTrustDialogAccepted: true } } }));
  assert.equal(trustJobsFolder("/data/aq", file), true);
  assert.equal(trustJobsFolder("/data/aq", file), false);
  const saved = JSON.parse(fs.readFileSync(file, "utf8"));
  assert.equal(saved.keep, 1);
  assert.equal(saved.projects["/data/aq/jobs"].hasTrustDialogAccepted, true);
  assert.equal(trustJobsFolder("/elsewhere/aq", file), false, "a trusted parent covers it");
  const other = path.join(dir, "other.json");
  fs.writeFileSync(other, "{}");
  assert.equal(trustJobsFolder("/data/aq", [file, other]), true, "every config file gets it");
  assert.equal(JSON.parse(fs.readFileSync(other, "utf8")).projects["/data/aq/jobs"].hasTrustDialogAccepted, true);
});

test("trustSkillFolder: the --add-dir skill folder is trusted in every config file", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "aq-trust-"));
  const file = path.join(dir, ".claude.json");
  const other = path.join(dir, "other.json");
  fs.writeFileSync(file, JSON.stringify({ keep: 1, projects: { "/data/aq/jobs": { hasTrustDialogAccepted: true } } }));
  fs.writeFileSync(other, "{}");
  assert.equal(trustSkillFolder("/home/u/.claude/skills/ask-queue", [file, other]), true);
  for (const each of [file, other]) {
    assert.equal(JSON.parse(fs.readFileSync(each, "utf8")).projects["/home/u/.claude/skills/ask-queue"].hasTrustDialogAccepted, true);
  }
  assert.equal(JSON.parse(fs.readFileSync(file, "utf8")).keep, 1);
  assert.equal(trustSkillFolder("/home/u/.claude/skills/ask-queue", [file, other]), false, "already trusted: no rewrite");
});
