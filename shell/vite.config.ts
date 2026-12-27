import { defineConfig } from "vite";

export default defineConfig({
  build: {
    outDir: "../deploy/cloudflare-pages/dist",
    emptyOutDir: false,
    sourcemap: true,
    rollupOptions: {
      input: { main: "index.html" },
      output: {
        entryFileNames: "assets/[name]-[hash].js",
        chunkFileNames: "assets/[name]-[hash].js",
        assetFileNames: "assets/[name]-[hash][extname]",
      },
    },
  },
});
