import pluginReact from "@vitejs/plugin-react";
import { defineConfig } from "vite";
import pluginRenderer from "vite-plugin-electron-renderer";
import pluginRendererCjsShim from "vite-plugin-electron-renderer/cjs-shim";

const EXTERNALS = ["@huggingface/transformers", "fdir", "koffi", "mongoose", "sharp"];

export default defineConfig({
  build: {
    emptyOutDir: false,
    minify: false,
    outDir: "build",
    rolldownOptions: {
      output: { format: "cjs" },
      transform: { define: { "import.meta.resolve": "undefined", "import.meta.url": "undefined" } },
    },
    sourcemap: true,
    watch: {
      include: ["medior/**/*"],
    },
  },
  define: {
    "process.env.BUILD_DEV": true,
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
  resolve: { tsconfigPaths: true },
});
