import { describe, expect, it, vi } from "vitest";
import { createMdgenClient, MdgenApiError } from "./client.js";

function jsonResponse(body: unknown, status = 200): Response {
	return new Response(JSON.stringify(body), {
		status,
		headers: { "content-type": "application/json" },
	});
}

const TOKEN = "mdgen_test";
const BASE = "https://api.example.com";

describe("createMdgenClient", () => {
	it("Bearer トークンと正しい URL でリクエストする", async () => {
		const fetchMock = vi.fn().mockResolvedValue(jsonResponse({ items: [] }));
		const client = createMdgenClient(BASE, TOKEN, fetchMock);
		await client.listDocuments();

		const [url, init] = fetchMock.mock.calls[0];
		expect(url).toBe("https://api.example.com/api/documents");
		expect((init.headers as Record<string, string>).authorization).toBe(
			`Bearer ${TOKEN}`,
		);
	});

	it("list は本文を含まない軽量ビューを返す", async () => {
		const fetchMock = vi.fn().mockResolvedValue(
			jsonResponse({
				items: [
					{
						id: "d1",
						title: "T",
						markdown: "# big",
						mode: "pdf",
						settings: null,
						updatedAt: "2026-07-04",
					},
				],
			}),
		);
		const client = createMdgenClient(BASE, TOKEN, fetchMock);
		const items = await client.listDocuments();
		expect(items).toEqual([
			{ id: "d1", title: "T", mode: "pdf", updatedAt: "2026-07-04" },
		]);
		expect(items[0]).not.toHaveProperty("markdown");
	});

	it("update は既存を読んで未指定フィールドを保持する", async () => {
		const fetchMock = vi
			.fn()
			// 1回目: read（現在値）
			.mockResolvedValueOnce(
				jsonResponse({
					id: "d1",
					title: "Keep",
					markdown: "old",
					mode: "slide",
					settings: "{}",
				}),
			)
			// 2回目: PUT
			.mockResolvedValueOnce(jsonResponse({ success: true }));
		const client = createMdgenClient(BASE, TOKEN, fetchMock);
		await client.updateDocument("d1", { markdown: "new" });

		const putBody = JSON.parse(fetchMock.mock.calls[1][1].body as string);
		expect(putBody.markdown).toBe("new");
		expect(putBody.title).toBe("Keep"); // 保持
		expect(putBody.mode).toBe("slide"); // 保持
	});

	it("401 は認証エラーメッセージの MdgenApiError", async () => {
		const fetchMock = vi
			.fn()
			.mockResolvedValue(jsonResponse({ code: "UNAUTHORIZED" }, 401));
		const client = createMdgenClient(BASE, TOKEN, fetchMock);
		await expect(client.listDocuments()).rejects.toMatchObject({
			status: 401,
		});
		await expect(client.listDocuments()).rejects.toBeInstanceOf(MdgenApiError);
	});

	it("404 / 422 も status 付きで投げる", async () => {
		const notFound = createMdgenClient(
			BASE,
			TOKEN,
			vi.fn().mockResolvedValue(jsonResponse({ code: "NOT_FOUND" }, 404)),
		);
		await expect(notFound.readDocument("x")).rejects.toMatchObject({
			status: 404,
		});
	});

	it("429 は Retry-After を含む rate limit メッセージ", async () => {
		const res = new Response(JSON.stringify({ code: "RATE_LIMITED" }), {
			status: 429,
			headers: { "content-type": "application/json", "retry-after": "42" },
		});
		const client = createMdgenClient(
			BASE,
			TOKEN,
			vi.fn().mockResolvedValue(res),
		);
		await expect(client.listDocuments()).rejects.toMatchObject({
			status: 429,
			message: expect.stringContaining("42"),
		});
	});
});
