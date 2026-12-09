import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { test } from "node:test";
import { queueReport, routeToCard } from "../scripts/aq.mjs";
import { checkJobCard, execJob, postJobCard, runLimits, sessionPermissions, tick, timeLimitLine, workerPrompt } from "../scripts/dispatch.mjs";
import { fakeBgClaude, makeHome } from "./helpers.mjs";

process.env.ASK_QUEUE_POLL_MS = "50";

const fakePost = (log = []) => async (text) => {
  log.push(text);
  return { channel: "DBOT", ts: `900.00010${log.length}` };
};

const card = (extra = {}) => ({
  title: "Weekly check 2026-11-30",
  key: "weekly-check:2026-11-30",
  from: "weekly check job",
  text: "🔎 **Weekly check · 2 things need you**",
  brief: "Read the report, then post one line per finding in the thread.",
  ...extra,
});

test("checkJobCard: required fields, defaults and limits", () => {
  const c = checkJobCard(card());
  assert.equal(c.start, "now", "a brief starts the session at once by default");
  assert.match(c.text, /^🤖 /, "the bot marker is added");
  assert.equal(checkJobCard(card({ brief: undefined })).start, "on-reply");
  assert.throws(() => checkJobCard(card({ title: "" })), /title/);
  assert.throws(() => checkJobCard(card({ key: "has space" })), /key/);
  assert.throws(() => checkJobCard(card({ brief: undefined, start: "now" })), /needs a brief/);
  assert.throws(() => checkJobCard(card({ repo: "relative/path" })), /absolute/);
  assert.throws(() => checkJobCard(card({ model: "gpt" })), /model/);
  assert.throws(() => checkJobCard(card({ timeLimitMin: 0 })), /timeLimitMin/);
  assert.throws(() => checkJobCard(card({ tools: ["Read,Write"] })), /tools/);
  assert.throws(() => checkJobCard(card({ text: "x".repeat(11_001) })), /text/);
});

test("postJobCard: posts the text as written, records the card and queues the session", async () => {
  const { home, store } = makeHome();
  const posts = [];
  const r = await postJobCard({ home, spec: card({ model: "sonnet", timeLimitMin: 30 }), post: fakePost(posts) });
  assert.equal(r.action, "created");
  assert.deepEqual(posts, ["🤖 🔎 **Weekly check · 2 things need you**"]);
  const item = store.getItem(r.id);
  assert.equal(item.status, "ready");
  assert.equal(item.source.kind, "job");
  assert.equal(item.askType, "weekly-check");
  assert.deepEqual(item.card, { channelId: "DBOT", ts: "900.000101", lastSeenTs: "900.000101" });
  assert.equal(item.job.model, "sonnet");
  assert.equal(item.job.timeLimitMin, 30);
  assert.match(item.job.brief, /exactly what the user saw[\s\S]*Weekly check · 2 things need you[\s\S]*post one line per finding/);
});

test("postJobCard: one card per key, and a failed post records nothing", async () => {
  const { home, store } = makeHome();
  const posts = [];
  const first = await postJobCard({ home, spec: card(), post: fakePost(posts) });
  const again = await postJobCard({ home, spec: card(), post: fakePost(posts) });
  assert.deepEqual(again, { action: "duplicate", id: first.id });
  assert.equal(posts.length, 1, "a rerun posts nothing");
  await assert.rejects(postJobCard({ home, spec: card({ key: "weekly-check:2026-12-07" }), post: async () => ({}) }), /no message ts/);
  assert.equal(store.allItems().length, 1);
});

test("on-reply: the card rests until the user replies, then its session is queued", async () => {
  const { home, store } = makeHome();
  const { id } = await postJobCard({ home, spec: card({ start: "on-reply" }), post: fakePost() });
  assert.equal(store.getItem(id).status, "asking");
  assert.deepEqual(tick({ home, spawnSupervisor: () => {}, alive: () => true }).started, [], "nothing starts before a reply");
  routeToCard(store, id, { messages: [{ ts: "901.1", text: "what is the first one?" }], seenTs: "901.1" });
  assert.equal(store.getItem(id).status, "ready");
  assert.deepEqual(tick({ home, spawnSupervisor: () => {}, alive: () => true }).started, [id]);
});

test("a job card is never prepped as an ask, and stays out of the report's asks", async () => {
  const { home, store } = makeHome();
  const { id } = await postJobCard({ home, spec: card({ start: "on-reply" }), post: fakePost() });
  tick({ home, spawnSupervisor: () => {}, alive: () => true });
  assert.equal(store.getItem(id).status, "asking", "no prep run, the card is already posted");
  const report = queueReport(store, { days: 7 });
  assert.equal(report.asks.harvested, 0);
  assert.equal(report.asks.direct, 0);
});

