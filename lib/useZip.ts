"use client";
import { useEffect, useRef, useState } from "react";
import { buffered, writeZip, ZipFile } from "@/lib/zipStream";

export type ZipState = { id: string; s: "run" | "ok" | "err"; files: number; total: number; bytes: number; size: number; text?: string };

// Un seul .zip à partir de ce nombre de fichiers (ou dès qu'il y a un sous-dossier)
export const ZIP_FROM = 6;
export const zipSafe = (s: string) => s.replace(/[\\/:*?"<>|\u0000-\u001f]+/g, "-").replace(/[. ]+$/, "").slice(0, 120);

// Dernier recours (Safari) : le zip passe par la mémoire, donc découpé
const MEMORY_MAX = 1.5e9;

function split(files: ZipFile[]) {
  const out: ZipFile[][] = [[]];
  let n = 0;
  for (const f of files) {
    if (out[out.length - 1].length && n + f.size > MEMORY_MAX) { out.push([]); n = 0; }
    out[out.length - 1].push(f); n += f.size;
  }
  return out;
}
const save = (href: string, name: string) => { const a = document.createElement("a"); a.href = href; a.download = name; document.body.appendChild(a); a.click(); a.remove(); };

// Brave, Firefox : pas d'accès direct au disque. Un service worker transforme notre flux en téléchargement normal.
async function openDownload(name: string) {
  if (!("serviceWorker" in navigator)) return null;
  try {
    const { readable, writable } = new TransformStream<Uint8Array, Uint8Array>();
    const reg = await navigator.serviceWorker.register("/zip-sw.js", { scope: "/zip-dl/" });
    const sw = reg.active ?? await new Promise<ServiceWorker>((ok, ko) => {
      const w = reg.installing ?? reg.waiting;
      if (!w) return ko(new Error("sw"));
      w.addEventListener("statechange", () => { if (w.state === "activated") ok(w); else if (w.state === "redundant") ko(new Error("sw")); });
      if (w.state === "activated") ok(w);
      setTimeout(() => ko(new Error("sw")), 10_000);
    });
    const path = `/zip-dl/${crypto.randomUUID()}`;
    const ch = new MessageChannel();
    const ack = new Promise<void>((ok, ko) => { ch.port1.onmessage = () => ok(); setTimeout(() => ko(new Error("sw")), 5000); });
    sw.postMessage({ path, name, stream: readable }, [readable as unknown as Transferable, ch.port2]); // refusé par Safari
    await ack;
    const frame = document.createElement("iframe"); frame.style.display = "none"; frame.src = path; document.body.appendChild(frame);
    const ping = setInterval(() => reg.active?.postMessage({ ping: 1 }), 10_000);
    const writer = writable.getWriter();
    const end = () => { clearInterval(ping); setTimeout(() => frame.remove(), 10_000); };
    return {
      write: async (d: Uint8Array) => { try { await writer.write(d); } catch { throw new Error("téléchargement arrêté dans le navigateur."); } },
      close: async () => { await writer.close(); end(); },
      abort: async () => { end(); await writer.abort(); },
    };
  } catch { return null; }
}

// Téléchargement d'un lot de fichiers en un seul .zip, avec suivi. Chrome / Edge : écrit au fur et à mesure sur le disque.
export function useZip() {
  const [zip, setZip] = useState<ZipState | null>(null);
  const ctl = useRef<AbortController | null>(null);
  const running = zip?.s === "run";
  useEffect(() => {
    if (!running) return;
    const warn = (e: BeforeUnloadEvent) => { e.preventDefault(); e.returnValue = ""; };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [running]);
  useEffect(() => () => ctl.current?.abort(), []);

  async function start(id: string, name: string, list: () => Promise<ZipFile[]>) {
    if (ctl.current) return;
    const ac = ctl.current = new AbortController();
    const st: ZipState = { id, s: "run", files: 0, total: 0, bytes: 0, size: 0 };
    let out: any = null; // fichier ouvert sur le disque
    try {
      // La fenêtre « Enregistrer sous » doit s'ouvrir tout de suite après le clic
      const picker = (window as any).showSaveFilePicker;
      const handle = picker ? await picker({ suggestedName: `${name}.zip`, types: [{ description: "Archive zip", accept: { "application/zip": [".zip"] } }] }) : null;
      setZip({ ...st });
      const files = await list();
      st.total = files.length; st.size = files.reduce((n, f) => n + f.size, 0);
      setZip({ ...st });
      let last = 0, doneFiles = 0, doneBytes = 0;
      const progress = (p: { files: number; bytes: number }) => {
        st.files = doneFiles + p.files; st.bytes = doneBytes + p.bytes;
        if (Date.now() - last > 200) { last = Date.now(); setZip({ ...st }); }
      };
      const missing: string[] = [];
      let zips = 1;
      if (handle) {
        out = await handle.createWritable();
        const sink = buffered({ write: (position, data) => out.write({ type: "write", position, data }) });
        missing.push(...await writeZip(files, sink, ac.signal, progress));
        await sink.flush();
        await out.close(); out = null;
      } else if (ac.signal.throwIfAborted(), (out = await openDownload(`${name}.zip`))) {
        const sink = buffered({ seq: true, write: (_, data) => out.write(data) }, 1024 * 1024);
        missing.push(...await writeZip(files, sink, ac.signal, progress));
        await sink.flush();
        await out.close(); out = null;
      } else {
        const lots = split(files);
        zips = lots.length;
        for (let i = 0; i < lots.length; i++) {
          const lot = lots[i];
          // Un fichier trop lourd pour la mémoire : téléchargé tel quel
          if (lot.length === 1 && lot[0].size > MEMORY_MAX) save(lot[0].url, "");
          else {
            const parts: { pos: number; blob: Blob }[] = [];
            const sink = buffered({
              write: async (pos, data) => {
                const len = data.length;
                const at = parts.findIndex((p) => pos >= p.pos && pos + len <= p.pos + p.blob.size);
                if (at < 0) { parts.push({ pos, blob: new Blob([data as BlobPart]) }); return; }
                const { pos: p0, blob } = parts[at]; // en-tête complété après coup
                parts[at] = { pos: p0, blob: new Blob([blob.slice(0, pos - p0), data as BlobPart, blob.slice(pos - p0 + len)]) };
              },
            });
            missing.push(...await writeZip(lot, sink, ac.signal, progress));
            await sink.flush();
            const href = URL.createObjectURL(new Blob(parts.map((p) => p.blob), { type: "application/zip" }));
            save(href, lots.length > 1 ? `${name} - partie ${i + 1}.zip` : `${name}.zip`);
            setTimeout(() => URL.revokeObjectURL(href), 120_000);
          }
          doneFiles += lot.length; doneBytes += lot.reduce((n, f) => n + f.size, 0);
        }
      }
      const ok = st.total - missing.length;
      setZip({ ...st, s: "ok", files: st.total, text: `${zips > 1 ? `${zips} téléchargements` : "Zip"} terminé${zips > 1 ? "s" : ""} : ${ok} fichier${ok > 1 ? "s" : ""}.${missing.length ? ` ${missing.length} introuvable${missing.length > 1 ? "s" : ""} sur le stockage : ${missing.slice(0, 3).join(", ")}${missing.length > 3 ? "…" : ""}` : ""}` });
    } catch (e) {
      const err = e as Error;
      const cancelled = ac.signal.aborted || err.name === "AbortError"; // arrêté, ou fenêtre d'enregistrement fermée
      ac.abort();
      await Promise.resolve(out?.abort()).catch(() => {});
      setZip(cancelled ? null : { ...st, s: "err", text: err.name === "QuotaExceededError" ? "Plus assez de place sur le disque." : `Zip interrompu : ${err.message}` });
    } finally { ctl.current = null; }
  }
  return { zip, start, stop: () => ctl.current?.abort(), clear: () => setZip(null) };
}
