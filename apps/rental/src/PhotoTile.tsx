import { useEffect, useState } from "react";
import { kb, shrinkPhoto } from "./photo";

/** Take a photo or upload one. The photo is shrunk on the device, and kept until the form is saved. */
export function PhotoTile(p: { label: string; saved?: boolean; onChange: (b: Blob | null) => void; shape?: "id" | "tool" }) {
  const [url, setUrl] = useState<string | null>(null);
  const [size, setSize] = useState("");
  const [error, setError] = useState("");
  useEffect(() => () => { if (url) URL.revokeObjectURL(url); }, [url]);

  async function pick(file?: File) {
    if (!file) return;
    setError("");
    try {
      const blob = await shrinkPhoto(file);
      setUrl(URL.createObjectURL(blob));
      setSize(kb(blob));
      p.onChange(blob);
    } catch {
      setError("Could not read this photo. Use a JPG or PNG.");
    }
  }
  return (
    <div className="idp">
      <div>
        {url ? <img src={url} alt={`${p.label}, new photo`} /> : <div className="ph">{p.saved ? `${p.label}: saved` : p.label}</div>}
      </div>
      {url && <p className="sub">{size}. Check that the text is easy to read.</p>}
      {error && <p className="err">{error}</p>}
      <label className="fb">Take photo<input type="file" accept="image/*" capture="environment" aria-label={`Take photo, ${p.label}`} onChange={(e) => { pick(e.target.files?.[0]); e.target.value = ""; }} /></label>{" "}
      <label className="fb">Upload<input type="file" accept="image/*" aria-label={`Upload, ${p.label}`} onChange={(e) => { pick(e.target.files?.[0]); e.target.value = ""; }} /></label>
    </div>
  );
}
