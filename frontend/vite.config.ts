import path from "node:path";
import tailwindcss from "@tailwindcss/vite";
import { tanstackRouter } from "@tanstack/router-plugin/vite";
import react from "@vitejs/plugin-react";
import { defineConfig, lazyPlugins } from "vite-plus";

// https://viteplus.dev/config/
export default defineConfig({
  fmt: { ignorePatterns: ["src/routeTree.gen.ts"] },
  lint: {
    plugins: ["react", "typescript", "oxc"],
    // Generated (routeTree) and shadcn-vendored files are not ours to lint.
    ignorePatterns: ["src/routeTree.gen.ts", "src/components/ui/**", "src/hooks/use-mobile.ts"],
    rules: {
      "react/rules-of-hooks": "error",
      // TanStack file routes export `Route` next to their components by design.
      "react/only-export-components": "off",
      "vite-plus/prefer-vite-plus-imports": "error",
    },
    options: { typeAware: true, typeCheck: true },
    jsPlugins: [{ name: "vite-plus", specifier: "vite-plus/oxlint-plugin" }],
  },
  resolve: {
    alias: { "@": path.resolve(import.meta.dirname, "./src") },
  },
  server: {
    port: 5173,
    // The System Design page imports ../docs/specs/*.md (outside this package) at build time.
    fs: { allow: [".."] },
    // Dev proxy: the browser talks to one origin; Vite forwards API + websocket traffic to Django.
    proxy: {
      // The short form ("/api": "http://…") rewrites the Host header to localhost:8000. Django then
      // finds the browser's Origin (localhost:5173) isn't its own and refuses to refresh the
      // sign-in token (spec 0017). Kept as is, development matches production's single origin.
      "/api": { target: "http://localhost:8000", changeOrigin: false },
      "/ws": { target: "ws://localhost:8000", ws: true },
    },
  },
  plugins: lazyPlugins(() => [
    {
      // Vite only watches its own root, plus files it has already imported. Without this, a spec
      // added to ../docs/specs after `vp dev` started never reaches the import.meta.glob on the
      // System Design page until the server restarts.
      name: "watch-specs",
      configureServer(server) {
        server.watcher.add(path.resolve(import.meta.dirname, "../docs/specs"));
      },
    },
    // Must come before react(): generates src/routeTree.gen.ts from src/routes/.
    tanstackRouter({ target: "react", autoCodeSplitting: true }),
    react(),
    tailwindcss(),
  ]),
});
