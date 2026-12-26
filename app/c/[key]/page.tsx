"use client";
import { useEffect, useRef, useState } from "react";
import { CheckCircle2, CloudUpload, Download, Film, Images, ChevronRight } from "lucide-react";
import Logo from "@/components/Logo";
import { fetchJson } from "@/lib/fetchJson";
import { deliveryUrl, dropUrl } from "@/lib/site";
import LivLoader from "@/components/LivLoader";
import ContactBlock from "@/components/ContactBlock";

type Del = { token: string; title: string; thumb: string; photo?: boolean; kind: string; count: number; approved: boolean; validation: boolean; expiresAt: string; createdAt: string };
type Drop = { token: string; title: string; expiresAt: string };
type Data = { name: string; deliveries: Del[]; drops: Drop[]; transfers?: { url: string; title: string; expiresAt: string }[] };

const keyOf = (s: string) => decodeURIComponent(s).slice(-12);
const left = (iso: string) => {
  const n = Math.ceil((Date.parse(iso) - Date.now()) / 864e5);
  return n <= 1 ? "expire demain" : `encore ${n} jours`;
};

// Dernier contenu gardé sur l'appareil : l'espace s'affiche tout de suite, puis se met à jour
const FRESH = 5 * 3600e3; // adresses des aperçus signées pour 6 h
type Saved = { at: number; d: Data };
const alive = (d: Data): Data => {
  const ok = (x: { expiresAt: string }) => Date.parse(x.expiresAt) > Date.now();
  return { ...d, deliveries: d.deliveries.filter(ok), drops: d.drops.filter(ok), transfers: d.transfers?.filter(ok) };
};
function Thumb({ src, photo }: { src: string; photo?: boolean }) {
  const [st, setSt] = useState<"load" | "ok" | "err">("load");
  if (!src || st === "err") return <span className="esp-thumb">{photo ? <Images size={20} /> : <Film size={20} />}</span>;
  return <span className={`esp-thumb ${st}`}><img src={src} alt="" onLoad={() => setSt("ok")} onError={() => setSt("err")} /></span>;
}
const STEPS = ["Ouverture de ton espace", "Récupération de tes livraisons", "Connexion lente, ça charge toujours"];

