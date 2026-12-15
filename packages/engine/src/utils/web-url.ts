function stripControlChars(value: string): string {
	let out = "";
	for (let i = 0; i < value.length; i++) {
		const code = value.charCodeAt(i);
		if (code >= 0x20 && code !== 0x7f) {
			out += value[i];
		}
	}
	return out;
}

/**
 * The `http:` or `https:` URL `value` names, normalized, or undefined.
 */
export function webUrl(value: string): string | undefined {
	if (!URL.canParse(value)) return undefined;
	const url = new URL(value);
	return url.protocol === "https:" || url.protocol === "http:" ? url.href : undefined;
}

export function displayUrl(value: string): string {
	return webUrl(value) ?? stripControlChars(value);
}
