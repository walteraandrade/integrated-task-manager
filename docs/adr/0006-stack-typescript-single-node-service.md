# Stack: Deno single-process, TanStack front, node:sqlite overlay

ADR 0005 fixed the *shape* (embedded agent + overlay + scheduler + web UI) and deferred the technology. We now decide it. (This supersedes an earlier draft of this ADR that proposed a Node service + Convex; see Rejected.)

**TypeScript end-to-end. One long-running local Deno 2 process** is the whole backend: the embedded agent, the Overlay store, the scheduler, and the HTTP/SSE API, all in-process. The web UI is a Vite + React SPA served by that same process. One process matches ADR 0005's shape exactly and is the right granularity for a single user.

- **Embedded agent:** Anthropic SDK `toolRunner`, model `claude-opus-4-8`, adaptive thinking + per-Pass `effort`. **Self-hosted loop** — no execution-time limit (it runs in our own process), and it can reach the local store and the user's own Linear/Sentry/PostHog MCP credentials. MCP wired host-side via the SDK.
- **Overlay store:** `node:sqlite` — SQLite built into Deno, **stable since Deno 2.2, no `--unstable` flag, no FFI, no native build**. `diffSince` is a query. Caveat: `node:sqlite` is synchronous, so store writes stay short and idempotent.
- **Scheduler:** **catch-up-on-launch** — on start, read a `last_pass` watermark from SQLite; if stale (> N hours) run the Pass and update the watermark on success — plus on-demand triggers from the UI. We deliberately do **not** use `Deno.cron`: the user's machine is frequently off, so any in-process wall-clock cron (Deno or Node) would silently miss runs; catch-up is what a frequently-off box needs regardless of runtime, and it also removes the `--unstable-cron` flag.
- **Front:** Vite + React SPA — TanStack Router + TanStack Query for the Digest/worklist, **TanStack AI** (AG-UI, Anthropic adapter, host-side MCP) for the chat deep-dive — served by the Deno process. SSR / TanStack Start is overkill for a localhost single-user tool. Skip TanStack DB.
- **Zero `--unstable-*` flags.** Scoped permissions: `--allow-net` (Anthropic + bind host + remote MCP), `--allow-read`/`--allow-write` on the data dir, `--allow-run` only if MCP servers are stdio subprocesses, `--allow-env` for the API key. Prefer declaring these in `deno.json`.

**Rejected:**
- **Convex** — drew interest for *frontend-integration simplicity*, not reactivity. But self-hosted Convex omits the Node action runtime, so a minutes-long Anthropic-SDK + MCP agent loop fights Convex's action model (it would have to be decomposed into a durable Workflow of short steps); its Agent component is AI-SDK-shaped, not Anthropic-SDK; and choosing Convex makes Deno incidental. The one benefit we wanted (frontend simplicity) does not pay for those costs.
- **Node** — would work and matches the team's existing ecosystem, but Deno was chosen: single binary, built-in TypeScript (no build step), scoped permissions. Once Deno KV and `Deno.cron` are avoided, Deno carries no real extra risk here.
- **Deno KV / `Deno.cron`** — both require `--unstable-*` flags with no stabilization date, and `Deno.cron` is in-memory with no catch-up (misses runs on a frequently-off machine). Our store (`node:sqlite`) and scheduler (catch-up-on-launch) avoid both.
- **Managed Agents** — moves compute off the machine that owns the store and the MCP credentials.
- **Next.js / TanStack Start SSR** — per-request model fights a long-running in-process service; SSR is unneeded for a localhost single-user SPA.

**Tooling note (TypeScript version):** The Deno backend type-checks with `deno check` — Deno uses its *own* bundled TypeScript, not the installed `typescript` package, so the TS-compiler choice has **no effect on the backend**. **TS7** (the native `tsgo` compiler) is therefore relevant only to the Vite/TanStack frontend + shared types: it can serve as the frontend `--noEmit` type-check and the editor LSP. As of decision time TS7 is **RC, not GA** (~7.0.x-rc); adoption there is optional, low-blast-radius, and reversible — keep `tsc` 6.x as a fallback / CI oracle (TanStack's heavy generics are the place a preview checker may diverge). Not load-bearing for the architecture.

Consequence: a single Deno repo — the process (agent + store + scheduler + API) plus a `web/` SPA. Not a microservice split, and no external database, broker, or hosted backend.