export default function Espace({ params }: { params: { key: string } }) {
  const url = `/api/espace/${params.key}`;
  const [d, setD] = useState<Data | null>(null);
  const [gate, setGate] = useState("");
  const [mail, setMail] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const slot = `esp:${keyOf(params.key)}`;
  const saved = useRef<Saved | null>(null);
  const forget = () => { saved.current = null; try { localStorage.removeItem(slot); } catch {} };
  const viewer = () => { try { return localStorage.getItem("liv-viewer") ?? ""; } catch { return ""; } };

  const load = (who = viewer()) => fetchJson(url, { headers: { "x-viewer": who } }).then(async ({ ok, status, j }) => {
    // Accès retiré ou lien supprimé : on efface aussi ce qui était gardé sur l'appareil
    if (status === 401 || status === 404) { forget(); setD(null); }
    if (status === 401 && j.needEmail) { setGate(j.name); return; }
    if (!ok) throw new Error(j.error);
    // Aperçu déjà affiché et encore valable : même adresse gardée, l'image n'est pas retéléchargée
    const old = saved.current, path = (u: string) => u.split("?")[0];
    let at = Date.now();
    if (old && at - old.at < FRESH) {
      const prev = new Map(old.d.deliveries.map((x) => [x.token, x.thumb]));
      for (const x of j.deliveries as Del[]) { const p = prev.get(x.token); if (p && path(p) === path(x.thumb)) { x.thumb = p; at = old.at; } }
    }
    saved.current = { at, d: j };
    try { localStorage.setItem(slot, JSON.stringify(saved.current)); } catch {}
    setGate(""); setError(""); setD(j);
  }).catch((e) => setError(e.message));
  useEffect(() => {
    try {
      const s: Saved | null = JSON.parse(localStorage.getItem(slot) ?? "null");
      if (s?.d?.deliveries) {
        saved.current = s;
        const stale = Date.now() - s.at >= FRESH;
        setD(alive(stale ? { ...s.d, deliveries: s.d.deliveries.map((x) => ({ ...x, thumb: "" })) } : s.d));
      }
    } catch {}
    load();
  }, []);

  async function enter(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true); setError("");
    const r = await fetch(url, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ email: mail }) });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) { setBusy(false); setError(j.error ?? "Erreur"); return; }
    try { localStorage.setItem("liv-viewer", j.email); } catch {}
    await load(j.email);
    setBusy(false);
  }

  const logo = <a className="logo-link" href="https://maderinoprod.com" target="_blank" rel="noreferrer" aria-label="maderinoprod.com"><Logo /></a>;
  if (gate && !d) return (
    <div className="rdv liv-dark-solo"><form className="rdv-card" onSubmit={enter}>
      {logo}
      <h1>{gate}</h1>
      <p className="muted">Entre ton adresse mail pour accéder à ton espace. On ne te la redemandera plus, et tu recevras un rappel avant que tes liens expirent.</p>
      <input type="email" required autoFocus autoComplete="email" placeholder="ton@mail.com" value={mail} onChange={(e) => setMail(e.target.value)} />
      {error && <p className="neg small">{error}</p>}
      <button className="primary" disabled={busy}>{busy ? "…" : "Accéder à mon espace"}</button>
    </form></div>
  );
  if (error && !d) return <div className="rdv liv-dark-solo"><div className="rdv-card">{logo}<p className="neg">{error}</p><button disabled={busy} onClick={async () => { setBusy(true); await load(); setBusy(false); }}>{busy ? "Nouvel essai…" : "Réessayer"}</button><ContactBlock /></div></div>;
  if (!d) return <LivLoader steps={STEPS} />;

  const empty = !d.deliveries.length && !d.drops.length && !d.transfers?.length;
  return (
    <div className="rdv liv-dark-solo"><div className="rdv-card esp">
      {logo}
      <div><div className="muted small">Espace client</div><h1>{d.name}</h1></div>
      {error && <p className="muted small" role="status">Mise à jour impossible pour l&apos;instant : tu vois la dernière version enregistrée.</p>}
      {empty && <p className="muted">Rien en cours pour l&apos;instant. Tes prochaines livraisons apparaîtront ici.</p>}
      {d.deliveries.length > 0 && <div className="esp-sec"><h3>Tes livraisons</h3>
        {d.deliveries.map((x) => (
          <a key={x.token} className="esp-item" href={deliveryUrl({ token: x.token, client: d.name }).replace(/^https?:\/\/[^/]+/, "")}>
            <Thumb key={x.thumb} src={x.thumb} photo={x.photo} />
            <span className="esp-txt">
              <b>{x.title}</b>
              <span className="muted small">{x.approved ? <span className="esp-ok"><CheckCircle2 size={13} /> validée</span> : x.validation ? "à regarder et valider" : "prête"}{x.kind === "videos" && x.count > 1 && ` · ${x.count} ${x.photo ? "photos" : "fichiers"}`} · {left(x.expiresAt)}</span>
            </span>
            <ChevronRight size={18} className="muted" />
          </a>
        ))}
      </div>}
      {!!d.transfers?.length && <div className="esp-sec"><h3>Fichiers à télécharger (48 h)</h3>
        {d.transfers.map((x) => (
          <a key={x.url} className="esp-item" href={x.url.replace(/^https?:\/\/[^/]+/, "")}>
            <span className="esp-thumb"><Download size={20} /></span>
            <span className="esp-txt"><b>{x.title}</b><span className="muted small">à télécharger · {left(x.expiresAt)}</span></span>
            <ChevronRight size={18} className="muted" />
          </a>
        ))}
      </div>}
      {d.drops.length > 0 && <div className="esp-sec"><h3>Envoie-moi tes fichiers</h3>
        {d.drops.map((x) => (
          <a key={x.token} className="esp-item" href={dropUrl({ token: x.token, client: d.name }).replace(/^https?:\/\/[^/]+/, "")}>
            <span className="esp-thumb"><CloudUpload size={20} /></span>
            <span className="esp-txt"><b>{x.title}</b><span className="muted small">dépôt ouvert · {left(x.expiresAt)}</span></span>
            <ChevronRight size={18} className="muted" />
          </a>
        ))}
      </div>}
      <ContactBlock />
    </div></div>
  );
}
