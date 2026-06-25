# Runbook S15 — Live write-back verification (HITL)

**Type:** human-run. **Spec:** `issues/S15-live-writeback-verification.md`. **ADR:** 0007.

Verifies the only outward-facing, hard-to-reverse boundary — the `claude -p`
Linear write path (`addComment` / `setStatus` / `setAssignee` / `createIssue` /
`closeIssue`, scoped to `save_comment` + `save_issue`) — live, **once**, safely,
before relying on it. Until now it's only been unit-tested with a mock runner.

> ⚠️ This posts to **real Linear**. Run it ONLY against a **throwaway issue in
> team ENG**. Never point write-back at a real production issue.

---

## 0. Preconditions

- `claude` CLI on PATH, logged in on Walter's subscription, with Linear MCP
  `✔ Connected` (`claude` picks this up; the app inherits it via `claude -p`).
  Sentry MCP connected too (needed only for the full-flow Part D enrichment).
- App selects the **live** Linear adapter automatically when `claude` is on PATH
  and `ITM_AGENT` is **not** `stub` (`useClaudeCli`: `agentMode==="auto"`). Do
  **not** set `ITM_AGENT=stub`.
- Team is hardcoded: `TEAM = "ENG (Engenharia)"` (`src/linear/claude-adapter.ts`).
  The throwaway issue must live in **ENG** to be ingested.
- ENG workflow has the states the write path uses: **`Todo`** (`ACTIONABLE_STATUS`)
  and **`Done`** (`CLOSED_STATUS`).
- `ITM_CLAUDE_TIMEOUT_MS=600000` — first MCP warmup can be slow; the 600s budget
  (S13) keeps a slow call from being SIGTERMed. A breach surfaces as an error, not
  a crash.

### Create the throwaway issue
In Linear, create an issue in **ENG**, e.g. title `S15 throwaway — delete me`.
**Copy its UUID** (not the `ENG-xxx` identifier) — the write path keys off the
UUID. For Part D, also add a **Sentry deep-link attachment** pointing at any
existing low-stakes Sentry issue (enrichment reads it read-only; the join key is
the Sentry issue id parsed from that link).

---

## Part A — Transport smoke (steps 2 & 4, isolated)

Fastest path; hits the dangerous transport directly, no enrichment/Sentry needed.

```sh
cd ~/Github/integrated-task-manager
ITM_CLAUDE_TIMEOUT_MS=600000 \
deno run --allow-run=claude --allow-env --allow-read --allow-net \
  scripts/s15-smoke.ts --issue <THROWAWAY_UUID> --assignee "Walter Andrade"
```

Each write is announced before it fires (so a hang is attributable) and its
latency printed. Expected result in Linear:
- **exactly one** comment on the throwaway issue,
- status → **Todo**, assignee → the name/email you passed,
- a second throwaway issue created and immediately **closed** (Done).

`--assignee` takes whatever the Linear MCP can resolve (display name or email).
Pass `--no-create` to skip the create/close pair. Use `--assignee` omitted to
test the **clear-assignee** branch.

> Note: `--assignee "<name>"` — the prompt asks Claude to resolve the user by
> name; if it picks the wrong/no user, prefer the email. Record any such
> nondeterminism.

---

## Part B — App boot (for Parts C & D)

```sh
deno task build      # once, to serve the SPA (skip if API-only)
ITM_CLAUDE_TIMEOUT_MS=600000 deno task start   # http://127.0.0.1:8787
```

API base below: `http://127.0.0.1:8787`. All triggers are non-blocking (S13) —
`/api/ingest` and `/api/pass` return `202 {status:"started"}`; poll
`GET /api/jobs` (or the `jobs` field on `GET /api/digest`) until `state` is back
to `idle`/`error`.

---

## Part C — Idempotency gate (step 3)

Proves the app-side `writeback` markers table prevents a duplicate app-driven
post even though the adapter itself is pure transport. The marker is keyed
`(signal_id, linear_issue_id)` with a content hash =
FNV-1a(`verdict status assignee body`). Same payload ⇒ `skipped:true`, **zero**
Linear calls. Owner change or fresh enrichment ⇒ new hash ⇒ writes again.

Run this **after** Part D has done one real write (so a marker exists), or after
any confirm. Then re-run write-back for the same Signal:

```sh
# signalKey comes from GET /api/digest (strong-match key, e.g. "sentry:<id>")
curl -s -X POST "http://127.0.0.1:8787/api/triage-items/<signalKey>/writeback" | jq
```

- ✅ Expect `wrote:false` and every issue receipt `"skipped":true` — no second
  comment appears in Linear.
- Then change the Owner and re-run → `wrote:true`, a new assignee write (hash
  changed). Re-run again unchanged → `skipped:true`.

(`<signalKey>` contains a colon; curl handles it, or URL-encode `:` as `%3A`.)

---

## Part D — Full gated flow E2E (step 5)

The real thing: only a **Confirmed actionable Verdict** writes; proposed /
override-without-confirm never posts.

1. **Ingest** the throwaway issue:
   ```sh
   curl -s -X POST http://127.0.0.1:8787/api/ingest | jq        # 202 started
   # poll until done:
   curl -s http://127.0.0.1:8787/api/jobs | jq
   ```
2. **Find its Signal** and copy the `signalKey`:
   ```sh
   curl -s http://127.0.0.1:8787/api/digest | jq '.. | objects | select(.signalKey?) | {signalKey, title}'
   ```
3. **Enrich** (live Sentry read via the attachment link):
   ```sh
   curl -s -X POST http://127.0.0.1:8787/api/triage-items/<signalKey>/enrich | jq
   ```
