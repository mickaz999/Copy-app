// Envoi d'un fichier en morceaux vers des adresses signées (R2 ou Frame.io), plusieurs morceaux à la fois.
// L'état (morceaux déjà partis) est gardé dans `st` : après une coupure, on reprend là où on s'était arrêté.

export type UploadState = { urls: { url: string; size: number }[]; etags: string[]; sent: number; type: string; headers?: Record<string, string> };

export const newUploadState = (urls: { url: string; size: number }[], type: string, headers?: Record<string, string>): UploadState =>
  ({ urls, etags: new Array(urls.length).fill(""), sent: 0, type, headers });

// Page cachée (appli quittée, écran verrouillé) : le navigateur met l'envoi en pause ; on attend le retour
const waitVisible = () => new Promise<void>((ok) => {
  if (typeof document === "undefined" || document.visibilityState === "visible") return ok();
  const on = () => { if (document.visibilityState === "visible") { document.removeEventListener("visibilitychange", on); ok(); } };
  document.addEventListener("visibilitychange", on);
});

export async function sendParts(file: Blob, st: UploadState, onProgress: (sent: number) => void, parallel = 5) {
  const offsets: number[] = [];
  st.urls.reduce((o, u, i) => { offsets[i] = o; return o + u.size; }, 0);
  // Morceau en cours : octets déjà partis (pour une barre de progression fluide)
  const live = new Map<number, number>();
  const report = () => onProgress(Math.min(file.size, st.sent + Array.from(live.values()).reduce((a, b) => a + b, 0)));
  const todo = st.urls.map((_, i) => i).filter((i) => !st.etags[i]);
  let next = 0;

  const putOne = (i: number) => new Promise<string>((ok, ko) => {
    // XMLHttpRequest plutôt que fetch : seul moyen de suivre l'avancement d'un morceau
    const x = new XMLHttpRequest();
    x.open("PUT", st.urls[i].url);
    if (st.type) x.setRequestHeader("Content-Type", st.type);
    for (const [k, v] of Object.entries(st.headers ?? {})) x.setRequestHeader(k, v);
    x.upload.onprogress = (e) => { live.set(i, e.loaded); report(); };
    x.onload = () => (x.status >= 200 && x.status < 300 ? ok(x.getResponseHeader("ETag") ?? "-") : ko(new Error(`HTTP ${x.status}`)));
    x.onerror = () => ko(new Error("réseau"));
    x.send(file.slice(offsets[i], offsets[i] + st.urls[i].size));
  });

  await Promise.all(Array.from({ length: Math.min(parallel, todo.length) }, async () => {
    while (next < todo.length) {
      const i = todo[next++];
      for (let attempt = 1; ; attempt++) {
        await waitVisible();
        try { st.etags[i] = await putOne(i); break; }
        catch {
          live.delete(i); report();
          if (attempt >= 8) throw new Error("Connexion trop instable : appuie sur Envoyer pour reprendre");
          await new Promise((ok) => setTimeout(ok, Math.min(1500 * attempt, 8000)));
        }
      }
      live.delete(i);
      st.sent += st.urls[i].size;
      report();
    }
  }));
  return st.etags;
}
