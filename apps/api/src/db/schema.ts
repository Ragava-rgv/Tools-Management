import { index, integer, sqliteTable, text, uniqueIndex } from "drizzle-orm/sqlite-core";

const now = () => new Date().toISOString();

export const plans = sqliteTable("plans", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  name: text("name").notNull(),
  pricePaise: integer("price_paise").notNull(),
  months: integer("months").notNull(),
  userLimit: integer("user_limit").notNull().default(3),
  deviceLimit: integer("device_limit").notNull().default(2),
});

export const shops = sqliteTable(
  "shops",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    shopCode: text("shop_code").notNull(),
    name: text("name").notNull(),
    phone: text("phone"),
    city: text("city"),
    gstNumber: text("gst_number"),
    planId: integer("plan_id").references(() => plans.id),
    userLimit: integer("user_limit").notNull().default(3),
    accessUntil: text("access_until").notNull(), // YYYY-MM-DD, Asia/Kolkata
    isTrial: integer("is_trial", { mode: "boolean" }).notNull().default(true),
    blockedAt: text("blocked_at"),
    blockReason: text("block_reason"),
    createdAt: text("created_at").notNull().$defaultFn(now),
  },
  (t) => [uniqueIndex("shops_code_uq").on(t.shopCode)],
);

export const users = sqliteTable(
  "users",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    shopId: integer("shop_id").references(() => shops.id), // null for the owner
    role: text("role", { enum: ["owner", "admin", "user"] }).notNull(),
    name: text("name").notNull(),
    mobile: text("mobile").notNull(),
    status: text("status", { enum: ["pending", "active", "disabled"] }).notNull().default("pending"),
    passwordHash: text("password_hash"),
    totpSecretEnc: text("totp_secret_enc"), // owner only, AES-GCM encrypted
    createdAt: text("created_at").notNull().$defaultFn(now),
  },
  (t) => [uniqueIndex("users_mobile_uq").on(t.mobile), index("users_shop_idx").on(t.shopId)],
);

export const sessions = sqliteTable(
  "sessions",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    userId: integer("user_id").notNull().references(() => users.id),
    accessHash: text("access_hash").notNull(),
    accessExpiresAt: integer("access_expires_at").notNull(), // epoch ms
    refreshHash: text("refresh_hash").notNull(),
    prevRefreshHash: text("prev_refresh_hash"),
    expiresAt: integer("expires_at").notNull(), // refresh expiry, epoch ms
    device: text("device").notNull(),
    createdAt: text("created_at").notNull().$defaultFn(now),
    revokedAt: text("revoked_at"),
  },
  (t) => [
    uniqueIndex("sessions_access_uq").on(t.accessHash),
    index("sessions_refresh_idx").on(t.refreshHash),
    index("sessions_prev_refresh_idx").on(t.prevRefreshHash),
    index("sessions_user_idx").on(t.userId),
  ],
);

export const setupLinks = sqliteTable(
  "setup_links",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    userId: integer("user_id").notNull().references(() => users.id),
    tokenHash: text("token_hash").notNull(),
    expiresAt: integer("expires_at").notNull(),
    usedAt: text("used_at"),
  },
  (t) => [uniqueIndex("setup_links_hash_uq").on(t.tokenHash)],
);

export const activity = sqliteTable(
  "activity",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    shopId: integer("shop_id"),
    userId: integer("user_id"),
    action: text("action").notNull(),
    record: text("record"),
    createdAt: text("created_at").notNull().$defaultFn(now),
  },
  (t) => [index("activity_shop_idx").on(t.shopId, t.createdAt)],
);

/** Login lockout and request limits. key = "login:<mobile>" or "ip:<addr>". */
export const rateLimits = sqliteTable("rate_limits", {
  key: text("key").primaryKey(),
  count: integer("count").notNull().default(0),
  windowStart: integer("window_start").notNull(),
  lockedUntil: integer("locked_until"),
});

/** Plan payments and setup fees. Shop name and plan are copied in, so history stays if a shop is deleted. */
export const subscriptionPayments = sqliteTable(
  "subscription_payments",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    shopId: integer("shop_id"), // no foreign key on purpose
    shopCode: text("shop_code").notNull(),
    shopName: text("shop_name").notNull(),
    kind: text("kind", { enum: ["plan", "setup"] }).notNull(),
    planName: text("plan_name"),
    periods: integer("periods").notNull().default(1),
    amountPaise: integer("amount_paise").notNull(),
    method: text("method").notNull(),
    reference: text("reference"),
    paidOn: text("paid_on").notNull(),
    createdAt: text("created_at").notNull().$defaultFn(now),
  },
  (t) => [index("sub_pay_date_idx").on(t.paidOn), index("sub_pay_shop_idx").on(t.shopCode)],
);

export const settings = sqliteTable("settings", {
  key: text("key").primaryKey(),
  value: text("value").notNull(), // JSON
});
