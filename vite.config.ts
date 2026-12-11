import tailwindcss from "@tailwindcss/vite";
import vue from "@vitejs/plugin-vue";
import { fileURLToPath, URL } from "node:url";
import { defineConfig } from "vite";
import { VitePWA } from "vite-plugin-pwa";
import wasm from "vite-plugin-wasm";

export default defineConfig({
  plugins: [
    wasm(), vue(), tailwindcss(),
    VitePWA({
      manifest: false,
      injectRegister: false,
      workbox: {
        cacheId: "magicalgirl-sh",
        // Both SQLite workers and the SQLite/Kitoken WASM must survive a cold offline start.
        globPatterns: [
          "index.html", "site.webmanifest", "assets/*.{js,css,wasm,woff2,svg}",
          "logo.png", "android-chrome-*.png", "apple-touch-icon.png", "favicon*",
        ],
        maximumFileSizeToCacheInBytes: 5 * 1024 * 1024,
        navigateFallbackAllowlist: [/^\/(?:index\.html)?(?:\?|$)/],
        runtimeCaching: [{
          urlPattern: ({ sameOrigin, request, url }) =>
            sameOrigin && request.destination === "image" && !url.search &&
            /^\/assets\/[^/]+-[\w-]{8}\.png$/.test(url.pathname),
          handler: "CacheFirst",
          options: {
            cacheName: "magicalgirl-sh-art",
            expiration: { maxEntries: 32, purgeOnQuotaError: true },
          },
        }],
      },
    }),
  ],
  resolve: {
    alias: {
      "@": fileURLToPath(new URL("./src", import.meta.url)),
    },
  },
  server: {
    port: 4173,
    headers: {
      "Cross-Origin-Embedder-Policy": "require-corp",
      "Cross-Origin-Opener-Policy": "same-origin",
    },
    proxy: {
      "/music": {
        target: "https://tyrdamn.cc.cd",
        changeOrigin: true,
      },
    },
  },
  preview: {
    headers: {
      "Cross-Origin-Embedder-Policy": "require-corp",
      "Cross-Origin-Opener-Policy": "same-origin",
    },
  },
});
