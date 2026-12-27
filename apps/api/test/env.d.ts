declare namespace Cloudflare {
  interface Env {
    DB: D1Database;
    PHOTOS: R2Bucket;
    TOTP_ENC_KEY: string;
    MIGRATIONS: import("@cloudflare/vitest-plugin").D1Migration[];
  }
}
