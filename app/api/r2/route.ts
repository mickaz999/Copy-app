import { NextResponse } from "next/server";
import { db } from "@/lib/db";
import { estimate } from "@/lib/r2jobs";
import { FREE_GB, PRICE_GB_MONTH, RUSH_DAYS, SENT_DAYS, r2Configured, usage } from "@/lib/r2";

export const dynamic = "force-dynamic";
export const maxDuration = 30;

// État de R2 + compteur de facturation (?usage=1) : volume actuel, estimation du mois, 6 derniers mois
export async function GET(req: Request) {
  const configured = r2Configured();
  if (!configured || !new URL(req.url).searchParams.get("usage")) return NextResponse.json({ configured });
  const [rushs, livraisons, s] = await Promise.all([usage("rushs/"), usage("livraisons/"), db.notifSettings.upsert({ where: { id: 1 }, create: {}, update: {} })]);
  const since = new Date(); since.setMonth(since.getMonth() - 5, 1);
  const days = await db.storageDay.findMany({ where: { day: { gte: since.toISOString().slice(0, 7) } }, orderBy: { day: "asc" } });
  const months = new Map<string, { total: number }[]>();
  for (const d of days) { const m = d.day.slice(0, 7); months.set(m, [...(months.get(m) ?? []), d]); }
  const now = new Date().toISOString().slice(0, 7);
  // Mois en cours : relevés passés + volume d'aujourd'hui
  months.set(now, [...(months.get(now) ?? []), { total: rushs.bytes + livraisons.bytes }]);
  const history = Array.from(months.entries()).sort().map(([month, list]) => ({ month, ...estimate(list) }));
  return NextResponse.json({
    configured, rushs: rushs.bytes, livraisons: livraisons.bytes,
    month: history.find((h) => h.month === now), history,
    budget: s.r2Budget, price: PRICE_GB_MONTH, freeGb: FREE_GB, rushDays: RUSH_DAYS, sentDays: SENT_DAYS,
  });
}

// Budget d'alerte ($ par mois ; 0 = pas d'alerte)
export async function POST(req: Request) {
  const b = await req.json().catch(() => ({}));
  const budget = Math.max(0, Math.min(10000, Number(b.budget) || 0));
  await db.notifSettings.upsert({ where: { id: 1 }, create: { r2Budget: budget }, update: { r2Budget: budget, r2AlertMonth: "" } });
  return NextResponse.json({ budget });
}
