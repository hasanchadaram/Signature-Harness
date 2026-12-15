# Signature Harness (v0.1.0)

Local-first AI coding and model-orchestration workbench built around an embedded, TUI-free, in-process agent engine (forked from `@earendil-works/pi` `v1.10.0`), paired with managed local `llama.cpp` and `Basalt` runtimes, live NVIDIA VRAM telemetry, and a React web UI.

## Key Characteristics (0.1.0)

- **In-Process Forked Engine:** `@signature-harness/engine`, `@signature-harness/agent-core`, `@signature-harness/ai`, `@signature-harness/mcp`, and `@signature-harness/codemode` run directly inside the Fastify/WebSocket server (`server/`). No `pi --mode rpc` child processes and no loopback bridge extensions are spawned.
- **Web UI First & Cloud-Free Core:** Upstream `pi-tui`, cloud provider catalogs, OAuth subscription logins, and cloud vendor SDKs are removed. `@signature-harness/ai` retains `openai-completions` and `ApiRegistry` (`@signature-harness/ai/compat`) so future BYOK providers can be re-enabled cleanly if needed.
- **Clean-Break Storage:**
  - User agent config, custom extensions, skills, and binaries live in `~/.signature-harness` (override via `SIGNATURE_HARNESS_AGENT_DIR`).
  - App database (`harness.sqlite3`) and isolated engine JSONL session files (`sessions/`) live in `%LOCALAPPDATA%\Signature Harness` on Windows (or `~/.local/share/Signature Harness` elsewhere; override via `SIGNATURE_HARNESS_DATA_DIR`).
- **Managed Local Runtimes & VRAM:** Register builds and profiles for `llama.cpp` and `Basalt`, load/unload models dynamically in memory without reading or writing `models.json`, and monitor live NVIDIA GPU memory and per-process VRAM attribution.

## Workspace Layout

- `packages/schema`, `packages/telemetry`, `packages/ai`, `packages/agent-core`, `packages/mcp`, `packages/codemode`, `packages/engine`: Forked local-first engine stack.
- `packages/contracts`: Shared TypeScript REST, WebSocket, model, VRAM, and chat contracts (`@signature-harness/contracts`).
- `server`: Fastify HTTP + WebSocket server, SQLite stores, runtime managers (`llama.cpp`, `Basalt`), VRAM telemetry, run scheduler, and in-process engine session pool (`@signature-harness/server`).
- `web`: React + Vite web workbench UI (`signature-harness-web`).
- `docs/architecture/lld-v0.1.0.md`: System architecture, SOLID boundaries, and Phase 2 Always-On / Sub-Agent extension seams.

## Common Commands

```bash
npm run build        # Build all engine packages, contracts, server, and web UI
npm run typecheck    # Typecheck engine packages, contracts, server, and web UI
npm run test         # Build engine/contracts and run all server + web Vitest suites
npm run dev:server   # Start Fastify server in watch mode
npm run dev:web      # Start Vite web dev server
npm run start        # Run built server (serves REST API, WS, and built web UI)
```

## Environment Variables

- `SIGNATURE_HARNESS_PORT`: HTTP/WS port (default `8765`).
- `SIGNATURE_HARNESS_HOST`: Bind host (default `127.0.0.1`).
- `SIGNATURE_HARNESS_ALLOWED_HOSTS`: Comma-separated extra allowed `Host` header values.
- `SIGNATURE_HARNESS_DATA_DIR`: Override SQLite and session storage directory.
- `SIGNATURE_HARNESS_AGENT_DIR`: Override user extensions/skills/bin directory (default `~/.signature-harness`).
- `SIGNATURE_HARNESS_WORKSPACE`: Override default coding workspace directory.
- `SIGNATURE_HARNESS_SCAN_DIRS`: Path-delimited directories scanned for GGUF / Basalt models and builds.

## Notices & Attribution

See [LICENSE](LICENSE) and [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md) for MIT license terms and upstream Pi `v1.10.0` attribution.
