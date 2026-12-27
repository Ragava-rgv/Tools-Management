import type { ReactNode } from "react";
import { daysLeft, nice, pl, rs, useSheet } from "@tr/ui";
import type { ShopStatus } from "@tr/shared";
import type { Shop } from "./types";

export const STATUS: Record<ShopStatus, [string, string]> = {
  trial: ["Free trial", "grey"],
  active: ["Active", "green"],
  soon: ["Ends soon", "yellow"],
  grace: ["Payment late", "yellow"],
  view: ["View only", "red"],
  blocked: ["Blocked", "red"],
};
export const Tag = ({ status }: { status: ShopStatus }) => <span className={`tag ${STATUS[status][1]}`}>{STATUS[status][0]}</span>;

export function whenText(s: Shop, graceDays: number): string {
  if (s.blockedAt) return `Blocked: ${s.blockReason || "no reason given"}`;
  const l = daysLeft(s.accessUntil);
  if (l < 0) return `Ended ${pl(-l, "day")} ago${l >= -graceDays ? "" : ", view only"}`;
  return l === 0 ? "Ends today" : `${pl(l, "day")} left, until ${nice(s.accessUntil)}`;
}

export function Field(p: { name: string; label: string; value?: string | number | null; type?: string; extra?: object }) {
  return (
    <label>
      {p.label}
      <input name={p.name} type={p.type ?? "text"} defaultValue={p.value ?? ""} {...p.extra} />
    </label>
  );
}
export const Num = { type: "number", min: 0, inputMode: "numeric" as const };

export function Foot({ go, error, extra }: { go?: string; error?: string; extra?: ReactNode }) {
  const sheet = useSheet();
  return (
    <>
      {error && <p className="err" role="alert">{error}</p>}
      {go && <button className="go full" type="submit">{go}</button>}
      <div className="r">
        <button type="button" className="soft" onClick={sheet.close}>{go ? "Cancel" : "Close"}</button>
        {extra}
      </div>
    </>
  );
}
export const Line = ({ a, b }: { a: ReactNode; b: ReactNode }) => (
  <div><span>{a}</span><b>{b}</b></div>
);
export const money = rs;
export const form = (e: React.FormEvent<HTMLFormElement>) => {
  e.preventDefault();
  return Object.fromEntries([...new FormData(e.currentTarget)].map(([k, v]) => [k, String(v).trim()]));
};
