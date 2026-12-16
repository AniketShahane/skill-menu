import assert from "node:assert/strict";
import { spawn, spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { makeHome } from "./helpers.mjs";

const RUN = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "scripts", "run.sh");

// A stand-in claude that only leaves a mark, and a second process that holds the run lock.
function setup(holdSec) {
  const { home } = makeHome();
  const bin = path.join(home, "fake-claude.sh");
  fs.writeFileSync(bin, `#!/usr/bin/env bash\necho ran >> "${home}/ran.txt"\n`, { mode: 0o755 });
  const lock = path.join(home, ".lock");
  const ready = path.join(home, "held");
  const holder = spawn("flock", [lock, "sh", "-c", `touch "${ready}"; sleep ${holdSec}`], { stdio: "ignore" });
  while (!fs.existsSync(ready)) spawnSync("sleep", ["0.05"]);
  const run = (mode, env = {}) => {
    const r = spawnSync(RUN, [mode], {
      env: { ...process.env, ASK_QUEUE_HOME: home, ASK_QUEUE_CLAUDE_BIN: bin, ASK_QUEUE_FORCE: "1", ...env },
      encoding: "utf8",
    });
    assert.equal(r.status, 0, r.stderr);
    const dir = path.join(home, "logs");
    return fs.readdirSync(dir).filter((f) => /^\d{4}-\d\d-\d\d\.log$/.test(f)).map((f) => fs.readFileSync(path.join(dir, f), "utf8")).join("");
  };
  return { home, holder, run };
}

test("a sweep waits for a short-lived lock and then runs", () => {
  const { home, holder, run } = setup(1);
  const log = run("sweep");
  holder.kill();
  assert.match(log, /sweep start/);
  assert.doesNotMatch(log, /skipped/);
  assert.ok(fs.existsSync(path.join(home, "ran.txt")));
});

test("a sweep gives up when the lock stays held past its wait", () => {
  const { home, holder, run } = setup(5);
  const log = run("sweep", { ASK_QUEUE_LOCK_WAIT: "1" });
  holder.kill();
  assert.match(log, /sweep skipped: another run holds the lock \(waited 1s\)/);
  assert.ok(!fs.existsSync(path.join(home, "ran.txt")));
});

test("a replies check never waits for the lock", () => {
  const { home, holder, run } = setup(5);
  const started = Date.now();
  const log = run("replies");
  holder.kill();
  assert.match(log, /replies skipped: another run holds the lock \(waited 0s\)/);
  assert.ok(Date.now() - started < 3000);
  assert.ok(!fs.existsSync(path.join(home, "ran.txt")));
});
