# Code Review & Evaluation Guidelines

Use this checklist whenever reviewing uncommitted diffs, PRs, or post-change work in a fresh session. Every finding must be grounded in files and call sites actually read in the current session.

---

## 1. Review Protocol & Grounding
1. **Inspect full workspace state first:** Run `git status --short` and `git diff --stat` (include untracked files, not just tracked diffs). Read full modified/added modules and trace actual call sites before judging severity.
2. **Validate external/prior feedback against live code:** Never take another tool's or reviewer's claim on faith—check how often a method is actually called (e.g., polling timers like VRAM's 2.5s loop vs unused `healthCheck`) and whether proposed fixes break existing contract/error semantics.
3. **Run read-only verification:** Run `npm run typecheck` and targeted tests (`npm run test:changed` or scoped `test:related` / `npm run test` for shared changes) and report exact commands, counts, and scope.

---

## 2. Architecture, SOLID & Design System Audit
Verify compliance with [coding.md](coding.md), [DESIGN_SYSTEM.md](../../DESIGN_SYSTEM.md), and [AGENTS.md](../../AGENTS.md):

- **SRP:** No God services or components; split runtime-specific UI fields, parsers, and arg builders into focused modules.
- **OCP:** New runtimes, tools, or features must plug into registries/ports (`ModelRuntimeAdapter`, `ServerExtensionModule`, `FeatureModule`, `ToolTraceRendererRegistry`). Flag `runtimeType === '...'` switches or runtime-specific `if/else` fallbacks leaking into `ModelLifecycleService`, SQLite stores, or shell components.
- **LSP:** Real adapters and test fakes (`FakeModelsAdapter`, etc.) must share identical port contracts, return shapes, and error semantics (e.g., `ValidationError` vs `NotFoundError` vs `ServiceUnavailableError`).
- **ISP:** Keep ports narrow and capability-scoped; avoid stuffing single-runtime methods into shared ports unless genuinely shared or optional.
- **DIP:** `core/` and `modules/` must depend on `core/ports/*` and `@signature-harness/contracts`—flag direct `node:fs`, `node:child_process`, or concrete adapter imports inside `modules/` or `core/`.
- **Product & Model Boundary:** Never read or mutate `~/.pi/agent/models.json`; hide cloud providers and keep local servers bound to `127.0.0.1`.
- **UI & Design System:** Use Deep Slate Studio semantic tokens (`--sh-*` / Tailwind theme classes) and apply `tabular-nums` to all numeric telemetry (ports, context sizes, MiB/GiB, percentages, tok/s, durations).

---

## 3. Correctness & Async State Machines
- **Multi-phase timeouts:** Give each blocking phase (process startup, lazy-load wake, model/alias swap) its own deadline so an earlier slow phase cannot starve a later phase.
- **Explicit failure on timeout/rejection:** Polling loops must track a `completed` flag and throw `ServiceUnavailableError` on expiry—never fall through with stale previous state.
- **Do not swallow actionable HTTP/RPC errors:** Inspect `res.ok` / status codes on control calls (e.g., `/v1/load`); fail fast on HTTP 4xx/5xx instead of spinning until timeout, and only retry transient network errors.
- **PATCH / partial-update semantics:** Distinguish `undefined` (not provided) from `""` (empty string) when resolving required paths or clearing optional fields.
- **Build probe error classification:** Distinguish "binary ran and exited with numeric code" (e.g. unsupported `--version`, tolerable) from spawn/permission/timeout errors (`EACCES`, `ENOEXEC`, `ENOENT`, `killed`/signal), which must return `{ valid: false }`.
- **Frontend async & modal state:** Guard async requests (config inspection, scans) with a sequence counter or `AbortController` so stale responses never overwrite newer edits; clear dependent inspection results when path inputs change, and key child form subtrees on modal open/profile ID.

---

## 4. Memory, Process & Performance Leaks
- **Map/Cache lifecycle:** Any per-PID or per-session map (`processes`, `pidCache`, subscriber sets) must be cleaned up on `exit`, `unload`, `load` catch, and connection close. Guard async cache write-backs with an active-handle check so an in-flight refresh cannot re-insert a dead entry after `unload`.
- **Expensive OS / WMI / PowerShell calls:** Narrow queries (`Get-CimInstance ... -Property ...`), coalesce concurrent refreshes with an in-flight promise map, use an appropriate TTL, never trigger refreshes for an already-dead root PID, and avoid redundant tree re-enumeration during `unload` once `killTree(rootPid)` succeeds.
- **Child process `'error'` events:** Always attach `child.once('error', ...)` immediately after `spawn()` so async `EACCES`/`ENOENT` errors never crash the Node process as unhandled `'error'` events.
- **Bounded stdio line buffers:** `stdout`/`stderr` line readers must handle `\r`-only progress updates as well as `\n`/`\r\n`, and cap buffer length (e.g., `MAX_LINE_BUFFER_CHARS`) so long single lines cannot grow unboundedly.
- **Exact orphan-recovery PID tracking:** Track the exact set of PIDs persisted to `managed_processes` and delete all of them on unload; never rely solely on a live PID cache that may shrink mid-session (which risks killing an unrelated reused OS PID on restart).

---

## 5. Security & Repo Hygiene
- **Bounded file reads:** Before `fs.readFile` on any user-supplied path, `fs.stat` it, verify `stat.isFile()`, and enforce a size cap (e.g., `<= 1 MiB`) so pasting a multi-GB model file cannot OOM the server.
- **Command & flag safety:** Keep `spawn`/`execFile` argv-only (never `shell: true` with user input), pin servers to `127.0.0.1`, and block reserved host/port/model override flags in `extraArgs` (both long and short forms if supported).
- **Schema validation at HTTP boundaries:** Validate conditional required fields (`launchMode`-dependent paths, `fixedPort` when `portMode === 'fixed'`, non-empty `ggufPath` for `llama-cpp`) at the Zod schema boundary as well as domain validators.
- **No sensitive/local artifacts:** Reject personal usernames or machine-specific paths in code/placeholders (`C:\Users\<name>\...`), and flag untracked IDE/OS/shell artifacts (`*.code-workspace`, `NUL`, temp files).

---

## 6. Test Rigor & Review Output Format
- **Test coverage ([testing.md](testing.md)):** Verify offline deterministic tests exist not only for the happy path, but also for timeouts, HTTP error responses, spawn errors, oversized files, cache coalescing/cleanup, and scanner false-positive exclusions.
- **Report format:**
  1. Lead with baseline `typecheck` / test results observed.
  2. Group findings by **Correctness**, **Memory/Process/Perf**, **Security & Hygiene**, and **Guidelines & SOLID** (ordered by severity, with clickable `file://` links).
  3. If validating another review's points, verify each point against actual callers in the repo and give an explicit verdict (`True — fix`, `Nuanced`, `False`, etc.).
  4. End with concrete prioritized action items and a brief SOLID assessment.
