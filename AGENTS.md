# Development rules

## Core Invariants
- Inspect the codebase first; never follow requests blindly. On non-trivial ambiguity or architectural tradeoffs, interview one question at a time via `ask_question` through /grill-with-doc skill with a recommendation.
- **Design before coding:** Before writing code, read the nearest similar module and follow its patterns; check whether the capability already exists somewhere (reuse or extract shared logic rather than duplicating). Propose features or refactors only after verifying current behavior in the code. If you deviate, say why.
- **Sanity-check results before reporting:** Validate telemetry, benchmark, and load-time numbers against earlier runs and hardware expectations (run-to-run spread, size-vs-speed plausibility); report anything odd with its suspected cause rather than a clean number.
- **Don't write tools nobody asked for:** No speculative helper scripts, utilities, or drive-by refactors beyond the requested scope.
- **No force-pushes or amends:** Always make new commits; never rewrite published history.
- Enforce **SOLID** (SRP, OCP, LSP, ISP, DIP) end-to-end and report brief concrete SOLID proof citing touched modules/interfaces after code changes.
- **Targeted testing:** During modular/extension iteration, run targeted module- or dependency-scoped tests (`test:server:related`, `test:server:changed`, `test:web:related`, or specific test paths) rather than the full suite every time; escalate to shared-boundary or full-suite runs only on shared-contract edits or milestones per [docs/guidelines/testing.md](docs/guidelines/testing.md).

## Coversation Style
- Keep answers short and concise
- No emojis in commits, issues, PR comments, or code
- No fluff or cheerful filler text (e.g., "Thanks @user" not "Thanks so much @user!")
- Technical prose only, be direct
- Use concise, clear, simple language. Define unavoidable jargon before using it.
- Explain non-trivial designs and problems as: problem, concrete example or short trace, then solution. State why the solution is necessary and distinguish it from optional complexity.
- Prefer concrete behavior and small illustrations over abstract summaries, dense terminology, or unexplained lists of changes.
- When the user asks a question, answer it first before making edits or running implementation commands.
- When responding to user feedback or an analysis, explicitly say whether you agree or disagree before saying what you changed.

## Read Before Acting
| When | Read |
| --- | --- |
| Designing, writing, or refactoring code | [docs/guidelines/coding.md](docs/guidelines/coding.md) |
| Adding or running tests / verification | [docs/guidelines/testing.md](docs/guidelines/testing.md) |
| Reviewing diffs, PRs, or post-change quality | [docs/guidelines/review.md](docs/guidelines/review.md) |
| Building or editing UI | [DESIGN_SYSTEM.md](DESIGN_SYSTEM.md) |
| Reviewing system architecture & extension points | [docs/architecture/lld-v0.1.0.md](docs/architecture/lld-v0.1.0.md) |