4. **Get an `actionable` proposed verdict.** Either let the engine propose:
   ```sh
   curl -s -X POST http://127.0.0.1:8787/api/triage-items/<signalKey>/propose | jq
   ```
   …or, to force it deterministically, use the manual override (sets a
   human-authored **proposed** verdict, **no** write-back):
   ```sh
   curl -s -X POST http://127.0.0.1:8787/api/triage-items/<signalKey>/verdict \
     -H 'content-type: application/json' \
     -d '{"verdict":"actionable","rationale":"S15 verification"}' | jq
   ```
5. *(optional)* **Set the Owner** (becomes the Linear assignee on write-back):
   ```sh
   curl -s -X PUT http://127.0.0.1:8787/api/triage-items/<signalKey>/owner \
     -H 'content-type: application/json' -d '{"owner":"Walter Andrade"}' | jq
   ```
6. **Confirm** — this is the single gate that writes:
   ```sh
   curl -s -X POST http://127.0.0.1:8787/api/triage-items/<signalKey>/confirm | jq
   ```
   ✅ In Linear: the enrichment summary posted as **one** comment, status →
   **Todo**, assignee set. The `writeBack` receipt has `wrote:true`.
7. **Re-confirm / re-run** the same verdict → idempotent:
   ```sh
   curl -s -X POST http://127.0.0.1:8787/api/triage-items/<signalKey>/confirm | jq
   ```
   ✅ `wrote:false`, receipts `skipped:true`, **no** second comment.

---

## Acceptance checklist

- [ ] A live comment posts **exactly once** for a confirmed `actionable` verdict.
- [ ] The `writeback` gate prevents a duplicate app-driven post (re-confirm / re-run / Part C).
- [ ] `setStatus` / `setAssignee` / `createIssue` / `closeIssue` work live (Part A).
- [ ] Only a Confirmed Verdict writes — proposed / override-without-confirm never posts.
- [ ] Owner change re-triggers write-back; unchanged owner stays idempotent.
- [ ] Findings recorded (below).

## Cleanup

Delete the throwaway issue(s) in Linear. Optional: `rm ./data/overlay.db` to
reset local overlay state.

## Findings — run 2026-06-25 (throwaway ENG-216 / ENG-217, both Canceled after)

Transport (Part A) validated live against ENG; **two real bugs found and fixed**.

**Latencies** (`claude -p`, warm subscription): addComment ~12.9s · setStatus ~12.3s ·
setAssignee ~17.1s · createIssue ~11.1s · closeIssue ~13.7s. Each MCP write ~11–17s.

**Bug 1 — result parser too strict (FIXED).** `setAssignee` succeeded in Linear
(assignee set to Walter) but `claude -p` returned a Portuguese prose preamble
before the ```json fence (`Assignee de ENG-216 definido como Walter.\n\n```json\n{"ok":true}```);
`extractResultJson` only stripped a fence at the very start, so it threw. Because
write-back runs `addComment → setStatus → setAssignee` in sequence, this would
throw on the **last** step of a real confirm **after** the comment + status had
already posted — a partial-write + surfaced error. Fix: `extractJsonText` now
recovers JSON from a fenced block anywhere, or the first balanced `{...}`/`[...]`
slice (`src/agent/claude-cli.ts` + 2 tests).

**Bug 2 — write path under-scoped (FIXED).** `createIssue` stalled: under headless
`--permission-mode default`, claude wanted `list_teams`/`get_team` to resolve the
team and, not being granted, emitted a permission-request prose instead of JSON.
Fix: `WRITE_TOOLS` now also grants the read-only name→id resolvers
(`list_teams`, `list_issue_statuses`, `list_users`, `get_user`); the only mutating
tools remain `save_comment`/`save_issue` (`src/linear/claude-adapter.ts`).

**Nondeterminism observed.** The Linear MCP returns the **identifier** (e.g.
`ENG-216`) as the `id` field — it does not surface the UUID via `get_issue`/
`save_issue`. This is the upstream cause of the S14 "identifier-as-id" problem; the
write tools accept the identifier as `issueId` so the transport works regardless.

**Part C/D (idempotency gate + gated write-back) — verified live** against
throwaway ENG-218. Seeded a temp overlay DB via the real store functions (Signal +
enrichment + override→confirm to a confirmed `actionable` verdict), then called the
real `writeBackSignal` against the **live** `claude -p` Linear port **twice**:
- #1 → `wrote:true`, posted one comment (id `9c61e4da…`) + status Todo.
- #2 → `wrote:false`, every receipt `skipped:true`, **same** commentId — no second
  post. Confirmed via `list_comments`: **exactly one** comment on ENG-218.
This proves the app-side `writeback` content-hash gate prevents a duplicate live
post. (Enrichment was seeded synthetically — the gate runs before the port, so the
idempotency proof is independent of how enrichment was produced.)

**Sentry-link parser observation — RESOLVED (S18, no change).** Inspected real
Sentry→Linear attachments on live ENG issues: the attachment `url` is **numeric**
(`https://sentry.io/organizations/smarthow/issues/<numeric>/events/<id>/` and
`https://smarthow.sentry.io/issues/<numeric>/?referrer=Linear`), both parsed
correctly by `parseSentryLink`. The shortId form (`…/issues/API-3X`) only appears
as display text / in the MCP, never as an attachment href, so the numeric-only
parser is correct. Verified by running the parser against the live URLs.

**Verdict:** write path + idempotency gate **safe to rely on** after the two S17
fixes — all of addComment/setStatus/setAssignee/createIssue/closeIssue and the
confirm→write-back→re-confirm cycle pass live. Remaining follow-up: the Sentry-link
shortId-vs-numeric parser question above.
