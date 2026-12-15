import * as bundledAgentCore from "@signature-harness/agent-core";
import * as bundledAiModels from "@signature-harness/ai/models";
import * as bundledTypebox from "typebox";
import * as bundledTypeboxCompile from "typebox/compile";
import * as bundledTypeboxValue from "typebox/value";
import * as bundledEngine from "../../index.ts";
import * as bundledAiExtensionView from "./pi-ai-extension-view.ts";

/** Modules available to extensions in source and bundled runtimes. */
export const VIRTUAL_MODULES: Record<string, unknown> = {
	typebox: bundledTypebox,
	"typebox/compile": bundledTypeboxCompile,
	"typebox/value": bundledTypeboxValue,
	"@sinclair/typebox": bundledTypebox,
	"@sinclair/typebox/compile": bundledTypeboxCompile,
	"@sinclair/typebox/value": bundledTypeboxValue,
	"@signature-harness/agent-core": bundledAgentCore,
	"@signature-harness/ai": bundledAiExtensionView,
	"@signature-harness/ai/compat": bundledAiExtensionView,
	"@signature-harness/ai/models": bundledAiModels,
	"@signature-harness/engine": bundledEngine,
};
