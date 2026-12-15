export function getProviderLoginHelp(): string {
	return "Load a local model profile on the Models page in Signature Harness.";
}

export function formatNoModelsAvailableMessage(): string {
	return `No local model is loaded. ${getProviderLoginHelp()}`;
}

export function formatNoModelSelectedMessage(): string {
	return `No model selected. ${getProviderLoginHelp()}`;
}

export function formatNoApiKeyFoundMessage(provider: string): string {
	return `No API credentials configured for ${provider === "unknown" ? "the selected model" : provider}.`;
}
