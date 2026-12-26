import { DROP_DAYS, LINK_DAYS } from "@/lib/frameio";
import { sendGmail } from "@/lib/google";
import { mailAccount } from "@/lib/notify";
import { PUBLIC_URL, slugify } from "@/lib/site";
import { randomBytes } from "crypto";
import { db } from "@/lib/db";

export const nameKey = (n: string) => n.trim().toLowerCase();
export const emailsOf = (c: { emails: string }) => { try { return JSON.parse(c.emails || "[]") as string[]; } catch { return []; } };

export type Billing = { siren: string; address: string; zip: string; city: string; vat: string; email: string; phone: string };
const BILLING_KEYS = ["siren", "address", "zip", "city", "vat", "email", "phone"] as const;
export const billingOf = (c: { billing: string }): Billing => {
  let b: Partial<Billing> = {};
  try { b = JSON.parse(c.billing || "{}"); } catch {}
  return { siren: "", address: "", zip: "", city: "", vat: "", email: "", phone: "", ...b };
};
export const cleanBilling = (b: any): Billing => Object.fromEntries(BILLING_KEYS.map((k) => [k, String(b?.[k] ?? "").trim().slice(0, 300)])) as Billing;

// Garde les coordonnées du client d'un devis ou d'une facture dans sa fiche (les champs remplis remplacent les anciens)
export async function rememberBuyer(buyer: unknown) {
  try {
    const b = typeof buyer === "string" ? JSON.parse(buyer) : buyer;
    if (!b?.name || !String(b.name).trim()) return;
    const c = await clientFor(String(b.name));
    if (!c) return;
    const next = cleanBilling(b);
    const old = billingOf(c);
    const merged = Object.fromEntries(BILLING_KEYS.map((k) => [k, next[k] || old[k]]));
    await db.client.update({ where: { id: c.id }, data: { billing: JSON.stringify(merged) } });
    if (next.email) await addClientEmail(c.name, next.email);
  } catch {}
}

// Fiche client (créée au besoin) pour un nom de client de livraison
export async function clientFor(name: string) {
  const k = nameKey(name);
  if (!k) return null;
  const found = await db.client.findUnique({ where: { nameKey: k } });
  if (found) return found;
  try { return await db.client.create({ data: { nameKey: k, name: name.trim(), key: randomBytes(9).toString("base64url") } }); }
  catch { return db.client.findUnique({ where: { nameKey: k } }); }
}

// Ajout sûr d'un mail : l'écriture ne passe que si la liste n'a pas bougé entre-temps (sinon on relit et on recommence),
// pour que deux mails ajoutés en même temps (deux personnes sur le lien, devis + lien…) ne s'écrasent pas
export async function addClientEmail(name: string, email: string) {
  const mail = email.trim().toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(mail)) return;
  for (let i = 0; i < 5; i++) {
    const c = i === 0 ? await clientFor(name) : await db.client.findUnique({ where: { nameKey: nameKey(name) } });
    if (!c) return;
    const list = emailsOf(c);
    if (list.includes(mail)) return;
    const r = await db.client.updateMany({ where: { id: c.id, emails: c.emails }, data: { emails: JSON.stringify([...list, mail]) } });
    if (r.count) return;
  }
}

// ——— Espace client et mails au client ———

