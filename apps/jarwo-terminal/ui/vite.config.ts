import { fileURLToPath } from "node:url";
import { defineConfig } from "vite";

const page = (name: string) => fileURLToPath(new URL(`./${name}.html`, import.meta.url));

// The Jarwo Terminal window. Output is embedded into the exe by
// tauri.conf.json `build.frontendDist`.
const src = (dir: string) => fileURLToPath(new URL(`./src/${dir}`, import.meta.url));

export default defineConfig({
  clearScreen: false,
  // Import aliases, the same as tsconfig.json `paths` (docs/ARCHITECTURE.md).
  resolve: {
    alias: { "@app": src("app"), "@shared": src("shared"), "@domains": src("domains"), "@dev": src("dev") },
  },
  // The browser fixture (tests/canvas.html) fetches design assets as the app's backend does
  // (design_assets.rs): the same two hosts, dev server only, never in the built app.
  server: {
    proxy: {
      "/asset-proxy/raw": { target: "https://raw.githubusercontent.com", changeOrigin: true, rewrite: (p) => p.replace(/^\/asset-proxy\/raw/, "") },
      "/asset-proxy/openverse": { target: "https://api.openverse.org", changeOrigin: true, rewrite: (p) => p.replace(/^\/asset-proxy\/openverse/, "") },
    },
  },
  build: {
    outDir: "dist",
    emptyOutDir: true,
    target: "es2022",
    rollupOptions: { input: { terminal: page("terminal") } },
  },
});
