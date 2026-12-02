import { fileURLToPath } from "node:url";
import { defineConfig } from "vite";

const page = (name: string) => fileURLToPath(new URL(`./${name}.html`, import.meta.url));

// The Jarwo Terminal window. Output is embedded into the exe by
// tauri.conf.json `build.frontendDist`.
export default defineConfig({
  clearScreen: false,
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
