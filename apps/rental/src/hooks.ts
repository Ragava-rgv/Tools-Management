import { useEffect, useState } from "react";
import { useInfiniteQuery, useQuery } from "@tanstack/react-query";
import { api } from "@tr/ui";
import type { CustomerRow, CustomerFull, Tool } from "./types";

export const useOnline = () => {
  const [on, setOn] = useState(navigator.onLine);
  useEffect(() => {
    const u = () => setOn(true), d = () => setOn(false);
    addEventListener("online", u);
    addEventListener("offline", d);
    return () => { removeEventListener("online", u); removeEventListener("offline", d); };
  }, []);
  return on;
};

const CACHE = "tr_tools_cache";
/** Everything stored on this device. Cleared at logout. Never ID photos or ID numbers. */
export const clearDeviceData = () => Object.keys(localStorage).filter((k) => k.startsWith("tr_")).forEach((k) => localStorage.removeItem(k));

type ToolsPage = { tools: Tool[]; more: boolean; categories: string[] };
const readCache = (): { pages: ToolsPage[]; pageParams: number[] } | undefined => {
  try {
    const p = JSON.parse(localStorage.getItem(CACHE) ?? "null") as ToolsPage | null;
    return p ? { pages: [p], pageParams: [0] } : undefined;
  } catch { return undefined; }
};

/** Tools, 50 at a time. The first page is kept on the device so the app opens fast, and refreshes every 15 seconds while open. */
export function useTools(q: string, category: string) {
  const plain = !q && !category;
  return useInfiniteQuery({
    queryKey: ["tools", q, category],
    initialPageParam: 0,
    queryFn: async ({ pageParam }) => {
      const r = await api<ToolsPage>("GET", `/tools?q=${encodeURIComponent(q)}&category=${encodeURIComponent(category)}&offset=${pageParam}`);
      if (plain && pageParam === 0) try { localStorage.setItem(CACHE, JSON.stringify(r)); } catch { /* storage full: fine */ }
      return r;
    },
    getNextPageParam: (last, all) => (last.more ? all.length * 50 : undefined),
    initialData: plain ? readCache() : undefined,
    refetchInterval: 15_000,
  });
}

export function useCustomers(q: string) {
  return useInfiniteQuery({
    queryKey: ["customers", q],
    initialPageParam: 0,
    queryFn: ({ pageParam }) => api<{ customers: CustomerRow[]; more: boolean }>("GET", `/customers?q=${encodeURIComponent(q)}&offset=${pageParam}`),
    getNextPageParam: (last, all) => (last.more ? all.length * 50 : undefined),
    refetchInterval: 15_000,
  });
}

export const useCustomer = (id: number) =>
  useQuery({ queryKey: ["customer", id], queryFn: () => api<{ customer: CustomerFull }>("GET", `/customers/${id}`).then((r) => r.customer) });
export const useTool = (id: number) =>
  useQuery({ queryKey: ["tool", id], queryFn: () => api<{ tool: Tool }>("GET", `/tools/${id}`).then((r) => r.tool) });

/** Debounced value, so searching waits for a pause in typing. */
export function useDebounced<T>(v: T, ms = 250): T {
  const [x, setX] = useState(v);
  useEffect(() => { const t = setTimeout(() => setX(v), ms); return () => clearTimeout(t); }, [v, ms]);
  return x;
}
