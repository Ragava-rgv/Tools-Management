import { and, asc, eq, inArray, isNull, notInArray, sql } from "drizzle-orm";
import { LOCKED_STATES, type ToolInput, type UnitState } from "@tr/shared";
import { type Db, schema } from ".";

const { tools, units } = schema;
export const PAGE = 50;

export class ToolError extends Error {
  constructor(public code: string, public detail?: string) {
    super(code);
  }
}

/** Data layer for tools and units. Every query requires the shop id. */
export const toolData = (db: Db, shopId: number) => {
  if (!Number.isInteger(shopId)) throw new Error("shopId required");
  const live = and(eq(tools.shopId, shopId), isNull(tools.deletedAt));
  const liveUnits = and(eq(units.shopId, shopId), isNull(units.deletedAt));
  const isLocked = (s: string) => LOCKED_STATES.includes(s as UnitState);

  return {
    async list(o: { q?: string; category?: string; offset?: number }) {
      const q = o.q?.trim().toLowerCase();
      const like = q ? `%${q.replace(/[%_]/g, "")}%` : null;
      const rows = await db
        .select()
        .from(tools)
        .where(
          and(
            live,
            o.category ? eq(tools.category, o.category) : undefined,
            like
              ? sql`(lower(${tools.name}) LIKE ${like} OR lower(coalesce(${tools.brand}, '')) LIKE ${like} OR lower(${tools.category}) LIKE ${like}
                  OR EXISTS (SELECT 1 FROM units u WHERE u.tool_id = ${tools.id} AND u.shop_id = ${shopId} AND u.deleted_at IS NULL AND lower(u.code) LIKE ${like}))`
              : undefined,
          ),
        )
        .orderBy(asc(tools.name), asc(tools.id))
        .limit(PAGE + 1)
        .offset(o.offset ?? 0);
      return { tools: rows.slice(0, PAGE), more: rows.length > PAGE };
    },
    async categories() {
      const r = await db.selectDistinct({ c: tools.category }).from(tools).where(live).orderBy(asc(tools.category));
      return r.map((x) => x.c);
    },
    async unitsFor(toolIds: number[]) {
      if (!toolIds.length) return [];
      return db.select().from(units).where(and(liveUnits, inArray(units.toolId, toolIds))).orderBy(asc(units.code));
    },
    async get(id: number) {
      const [t] = await db.select().from(tools).where(and(live, eq(tools.id, id)));
      return t;
    },
    async create(i: ToolInput) {
      const [t] = await db
        .insert(tools)
        .values({
          shopId, name: i.name, brand: i.brand, category: i.category, description: i.description, art: i.art,
          ratePaise: i.ratePaise, usualDepositPaise: i.usualDepositPaise, repairCostPaise: i.repairCostPaise, lowStock: i.lowStock,
        })
        .returning();
      try {
        await this.checkCodes(i.units.map((u) => u.code), []);
        await db.insert(units).values(
          i.units.map((u) => ({
            shopId, toolId: t!.id, code: u.code, purchasePricePaise: u.purchasePricePaise,
            state: (isLocked(u.state) ? "available" : u.state) as UnitState, // only rentals can hold or rent a unit
          })),
        );
      } catch (e) {
        await db.delete(tools).where(and(eq(tools.id, t!.id), eq(tools.shopId, shopId)));
        throw e instanceof ToolError ? e : new ToolError("code_in_use");
      }
      return t!.id;
    },
    /** Throws if a code repeats in the list or is used by another unit in this shop. */
    async checkCodes(codes: string[], ignoreUnitIds: number[]) {
      const dup = codes.find((c, i) => codes.indexOf(c) !== i);
      if (dup) throw new ToolError("code_in_use", dup);
      const taken = await db
        .select({ code: units.code })
        .from(units)
        .where(and(liveUnits, inArray(units.code, codes), ignoreUnitIds.length ? notInArray(units.id, ignoreUnitIds) : undefined));
      if (taken[0]) throw new ToolError("code_in_use", taken[0].code);
    },
    async update(id: number, i: ToolInput) {
      const t = await this.get(id);
      if (!t) return false;
      const existing = await db.select().from(units).where(and(liveUnits, eq(units.toolId, id)));
      const byId = new Map(existing.map((u) => [u.id, u]));
      const keepIds = i.units.flatMap((u) => (u.id ? [u.id] : []));
      if (keepIds.some((k) => !byId.has(k)) || new Set(keepIds).size !== keepIds.length) throw new ToolError("invalid_input");
      const removed = existing.filter((u) => !keepIds.includes(u.id));
      if (removed.some((u) => isLocked(u.state))) throw new ToolError("unit_in_use");
      await this.checkCodes(i.units.map((u) => u.code), existing.map((u) => u.id));

      const stmts: any[] = [
        db.update(tools).set({
          name: i.name, brand: i.brand ?? null, category: i.category, description: i.description ?? null, art: i.art,
          ratePaise: i.ratePaise, usualDepositPaise: i.usualDepositPaise, repairCostPaise: i.repairCostPaise, lowStock: i.lowStock,
        }).where(and(eq(tools.id, id), eq(tools.shopId, shopId))),
      ];
      const now = new Date().toISOString();
      for (const u of removed) stmts.push(db.update(units).set({ deletedAt: now }).where(and(eq(units.id, u.id), eq(units.shopId, shopId))));
      for (const u of i.units) {
        const cur = u.id ? byId.get(u.id) : undefined;
        const state = cur && isLocked(cur.state) ? cur.state : isLocked(u.state) ? (cur?.state ?? "available") : u.state;
        stmts.push(
          cur
            ? db.update(units).set({ code: u.code, purchasePricePaise: u.purchasePricePaise, state }).where(and(eq(units.id, cur.id), eq(units.shopId, shopId)))
            : db.insert(units).values({ shopId, toolId: id, code: u.code, purchasePricePaise: u.purchasePricePaise, state: state as UnitState }),
        );
      }
      try {
        await db.batch(stmts as [any, ...any[]]);
      } catch {
        throw new ToolError("code_in_use");
      }
      return true;
    },
    async remove(id: number): Promise<{ photoKey: string | null } | null> {
      const t = await this.get(id);
      if (!t) return null;
      const u = await db.select({ state: units.state }).from(units).where(and(liveUnits, eq(units.toolId, id)));
      if (u.some((x) => isLocked(x.state))) throw new ToolError("unit_in_use");
      const now = new Date().toISOString();
      await db.batch([
        db.update(units).set({ deletedAt: now }).where(and(eq(units.toolId, id), eq(units.shopId, shopId), isNull(units.deletedAt))),
        db.update(tools).set({ deletedAt: now, photoKey: null }).where(and(eq(tools.id, id), eq(tools.shopId, shopId))),
      ]);
      return { photoKey: t.photoKey };
    },
    async setPhotoKey(id: number, key: string) {
      await db.update(tools).set({ photoKey: key }).where(and(eq(tools.id, id), eq(tools.shopId, shopId)));
    },
    async counts() {
      return db
        .select({ state: units.state, n: sql<number>`count(*)` })
        .from(units)
        .where(liveUnits)
        .groupBy(units.state);
    },
  };
};
