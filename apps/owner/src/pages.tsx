import { useState } from "react";
import { useNavigate, useSearchParams } from "react-router";
import { daysLeft, nice, pl, rs, useSheet, waLink } from "@tr/ui";
import type { ShopStatus } from "@tr/shared";
import { useActivity, useOverview, usePayments, usePlans, useSettings, useShops } from "./hooks";
import { PaySheet, PlanForm, RemovePaymentSheet, RulesForm, ShopDetail, ShopForm } from "./sheets";
import type { Shop } from "./types";
import { STATUS, Tag, whenText } from "./ui";

const needsFollowUp = (s: Shop) => ["soon", "grace", "view"].includes(s.status) || (s.status === "trial" && daysLeft(s.accessUntil) <= 7);

function ShopRow({ s, plansPrice }: { s: Shop; plansPrice?: number }) {
  const sheet = useSheet();
  const grace = useSettings().data?.graceDays ?? 5;
  const admin = s.users.find((u) => u.role === "admin");
  const staff = s.users.filter((u) => u.role === "user").length;
  const reminder = `Hello ${admin?.name}, the tool rental app plan for ${s.name} (${s.shopCode}) ${daysLeft(s.accessUntil) < 0 ? "ended" : "ends"} on ${nice(s.accessUntil)}. Please pay ${plansPrice ? rs(plansPrice) : "your plan amount"}${s.planName ? ` for the ${s.planName} plan` : ""} to keep full access.`;
  return (
    <div className="ln">
      <div>
        <h3>{s.name} <Tag status={s.status} /></h3>
        <div className="sub">
          {s.shopCode}, {admin?.name}, {admin?.mobile}<br />
          {s.planName ?? "No plan"}. {whenText(s, grace)}.<br />
          {admin ? "1 admin" : "No admin"}, {staff} of {s.shopUsers} shop users
        </div>
      </div>
      <div className="r">
        <button className="soft" onClick={() => sheet.open(<ShopDetail shopId={s.id} />)}>Open</button>
        <button className="go" onClick={() => sheet.open(<PaySheet shopId={s.id} />)}>Record payment</button>
        {needsFollowUp(s) && admin && (
          <a className="wa" style={{ background: "#f3f0e6", minHeight: 44 }} target="_blank" rel="noopener noreferrer" href={waLink(admin.mobile, reminder)}>Remind</a>
        )}
      </div>
    </div>
  );
}

export function Overview() {
  const sheet = useSheet();
  const nav = useNavigate();
  const o = useOverview().data;
  const shops = useShops().data ?? [];
  const plans = usePlans().data ?? [];
  if (!o) return <p className="sub">Loading…</p>;
  const keep = o.monthlyFromShops - o.runningCostPaise;
  const mx = Math.max(...o.months.map((m) => m.paise), 1);
  const need = shops.filter(needsFollowUp).sort((a, b) => daysLeft(a.accessUntil) - daysLeft(b.accessUntil));
  const tiles: [ShopStatus, string][] = [["active", "Active"], ["trial", "Free trial"], ["soon", "Ends soon"], ["grace", "Payment late"], ["view", "View only"], ["blocked", "Blocked"]];
  return (
    <>
      <div className="r sb"><h1>Hello,<br />Product owner</h1><button className="dark" onClick={() => sheet.open(<ShopForm />)}>New shop</button></div>
      <div className="two">
        <div className="card">
          <h2>{rs(o.receivedThisMonth)} received this month</h2>
          <div className="bars" role="img" aria-label="Money received in the last six months">
            {o.months.map((m) => <div key={m.month} style={{ height: `${(m.paise / mx) * 100}%` }}><b>{m.paise ? rs(m.paise) : ""}</b></div>)}
          </div>
          <div className="lb">{o.months.map((m) => <span key={m.month}>{new Date(+m.month.slice(0, 4), +m.month.slice(5) - 1, 1).toLocaleDateString("en-IN", { month: "short" })}</span>)}</div>
        </div>
        <div className="card">
          <h2>Monthly business</h2>
          <div className="ln"><span>From paying shops</span><b>{rs(o.monthlyFromShops)}</b></div>
          <div className="ln"><span>Your running cost</span><b>− {rs(o.runningCostPaise)}</b></div>
          <div className="ln"><b>{keep >= 0 ? "You keep" : "You lose"}</b><span className="sid" style={{ color: keep >= 0 ? "var(--green)" : "var(--red)" }}>{rs(Math.abs(keep))}</span></div>
          <p className="sub">Yearly plans are counted as one month’s share. Setup fees are not included here.</p>
        </div>
      </div>
      <div className="kp">{tiles.map(([k, l]) => <button key={k} onClick={() => nav(`/shops?status=${k}`)}><strong>{o.counts[k] ?? 0}</strong>{l}</button>)}</div>
      <div className="card">
        <h2>Needs your attention</h2>
        {need.map((s) => <ShopRow key={s.id} s={s} plansPrice={plans.find((p) => p.id === s.planId)?.pricePaise} />)}
        {!need.length && <p className="sub">No shop needs follow-up today.</p>}
      </div>
    </>
  );
}

