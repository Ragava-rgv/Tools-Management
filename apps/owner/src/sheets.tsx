import { useState } from "react";
import { extendAccess, istDate, normalizeMobile } from "@tr/shared";
import { api, nice, pl, rs, toPaise, toRupees, useSheet, waLink } from "@tr/ui";
import { useAct, usePlans, useSettings, useShops } from "./hooks";
import type { Payment, Plan, Shop, ShopUser } from "./types";
import { Field, Foot, Line, Num, STATUS, Tag, form, whenText } from "./ui";

const setupBase = () => (import.meta.env.DEV ? "http://localhost:5181" : "");

// ---------- one-time login link ----------
export function LinkSheet(p: { shopCode: string; shopName: string; user: { name: string; mobile: string; role: string }; token: string }) {
  const settings = useSettings().data;
  const base = (import.meta.env.DEV ? setupBase() : settings?.appUrl ?? "").replace(/\/+$/, "");
  const url = `${base}/setup#${p.token}`;
  const text = `Hello ${p.user.name}, your tool rental app login for ${p.shopName} is ready.\n\nShop ID: ${p.shopCode}\nLogin mobile: ${p.user.mobile}\nSet your password here: ${url}\n\nThis link works once and expires in 48 hours. Do not share it with anyone.`;
  const [msg, setMsg] = useState(text);
  const expires = new Date(Date.now() + 48 * 3600 * 1000).toLocaleString("en-IN", { day: "numeric", month: "short", hour: "numeric", minute: "2-digit" });
  const sheet = useSheet();
  return (
    <>
      <h2>Login link for {p.user.name}</h2>
      <p className="sid">{p.shopCode}</p>
      <div className="sum">
        <Line a="Shop" b={p.shopName} />
        <Line a="Role" b={p.user.role === "admin" ? "Shop admin" : "Shop user"} />
        <Line a="Login mobile" b={p.user.mobile} />
        <Line a="Link expires" b={expires} />
      </div>
      <label>Message<textarea rows={9} value={msg} onChange={(e) => setMsg(e.target.value)} /></label>
      <a className="wa" target="_blank" rel="noopener noreferrer" href={waLink(p.user.mobile, msg)}>Open in WhatsApp</a>
      <p className="sub">This link is shown only now. If you lose it, make a new one from the shop’s logins.</p>
      <div className="r"><button type="button" className="soft" onClick={sheet.close}>Close</button></div>
    </>
  );
}

// ---------- new / edit shop ----------
export function ShopForm({ shop }: { shop?: Shop }) {
  const sheet = useSheet();
  const act = useAct();
  const plans = usePlans().data ?? [];
  const settings = useSettings().data;
  const [error, setError] = useState("");
  const admin = shop?.users.find((u) => u.role === "admin");
  const first = shop?.planId ?? plans[0]?.id;

  async function submit(e: React.FormEvent<HTMLFormElement>) {
    const v = form(e);
    const mobile = normalizeMobile(v.mobile ?? "");
    if (!v.name) return setError("Enter the shop name.");
    if (!v.adminName) return setError("Enter the admin’s name.");
    if (!mobile) return setError("Enter a 10-digit mobile number.");
    const base = { name: v.name, adminName: v.adminName, mobile, city: v.city || undefined, gstNumber: v.gst || undefined, planId: Number(v.planId), shopUsers: Number(v.shopUsers) };
    const r = shop
      ? await act(() => api("PUT", `/owner/shops/${shop.id}`, { ...base, accessUntil: v.until }), "Shop updated")
      : await act(() => api<{ shopCode: string; setupToken: string }>("POST", "/owner/shops", { ...base, trialDays: Number(v.trial) }), "Shop created");
    if (!r.ok) return setError(r.error);
    if (shop) return sheet.open(<ShopDetail shopId={shop.id} />);
    const d = r.data as { shopCode: string; setupToken: string };
    sheet.open(<LinkSheet shopCode={d.shopCode} shopName={v.name!} user={{ name: v.adminName!, mobile, role: "admin" }} token={d.setupToken} />);
  }
  return (
    <form onSubmit={submit} noValidate style={{ display: "grid", gap: 14 }}>
      <h2>{shop ? "Edit shop" : "New shop"}</h2>
      <Field name="name" label="Shop name" value={shop?.name} />
      <div className="g2">
        <Field name="adminName" label="Shop admin’s name" value={admin?.name} />
        <Field name="mobile" label="Admin’s mobile" value={admin?.mobile} type="tel" />
        <Field name="city" label="Town / city" value={shop?.city} />
        <Field name="gst" label="GST number, if any" value={shop?.gstNumber} />
      </div>
      <label>
        Plan
        <select name="planId" defaultValue={first} onChange={(e) => {
          const p = plans.find((x) => x.id === Number(e.target.value));
          const f = e.currentTarget.form;
          if (p && f && !shop) (f.elements.namedItem("shopUsers") as HTMLInputElement).value = String(p.shopUsers);
        }}>
          {plans.map((p) => <option key={p.id} value={p.id}>{p.name}: {rs(p.pricePaise)} for {pl(p.months, "month")}</option>)}
        </select>
      </label>
      <div className="g2">
        <Field name="shopUsers" label="Shop users allowed" value={shop?.shopUsers ?? plans[0]?.shopUsers ?? 2} extra={Num} />
        {shop ? <Field name="until" label="Access until" value={shop.accessUntil} type="date" /> : <Field name="trial" label="Free trial days" value={settings?.trialDays ?? 14} extra={Num} />}
      </div>
      {!shop && <p className="sub">The server creates the Shop ID and a one-time setup link for the admin.</p>}
      <Foot go={shop ? "Save shop" : "Create shop"} error={error} />
    </form>
  );
}

