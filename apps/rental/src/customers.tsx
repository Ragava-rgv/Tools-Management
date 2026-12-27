import { useState } from "react";
import { isValidId, normalizeId, normalizeMobile, type IdType } from "@tr/shared";
import { api, ApiError, errText, uploadPhoto, useMe, useSheet } from "@tr/ui";
import { PhotoTile } from "./PhotoTile";
import { useCustomer } from "./hooks";
import type { Colour, CustomerFull } from "./types";
import { ColourTag, Confirm, Field, Foot, Line, form, useRefresh } from "./ui";

// ---------- add / edit ----------
export function CustomerForm({ customer, start }: { customer?: CustomerFull; start?: { name?: string; mobile?: string } }) {
  const sheet = useSheet();
  const refresh = useRefresh();
  const [error, setError] = useState("");
  const [existing, setExisting] = useState<{ id: number; name: string; colour: Colour; colourLabel: string } | null>(null);
  const [photos, setPhotos] = useState<{ front?: Blob; back?: Blob }>({});
  const [idType, setIdType] = useState<IdType>(customer?.idType === "Voter ID" ? "Voter ID" : "Aadhaar");

  async function submit(e: React.FormEvent<HTMLFormElement>) {
    const v = form(e);
    setError(""); setExisting(null);
    const mobile = normalizeMobile(v.mobile ?? "");
    const alt = v.altMobile ? normalizeMobile(v.altMobile) : undefined;
    const idNo = v.idNumber ? normalizeId(idType, v.idNumber) : undefined;
    if (!v.name || v.name.length < 2) return setError("Enter the full name.");
    if (!mobile) return setError("Enter a 10-digit mobile number starting with 6 to 9.");
    if (v.altMobile && !alt) return setError("The second number is not a 10-digit mobile number.");
    if (!customer && !idNo) return setError("Enter the ID number.");
    if (idNo && !isValidId(idType, idNo)) return setError(idType === "Aadhaar" ? "This Aadhaar number is not correct. Check all 12 digits." : "A voter ID has 3 letters and 7 digits, like ABC1234567.");
    if (!v.address) return setError("Enter the address.");
    if (!v.agreed) return setError("Ask the customer to agree before you save the ID.");
    const body = { name: v.name, mobile, altMobile: alt, idType, idNumber: idNo, address: v.address, workSite: v.workSite || undefined, referencePerson: v.referencePerson || undefined, note: v.note || undefined, agreed: true };
    let saved: CustomerFull;
    try {
      saved = (await api<{ customer: CustomerFull }>(customer ? "PUT" : "POST", customer ? `/customers/${customer.id}` : "/customers", body)).customer;
    } catch (err) {
      if (err instanceof ApiError && err.status === 409 && err.body.existing) {
        setExisting(err.body.existing);
        return setError(errText(err));
      }
      return setError(errText(err));
    }
    try {
      if (photos.front) await uploadPhoto(`/customers/${saved.id}/photos/front`, photos.front);
      if (photos.back) await uploadPhoto(`/customers/${saved.id}/photos/back`, photos.back);
    } catch (err) {
      await refresh();
      setPhotos({});
      return setError(`The customer is saved, but a photo could not be saved: ${errText(err)} Open the customer and add the photo again.`);
    }
    await refresh();
    sheet.open(<CustomerDetail id={saved.id} />);
  }
  return (
    <form onSubmit={submit} noValidate style={{ display: "grid", gap: 14 }}>
      <h2>{customer ? customer.name : "New customer"}</h2>
      <Field name="name" label="Full name, as on the ID" value={customer?.name ?? start?.name} />
      <div className="g2">
        <Field name="mobile" label="Mobile number" value={customer?.mobile ?? start?.mobile} type="tel" />
        <Field name="altMobile" label="Second number" value={customer?.altMobile} type="tel" />
        <label>ID proof
          <select value={idType} onChange={(e) => setIdType(e.target.value as IdType)}>
            <option>Aadhaar</option><option>Voter ID</option>
          </select>
        </label>
        <Field name="idNumber" label="ID number" extra={{ autoComplete: "off", placeholder: customer ? `${customer.idMasked}. Leave empty to keep` : "" }} />
      </div>
      <div className="g2">
        <PhotoTile label="ID front" saved={customer?.hasFront} onChange={(b) => setPhotos((p) => ({ ...p, front: b ?? undefined }))} />
        <PhotoTile label="ID back" saved={customer?.hasBack} onChange={(b) => setPhotos((p) => ({ ...p, back: b ?? undefined }))} />
      </div>
      <label>Address<textarea name="address" rows={2} defaultValue={customer?.address} /></label>
      <div className="g2">
        <Field name="workSite" label="Work site / use" value={customer?.workSite} />
        <Field name="referencePerson" label="Reference person and number" value={customer?.referencePerson} />
      </div>
      <Field name="note" label="Note" value={customer?.note} />
      <label className="r" style={{ flexWrap: "nowrap" }}>
        <input type="checkbox" name="agreed" defaultChecked={!!customer} style={{ width: 24, minHeight: 24, margin: 0, flex: "none" }} />
        Customer agrees that the shop keeps a copy of this ID
      </label>
      {existing && (
        <div className="sum">
          <Line a="Already saved as" b={existing.name} />
          <Line a="Colour" b={<ColourTag colour={existing.colour} label={existing.colourLabel} />} />
          <button type="button" className="go" style={{ marginTop: 8 }} onClick={() => sheet.open(<CustomerDetail id={existing.id} />)}>Open this customer</button>
        </div>
      )}
      <Foot go="Save customer" error={error} />
    </form>
  );
}