// Lien lisible : /c/nom-du-client-<clé> (la clé = 12 derniers caractères, c'est elle qui compte)
const slug = slugify;
export const spaceUrl = (c: { key: string; name?: string }) => `${PUBLIC_URL}/c/${(c.name && slug(c.name)) || "client"}-${c.key}`;
export const keyFromSlug = (s: string) => decodeURIComponent(s).slice(-12);
const esc = (t: string) => t.replace(/[&<>"]/g, (ch) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[ch]!));

// Ce qui est en cours, tous clients confondus : la base écarte déjà les liens expirés
// (mêmes règles que expiryOf et dropExpiry) et ne renvoie que les champs utiles
export async function activeItems() {
  const now = new Date();
  const live = (days: number) => ({ OR: [{ expiresAt: { gt: now } }, { expiresAt: null, createdAt: { gt: new Date(now.getTime() - days * 864e5) } }] });
  const [deliveries, drops, transfers] = await Promise.all([
    db.delivery.findMany({ where: { mode: "page", ...live(LINK_DAYS) }, orderBy: { createdAt: "desc" }, select: { token: true, title: true, client: true, kind: true, storage: true, files: true, approved: true, approvedV: true, validation: true, expiresAt: true, createdAt: true } }),
    db.dropLink.findMany({ where: { active: true, ...live(DROP_DAYS) }, orderBy: { createdAt: "desc" }, select: { token: true, title: true, client: true, expiresAt: true, createdAt: true } }),
    db.transfer.findMany({ where: { purgedAt: null, expiresAt: { gt: now } }, orderBy: { createdAt: "desc" }, select: { token: true, title: true, client: true, expiresAt: true } }),
  ]);
  return { deliveries, drops, transfers };
}

export function mailHtml(title: string, lines: string[], button: string, href: string) {
  return `<div style="font-family:Inter,Arial,sans-serif;max-width:480px;margin:auto;color:#1c1814">
    <h2 style="margin:0 0 12px">${title}</h2>
    <p>Bonjour,</p>
    ${lines.map((l) => `<p>${l}</p>`).join("")}
    <p style="margin-top:24px"><a href="${href}" style="background:#ff6a00;color:#fff;text-decoration:none;padding:10px 18px;border-radius:999px;font-weight:600;font-size:14px">${button}</a></p>
  </div>`;
}

// « Nouvelle livraison » / « Nouveau lien de dépôt » : mail à tous les mails connus du client
export async function notifyClient(kind: "delivery" | "drop", id: string) {
  const acc = await mailAccount();
  if (!acc) return 0;
  const item = kind === "delivery" ? await db.delivery.findUnique({ where: { id } }) : await db.dropLink.findUnique({ where: { id } });
  if (!item || !item.client.trim()) return 0;
  const c = await clientFor(item.client);
  const to = c ? emailsOf(c) : [];
  if (!c || !to.length) return 0; // pas de mail connu : rien à envoyer, sans erreur
  const t = esc(item.title);
  const [subject, html] = kind === "delivery"
    ? [`Nouvelle livraison · ${item.title}`, mailHtml("Ta livraison est en ligne", [`<b>${t}</b> t'attend sur ton espace.`, "Tu peux la regarder, laisser tes retours et la valider."], "Voir ma livraison", spaceUrl(c))]
    : [`Envoie-moi tes fichiers · ${item.title}`, mailHtml("Tu peux déposer tes fichiers", [`Un espace de dépôt <b>${t}</b> est ouvert pour toi.`, "Dépose tes rushs directement depuis ton espace, ils m'arrivent tout de suite."], "Déposer mes fichiers", spaceUrl(c))];
  for (const e of to) await sendGmail(acc.id, e, subject, html);
  return to.length;
}

// Lien de l'espace du client d'une livraison / d'un dépôt (vide = pas de client, ex. agence)
export async function spaceFor(name: string) {
  if (!name.trim()) return "";
  const c = await clientFor(name).catch(() => null);
  return c ? spaceUrl(c) : "";
}
// Espaces de plusieurs clients d'un coup : une seule requête pour les fiches existantes, création des manquantes en parallèle
export async function spacesFor(names: string[]) {
  const uniq = Array.from(new Set(names.map((n) => n.trim()).filter(Boolean)));
  const out = new Map<string, string>();
  if (!uniq.length) return out;
  const found = await db.client.findMany({ where: { nameKey: { in: uniq.map(nameKey).filter(Boolean) } } }).catch(() => []);
  const byKey = new Map(found.map((c) => [c.nameKey, c]));
  await Promise.all(uniq.map(async (n) => {
    const c = byKey.get(nameKey(n)) ?? (await clientFor(n).catch(() => null));
    out.set(n, c ? spaceUrl(c) : "");
  }));
  return out;
}
export const spacePath = (url: string) => url.replace(/^https?:\/\/[^/]+/, "");
