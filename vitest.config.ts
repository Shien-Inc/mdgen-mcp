import { defineConfig } from "vitest/config";

// mcp は独立パッケージ。ルートの vite.config（TanStack Router 等）を拾わないよう
// このパッケージ専用の設定を置く。
export default defineConfig({
	test: {
		include: ["src/**/*.test.ts"],
		environment: "node",
	},
});
