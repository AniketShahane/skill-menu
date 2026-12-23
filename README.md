# skill-menu

Agent skills for [Claude Code](https://docs.claude.com/en/docs/claude-code) and Codex. Each top-level folder is one self-contained skill: clone the repo, run the installer, and go.

On the menu:

- **Claude Wrapped** (new): a Spotify-Wrapped-style year in review of how you use Claude Code. An animated story you tap through, with your peak hour, politeness score, catchphrases, main quest, deepest rabbit holes, the robot crew that ran sessions without you, and a share card. Reads only local files.
- **Expense Reconciliation** (new): match Monarch charges to receipts, prevent Splitwise duplicates, record exact sharers and amounts, and verify authorized updates.
- **Ask Queue** (new): turns asks from Slack, Jira, Zoom and Gmail into cards in your own Slack DM, asks only what it can't work out, and prepares drafts you read and send. It learns from every ask. Built to replace Working Memory.
- **Working Memory**: a daily planning ritual with a live visual board.
- **Android App Craft** (new): build native Android apps (Kotlin + Compose, Material 3 Expressive) that look and move like a premium app. Comes with a starter app that builds and passes its tests.
- **iOS App Craft** (new): the same for SwiftUI on iOS, including porting an Android app. Comes with a starter app and a card-to-page flight engine.
- **Explainer Video** (updated): animated explainer videos of up to 30 minutes, with AI narration and subtitles, that teach a topic from its fundamentals up.
  - Math and science use 3Blue1Brown-style Manim scenes.
  - History, art and essays use a new illustrated Remotion path with AI-generated and public-domain artwork.
  - Worked examples: Kalman filters (10 min) and an Aeon essay on medieval mental health (28 min).

---

## What Expense Reconciliation does

Checks the full Monarch review queue and Splitwise activity since the last covered interval, including edits to older expenses. You can review decisions in batches or assign receipt items in chat. It saves and verifies each purchase individually.

- **Uses the visible in-app browser.** Keeps the current Codex page visible, reopens missing tabs, and stops if in-app control is unavailable.
- **Identifies the purchase before asking ownership.** Checks the actual merchant website first, uses Gmail as a fallback, and asks you to identify the charge only after both fail. Shows the items or service and checks dates, amounts and source identifiers; keeps uncertain matches explicit.
- **Prevents duplicates.** Looks for individual, group and combined Splitwise entries before creating an expense.
- **Makes review interactive.** Choose actions and add notes directly in chat. The review includes unassigned manual imports missing from the main queue and accepts partial replies.
- **Resumes approved splits daily.** Each scheduled reconciliation picks up unfinished Splitwise entries, including reviewed Monarch purchases. It verifies each save and carries the rest forward when the free limit is reached.
- **Records the exact split.** Confirms the payer, everyone sharing, whether you are included, and the allocation rule; preserves exact cents and rounding.
- **Uses the right notes for each app.** Splitwise gets a complete SPLIT BREAKDOWN for every participant: item shares, tax/tip/adjustments, total and payer. Monarch keeps concise ownership, source and pending-action notes.
- **Attaches evidence.** Prefers the receipt; if unavailable, uses a cropped Monarch screenshot showing only that transaction card.
- **Saves confirmed work, then reports.** Once you confirm the purchase ownership, payer and split, saves the authorized expense, receipt and notes without another approval round for the same facts, verifies them, and summarizes exact changes for corrections. Required platform approvals still apply.
- **Revisits charges when they post.** Each reconciliation run checks previously pending follow-ups, applies confirmed personal/Friends splits without duplicating Splitwise entries, and suggests a category when asking whether to mark a charge reviewed. Changed amounts and unresolved refunds stay open; posting and review status remain separate.
- **Honors review decisions and deferrals.** Applies approvals to the exact transaction and suggested category, while keeping unreturned or refund-pending purchases unreviewed when requested. Preserves that decision across runs and excludes deferred charges from bulk review.
- **Verifies completion.** Reloads the visible page and reopens the exact transaction or expense to verify saved receipts, notes, shares, Monarch categories and review status. Pending charges keep their allocation in notes until an actual split is available.

A Splitwise daily limit leaves confirmed entries queued for later while authorized Monarch work continues. Prepaid credits, refunds, mixed tenders and settlements are traced back to their original funding so the same purchase counts once.

### Install for Codex

From a checkout of this repository on the machine where you use Codex:

```bash
mkdir -p ~/.agents/skills
cp -R expense-reconcile ~/.agents/skills/
```

Then ask: "Let's review transactions" or "Let's reconcile transactions." The skill supports automatic selection for these requests; you can also invoke it explicitly with "Use $expense-reconcile to update my expenses awaiting review."

For Claude Code, copy the same folder into `~/.claude/skills/` instead. Signed-in accounts and controllable, visible Codex in-app browser access are required separately for this workflow; it stops when that browser is unavailable. The repository stores reusable instructions and generic examples; receipts, screenshots and personal transaction records stay outside it. GitHub preserves this version; future local edits must be committed and pushed to update the backup.

---

## What Claude Wrapped does

Turns your local Claude Code history into an 18-slide animated story, like Spotify Wrapped. Each slide has its own moving gradient and big display type, and every number comes from files on your machine.

- **Your rhythm.** Prompts typed, your Claude o'clock, your biggest day and your longest streak.
- **Your voice.** Average prompt length, how often you say please, thanks and sorry, your catchphrases and magic words.
- **Your work.** Your main quest of the year, your 5 deepest rabbit holes (with the prompt each one started from), side quests and how many threads you juggle a day.
- **Your tools and robots.** Tool calls, skills, MCP servers, models, and the sessions that ran without you (cron jobs, `claude -p`, background agents).
- **A share card.** The last slide downloads a card. `--share` builds a copy with names, quotes and project names removed.

Nothing leaves your machine. Claude reads a short digest of your sessions only to name your quests; the code counts every number.

### Install

```bash
git clone https://github.com/AniketShahane/skill-menu.git
mkdir -p ~/.claude/skills
cp -R skill-menu/claude-wrapped ~/.claude/skills/
```

Then type `/claude-wrapped` in Claude Code (or say "show me my Claude wrapped"). Claude asks your first name, builds `~/claude-wrapped/wrapped.html` and opens it. Needs Python 3.9+. Screenshots (`scripts/shoot.mjs`) also need Node and the `playwright` package; the page itself does not.

Claude Code deletes old session transcripts after `cleanupPeriodDays` (30 days by default), so tool, token and model slides cover a shorter window than your prompt history. Each slide says which window it uses.

---

## What the app-craft skills do

Two sister skills, distilled from shipped apps (a running app and a phone-to-TV casting app). They load on their own when you ask your agent for Android or iOS app work.

- **A playbook.** `SKILL.md` gives the workflow and the rules that cost the most to learn. `references/` covers theme and type, motion, page transitions and shared elements, components, testing, performance and delivery. Every rule carries the measurement or bug behind it.
- **A starter app.** `templates/new-app.sh` copies a small app that already has the theme, motion system, navigation, tests and device scripts, renamed to your app.
- **Worked examples.** `examples/` shows the techniques in full files. The casting app's files are copied from its public repo; the rest are generic rewrites of code from a private app.
- **A learning loop.** `lessons-log.md` collects what went wrong during a project. At the end, say "update the android skill with what we learned" (or the iOS one) and it folds the lessons into the guides.

### Install

```bash
git clone https://github.com/AniketShahane/skill-menu.git
cd skill-menu
mkdir -p ~/.claude/skills
cp -R android-app-craft ios-app-craft ~/.claude/skills/
```

Then ask for an app, e.g. "start a new android app: a plant watering tracker". Android needs JDK 21 and the Android SDK; iOS needs Xcode and XcodeGen.

`android-app-craft` points to an older taste-level skill, `android-design`, for design method. It isn't in this repo. The Android skill works without it, and its `references/android-design-corrections.md` lists where the two disagree.

---

## What Ask Queue does

Every ask aimed at you becomes one card in your Slack self-DM, and every card ends in one yes/no.

1. **Every 2 hours** it collects new asks (Slack DMs and @mentions first; Jira, Zoom and Gmail when enabled).
2. **Before bothering you** it reads the thread, the linked docs and its memory, then either drafts the answer (**Ready** card) or asks 1–3 questions, each with a labeled best guess (**Need answers** card). Reply `ok` to accept the guesses.
3. **You reply in the card's thread** (`yes`, `skip`, answers, or "make it shorter"). It checks every 15 minutes.
4. **It creates drafts, never sends.** Slack replies become native Slack drafts in the original thread; email replies become Gmail drafts; bigger write-ups become private Google Docs. You review and send.
5. **It learns.** Every ask, question, draft and what you actually sent goes into a ledger. Answers and your edits update its memory of people, projects, your writing style and playbooks. When you approve 5 drafts of one kind unedited, it offers to stop asking questions for that kind.

Top-level commands in your self-DM: `ask: <anything>` adds an ask, `note: <fact>` teaches it something, `status` shows the queue.

**Safety:** unattended runs go through a fail-closed hook (`ask-queue/scripts/guard.mjs`) that allows only reads and drafts, and messages only to your own DM. The hook enforces this, so it doesn't rely on instructions alone.

### Install on the machine that will run it (e.g. an EC2 instance)

Needs Node.js 20+ and Claude Code logged in with your claude.ai account, with the Slack connector connected at claude.ai.

```bash
git clone https://gitlab.com/ashahane1/skill-menu.git
cd skill-menu
./ask-queue/scripts/install.sh
claude   # then say: "set up ask queue"
```

Setup finds your Slack ids, posts a hello to your self-DM, optionally learns your writing style from recent sent messages, runs `scripts/doctor.sh` (a headless health check), and gives you the two cron lines. Your data stays in `~/.local/share/ask-queue`, outside this repo.

Run the tests with `node --test 'ask-queue/tests/*.test.mjs'`.

---

## What Explainer Video does

Ask for "a 3b1b-style video explaining X" and it plans, writes, animates, narrates and checks the video, then hands you one mp4 with subtitles and chapters.

- **Script first.** It builds a ladder of ideas, where each step uses only the steps before it, and links chapters by questions. It picks one central picture and one "aha" moment. Then a fresh reviewer agent attacks the script for errors and gaps before any animation is written.
- **Narration that's checked.** Each line is voiced by Gemini TTS, then transcribed back and compared with the script. A clip that doesn't match, for example one that reads the style notes aloud, is re-generated. macOS `say` works as an offline fallback.
- **Picture and voice stay in step.** Each line is voiced first, and its animation fills the measured length.
- **QA you can trust.** `render.sh lint` takes seconds and flags text off the screen, text on text, and animations that outlast their line. `qa.py` makes captioned sheets of the settled frame of every narrated beat. `qa.py --at 2:31` pulls the exact frame you're complaining about.
- **Assembly.** Scenes render in parallel and are joined with the audio padded, so the voice never drifts. The video gets soft subtitles and chapter markers.
- **Two engines.** Manim for math. For history, art and essays, a Remotion path:
  - Gemini illustrations at 2K, blended onto a parchment page.
  - Framed public-domain artworks.
  - A second voice for quotations.
  - Per-chapter rendering.
  - See `references/illustrated.md` and `examples/medieval-remotion/`.
- **A 30-minute cap.** The word-budget check fails if the script would run over 30 minutes.
- **Plans around voice limits.** Tier-1 Gemini allows 100 TTS requests a day per model, so voicing is planned per character and per model.

### Install

```bash
git clone https://github.com/AniketShahane/skill-menu.git
cp -R skill-menu/explainer-video ~/.claude/skills/
~/.claude/skills/explainer-video/scripts/setup.sh
```

- **setup.sh** installs what's missing: ffmpeg, cairo and pango through Homebrew, plus a Python venv with Manim 0.21 and TinyTeX in your home folder. It ends with a test render.
- **Narration needs a Gemini API key** in the macOS Keychain. This command prompts for it, so the key stays out of your shell history:
  `security add-generic-password -U -a "$USER" -s gemini-api-key -w`.
  `GEMINI_API_KEY` in the environment also works.

Then ask: "make an explainer video on why binary search takes log n steps".

---

## What Working Memory does

It turns your day into a plan your agent actually maintains:

- **Morning standup.** Scans your open items and yesterday's leftovers, then interviews you one task at a time until each task has a clear outcome, done-criteria, and time estimate. Writes it all to a local JSON archive.
- **During the day.** Say "add a task" or "capture this" to drop new work in. Say "track Sam's report" to follow someone else's deliverable without making it your task.
- **Evening shutdown.** Reviews what got done, rolls the rest into tomorrow, closes the day.
- **The studio (optional).** A local web board at `http://127.0.0.1:3020/studio` that shows your day as draggable lanes: move tasks, mark them done, capture new ones. Runs only on your machine.

The payoff: every task comes out **agent-ready**. Because the standup forces a real objective and done-criteria, any task can be copied out as a complete brief and handed to a coding agent to execute.

---

## Install (2 minutes)

You need Claude Code or Codex. Node.js 20+ only if you want the studio board.

```bash
git clone https://gitlab.com/ashahane1/skill-menu.git
cd skill-menu
./working-memory/scripts/install-skill.sh --claude   # or --codex
```

Then open your agent and say:

> **"set up working memory"**

That runs a guided one-time wizard: it checks prerequisites, asks where to store your notes, writes the config, and verifies everything with a health check. When it finishes, you're ready.

To start the studio board:

```bash
./working-memory/scripts/ensure-studio.sh   # installs deps + serves http://127.0.0.1:3020/studio
```

Stop it anytime with `./working-memory/scripts/stop-studio.sh`.

---

## Daily use: what to say

| You say | What happens |
|---|---|
| "run my morning standup" | Builds today's plan, task by task, with your approval |
| "add a task" / "capture this" | Quick-adds one item to today |
| "track [person]'s work" | Adds a tracker for someone else's deliverable |
| "show today's plan" | Summarizes tasks, trackers, and schedule |
| "evening shutdown" | Closes the day, carries leftovers to tomorrow |
| Click "Grill" / "Re-grill" on a task in the studio | Runs the qualification interview in-app and drafts the ticket fields for you to accept (needs `WORKING_MEMORY_ENABLE_GRILL=true`) |

---

## Getting the most out of it

1. **Run both rituals daily.** Carry-forward is the whole engine: skipped shutdowns mean lost context the next morning.
2. **Answer the standup questions honestly.** It asks "what proves this is done?" for a reason. A well-grilled task is a brief you can delegate; a vague one is just a reminder.
3. **Keep the studio open.** Plans change by 11am. Dragging a task to Done or capturing a new one takes two seconds and keeps the archive true.
4. **Use trackers for other people's work.** Waiting on a review or a handoff? Track it instead of letting it squat in your task list.
5. **Respect the 1-3-5 shape.** One focus item, three tasks, five quick items. The skill suggests it softly; overloaded days get a cut line, not silent overbooking.
6. **Connect sources when ready.** The skill works fully manual out of the box. Wire up Slack, Gmail, Jira, or Calendar connectors later and the morning scan starts finding candidate work for you.

---

## Your data

Everything stays on your machine. Notes live in your local data directory (`~/.local/share/working-memory` by default), never inside this repo, and the studio serves only `127.0.0.1`. The installer skips your archive and `.gitignore` blocks it, so personal notes can never be committed here.

Useful overrides, all optional:

| Variable | Controls |
|---|---|
| `INTERACTIVE_MEMORY_DIR` | Where your notes archive lives |
| `WORKING_MEMORY_STUDIO_PORT` | Studio port (default 3020) |
| `WORKING_MEMORY_ENABLE_GRILL` | Turn on in-app grilling (Grill/Re-grill buttons) in the studio; default off |
| `CLAUDE_HOME` / `CODEX_HOME` | Where the skill installs |

Persistent overrides go in `~/.config/working-memory/ensure-studio.local.sh`, which the studio script loads automatically.

---

## Layout

```
skill-menu/
  claude-wrapped/
    SKILL.md          # how Claude runs it and where each number comes from
    scripts/          # scan.py (reads ~/.claude), build.py, wrapped.py, embed.py, shoot.mjs
    assets/           # story page template, its sources and OFL fonts
  expense-reconcile/
    SKILL.md          # Monarch / receipts / Splitwise workflow
    agents/openai.yaml # Codex skill-menu metadata
    references/       # allocations, imports, payment cases and recovery
    scripts/allocate.py # exact-cent allocations by confirmed weights
  ask-queue/
    SKILL.md          # rules, modes, state CLI
    references/       # sweep / replies / cards / learn / setup
    scripts/          # aq.mjs (state), guard.mjs (safety hook), run.sh (cron), doctor.sh, install.sh
    templates/memory/ # seed memory files
  android-app-craft/ # Kotlin + Compose playbook, starter app, examples
  explainer-video/   # explainer playbook: Manim + illustrated Remotion paths, kit, Kalman + medieval examples
  ios-app-craft/     # SwiftUI playbook, starter app, examples
  working-memory/
    SKILL.md          # the skill definition your agent reads
    references/       # standup / shutdown / setup flows
    scripts/          # install + studio lifecycle
    assets/           # the studio web app (source only)
```

More skills will be added over time.
