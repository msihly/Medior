import pluginReact from "@vitejs/plugin-react";
import { defineConfig } from "vite";
import pluginRenderer from "vite-plugin-electron-renderer";
import pluginRendererCjsShim from "vite-plugin-electron-renderer/cjs-shim";

const EXTERNALS = ["@huggingface/transformers", "fdir", "koffi", "mongoose", "sharp"];

export default defineConfig({
  build: {
    chunkSizeWarningLimit: 4000,
    emptyOutDir: false,
    outDir: "build",
    rolldownOptions: {
      output: { format: "cjs" },
      transform: { define: { "import.meta.resolve": "undefined", "import.meta.url": "undefined" } },
    },
  },
  plugins: [
    pluginReact(),
    pluginRenderer({
      resolve: {
        ...Object.fromEntries(EXTERNALS.map((name) => [name, { type: "cjs" as const }])),
        trash: { bundle: false, type: "esm" },
      },
    }),
    pluginRendererCjsShim(),
  ],
  resolve: {
    extensions: [".tsx", ".ts", ".jsx", ".js", ".mjs", ".mts", ".json"],
    tsconfigPaths: true,
  },
  server: { port: 3333, strictPort: true },
});
