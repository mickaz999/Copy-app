import { NextResponse } from "next/server";
import { COOKIE as SESSION, verifyToken } from "@/lib/auth";
import { db } from "@/lib/db";
import { transferUrl } from "@/lib/site";
import { type DFile } from "@/lib/media";
import { fileUrl } from "@/lib/r2";
import { activeItems, addClientEmail, emailsOf, keyFromSlug, nameKey } from "@/lib/clients";
import { dropExpiry, expiryOf } from "@/lib/frameio";
import { getSettings, sendPush } from "@/lib/notify";

export const dynamic = "force-dynamic";
export const maxDuration = 30;

const cleanEmail = (v: unknown) => {
  const e = String(v ?? "").trim().toLowerCase().slice(0, 200);
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e) ? e : "";
};
const COOKIE = { path: "/", maxAge: 5 * 365 * 864e2, sameSite: "lax" as const, secure: true, httpOnly: true };

// Espace client : toutes ses livraisons et dépôts en cours (les expirés disparaissent)
export async function GET(req: Request, { params }: { params: { key: string } }) {
  // Fiche et contenu lus en même temps : un seul aller-retour vers la base
  const [c, all] = await Promise.all([db.client.findUnique({ where: { key: keyFromSlug(params.key) } }), activeItems()]);
  if (!c) return NextResponse.json({ error: "Lien invalide." }, { status: 404 });
  const cookie = req.headers.get("cookie")?.match(/(?:^|;\s*)liv_viewer=([^;]+)/)?.[1];
  const email = cleanEmail(req.headers.get("x-viewer")) || cleanEmail(cookie ? decodeURIComponent(cookie) : "");
  // Mail obligatoire pour chaque visiteur, demandé une seule fois par appareil (toi connecté : pas de demande)
  const admin = await verifyToken(req.headers.get("cookie")?.match(new RegExp(`(?:^|;\\s*)${SESSION}=([^;]+)`))?.[1]);
  if (!email && !admin) return NextResponse.json({ needEmail: true, name: c.name }, { status: 401 });
  // Mail retenu par l'appareil : il sert seulement à ne pas redemander ; il ne rejoint la fiche que s'il est tapé ici (POST)
  const mine = <T extends { client: string }>(l: T[]) => l.filter((x) => nameKey(x.client) === c.nameKey);
  // Livraison créée mais rien d'envoyé pour l'instant (brouillon) : le client ne la voit pas
  const deliveries = mine(all.deliveries).filter((d) => d.storage !== "r2" || d.files !== "[]");
  const items = await Promise.all(deliveries.map(async (d) => {
    const files: DFile[] = JSON.parse(d.files || "[]");
    // Aperçu léger rangé sur R2 (adresse signée ici, sans appel extérieur) : dernière version, ou premier fichier d'une galerie.
    // Jamais l'original : une photo pèse plusieurs Mo.
    const thumb = d.storage !== "r2" ? "" : (d.kind === "videos" ? files.find((f) => f.thumb) : files[files.length - 1])?.thumb ?? "";
    const approved = d.kind === "videos" ? (JSON.parse(d.approved || "[]") as number[]).length === files.length && files.length > 0 : files.length > 0 && d.approvedV === files.length; // la dernière version, pas une ancienne
    return { token: d.token, title: d.title, thumb: thumb ? await fileUrl(thumb).catch(() => "") : "", photo: files.length > 0 && files.every((f) => f.mime?.startsWith("image")), kind: d.kind, count: files.length, approved, validation: d.validation, expiresAt: expiryOf(d), createdAt: d.createdAt };
  }));
  const res = NextResponse.json({
    name: c.name,
    deliveries: items,
    transfers: mine(all.transfers).map((t) => ({ url: transferUrl(t), title: t.title, expiresAt: t.expiresAt })),
    drops: mine(all.drops).map((l) => ({ token: l.token, title: l.title, expiresAt: dropExpiry(l), createdAt: l.createdAt })),
  });
  if (email && !cookie && !admin) res.cookies.set("liv_viewer", email, COOKIE);
  return res;
}

// { email } : première visite, le mail est gardé dans la fiche et sur l'appareil
export async function POST(req: Request, { params }: { params: { key: string } }) {
  const c = await db.client.findUnique({ where: { key: keyFromSlug(params.key) } });
  if (!c) return NextResponse.json({ error: "Lien invalide." }, { status: 404 });
  const b = await req.json().catch(() => ({}));
  const email = cleanEmail(b.email);
  if (!email) return NextResponse.json({ error: "Adresse mail invalide." }, { status: 400 });
  const known = emailsOf(c).includes(email);
  await addClientEmail(c.name, email);
  if (!known) {
    const s = await getSettings();
    if (s.pushEnabled) await sendPush({ title: `Espace ouvert · ${c.name}`, body: `${email} a ouvert son espace client.`, url: "/clients", tag: `esp-${c.id}` }).catch(() => {});
  }
  const res = NextResponse.json({ ok: true, email });
  res.cookies.set("liv_viewer", email, COOKIE);
  return res;
}
