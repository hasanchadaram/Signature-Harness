# Signature Harness 0.1.0 Guidelines

## Core Invariants
- Inspect the codebase first; never follow requests blindly. On non-trivial ambiguity or architectural tradeoffs, interview one question at a time via `ask_question` with a recommendation.
- **Design before coding:** Before writing code, read the nearest similar module and follow its patterns; check whether the capability already exists somewhere (reuse or extract shared logic rather than duplicating). Propose features or refactors only after verifying current behavior in the code.
- **Sanity-check results before reporting:** Validate telemetry, benchmark, and load-time numbers against earlier runs and hardware expectations (run-to-run spread, size-vs-speed plausibility); report anything odd with its suspected cause rather than a clean number.
- **Don't write tools nobody asked for:** No speculative helper scripts, utilities, or drive-by refactors beyond the requested scope.
- **No force-pushes or amends:** Always make new commits; never rewrite published history.
- Enforce **SOLID** (SRP, OCP, LSP, ISP, DIP) end-to-end and report brief concrete SOLID proof citing touched modules/interfaces after code changes.
- **Product scope:** Local-first coding and building workbench embedding our forked in-process agent engine (`@signature-harness/engine`, `@signature-harness/agent-core`, `@signature-harness/ai`, `@signature-harness/mcp`, `@signature-harness/codemode` — sharing `~/.signature-harness` extensions, skills, and MCP while isolating UI sessions under `%LOCALAPPDATA%\Signature Harness\sessions`) paired with Harness-managed local **`llama.cpp` and `Basalt` builds/profiles** and live **VRAM telemetry**.
- **Model boundary:** Never read or mutate `models.json`; keep cloud provider catalogs and OAuth subscription flows stripped (`@signature-harness/ai` exposes `openai-completions` + `ApiRegistry`), and inject active local runtime models dynamically in memory via `InferenceSchedulerPort` and `EngineSessionPort.syncModel`.
- **Targeted testing:** During modular/extension iteration, run targeted module- or dependency-scoped tests (`test:server:related`, `test:server:changed`, `test:web:related`, or specific test paths) rather than the full suite every time; escalate to shared-boundary or full-suite runs only on shared-contract edits or milestones per [docs/guidelines/testing.md](docs/guidelines/testing.md).

## Read Before Acting
| When | Read |
| --- | --- |
| Designing, writing, or refactoring code | [docs/guidelines/coding.md](docs/guidelines/coding.md) |
| Adding or running tests / verification | [docs/guidelines/testing.md](docs/guidelines/testing.md) |
| Reviewing diffs, PRs, or post-change quality | [docs/guidelines/review.md](docs/guidelines/review.md) |
| Building or editing UI | [DESIGN_SYSTEM.md](DESIGN_SYSTEM.md) |
| Reviewing system architecture & extension points | [docs/architecture/lld-v0.1.0.md](docs/architecture/lld-v0.1.0.md) |
