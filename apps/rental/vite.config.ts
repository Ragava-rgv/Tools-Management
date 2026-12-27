import { fileURLToPath } from "node:url";
import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

const at = (p: string) => fileURLToPath(new URL(p, import.meta.url));
export default defineConfig({
  plugins: [react(), tailwindcss()],
  resolve: { alias: { "@tr/shared": at("../../packages/shared/src/index.ts"), "@tr/ui": at("../../packages/ui/src/index.ts") } },
  server: {
    port: 5181,
    // Same address for screens and API, so the login cookies work without extra settings.
    proxy: Object.fromEntries(["/auth", "/staff", "/health"].map((p) => [p, "http://localhost:8787"])),
  },
});
