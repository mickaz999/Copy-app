import { NextResponse } from "next/server";
import { db } from "@/lib/db";
import { abortUpload, completeUpload, safeName, startUpload } from "@/lib/r2";
import { filesOf, purgeTransfer, TRANSFER_HOURS } from "@/lib/transfers";
import { notifyTransfer } from "@/lib/transferMail";

export const dynamic = "force-dynamic";
export const maxDuration = 30;

// Envoi des fichiers (start / complete / abort), puis « publish » : lien actif 48 h
export async function POST(req: Request, { params }: { params: { id: string } }) {
  const t = await db.transfer.findUnique({ where: { id: params.id } });
  if (!t) return NextResponse.json({ error: "Transfert introuvable." }, { status: 404 });
  if (t.purgedAt) return NextResponse.json({ error: "Transfert expiré : fichiers supprimés." }, { status: 410 });
  const b = await req.json().catch(() => ({}));
  try {
    if (b.action === "start") {
      if (t.expiresAt) return NextResponse.json({ error: "Transfert déjà envoyé : crée-en un nouveau." }, { status: 400 });
      // Chemin dans le dossier gardé (sous-dossiers compris)
      const path = String(b.name ?? "fichier").split(/[\/]+/).filter((x) => x && x !== "..").map(safeName).join("/") || "fichier";
      return NextResponse.json(await startUpload(`transferts/${t.id}/${path}`, String(b.type ?? ""), Number(b.size) || 0));
    }
    if (b.action === "complete") {
      const key = String(b.key);
      if (!key.startsWith(`transferts/${t.id}/`)) throw new Error("Clé invalide.");
      await completeUpload(key, String(b.uploadId), b.etags ?? []);
      // Relecture : plusieurs fichiers terminent en même temps
      const cur = await db.transfer.findUnique({ where: { id: t.id } });
      const files = filesOf(cur!).filter((f) => f.key !== key);
      files.push({ key, name: key.slice(`transferts/${t.id}/`.length), size: Number(b.size) || 0 });
      await db.transfer.update({ where: { id: t.id }, data: { files: JSON.stringify(files) } });
      return NextResponse.json({ ok: true });
    }
    if (b.action === "abort") { await abortUpload(String(b.key), String(b.uploadId)); return NextResponse.json({ ok: true }); }
    if (b.action === "publish") {
      if (!filesOf(t).length) throw new Error("Aucun fichier envoyé.");
      const u = await db.transfer.update({ where: { id: t.id }, data: { expiresAt: new Date(Date.now() + TRANSFER_HOURS * 3600e3) } });
      const mailed = b.notify && u.client ? await notifyTransfer(u).catch(() => 0) : 0;
      return NextResponse.json({ ok: true, expiresAt: u.expiresAt, mailed });
    }
    return NextResponse.json({ error: "Action inconnue." }, { status: 400 });
  } catch (e) {
    return NextResponse.json({ error: (e as Error).message }, { status: 500 });
  }
}

// Suppression immédiate (fichiers R2 + fiche)
export async function DELETE(_: Request, { params }: { params: { id: string } }) {
  const t = await db.transfer.findUnique({ where: { id: params.id } });
  if (t) { await purgeTransfer(t); await db.transfer.delete({ where: { id: t.id } }); }
  return NextResponse.json({ ok: true });
}
