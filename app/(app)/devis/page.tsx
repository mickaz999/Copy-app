"use client";
import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { Check, FileDown, Minus, Paperclip, Plus, Save, Send, Trash2, Upload, X } from "lucide-react";
import Steps from "@/components/Steps";
import { api, eur, isoDay } from "@/lib/api";
import PricingCalc from "@/components/PricingCalc";
import { PdfSheet, canShareFiles, loadPdf, type Pdf } from "@/components/PdfSheet";

type Buyer = { name: string; siren: string; address: string; zip: string; city: string; email: string; vat: string; phone: string };
type Line = { label: string; qty: number; unitPrice: number };
type Quote = {
  id: string; number: string; date: string; validUntil: string; buyer: string; lines: string; note: string; discount: string;
  depositPct: number; status: "draft" | "sent" | "accepted" | "refused"; signedName: string; invoiceId: string; error: string; sentAt: string | null;
};
type Edit = { id?: string; number?: string; validUntil: string; buyer: Buyer; extra: Line[]; note: string; depositPct: number };

const EMPTY_BUYER: Buyer = { name: "", siren: "", address: "", zip: "", city: "", email: "", vat: "", phone: "" };
const STATUS = { draft: "Brouillon", sent: "Envoyé", accepted: "Validé", refused: "Refusé" } as const;
const parse = <T,>(s: string, d: T): T => { try { return JSON.parse(s) as T; } catch { return d; } };
const in30 = () => isoDay(new Date(Date.now() + 7 * 864e5)); // devis valable 1 semaine
const blank = (): Edit => ({ validUntil: in30(), buyer: { ...EMPTY_BUYER }, extra: [], note: "", depositPct: 50 });
const linesOf = (e: Edit): Line[] => e.extra.filter((l) => l.label.trim());
const sum = (lines: Line[]) => lines.reduce((s, l) => s + l.qty * l.unitPrice, 0);

