import { db } from "@/lib/db";
import { r2Configured, removeKeys } from "@/lib/r2";

// Durée de validité d'un transfert : 48 h après la mise en ligne, puis suppression des fichiers
export const TRANSFER_HOURS = 48;

export type TFile = { key: string; name: string; size: number };
export const filesOf = (t: { files: string }): TFile[] => JSON.parse(t.files || "[]");
export const isExpired = (t: { expiresAt: Date | null; purgedAt: Date | null }) => !!t.purgedAt || (!!t.expiresAt && t.expiresAt.getTime() <= Date.now());

// Supprime les fichiers R2 d'un transfert (immédiat) et le marque purgé
export async function purgeTransfer(t: { id: string; files: string; purgedAt: Date | null }) {
  if (t.purgedAt) return 0;
  const n = r2Configured() ? await removeKeys(filesOf(t).map((f) => f.key)) : 0;
  await db.transfer.update({ where: { id: t.id }, data: { purgedAt: new Date() } });
  return n;
}

// Cron (toutes les 5 min) : transferts expirés → fichiers supprimés ; brouillons jamais mis en ligne → supprimés après 48 h
export async function purgeTransfers() {
  const now = new Date();
  const old = new Date(Date.now() - TRANSFER_HOURS * 3600e3);
  const list = await db.transfer.findMany({ where: { purgedAt: null, OR: [{ expiresAt: { lte: now } }, { expiresAt: null, createdAt: { lt: old } }] } });
  let n = 0;
  for (const t of list) n += await purgeTransfer(t);
  // Fiches purgées depuis plus de 30 jours : retirées de l'app
  await db.transfer.deleteMany({ where: { purgedAt: { lt: new Date(Date.now() - 30 * 864e5) } } });
  return n;
}
