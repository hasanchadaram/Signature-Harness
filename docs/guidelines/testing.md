# Testing & Verification Guidelines

## Test Design Principles
- **Mirrored structure:** Mirror `src/` boundaries (`server/tests/core/`, `adapters/`, `modules/`; `web/tests/core/`, `adapters/`, `features/`). Split by feature; avoid monolithic test files.
- **Offline determinism:** Normal tests must run offline without a GPU, live `llama-server.exe`, or real LLM weights using fakes, temporary/in-memory `node:sqlite`, or mock adapters.
- **Contract parity (LSP):** Validate shared port behavior once via reusable contract/adapter suites executed against deterministic fakes and real HTTP/WS/SQLite adapters.
- **Thin E2E / Live Smoke:** Keep ~85%+ of coverage in fast unit, component, and module integration tests; reserve live checks for verifying real `pi --mode rpc`, `nvidia-smi`, and local GGUF loading.
- **Targeted-first iteration:** Because features and backends are isolated behind extension contracts, prefer running only the tests scoped to the touched module, folder, or dependency graph during active development instead of running the full test suite on every edit.

## Targeted Test Commands

Run from `C:\AI\Signature-Harness-1.0.0`:

- **Dependency-graph targeting (`test:related`):** Runs only test files whose static import graph touches the modified source file(s):
  ```powershell
  npm --prefix server run test:related -- src/modules/models/modelLifecycleService.ts
  npm --prefix web run test:related -- src/features/models/hooks/useModelsManager.ts
  # Or via root workspace shortcuts:
  npm run test:server:related src/modules/chat/chatService.ts
  npm run test:web:related src/features/chat/hooks/useChatSession.ts
  ```
- **Module / extension folder or file targeting:** Directly target a single feature, module, or adapter directory:
  ```powershell
  npm --prefix server run test -- tests/modules/models.test.ts
  npm --prefix server run test -- tests/adapters/pi
  npm --prefix web run test -- tests/features/chat.test.tsx
  ```
- **Git-diff targeting (`test:changed`):** Runs tests affected by uncommitted git changes:
  ```powershell
  npm run test:changed
  npm run test:server:changed
  npm run test:web:changed
  ```

## 3-Tier Execution Cadence & Escalation Rules
- **Tier 1 — Iteration (every feature/extension edit):**
  - Run workspace typecheck (`npm --workspace @signature-harness/server run typecheck` or `npm --workspace signature-harness-web run typecheck`) and targeted tests (`test:related`, `test:changed`, or a module/feature test path). Only run `npm run build:contracts` when files under `packages/contracts/` changed.
- **Tier 2 — Contract & Boundary (shared-layer edits):**
  - When touching `packages/contracts/`, `core/`, `shared/`, `shell/`, or `transport/`, run `npm run typecheck` and impacted contract + module/feature suites (or `test:changed`).
- **Tier 3 — Full Suite & Build (milestones):**
  - Run `npm run typecheck`, `npm run test`, and `npm run build` from `C:\AI\Signature-Harness-1.0.0` at milestone completion or before final sign-off.

## Reporting
- Always report the exact commands executed, their pass/fail scope, and anything that remains unverified.
