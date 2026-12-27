import { useState } from "react";
import { ART_NAMES } from "@tr/shared";
import { api, errText, errDetail, nice, pl, rs, toPaise, toRupees, uploadPhoto, useMe, useSheet } from "@tr/ui";
import { PhotoTile } from "./PhotoTile";
import { useTool } from "./hooks";
import { STATE_LABEL, type Tool, type UnitState } from "./types";
import { ArtPic, Confirm, Field, Foot, Line, Num, Pic, form, useRefresh } from "./ui";

export const stateTag = (s: UnitState) => (
  <span className={`tag ${s === "available" ? "green" : s === "lost" ? "red" : s === "repair" ? "yellow" : "grey"}`}>{STATE_LABEL[s]}</span>
);

// ---------- view ----------
export function ToolDetail({ id }: { id: number }) {
  const { data: t, isLoading } = useTool(id);
  const sheet = useSheet();
  const admin = useMe().data?.role === "admin";
  if (isLoading) return <p>Loading…</p>;
  if (!t) return (<><p>This tool is no longer here.</p><Foot /></>);
  const missing = admin ? t.units.filter((u) => !(u.purchasePricePaise && u.purchasePricePaise > 0)).length : 0;
  return (
    <>
      <div className="pic hero"><Pic t={t} /></div>
      <div className="r sb"><h2>{t.name}</h2><b>{rs(t.ratePaise)} <span className="sub">/ day</span></b></div>
      <p className="sub">{[t.brand, t.description].filter(Boolean).join(". ")}</p>
      <p>{t.counts.available} of {t.counts.total} available. Usual deposit {rs(t.usualDepositPaise)} each.{t.lowStockNow && <span className="tag yellow" style={{ marginLeft: 8 }}>Low stock</span>}</p>
      <div>
        {t.units.map((u) => (
          <div className="ln" key={u.id}>
            <span>{u.code}</span>
            <span className="r">{admin && (u.purchasePricePaise ? <span className="sub">bought {rs(u.purchasePricePaise)}</span> : <span className="tag grey">Price missing</span>)}{stateTag(u.state)}</span>
          </div>
        ))}
      </div>
      {admin && missing > 0 && <p className="warn">{pl(missing, "unit")} without a purchase price. Profit can’t be shown until it is added.</p>}
      {admin && t.repairCostPaise ? <p className="sub">Repair and other costs so far: {rs(t.repairCostPaise)}</p> : null}
      <Foot extra={admin && <button type="button" className="go" onClick={() => sheet.open(<ToolForm tool={t} />)}>Edit tool</button>} />
    </>
  );
}

// ---------- add / edit (admin) ----------
type DraftUnit = { id?: number; code: string; price: string; state: UnitState; locked: boolean };

