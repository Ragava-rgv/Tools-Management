import { eq } from "drizzle-orm";
import { DEFAULT_SETTINGS, type Settings } from "@tr/shared";
import { type Db, schema } from "../db";

export async function getSettings(db: Db): Promise<Settings> {
  const [r] = await db.select().from(schema.settings).where(eq(schema.settings.key, "app"));
  if (!r) return DEFAULT_SETTINGS;
  try {
    return { ...DEFAULT_SETTINGS, ...(JSON.parse(r.value) as Partial<Settings>) };
  } catch {
    return DEFAULT_SETTINGS;
  }
}

export async function putSettings(db: Db, s: Settings) {
  const value = JSON.stringify(s);
  await db
    .insert(schema.settings)
    .values({ key: "app", value })
    .onConflictDoUpdate({ target: schema.settings.key, set: { value } });
}
