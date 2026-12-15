import { NextResponse } from "next/server";
import { db } from "@/lib/db";
import { DROP_DAYS, dropExpiry } from "@/lib/frameio";
import { fileUrl, removeKeys } from "@/lib/r2";

// R2 : téléchargement d'un rush reçu (?file=<id du fichier>) par adresse signée
export async function GET(req: Request, { params }: { params: { id: string } }) {
  const id = new URL(req.url).searchParams.get("file") ?? "";
  const f = await db.dropFile.findFirst({ where: { id, linkId: params.id }, include: { link: true } });
  if (!f || f.link.storage !== "r2" || f.deletedAt) return NextResponse.json({ error: "Fichier introuvable ou déjà supprimé." }, { status: 404 });
  return NextResponse.redirect(await fileUrl(f.fileId, f.name, 24 * 3600));
}

export const dynamic = "force-dynamic";

export async function PATCH(req: Request, { params }: { params: { id: string } }) {
  const b = await req.json();
  const data: Record<string, unknown> = {};
  if (typeof b.active === "boolean") data.active = b.active;
  // Prolonger d'une semaine (à partir d'aujourd'hui si déjà expiré)
  if (b.action === "extend") {
    const cur = await db.dropLink.findUniqueOrThrow({ where: { id: params.id } });
    data.expiresAt = new Date(Math.max(Date.now(), dropExpiry(cur).getTime()) + DROP_DAYS * 864e5);
  }
  if (typeof b.title === "string") data.title = b.title.slice(0, 200);
  if (typeof b.message === "string") data.message = b.message.slice(0, 2000);
  return NextResponse.json(await db.dropLink.update({ where: { id: params.id }, data }));
}

export async function DELETE(_: Request, { params }: { params: { id: string } }) {
  // R2 : les rushs reçus partent avec le lien
  const l = await db.dropLink.findUnique({ where: { id: params.id }, include: { files: true } });
  if (l?.storage === "r2") await removeKeys(l.files.filter((f) => !f.deletedAt).map((f) => f.fileId)).catch(() => {});
  return NextResponse.json(await db.dropLink.delete({ where: { id: params.id } }));
}
