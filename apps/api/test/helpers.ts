import { env } from "cloudflare:workers";
import { app } from "../src/index";
import { encryptText, hashPassword } from "../src/lib/crypto";
import { newTotpSecret, totpNow } from "../src/lib/totp";

export const PW = "correct-horse-battery";
export const OWNER_MOBILE = "9000000001";

export async function resetDb() {
  const objs = await env.PHOTOS.list();
  if (objs.objects.length) await env.PHOTOS.delete(objs.objects.map((o) => o.key));
  for (const t of ["activity", "setup_links", "sessions", "customers", "units", "tools", "users", "shops", "plans", "rate_limits"]) {
    await env.DB.prepare(`DELETE FROM ${t}`).run();
  }
}

let ipCounter = 0;
export async function call(
  method: string,
  path: string,
  opts: { body?: unknown; token?: string; headers?: Record<string, string> } = {},
) {
  const headers: Record<string, string> = {
    "x-client": "app",
    "cf-connecting-ip": `10.0.${Math.floor(ipCounter / 250)}.${ipCounter++ % 250}`,
    ...opts.headers,
  };
  if (opts.token) headers.authorization = `Bearer ${opts.token}`;
  if (opts.body !== undefined) headers["content-type"] = "application/json";
  const res = await app.request(
    path,
    { method, headers, body: opts.body !== undefined ? JSON.stringify(opts.body) : undefined },
    env,
  );
  const json = (await res.json().catch(() => ({}))) as any;
  return { status: res.status, json, res };
}

export async function seedOwner() {
  const secret = newTotpSecret();
  await env.DB.prepare(
    "INSERT INTO users (role, name, mobile, status, password_hash, totp_secret_enc, created_at) VALUES ('owner','Owner',?,'active',?,?,?)",
  )
    .bind(OWNER_MOBILE, await hashPassword(PW), await encryptText(secret, env.TOTP_ENC_KEY), new Date().toISOString())
    .run();
  return secret;
}

export async function loginOwner(secret: string) {
  const r = await call("POST", "/auth/login", {
    body: { mobile: OWNER_MOBILE, password: PW, totp: totpNow(secret), device: "test" },
  });
  if (r.status !== 200) throw new Error("owner login failed " + r.status);
  return r.json.accessToken as string;
}

export async function login(mobile: string, device = "test") {
  return call("POST", "/auth/login", { body: { mobile, password: PW, device } });
}

export async function completeSetup(token: string) {
  return call("POST", "/auth/setup", { body: { token, password: PW } });
}

/** Creates a shop through the owner API and finishes the admin's setup. */
export async function makeShop(ownerToken: string, name: string, adminMobile: string) {
  const r = await call("POST", "/owner/shops", {
    token: ownerToken,
    body: { name, adminName: `${name} Admin`, mobile: adminMobile },
  });
  if (r.status !== 201) throw new Error("make shop failed " + r.status);
  await completeSetup(r.json.setupToken);
  const l = await login(adminMobile);
  return { shopId: r.json.shopId as number, shopCode: r.json.shopCode as string, adminToken: l.json.accessToken as string };
}

export async function addUser(adminToken: string, name: string, mobile: string) {
  const r = await call("POST", "/staff", { token: adminToken, body: { name, mobile } });
  if (r.status !== 201) return { status: r.status, json: r.json };
  await completeSetup(r.json.setupToken);
  const l = await login(mobile);
  return { status: 201, id: r.json.id as number, token: l.json.accessToken as string, json: r.json };
}