// ---------- shop detail ----------
export function ShopDetail({ shopId }: { shopId: number }) {
  const shop = useShops().data?.find((s) => s.id === shopId);
  const settings = useSettings().data;
  const sheet = useSheet();
  const act = useAct();
  const [error, setError] = useState("");
  if (!shop) return (<><p>This shop is no longer here.</p><Foot /></>);

  const run = async (fn: () => Promise<unknown>, done: string) => {
    const r = await act(fn, done);
    if (!r.ok) setError(r.error);
    return r;
  };
  const link = async (u: ShopUser) => {
    const r = await run(() => api<{ setupToken: string }>("POST", `/owner/users/${u.id}/setup-link`), "New setup link made");
    if (r.ok) sheet.open(<LinkSheet shopCode={shop.shopCode} shopName={shop.name} user={u} token={(r.data as { setupToken: string }).setupToken} />);
  };
  const US = { pending: "Waiting to set password", active: "Active", disabled: "Login switched off" };
  const paid = (u: ShopUser) => u.status !== "pending";
  const users = shop.users.filter((u) => u.role === "user").length;
  return (
    <>
      <div className="r sb">
        <div>
          <h2>{shop.name}</h2>
          <p className="sub">{[shop.users.find((u) => u.role === "admin")?.name, shop.users.find((u) => u.role === "admin")?.mobile, shop.city].filter(Boolean).join(", ")}</p>
        </div>
        <Tag status={shop.status} />
      </div>
      <p className="sid">{shop.shopCode}</p>
      <div className="sum">
        <Line a="Plan" b={shop.planName ?? "None"} />
        <Line a="Access" b={whenText(shop, settings?.graceDays ?? 5)} />
        <Line a="Customer since" b={nice(shop.createdAt.slice(0, 10))} />
      </div>
      <div className="r">
        <button type="button" className="go" onClick={() => sheet.open(<PaySheet shopId={shop.id} />)}>Record payment</button>
        <button type="button" className="soft" onClick={() => sheet.open(<ShopForm shop={shop} />)}>Edit</button>
        {shop.blockedAt ? (
          <button type="button" className="dark" onClick={() => run(() => api("POST", `/owner/shops/${shop.id}/reopen`), "Shop reopened")}>Reopen shop</button>
        ) : (
          <button type="button" className="bad" onClick={() => sheet.open(<BlockSheet shop={shop} />)}>Block shop</button>
        )}
      </div>
      <div className="r sb">
        <h3>Logins: 1 admin, {users} of {shop.shopUsers} shop users</h3>
        <button type="button" className="soft" onClick={() => sheet.open(<AddUserSheet shop={shop} />)}>Add shop user</button>
      </div>
      <div>
        {shop.users.map((u) => (
          <div className="ln" key={u.id}>
            <div>
              <h3>{u.name} <span className={`tag ${u.role === "admin" ? "yellow" : "grey"}`}>{u.role === "admin" ? "Admin" : "Shop user"}</span></h3>
              <div className="sub">{u.mobile}. {US[u.status]}. {pl(u.devices, "device")} logged in.</div>
            </div>
            <div className="r" style={{ gridColumn: "1/-1" }}>
              <button type="button" className="soft" onClick={() => link(u)}>{u.status === "pending" ? "New setup link" : "Reset password"}</button>
              {u.devices > 0 && <button type="button" className="soft" onClick={() => run(() => api("POST", `/owner/users/${u.id}/logout`), "Logged out all devices")}>Log out all devices</button>}
              {u.role === "user" && (u.status === "disabled"
                ? <button type="button" className="soft" disabled={!paid(u) && false} onClick={() => run(() => api("POST", `/owner/users/${u.id}/enable`), "Login switched on")}>Switch on</button>
                : <button type="button" className="soft" onClick={() => run(() => api("POST", `/owner/users/${u.id}/disable`), "Login switched off")}>Switch off</button>)}
              {u.role === "user" && <button type="button" className="bad" onClick={() => sheet.open(<RemoveUserSheet shopId={shop.id} user={u} />)}>Remove</button>}
            </div>
          </div>
        ))}
      </div>
      <Foot error={error} extra={<button type="button" className="bad" onClick={() => sheet.open(<DeleteShopSheet shop={shop} />)}>Delete shop</button>} />
    </>
  );
}

