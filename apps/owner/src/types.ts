import type { ShopStatus } from "@tr/shared";

export type ShopUser = { id: number; name: string; mobile: string; role: "admin" | "user"; status: "pending" | "active" | "disabled"; devices: number };
export type Shop = {
  id: number; shopCode: string; name: string; city: string | null; gstNumber: string | null;
  planId: number | null; planName: string | null; shopUsers: number; accessUntil: string; isTrial: boolean;
  blockedAt: string | null; blockReason: string | null; createdAt: string; status: ShopStatus; users: ShopUser[];
};
export type Plan = { id: number; name: string; pricePaise: number; months: number; shopUsers: number; deviceLimit: number; shops: number };
export type Payment = {
  id: number; shopId: number | null; shopCode: string; shopName: string; kind: "plan" | "setup";
  planName: string | null; periods: number; amountPaise: number; method: string; reference: string | null; paidOn: string;
};
export type Overview = {
  counts: Record<ShopStatus, number>; months: { month: string; paise: number }[];
  receivedThisMonth: number; monthlyFromShops: number; runningCostPaise: number;
};
export type Settings = { graceDays: number; trialDays: number; runningCostPaise: number; appUrl: string };
export type Activity = { id: number; action: string; record: string | null; createdAt: string };
