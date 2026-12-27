import { defineConfig } from "vite";

// Classic scripts that must keep stable names and load
// synchronously or by URL contract: the pre-paint head
// script, the service worker, and the sqlite worker.
// One IIFE build per entry, selected by ENTRY.
const entries: Record<string, string> = {
  "shell-head": "src/head.ts",
  sw: "src/sw.ts",
  "sqlite-worker": "src/sqlite-worker.ts",
};
const entry =
  (globalThis as { process?: { env: Record<string, string> } }).process?.env.ENTRY ?? "shell-head";

export default defineConfig({
  publicDir: false,
  build: {
    outDir: "../deploy/cloudflare-pages/dist",
    emptyOutDir: false,
    sourcemap: true,
    rollupOptions: { external: [/^\.\/sqlite\//] },
    lib: {
      entry: { [entry]: entries[entry] },
      formats: ["iife"],
      name: "neonpolisShell",
      fileName: () => `${entry}.js`,
    },
  },
});
