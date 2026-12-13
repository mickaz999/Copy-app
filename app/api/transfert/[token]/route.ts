import { NextResponse } from "next/server";
import { db } from "@/lib/db";
import { fileUrl } from "@/lib/r2";
import { tokenOf } from "@/lib/site";
import { filesOf, isExpired, purgeTransfer } from "@/lib/transfers";
import { listZip } from "@/lib/zipList";

export const dynamic = "force-dynamic";

// Page publique d'un transfert : liens de téléchargement, valables jusqu'à l'expiration seulement
export async function GET(req: Request, { params }: { params: { token: string } }) {
  const t = await db.transfer.findUnique({ where: { token: tokenOf(params.token) } });
  if (!t || !t.expiresAt) return NextResponse.json({ error: "Lien introuvable." }, { status: 404 });
  if (isExpired(t)) {
    // Expiré : suppression tout de suite si le cron n'est pas encore passé
    await purgeTransfer(t).catch(() => {});
    return NextResponse.json({ error: "Ce lien a expiré : les fichiers ont été supprimés.", expired: true, title: t.title }, { status: 410 });
  }
  // Contenu d'un zip : ?zip=<nom du fichier>
  const zip = new URL(req.url).searchParams.get("zip");
  if (zip) {
    const f = filesOf(t).find((x) => x.name === zip);
    if (!f || !/\.zip$/i.test(f.name)) return NextResponse.json({ error: "Zip introuvable." }, { status: 404 });
    try { return NextResponse.json({ entries: await listZip(await fileUrl(f.key, undefined, 300), f.size) }); }
    catch (e) { return NextResponse.json({ error: (e as Error).message }, { status: 422 }); }
  }
  const left = Math.max(60, Math.floor((t.expiresAt.getTime() - Date.now()) / 1000));
  const files = await Promise.all(filesOf(t).map(async (f) => ({ name: f.name, size: f.size, url: await fileUrl(f.key, f.name.split("/").pop(), left), view: await fileUrl(f.key, undefined, left) })));
  return NextResponse.json({ title: t.title, client: t.client, message: t.message, expiresAt: t.expiresAt, files });
}

// Compteur de téléchargements
export async function POST(_: Request, { params }: { params: { token: string } }) {
  await db.transfer.update({ where: { token: tokenOf(params.token) }, data: { downloads: { increment: 1 } } }).catch(() => {});
  return NextResponse.json({ ok: true });
}