// Devis : composé avec la grille tarifaire, envoyé au client, puis validé (devis signé glissé dans l'app) → facture brouillon
export default function Devis() {
  const router = useRouter();
  const [list, setList] = useState<Quote[]>([]);
  const [pdf, setPdf] = useState<Pdf | null>(null);
  // Mobile : on charge le PDF et on propose Envoyer / Télécharger (un onglet PDF y est souvent une impasse)
  async function showPdf(id: string, e?: { preventDefault: () => void }) {
    if (!canShareFiles()) return false;
    e?.preventDefault();
    try { setPdf(await loadPdf(`/api/quotes/${id}/pdf`, "Devis")); } catch (err) { alert((err as Error).message); }
    return true;
  }
  const [edit, setEdit] = useState<Edit>(blank);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState("");
  const [drag, setDrag] = useState<string | null>(null);

  const load = () => api<Quote[]>("quotes").then(setList).catch((e) => setMsg(`Liste des devis indisponible : ${(e as Error).message.slice(0, 200)}`));
  const [saved, setSaved] = useState<Buyer[]>([]);
  useEffect(() => { load(); api<Buyer[]>("clients/billing").then(setSaved).catch(() => {}); }, []);
  const lines = linesOf(edit);
  const total = sum(lines);
  const setBuyer = (b: Partial<Buyer>) => setEdit((e) => ({ ...e, buyer: { ...e.buyer, ...b } }));
  const setExtra = (i: number, l: Partial<Line>) => setEdit((e) => ({ ...e, extra: e.extra.map((x, j) => (j === i ? { ...x, ...l } : x)) }));

  // Reprend un devis existant dans le formulaire (prestations de la grille reconnues par leur nom)
  function open(q: Quote) {
    const extra = parse<Line[]>(q.lines, []);
    setEdit({ id: q.id, number: q.number, validUntil: q.validUntil.slice(0, 10), buyer: { ...EMPTY_BUYER, ...parse(q.buyer, {}) }, extra, note: q.note, depositPct: q.depositPct ?? 50 });
    setMsg("");
    window.scrollTo({ top: 0, behavior: "smooth" });
  }

  async function save(): Promise<string | null> {
    if (!lines.length) { setMsg("Ajoute au moins une prestation."); return null; }
    if (!edit.buyer.name.trim()) { setMsg("Indique le nom du client."); return null; }
    const body = { validUntil: edit.validUntil, buyer: edit.buyer, lines, note: edit.note, depositPct: edit.depositPct };
    if (edit.id) { await api(`quotes/${edit.id}`, "PATCH", body); return edit.id; }
    const q = await api<Quote>("quotes", "POST", body);
    setEdit((e) => ({ ...e, id: q.id, number: q.number }));
    return q.id;
  }

  async function saveOnly() {
    setBusy(true); setMsg("");
    try { if (await save()) { setMsg("Devis enregistré."); load(); } } catch (e) { setMsg(String((e as Error).message)); }
    setBusy(false);
  }

  async function send() {
    const noMail = !edit.buyer.email.trim();
    if (!confirm(noMail ? "Pas de mail client : le devis passe en « envoyé » et le PDF s'ouvre pour que tu l'envoies toi-même. Continuer ?" : `Envoyer le devis à ${edit.buyer.email} ?`)) return;
    const tab = noMail && !canShareFiles() ? window.open("", "_blank") : null;
    setBusy(true); setMsg("");
    try {
      const id = await save();
      if (!id) { tab?.close(); setBusy(false); return; }
      const res = await fetch(`/api/quotes/${id}/send`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({}) });
      const b = await res.json();
      if (!res.ok) throw new Error(b.error);
      if (tab) tab.location.href = `/api/quotes/${id}/pdf`;
      else if (noMail && !b.mailed) await showPdf(id);
      setMsg(b.mailed ? `Devis envoyé à ${edit.buyer.email}.` : "Devis marqué envoyé. Le PDF est prêt : tu peux l'envoyer toi-même.");
      setEdit(blank());
      load();
    } catch (e) { tab?.close(); setMsg(String((e as Error).message)); }
    setBusy(false);
  }

  // Devis validé : avec le fichier signé glissé (ou sans fichier) → facture brouillon ouverte dans Factures
  async function accept(q: Quote, file?: File) {
    const what = q.depositPct > 0 && q.depositPct < 100 ? `Une facture d'acompte de ${q.depositPct} % sera créée en brouillon.` : "Une facture brouillon sera créée.";
    if (!file && !confirm(`Valider le devis ${q.number}${q.signedName ? " (devis signé déjà reçu)" : " sans devis signé"} ? ${what}`)) return;
    if (file && file.size > 4 * 1024 * 1024) { alert("Fichier trop lourd (4 Mo maximum)."); return; }
    setBusy(true);
    try {
      let res: Response;
      if (file) { const fd = new FormData(); fd.append("file", file); res = await fetch(`/api/quotes/${q.id}/accept`, { method: "POST", body: fd }); }
      else res = await fetch(`/api/quotes/${q.id}/accept`, { method: "POST" });
      const b = await res.json();
      if (!res.ok) throw new Error(b.error);
      router.push(`/factures?open=${b.invoiceId}`);
    } catch (e) { alert(String((e as Error).message)); setBusy(false); }
  }

  // Fichier glissé dans l'espace retour : on retrouve le devis par son numéro dans le nom du fichier
  function dropAnywhere(file: File) {
    const pending = list.filter((q) => q.status === "sent");
    const num = file.name.match(/D-\d{4}-\d{3}/i)?.[0]?.toUpperCase();
    const q = (num && pending.find((x) => x.number === num)) || (pending.length === 1 ? pending[0] : undefined);
    if (!q) { alert(pending.length ? "Je ne retrouve pas le numéro du devis dans le nom du fichier : glisse-le directement sur la bonne ligne." : "Aucun devis en attente de retour."); return; }
    if (confirm(`Valider le devis ${q.number} (${parse<Buyer>(q.buyer, EMPTY_BUYER).name}) avec ce fichier ?`)) accept(q, file);
  }

  async function refuse(q: Quote) {
    if (!confirm(`Marquer le devis ${q.number} comme refusé ?`)) return;
    await api(`quotes/${q.id}`, "PATCH", { status: "refused" }); load();
  }
  async function remove(q: Quote) {
    if (!confirm(`Supprimer le devis ${q.number} ?`)) return;
    await api(`quotes/${q.id}`, "DELETE");
    if (edit.id === q.id) setEdit(blank());
    load();
  }

  const dropProps = (key: string, onFile: (f: File) => void) => ({
    onDragOver: (e: React.DragEvent) => { e.preventDefault(); setDrag(key); },
    onDragLeave: () => setDrag(null),
    onDrop: (e: React.DragEvent) => { e.preventDefault(); setDrag(null); const f = e.dataTransfer.files?.[0]; if (f) onFile(f); },
  });
  const pending = list.filter((q) => q.status === "sent");
  const locked = edit.id ? list.find((q) => q.id === edit.id)?.status === "accepted" : false;

  return (
    <div className="content wide">
      {pdf && <PdfSheet pdf={pdf} onClose={() => setPdf(null)} />}
      <div className="eyebrow">devis</div>
      <h1 className="title">on chiffre <span className="accent">le projet.</span></h1>

      {/* ── Retours de devis ── */}
      <div className="eyebrow" style={{ marginTop: 8 }}>retours de devis</div>
      <div
        className="card"
        {...dropProps("all", dropAnywhere)}
        style={{ cursor: "default", border: `2px dashed ${drag === "all" ? "var(--accent)" : "var(--border)"}`, background: drag === "all" ? "var(--accent-soft, rgba(255,107,43,.08))" : undefined }}
      >
        <div className="row muted" style={{ justifyContent: "center", padding: "5px 0" }}><Upload size={16} /> Glisse ici le devis signé renvoyé par le client : il est validé et passe en facture brouillon.</div>
        {pending.length > 0 && pending.map((q) => {
          const b = parse<Buyer>(q.buyer, EMPTY_BUYER);
          return (
            <div key={q.id} className="row" {...dropProps(q.id, (f) => accept(q, f))} style={{ padding: "8px 8px", borderTop: "1px solid var(--border)", borderRadius: 8, background: drag === q.id ? "rgba(255,107,43,.12)" : undefined }}>
              <b>{q.number}</b><span style={{ flex: 1 }}>{b.name}</span><span>{eur(sum(parse(q.lines, [])))}</span>
              <label className="ghost small gbutton" style={{ cursor: "pointer" }}><Paperclip size={14} /> Fichier signé<input type="file" hidden accept=".pdf,image/*" onChange={(e) => { const f = e.target.files?.[0]; if (f) accept(q, f); }} /></label>
              <button className="ghost small" disabled={busy} onClick={() => accept(q)}><Check size={14} /> {q.signedName ? "Valider à nouveau" : "Validé sans fichier"}</button>
              <button className="ghost small" onClick={() => refuse(q)}><X size={14} /> Refusé</button>
            </div>
          );
        })}
        {!pending.length && <div className="muted small" style={{ textAlign: "center" }}>Aucun devis en attente de retour.</div>}
      </div>

      {/* ── Formulaire du devis ── */}
      <div className="row" style={{ marginTop: 21, justifyContent: "space-between" }}>
        <div className="eyebrow">{edit.number ? `devis ${edit.number}` : "nouveau devis"}</div>
        {edit.id && <button className="ghost small" onClick={() => { setEdit(blank()); setMsg(""); }}><Plus size={14} /> Nouveau devis</button>}
      </div>
      <fieldset disabled={locked || busy} style={{ border: 0, padding: 0, margin: 0 }}>
        <div className="card" style={{ cursor: "default" }}>
          {!locked && <Steps steps={["Client", "Prestations", "Envoi"]} at={!edit.buyer.name.trim() ? 0 : !lines.length ? 1 : 2} />}
          <div className="row">
            <input style={{ flex: 2 }} list="saved-clients" placeholder="Client (nom ou société)" value={edit.buyer.name} onChange={(e) => { const k = saved.find((b) => b.name.toLowerCase() === e.target.value.toLowerCase()); setBuyer(k ? { ...EMPTY_BUYER, ...k } : { name: e.target.value }); }} />
            <datalist id="saved-clients">{saved.map((b) => <option key={b.name} value={b.name} />)}</datalist>
            <input style={{ flex: 2 }} placeholder="Mail du client" type="email" value={edit.buyer.email} onChange={(e) => setBuyer({ email: e.target.value })} />
            <input style={{ flex: 1 }} type="tel" placeholder="Téléphone" value={edit.buyer.phone ?? ""} onChange={(e) => setBuyer({ phone: e.target.value })} />
          </div>
          <div className="group-label">Facturation et trajet</div>
          <div className="row" style={{ marginTop: 8 }}>
            <input style={{ flex: 1 }} placeholder="SIREN (entreprise)" value={edit.buyer.siren} onChange={(e) => setBuyer({ siren: e.target.value })} />
            <input style={{ flex: 3 }} placeholder="Adresse" value={edit.buyer.address} onChange={(e) => setBuyer({ address: e.target.value })} />
            <input style={{ flex: 1 }} placeholder="Code postal" value={edit.buyer.zip} onChange={(e) => setBuyer({ zip: e.target.value })} />
            <input style={{ flex: 2 }} placeholder="Ville" value={edit.buyer.city} onChange={(e) => setBuyer({ city: e.target.value })} />
            <label className="muted small row">Valable jusqu&apos;au <input type="date" value={edit.validUntil} onChange={(e) => setEdit({ ...edit, validUntil: e.target.value })} /></label>
          </div>
        </div>

        <PricingCalc destination={[edit.buyer.address, edit.buyer.zip, edit.buyer.city].filter(Boolean).join(" ")} onAdd={(l) => setEdit((e) => ({ ...e, extra: [...e.extra, l] }))} />

        <div style={{ marginTop: 21 }}>
          <div className="eyebrow">lignes du devis</div>
          {!edit.extra.length && <p className="muted small">Ajoute des prestations avec le calculateur, ou une ligne libre.</p>}
          {edit.extra.map((l, i) => (
            <div key={i} className="row" style={{ marginBottom: 5 }}>
              <input style={{ flex: 4 }} placeholder="Libellé" value={l.label} onChange={(e) => setExtra(i, { label: e.target.value })} />
              <input style={{ width: 70 }} type="number" min={0} step="any" value={l.qty} onChange={(e) => setExtra(i, { qty: Number(e.target.value) })} />
              <input style={{ width: 100 }} type="number" min={0} step="any" value={l.unitPrice} onChange={(e) => setExtra(i, { unitPrice: Number(e.target.value) })} />
              <button type="button" className="ghost" onClick={() => setEdit({ ...edit, extra: edit.extra.filter((_, j) => j !== i) })}><Trash2 size={14} /></button>
            </div>
          ))}
          <button type="button" className="ghost small" onClick={() => setEdit({ ...edit, extra: [...edit.extra, { label: "", qty: 1, unitPrice: 0 }] })}><Plus size={14} /> Ligne libre</button>
          <div className="row" style={{ marginTop: 8 }}>
            <label className="check"><input type="checkbox" checked={edit.depositPct > 0} onChange={(e) => setEdit({ ...edit, depositPct: e.target.checked ? 50 : 0 })} /> Acompte à la validation</label>
            {edit.depositPct > 0 && <label className="muted small row"><input type="number" min={1} max={100} style={{ width: 70 }} value={edit.depositPct} onChange={(e) => setEdit({ ...edit, depositPct: Math.max(1, Math.min(100, Number(e.target.value) || 0)) })} /> % soit {eur((total * edit.depositPct) / 100)}</label>}
          </div>
          <textarea style={{ width: "100%", marginTop: 8 }} rows={2} placeholder="Note sur le devis (facultatif)" value={edit.note} onChange={(e) => setEdit({ ...edit, note: e.target.value })} />
        </div>
      </fieldset>

      <div className="card" style={{ position: "sticky", bottom: "var(--dock, 13px)", cursor: "default", marginTop: 13, zIndex: 2 }}>
        <div className="row" style={{ justifyContent: "space-between" }}>
          <div className="muted small" style={{ flex: 1 }}>{msg || (lines.length ? `${lines.length} prestation${lines.length > 1 ? "s" : ""} · HT, TVA non applicable` : "Sélectionne des prestations")}</div>
          <div className="row">
            <b style={{ fontSize: 22 }}>{eur(total)}</b>
            {!locked && <button className="ghost" disabled={busy} onClick={saveOnly}><Save size={16} /> Enregistrer</button>}
            {!locked && <button className="primary" disabled={busy || !lines.length} onClick={send}><Send size={16} /> Envoyer au client</button>}
          </div>
        </div>
      </div>

      {/* ── Mes devis ── */}
      <div className="eyebrow" style={{ marginTop: 34 }}>mes devis</div>
      {!list.length && msg.startsWith("Liste") && <p className="neg small">{msg}</p>}
      {!list.length && <p className="muted">Aucun devis pour l&apos;instant.</p>}
      {list.map((q) => {
        const b = parse<Buyer>(q.buyer, EMPTY_BUYER);
        return (
          <div key={q.id} className="card row" style={{ cursor: "default" }}>
            <b>{q.number}</b>
            <span style={{ flex: 1 }}>{b.name || "Sans client"} <span className="muted small">· {new Date(q.date).toLocaleDateString("fr-FR", { timeZone: "UTC" })}</span></span>
            <span>{eur(sum(parse(q.lines, [])))}</span>
            <span className={`tag ${q.status === "accepted" ? "ok" : q.status === "refused" ? "neg" : ""}`}>{STATUS[q.status]}</span>
            {q.signedName
              ? <a className="ghost small gbutton" href={`/api/quotes/${q.id}/pdf`} target="_blank" rel="noreferrer" onClick={(e) => showPdf(q.id, e)}><Paperclip size={14} /> Devis signé</a>
              : <a className="ghost small gbutton" href={`/api/quotes/${q.id}/pdf`} target="_blank" rel="noreferrer" onClick={(e) => showPdf(q.id, e)}><FileDown size={14} /> PDF</a>}
            {q.status === "accepted" && q.invoiceId && <button className="ghost small" onClick={() => router.push(`/factures?open=${q.invoiceId}`)}>Voir la facture</button>}
            {q.status !== "accepted" && !q.signedName && <button className="ghost small" onClick={() => open(q)}>Modifier</button>}
            {q.status !== "accepted" && <button className="ghost small" title="Supprimer" onClick={() => remove(q)}><Trash2 size={14} /></button>}
          </div>
        );
      })}
    </div>
  );
}
