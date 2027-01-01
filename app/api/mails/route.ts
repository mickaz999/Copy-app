import { NextResponse } from "next/server";
import { randomUUID } from "crypto";
import { db } from "@/lib/db";
import { GMAIL_SCOPE, sendGmail } from "@/lib/google";
import { emailsOf } from "@/lib/clients";
import { MAX_FILES, cleanHtml, findEmails, plainText } from "@/lib/mailHtml";
import { mailAccount } from "@/lib/notify";
import { completeUpload, fileUrl, r2Configured, removeKeys, safeName, startUpload } from "@/lib/r2";
import { parseSignature, signatureHtml } from "@/lib/signature";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

type MFile = { key: string; name: string; type: string; size: number };
type Row = NonNullable<Awaited<ReturnType<typeof db.mail.findUnique>>>;
const list = <T,>(v: string): T[] => { try { return JSON.parse(v); } catch { return []; } };
const out = (m: Row) => ({ ...m, to: list<string>(m.to), cc: list<string>(m.cc), bcc: list<string>(m.bcc), files: list<MFile>(m.files) });
const fail = (error: string, status = 400) => NextResponse.json({ error }, { status });
const UNSURE = "Envoi pas confirmé : regarde dans les messages envoyés de Gmail avant de renvoyer.";

// Adresses d'envoi possibles : celle des Réglages d'abord, puis chaque compte Google connecté
async function senders() {
  const [main, accs, s] = await Promise.all([
    mailAccount(),
    db.googleAccount.findMany({ where: { scopes: { contains: GMAIL_SCOPE } }, orderBy: { createdAt: "asc" } }),
    db.notifSettings.findUnique({ where: { id: 1 } }),
  ]);
  const all = [
    ...(main && s?.sendAs ? [{ accountId: main.id, from: s.sendAs }] : []),
    ...(main ? [main, ...accs.filter((a) => a.id !== main.id)] : []).map((a) => ({ accountId: a.id, from: a.email })),
  ];
  const seen = new Set<string>();
  return all.map((x) => ({ ...x, id: `${x.accountId}|${x.from}` })).filter((x) => !seen.has(x.id) && seen.add(x.id));
}

export async function GET() {
  // Envoi coupé en route (serveur arrêté) : on rend le message sans prétendre qu'il est parti
  await db.mail.updateMany({ where: { status: "sending", updatedAt: { lt: new Date(Date.now() - 120_000) } }, data: { status: "draft", error: UNSURE } });
  const [mails, from, s, clients, prospects] = await Promise.all([
    db.mail.findMany({ orderBy: { updatedAt: "desc" }, take: 300 }),
    senders(),
    db.notifSettings.findUnique({ where: { id: 1 } }),
    db.client.findMany({ where: { hidden: false }, orderBy: { name: "asc" } }),
    db.prospect.findMany({ where: { email: { not: "" } }, select: { name: true, email: true } }),
  ]);
  const contacts = new Map<string, string>();
  const add = (email: string, name: string) => { const e = email.trim().toLowerCase(); if (e && !contacts.get(e)) contacts.set(e, name); };
  for (const c of clients) for (const e of emailsOf(c)) add(e, c.name);
  for (const p of prospects) add(p.email, p.name);
  const rows = mails.map(out);
  for (const m of rows) if (m.status === "sent") for (const e of [...m.to, ...m.cc, ...m.bcc]) add(e, "");
  return NextResponse.json({
    mails: rows, senders: from, signature: signatureHtml(parseSignature(s?.signature)), canAttach: r2Configured(),
    contacts: Array.from(contacts, ([email, name]) => ({ email, name })),
  });
}

