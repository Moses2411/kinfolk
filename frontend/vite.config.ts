import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

// The API is served by FastAPI. In development the Vite dev server proxies
// /api (and /docs) to the backend; in production the FastAPI process serves
// this app's build output directly.
export default defineConfig({
  plugins: [react()],
  build: {
    outDir: "dist",
    emptyOutDir: true,
    sourcemap: false,
  },
  server: {
    port: 5173,
    proxy: {
      "/api": "http://localhost:8000",
      "/docs": "http://localhost:8000",
      "/redoc": "http://localhost:8000",
      "/openapi.json": "http://localhost:8000",
    },
  },
});