// ---------- small confirmations ----------
function Confirm(p: { title: string; text: string; go: string; after: () => void; call: () => Promise<unknown>; done: string; children?: React.ReactNode; check?: (v: Record<string, string>) => string }) {
  const act = useAct();
  const [error, setError] = useState("");
  return (
    <form noValidate style={{ display: "grid", gap: 14 }} onSubmit={async (e) => {
      const v = form(e);
      const bad = p.check?.(v);
      if (bad) return setError(bad);
      const r = await act(p.call, p.done);
      r.ok ? p.after() : setError(r.error);
    }}>
      <h2>{p.title}</h2>
      <p>{p.text}</p>
      {p.children}
      <Foot go={p.go} error={error} />
    </form>
  );
}

export function BlockSheet({ shop }: { shop: Shop }) {
  const sheet = useSheet();
  let reason = "";
  return (
    <Confirm title={`Block ${shop.name}?`} text="All logins stop at once. The shop’s data is kept." go="Block shop" done="Shop blocked"
      check={(v) => ((reason = v.reason ?? ""), reason.length < 3 ? "Enter a reason." : "")}
      call={() => api("POST", `/owner/shops/${shop.id}/block`, { reason })}
      after={() => sheet.open(<ShopDetail shopId={shop.id} />)}>
      <Field name="reason" label="Reason" />
    </Confirm>
  );
}

export function DeleteShopSheet({ shop }: { shop: Shop }) {
  const sheet = useSheet();
  let typed = "";
  return (
    <Confirm title={`Delete ${shop.name}?`} text="This deletes the shop and its logins. Its payments stay in your history. To stop access only, use Block instead." go="Delete shop" done="Shop deleted"
      check={(v) => ((typed = v.t ?? ""), typed.toUpperCase() !== shop.shopCode ? "The Shop ID does not match." : "")}
      call={() => api("DELETE", `/owner/shops/${shop.id}`, { confirm: typed })} after={sheet.close}>
      <Field name="t" label={`Type ${shop.shopCode} to confirm`} extra={{ autoComplete: "off" }} />
    </Confirm>
  );
}

export function RemoveUserSheet({ shopId, user }: { shopId: number; user: ShopUser }) {
  const sheet = useSheet();
  return (
    <Confirm title={`Remove ${user.name}?`} text="Their login is deleted and they are logged out. This can’t be undone." go="Remove login" done="Shop user removed"
      call={() => api("DELETE", `/owner/users/${user.id}`)} after={() => sheet.open(<ShopDetail shopId={shopId} />)} />
  );
}

export function RemovePaymentSheet({ payment }: { payment: Payment }) {
  const sheet = useSheet();
  return (
    <Confirm title="Remove this payment?" text={`${rs(payment.amountPaise)} from ${payment.shopName} on ${nice(payment.paidOn)}. The shop’s access date will not change, so check it afterwards.`} go="Remove payment" done="Payment removed"
      call={() => api("DELETE", `/owner/payments/${payment.id}`)} after={sheet.close} />
  );
}