export function ToolForm({ tool }: { tool?: Tool }) {
  const sheet = useSheet();
  const refresh = useRefresh();
  const [units, setUnits] = useState<DraftUnit[]>(
    tool?.units.map((u) => ({ id: u.id, code: u.code, price: toRupees(u.purchasePricePaise), state: u.state, locked: u.state === "held" || u.state === "on_rent" })) ?? [],
  );
  const [art, setArt] = useState(tool?.art ?? "Drill");
  const [photo, setPhoto] = useState<Blob | null>(null);
  const [error, setError] = useState("");
  const [gen, setGen] = useState({ prefix: "", n: "1", price: "" });

  const patch = (i: number, p: Partial<DraftUnit>) => setUnits((u) => u.map((x, j) => (j === i ? { ...x, ...p } : x)));
  function addUnits() {
    const prefix = (gen.prefix || "UNIT").toUpperCase().replace(/[^A-Z0-9-]/g, "");
    const n = Math.min(50, Math.max(1, Math.floor(Number(gen.n)) || 1));
    const have = new Set(units.map((u) => u.code.toUpperCase()));
    const next: DraftUnit[] = [];
    for (let k = 1; next.length < n && k < 1000; k++) {
      const code = `${prefix}-${String(k).padStart(2, "0")}`;
      if (!have.has(code)) next.push({ code, price: gen.price, state: "available", locked: false });
    }
    setUnits([...units, ...next]);
  }

  async function submit(e: React.FormEvent<HTMLFormElement>) {
    const v = form(e);
    setError("");
    const rate = toPaise(v.rate);
    if (!v.name) return setError("Enter the tool name.");
    if (rate <= 0) return setError("Enter the rent per day.");
    if (!units.length) return setError("Add at least one unit.");
    const codes = units.map((u) => u.code.trim().toUpperCase());
    if (codes.some((c) => !c) || new Set(codes).size < codes.length) return setError("Each unit needs its own code.");
    const body = {
      name: v.name, brand: v.brand || undefined, category: v.category || "Other", description: v.desc || undefined, art,
      ratePaise: rate, usualDepositPaise: toPaise(v.deposit), repairCostPaise: toPaise(v.repair), lowStock: Math.floor(Number(v.low) || 0),
      units: units.map((u, i) => ({ id: u.id, code: codes[i], purchasePricePaise: u.price === "" ? null : toPaise(u.price), state: u.state })),
    };
    let id = tool?.id;
    try {
      if (tool) await api("PUT", `/tools/${tool.id}`, body);
      else id = (await api<{ id: number }>("POST", "/tools", body)).id;
    } catch (err) {
      const d = errDetail(err);
      return setError(errText(err) + (d ? ` (${d})` : ""));
    }
    try {
      if (photo && id) await uploadPhoto(`/tools/${id}/photo`, photo);
    } catch (err) {
      await refresh();
      return setError(`The tool is saved, but the photo could not be saved: ${errText(err)}`);
    }
    await refresh();
    sheet.open(<ToolDetail id={id!} />);
  }

  return (
    <form onSubmit={submit} noValidate style={{ display: "grid", gap: 14 }}>
      <h2>{tool ? "Edit tool" : "Add tool"}</h2>
      <Field name="name" label="Tool name" value={tool?.name} />
      <div className="g2">
        <Field name="brand" label="Brand / model" value={tool?.brand} />
        <Field name="category" label="Category" value={tool?.category} />
        <Field name="rate" label="Rent per day (₹)" value={toRupees(tool?.ratePaise)} extra={Num} />
        <Field name="deposit" label="Usual deposit per unit (₹)" value={toRupees(tool?.usualDepositPaise)} extra={Num} />
        <Field name="low" label="Low stock alert at" value={tool?.lowStock ?? 1} extra={Num} />
        <label>Picture
          <select value={art} onChange={(e) => setArt(e.target.value)}>{ART_NAMES.map((a) => <option key={a}>{a}</option>)}</select>
        </label>
      </div>
      <div className="pic" style={{ height: 90 }}><ArtPic art={art} /></div>
      <PhotoTile label="Own photo of the tool (optional)" saved={tool?.hasPhoto} onChange={setPhoto} />
      <label>Description<textarea name="desc" rows={2} defaultValue={tool?.description ?? ""} /></label>
      <Field name="repair" label="Repair and other costs so far (₹)" value={toRupees(tool?.repairCostPaise ?? 0)} extra={Num} />

      <h3>Units and purchase price</h3>
      <p className="sub">Keep lost units in the list and mark them Lost, so their cost still counts. Leave a price empty if you don’t know it yet.</p>
      <div>
        {units.map((u, i) => (
          <div className="u" key={u.id ?? `n${i}`}>
            <input value={u.code} aria-label="Unit code" readOnly={u.locked} onChange={(e) => patch(i, { code: e.target.value })} />
            <input type="number" min={0} inputMode="numeric" placeholder="Bought at ₹" aria-label={`Purchase price of ${u.code}`} value={u.price} onChange={(e) => patch(i, { price: e.target.value })} />
            {u.locked
              ? <span className="tag grey">{STATE_LABEL[u.state]}</span>
              : <select aria-label="Unit condition" value={u.state} onChange={(e) => patch(i, { state: e.target.value as UnitState })}>
                  <option value="available">Available</option><option value="repair">In repair</option><option value="lost">Lost</option>
                </select>}
            {u.locked ? <span /> : <button type="button" className="bad" style={{ padding: 0 }} aria-label={`Remove ${u.code}`} onClick={() => setUnits(units.filter((_, j) => j !== i))}>×</button>}
          </div>
        ))}
      </div>
      <div className="g2">
        <label>New unit code starts with<input value={gen.prefix} placeholder="DRILL" onChange={(e) => setGen({ ...gen, prefix: e.target.value })} /></label>
        <label>How many to add<input type="number" min={1} max={50} value={gen.n} onChange={(e) => setGen({ ...gen, n: e.target.value })} /></label>
        <label>Bought at, each (₹)<input type="number" min={0} value={gen.price} onChange={(e) => setGen({ ...gen, price: e.target.value })} /></label>
      </div>
      <button type="button" className="soft" onClick={addUnits}>Add units</button>
      <Foot go="Save tool" error={error} extra={tool && (
        <button type="button" className="bad" onClick={() => sheet.open(
          <Confirm title={`Delete ${tool.name}?`} text={`This removes ${pl(tool.units.length, "unit")}. Old rentals stay in the history.`} go="Delete tool" call={() => api("DELETE", `/tools/${tool.id}`)} after={sheet.close} />,
        )}>Delete</button>
      )} />
    </form>
  );
}
export { nice };
