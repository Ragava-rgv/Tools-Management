import { istDate } from "@tr/shared";

/** Money is whole paise everywhere. Show it as ₹ with Indian commas. */
export const rs = (paise: number) =>
  (paise < 0 ? "−" : "") + "₹" + Math.abs(Math.round(paise / 100)).toLocaleString("en-IN");
export const toPaise = (rupees: string | number | undefined) => Math.round((Number(rupees) || 0) * 100);
export const toRupees = (paise: number | null | undefined) => (paise == null ? "" : String(paise / 100));
export const pl = (n: number, w: string) => `${n} ${w}${n === 1 ? "" : "s"}`;
export const nice = (d: string) => {
  const [y, m, day] = d.split("-").map(Number) as [number, number, number];
  return new Date(y, m - 1, day).toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" });
};
export const daysLeft = (until: string) => Math.round((Date.parse(until) - Date.parse(istDate())) / 864e5);
export const waLink = (mobile: string, text: string) => `https://wa.me/91${mobile}?text=${encodeURIComponent(text)}`;
export const deviceName = () => (navigator.userAgent.includes("Mobile") ? "Phone browser" : "Computer browser");
