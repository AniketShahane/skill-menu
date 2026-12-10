# Daily execution and recovery

## Use the existing local record

Reuse the task's private ledger (for example, `work/reconciliation-state.json` in the authorized chat workspace). Read its current structure before updating it. Preserve historical keys, source links, explicit holds and unresolved work. Never put the ledger, screenshots, order details or live fixtures in a public skill repository.

Keep these facts distinguishable in the existing record; a database or replacement ledger is unnecessary:

| Record | Minimum useful facts |
|---|---|
| Run | Start, configured timezone, Monarch filter and initial/final row counts, distinct source purchases, Splitwise window, actual coverage and interruption point. |
| Purchase | Currency, original source and current/replaced IDs, dates, linked bank rows and Splitwise expenses, payer contributions, agreed shares and source evidence. A purchase can link to multiple transactions or expenses in either direction. |
| Decision | Exact transaction or batch row, approved action/category, hold or release condition, what changed since approval. Preserve earlier evidence when a correction supersedes it. |
| Per-app progress | Monarch note, actual split, review flag per portion; Splitwise financial save, per-person breakdown and attachment. For each applicable step distinguish planned, saved but unverified, verified, or deferred/blocked with next action. |
| Day's work | Verified creations, edits, reviews, imports, refunds and open items keyed by purchase and work date. Further verification is not a second creation. |

Persist each verified change or ambiguous save before moving on, and write outstanding work before advancing coverage. Preserve the last good ledger if a write fails. Serialize writers to the same account/ledger. An unattended run colliding with an active session must not repeat its writes. On resumption, re-read the ledger and live records. If persistence is unavailable, report exactly which verified actions need recording and keep the last reliable checkpoint.

## Coverage through a fixed cutoff

Use calendar midnight in the task timezone, including daylight-saving transitions. The Splitwise interval begins at the earlier of yesterday's midnight or the last fully scanned cutoff and ends at run start. Search by event time even when the underlying purchase is months old. Page until the lower boundary is covered; overlap boundary timestamps and deduplicate events by event ID or source ID plus change/time where available. Several edits to one expense require inspecting its current state, not importing each activity amount. Preserve deletion/settlement evidence even if a source can no longer be opened.

Advance the covered-through cutoff only after the complete interval is scanned and each relevant outcome is durably verified or retained as an explicit unresolved item. A checked event may still need an ownership decision. A broken feed, partial pagination, missing time boundary or inaccessible interval leaves the old checkpoint in place. Save partial progress separately. Revisit unresolved entries even after coverage advances. Never use the time of a heartbeat, a daily recap or a completed Monarch queue as the Splitwise cutoff.

## One app can be finished before the other

- **Splitwise limit or Pro prompt:** stop creation at the first confirmed limit. Do not subscribe, buy Pro or retry in a loop. Continue authorized Monarch work. Queue the purchase, date, currency, group, participants, payer, exact shares, receipt and per-person note for replay. Mark Monarch reviewed only where that exact review is authorized and its prerequisites hold. A later request to start adding splits resumes the queue, without reopening verified Monarch work. Search for a manual or partially saved entry immediately before each creation. Resume only when the free workflow permits it.
- **Bank authorization awaiting posting:** keep the allocation and real Splitwise status in the Monarch note. On a later run inspect the final bank record, including reviewed records. Match replacements or aggregated holds to the receipt. If the amount and decisions still match, apply the authorized actual split and any conditional review. A changed final amount needs evidence and, where applicable, a revised allocation. Keep pending and reviewed as independent states.
- **Uncertain save or upload:** reload and reopen by stable source ID or linked record before retrying. If the financial entry exists, finish only the missing attachment, breakdown or review step. If duplicate status cannot be established, suspend that creation. A toast, an open form and an upload click are not proof of persisted content.
- **In-app browser unavailable:** refresh local browser/tab inventory, reuse the selected in-app binding, reacquire a stale tab or open the exact known URL once in a visible tab. Inspect the page, account and any last attempted save. If control, sign-in or CAPTCHA still blocks it, report the concrete failure. Another browser, hidden session, connector or remote host is outside a visible-only run. Continue independent authorized work if its source is accessible. Keep all unchecked coverage open.

## End-of-run verification

Compare the exact set of authorized rows with their saved review flags. Independently verify that named deferrals remain in the requested state. If the queue changed while working, identify arrivals, removals and split-row count changes separately. Preserve a discrepancy as unresolved if it cannot be explained. For a narrow or blocked run, say what was actually checked. An empty review queue does not close a deferred Splitwise creation, a receipt still to attach, a refund to match or an unscanned activity interval.
