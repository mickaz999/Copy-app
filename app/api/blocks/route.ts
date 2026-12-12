import { NextResponse } from "next/server";
import { db } from "@/lib/db";
import { DEFAULT_DAYS, DEFAULT_OFFS, DEFAULT_STREAM, normalizeDays, normalizeOffs, normalizeStream, type BlockConfig } from "@/lib/blocks";

export const dynamic = "force-dynamic";

// En local, tant que la table n'existe pas encore dans la base (elle est créée au déploiement),
// les réglages restent en mémoire pour pouvoir tester sans toucher à la base.
const g = globalThis as unknown as { devBlocks?: BlockConfig };
// BLOCKS_MEMORY=1 : même chose avec la version optimisée lancée en local (next start)
const devFallback = process.env.NODE_ENV !== "production" || process.env.BLOCKS_MEMORY === "1";

const toConfig = (row: { days: string; skipCals: string; stream: string; offs?: string }): BlockConfig => {
  const parse = (s: string) => { try { return JSON.parse(s); } catch { return []; } };
  const skip = parse(row.skipCals);
  let stream: unknown = {}; try { stream = JSON.parse(row.stream || "{}"); } catch { /* défaut */ }
  return { days: normalizeDays(parse(row.days)), skipCals: Array.isArray(skip) ? skip.map(String) : [], stream: normalizeStream(stream), offs: normalizeOffs((() => { try { return JSON.parse(row.offs || "{}"); } catch { return {}; } })()) };
};

// Agenda des streams pas encore choisi : on prend celui dont le nom parle de live / stream (ex. « Mickaz9 Live »).
// "none" = choisi explicitement : aucun agenda.
async function withStreamCal(cfg: BlockConfig): Promise<BlockConfig> {
  if (cfg.stream?.cal) return cfg;
  const [gcals, icals] = await Promise.all([
    db.googleCal.findMany({ where: { visible: true }, select: { id: true, name: true } }).catch(() => []),
    db.calendar.findMany({ select: { id: true, name: true } }).catch(() => []),
  ]);
  const hit = [...gcals, ...icals].find((c) => /live|stream/i.test(c.name));
  return hit ? { ...cfg, stream: { ...(cfg.stream ?? DEFAULT_STREAM), cal: hit.id } } : cfg;
}

export async function GET() {
  let cfg: BlockConfig;
  try {
    const row = await db.blockSettings.findUnique({ where: { id: 1 } });
    cfg = row ? toConfig(row) : { days: DEFAULT_DAYS, skipCals: [], stream: DEFAULT_STREAM, offs: DEFAULT_OFFS };
  } catch (e) {
    if (!devFallback) throw e;
    cfg = g.devBlocks ?? { days: DEFAULT_DAYS, skipCals: [], stream: DEFAULT_STREAM, offs: DEFAULT_OFFS };
  }
  return NextResponse.json(await withStreamCal(cfg));
}

export async function POST(req: Request) {
  const body = await req.json();
  const cfg: BlockConfig = {
    days: normalizeDays(body.days),
    skipCals: Array.isArray(body.skipCals) ? body.skipCals.map(String).slice(0, 200) : [],
    stream: normalizeStream(body.stream),
    offs: normalizeOffs(body.offs),
  };
  const data = { days: JSON.stringify(cfg.days), skipCals: JSON.stringify(cfg.skipCals), stream: JSON.stringify(cfg.stream), offs: JSON.stringify(cfg.offs) };
  try {
    await db.blockSettings.upsert({ where: { id: 1 }, create: data, update: data });
  } catch (e) {
    if (!devFallback) throw e;
    g.devBlocks = cfg;
  }
  return NextResponse.json(cfg);
}