export function Shops() {
  const sheet = useSheet();
  const [params, setParams] = useSearchParams();
  const [q, setQ] = useState("");
  const status = params.get("status") ?? "";
  const shops = useShops().data ?? [];
  const plans = usePlans().data ?? [];
  const t = q.trim().toLowerCase();
  const list = shops.filter((s) => (!status || s.status === status) &&
    [s.name, s.shopCode, s.city, ...s.users.flatMap((u) => [u.name, u.mobile])].join(" ").toLowerCase().includes(t));
  return (
    <>
      <div className="r sb"><h1>Shops</h1><button className="dark" onClick={() => sheet.open(<ShopForm />)}>New shop</button></div>
      <input type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Shop name, Shop ID, owner or mobile" aria-label="Search shops" />
      <div className="pills">
        {[["", "All"], ...Object.entries(STATUS).map(([k, v]) => [k, v[0]])].map(([k, l]) => (
          <button key={k} aria-pressed={k === status} onClick={() => setParams(k ? { status: k } : {})}>{l}</button>
        ))}
      </div>
      <div className="card">
        {list.map((s) => <ShopRow key={s.id} s={s} plansPrice={plans.find((p) => p.id === s.planId)?.pricePaise} />)}
        {!list.length && <p className="sub">No shops here.</p>}
      </div>
    </>
  );
}

export function Payments() {
  const sheet = useSheet();
  const [q, setQ] = useState("");
  const [offset, setOffset] = useState(0);
  const { data } = usePayments(q.trim(), offset);
  return (
    <>
      <div className="r sb"><h1>Payments</h1><a className="wa" style={{ background: "#f3f0e6", minHeight: 44, padding: "0 18px" }} href="/owner/payments.csv" download>Download for Excel (CSV)</a></div>
      <input type="search" value={q} onChange={(e) => { setQ(e.target.value); setOffset(0); }} placeholder="Shop name or Shop ID" aria-label="Search payments" />
      <div className="card">
        {data?.payments.map((p) => (
          <div className="ln" key={p.id}>
            <div>
              <h3>{p.shopName}</h3>
              <div className="sub">{p.shopCode}, {nice(p.paidOn)}, {p.method}{p.reference ? `, ref ${p.reference}` : ""}<br />{p.kind === "plan" ? `${p.planName} plan${p.periods > 1 ? ` × ${p.periods}` : ""}` : "Setup fee"}</div>
            </div>
            <div className="r"><b>{rs(p.amountPaise)}</b><button className="soft" onClick={() => sheet.open(<RemovePaymentSheet payment={p} />)}>Remove</button></div>
          </div>
        ))}
        {data && !data.payments.length && <p className="sub">No payments here.</p>}
      </div>
      <div className="r">
        {offset > 0 && <button className="soft" onClick={() => setOffset(offset - 50)}>Newer</button>}
        {data?.more && <button className="soft" onClick={() => setOffset(offset + 50)}>Older</button>}
      </div>
    </>
  );
}

export function Plans() {
  const sheet = useSheet();
  const plans = usePlans().data ?? [];
  return (
    <>
      <div className="r sb"><h1>Plans</h1><button className="dark" onClick={() => sheet.open(<PlanForm />)}>Add plan</button></div>
      <div className="two">
        {plans.map((p) => (
          <div className="card" key={p.id}>
            <h2>{p.name}</h2>
            <p style={{ margin: "8px 0" }}><span className="sid">{rs(p.pricePaise)}</span> for {pl(p.months, "month")}</p>
            <p className="sub">1 admin and {pl(p.shopUsers, "shop user")}. {pl(p.deviceLimit, "device")} for each login. {pl(p.shops, "shop")} on this plan.</p>
            <button className="soft" style={{ marginTop: 12 }} onClick={() => sheet.open(<PlanForm plan={p} />)}>Edit</button>
          </div>
        ))}
      </div>
    </>
  );
}

export function SettingsPage({ onLogout }: { onLogout: () => void }) {
  const sheet = useSheet();
  const s = useSettings().data;
  const act = useActivity().data ?? [];
  return (
    <>
      <h1>Settings</h1>
      {s && (
        <div className="card r sb">
          <div>
            <h2>Rules</h2>
            <p className="sub">{pl(s.graceDays, "day")} of full access after a plan ends, then view only. New shops get a {s.trialDays}-day trial. Running cost {rs(s.runningCostPaise)} a month.<br />App address: {s.appUrl}</p>
          </div>
          <button className="dark" onClick={() => sheet.open(<RulesForm />)}>Edit</button>
        </div>
      )}
      <div className="card">
        <h2>Activity</h2>
        {act.map((l) => (
          <div className="ln" key={l.id}>
            <span>{l.action.replace(/_/g, " ")}{l.record ? `: ${l.record}` : ""}</span>
            <span className="sub">{new Date(l.createdAt).toLocaleString("en-IN", { day: "numeric", month: "short", hour: "numeric", minute: "2-digit" })}</span>
          </div>
        ))}
        {!act.length && <p className="sub">Nothing yet.</p>}
      </div>
      <button className="soft" onClick={onLogout}>Log out</button>
    </>
  );
}
