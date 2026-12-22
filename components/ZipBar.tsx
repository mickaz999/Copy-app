"use client";
import type { ZipState } from "@/lib/useZip";

const size = (n: number) => (n >= 1e9 ? `${(n / 1e9).toFixed(1).replace(".", ",")} Go` : `${Math.max(1, Math.round(n / 1e6))} Mo`);

// Avancement d'un zip (voir lib/useZip.ts)
export default function ZipBar({ z, onStop, onClose }: { z: ZipState; onStop: () => void; onClose: () => void }) {
  if (z.s !== "run") return <div className={`notice ${z.s === "ok" ? "ok" : "err"}`} role="status" onClick={onClose}>{z.text}</div>;
  const pct = z.size ? Math.min(100, Math.round((z.bytes / z.size) * 100)) : 0;
  return (
    <div className="r2-job">
      <div className="row"><span>{z.total ? `Zip en cours : ${z.files} / ${z.total} fichiers · ${size(z.bytes)} sur ${size(z.size)}` : "Préparation du zip…"}</span><button className="ghost small" onClick={onStop}>Annuler</button></div>
      <div className="r2-bar"><i style={{ width: `${pct}%` }} /></div>
      <span className="muted small">Garde cette page ouverte jusqu&apos;à la fin.</span>
    </div>
  );
}
