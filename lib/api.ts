"use client";

// Prévient la barre d'activité (components/BusyBar) qu'un enregistrement commence (+1) ou se termine (-1)
export const BUSY_EVENT = "api-busy";
const busy = (n: number) => { if (typeof window !== "undefined") window.dispatchEvent(new CustomEvent(BUSY_EVENT, { detail: n })); };

export async function api<T = any>(path: string, method = "GET", body?: unknown): Promise<T> {
  if (method === "GET") return call<T>(path, method, body);
  busy(1);
  try { return await call<T>(path, method, body); } finally { busy(-1); }
}

async function call<T>(path: string, method: string, body?: unknown): Promise<T> {
  const res = await fetch(`/api/${path}`, {
    method,
    headers: body ? { "Content-Type": "application/json" } : undefined,
    body: body ? JSON.stringify(body) : undefined,
  });
  if (res.status === 401) window.location.href = "/login";
  if (!res.ok) throw new Error(await res.text());
  return res.json();
}

export const eur = (n: number) =>
  n.toLocaleString("fr-FR", { style: "currency", currency: "EUR" });

export const isoDay = (d: Date) =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
