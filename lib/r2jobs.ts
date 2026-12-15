import { db } from "@/lib/db";
import { DFile, keysOf } from "@/lib/media";
import { getSettings, sendPush } from "@/lib/notify";
import { FREE_GB, PRICE_GB_MONTH, RUSH_DAYS, r2Configured, removeKeys, usage } from "@/lib/r2";

const parisDay = (d = new Date()) => d.toLocaleDateString("sv-SE", { timeZone: "Europe/Paris" }); // YYYY-MM-DD

// Suppressions automatiques : livraisons 30 jours après l'envoi (date de fin du lien), rushs 7 jours après le dépôt
export async function purgeR2() {
  if (!r2Configured()) return 0;
  let n = 0;
  const now = new Date();
  const dels = await db.delivery.findMany({ where: { storage: "r2", purgedAt: null } });
  for (const d of dels) {
    const end = d.expiresAt ?? new Date(d.createdAt.getTime() + 30 * 864e5);
    if (end > now) continue;
    n += await removeKeys(keysOf([...JSON.parse(d.files || "[]"), ...JSON.parse(d.drafts || "[]")] as DFile[]));
    await db.delivery.update({ where: { id: d.id }, data: { purgedAt: now } });
  }
  const rushs = await db.dropFile.findMany({ where: { deletedAt: null, createdAt: { lt: new Date(Date.now() - RUSH_DAYS * 864e5) }, link: { storage: "r2" } }, take: 500 });
  if (rushs.length) {
    n += await removeKeys(rushs.map((f) => f.fileId));
    await db.dropFile.updateMany({ where: { id: { in: rushs.map((f) => f.id) } }, data: { deletedAt: now } });
  }
  return n;
}

// Liens de dépôt expirés : supprimés de l'app une fois qu'il ne reste plus de rushs à récupérer
// (Frame.io : dès l'expiration ; R2 : après la suppression des rushs, 7 jours après leur dépôt)
export async function purgeExpiredDrops() {
  const list = await db.dropLink.findMany({ include: { files: true } });
  const old = list.filter((l) => (l.expiresAt ?? new Date(l.createdAt.getTime() + 7 * 864e5)).getTime() < Date.now()
    && (l.storage !== "r2" || l.files.every((f) => f.deletedAt)));
  for (const l of old) {
    if (l.storage === "r2" && r2Configured()) await removeKeys(l.files.filter((f) => !f.deletedAt).map((f) => f.fileId)).catch(() => {});
    await db.dropLink.delete({ where: { id: l.id } }).catch(() => {});
  }
  return old.length;
}

// Estimation du coût d'un mois : volume moyen stocké (relevés quotidiens), moins les 10 Go gratuits
export function estimate(days: { total: number }[]) {
  if (!days.length) return { gb: 0, cost: 0 };
  const gb = days.reduce((a, d) => a + d.total, 0) / days.length / 1e9;
  return { gb, cost: Math.max(0, gb - FREE_GB) * PRICE_GB_MONTH };
}

// Relevé du stockage, une fois par jour, puis alerte si l'estimation du mois dépasse le budget
export async function snapshotR2() {
  if (!r2Configured()) return "";
  const day = parisDay();
  if (await db.storageDay.findUnique({ where: { day } })) return "";
  const [rushs, livraisons, all] = await Promise.all([usage("rushs/"), usage("livraisons/"), usage("")]);
  await db.storageDay.upsert({ where: { day }, create: { day, rushs: rushs.bytes, livraisons: livraisons.bytes, total: all.bytes }, update: {} });
  const month = day.slice(0, 7);
  const { cost } = estimate(await db.storageDay.findMany({ where: { day: { startsWith: month } } }));
  const s = await getSettings();
  const budget = (s as { r2Budget?: number }).r2Budget ?? 10;
  if (budget > 0 && cost > budget && (s as { r2AlertMonth?: string }).r2AlertMonth !== month) {
    await db.notifSettings.update({ where: { id: 1 }, data: { r2AlertMonth: month } });
    const msg = { title: "Stockage R2 : budget dépassé", body: `Estimation de ${month} : ${cost.toFixed(2)} $ (budget ${budget} $). Supprime des fichiers ou réduis la durée de conservation.`, url: "/livraisons", tag: `r2-budget-${month}` };
    if (s.pushEnabled) await sendPush(msg).catch(() => {});
    else await db.notice.create({ data: { title: msg.title, body: msg.body, url: msg.url, ref: `r2-budget-${month}` } }).catch(() => {});
  }
  return `stockage R2 relevé : ${(all.bytes / 1e9).toFixed(1)} Go`;
}
