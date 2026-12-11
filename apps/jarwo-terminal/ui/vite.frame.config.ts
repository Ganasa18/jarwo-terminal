// What plugin pages load from Jarwo (src/plugin-frame): two scripts of their
// own in dist/plugin-frame, built after the window. `--mode frame` is the
// classic script with `window.orca`, `--mode orca` the `orca` module.
import { fileURLToPath } from "node:url";
import { defineConfig } from "vite";

const at = (path: string) => fileURLToPath(new URL(path, import.meta.url));

export default defineConfig(({ mode }) => ({
  clearScreen: false,
  publicDir: false,
  define: { "process.env.NODE_ENV": '"production"' },
  resolve: { alias: { "@shared": at("./src/shared"), "@domains": at("./src/domains") } },
  build: {
    outDir: "dist/plugin-frame",
    emptyOutDir: false,
    target: "es2022",
    lib: { entry: at(`./src/plugin-frame/${mode}.ts`), name: "jarwoFrame", formats: [mode === "frame" ? "iife" : "es"], fileName: () => `${mode}.js` },
  },
}));
