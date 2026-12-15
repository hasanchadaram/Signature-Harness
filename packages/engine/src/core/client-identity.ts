import { type ClientIdentity, PI_ATTRIBUTION } from "@signature-harness/ai";
import { VERSION } from "../config.ts";

/**
 * How Signature Harness requests identify to local/compatible servers.
 */
export function getClientIdentity(): ClientIdentity {
	return {
		userAgent: "detailed",
		version: VERSION,
		attribution: PI_ATTRIBUTION,
	};
}
