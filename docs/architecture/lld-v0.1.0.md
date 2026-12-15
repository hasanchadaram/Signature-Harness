# Signature Harness v0.1.0 — Low-Level Design

## 1. Architecture Overview

Signature Harness `0.1.0` embeds a slimmed, TUI-free, local-first fork of the Pi coding-agent engine directly inside the Fastify + WebSocket backend (`@signature-harness/server`). Each chat prompt executes in-process via `AgentSession` over explicit SOLID port interfaces, while model binaries (`llama.cpp` and `Basalt`) and GPU telemetry remain managed by the host server.

```mermaid
flowchart TD
    WebUI["React Web UI (web/)"]
    HttpWs["Fastify HTTP + WebSocket Hub (server/)"]
    ChatSvc["ChatService (modules/chat)"]
    RunMgr["RunManagerPort / RunManager"]
    Sched["InferenceSchedulerPort / LocalInferenceScheduler"]
    Pool["EngineSessionPoolPort / InProcessEnginePool"]
    Sess["EngineSessionPort / InProcessEngineSession"]
    Mapper["EngineTurnEventMapper"]
    Engine["@signature-harness/engine (AgentSession + mcp + codemode + tool_search)"]
    AI["@signature-harness/ai (openai-completions + ApiRegistry)"]
    ModelSvc["ModelLifecycleService (llama.cpp + Basalt)"]
    VramSvc["VramService (nvidia-smi telemetry)"]
    Store["SqliteChatStore (harness.sqlite3 + sessions/*.jsonl)"]

    WebUI <-->|"REST + WS Commands/Events"| HttpWs
    HttpWs --> ChatSvc
    HttpWs --> ModelSvc
    HttpWs --> VramSvc
    ChatSvc --> RunMgr
    ChatSvc --> Sched
    ChatSvc --> Pool
    ChatSvc --> Store
    Sched -->|"Reads ActiveModelStatus"| ModelSvc
    Pool --> Sess
    Sess --> Mapper
    Sess --> Engine
    Engine --> AI
    AI -->|"POST /v1/chat/completions"| ModelSvc
```

## 2. Clean-Break Storage & Config Boundaries

- **Agent Extensions, Skills, and Binaries:** `~/.signature-harness` (`SIGNATURE_HARNESS_AGENT_DIR`), intentionally isolated from any legacy `~/.pi/agent` directory.
- **Application State & Sessions:** `~/.signature-harness/data` (`SIGNATURE_HARNESS_DATA_DIR`), holding `harness.sqlite3` and per-chat `sessions/*.jsonl` transcripts managed by `SessionManager`, kept separate from legacy `%LOCALAPPDATA%\Signature Harness` directories.
- **No `models.json` Mutation:** `InProcessEnginePool` instantiates `ModelRuntime` with `InMemoryCredentialStore` and `InMemoryModelsStore` (`modelsPath: null`, `allowModelNetwork: false`). Active local runtime handles are synced purely in memory on every turn.

## 3. Core SOLID Contracts

| Port / Interface | Primary Implementation | Responsibility |
| --- | --- | --- |
| `InferenceSchedulerPort` | `LocalInferenceScheduler` | Converts `ActiveModelCoordinatorPort.getActiveStatus()` into a Harness-owned `EngineModelDescriptor` (`openai-completions`, normalized `/v1` base URL, `apiModelId` support for Basalt, vision/reasoning flags — zero `@signature-harness/ai` dependency in `core/`) and gates execution via `acquireInferenceSlot()`. |
| `RunManagerPort` (extends `BusyGuard`) | `RunManager` | Owns active run lifecycle (`startRun`, `finishRun`), bounded event replay buffer (`maxReplayEvents`), interactive UI prompt waiters (`waiting_for_input`), and hierarchical `parentRunId` -> child run cancellation (`cancelRun`, `cancelChatRun`, `cancelAll`). |
| `EngineSessionPoolPort` & `EngineSessionPort` | `InProcessEnginePool`, `InProcessEngineSession`, `EngineTurnEventMapper` | Manages pooled `AgentSession` instances with LRU eviction, idle reaping, `ExtensionUIContext` dialog/status bridging, explicit `cwd` scoping, hot-swapped `syncModel()`, and `runTurn()` encapsulating throttled `AgentSessionEvent` -> `ChatStreamEvent` translation inside `adapters/engine/` (zero `@signature-harness/engine` dependency in `core/` or `modules/`). |
| `ServerExtensionModule`, `RouteRegistrar`/`WsCommandRegistrar` (`transportPort.ts`), `ModelRuntimeAdapter` & `ConfigInspectableRuntimeAdapter` (`runtimePort.ts`) | `ServerExtensionRegistry`, `ModelRuntimeRegistry` | Allows server feature modules and runtime adapters (`llama-cpp`, `basalt`, where `BasaltConfigInspectableAdapter` is segregated from `ModelRuntimeAdapter`) to compose cleanly against HTTP/WS transport registrars, `RuntimeEventBus`, and `EngineSessionPool`. |

## 4. Stripped Scope & Future Re-Enablement

- **Removed:** `pi-tui`, terminal renderers, CLI/RPC/Bun sub-modes, upstream updater scripts, OAuth subscription login flows, bundled cloud model catalogs, and heavy cloud SDKs (`@anthropic-ai/sdk`, `@aws-sdk/*`, `@google/genai`).
- **Preserved Edge:** Overflow handling, message transformation, `openai-completions` reasoning extraction, compaction, `SessionManager` tree persistence, file mutation queue (`withFileMutationQueue`), edit-diff formatting, truncation, Windows PowerShell tool execution, and built-in `codemode`, `tool_search`, and `mcp` extensions.
- **BYOK Future Path:** `ApiRegistry` (`registerApiProvider`, `getApiProvider`, `unregisterApiProviders`) in `@signature-harness/ai/compat` stays intact, so additional wire APIs or BYOK credentials can be registered without re-introducing static catalogs or `models.json`.

## 5. Phase 2 Extension Seams (Already Present in v0.1.0)

1. **Always-On Automations / Background Triggers:**
   - `RunTrigger` already distinguishes `'user' | 'subagent' | 'schedule' | 'event'`.
   - `RunManager.recordEvent()` and `getReplayEvents()` preserve in-flight turn history so WebSocket clients connecting after a background start can catch up cleanly.
   - `ChatService.reconcileInterruptedRuns()` reconciles unclosed streaming assistant messages on server startup after crashes or restarts.
2. **Sub-Agent Flows:**
   - `StartRunInput.parentRunId` registers child runs under a root run so cancelling a parent run cascades abort signals and prompt cancellations across all descendants.
   - `InferenceSchedulerPort.acquireInferenceSlot()` provides the admission/serialization chokepoint for multi-agent scheduling against local single-GPU runtimes.
