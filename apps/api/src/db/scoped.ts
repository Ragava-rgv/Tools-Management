import { and, eq, ne, sql } from "drizzle-orm";
import { type Db, schema } from ".";

const { users, shops, activity } = schema;

/**
 * Data layer for shop tables. Every function requires shopId, which callers
 * take from the session. Do not query shop tables outside this file.
 */
export const shopData = (db: Db, shopId: number) => {
  if (!Number.isInteger(shopId)) throw new Error("shopId required");
  return {
    async getShop() {
      const [s] = await db.select().from(shops).where(eq(shops.id, shopId));
      return s;
    },
    async listStaff() {
      return db
        .select({ id: users.id, name: users.name, mobile: users.mobile, role: users.role, status: users.status })
        .from(users)
        .where(eq(users.shopId, shopId));
    },
    async getStaff(id: number) {
      const [u] = await db
        .select()
        .from(users)
        .where(and(eq(users.shopId, shopId), eq(users.id, id)));
      return u;
    },
    /** Adds a user only if the shop is under its user limit. One statement, so it is race-safe. */
    async addStaff(name: string, mobile: string) {
      const r = await db.run(sql`
        INSERT INTO users (shop_id, role, name, mobile, status, created_at)
        SELECT ${shopId}, 'user', ${name}, ${mobile}, 'pending', ${new Date().toISOString()}
        WHERE (SELECT COUNT(*) FROM users WHERE shop_id = ${shopId} AND status != 'disabled')
              < (SELECT user_limit FROM shops WHERE id = ${shopId})`);
      return r.meta.changes === 1 ? Number(r.meta.last_row_id) : null;
    },
    async enableStaff(id: number) {
      const r = await db.run(sql`
        UPDATE users SET status = 'active'
        WHERE id = ${id} AND shop_id = ${shopId} AND role = 'user' AND status = 'disabled'
          AND password_hash IS NOT NULL
          AND (SELECT COUNT(*) FROM users WHERE shop_id = ${shopId} AND status != 'disabled')
              < (SELECT user_limit FROM shops WHERE id = ${shopId})`);
      return r.meta.changes === 1;
    },
    async disableStaff(id: number) {
      const r = await db
        .update(users)
        .set({ status: "disabled" })
        .where(and(eq(users.id, id), eq(users.shopId, shopId), ne(users.role, "admin")))
        .returning({ id: users.id });
      return r.length === 1;
    },
    async log(userId: number, action: string, record?: string) {
      await db.insert(activity).values({ shopId, userId, action, record });
    },
  };
};
