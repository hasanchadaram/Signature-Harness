import type { KnownProvider, ProviderEnv } from "./types.ts";
import { getProviderEnvValue } from "./utils/provider-env.ts";

function getApiKeyEnvVars(provider: string): readonly string[] | undefined {
	const envMap: Record<string, string | readonly string[]> = {
		openai: "OPENAI_API_KEY",
		"signature-local": "SIGNATURE_HARNESS_LOCAL_API_KEY",
	};
	const envVars = envMap[provider];
	return typeof envVars === "string" ? [envVars] : envVars;
}

export function findEnvKeys(provider: KnownProvider, env?: ProviderEnv): string[] | undefined {
	const envVars = getApiKeyEnvVars(provider);
	if (!envVars) return undefined;
	const found = envVars.filter((envVar) => !!getProviderEnvValue(envVar, env));
	return found.length > 0 ? found : undefined;
}

export function getEnvApiKey(provider: KnownProvider, env?: ProviderEnv): string | undefined {
	const envKeys = findEnvKeys(provider, env);
	if (envKeys?.[0]) {
		return getProviderEnvValue(envKeys[0], env);
	}
	return undefined;
}
