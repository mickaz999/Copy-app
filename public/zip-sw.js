// Téléchargement au fil de l'eau (portée /zip-dl/ seulement, séparé de sw.js) :
// la page envoie un flux, on le rend au navigateur comme un vrai téléchargement.
const waiting = new Map();
self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", (e) => e.waitUntil(self.clients.claim()));
self.addEventListener("message", (e) => {
  const d = e.data || {};
  if (!d.stream) return; // simple signe de vie : évite que le navigateur endorme ce script pendant un long téléchargement
  waiting.set(d.path, d);
  e.ports[0].postMessage("ok");
});
self.addEventListener("fetch", (e) => {
  const path = new URL(e.request.url).pathname;
  const d = waiting.get(path);
  if (!d) return;
  waiting.delete(path);
  e.respondWith(new Response(d.stream, { headers: {
    "Content-Type": "application/zip",
    "Content-Disposition": `attachment; filename*=UTF-8''${encodeURIComponent(d.name).replace(/['()*]/g, (c) => "%" + c.charCodeAt(0).toString(16))}`,
    "X-Content-Type-Options": "nosniff",
  } }));
});
