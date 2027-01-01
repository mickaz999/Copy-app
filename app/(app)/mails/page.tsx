"use client";
import { useEffect, useState } from "react";
import { ChevronLeft, Paperclip, PenLine, Repeat2, Trash2 } from "lucide-react";
import { api } from "@/lib/api";
import { plainText } from "@/lib/mailHtml";
import MailCompose, { errText, mo, type MailInfo, type MailRow } from "@/components/MailCompose";

const when = (iso: string, full = false) => {
  const d = new Date(iso);
  if (full) return d.toLocaleString("fr-FR", { weekday: "long", day: "numeric", month: "long", year: "numeric", hour: "2-digit", minute: "2-digit" });
  return d.toDateString() === new Date().toDateString() ? d.toLocaleTimeString("fr-FR", { hour: "2-digit", minute: "2-digit" }) : d.toLocaleDateString("fr-FR", { day: "numeric", month: "short", ...(d.getFullYear() !== new Date().getFullYear() ? { year: "numeric" } : {}) });
};

// Mails écrits à la main : envoyés par Gmail avec l'adresse et la signature des Réglages
export default function Mails() {
  const [info, setInfo] = useState<MailInfo | null>(null);
  const [tab, setTab] = useState<"sent" | "draft">("sent");
  const [q, setQ] = useState("");
  const [open, setOpen] = useState("");
  const [edit, setEdit] = useState<{ n: number; mail: MailRow | null } | null>(null);
  const [msg, setMsg] = useState("");
  const load = () => api<MailInfo>("mails").then(setInfo).catch((e) => setMsg(errText(e)));
  useEffect(() => { load(); }, []);
  useEffect(() => { if (!msg) return; const t = setTimeout(() => setMsg(""), 6000); return () => clearTimeout(t); }, [msg]);

  const name = (e: string) => info?.contacts.find((c) => c.email === e)?.name || e;
  const people = (m: MailRow) => [...m.to, ...m.cc, ...m.bcc].map(name).join(", ") || "Sans destinataire";
  const write = (mail: MailRow | null) => setEdit({ n: Date.now(), mail });
  const act = async (action: "reuse" | "delete", m: MailRow) => {
    if (action === "delete" && !confirm(m.status === "sent" ? "Retirer ce message de l'app ? Il reste dans ton Gmail." : "Supprimer ce brouillon ?")) return;
    try { const r = await api<MailRow>("mails", "POST", { action, id: m.id }); setOpen(""); if (action === "reuse") write(r); load(); } catch (e) { setMsg(errText(e)); }
  };

  const drafts = info?.mails.filter((m) => m.status !== "sent") ?? [];
  const t = q.trim().toLowerCase();
  const shown = (tab === "sent" ? info?.mails.filter((m) => m.status === "sent") ?? [] : drafts).filter((m) => !t || `${people(m)} ${[...m.to, ...m.cc, ...m.bcc].join(" ")} ${m.subject} ${plainText(m.html)}`.toLowerCase().includes(t));
  const cur = info?.mails.find((m) => m.id === open);

  return (
    <div className="content narrow">
      <div className="eyebrow">mails</div>
      <div className="ml-head">
        <h1 className="title">écris, <span className="accent">c'est envoyé.</span></h1>
        <button className="primary" disabled={!info || !!edit} onClick={() => write(null)}><PenLine size={16} /> Nouveau message</button>
      </div>
      {msg && <p className="ml-msg" role="status">{msg}</p>}

      {cur ? (
        <section className="settings-card ml-view">
          <div className="row"><button className="ghost" onClick={() => setOpen("")}><ChevronLeft size={17} /> Retour</button><span style={{ flex: 1 }} /><button onClick={() => act("reuse", cur)} disabled={!!edit}><Repeat2 size={15} /> Réutiliser</button><button className="ghost" aria-label="Supprimer" title="Supprimer" onClick={() => act("delete", cur)}><Trash2 size={16} /></button></div>
          <h2>{cur.subject || "(sans objet)"}</h2>
          <div className="muted">{when(cur.sentAt ?? cur.updatedAt, true)}<br />De : {cur.sender.split("|").slice(1).join("|")}{cur.to.length > 0 && <><br />À : {cur.to.join(", ")}</>}{cur.cc.length > 0 && <><br />Cc : {cur.cc.join(", ")}</>}{cur.bcc.length > 0 && <><br />Cci : {cur.bcc.join(", ")}</>}</div>
          <div className="ml-html" dangerouslySetInnerHTML={{ __html: cur.html }} />
          {cur.files.length > 0 && <div className="mc-files">{cur.files.map((x) => <span key={x.key} className="mc-file"><Paperclip size={14} /><span>{x.name}</span><em>{mo(x.size)}</em></span>)}</div>}
        </section>
      ) : (
        <>
          <div className="row ml-filter">
            <div className="seg"><button className={tab === "sent" ? "on pick-on" : ""} onClick={() => setTab("sent")}>Envoyés</button><button className={tab === "draft" ? "on pick-on" : ""} onClick={() => setTab("draft")}>Brouillons{drafts.length ? ` (${drafts.length})` : ""}</button></div>
            <input type="search" placeholder="Rechercher" aria-label="Rechercher dans les mails" value={q} onChange={(e) => setQ(e.target.value)} />
          </div>
          {!info ? <p className="muted">Chargement…</p> : !shown.length ? <p className="muted ml-empty">{t ? "Aucun mail trouvé." : tab === "sent" ? "Les mails que tu envoies d'ici apparaîtront là. Les réponses arrivent dans ta boîte Gmail." : "Aucun brouillon."}</p> : (
            <div className="ml-list">
              {shown.map((m) => (
                <button key={m.id} disabled={m.status === "sending" || (m.status === "draft" && !!edit)} onClick={() => (m.status === "sent" ? setOpen(m.id) : write(m))}>
                  <b>{people(m)}</b>
                  <span className="ml-sub">{m.error && <em>Pas parti · </em>}{m.status === "sending" && <em>Envoi en cours · </em>}{m.subject || "(sans objet)"}<i> {plainText(m.html).slice(0, 140)}</i></span>
                  <time>{m.files.length > 0 && <Paperclip size={13} />}{when(m.sentAt ?? m.updatedAt)}</time>
                </button>
              ))}
            </div>
          )}
        </>
      )}
      {edit && info && <MailCompose key={edit.n} mail={edit.mail} info={info} onClose={() => { setEdit(null); load(); }} onSent={() => { setEdit(null); setTab("sent"); setOpen(""); setMsg("Message envoyé ✓"); load(); }} />}
    </div>
  );
}
