// Prénom retenu sur l'appareil, par client : sur un téléphone partagé, le prénom donné
// sur le lien d'un client n'est plus prérempli (ni attribué) sur les liens d'un autre client
const key = (kind: "liv" | "drop", client: string) => `${kind}-author:${client.trim().toLowerCase()}`;
export function readAuthor(kind: "liv" | "drop", client: string) {
  try { return localStorage.getItem(key(kind, client)) ?? ""; } catch { return ""; }
}
export function saveAuthor(kind: "liv" | "drop", client: string, name: string) {
  try { localStorage.setItem(key(kind, client), name); } catch {}
}
