import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";

export const workspaceSourcePaths = {
	telemetryIndex: fileURLToPath(new URL("./packages/telemetry/src/index.ts", import.meta.url)),
	telemetryTesting: fileURLToPath(new URL("./packages/telemetry/src/testing/index.ts", import.meta.url)),
	schemaIndex: fileURLToPath(new URL("./packages/schema/src/index.ts", import.meta.url)),
	schemaFormats: fileURLToPath(new URL("./packages/schema/src/formats/index.ts", import.meta.url)),
	mcpIndex: fileURLToPath(new URL("./packages/mcp/src/index.ts", import.meta.url)),
	mcpConfigSchema: fileURLToPath(new URL("./packages/mcp/src/config-schema.ts", import.meta.url)),
	mcpOAuth: fileURLToPath(new URL("./packages/mcp/src/oauth/index.ts", import.meta.url)),
	mcpTesting: fileURLToPath(new URL("./packages/mcp/src/testing/index.ts", import.meta.url)),
	aiIndex: fileURLToPath(new URL("./packages/ai/src/index.ts", import.meta.url)),
	aiCompat: fileURLToPath(new URL("./packages/ai/src/compat.ts", import.meta.url)),
	aiModels: fileURLToPath(new URL("./packages/ai/src/models.ts", import.meta.url)),
	aiApi: fileURLToPath(new URL("./packages/ai/src/api", import.meta.url)),
	aiProviders: fileURLToPath(new URL("./packages/ai/src/providers", import.meta.url)),
	aiUtils: fileURLToPath(new URL("./packages/ai/src/utils", import.meta.url)),
	agentIndex: fileURLToPath(new URL("./packages/agent-core/src/index.ts", import.meta.url)),
	codemodeIndex: fileURLToPath(new URL("./packages/codemode/src/index.ts", import.meta.url)),
	codemodeDeclarations: fileURLToPath(new URL("./packages/codemode/src/declarations.ts", import.meta.url)),
	codemodeDiscovery: fileURLToPath(new URL("./packages/codemode/src/discovery.ts", import.meta.url)),
	codemodeSource: fileURLToPath(new URL("./packages/codemode/src/source.ts", import.meta.url)),
	engineIndex: fileURLToPath(new URL("./packages/engine/src/index.ts", import.meta.url)),
} as const;

export default defineConfig({
	resolve: {
		alias: [
			{ find: /^@signature-harness\/telemetry$/, replacement: workspaceSourcePaths.telemetryIndex },
			{ find: /^@signature-harness\/telemetry\/testing$/, replacement: workspaceSourcePaths.telemetryTesting },
			{ find: /^@signature-harness\/schema$/, replacement: workspaceSourcePaths.schemaIndex },
			{ find: /^@signature-harness\/schema\/formats$/, replacement: workspaceSourcePaths.schemaFormats },
			{ find: /^@signature-harness\/mcp$/, replacement: workspaceSourcePaths.mcpIndex },
			{ find: /^@signature-harness\/mcp\/config-schema$/, replacement: workspaceSourcePaths.mcpConfigSchema },
			{ find: /^@signature-harness\/mcp\/oauth$/, replacement: workspaceSourcePaths.mcpOAuth },
			{ find: /^@signature-harness\/mcp\/testing$/, replacement: workspaceSourcePaths.mcpTesting },
			{ find: /^@signature-harness\/ai$/, replacement: workspaceSourcePaths.aiIndex },
			{ find: /^@signature-harness\/ai\/compat$/, replacement: workspaceSourcePaths.aiCompat },
			{ find: /^@signature-harness\/ai\/models$/, replacement: workspaceSourcePaths.aiModels },
			{ find: /^@signature-harness\/ai\/utils\/(.+)$/, replacement: `${workspaceSourcePaths.aiUtils}/$1.ts` },
			{ find: /^@signature-harness\/ai\/api\/(.+)$/, replacement: `${workspaceSourcePaths.aiApi}/$1.ts` },
			{ find: /^@signature-harness\/ai\/providers\/(.+)$/, replacement: `${workspaceSourcePaths.aiProviders}/$1.ts` },
			{ find: /^@signature-harness\/agent-core$/, replacement: workspaceSourcePaths.agentIndex },
			{ find: /^@signature-harness\/codemode$/, replacement: workspaceSourcePaths.codemodeIndex },
			{ find: /^@signature-harness\/codemode\/declarations$/, replacement: workspaceSourcePaths.codemodeDeclarations },
			{ find: /^@signature-harness\/codemode\/discovery$/, replacement: workspaceSourcePaths.codemodeDiscovery },
			{ find: /^@signature-harness\/codemode\/source$/, replacement: workspaceSourcePaths.codemodeSource },
			{ find: /^@signature-harness\/engine$/, replacement: workspaceSourcePaths.engineIndex },
		],
	},
});
