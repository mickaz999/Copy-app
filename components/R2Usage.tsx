"use client";
import { useEffect, useState } from "react";
import { HardDrive } from "lucide-react";
import { api } from "@/lib/api";

type Usage = { rushs: number; livraisons: number; month?: { month: string; gb: number; cost: number }; history: { month: string; gb: number; cost: number }[]; budget: number; freeGb: number; rushDays: number; sentDays: number };
const go = (n: number) => (n >= 1e9 ? `${(n / 1e9).toFixed(1)} Go` : `${Math.round(n / 1e6)} Mo`);
const usd = (n: number) => `${n.toFixed(2).replace(".", ",")} $`;
const EUR = 0.92; // conversion indicative
const monthName = (m: string) => new Date(`${m}-01T12:00:00`).toLocaleDateString("fr-FR", { month: "short" });

// Compteur de facturation Cloudflare R2 : volume stocké, estimation du mois, alerte de budget, 6 derniers mois
export default function R2Usage() {
  const [u, setU] = useState<Usage | null>(null);
  const [err, setErr] = useState("");
  const [budget, setBudget] = useState("");
  const [saved, setSaved] = useState(false);
  useEffect(() => { api<Usage>("r2?usage=1").then((x) => { setU(x); setBudget(String(x.budget)); }).catch((e) => setErr((e as Error).message)); }, []);
  if (err) return <section className="settings-card"><p className="muted small">Stockage R2 illisible : {err}</p></section>;
  if (!u) return null;
  const total = u.rushs + u.livraisons;
  const cost = u.month?.cost ?? 0;
  const over = u.budget > 0 && cost > u.budget;
  const max = Math.max(0.01, ...u.history.map((h) => h.cost), u.budget || 0);
  return (
    <section className="settings-card">
      <div className="sc-head"><HardDrive size={18} /> <h3>Stockage R2</h3></div>
      <div className="r2-total"><b>{go(total)}</b> <span className="muted small">stockés aujourd&apos;hui</span></div>
      <div className="r2-split">
        <span>Rushs reçus <b>{go(u.rushs)}</b> <span className="muted small">(gardés {u.rushDays} j)</span></span>
        <span>Livraisons <b>{go(u.livraisons)}</b> <span className="muted small">({u.sentDays} j après l&apos;envoi)</span></span>
      </div>
      <div className={`r2-cost ${over ? "neg" : ""}`}>
        Estimation du mois : <b>≈ {usd(cost)}</b> <span className="muted small">(~{(cost * EUR).toFixed(2).replace(".", ",")} €, {u.freeGb} Go gratuits déduits)</span>
      </div>
      <div className="r2-hist" aria-label="Coût des 6 derniers mois">
        {u.history.map((h) => (
          <div key={h.month} className="r2-hist-col" title={`${h.month} : ${usd(h.cost)} · ${h.gb.toFixed(1)} Go en moyenne`}>
            <span className="small">{h.cost >= 0.01 ? usd(h.cost) : "0 $"}</span>
            <i style={{ height: `${Math.max(2, (h.cost / max) * 60)}px` }} className={u.budget > 0 && h.cost > u.budget ? "over" : ""} />
            <span className="muted small">{monthName(h.month)}</span>
          </div>
        ))}
      </div>
      <label className="field-line">Alerte si l&apos;estimation du mois dépasse ($, 0 = pas d&apos;alerte)
        <input type="number" min={0} step={1} value={budget} onChange={(e) => { setBudget(e.target.value); setSaved(false); }}
          onBlur={async () => { await api("r2", "POST", { budget: Number(budget) }); setSaved(true); }} />
      </label>
      {saved && <span className="muted small">Enregistré.</span>}
      <p className="muted small">Estimation calculée par l&apos;app au tarif R2 (0,015 $ par Go et par mois). Les téléchargements sont gratuits.</p>
    </section>
  );
}
