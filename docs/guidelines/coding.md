# Coding & Architecture Guidelines

## SOLID Enforcement
- **SRP:** One module, class, or hook owns one responsibility; extract helpers rather than creating God components or services.
- **OCP:** Extend via registration (`FeatureModuleRegistry`, `ToolTraceRendererRegistry`, `ServerExtensionRegistry`, `ModelRuntimeRegistry`, segregated ports) without modifying stable shell or engine code.
- **LSP:** All adapters (offline test fakes, local `node:sqlite`, `llama.cpp`, `Basalt`, in-process `@signature-harness/engine`, Fastify/WebSocket) must honor identical port contracts, error semantics, and cancellation behavior.
- **ISP:** Keep interfaces narrow and capability-scoped (`ChatReaderPort`, `ChatWriterPort`, `ChatStreamPort`, `ModelCatalogPort`, `ModelLifecyclePort`, `VramTelemetryPort`, `VramControlPort`, and corresponding backend store/runtime ports).
- **DIP:** Depend strictly on `core/ports/*` and `@signature-harness/contracts` domain types; instantiate and wire concrete `adapters/*` only at the composition root (`server/src/index.ts` and `web/src/main.tsx`).

## Refactoring Discipline
- Actively refactor touched modules to preserve clean boundaries rather than stacking patches.
- Flag and confirm with the user before expanding scope across unrelated modules.
