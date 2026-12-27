import { useState, type ReactNode } from "react";
import { api, errText, useSheet } from "@tr/ui";
import { useQueryClient } from "@tanstack/react-query";
import { ART } from "./art";
import { useOnline } from "./hooks";
import type { Colour, Tool } from "./types";

export const Pic = ({ t }: { t: Pick<Tool, "art" | "id" | "hasPhoto"> }) =>
  t.hasPhoto ? <img src={`/tools/${t.id}/photo`} alt="" loading="lazy" /> : <svg viewBox="0 0 122 90" aria-hidden="true" dangerouslySetInnerHTML={{ __html: ART[t.art] ?? ART.Toolbox! }} />;
export const ArtPic = ({ art }: { art: string }) => <svg viewBox="0 0 122 90" aria-hidden="true" dangerouslySetInnerHTML={{ __html: ART[art] ?? ART.Toolbox! }} />;

export const ColourTag = ({ colour, label }: { colour: Colour; label: string }) => <span className={`tag ${colour}`}>{label}</span>;

export function Field(p: { name: string; label: string; value?: string | number | null; type?: string; extra?: object }) {
  return (
    <label>
      {p.label}
      <input name={p.name} type={p.type ?? "text"} defaultValue={p.value ?? ""} {...p.extra} />
    </label>
  );
}
export const Num = { type: "number", min: 0, inputMode: "numeric" as const };
export const form = (e: React.FormEvent<HTMLFormElement>) => {
  e.preventDefault();
  return Object.fromEntries([...new FormData(e.currentTarget)].map(([k, v]) => [k, typeof v === "string" ? v.trim() : ""]));
};
export const Line = ({ a, b }: { a: ReactNode; b: ReactNode }) => (<div><span>{a}</span><b>{b}</b></div>);

/** The bottom of every form. Saving is switched off without internet, because a rental must never be saved offline. */
export function Foot({ go, error, extra }: { go?: string; error?: string; extra?: ReactNode }) {
  const sheet = useSheet();
  const online = useOnline();
  return (
    <>
      {error && <p className="err" role="alert">{error}</p>}
      {!online && go && <p className="offline">No internet. You can’t save until it is back.</p>}
      {go && <button className="go full" type="submit" disabled={!online}>{go}</button>}
      <div className="r">
        <button type="button" className="soft" onClick={sheet.close}>{go ? "Cancel" : "Close"}</button>
        {extra}
      </div>
    </>
  );
}

export function useRefresh() {
  const qc = useQueryClient();
  return () => qc.invalidateQueries({ predicate: (q) => q.queryKey[0] !== "me" });
}

/** A confirm dialog with one button. */
export function Confirm(p: { title: string; text: string; go: string; call: () => Promise<unknown>; after: () => void; done?: string }) {
  const refresh = useRefresh();
  const [error, setError] = useState("");
  return (
    <form noValidate style={{ display: "grid", gap: 14 }} onSubmit={async (e) => {
      e.preventDefault();
      try { await p.call(); await refresh(); p.after(); } catch (err) { setError(errText(err)); }
    }}>
      <h2>{p.title}</h2>
      <p>{p.text}</p>
      <Foot go={p.go} error={error} />
    </form>
  );
}
export { api };
