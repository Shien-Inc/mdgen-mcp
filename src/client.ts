// Thin client for the mdgen external API (/v1), authenticated with a personal
// access token (Bearer). Auth and data isolation are enforced by the API;
// this module only performs HTTP calls and formats errors. `baseUrl` must
// already include the API version prefix (e.g. https://api.mdgen.app/v1).

export type DocumentMode = "pdf" | "slide";

export interface MdgenDocument {
	id: string;
	title: string;
	markdown: string;
	mode: DocumentMode;
	settings: string | null;
	createdAt?: string;
	updatedAt?: string;
}

/** Lightweight view for listings (does not include the document body). */
export interface DocumentSummary {
	id: string;
	title: string;
	mode: DocumentMode;
	updatedAt?: string;
}

export interface CreateInput {
	markdown: string;
	title?: string;
	mode?: DocumentMode;
}

export interface UpdatePatch {
	markdown?: string;
	title?: string;
	mode?: DocumentMode;
}

/** API error carrying the HTTP status and a human-readable message. */
export class MdgenApiError extends Error {
	constructor(
		readonly status: number,
		message: string,
	) {
		super(message);
		this.name = "MdgenApiError";
	}
}

function humanMessage(
	status: number,
	detail: string,
	retryAfter?: string | null,
): string {
	switch (status) {
		case 401:
			return "Authentication failed. Check that MDGEN_TOKEN is a valid mdgen access token.";
		case 404:
			return "Document not found (it may not exist or belong to another user).";
		case 422:
			return "Limit reached (documents are capped at 50 per user).";
		case 429:
			return `Rate limit exceeded.${
				retryAfter ? ` Try again in ${retryAfter}s.` : " Please wait and retry."
			}`;
		default:
			return `mdgen API error (${status})${detail ? `: ${detail}` : ""}`;
	}
}

export interface MdgenClient {
	listDocuments(): Promise<DocumentSummary[]>;
	readDocument(id: string): Promise<MdgenDocument>;
	createDocument(input: CreateInput): Promise<MdgenDocument>;
	updateDocument(id: string, patch: UpdatePatch): Promise<void>;
	deleteDocument(id: string): Promise<void>;
}

export function createMdgenClient(
	baseUrl: string,
	token: string,
	fetchImpl: typeof fetch = fetch,
): MdgenClient {
	const base = baseUrl.replace(/\/$/, "");

	async function request(path: string, init?: RequestInit): Promise<Response> {
		const res = await fetchImpl(`${base}${path}`, {
			...init,
			headers: {
				authorization: `Bearer ${token}`,
				"content-type": "application/json",
				...init?.headers,
			},
		});
		if (!res.ok) {
			let detail = "";
			try {
				const body = (await res.json()) as { error?: string; code?: string };
				detail = body.error ?? body.code ?? "";
			} catch {
				// non-JSON error body
			}
			const retryAfter =
				res.status === 429 ? res.headers.get("retry-after") : null;
			throw new MdgenApiError(
				res.status,
				humanMessage(res.status, detail, retryAfter),
			);
		}
		return res;
	}

	return {
		async listDocuments() {
			const data = (await (await request("/documents")).json()) as {
				items: MdgenDocument[];
			};
			return data.items.map((d) => ({
				id: d.id,
				title: d.title,
				mode: d.mode,
				updatedAt: d.updatedAt,
			}));
		},

		async readDocument(id) {
			return (
				await request(`/documents/${encodeURIComponent(id)}`)
			).json() as Promise<MdgenDocument>;
		},

		async createDocument(input) {
			const res = await request("/documents", {
				method: "POST",
				body: JSON.stringify({
					markdown: input.markdown,
					title: input.title ?? "",
					mode: input.mode ?? "pdf",
				}),
			});
			return res.json() as Promise<MdgenDocument>;
		},

		// Change only the provided fields. The API's PUT overwrites every field,
		// so read the current document and merge, preserving fields left unset
		// (prevents wiping title/mode).
		async updateDocument(id, patch) {
			const current = (await (
				await request(`/documents/${encodeURIComponent(id)}`)
			).json()) as MdgenDocument;
			await request(`/documents/${encodeURIComponent(id)}`, {
				method: "PUT",
				body: JSON.stringify({
					title: patch.title ?? current.title,
					markdown: patch.markdown ?? current.markdown,
					mode: patch.mode ?? current.mode,
					settings: current.settings ?? undefined,
				}),
			});
		},

		async deleteDocument(id) {
			await request(`/documents/${encodeURIComponent(id)}`, {
				method: "DELETE",
			});
		},
	};
}
