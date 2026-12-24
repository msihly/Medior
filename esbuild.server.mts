import { build } from "esbuild";
import path from "path";
import { SERVER_EXTERNALS } from "./scripts/externals.mts";

const isMinified = process.env.MINIFY === "true";

(async () => {
  await build({
    alias: { medior: path.resolve("medior") },
    bundle: true,
    entryPoints: [
      "medior/_generated/server/index.ts",
      "medior/server/api-process.ts",
      "medior/server/audio-process.ts",
      "medior/server/db-process.ts",
      "medior/server/face-process.ts",
      "medior/server/image-process.ts",
      "medior/server/main.ts",
      "medior/server/pdf-process.ts",
      "medior/server/search-index-process.ts",
      "medior/server/socket-process.ts",
      "medior/server/transcription-process.ts",
      "medior/server/translation-process.ts",
      "medior/server/vector-process.ts",
      "medior/server/visual-process.ts",
    ],
    external: SERVER_EXTERNALS,
    format: "cjs",
    jsx: "transform",
    keepNames: isMinified,
    minify: isMinified,
    outbase: "medior",
    outdir: "extraResources/medior",
    platform: "node",
    target: "node24",
    tsconfig: "medior/server/tsconfig.build.json",
  });
})();