export function AddUserSheet({ shop }: { shop: Shop }) {
  const sheet = useSheet();
  const act = useAct();
  const [error, setError] = useState("");
  const used = shop.users.filter((u) => u.role === "user" && u.status !== "disabled").length;
  return (
    <form noValidate style={{ display: "grid", gap: 14 }} onSubmit={async (e) => {
      const v = form(e);
      const mobile = normalizeMobile(v.mobile ?? "");
      if (!v.name) return setError("Enter the name.");
      if (!mobile) return setError("Enter a 10-digit mobile number.");
      const r = await act(() => api<{ setupToken: string }>("POST", `/owner/shops/${shop.id}/users`, { name: v.name, mobile }), "Shop user added");
      if (!r.ok) return setError(r.error);
      sheet.open(<LinkSheet shopCode={shop.shopCode} shopName={shop.name} user={{ name: v.name!, mobile, role: "user" }} token={(r.data as { setupToken: string }).setupToken} />);
    }}>
      <h2>Add shop user</h2>
      <p className="sub">{shop.name}, {used} of {shop.shopUsers} used</p>
      <Field name="name" label="Name" />
      <Field name="mobile" label="Mobile" type="tel" />
      <Foot go="Create login" error={error} />
    </form>
  );
}

// ---------- payment ----------
export function PaySheet({ shopId }: { shopId: number }) {
  const shop = useShops().data?.find((s) => s.id === shopId);
  const plans = usePlans().data ?? [];
  const sheet = useSheet();
  const act = useAct();
  const today = istDate();
  const [planId, setPlanId] = useState<number | null>(shop?.planId ?? plans[0]?.id ?? null);
  const [count, setCount] = useState(1);
  const [amount, setAmount] = useState<string | null>(null);
  const [error, setError] = useState("");
  const [saved, setSaved] = useState<{ until: string; plan: Plan | undefined; amount: number; date: string } | null>(null);
  if (!shop) return null;
  const plan = plans.find((p) => p.id === planId);
  const shown = amount ?? (plan ? toRupees(plan.pricePaise * count) : "");
  const until = plan ? extendAccess(shop.accessUntil, today, plan.months * count) : null;

  if (saved) {
    const admin = shop.users.find((u) => u.role === "admin");
    const text = `Hello ${admin?.name}, we received ${rs(saved.amount)} for ${shop.name} (${shop.shopCode}) on ${nice(saved.date)}.${saved.plan ? `\nYour plan is active until ${nice(saved.until)}.` : "\nThis is for the setup fee."}\nThank you.`;
    return (
      <>
        <h2>Payment saved</h2>
        <p>{saved.plan ? <>{shop.name} now has access until <b>{nice(saved.until)}</b>.</> : "Setup fee saved. The access date did not change."}{shop.blockedAt ? " The shop is still blocked. Reopen it to give access." : ""}</p>
        {admin && <a className="wa" target="_blank" rel="noopener noreferrer" href={waLink(admin.mobile, text)}>Send receipt on WhatsApp</a>}
        <div className="r">
          <button type="button" className="soft" onClick={() => sheet.open(<ShopDetail shopId={shop.id} />)}>Open shop</button>
          <button type="button" className="soft" onClick={sheet.close}>Close</button>
        </div>
      </>
    );
  }
  return (
    <form noValidate style={{ display: "grid", gap: 14 }} onSubmit={async (e) => {
      const v = form(e);
      const paise = toPaise(v.amt);
      if (!paise) return setError("Enter the amount received.");
      if (!v.date || v.date > today) return setError("The date can’t be in the future.");
      const r = await act(() => api<{ accessUntil: string }>("POST", `/owner/shops/${shop.id}/payments`, { planId, count: plan ? count : 1, amountPaise: paise, method: v.how, reference: v.ref || undefined, paidOn: v.date }), `Received ${rs(paise)} from ${shop.name}`);
      if (!r.ok) return setError(r.error);
      setSaved({ until: (r.data as { accessUntil: string }).accessUntil, plan, amount: paise, date: v.date! });
    }}>
      <h2>Record payment</h2>
      <p>{shop.name}, {shop.shopCode}. {whenText(shop, 5)}.</p>
      <label>Plan
        <select value={planId ?? "setup"} onChange={(e) => { setPlanId(e.target.value === "setup" ? null : Number(e.target.value)); setAmount(null); }}>
          {plans.map((p) => <option key={p.id} value={p.id}>{p.name}: {rs(p.pricePaise)} for {pl(p.months, "month")}</option>)}
          <option value="setup">Setup fee only</option>
        </select>
      </label>
      <div className="g2">
        <label>Amount received (₹)<input name="amt" {...Num} value={shown} onChange={(e) => setAmount(e.target.value)} /></label>
        {plan && <label>How many times<input type="number" min={1} max={24} value={count} onChange={(e) => { setCount(Math.max(1, Math.floor(Number(e.target.value)) || 1)); setAmount(null); }} /></label>}
        <label>Paid by<select name="how" defaultValue="UPI">{["UPI", "Cash", "Bank transfer", "Other"].map((m) => <option key={m}>{m}</option>)}</select></label>
        <Field name="date" label="Date" value={today} type="date" />
      </div>
      <Field name="ref" label="Payment reference" />
      <div className="sum"><Line a="Access" b={until ? `until ${nice(until)}` : "No change"} /></div>
      <Foot go="Save payment" error={error} />
    </form>
  );
}

