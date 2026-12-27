import { Hono } from "hono";
import { HTTPException } from "hono/http-exception";
import { auth } from "./routes/auth";
import { owner } from "./routes/owner";
import { staff } from "./routes/staff";
import { tools } from "./routes/tools";
import { customers } from "./routes/customers";
import { csrf } from "./middleware";
import type { AppEnv } from "./types";

export const app = new Hono<AppEnv>();

app.use("*", csrf);
app.use("*", async (c, next) => {
  await next();
  c.header("Cache-Control", "no-store");
  c.header("X-Content-Type-Options", "nosniff");
});

app.get("/health", (c) => c.json({ ok: true }));
app.route("/auth", auth);
app.route("/owner", owner);
app.route("/staff", staff);
app.route("/tools", tools);
app.route("/customers", customers);

// Errors carry only a short code. Never log bodies, tokens, passwords or ID numbers.
app.onError((err, c) => {
  if (err instanceof HTTPException) return c.json({ error: err.message }, err.status);
  console.error("unhandled", err.name);
  return c.json({ error: "server_error" }, 500);
});
app.notFound((c) => c.json({ error: "not_found" }, 404));

export default app;
