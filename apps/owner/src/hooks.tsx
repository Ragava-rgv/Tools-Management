import { createContext, useContext, useState, type ReactNode } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { api, errText } from "@tr/ui";
import type { Activity, Overview, Payment, Plan, Settings, Shop } from "./types";

// While a screen is open, refresh every 15 seconds.
const live = { refetchInterval: 15_000 } as const;
export const useShops = () =>
  useQuery({ queryKey: ["shops"], queryFn: () => api<{ shops: Shop[] }>("GET", "/owner/shops").then((r) => r.shops), ...live });
export const useOverview = () => useQuery({ queryKey: ["overview"], queryFn: () => api<Overview>("GET", "/owner/overview"), ...live });
export const usePlans = () =>
  useQuery({ queryKey: ["plans"], queryFn: () => api<{ plans: Plan[] }>("GET", "/owner/plans").then((r) => r.plans) });
export const useSettings = () =>
  useQuery({ queryKey: ["settings"], queryFn: () => api<{ settings: Settings }>("GET", "/owner/settings").then((r) => r.settings) });
export const useActivity = () =>
  useQuery({ queryKey: ["activity"], queryFn: () => api<{ activity: Activity[] }>("GET", "/owner/activity").then((r) => r.activity) });
export const usePayments = (q: string, offset: number) =>
  useQuery({
    queryKey: ["payments", q, offset],
    queryFn: () => api<{ payments: Payment[]; more: boolean }>("GET", `/owner/payments?q=${encodeURIComponent(q)}&offset=${offset}`),
  });

type ToastCtx = { show: (m: string) => void };
const Toast = createContext<ToastCtx>({ show() {} });
export const useToast = () => useContext(Toast);
export function ToastHost({ children }: { children: ReactNode }) {
  const [msg, setMsg] = useState("");
  const show = (m: string) => {
    setMsg(m);
    setTimeout(() => setMsg((c) => (c === m ? "" : c)), 6000);
  };
  return (
    <Toast.Provider value={{ show }}>
      {children}
      {msg && (
        <div id="toast" role="status">
          <span>{msg}</span>
          <button className="go" onClick={() => setMsg("")}>OK</button>
        </div>
      )}
    </Toast.Provider>
  );
}

/** Runs a change on the server, refreshes the lists, and shows the result. Returns the result or null on error. */
export function useAct() {
  const qc = useQueryClient();
  const { show } = useToast();
  return async function act<T>(fn: () => Promise<T>, done?: string): Promise<{ ok: true; data: T } | { ok: false; error: string }> {
    try {
      const data = await fn();
      await qc.invalidateQueries({ predicate: (q) => q.queryKey[0] !== "me" });
      if (done) show(done);
      return { ok: true, data };
    } catch (e) {
      return { ok: false, error: errText(e) };
    }
  };
}
