// Remplace le cron de vercel.json sur Netlify : appelle /api/cron chaque jour à 6h UTC.
// Nécessite la variable CRON_SECRET dans Netlify (la même que sur Vercel).
import type { Config } from "@netlify/functions";

export default async () => {
  const base = process.env.URL; // fournie automatiquement par Netlify
  const res = await fetch(`${base}/api/cron`, { headers: { authorization: `Bearer ${process.env.CRON_SECRET}` } });
  console.log("cron", res.status, (await res.text()).slice(0, 500));
};

export const config: Config = { schedule: "0 6 * * *" };
