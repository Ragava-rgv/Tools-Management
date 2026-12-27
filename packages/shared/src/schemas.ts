import { z } from "zod";

/** Mobile: 10 digits starting 6-9. Accepts +91 and spaces. Returns the 10 digits. */
export function normalizeMobile(input: string): string | null {
  let s = input.replace(/[\s-]/g, "");
  if (s.startsWith("+91")) s = s.slice(3);
  return /^[6-9]\d{9}$/.test(s) ? s : null;
}

export const mobileSchema = z.string().transform((v, ctx) => {
  const m = normalizeMobile(v);
  if (!m) {
    ctx.addIssue({ code: "custom", message: "Enter a 10 digit mobile number" });
    return z.NEVER;
  }
  return m;
});

export const passwordSchema = z.string().min(10, "Use at least 10 characters").max(128, "Too long");

export const loginSchema = z.object({
  mobile: mobileSchema,
  password: z.string().min(1).max(128),
  totp: z.string().regex(/^\d{6}$/).optional(),
  device: z.string().min(1).max(100).default("unknown"),
});

export const setupSchema = z.object({
  token: z.string().min(20).max(200),
  password: passwordSchema,
  device: z.string().min(1).max(100).default("unknown"),
});

const date = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);

export const newShopSchema = z.object({
  name: z.string().min(2).max(100),
  adminName: z.string().min(2).max(100),
  mobile: mobileSchema,
  city: z.string().max(100).optional(),
  gstNumber: z.string().max(20).optional(),
  planId: z.number().int().positive().optional(),
  /** Shop users allowed, not counting the admin. Defaults to the plan's. */
  shopUsers: z.number().int().min(0).max(50).optional(),
  trialDays: z.number().int().min(0).max(90).optional(),
});

export const shopEditSchema = z.object({
  name: z.string().min(2).max(100),
  adminName: z.string().min(2).max(100),
  mobile: mobileSchema,
  city: z.string().max(100).optional(),
  gstNumber: z.string().max(20).optional(),
  planId: z.number().int().positive().nullable(),
  shopUsers: z.number().int().min(0).max(50),
  accessUntil: date,
});

export const newStaffSchema = z.object({ name: z.string().min(2).max(100), mobile: mobileSchema });

export const paymentSchema = z.object({
  /** null = setup fee only. The access date does not change. */
  planId: z.number().int().positive().nullable(),
  /** How many plan periods this payment covers. */
  count: z.number().int().min(1).max(24).default(1),
  amountPaise: z.number().int().positive().max(100_000_000_00),
  method: z.enum(["UPI", "Cash", "Bank transfer", "Other"]),
  reference: z.string().max(100).optional(),
  paidOn: date,
});

export const planSchema = z.object({
  name: z.string().min(2).max(60),
  pricePaise: z.number().int().positive().max(100_000_000_00),
  months: z.number().int().min(1).max(36),
  /** Shop users allowed, not counting the admin. */
  shopUsers: z.number().int().min(0).max(50),
  deviceLimit: z.number().int().min(1).max(10),
});

export const settingsSchema = z.object({
  graceDays: z.number().int().min(0).max(60),
  trialDays: z.number().int().min(0).max(90),
  runningCostPaise: z.number().int().min(0).max(100_000_000_00),
  appUrl: z.string().regex(/^https:\/\/[^\s/]+\S*$/, "The address must start with https://"),
});
export type Settings = z.infer<typeof settingsSchema>;
export const DEFAULT_SETTINGS: Settings = {
  graceDays: 5,
  trialDays: 14,
  runningCostPaise: 0,
  appUrl: "https://app.example.invalid",
};

export const reasonSchema = z.object({ reason: z.string().min(3).max(300) });
