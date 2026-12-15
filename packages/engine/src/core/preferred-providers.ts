/** Preferred providers and their display order. */
export const PREFERRED_PROVIDER_IDS: readonly string[] = ["signature-local"];

export function isPreferredProvider(providerId: string): boolean {
	return PREFERRED_PROVIDER_IDS.includes(providerId);
}

export function compareProviders(a: { id: string; name: string }, b: { id: string; name: string }): number {
	const rankA = preferredRank(a.id);
	const rankB = preferredRank(b.id);
	if (rankA !== rankB) return rankA - rankB;
	return a.name.localeCompare(b.name);
}

function preferredRank(providerId: string): number {
	const index = PREFERRED_PROVIDER_IDS.indexOf(providerId);
	return index === -1 ? PREFERRED_PROVIDER_IDS.length : index;
}
