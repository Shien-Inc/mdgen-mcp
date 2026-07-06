#!/usr/bin/env node
// mdgen MCP server.
// Exposes your mdgen documents to MCP clients (Claude Desktop, Claude Code,
// Codex, ...) over stdio, authenticating with your personal access token.
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { z } from "zod";
import { createMdgenClient, MdgenApiError } from "./client.js";

// mdgen's public API (versioned). To bypass it during local development and
// hit a backend directly, set MDGEN_API_URL to its unversioned base instead.
const DEFAULT_API_URL = "https://api.mdgen.app/v1";

const apiUrl = process.env.MDGEN_API_URL ?? DEFAULT_API_URL;
const token = process.env.MDGEN_TOKEN;

if (!token) {
	console.error(
		"MDGEN_TOKEN is required. Create a token in mdgen (logged in) and set it as MDGEN_TOKEN.",
	);
	process.exit(1);
}

const client = createMdgenClient(apiUrl, token);

/** Shared tool-handler wrapper: turn thrown errors into a readable error result. */
async function run(
	fn: () => Promise<string>,
): Promise<{ content: { type: "text"; text: string }[]; isError?: boolean }> {
	try {
		return { content: [{ type: "text", text: await fn() }] };
	} catch (error) {
		const message =
			error instanceof MdgenApiError
				? error.message
				: error instanceof Error
					? error.message
					: String(error);
		return { content: [{ type: "text", text: message }], isError: true };
	}
}

const server = new McpServer({ name: "mdgen-mcp", version: "0.1.3" });

server.registerTool(
	"list_documents",
	{
		title: "List documents",
		description:
			"List the current user's saved mdgen documents (id, title, mode, updatedAt).",
		inputSchema: {},
	},
	async () =>
		run(async () => {
			const items = await client.listDocuments();
			if (items.length === 0) return "No documents.";
			return JSON.stringify(items, null, 2);
		}),
);

server.registerTool(
	"read_document",
	{
		title: "Read document",
		description: "Get the full Markdown and metadata of a document by id.",
		inputSchema: { id: z.string().describe("Document id") },
	},
	async ({ id }) =>
		run(async () => {
			const doc = await client.readDocument(id);
			return JSON.stringify(
				{
					id: doc.id,
					title: doc.title,
					mode: doc.mode,
					markdown: doc.markdown,
				},
				null,
				2,
			);
		}),
);

server.registerTool(
	"create_document",
	{
		title: "Create document",
		description:
			"Create a new mdgen document. Returns the created document id.",
		inputSchema: {
			markdown: z.string().describe("Markdown body"),
			title: z.string().optional().describe("Optional title"),
			mode: z
				.enum(["pdf", "slide"])
				.optional()
				.describe("Output mode (default: pdf)"),
		},
	},
	async ({ markdown, title, mode }) =>
		run(async () => {
			const doc = await client.createDocument({ markdown, title, mode });
			return `Created document ${doc.id}.`;
		}),
);

server.registerTool(
	"update_document",
	{
		title: "Update document",
		description:
			"Update a document by id. Only the provided fields change; others are preserved.",
		inputSchema: {
			id: z.string().describe("Document id"),
			markdown: z.string().optional().describe("New Markdown body"),
			title: z.string().optional().describe("New title"),
			mode: z.enum(["pdf", "slide"]).optional().describe("New output mode"),
		},
	},
	async ({ id, markdown, title, mode }) =>
		run(async () => {
			await client.updateDocument(id, { markdown, title, mode });
			return `Updated document ${id}.`;
		}),
);

server.registerTool(
	"delete_document",
	{
		title: "Delete document",
		description: "Delete a document by id.",
		inputSchema: { id: z.string().describe("Document id") },
	},
	async ({ id }) =>
		run(async () => {
			await client.deleteDocument(id);
			return `Deleted document ${id}.`;
		}),
);

const transport = new StdioServerTransport();
await server.connect(transport);
// The stdio server stays connected here; its lifecycle is managed by the MCP client.
