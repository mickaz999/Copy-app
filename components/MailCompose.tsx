"use client";
import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import Link from "next/link";
import { Bold, Italic, Link2, List, ListOrdered, Paperclip, Send, Trash2, Underline, X } from "lucide-react";
import { api } from "@/lib/api";
import { findEmails, plainText } from "@/lib/mailHtml";
import { newUploadState, sendParts } from "@/lib/upload";

export type MFile = { key: string; name: string; type: string; size: number };
export type MailRow = { id: string; status: string; sender: string; to: string[]; cc: string[]; bcc: string[]; subject: string; html: string; files: MFile[]; error: string; sentAt: string | null; updatedAt: string };
export type Contact = { email: string; name: string };
export type MailInfo = { mails: MailRow[]; senders: { id: string; from: string }[]; signature: string; canAttach: boolean; contacts: Contact[] };

export const errText = (e: unknown) => { const m = (e as Error)?.message ?? String(e); try { return JSON.parse(m).error ?? m; } catch { return /fetch|load failed/i.test(m) ? "Connexion coupée." : m; } };
export const mo = (n: number) => (n < 1e6 ? `${Math.max(1, Math.round(n / 1e3))} Ko` : `${(n / 1e6).toFixed(1).replace(".", ",")} Mo`);

// Destinataires en étiquettes, avec les mails des clients et prospects proposés pendant la frappe
function Recipients({ label, value, onChange, contacts, focus, children }: { label: string; value: string[]; onChange: (v: string[]) => void; contacts: Contact[]; focus?: boolean; children?: React.ReactNode }) {
  const [q, setQ] = useState("");
  const [on, setOn] = useState(0);
  const t = q.trim().toLowerCase();
  const found = t ? contacts.filter((c) => !value.includes(c.email) && `${c.name} ${c.email}`.toLowerCase().includes(t)).slice(0, 6) : [];
  const add = (text: string) => { const e = findEmails(text); if (e.length) onChange(Array.from(new Set([...value, ...e]))); setQ(e.length ? "" : text.trim()); setOn(0); };
  return (
    <div className="mc-line">
      <span className="mc-label">{label}</span>
      <div className="mc-chips">
        {value.map((e) => <span key={e} className="mc-chip" title={e}>{contacts.find((c) => c.email === e)?.name || e}<button type="button" aria-label={`Retirer ${e}`} onClick={() => onChange(value.filter((x) => x !== e))}><X size={13} /></button></span>)}
        <input type="text" inputMode="email" autoCapitalize="off" autoCorrect="off" autoComplete="off" spellCheck={false} aria-label={label} autoFocus={focus} value={q}
          onChange={(e) => { const v = e.target.value; if (/[,;\n]/.test(v)) add(v); else { setQ(v); setOn(0); } }}
          onPaste={(e) => { const v = e.clipboardData.getData("text"); if (findEmails(v).length) { e.preventDefault(); add(v); } }}
          onBlur={() => add(q)}
          onKeyDown={(e) => {
            if (e.key === "ArrowDown" && found.length) { e.preventDefault(); setOn((on + 1) % found.length); }
            else if (e.key === "ArrowUp" && found.length) { e.preventDefault(); setOn((on + found.length - 1) % found.length); }
            else if ((e.key === "Enter" && !e.ctrlKey && !e.metaKey) || (e.key === "Tab" && q)) { e.preventDefault(); add(found[on]?.email ?? q); }
            else if (e.key === "Backspace" && !q && value.length) onChange(value.slice(0, -1));
          }} />
        {t && !found.length && !findEmails(q).length && <span className="mc-bad">adresse incomplète</span>}
      </div>
      {children}
      {found.length > 0 && (
        <div className="mc-found" role="listbox">
          {found.map((c, i) => <button type="button" role="option" aria-selected={i === on} key={c.email} className={i === on ? "on" : ""} onPointerDown={(e) => e.preventDefault()} onClick={() => add(c.email)}>{c.name && <b>{c.name}</b>}<span>{c.email}</span></button>)}
        </div>
      )}
    </div>
  );
}

