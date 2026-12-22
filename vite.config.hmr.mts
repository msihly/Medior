import path from "path";
import pluginReact from "@vitejs/plugin-react";
import { defineConfig } from "vite";
import pluginRenderer from "vite-plugin-electron-renderer";

const EXTERNALS = ["@huggingface/transformers", "fdir", "koffi", "mongoose", "sharp"];

const makeProjectRequireShim = (moduleId: string) =>
  [
    'import { createRequire } from "node:module";',
    `const _m_ = createRequire(${JSON.stringify(path.join(process.cwd(), "package.json"))})(${JSON.stringify(moduleId)});`,
    "export default _m_?.default ?? _m_;",
  ].join("\n");

export default defineConfig({
  build: {
    outDir: "build",
    rolldownOptions: { input: { app: "./index.hmr.html" } },
  },
  plugins: [
    pluginReact(),
    pluginRenderer({
      resolve: {
        ...Object.fromEntries(EXTERNALS.map((name) => [name, { type: "cjs" as const }])),
        trash: { build: async () => makeProjectRequireShim("trash"), bundle: false, type: "esm" },
      },
    }),
  ],
  resolve: {
    extensions: [".tsx", ".ts", ".jsx", ".js", ".mjs", ".mts", ".json"],
    tsconfigPaths: true,
  },
  server: {
    open: "./index.hmr.html",
    port: 3333,
    strictPort: true,
  },
});
