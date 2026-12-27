/**
 * One-time owner setup. No default password exists.
 *   pnpm owner:create -- --mobile 9876543210 --name "Your Name" [--remote]
 * Needs TOTP_ENC_KEY in the environment (same value as the Worker secret).
 * Prints the authenticator secret once. Save it in your authenticator app now.
 */
import { spawnSync } from "node:child_process";
import readline from "node:readline";
import { normalizeMobile, passwordSchema } from "@tr/shared";
import { encryptText, hashPassword } from "../src/lib/crypto";
import { newTotpSecret, totpUri } from "../src/lib/totp";

const arg = (n: string) => {
  const i = process.argv.indexOf(`--${n}`);
  return i > -1 ? process.argv[i + 1] : undefined;
};
const remote = process.argv.includes("--remote");
const mobile = normalizeMobile(arg("mobile") ?? "");
const name = (arg("name") ?? "").trim();
const key = process.env.TOTP_ENC_KEY;
if (!mobile || name.length < 2 || !key) {
  console.error('Usage: TOTP_ENC_KEY=... pnpm owner:create -- --mobile 98xxxxxxxx --name "Name" [--remote]');
  process.exit(1);
}

const rl = readline.createInterface({ input: process.stdin, output: process.stdout, terminal: Boolean(process.stdin.isTTY) });
let prompting = false;
(rl as any)._writeToOutput = (t: string) => { if (!prompting || t.includes(':')) process.stdout.write(t); };
const lines: string[] = [];
let waiter: ((l: string) => void) | null = null;
rl.on('line', (l) => (waiter ? ((w) => { waiter = null; w(l); })(waiter) : lines.push(l)));
function askHidden(q: string): Promise<string> {
  process.stdout.write(q);
  prompting = true;
  return new Promise((resolve) => {
    const done = (l: string) => { prompting = false; process.stdout.write('\n'); resolve(l); };
    if (lines.length) done(lines.shift()!); else waiter = done;
  });
}

function d1(sql: string): any {
  const args = ["wrangler", "d1", "execute", "DB", remote ? "--remote" : "--local", "--json", "--command", sql];
  const wrangler = new URL("../../../node_modules/wrangler/bin/wrangler.js", import.meta.url).pathname.replace(/^\/(\w:)/, "$1");
  const r = spawnSync(process.execPath, [wrangler, ...args.slice(1)], { encoding: "utf8" });
  if (r.status !== 0) { console.error(r.stderr || r.stdout); process.exit(1); }
  return JSON.parse(r.stdout);
}

const existing = d1("SELECT COUNT(*) AS n FROM users WHERE role = 'owner'");
if (existing[0].results[0].n > 0) { console.error("An owner already exists. Nothing changed."); process.exit(1); }

const pw = await askHidden("Choose owner password (10+ characters): ");
const check = passwordSchema.safeParse(pw);
if (!check.success) { console.error(check.error.issues[0]?.message); process.exit(1); }
if (pw !== (await askHidden("Repeat password: "))) { console.error("Passwords differ."); process.exit(1); }

rl.close();
const secret = newTotpSecret();
const esc = (s: string) => s.replace(/'/g, "''");
d1(
  `INSERT INTO users (role, name, mobile, status, password_hash, totp_secret_enc, created_at) VALUES ('owner', '${esc(name)}', '${mobile}', 'active', '${await hashPassword(pw)}', '${await encryptText(secret, key)}', '${new Date().toISOString()}')`,
);
console.log("\nOwner created.");
console.log("Add this to your authenticator app now. It is shown only once:");
console.log("  Secret:", secret);
console.log("  URI:   ", totpUri(secret, name));