export default function MailCompose({ mail, info, onClose, onSent }: { mail: MailRow | null; info: MailInfo; onClose: () => void; onSent: () => void }) {
  const [f, setF] = useState({ sender: info.senders.find((s) => s.id === mail?.sender)?.id ?? info.senders[0]?.id ?? "", to: mail?.to ?? [], cc: mail?.cc ?? [], bcc: mail?.bcc ?? [], subject: mail?.subject ?? "" });
  const [files, setFiles] = useState<MFile[]>(mail?.files ?? []);
  const [more, setMore] = useState(!!(mail?.cc.length || mail?.bcc.length));
  const [up, setUp] = useState<{ name: string; pct: number } | null>(null);
  const [state, setState] = useState("");
  const [err, setErr] = useState(mail?.error ?? "");
  const [busy, setBusy] = useState(false);
  const box = useRef<HTMLDivElement>(null), picker = useRef<HTMLInputElement>(null);
  const id = useRef(mail?.id ?? ""), timer = useRef<ReturnType<typeof setTimeout>>(), dirty = useRef(false), closed = useRef(false);
  const now = useRef(f); now.current = f;
  // Un enregistrement à la fois, sinon deux brouillons seraient créés
  const chain = useRef<Promise<void>>(Promise.resolve());

  useEffect(() => { if (box.current && mail) box.current.innerHTML = mail.html; }, [mail]);
  useEffect(() => () => clearTimeout(timer.current), []);

  const save = (force = false) => {
    clearTimeout(timer.current);
    const run = chain.current.then(async () => {
      if (!dirty.current && !(force && !id.current)) return;
      dirty.current = false;
      try {
        const r = await api<{ id: string }>("mails", "POST", { action: "save", id: id.current, ...now.current, html: box.current?.innerHTML ?? "" });
        id.current = r.id; setState("Brouillon enregistré");
      } catch (e) { dirty.current = true; setState("Brouillon pas enregistré"); throw e; }
    });
    chain.current = run.catch(() => {});
    return run;
  };
  const touch = () => { dirty.current = true; setErr(""); clearTimeout(timer.current); timer.current = setTimeout(() => save().catch(() => {}), 1000); };
  const set = (p: Partial<typeof f>) => { setF((x) => ({ ...x, ...p })); touch(); };
  const empty = () => !f.to.length && !f.cc.length && !f.bcc.length && !f.subject.trim() && !files.length && !plainText(box.current?.innerHTML ?? "");

  async function close() {
    if (busy || closed.current) return;
    if (up && !confirm("Une pièce jointe est en cours d'envoi. Fermer quand même ?")) return;
    setBusy(true);
    try {
      if (empty()) { clearTimeout(timer.current); await chain.current; if (id.current) await api("mails", "POST", { action: "delete", id: id.current }); }
      else await save();
      closed.current = true; onClose();
    } catch (e) { setErr(`Brouillon pas enregistré : ${errText(e)} Laisse cette fenêtre ouverte et réessaie.`); setBusy(false); }
  }

  async function trash() {
    if (!empty() && !confirm("Supprimer ce brouillon ?")) return;
    setBusy(true); clearTimeout(timer.current); dirty.current = false;
    try { await chain.current; if (id.current) await api("mails", "POST", { action: "delete", id: id.current }); closed.current = true; onClose(); }
    catch (e) { setErr(errText(e)); setBusy(false); }
  }

  async function send() {
    if (busy || up) return;
    if (!f.to.length && !f.cc.length && !f.bcc.length) { setErr("Ajoute au moins un destinataire."); return; }
    if (!f.subject.trim() && !confirm("Envoyer sans objet ?")) return;
    setBusy(true); setErr(""); dirty.current = true;
    try { await save(); await api("mails", "POST", { action: "send", id: id.current }); closed.current = true; onSent(); }
    catch (e) { setErr(errText(e)); setBusy(false); }
  }

  async function attach(list: File[]) {
    setErr("");
    try {
      await save(true);
      for (const file of list) {
        setUp({ name: file.name, pct: 0 });
        const meta = { id: id.current, name: file.name, type: file.type, size: file.size };
        const s = await api<{ key: string; uploadId: string; urls: { url: string; size: number }[] }>("mails", "POST", { action: "upload", ...meta });
        const etags = await sendParts(file, newUploadState(s.urls, ""), (n) => setUp({ name: file.name, pct: Math.round((n / file.size) * 100) }));
        setFiles((await api<{ files: MFile[] }>("mails", "POST", { action: "attach", ...meta, key: s.key, uploadId: s.uploadId, etags })).files);
      }
    } catch (e) { setErr(errText(e)); }
    setUp(null);
  }

  const cmd = (name: string, v?: string) => { box.current?.focus(); document.execCommand(name, false, v); touch(); };
  const link = () => {
    const sel = window.getSelection(), range = sel?.rangeCount ? sel.getRangeAt(0).cloneRange() : null;
    let url = (prompt("Adresse du lien") ?? "").trim();
    if (!url) return;
    if (!/^(https?:\/\/|mailto:|tel:)/i.test(url)) url = url.includes("@") ? `mailto:${url}` : `https://${url}`;
    box.current?.focus();
    if (range && box.current?.contains(range.startContainer)) { sel!.removeAllRanges(); sel!.addRange(range); }
    const esc = url.replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;");
    if (range && !range.collapsed) cmd("createLink", url); else cmd("insertHTML", `<a href="${esc}">${esc}</a>&nbsp;`);
  };
  const tools = [["bold", "Gras", Bold], ["italic", "Italique", Italic], ["underline", "Souligné", Underline], ["insertUnorderedList", "Liste à puces", List], ["insertOrderedList", "Liste numérotée", ListOrdered]] as const;
  const sendBtn = (c: string) => <button type="button" className={`primary ${c}`} disabled={busy || !!up || !info.senders.length} onClick={send}><Send size={15} /> {busy ? "Envoi…" : "Envoyer"}</button>;

  return createPortal(
    <div className="mc" role="dialog" aria-label="Nouveau message" onKeyDown={(e) => { if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) { e.preventDefault(); send(); } }}>
      <div className="mc-top">
        <button type="button" className="ghost mc-x" aria-label="Fermer et garder le brouillon" title="Fermer et garder le brouillon" disabled={busy} onClick={close}><X size={19} /></button>
        <b>{f.subject.trim() || "Nouveau message"}</b>
        <span className="mc-state" aria-live="polite">{state}</span>
        {sendBtn("mc-send-top")}
      </div>
      <div className="mc-scroll">
        {info.senders.length ? (
          <label className="mc-line"><span className="mc-label">De</span>
            {info.senders.length > 1 ? <select value={f.sender} onChange={(e) => set({ sender: e.target.value })}>{info.senders.map((s) => <option key={s.id} value={s.id}>{s.from}</option>)}</select> : <span className="mc-from">{info.senders[0].from}</span>}
          </label>
        ) : <p className="mc-err">Aucun compte Google ne peut envoyer de mails. <Link href="/reglages"><u>Connecte-le dans Réglages</u></Link>.</p>}
        <Recipients label="À" value={f.to} onChange={(to) => set({ to })} contacts={info.contacts} focus={!mail}>
          {!more && <button type="button" className="ghost mc-more" onClick={() => setMore(true)}>Cc Cci</button>}
        </Recipients>
        {more && <Recipients label="Cc" value={f.cc} onChange={(cc) => set({ cc })} contacts={info.contacts} />}
        {more && <Recipients label="Cci" value={f.bcc} onChange={(bcc) => set({ bcc })} contacts={info.contacts} />}
        <div className="mc-line"><input className="mc-subject" aria-label="Objet" placeholder="Objet" maxLength={300} value={f.subject} onChange={(e) => set({ subject: e.target.value })} /></div>
        <div ref={box} className="mc-body" contentEditable={!busy} suppressContentEditableWarning role="textbox" aria-multiline="true" aria-label="Message" data-ph="Écris ton message…" onInput={touch}
          onPaste={(e) => {
            const fs = Array.from(e.clipboardData.files);
            e.preventDefault();
            if (fs.length && info.canAttach) attach(fs); else document.execCommand("insertText", false, e.clipboardData.getData("text/plain"));
          }}
          onDrop={(e) => { const fs = Array.from(e.dataTransfer.files); if (fs.length) { e.preventDefault(); if (info.canAttach && !up) attach(fs); } }} />
        {info.signature ? <div className="mc-sign" title="Ta signature, modifiable dans Réglages" dangerouslySetInnerHTML={{ __html: info.signature }} /> : <p className="muted mc-nosign">Pas encore de signature. <Link href="/reglages"><u>Remplis-la dans Réglages</u></Link>, elle s'ajoutera toute seule.</p>}
      </div>
      {(files.length > 0 || up) && <div className="mc-files">
        {files.map((x) => <span key={x.key} className="mc-file"><Paperclip size={14} /><span>{x.name}</span><em>{mo(x.size)}</em><button type="button" aria-label={`Retirer ${x.name}`} disabled={busy || !!up} onClick={() => api<{ files: MFile[] }>("mails", "POST", { action: "detach", id: id.current, key: x.key }).then((r) => setFiles(r.files)).catch((e) => setErr(errText(e)))}><X size={14} /></button></span>)}
        {up && <span className="mc-file"><Paperclip size={14} /><span>{up.name}</span><em>{up.pct} %</em></span>}
      </div>}
      {err && <p className="mc-err" role="alert">{err}</p>}
      <div className="mc-bar">
        {sendBtn("mc-send")}
        {tools.map(([c, t, I]) => <button type="button" key={c} className="ghost" title={t} aria-label={t} onPointerDown={(e) => e.preventDefault()} onClick={() => cmd(c)}><I size={17} /></button>)}
        <button type="button" className="ghost" title="Lien" aria-label="Lien" onPointerDown={(e) => e.preventDefault()} onClick={link}><Link2 size={17} /></button>
        {info.canAttach && <button type="button" className="ghost" title="Pièce jointe (15 Mo maximum)" aria-label="Pièce jointe" disabled={busy || !!up} onClick={() => picker.current?.click()}><Paperclip size={17} /></button>}
        <input ref={picker} type="file" multiple hidden onChange={(e) => { const l = Array.from(e.target.files ?? []); e.target.value = ""; if (l.length) attach(l); }} />
        <button type="button" className="ghost mc-trash" title="Supprimer le brouillon" aria-label="Supprimer le brouillon" disabled={busy || !!up} onClick={trash}><Trash2 size={17} /></button>
      </div>
    </div>,
    document.body,
  );
}
