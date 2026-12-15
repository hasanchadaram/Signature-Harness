# Coding & Architecture Guidelines

## SOLID Enforcement
- **SRP:** One module, class, or hook owns one responsibility; extract helpers rather than creating God components or services.
- **OCP:** Extend via registration (`FeatureModuleRegistry`, `ToolTraceRendererRegistry`, `ServerExtensionRegistry`, `ModelRuntimeRegistry`, segregated ports) without modifying stable shell or engine code.
- **LSP:** All adapters (offline test fakes, local `node:sqlite`, `llama.cpp`, Pi RPC, Fastify/WebSocket) must honor identical port contracts, error semantics, and cancellation behavior.
- **ISP:** Keep interfaces narrow and capability-scoped (`ChatReaderPort`, `ChatWriterPort`, `ChatStreamPort`, `ModelCatalogPort`, `ModelLifecyclePort`, `VramTelemetryPort`, `VramControlPort`, and corresponding backend store/runtime ports).
- **DIP:** Depend strictly on `core/ports/*` and `@signature-harness/contracts` domain types; instantiate and wire concrete `adapters/*` only at the composition root (`server/src/index.ts` and `web/src/main.tsx`).

## Refactoring Discipline
- Actively refactor touched modules to preserve clean boundaries rather than stacking patches.
- Flag and confirm with the user before expanding scope across unrelated modules.

## Layer Boundaries
- **Contracts (`packages/contracts/`):**
  - Pure TypeScript domain types and REST/WebSocket wire protocol unions (zero runtime dependencies).
- **Backend (`server/src/`):**
  - `core/` — `RuntimeEventBus`, `ServerExtensionRegistry`, `ModelRuntimeRegistry`, segregated ports, and pure domain validators/mappers (zero adapter imports).
  - `adapters/` — Concrete `node:sqlite` storage, `llama.cpp` runtime & GGUF scanner, Windows process-tree control, `nvidia-smi` telemetry, Pi RPC subprocess pool + bundled bridge extension, and Fastify HTTP/WS host.
  - `modules/` — Isolated `ServerExtensionModule` domains (`chat`, `models`, `vram`) registering routes, WS commands, and lifecycle hooks.
  - `index.ts` — Composition root only.
- **Frontend (`web/src/`):**
  - `core/` — Re-exported domain models, segregated ports, `FeatureModuleRegistry`, `ToolTraceRendererRegistry`, and DI container.
  - `adapters/` — Concrete HTTP and WebSocket transport adapters (`tests/fakes/` holds offline test fakes).
  - `features/` — Isolated domain modules (`chat`, `models`, `vram`) registered via `FeatureModule`.
  - `shell/` — Layout shell consuming only `core/` contracts and registry contributions.
  - `shared/` — Generic UI primitives and formatters free of domain state.
