import { z } from "zod";

/** Mobile: 10 digits starting 6-9. Accepts +91 and spaces. Returns the 10 digits. */
export function normalizeMobile(input: string): string | null {
  let s = input.replace(/[\s-]/g, "");
  if (s.startsWith("+91")) s = s.slice(3);
  return /^[6-9]\d{9}$/.test(s) ? s : null;
}

export const mobileSchema = z
  .string()
  .transform((v, ctx) => {
    const m = normalizeMobile(v);
    if (!m) {
      ctx.addIssue({ code: "custom", message: "Enter a 10 digit mobile number" });
      return z.NEVER;
    }
    return m;
  });

export const passwordSchema = z
  .string()
  .min(10, "Use at least 10 characters")
  .max(128, "Too long");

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

export const newShopSchema = z.object({
  name: z.string().min(2).max(100),
  adminName: z.string().min(2).max(100),
  mobile: mobileSchema,
  city: z.string().max(100).optional(),
  gstNumber: z.string().max(20).optional(),
  planId: z.number().int().positive().optional(),
  trialDays: z.number().int().min(0).max(90).default(14),
});

export const newStaffSchema = z.object({
  name: z.string().min(2).max(100),
  mobile: mobileSchema,
});
