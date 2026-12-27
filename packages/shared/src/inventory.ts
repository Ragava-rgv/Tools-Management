import { z } from "zod";
import { ID_TYPES, isValidId, normalizeId } from "./idcheck";
import { mobileSchema } from "./schemas";

export const UNIT_STATES = ["available", "held", "on_rent", "repair", "lost"] as const;
export type UnitState = (typeof UNIT_STATES)[number];
/** States only the rental flow may set. An admin cannot change or remove such a unit. */
export const LOCKED_STATES: UnitState[] = ["held", "on_rent"];

export const ART_NAMES = ["Drill", "Grinder", "Saw", "Generator", "Mixer", "Ladder", "Hammer", "Toolbox"] as const;

export const unitCodeSchema = z
  .string()
  .trim()
  .transform((v) => v.toUpperCase())
  .pipe(z.string().regex(/^[A-Z0-9][A-Z0-9-]{0,29}$/, "Use letters, numbers and dashes, like DRILL-01"));

const paise = z.number().int().min(0).max(100_000_000_00);

export const toolSchema = z.object({
  name: z.string().trim().min(2).max(100),
  brand: z.string().trim().max(100).optional(),
  category: z.string().trim().min(1).max(60).default("Other"),
  description: z.string().trim().max(300).optional(),
  art: z.enum(ART_NAMES).default("Toolbox"),
  ratePaise: paise.refine((n) => n > 0, "Enter the rent per day"),
  usualDepositPaise: paise.default(0),
  repairCostPaise: paise.default(0),
  lowStock: z.number().int().min(0).max(1000).default(1),
  units: z
    .array(
      z.object({
        id: z.number().int().positive().optional(),
        code: unitCodeSchema,
        /** null means the price is missing. */
        purchasePricePaise: paise.nullable().default(null),
        state: z.enum(["available", "repair", "lost", "held", "on_rent"]).default("available"),
      }),
    )
    .min(1, "Add at least one unit")
    .max(200),
});
export type ToolInput = z.infer<typeof toolSchema>;

const optionalMobile = z.preprocess((v) => (v === "" || v == null ? undefined : v), mobileSchema.optional());

export const customerSchema = z
  .object({
    name: z.string().trim().min(2).max(100),
    mobile: mobileSchema,
    altMobile: optionalMobile,
    idType: z.enum(ID_TYPES),
    /** Leave out on edit to keep the saved number. */
    idNumber: z.string().trim().max(30).optional(),
    address: z.string().trim().min(3).max(300),
    workSite: z.string().trim().max(200).optional(),
    referencePerson: z.string().trim().max(200).optional(),
    note: z.string().trim().max(300).optional(),
    agreed: z.literal(true, { error: "The customer must agree to keep the ID" }),
  })
  .superRefine((v, ctx) => {
    if (v.idNumber === undefined) return;
    if (!isValidId(v.idType, normalizeId(v.idType, v.idNumber))) {
      ctx.addIssue({
        code: "custom",
        path: ["idNumber"],
        message: v.idType === "Aadhaar" ? "This Aadhaar number is not correct" : "A voter ID has 3 letters and 7 digits, like ABC1234567",
      });
    }
  });

export const colourOverrideSchema = z.object({
  colour: z.enum(["green", "yellow", "red"]).nullable(),
  reason: z.string().trim().max(200).optional(),
}).refine((v) => v.colour === null || (v.reason && v.reason.length >= 3), { message: "Enter a reason", path: ["reason"] });
