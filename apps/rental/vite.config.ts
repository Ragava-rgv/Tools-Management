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
    proxy: Object.fromEntries(
      ["/auth", "/staff", "/tools", "/customers", "/health"].map((p) => [
        p,
        {
          target: "http://localhost:8787",
          // Opening a page address such as /tools in the browser gets the app, not the API.
          bypass: (req: { headers: Record<string, string | string[] | undefined> }) => (String(req.headers.accept ?? "").includes("text/html") ? "/index.html" : undefined),
        },
      ]),
    ),
  },
});