export async function POST(req: Request) {
  const b = await req.json().catch(() => ({}));
  const id = String(b.id ?? "");

  // Brouillon : créé au premier enregistrement
  if (b.action === "save") {
    const mails = (v: unknown) => JSON.stringify(findEmails(Array.isArray(v) ? v.join(",") : "").slice(0, 100));
    const data = {
      sender: String(b.sender ?? "").slice(0, 300), to: mails(b.to), cc: mails(b.cc), bcc: mails(b.bcc),
      subject: String(b.subject ?? "").replace(/[\r\n]+/g, " ").slice(0, 300), html: cleanHtml(String(b.html ?? "").slice(0, 200_000)),
    };
    if (!id) return NextResponse.json(out(await db.mail.create({ data })));
    const r = await db.mail.updateMany({ where: { id, status: "draft" }, data });
    if (!r.count) return fail("Ce message est déjà parti.", 409);
    return NextResponse.json({ id });
  }

  const m = id ? await db.mail.findUnique({ where: { id } }) : null;
  if (!m) return fail("Message introuvable.", 404);
  const files = list<MFile>(m.files);

  if (b.action === "delete") {
    if (m.status === "sending") return fail("Envoi en cours.", 409);
    if (files.length && m.status === "draft" && r2Configured()) await removeKeys(files.map((f) => f.key)).catch(() => {});
    await db.mail.delete({ where: { id } });
    return NextResponse.json({ ok: true });
  }
  if (b.action === "reuse") return NextResponse.json(out(await db.mail.create({ data: { sender: m.sender, to: m.to, cc: m.cc, bcc: m.bcc, subject: m.subject, html: m.html } })));
  if (m.status !== "draft") return fail("Ce message est déjà parti.", 409);

  try {
    // Pièces jointes : envoyées par le navigateur directement sur R2
    if (b.action === "upload") {
      const size = Number(b.size) || 0;
      if (!r2Configured()) return fail("Le stockage R2 n'est pas configuré.");
      if (!size) return fail("Ce fichier est vide.");
      if (files.reduce((n, f) => n + f.size, 0) + size > MAX_FILES) return fail("15 Mo maximum par mail. Pour plus lourd, passe par Maderino Transfert et colle le lien.");
      return NextResponse.json(await startUpload(`mails/${id}/${randomUUID().slice(0, 8)}/${safeName(String(b.name ?? ""))}`, String(b.type ?? ""), size));
    }
    if (b.action === "attach") {
      const key = String(b.key ?? "");
      if (!key.startsWith(`mails/${id}/`) || key.includes("..")) return fail("Fichier inconnu.");
      await completeUpload(key, String(b.uploadId ?? ""), Array.isArray(b.etags) ? b.etags.map(String) : []);
      const type = String(b.type ?? "");
      const next = [...files, { key, name: safeName(String(b.name ?? "")), type: /^[\w.+-]+\/[\w.+-]+$/.test(type) ? type : "application/octet-stream", size: Number(b.size) || 0 }];
      await db.mail.update({ where: { id }, data: { files: JSON.stringify(next) } });
      return NextResponse.json({ files: next });
    }
    if (b.action === "detach") {
      const next = files.filter((f) => f.key !== b.key);
      if (next.length < files.length) await removeKeys([String(b.key)]).catch(() => {});
      await db.mail.update({ where: { id }, data: { files: JSON.stringify(next) } });
      return NextResponse.json({ files: next });
    }
  } catch (e) { return fail((e as Error).message, 502); }

  if (b.action !== "send") return fail("Action inconnue.");
  const [to, cc, bcc] = [m.to, m.cc, m.bcc].map((v) => list<string>(v));
  if (!to.length && !cc.length && !bcc.length) return fail("Ajoute au moins un destinataire.");
  if (!plainText(m.html) && !files.length) return fail("Le message est vide.");
  const all = await senders();
  if (!all.length) return fail("Aucun compte Google ne peut envoyer de mails : connecte-le dans Réglages.");
  const from = m.sender ? all.find((x) => x.id === m.sender) : all[0];
  if (!from) return fail("Cette adresse d'envoi n'est plus disponible : choisis-en une autre.");

  // Un seul envoi possible, même avec deux clics ou deux onglets
  const lock = await db.mail.updateMany({ where: { id, status: "draft" }, data: { status: "sending", error: "" } });
  if (!lock.count) return fail("Ce message est déjà en train de partir.", 409);
  try {
    const attachments = await Promise.all(files.map(async (f) => {
      const r = await fetch(await fileUrl(f.key), { cache: "no-store" }).catch(() => null);
      if (!r?.ok) throw new Error(`Pièce jointe illisible : ${f.name}. Retire-la et remets-la.`);
      return { name: f.name, type: f.type, data: new Uint8Array(await r.arrayBuffer()) };
    }));
    if (attachments.reduce((n, a) => n + a.data.length, 0) > MAX_FILES) throw new Error("15 Mo maximum par mail.");
    const html = `<div style="font-family:Arial,Helvetica,sans-serif;font-size:14px;line-height:1.5">${m.html}</div>`;
    await sendGmail(from.accountId, to.join(", "), m.subject, html, false, from.from, attachments, { cc: cc.join(", "), bcc: bcc.join(", ") });
  } catch (e) {
    // Réseau coupé pendant l'appel : impossible de savoir si Gmail a reçu le message
    const error = e instanceof TypeError ? UNSURE : (e as Error).message;
    await db.mail.update({ where: { id }, data: { status: "draft", error } });
    return fail(error, 502);
  }
  const sent = await db.mail.update({ where: { id }, data: { status: "sent", sentAt: new Date(), sender: from.id } });
  if (files.length) await removeKeys(files.map((f) => f.key)).catch(() => {});
  return NextResponse.json(out(sent));
}