// ---------- plans and rules ----------
export function PlanForm({ plan }: { plan?: Plan }) {
  const sheet = useSheet();
  const act = useAct();
  const [error, setError] = useState("");
  return (
    <form noValidate style={{ display: "grid", gap: 14 }} onSubmit={async (e) => {
      const v = form(e);
      if (!v.name) return setError("Enter the plan name.");
      const body = { name: v.name, pricePaise: toPaise(v.price), months: Number(v.months), shopUsers: Number(v.users), deviceLimit: Number(v.devices) };
      if (!body.pricePaise) return setError("Enter the price.");
      if (!(body.months >= 1)) return setError("Enter at least 1 month.");
      const r = await act(() => (plan ? api("PUT", `/owner/plans/${plan.id}`, body) : api("POST", "/owner/plans", body)), "Plan saved");
      r.ok ? sheet.close() : setError(r.error);
    }}>
      <h2>{plan ? "Edit" : "Add"} plan</h2>
      <Field name="name" label="Plan name" value={plan?.name} />
      <div className="g2">
        <Field name="price" label="Price (₹)" value={plan ? toRupees(plan.pricePaise) : ""} extra={Num} />
        <Field name="months" label="For how many months" value={plan?.months ?? 1} extra={{ type: "number", min: 1, max: 36 }} />
        <Field name="users" label="Shop users allowed" value={plan?.shopUsers ?? 2} extra={Num} />
        <Field name="devices" label="Devices for each login" value={plan?.deviceLimit ?? 2} extra={{ type: "number", min: 1 }} />
      </div>
      {plan && <p className="sub">A new price applies to the next payment. Shops keep their current user limit.</p>}
      <Foot go="Save plan" error={error} extra={plan && <DeletePlan plan={plan} />} />
    </form>
  );
}
function DeletePlan({ plan }: { plan: Plan }) {
  const sheet = useSheet();
  const act = useAct();
  return (
    <button type="button" className="bad" onClick={async () => {
      const r = await act(() => api("DELETE", `/owner/plans/${plan.id}`), "Plan deleted");
      if (r.ok) sheet.close();
      else window.alert(r.error);
    }}>Delete</button>
  );
}

export function RulesForm() {
  const settings = useSettings().data;
  const sheet = useSheet();
  const act = useAct();
  const [error, setError] = useState("");
  if (!settings) return null;
  return (
    <form noValidate style={{ display: "grid", gap: 14 }} onSubmit={async (e) => {
      const v = form(e);
      if (!/^https:\/\/[^\s/]+/.test(v.url ?? "")) return setError("The address must start with https://");
      const r = await act(() => api("PUT", "/owner/settings", { graceDays: Number(v.grace), trialDays: Number(v.trial), runningCostPaise: toPaise(v.cost), appUrl: v.url }), "Rules saved");
      r.ok ? sheet.close() : setError(r.error);
    }}>
      <h2>Rules</h2>
      <div className="g2">
        <Field name="grace" label="Extra days after a plan ends" value={settings.graceDays} extra={Num} />
        <Field name="trial" label="Free trial days for new shops" value={settings.trialDays} extra={Num} />
        <Field name="cost" label="Your running cost a month (₹)" value={toRupees(settings.runningCostPaise)} extra={Num} />
      </div>
      <Field name="url" label="App address, used in setup links" value={settings.appUrl} />
      <Foot go="Save" error={error} />
    </form>
  );
}
export { STATUS };