test("workerPrompt: the first run reads brief.md and never posts a new card; later runs keep the brief", async () => {
  const { home, store } = makeHome();
  const config = store.config();
  config.slack.cardChannel = "DBOT";
  fs.writeFileSync(store.paths.config, JSON.stringify(config));
  const { id } = await postJobCard({ home, spec: card(), post: fakePost() });
  tick({ home, spawnSupervisor: () => {}, alive: () => true });
  const item = store.getItem(id);
  const first = workerPrompt(home, item, store.config(), "sonnet");
  assert.match(first, /This is a job card \(card-session\.md section 8\)/);
  assert.match(first, new RegExp(`Read ${path.join(item.job.dir, "brief.md").replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}`));
  assert.match(first, /thread_ts 900\.000101/);
  assert.match(first, /No permission checks/);
  assert.match(fs.readFileSync(path.join(item.job.dir, "brief.md"), "utf8"), /post one line per finding/);
  const later = workerPrompt(home, { ...item, job: { ...item.job, sessionStarted: true } }, store.config(), "sonnet");
  assert.match(later, /section 8, with the job's instructions in .*brief\.md/);
});

test("tools: the session runs dontAsk with the job's tools plus its own state, thread and folder", async () => {
  const { home, store } = makeHome();
  const { id } = await postJobCard({ home, spec: card({ tools: ["Bash(python3 /opt/check.py:*)", "Read"] }), post: fakePost() });
  const item = store.getItem(id);
  const perms = sessionPermissions(home, item);
  assert.equal(perms.mode, "dontAsk");
  const allowed = perms.args[1].split(",");
  assert.ok(allowed.includes("Bash(python3 /opt/check.py:*)"));
  assert.equal(allowed.filter((t) => t === "Read").length, 1, "no duplicates");
  assert.ok(allowed.includes(`Edit(/${path.join(home, "jobs", id)}/**)`));
  assert.ok(allowed.some((t) => /aq\.mjs:\*\)$/.test(t)) && allowed.some((t) => /slack\.mjs post:\*\)$/.test(t)));
  assert.match(workerPrompt(home, item, store.config(), "sonnet"), /Only the tools this job card allows will run/);
  assert.deepEqual(sessionPermissions(home, { id: "AQ-9", job: {} }), { mode: "bypassPermissions", args: [] });
});

test("exec: a job card with tools starts dontAsk with --allowedTools and resumes in place", async () => {
  const { home, store } = makeHome();
  process.env.ASK_QUEUE_HOME = home;
  const session = path.join(home, "session.mjs");
  fs.writeFileSync(
    session,
    `#!/usr/bin/env node
import fs from "node:fs";
import { execFileSync } from "node:child_process";
fs.appendFileSync(${JSON.stringify(path.join(home, "calls.jsonl"))}, JSON.stringify(process.argv.slice(2)) + "\\n");
execFileSync("node", [${JSON.stringify(path.resolve(path.dirname(new URL(import.meta.url).pathname), "..", "scripts", "aq.mjs"))}, "update", process.env.ASK_QUEUE_JOB, "--status", "asking"]);
`,
  );
  fs.chmodSync(session, 0o755);
  const claudeBin = fakeBgClaude(home, session);
  const { id } = await postJobCard({ home, spec: card({ tools: ["Read"], timeLimitMin: 45 }), post: fakePost() });
  tick({ home, spawnSupervisor: () => {}, alive: () => true });
  await execJob(id, { home, claudeBin });
  assert.equal(store.getItem(id).status, "asking");
  routeToCard(store, id, { messages: [{ ts: "902.1", text: "ok, next" }], seenTs: "902.1" });
  tick({ home, spawnSupervisor: () => {}, alive: () => true });
  await execJob(id, { home, claudeBin });
  const [first, second] = fs.readFileSync(path.join(home, "calls.jsonl"), "utf8").trim().split("\n").map((l) => JSON.parse(l));
  assert.equal(first[first.indexOf("--permission-mode") + 1], "dontAsk");
  assert.ok(first[first.indexOf("--allowedTools") + 1].split(",").includes("Read"));
  assert.ok(second.includes("--resume") && !second.includes("--permission-mode"), "same options: a plain resume, not a restart");
  assert.equal(store.getItem(id).job.bgMode, "dontAsk");
  assert.match(first.at(-1), /This run is stopped after 45 minutes \(started \d\d:\d\d/, "the session is told the limit execJob enforces");
});

test("time limit: the prompt names the run's real limit and what to do if the work won't fit", async () => {
  const { home, store } = makeHome();
  const { id } = await postJobCard({ home, spec: card({ timeLimitMin: 45 }), post: fakePost() });
  tick({ home, spawnSupervisor: () => {}, alive: () => true });
  const item = store.getItem(id);
  const at = new Date(2026, 11, 8, 9, 5);
  const limits = runLimits({ ...store.config().workers, cardTimeLimitMin: 20 }, "card", item.job);
  const prompt = workerPrompt(home, item, store.config(), "sonnet", limits, at);
  assert.match(prompt, /This run is stopped after 45 minutes \(started 09:05 \S+\)\. If the work won't fit, post what you have in the thread, set review and list what's left/);
  assert.match(timeLimitLine({ timeLimitMin: 60 }, new Date(2026, 11, 8, 0, 30)), /after 60 minutes \(started 00:30 /);
  assert.equal(timeLimitLine({}), "", "no limit known: no line");
  assert.doesNotMatch(workerPrompt(home, item, store.config(), "sonnet"), /This run is stopped/);
});
