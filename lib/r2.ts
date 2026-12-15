import { AwsClient } from "aws4fetch";

// Stockage Cloudflare R2 (compatible S3) : rushs reçus et livraisons clients.
// Les fichiers ne passent jamais par le serveur : le navigateur envoie et lit directement avec des adresses signées.

export const r2Configured = () => !!(process.env.R2_ACCOUNT_ID && process.env.R2_ACCESS_KEY_ID && process.env.R2_SECRET_ACCESS_KEY && process.env.R2_BUCKET);

// Durées de conservation
export const RUSH_DAYS = 7;   // rushs reçus : supprimés 7 jours après le dépôt
export const SENT_DAYS = 30;  // livraisons : supprimées 30 jours après l'envoi (ou la prolongation)

// Tarif R2 (stockage standard) : 0,015 $ par Go et par mois, 10 Go gratuits
export const PRICE_GB_MONTH = 0.015;
export const FREE_GB = 10;

let aws: AwsClient | null = null;
const client = () => (aws ??= new AwsClient({ accessKeyId: process.env.R2_ACCESS_KEY_ID!, secretAccessKey: process.env.R2_SECRET_ACCESS_KEY!, service: "s3", region: "auto" }));
const base = () => `https://${process.env.R2_ACCOUNT_ID}.r2.cloudflarestorage.com/${process.env.R2_BUCKET}`;
const enc = (key: string) => key.split("/").map(encodeURIComponent).join("/");

// Nom de fichier ou de dossier sans caractères gênants (accents gardés)
export const safeName = (s: string) => s.replace(/[\\/:*?"<>|#%\u0000-\u001f]+/g, "-").replace(/\s+/g, " ").trim().slice(0, 150) || "fichier";

async function call(path: string, init: RequestInit = {}) {
  const res = await client().fetch(`${base()}${path}`, init);
  if (!res.ok && res.status !== 404) throw new Error(`R2 ${res.status} : ${(await res.text()).slice(0, 200)}`);
  return res;
}

// Adresse signée (valable `seconds`) pour lire, télécharger ou envoyer un fichier
export async function presign(method: "GET" | "PUT", key: string, seconds = 3600, params: Record<string, string> = {}) {
  const u = new URL(`${base()}/${enc(key)}`);
  for (const [k, v] of Object.entries(params)) u.searchParams.set(k, v);
  u.searchParams.set("X-Amz-Expires", String(seconds));
  const signed = await client().sign(new Request(u, { method }), { aws: { signQuery: true } });
  return signed.url;
}

// Lecture (inline) ou téléchargement (download = nom proposé à l'enregistrement)
export const fileUrl = (key: string, download?: string, seconds = 6 * 3600) =>
  presign("GET", key, seconds, download ? { "response-content-disposition": `attachment; filename*=UTF-8''${encodeURIComponent(download)}` } : {});

// Envoi en morceaux : tous de même taille (sauf le dernier), 10 000 au maximum
const partSizeFor = (size: number) => Math.max(100 * 1024 * 1024, Math.ceil(size / 9000));

export async function startUpload(key: string, type: string, size: number) {
  const res = await call(`/${enc(key)}?uploads`, { method: "POST", headers: { "Content-Type": type || "application/octet-stream" } });
  const uploadId = (await res.text()).match(/<UploadId>([^<]+)<\/UploadId>/)?.[1];
  if (!uploadId) throw new Error("R2 n'a pas ouvert l'envoi.");
  const part = partSizeFor(size);
  const n = Math.max(1, Math.ceil(size / part));
  const urls = await Promise.all(Array.from({ length: n }, (_, i) => presign("PUT", key, 7 * 86400, { partNumber: String(i + 1), uploadId })));
  return { key, uploadId, urls: urls.map((url, i) => ({ url, size: i < n - 1 ? part : size - part * (n - 1) })) };
}

export async function completeUpload(key: string, uploadId: string, etags: string[]) {
  if (!etags.length || etags.some((e) => !e)) throw new Error("Morceaux manquants : relance l'envoi.");
  const body = `<CompleteMultipartUpload>${etags.map((e, i) => `<Part><PartNumber>${i + 1}</PartNumber><ETag>${e.replace(/[<>&]/g, "")}</ETag></Part>`).join("")}</CompleteMultipartUpload>`;
  const res = await call(`/${enc(key)}?uploadId=${encodeURIComponent(uploadId)}`, { method: "POST", body, headers: { "Content-Type": "application/xml" } });
  const text = await res.text();
  if (res.status === 404 || /<Error>/.test(text)) throw new Error("R2 n'a pas pu assembler le fichier.");
}

export async function abortUpload(key: string, uploadId: string) {
  await call(`/${enc(key)}?uploadId=${encodeURIComponent(uploadId)}`, { method: "DELETE" }).catch(() => {});
}

export async function exists(key: string) {
  const res = await client().fetch(`${base()}/${enc(key)}`, { method: "HEAD" });
  return res.ok;
}

// Clé libre : « nom.mov », sinon « nom (2).mov »…
export async function freeKey(key: string) {
  if (!(await exists(key))) return key;
  const m = key.match(/^(.*?)(\.[^./]+)?$/)!;
  for (let i = 2; i < 100; i++) { const k = `${m[1]} (${i})${m[2] ?? ""}`; if (!(await exists(k))) return k; }
  return `${m[1]}-${Date.now()}${m[2] ?? ""}`;
}

export async function removeKeys(keys: string[]) {
  const list = Array.from(new Set(keys.filter(Boolean)));
  for (let i = 0; i < list.length; i += 8) await Promise.all(list.slice(i, i + 8).map((k) => call(`/${enc(k)}`, { method: "DELETE" })));
  return list.length;
}

// Taille totale (octets) et nombre de fichiers sous un préfixe
export async function usage(prefix = "") {
  let bytes = 0, count = 0, token = "";
  for (let i = 0; i < 1000; i++) {
    const q = new URLSearchParams({ "list-type": "2", prefix, "max-keys": "1000", ...(token ? { "continuation-token": token } : {}) });
    const xml = await (await call(`?${q}`)).text();
    for (const m of xml.matchAll(/<Size>(\d+)<\/Size>/g)) { bytes += Number(m[1]); count++; }
    token = xml.match(/<NextContinuationToken>([^<]+)<\/NextContinuationToken>/)?.[1] ?? "";
    if (!token) break;
  }
  return { bytes, count };
}
