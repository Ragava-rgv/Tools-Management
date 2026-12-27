import { useState, type FormEvent } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { passwordSchema } from "@tr/shared";
import { api, ApiError, errText } from "./api";
import { deviceName } from "./format";

export type Me = { userId: number; role: "owner" | "admin" | "user"; name: string; shopId: number | null };

/** The logged-in user, or null. Checked again every minute. */
export function useMe() {
  return useQuery({
    queryKey: ["me"],
    queryFn: async () => {
      try {
        return await api<Me>("GET", "/auth/me");
      } catch (e) {
        if (e instanceof ApiError && e.status === 401) return null;
        throw e;
      }
    },
    retry: false,
    refetchInterval: 60_000,
  });
}

export function useLogout() {
  const qc = useQueryClient();
  return async () => {
    await api("POST", "/auth/logout").catch(() => {});
    qc.clear();
    await qc.invalidateQueries({ queryKey: ["me"] });
  };
}

export function LoginForm({ title, ownerMode }: { title: string; ownerMode?: boolean }) {
  const qc = useQueryClient();
  const [mobile, setMobile] = useState("");
  const [password, setPassword] = useState("");
  const [totp, setTotp] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  async function submit(e: FormEvent) {
    e.preventDefault();
    setError("");
    setBusy(true);
    try {
      await api("POST", "/auth/login", {
        mobile,
        password,
        totp: totp || undefined,
        device: deviceName(),
      });
      await qc.invalidateQueries({ queryKey: ["me"] });
    } catch (err) {
      setError(errText(err));
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className="auth">
      <h1>{title}</h1>
      <form className="card" onSubmit={submit} noValidate>
        <label>
          Mobile number
          <input type="tel" inputMode="numeric" autoComplete="username" value={mobile} onChange={(e) => setMobile(e.target.value)} />
        </label>
        <label>
          Password
          <input type="password" autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} />
        </label>
        {ownerMode && (
          <label>
            Authenticator code
            <input inputMode="numeric" autoComplete="one-time-code" maxLength={6} value={totp} onChange={(e) => setTotp(e.target.value)} />
          </label>
        )}
        {error && <p className="err" role="alert">{error}</p>}
        <button className="go full" type="submit" disabled={busy}>{busy ? "Please wait…" : "Log in"}</button>
      </form>
    </div>
  );
}

/** Opened from the one-time link: /setup#<token>. The token stays in the address after #, so it is never sent in a request URL. */
export function SetupForm({ title }: { title: string }) {
  const token = window.location.hash.slice(1);
  const [pw, setPw] = useState("");
  const [pw2, setPw2] = useState("");
  const [error, setError] = useState("");
  const [done, setDone] = useState(false);

  async function submit(e: FormEvent) {
    e.preventDefault();
    setError("");
    const ok = passwordSchema.safeParse(pw);
    if (!ok.success) return setError(ok.error.issues[0]?.message ?? "Check the password.");
    if (pw !== pw2) return setError("The two passwords are not the same.");
    try {
      await api("POST", "/auth/setup", { token, password: pw, device: deviceName() });
      window.history.replaceState(null, "", window.location.pathname); // remove the token from the address bar
      setDone(true);
    } catch (err) {
      setError(errText(err));
    }
  }
  if (!token) return <div className="auth"><h1>{title}</h1><p className="card">This link is not complete. Ask for a new one.</p></div>;
  if (done)
    return (
      <div className="auth">
        <h1>Password saved</h1>
        <p className="card">You can now log in with your mobile number and this password.</p>
        <a className="wa" href="/">Go to login</a>
      </div>
    );
  return (
    <div className="auth">
      <h1>{title}</h1>
      <form className="card" onSubmit={submit} noValidate>
        <p>Choose your password. Only you will know it.</p>
        <label>
          New password (10 or more characters)
          <input type="password" autoComplete="new-password" value={pw} onChange={(e) => setPw(e.target.value)} />
        </label>
        <label>
          Repeat password
          <input type="password" autoComplete="new-password" value={pw2} onChange={(e) => setPw2(e.target.value)} />
        </label>
        {error && <p className="err" role="alert">{error}</p>}
        <button className="go full" type="submit">Save password</button>
      </form>
    </div>
  );
}
