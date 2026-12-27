import { useState } from "react";
import { pl, rs, useMe, useSheet } from "@tr/ui";
import { CustomerDetail, CustomerForm } from "./customers";
import { useCustomers, useDebounced, useTools } from "./hooks";
import { ToolDetail, ToolForm } from "./tools";
import type { CustomerRow } from "./types";
import { ArtPic, ColourTag, Pic } from "./ui";

const ARROW = (<span className="arr"><svg viewBox="0 0 16 16"><path d="M4 12L12 4M5 4h7v7" /></svg></span>);

function CustomerLine({ c }: { c: CustomerRow }) {
  const sheet = useSheet();
  return (
    <div className="ln">
      <div>
        <h3>{c.name} <ColourTag colour={c.colour} label={c.colourLabel} /></h3>
        <div className="sub">{c.mobile}, {c.idType} {c.idMasked}<br />{c.colourWhy}.{!(c.hasFront && c.hasBack) && <> <span className="err">ID photos missing</span></>}</div>
      </div>
      <button className="soft" onClick={() => sheet.open(<CustomerDetail id={c.id} />)}>Open</button>
    </div>
  );
}

export function Home() {
  const me = useMe().data!;
  const sheet = useSheet();
  const [q, setQ] = useState("");
  const dq = useDebounced(q.trim());
  const found = useCustomers(dq);
  const tools = useTools("", "");
  const all = tools.data?.pages.flatMap((p) => p.tools) ?? [];
  const low = all.filter((t) => t.lowStockNow);
  const admin = me.role === "admin";
  const list = dq ? found.data?.pages.flatMap((p) => p.customers) ?? [] : [];
  const digits = dq.replace(/\D/g, "");
  return (
    <>
      <div className="r sb">
        <h1>Hello,<br />{me.name}</h1>
        <div className="r">
          {admin && <button className="dark" onClick={() => sheet.open(<ToolForm />)}>Add tool</button>}
          <button className={admin ? "" : "dark"} onClick={() => sheet.open(<CustomerForm />)}>Add customer</button>
        </div>
      </div>
      <div className="card">
        <h2>Check a customer</h2>
        <p className="sub" style={{ marginBottom: 10 }}>Type the mobile number, Aadhaar, voter ID or the start of the name</p>
        <input type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Mobile, Aadhaar or voter ID" aria-label="Check a customer" />
        {dq && found.isFetching && !list.length && <p className="sub" style={{ paddingTop: 12 }}>Searching…</p>}
        {list.slice(0, 5).map((c) => <CustomerLine key={c.id} c={c} />)}
        {dq && !found.isFetching && !list.length && (
          <div className="r sb" style={{ paddingTop: 12 }}>
            <span>No customer found.</span>
            <button className="go" onClick={() => sheet.open(<CustomerForm start={digits.length >= 6 ? { mobile: digits } : { name: dq }} />)}>Create this customer</button>
          </div>
        )}
      </div>
      <div className="card">
        <h2>Low stock</h2>
        {low.map((t) => (
          <div className="ln" key={t.id}><span>{t.name}</span><span className={`tag ${t.counts.available ? "yellow" : "red"}`}>{t.counts.available} left</span></div>
        ))}
        {!low.length && <p className="sub">{all.length ? "All tools have enough stock." : admin ? "No tools yet. Add your first one." : "No tools yet. Ask the admin to add them."}</p>}
      </div>
    </>
  );
}

export function ToolsPage() {
  const me = useMe().data!;
  const sheet = useSheet();
  const admin = me.role === "admin";
  const [q, setQ] = useState("");
  const [cat, setCat] = useState("");
  const dq = useDebounced(q.trim());
  const res = useTools(dq, cat);
  const list = res.data?.pages.flatMap((p) => p.tools) ?? [];
  const cats = res.data?.pages[0]?.categories ?? [];
  return (
    <>
      <div className="r sb"><h1>{admin ? "Inventory" : "Tools"}</h1>{admin && <button className="dark" onClick={() => sheet.open(<ToolForm />)}>Add tool</button>}</div>
      <input type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search tool, brand or unit code" aria-label="Search tools" />
      <div className="cats">
        {[["", "All", "Toolbox"], ...cats.map((c) => [c, c, list.find((t) => t.category === c)?.art ?? "Toolbox"] as const)].map(([k, l, art]) => (
          <button key={k} aria-pressed={k === cat} onClick={() => setCat(k)}><span><ArtPic art={art} /></span>{l}</button>
        ))}
      </div>
      {list.length ? (
        <div className="tools">
          {list.map((t) => (
            <button key={t.id} className="t" onClick={() => sheet.open(<ToolDetail id={t.id} />)}>
              <span className="pic"><Pic t={t} /></span>
              <h3>{t.name}</h3>
              <span className="sub">{t.counts.available ? `${t.counts.available} of ${t.counts.total} available` : "None available"}</span>
              <span className="r sb" style={{ marginTop: "auto", paddingTop: 8 }}><b style={{ fontWeight: 600 }}>{rs(t.ratePaise)}<span className="sub"> / day</span></b>{ARROW}</span>
            </button>
          ))}
        </div>
      ) : (
        <div className="card">{res.isLoading ? "Loading…" : dq || cat ? "No tools match." : admin ? "No tools yet. Add your first one." : "No tools yet. Ask the admin to add them."}</div>
      )}
      {res.hasNextPage && <button className="soft" onClick={() => res.fetchNextPage()}>Show more tools</button>}
    </>
  );
}

export function CustomersPage() {
  const sheet = useSheet();
  const [q, setQ] = useState("");
  const [fil, setFil] = useState("");
  const dq = useDebounced(q.trim());
  const res = useCustomers(dq);
  const all = res.data?.pages.flatMap((p) => p.customers) ?? [];
  const list = all.filter((c) => !fil || (fil === "noid" ? !(c.hasFront && c.hasBack) : c.colour === fil));
  return (
    <>
      <div className="r sb"><h1>Customers</h1><button className="dark" onClick={() => sheet.open(<CustomerForm />)}>Add customer</button></div>
      <input type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Mobile, Aadhaar, voter ID or name" aria-label="Search customers" />
      <div className="pills">
        {[["", "All"], ["green", "Good"], ["yellow", "OK"], ["red", "Not good"], ["noid", "ID photos missing"]].map(([k, l]) => (
          <button key={k} aria-pressed={k === fil} onClick={() => setFil(k!)}>{l}</button>
        ))}
      </div>
      <div className="card">
        {list.map((c) => <CustomerLine key={c.id} c={c} />)}
        {!list.length && <p className="sub">{res.isLoading ? "Loading…" : "No customers here."}</p>}
      </div>
      {res.hasNextPage && <button className="soft" onClick={() => res.fetchNextPage()}>Show more customers ({pl(all.length, "shown")})</button>}
    </>
  );
}
