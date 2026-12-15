import { NextResponse } from "next/server";
import { randomBytes } from "crypto";
import { db } from "@/lib/db";
import { r2Configured } from "@/lib/r2";
import { transferUrl } from "@/lib/site";
import { clientFor } from "@/lib/clients";
import { filesOf, isExpired } from "@/lib/transfers";

export const dynamic = "force-dynamic";

// Liste des transferts (?client=nom pour ceux d'une fiche)
export async function GET(req: Request) {
  const client = new URL(req.url).searchParams.get("client");
  const list = await db.transfer.findMany({ orderBy: { createdAt: "desc" } });
  return NextResponse.json(list
    .filter((t) => !client || t.client.trim().toLowerCase() === client.trim().toLowerCase())
    .map((t) => ({ ...t, files: filesOf(t), url: transferUrl(t), expired: isExpired(t), r2: r2Configured() })));
}

// Nouveau transfert (brouillon : le compte à rebours de 48 h part à la mise en ligne)
export async function POST(req: Request) {
  if (!r2Configured()) return NextResponse.json({ error: "Stockage R2 non configuré." }, { status: 400 });
  const b = await req.json().catch(() => ({}));
  const title = String(b.title ?? "").trim().slice(0, 200) || "Projet";
  const client = String(b.client ?? "").trim().slice(0, 200);
  if (client) await clientFor(client).catch(() => {});
  const t = await db.transfer.create({ data: { token: randomBytes(12).toString("base64url"), title, client, message: String(b.message ?? "").slice(0, 2000) } });
  return NextResponse.json({ ...t, files: [], url: transferUrl(t) });
}
