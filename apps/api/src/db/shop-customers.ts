import { and, asc, eq, gte, isNull, lt, or, sql } from "drizzle-orm";
import { type IdType } from "@tr/shared";
import { type Db, schema } from ".";

const { customers } = schema;
export const PAGE = 50;

/** Data layer for customers. Every query requires the shop id. */
export const customerData = (db: Db, shopId: number) => {
  if (!Number.isInteger(shopId)) throw new Error("shopId required");
  const live = and(eq(customers.shopId, shopId), isNull(customers.deletedAt));
  /** Prefix match that can use an index: value >= q AND value < q + high character. */
  const prefix = (col: any, q: string) => and(gte(col, q), lt(col, q + "\uffff"));

  return {
    /** Search by mobile, ID number or the start of the name. Each part uses an index. */
    async list(o: { q?: string; offset?: number }) {
      const q = o.q?.trim();
      let where = live;
      if (q) {
        const digits = q.replace(/[\s+-]/g, "").replace(/^91(?=\d{10}$)/, "");
        const id = q.replace(/[\s-]/g, "").toUpperCase();
        const parts = [prefix(customers.nameLower, q.toLowerCase())];
        if (/^\d{3,}$/.test(digits)) parts.push(prefix(customers.mobile, digits), prefix(customers.idNumber, digits));
        if (/^[A-Z]{3}\d{0,7}$/.test(id)) parts.push(prefix(customers.idNumber, id));
        where = and(live, or(...parts));
      }
      const rows = await db
        .select()
        .from(customers)
        .where(where)
        .orderBy(asc(customers.nameLower), asc(customers.id))
        .limit(PAGE + 1)
        .offset(o.offset ?? 0);
      return { customers: rows.slice(0, PAGE), more: rows.length > PAGE };
    },
    async get(id: number) {
      const [c] = await db.select().from(customers).where(and(live, eq(customers.id, id)));
      return c;
    },
    /** Another customer in this shop with the same mobile or ID number. */
    async findDuplicate(o: { mobile: string; idNumber?: string; excludeId?: number }) {
      const [c] = await db
        .select()
        .from(customers)
        .where(
          and(
            live,
            o.excludeId ? sql`${customers.id} != ${o.excludeId}` : undefined,
            o.idNumber ? or(eq(customers.mobile, o.mobile), eq(customers.idNumber, o.idNumber)) : eq(customers.mobile, o.mobile),
          ),
        )
        .limit(1);
      return c;
    },
    async create(v: {
      name: string; mobile: string; altMobile?: string; idType: IdType; idNumber: string; address: string;
      workSite?: string; referencePerson?: string; note?: string; createdBy: number;
    }) {
      const [c] = await db
        .insert(customers)
        .values({ ...v, shopId, nameLower: v.name.toLowerCase(), agreedAt: new Date().toISOString() })
        .returning();
      return c!;
    },
    async update(id: number, v: Partial<typeof customers.$inferInsert>) {
      const r = await db
        .update(customers)
        .set(v)
        .where(and(eq(customers.id, id), eq(customers.shopId, shopId), isNull(customers.deletedAt)))
        .returning({ id: customers.id });
      return r.length === 1;
    },
    async setPhotoKey(id: number, side: "front" | "back", key: string | null) {
      await db
        .update(customers)
        .set(side === "front" ? { frontKey: key } : { backKey: key })
        .where(and(eq(customers.id, id), eq(customers.shopId, shopId)));
    },
    /** Soft delete. The ID photos are removed by the caller, and the ID number is blanked. */
    async remove(id: number) {
      const r = await db
        .update(customers)
        .set({
          deletedAt: new Date().toISOString(), frontKey: null, backKey: null,
          idNumber: `deleted-${id}`, mobile: `deleted-${id}`, altMobile: null, address: "", note: null,
        })
        .where(and(eq(customers.id, id), eq(customers.shopId, shopId), isNull(customers.deletedAt)))
        .returning({ id: customers.id });
      return r.length === 1;
    },
  };
};