// ---------- detail ----------
export function CustomerDetail({ id }: { id: number }) {
  const { data: c, isLoading } = useCustomer(id);
  const sheet = useSheet();
  const [showIds, setShowIds] = useState(false);
  const role = useMe().data?.role;
  if (isLoading) return <p>Loading…</p>;
  if (!c) return (<><p>This customer is no longer here.</p><Foot /></>);
  const missing = !(c.hasFront && c.hasBack);
  return (
    <>
      <div className="r sb"><h2>{c.name}</h2><ColourTag colour={c.colour} label={c.colourLabel} /></div>
      <p className="sub">{c.colourWhy}</p>
      <div className="sum">
        <Line a="Mobile" b={c.mobile} />
        {c.altMobile && <Line a="Second number" b={c.altMobile} />}
        <Line a={c.idType} b={c.idMasked} />
        <Line a="Address" b={c.address} />
        {c.workSite && <Line a="Work site" b={c.workSite} />}
        {c.referencePerson && <Line a="Reference" b={c.referencePerson} />}
        {c.note && <Line a="Note" b={c.note} />}
      </div>
      {missing && <p className="err">ID photos missing. A rental can’t start until both are saved.</p>}
      {!missing && !showIds && <button type="button" className="soft" onClick={() => setShowIds(true)}>Show ID photos</button>}
      {showIds && (
        <div className="g2">
          <img src={`/customers/${c.id}/photos/front`} alt="ID front" style={{ width: "100%", borderRadius: 12 }} />
          <img src={`/customers/${c.id}/photos/back`} alt="ID back" style={{ width: "100%", borderRadius: 12 }} />
        </div>
      )}
      {showIds && <p className="sub">Each time ID photos are opened, it is recorded.</p>}
      <div className="r">
        <button type="button" className="go" onClick={() => sheet.open(<CustomerForm customer={c} />)}>Edit</button>
        {role === "admin" && <button type="button" className="soft" onClick={() => sheet.open(<ColourForm customer={c} />)}>Set colour</button>}
        {role === "admin" && <button type="button" className="bad" onClick={() => sheet.open(<Confirm title={`Delete ${c.name}?`} text="This deletes their ID photos and can’t be undone. Their past rentals stay in the history." go="Delete customer" call={() => api("DELETE", `/customers/${c.id}`)} after={sheet.close} />)}>Delete</button>}
      </div>
      <Foot />
    </>
  );
}

function ColourForm({ customer }: { customer: CustomerFull }) {
  const sheet = useSheet();
  const refresh = useRefresh();
  const [error, setError] = useState("");
  return (
    <form noValidate style={{ display: "grid", gap: 14 }} onSubmit={async (e) => {
      const v = form(e);
      const colour = (v.colour || null) as Colour | null;
      if (colour && (v.reason?.length ?? 0) < 3) return setError("Enter a reason.");
      try { await api("POST", `/customers/${customer.id}/colour`, { colour, reason: v.reason }); await refresh(); sheet.open(<CustomerDetail id={customer.id} />); } catch (err) { setError(errText(err)); }
    }}>
      <h2>Customer colour</h2>
      <p className="sub">Automatic colour now: {customer.colourAuto}. {customer.colourWhy}</p>
      <label>Colour
        <select name="colour" defaultValue={customer.overridden ? customer.colour : ""}>
          <option value="">Automatic</option><option value="green">Good</option><option value="yellow">OK</option><option value="red">Not good</option>
        </select>
      </label>
      <Field name="reason" label="Reason, if you set it by hand" />
      <Foot go="Save" error={error} />
    </form>
  );
}
