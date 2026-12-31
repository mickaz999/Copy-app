"use client";
import { tokenOf } from "@/lib/site";
import { useEffect, useRef, useState } from "react";
import { ArrowUp, X, ArrowUpRight, ChevronLeft, Mic, Square, Star, CheckCircle2, Download, MessageSquare, Clock, Folder, FileImage, Film, ChevronRight, Layers, Heart, MessageCircle, Send, Bookmark, Music2, ThumbsUp, ThumbsDown, Share2, MoreHorizontal, Play, Pause, SkipForward, Volume2, Settings, Maximize, Subtitles, RectangleHorizontal } from "lucide-react";
import Logo from "@/components/Logo";
import WallMedia, { FullPhoto, isPhone, type WallState } from "@/components/WallMedia";
import Steps from "@/components/Steps";
import LivLoader, { MiniLoader } from "@/components/LivLoader";
import ContactBlock from "@/components/ContactBlock";
import VoiceButton from "@/components/VoiceButton";
import { fetchJson } from "@/lib/fetchJson";
import VoicePlayer from "@/components/VoicePlayer";
import SaveAll from "@/components/SaveAll";
import { readAuthor, saveAuthor } from "@/lib/author";
import { type Msg } from "@/components/DeliveryThread";

type Version = { qualities?: { key: string; label: string; url: string }[]; locked?: boolean; old?: boolean; v: number; name: string; mediaType: string; play: string; thumb: string; original: string; ready: boolean; unplayable?: boolean };
type Comment = { audio?: string; fileId?: string; fileName?: string; id: string; version: number; author: string; text: string; time: number | null; resolved: boolean; createdAt: string };
type Data = { space?: string; messages?: Msg[]; validation?: boolean; dlMode?: string; expiresAt?: string; feedback?: string; reviewUrl?: string; folderId?: string; title: string; client: string; kind: string; approved: number[]; networks: Mock[]; message: string; createdAt: string; download: boolean; approvedV: number; versions: Version[]; comments: Comment[] };

// Aperçus : la vidéo mise en situation sur les réseaux, pour que le client se projette
// Vertical : réseaux « courts » ; horizontal : YouTube seulement
const MOCKS = [["player", "Lecteur"], ["reel", "Instagram"], ["tiktok", "TikTok"], ["short", "Shorts"], ["youtube", "YouTube"]] as const;
type Mock = (typeof MOCKS)[number][0];
const VERTICAL: Mock[] = ["player", "reel", "tiktok", "short"];
const HORIZONTAL: Mock[] = ["player", "youtube"];

const OFFLINE = "Connexion perdue : rien n'a été envoyé. Vérifie ta connexion puis réessaie.";
// Envoi vers le serveur : une coupure réseau donne un message clair au lieu de bloquer le bouton
async function send(url: string, body: object): Promise<{ ok: boolean; j: any }> {
  try {
    const r = await fetch(url, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
    const j = await r.json().catch(() => ({}));
    return { ok: r.ok, j: r.ok ? j : { error: j.error ?? "L'envoi n'a pas marché. Réessaie dans un instant." } };
  } catch { return { ok: false, j: { error: OFFLINE } }; }
}

const tc = (s: number) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, "0")}`;

export default function Livraison({ params }: { params: { token: string } }) {
  const [d, setD] = useState<Data | null>(null);
  const [error, setError] = useState("");
  const [v, setV] = useState(0);
  const [author, setAuthor] = useState("");
  const [text, setText] = useState("");
  const [atTime, setAtTime] = useState(true);
  const [now, setNow] = useState(0);
  const [duration, setDuration] = useState(0);
  const [busy, setBusy] = useState(false);
  const [mock, setMock] = useState<Mock>("player");
  // Retours « sur demande » : le formulaire s'ouvre seulement si le client le souhaite
  const [askOpen, setAskOpen] = useState(false);
  const feedEnd = useRef<HTMLDivElement>(null);
  const [voice, setVoice] = useState("");
  // Qualité de lecture choisie (vide = par défaut) ; la lecture reprend au même moment
  // Qualité choisie retenue sur l'appareil pour les vidéos suivantes
  const [quality, setQualityState] = useState(() => { try { return localStorage.getItem("liv-quality") ?? ""; } catch { return ""; } });
  const setQuality = (k: string) => { setQualityState(k); try { localStorage.setItem("liv-quality", k); } catch {} };
  const resumeAt = useRef(0);
  // Galerie : la vidéo / photo choisie s'ouvre en grand dans une fenêtre
  const [lb, setLb] = useState(false);
  // Indication « glisse pour passer » à la première ouverture sur téléphone
  const [hint, setHint] = useState(false);
  useEffect(() => {
    if (!lb || window.innerWidth > 900) return;
    try { if (localStorage.getItem("liv-swipe-hint")) return; localStorage.setItem("liv-swipe-hint", "1"); } catch {}
    setHint(true);
    const t = setTimeout(() => setHint(false), 3200);
    return () => clearTimeout(t);
  }, [lb]);
  // Format réel de chaque vignette (largeur / hauteur), pour une galerie qui respecte vertical / horizontal
  const [ratios, setRatios] = useState<Record<number, number>>({});
  const setR = (v: number, w: number, h: number) => w && h && setRatios((r) => (r[v] ? r : { ...r, [v]: Math.min(2.4, Math.max(.45, w / h)) }));
  // Aperçus de la galerie : le client voit que ça charge, que c'est lent, ou que ça a échoué
  const [wm, setWm] = useState<Record<number, WallState>>({});
  // Téléphone : aperçus réduits sur l'appareil quand la photo n'en a pas (l'original pèse trop en mémoire)
  const [small, setSmall] = useState<Record<number, string>>({});
  const [playing, setPlaying] = useState(false);
  // Adresses que cet appareil n'arrive pas à lire (HEVC sur certains Android / PC, fichier absent)
  const [bad, setBad] = useState<string[]>([]);
  // Sur ordinateur, vidéo verticale : lecteur + aperçu réseau côte à côte
  const [wide, setWide] = useState(false);
  const [mock2, setMock2] = useState<Mock>("reel");
  // Aperçu réseau désactivé par défaut : vue normale d'abord, interrupteur pour l'afficher
  const [preview, setPreview] = useState(false);
  useEffect(() => {
    const m = window.matchMedia("(min-width: 1100px)");
    const on = () => setWide(m.matches);
    on(); m.addEventListener("change", on);
    return () => m.removeEventListener("change", on);
  }, []);
  // Format réel de la vidéo (largeur / hauteur), pour un lecteur à la bonne taille sans bandes noires
  const [ratio, setRatio] = useState(16 / 9);
  const ratioFor = useRef("");
  const video = useRef<HTMLVideoElement>(null);
  const url = `/api/livraison/${tokenOf(params.token)}`;

  // Mail demandé avant de visionner (gardé sur l'appareil)
  const [gate, setGate] = useState<{ title: string; client: string; expiresAt: string } | null>(null);
  const [mail, setMail] = useState("");
  const viewer = () => { try { return localStorage.getItem("liv-viewer") ?? ""; } catch { return ""; } };
  const load = (who = viewer()) => fetchJson(url, { headers: { "x-viewer": who } }).then(async ({ ok, status, j }) => {

    if (status === 401 && j.needEmail) { setGate(j); return; }
    if (!ok) throw new Error(j.error);
    setGate(null);
    // Vidéos et photos mélangées, dans un ordre fixe pour ce lien (même ordre à chaque visite)
    if (j.kind === "videos") {
      let seed = [...tokenOf(params.token)].reduce((h, c) => (h * 31 + c.charCodeAt(0)) >>> 0, 7);
      const rnd = () => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 2 ** 32);
      const list = [...j.versions];
      for (let i = list.length - 1; i > 0; i--) { const k = Math.floor(rnd() * (i + 1)); [list[i], list[k]] = [list[k], list[i]]; }
      j.versions = list;
    }
    setD(j);
    setAuthor((a) => a || readAuthor("liv", j.client || tokenOf(params.token)));
    // Versions : la dernière d'abord ; vidéos / photos différentes : la première
    setV((cur) => cur || (j.kind === "videos" ? j.versions[0]?.v ?? 1 : j.versions.length));
  }).catch((e) => setError(e.message));
  // Clavier dans la fenêtre galerie : Échap ferme, flèches = précédent / suivant
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (!lb || (e.target as HTMLElement)?.closest("input, textarea")) return;
      if (e.key === "Escape") setLb(false);
      if (e.key === "ArrowRight") document.querySelector<HTMLButtonElement>(".liv-gnav button:last-child")?.click();
      if (e.key === "ArrowLeft") document.querySelector<HTMLButtonElement>(".liv-gnav button:first-child")?.click();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [lb]);
  useEffect(() => {
    load();
  }, []);

  async function post(body: object) {
    setBusy(true); setError("");
    const { ok, j } = await send(url, body);
    setBusy(false);
    // Validation : le message d'erreur du formulaire n'est pas forcément à l'écran
    if (!ok) { setError(j.error); if ((body as { action?: string }).action === "approve") alert(j.error); return false; }
    saveAuthor("liv", d?.client || tokenOf(params.token), author);
    await load();
    return true;
  }

  async function comment(e: React.FormEvent) {
    e.preventDefault();
    if (await post({ action: "comment", version: v, author, text, audio: voice || undefined, time: atTime && isVideo ? now : null })) { setText(""); setVoice(""); }
  }

  async function enter(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true); setError("");
    const { ok, j } = await send(url, { action: "viewer", email: mail });
    if (!ok) { setBusy(false); setError(j.error); return; }
    try { localStorage.setItem("liv-viewer", j.email); } catch {}
    await load(j.email);
    setBusy(false);
  }

  if (gate && !d) return (
    <div className="rdv liv-dark-solo"><form className="rdv-card" onSubmit={enter}>
      <a className="logo-link" href="https://maderinoprod.com" target="_blank" rel="noreferrer" aria-label="maderinoprod.com"><Logo /></a>
      <h1>{gate.title}</h1>
      <p className="muted">Entre ton adresse mail pour voir la livraison. Tu recevras un rappel avant la fin de validité du lien{gate.expiresAt ? ` (${new Date(gate.expiresAt).toLocaleDateString("fr-FR", { day: "numeric", month: "long" })})` : ""} pour ne pas oublier de télécharger tes fichiers.</p>
      <input type="email" required autoFocus autoComplete="email" placeholder="ton@mail.com" value={mail} onChange={(e) => setMail(e.target.value)} />
      {error && <p className="neg small">{error}</p>}
      <button className="primary" disabled={busy}>{busy ? "…" : "Voir la livraison"}</button>
    </form></div>
  );
  if (error && !d) return <div className="rdv liv-dark-solo"><div className="rdv-card"><a className="logo-link" href="https://maderinoprod.com" target="_blank" rel="noreferrer" aria-label="maderinoprod.com"><Logo /></a><p className="neg">{error}</p><ContactBlock /></div></div>;
  if (!d) return <LivLoader />;
  if (d.kind === "folder") return <FolderDelivery d={d} token={tokenOf(params.token)} reload={load} />;
  // Lien ouvert avant le premier « Envoyer » : rien à montrer pour l'instant
  if (!d.versions.length) return (
    <div className="rdv liv-dark-solo"><div className="rdv-card">
      <a className="logo-link" href="https://maderinoprod.com" target="_blank" rel="noreferrer" aria-label="maderinoprod.com"><Logo /></a>
      <h1>{d.title}</h1>
      <p className="muted">Ta livraison est en préparation, tes fichiers arrivent bientôt. Garde ce lien et reviens un peu plus tard.</p>
      <button className="primary" onClick={() => location.reload()}>Actualiser</button>
    </div></div>
  );

  const cur = d.versions.find((x) => x.v === v) ?? d.versions[d.versions.length - 1];
  const isVideo = !cur?.mediaType || cur.mediaType.startsWith("video");
  const comments = d.comments.filter((c) => c.version === cur?.v).sort((a, b) => (a.time ?? 1e9) - (b.time ?? 1e9));
  // Échange unique : retours (commentaires) + messages (notes vocales et réponses), dans l'ordre
  const hasMine = !!d.messages?.some((m) => m.fromMe);
  const feed = [
    ...comments.map((c) => ({ author: c.author, id: `c${c.id}`, mine: false, text: c.text, audio: c.audio ?? "", time: c.time, resolved: c.resolved, at: c.createdAt })),
    ...(d.messages ?? []).map((m) => ({ author: m.author, id: `m${m.id}`, mine: m.fromMe, text: m.text, audio: m.audio, time: null as number | null, resolved: false, at: m.createdAt })),
  ].sort((x, y) => Date.parse(x.at) - Date.parse(y.at));
  async function sendAny(e?: React.FormEvent) {
    e?.preventDefault();
    if (busy || (!text.trim() && !voice)) return;
    // Avec un moment de la vidéo (ou sans message de ma part) : c'est un retour → tâche « Modifs » ; sinon une réponse à mon message
    const asComment = d!.feedback !== "off" && ((isVideo && atTime) || !hasMine);
    const ok = asComment
      ? await post({ action: "comment", version: v, author, text, audio: voice || undefined, time: atTime && isVideo ? now : null })
      : await post({ action: "reply", author, text, audio: voice || undefined });
    if (ok) { setText(""); setVoice(""); }
  }
  const seek = (t: number) => { if (video.current) { video.current.currentTime = t; video.current.play().catch(() => {}); } };
  // Plusieurs vidéos différentes (nom Frame.io) ou versions d'une même vidéo (V1, V2…)
  const multi = d.kind === "videos";
  // Le nom du fichier n'est jamais montré au client (il le découvre au téléchargement)
  const lab = (x?: Version) => (x ? (multi ? `${x.mediaType.startsWith("image") ? "Photo" : "Vidéo"} ${d.versions.findIndex((y) => y.v === x.v) + 1}` : `V${x.v}`) : "");
  const isOk = (n: number) => (multi ? d.approved.includes(n) : d.approvedV === n);
  const approved = !!cur && isOk(cur.v);
  // Validation demandée par toi pour cette livraison (sinon : pas de bouton Valider)
  const needOk = d.validation !== false;
  // Une version : validée seulement si c'est la dernière (une V1 validée ne vaut pas pour la V2)
  const lastOk = d.approvedV === d.versions.length;
  // Fichier trop « pro » pour le navigateur (ProRes…) : pas d'aperçu, mais on peut valider et télécharger
  const canApprove = !!cur?.ready || !!cur?.unplayable;
  // Format connu dès l'image d'aperçu, avant que la vidéo ne se charge (sinon le lecteur change de taille au clic)
  if (cur?.thumb && cur.thumb !== cur.play && ratioFor.current !== cur.thumb) {
    ratioFor.current = cur.thumb;
    const img = new Image();
    img.onload = () => img.naturalHeight && setRatio(img.naturalWidth / img.naturalHeight);
    img.src = cur.thumb;
  }
  const isImg = (x: Version) => x.mediaType.startsWith("image");
  const vertical = ratio < 1;
  const light = isPhone();
  // Vrai aperçu léger, ou vide : une photo envoyée sans aperçu reçoit l'original à la place
  const mini = (x: Version) => (isImg(x) && x.thumb === x.play ? "" : x.thumb);
  // Qualité choisie, sinon la première que l'appareil sait lire ; vide = aucune ne passe
  const playable = (cur?.qualities ?? []).filter((x) => !bad.includes(x.url));
  const source = (playable.find((x) => x.key === quality) ?? playable[0])?.url || (cur?.play && !bad.includes(cur.play) ? cur.play : "");
  const noRead = !!cur?.ready && isVideo && !source;
  // Réseaux choisis à la création du lien, sinon selon le format de la vidéo
  // Aperçus réseaux : seulement ceux choisis dans la livraison (aucun par défaut)
  const mocks = MOCKS.filter(([k]) => k === "player" || !!d.networks?.includes(k));
  if (!mocks.some(([k]) => k === mock)) setTimeout(() => setMock("player"));
  // Livraison de photos (ou mixte) : galerie de vignettes ; téléchargement de tout d'un coup
  // Plusieurs vidéos / photos différentes : galerie de vignettes
  const gallery = d.versions.length > 1 && (multi || d.versions.some(isImg));
  const idx = d.versions.findIndex((x) => x.v === cur.v);
  const go = (n: number) => { const x = d.versions[(idx + n + d.versions.length) % d.versions.length]; setV(x.v); setNow(0); setRatio(16 / 9); };
  const wall = gallery && multi;
  const noun = d.versions.every(isImg) ? "photos" : d.versions.some(isImg) ? "fichiers" : "vidéos";
  const files = multi ? d.versions.filter((x) => x.original) : [];
  // Téléchargement via l'app : lien Frame.io recréé au clic ; cadre invisible = pas d'onglet ouvert
  const dl = (n: number) => `${url}/download?v=${n}`;
  const fetchFile = (n: number) => {
    const f = document.createElement("iframe");
    f.style.display = "none"; f.src = dl(n);
    document.body.appendChild(f);
    setTimeout(() => f.remove(), 120_000);
  };
  async function downloadAll() {
    for (const x of files) { fetchFile(x.v); await new Promise((ok) => setTimeout(ok, 1200)); }
  }
  const nets = mocks.filter(([k]) => k !== "player");
  const sel: Mock = nets.some(([k]) => k === mock2) ? mock2 : nets[0]?.[0] ?? "player";
  const phone = sel === "reel" || sel === "tiktok" || sel === "short";
  const showPreview = preview && isVideo && !!cur?.ready && nets.length > 0;
  const dual = showPreview && wide && vertical && phone;
  // Lecteur principal : toujours le lecteur de base en mode côte à côte
  const pm: Mock = dual ? "player" : showPreview ? sel : "player";

  return (
    <div className="liv dark" onContextMenu={(e) => { if ((e.target as HTMLElement).closest("video, img, .liv-wcard, .mock-screen")) e.preventDefault(); }} onDragStart={(e) => { if ((e.target as HTMLElement).closest("video, img")) e.preventDefault(); }}>
      {/* Fond : vignette de la vidéo floutée, en fondu vers le noir */}
      <div className="liv-bg" style={cur && (mini(cur) || (!isVideo && !wall && !light)) ? { backgroundImage: `url("${cur.thumb || cur.play}")` } : undefined}>
        {/* Sans vignette Frame.io, on prend une image de la vidéo elle-même */}
        {!light && !cur?.thumb && cur?.play && isVideo && <video key={cur.v} src={`${cur.play}#t=1`} muted playsInline preload="metadata" tabIndex={-1} aria-hidden />}
      </div>
      <div className="liv-top"><a className="logo-link" href="https://maderinoprod.com" target="_blank" rel="noreferrer" aria-label="maderinoprod.com"><Logo /></a>{d.space ? <a className="liv-space" href={d.space}>← Tout mon espace</a> : <span className="muted small">Livraison privée</span>}</div>
      <header className="liv-hero">
        <div className="liv-hero-text">
          <span className="eyebrow">{d.client ? `livraison · ${d.client}` : "livraison"}</span>
          <h1>{d.title}</h1>
          {d.message && <p className="liv-msg">{d.message}</p>}
          <div className="liv-chips">
            <span>{multi ? `${d.versions.length} ${d.versions.every(isImg) ? "photos" : d.versions.some(isImg) ? "fichiers" : "vidéos"}` : `Version ${cur.v}${d.versions.length > 1 ? ` sur ${d.versions.length}` : ""}`}</span>
            <span>Envoyé le {new Date(d.createdAt).toLocaleDateString("fr-FR", { day: "numeric", month: "long", year: "numeric" })}</span>
            {d.expiresAt && <span className="liv-days">{daysLeft(d.expiresAt)}</span>}
            {!needOk ? null : multi
              ? d.approved.length === d.versions.length ? <span className="ok">✓ {noun === "fichiers" ? "Tous les fichiers validés" : `Toutes les ${noun} validées`}</span> : <span className="wait">{d.approved.length}/{d.versions.length} {noun} validé{noun === "fichiers" ? "s" : "es"}</span>
              : lastOk ? <span className="ok">✓ V{d.approvedV} validée</span> : d.approvedV ? <span className="wait">V{d.approvedV} validée, V{d.versions.length} à valider</span> : <span className="wait">En attente de ta validation</span>}
          </div>
          {needOk && !multi && <Steps steps={d.download ? ["Regarder", "Valider", "Télécharger"] : ["Regarder", "Valider"]} at={lastOk ? 2 : 1} />}
        </div>
        <div className="liv-cta">
          {!wall && <>
          {cur?.old
            ? <span className="liv-locked">Ancienne version · voir la V{d.versions.length}</span>
            : !needOk ? null
            : approved
            ? <span className="ok-pill"><CheckCircle2 size={15} /> {multi ? "Vidéo validée" : `V${cur.v} validée`}</span>
            : <button className="primary" disabled={busy || !canApprove} onClick={() => confirm(`Valider ${multi ? `« ${lab(cur)} »` : `la V${cur.v}`} ? Je serai prévenu que c'est bon pour toi.`) && post({ action: "approve", version: cur.v, author })}><CheckCircle2 size={16} /> {multi ? (isImg(cur) ? "Valider cette photo" : "Valider cette vidéo") : `Valider la V${cur.v}`}</button>}
          {cur?.original && <SaveButton key={cur.v} href={dl(cur.v)} label={files.length > 1 ? (isImg(cur) ? "Cette photo" : "Cette vidéo") : "Télécharger"} />}
          {cur?.locked && !cur.old && <span className="liv-locked" title="Le téléchargement s'ouvre une fois validé"><Download size={15} /> Téléchargement après validation</span>}
          </>}
          {files.length > 1 && <SaveAll reviewUrl={d.reviewUrl} count={files.length} src={(i) => `${dl(files[i].v)}&url=1`} direct={(i) => dl(files[i].v)} fallback={downloadAll} label={`Tout télécharger (${files.length})`} noun={noun} />}
        </div>
      </header>

      {wall && (
        <section className="liv-wall">
          {(() => {
            const st = Object.values(wm), slow = st.includes("slow");
            return (slow || st.includes("load")) && (
              <p className="wm-status" role="status"><span><i className="wm-spin" /> {slow ? "Connexion lente, mais ça charge toujours." : "Les aperçus se chargent…"}</span></p>
            );
          })()}
          {d.versions.map((x, i) => {
            const todo = d.comments.filter((c) => c.version === x.v && !c.resolved).length;
            return (
              <button key={x.v} className="ghost liv-wcard" style={{ ["--r" as string]: ratios[x.v] ?? 1.6 }} onClick={() => { setV(x.v); setNow(0); setRatio(ratios[x.v] ?? 16 / 9); setLb(true); }}>
                <WallMedia src={mini(x) || x.play} video={!x.thumb && !isImg(x)} heavy={!mini(x)} onSmall={(u) => setSmall((m) => ({ ...m, [x.v]: u }))} onSize={(w, h) => setR(x.v, w, h)} onState={(s) => setWm((m) => (m[x.v] === s ? m : { ...m, [x.v]: s }))} />
                <span className="liv-wshade" />
                <span className="liv-gnum">{String(i + 1).padStart(2, "0")}</span>
                {isOk(x.v) && <span className="liv-wok"><CheckCircle2 size={14} /> Validée</span>}
                {todo > 0 && <span className="liv-gtodo">{todo} retour{todo > 1 ? "s" : ""}</span>}
                {!isImg(x) && <span className="liv-wplay"><Play size={22} fill="#fff" strokeWidth={0} /></span>}
                {!isImg(x) && !x.thumb && <span className="liv-wtitle">{x.name || lab(x)}</span>}
              </button>
            );
          })}
          {/* Remplit la dernière ligne pour qu'elle ne s'étire pas */}
          <span className="liv-wfill" />
        </section>
      )}
      {(!wall || lb) && <div className={wall ? "liv-lightbox" : ""} onClick={(e) => { if (wall && e.target === e.currentTarget) setLb(false); }}
        // Glisser à gauche / à droite pour passer d'un fichier à l'autre
        onTouchStart={(e) => { if (wall) (e.currentTarget as any)._x = [e.touches[0].clientX, e.touches[0].clientY]; }}
        onTouchEnd={(e) => {
          const s0 = (e.currentTarget as any)._x; if (!wall || !s0 || (e.target as HTMLElement).closest("form, .liv-side, video")) return;
          const dx = e.changedTouches[0].clientX - s0[0], dy = e.changedTouches[0].clientY - s0[1];
          if (Math.abs(dx) > 50 && Math.abs(dx) > Math.abs(dy) * 1.5) { setHint(false); go(dx < 0 ? 1 : -1); }
        }}>
      {wall && hint && d.versions.length > 1 && (
        <div className="swipe-hint" onClick={() => setHint(false)}>
          <span className="swipe-hand"><span className="swipe-dot" /><span className="swipe-trail" /></span>
          <b>Glisse pour passer à la suivante</b>
        </div>
      )}
      {wall && (
        <div className="liv-lb-top">
          <button className="ghost liv-lb-close" onClick={() => setLb(false)} aria-label="Fermer"><X size={20} /></button>
          <span className="liv-lb-count">{idx + 1} / {d.versions.length}</span>
          <span style={{ flex: 1 }} />
          {/* Sur téléphone : barre d'actions fixée en bas de l'écran */}
          <div className="liv-lb-actions">
            {!needOk ? null : approved
              ? <span className="ok-pill"><CheckCircle2 size={15} /> {isImg(cur) ? "Photo validée" : "Vidéo validée"}</span>
              : <button className="primary" disabled={busy || !canApprove} onClick={() => confirm(`Valider « ${lab(cur)} » ?`) && post({ action: "approve", version: cur.v, author })}><CheckCircle2 size={16} /> Valider</button>}
            {cur?.original && <SaveButton key={cur.v} main={!needOk || approved} href={dl(cur.v)} label={!needOk || approved ? (isImg(cur) ? "Télécharger cette photo" : "Télécharger cette vidéo") : "Télécharger"} />}
            {cur?.locked && !cur.old && needOk && !approved && <span className="liv-locked"><Download size={15} /> Téléchargement après validation</span>}
          </div>
        </div>
      )}
      <div className={`liv-main ${d.feedback === "off" && !d.messages?.some((m) => m.fromMe) ? "solo" : ""}`}>
        <div className="liv-player">
          <div className="liv-toolbar">
            {gallery
              ? (
                <div className="liv-gnav">
                  <button className="ghost" aria-label="Précédent" onClick={() => go(-1)}><ChevronLeft size={18} /></button>
                  <span><b>{lab(cur)}</b><small>{idx + 1} / {d.versions.length}</small></span>
                  <button className="ghost" aria-label="Suivant" onClick={() => go(1)}><ChevronRight size={18} /></button>
                </div>
              )
              : d.versions.length > 1
              ? <div className={`seg ${multi ? "seg-videos" : ""}`}>{d.versions.map((x) => <button key={x.v} className={x.v === cur.v ? "on" : ""} onClick={() => { setV(x.v); setNow(0); setRatio(16 / 9); }}>{lab(x)}{isOk(x.v) && " ✓"}</button>)}</div>
              : null}
            {cur?.ready && isVideo && nets.length > 0 && (
              <div className="liv-preview">
                {showPreview && nets.length > 1 && <div className="seg">{nets.map(([k, label]) => <button key={k} className={sel === k ? "on" : ""} onClick={() => setMock2(k)}>{label}</button>)}</div>}
                <label className="ios-switch">
                  <span>Aperçu {nets.length === 1 ? nets[0][1] : "réseau"}</span>
                  <input type="checkbox" role="switch" checked={preview} onChange={(e) => setPreview(e.target.checked)} />
                  <i />
                </label>
              </div>
            )}
          </div>
          <div className={`liv-scene ${dual ? "dual" : ""}`} style={dual ? { ["--ratio" as string]: ratio } : undefined}>
          {cur?.ready && isVideo && (cur.qualities?.length ?? 0) > 1 && (
            <div className="liv-quality">
              <span className="muted small">Qualité</span>
              {cur.qualities!.map((x) => (
                <button key={x.key} className={source === x.url ? "on" : ""} onClick={() => { resumeAt.current = video.current?.currentTime ?? 0; setQuality(x.key); }}>{x.label}</button>
              ))}
            </div>
          )}
          {cur?.unplayable && <div className="liv-wait"><span>Cette vidéo est dans un format professionnel que ton navigateur ne sait pas lire.<br />{cur.original ? "Télécharge-la pour la regarder." : cur.locked && !cur.old ? "Le téléchargement s'ouvre dès que tu la valides. Tu préfères la voir avant ? Demande-moi une version lisible ici." : "Demande-moi une version lisible ici."}</span></div>}
          {noRead && <div className="liv-wait"><span>Cette vidéo ne se lit pas sur cet appareil.<br />{cur.original ? "Télécharge-la, ou ouvre ce lien sur un autre appareil." : "Ouvre ce lien sur un autre téléphone ou ordinateur, ou demande-moi une version plus légère."}<br /><button style={{ marginTop: 13 }} onClick={() => setBad([])}>Réessayer</button></span></div>}
          {!cur?.ready && !cur?.unplayable && <div className="liv-wait">Vidéo en cours de préparation sur Frame.io, réessaie dans quelques minutes.</div>}
          <div className={`liv-stage mock-${isVideo ? pm : "player"}`}>
          {cur?.ready && !noRead && (isVideo
            ? <div className="mock-screen" onClick={() => { if (pm !== "player" && video.current) video.current.paused ? video.current.play() : video.current.pause(); }}>
              <video key={`${cur.v}-${quality}-${bad.length}`} ref={video} src={source} onError={(e) => { if ((e.currentTarget.error?.code ?? 0) >= 3) setBad((l) => (l.includes(source) ? l : [...l, source])); }} poster={cur.thumb || undefined} controls={pm === "player"} playsInline preload={light ? "metadata" : "auto"} loop={pm !== "player" && pm !== "youtube"}
                onPlay={() => setPlaying(true)} onPause={() => setPlaying(false)}
                // Téléchargement non autorisé : on retire l'option du menu du lecteur et le clic droit
                // Le lecteur lit une version recompressée par Frame.io : le téléchargement passe uniquement par le bouton (fichier original)
                controlsList="nodownload" disablePictureInPicture={!cur.original} onContextMenu={(e) => e.preventDefault()}
                onTimeUpdate={(e) => setNow(e.currentTarget.currentTime)} onLoadedMetadata={(e) => { if (resumeAt.current) { e.currentTarget.currentTime = resumeAt.current; resumeAt.current = 0; e.currentTarget.play().catch(() => {}); } setDuration(e.currentTarget.duration); if (e.currentTarget.videoHeight) setRatio(e.currentTarget.videoWidth / e.currentTarget.videoHeight); }}
                style={pm === "player" ? { aspectRatio: String(ratio), width: `min(100%, calc(var(--liv-h) * ${ratio}))` } : undefined} />
              {pm !== "player" && pm !== "youtube" && !playing && <span className="mock-play"><Play size={30} fill="#fff" /></span>}
              {pm === "youtube" && (
                // Commandes façon lecteur YouTube
                <div className={`yt-ctrl ${playing ? "" : "show"}`} onClick={(e) => e.stopPropagation()}>
                  <div className="yt-bar" onClick={(e) => { const r = e.currentTarget.getBoundingClientRect(); if (video.current && duration) video.current.currentTime = ((e.clientX - r.left) / r.width) * duration; }}>
                    <i style={{ width: duration ? `${(now / duration) * 100}%` : 0 }} />
                    {comments.filter((c) => c.time !== null && duration).map((c) => <b key={c.id} style={{ left: `${(c.time! / duration) * 100}%` }} />)}
                  </div>
                  <div className="yt-row">
                    <button className="ghost" onClick={() => video.current && (video.current.paused ? video.current.play() : video.current.pause())}>{playing ? <Pause size={22} fill="#fff" /> : <Play size={22} fill="#fff" />}</button>
                    <button className="ghost"><SkipForward size={20} fill="#fff" /></button>
                    <button className="ghost" onClick={() => video.current && (video.current.muted = !video.current.muted)}><Volume2 size={21} /></button>
                    <span className="yt-time">{tc(now)} / {tc(duration || 0)}</span>
                    <span style={{ flex: 1 }} />
                    <button className="ghost"><Subtitles size={20} /></button>
                    <button className="ghost"><Settings size={20} /></button>
                    <button className="ghost"><RectangleHorizontal size={20} /></button>
                    <button className="ghost" onClick={(e) => (e.currentTarget.closest(".mock-screen") as HTMLElement)?.requestFullscreen?.()}><Maximize size={20} /></button>
                  </div>
                </div>
              )}
              {(pm === "reel" || pm === "tiktok" || pm === "short") && (
                <div className="mock-ui">
                  <div className="mock-side">
                    <span><Heart size={26} />{pm === "short" ? "12 k" : "24,3 k"}</span>
                    <span><MessageCircle size={26} />318</span>
                    {pm === "reel" ? <span><Send size={24} /></span> : <span><Share2 size={24} />Partager</span>}
                    {pm !== "short" && <span><Bookmark size={24} /></span>}
                    <span><MoreHorizontal size={22} /></span>
                  </div>
                  <div className="mock-caption">
                    <b><span className="mock-avatar">{(d.client || "M")[0]}</span>{(d.client || "maderino").toLowerCase().replace(/\s+/g, "")} {pm !== "tiktok" && <em>{pm === "short" ? "S'abonner" : "Suivre"}</em>}</b>
                    <span>{d.title}</span>
                    <span className="mock-music"><Music2 size={12} /> Son original · {d.client || "maderino"}</span>
                  </div>
                  <div className="mock-progress"><i style={{ width: duration ? `${(now / duration) * 100}%` : 0 }} /></div>
                </div>
              )}
            </div>
            : <FullPhoto key={cur.v} src={cur.play} thumb={mini(cur) || small[cur.v] || ""} />)}
          {isVideo && pm === "youtube" && (
            <div className="mock-yt-info">
              <b>{d.title}</b>
              <div className="mock-yt-row">
                <span className="mock-avatar big">{(d.client || "M")[0]}</span>
                <div><b>{d.client || "maderino"}</b><small>12,4 k abonnés</small></div>
                <em>S&apos;abonner</em>
                <span style={{ flex: 1 }} />
                <span className="mock-pill"><ThumbsUp size={15} /> 1,2 k <ThumbsDown size={15} /></span>
                <span className="mock-pill"><Share2 size={15} /> Partager</span>
              </div>
            </div>
          )}
          {isVideo && pm === "player" && (
            <div className="liv-marks" style={{ width: `min(100% - 12px, calc(var(--liv-h) * ${ratio} - 12px))` }}>
              {duration > 0 && comments.filter((c) => c.time !== null).map((c) => (
                <button key={c.id} className={c.resolved ? "done" : ""} style={{ left: `${(c.time! / duration) * 100}%` }} title={`${tc(c.time!)} · ${c.author} : ${c.text}`} onClick={() => seek(c.time!)} />
              ))}
            </div>
          )}
          </div>
          {dual && <MockPhone key={`${cur.v}-${sel}`} kind={sel} src={cur.play} poster={cur.thumb} d={d} />}
          </div>
          {/* En grand depuis la galerie : la bande est masquée, on ne la crée pas (500 vignettes en double sinon) */}
          {gallery
            ? wall ? null : (
              <div className="liv-gallery">
                {d.versions.map((x, i) => {
                  const todo = d.comments.filter((c) => c.version === x.v && !c.resolved).length;
                  return (
                    <button key={x.v} className={`ghost liv-gcard ${x.v === cur.v ? "on" : ""}`} onClick={() => { setV(x.v); setNow(0); setRatio(16 / 9); }}>
                      <span className="liv-gthumb">
                        {light && !mini(x)
                          ? small[x.v] ? <img src={small[x.v]} alt="" /> : null
                          : x.thumb || isImg(x)
                          ? <img src={x.thumb || x.play} alt="" loading="lazy" />
                          : <video src={`${x.play}#t=1`} muted playsInline preload="metadata" tabIndex={-1} />}
                        {!isImg(x) && <span className="liv-gplay"><Play size={13} fill="#fff" strokeWidth={0} /></span>}
                        <span className="liv-gnum">{String(i + 1).padStart(2, "0")}</span>
                        {isOk(x.v) && <span className="liv-gok"><CheckCircle2 size={14} /></span>}
                        {todo > 0 && <span className="liv-gtodo">{todo}</span>}
                      </span>
                      <span className="liv-gname">{lab(x)}</span>
                    </button>
                  );
                })}
              </div>
            )
            : null}
        </div>

        {(d.feedback !== "off" || hasMine) && <aside className="liv-side imsg">
          <h3><MessageCircle size={16} /> Échange · {lab(cur)}</h3>
          {d.feedback === "ask" && !askOpen && feed.length === 0 ? (
            <div className="liv-ask">
              <p>{approved ? "Merci pour ta validation ! Une remarque ou une question malgré tout ? Écris-moi ici." : (!needOk ? "Une remarque ou une question ? Écris-moi ici, à l'écrit ou en vocal." : <>Tout te convient ? Valide simplement {multi ? (isImg(cur) ? "la photo" : "la vidéo") : `la V${cur.v}`} avec le bouton Valider. Une remarque ou une question ? Écris-moi ici.</>)}</p>
              <button onClick={() => setAskOpen(true)}><MessageCircle size={15} /> Écrire un message</button>
            </div>
          ) : <>
          <div className="imsg-list">
            {feed.length === 0 && <p className="muted small">{isVideo ? "Mets pause sur un moment précis et écris ton retour, ou envoie un vocal." : "Écris ton retour sur cette photo, ou envoie un vocal."}</p>}
            {feed.map((x, i) => {
              const prev = feed[i - 1];
              const showTime = !prev || Date.parse(x.at) - Date.parse(prev.at) > 30 * 60_000;
              return (
                <div key={x.id}>
                  {showTime && <div className="imsg-time">{new Date(x.at).toLocaleString("fr-FR", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" })}</div>}
                  <div className={`imsg-row ${x.mine ? "in" : "out"} ${x.resolved ? "done" : ""}`}>
                    {x.mine && <img className="imsg-avatar" src="/icons/icon-192.png" alt="maderino production" />}
                    <div className="imsg-bubble">
                      {(x.time !== null || x.resolved) && <span className="imsg-meta">
                        {x.time !== null && <button type="button" className="imsg-tc" onClick={() => seek(x.time!)}>{tc(x.time)}</button>}
                        {x.resolved && <span>✓ corrigé</span>}
                      </span>}
                      {x.audio && <VoicePlayer src={x.audio} />}
                      {x.text && !(x.audio && /^Message vocal$/.test(x.text)) && <p>{x.text}</p>}
                    </div>
                    {!x.mine && <span className="imsg-initial">{((x.author || author || d.client || "?").trim()[0] || "?").toUpperCase()}</span>}
                  </div>
                </div>
              );
            })}
            <div ref={feedEnd} />
          </div>
          <form className="imsg-form" onSubmit={sendAny}>
            {!author && d.feedback !== "off" && <input className="imsg-name" placeholder="Ton prénom" value={author} onChange={(e) => setAuthor(e.target.value)} />}
            {isVideo && d.feedback !== "off" && (
              // Bascule : retour lié au moment de la vidéo, ou message général
              <button type="button" className={`liv-when ${atTime ? "on" : ""}`} onClick={() => setAtTime(!atTime)} title="Touche pour changer">
                <Clock size={13} /> {atTime ? <>Au moment <b>{tc(now)}</b></> : "Message général"}
              </button>
            )}
            <div className="imsg-bar">
              {voice
                ? <div className="imsg-voice"><VoicePlayer src={voice} /><button type="button" className="ghost" onClick={() => setVoice("")}>✕</button></div>
                : <>
                    <VoiceButton onDone={setVoice} />
                    <textarea rows={1} placeholder={isVideo && atTime && d.feedback !== "off" ? `Ton retour à ${tc(now)}…` : "iMessage"} value={text} onChange={(e) => setText(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); sendAny(); } }} />
                  </>}
              <button className="imsg-send" disabled={busy || (!text.trim() && !voice)} aria-label="Envoyer"><ArrowUp size={16} /></button>
            </div>
            {error && <p className="neg small">{error}</p>}
          </form>
          </>}
        </aside>}
      </div>
      </div>}
      {/* Avis mis en avant après validation, ou d'emblée pour un lien sans retours ni validation (téléchargement libre) */}
      {d.reviewUrl && <Review url={d.reviewUrl} big={!needOk || approved || (multi && d.approved.length > 0) || (d.feedback === "off" && d.dlMode === "always")} />}
      <footer className="liv-foot"><a className="logo-link" href="https://maderinoprod.com" target="_blank" rel="noreferrer" aria-label="maderinoprod.com"><Logo /></a><span className="muted small">Merci pour ta confiance · maderino production</span></footer>
    </div>
  );
}

// Avis Google aux couleurs maderino : mis en avant une fois la vidéo validée, discret sinon
function Review({ url, big }: { url: string; big: boolean }) {
  return big ? (
    <a className="liv-review" href={url} target="_blank" rel="noreferrer">
      <span className="liv-review-text">
        <span className="eyebrow">avis google</span>
        <b>ton avis <span className="accent">compte.</span></b>
        <small>Si le résultat te plaît, quelques mots sur Google m&apos;aident énormément à faire connaître mon travail. Trente secondes suffisent.</small>
      </span>
      <span className="liv-review-side">
        <span className="stars">{[0, 1, 2, 3, 4].map((i) => <Star key={i} size={18} fill="currentColor" strokeWidth={0} />)}</span>
        <em>Laisser un avis <ArrowUpRight size={16} /></em>
      </span>
    </a>
  ) : (
    <a className="liv-review-small" href={url} target="_blank" rel="noreferrer"><Star size={13} fill="currentColor" strokeWidth={0} /> Laisser un avis Google</a>
  );
}

// Téléchargement ; sur iPhone / iPad : propose « Enregistrer dans Photos » (feuille de partage)
function SaveButton({ href, label, main = false }: { href: string; label: string; main?: boolean }) {
  const [file, setFile] = useState<File | null>(null);
  const [pct, setPct] = useState<number | null>(null); // préparation en cours (0 à 100)
  const stop = useRef<AbortController>();
  // Passage à un autre fichier : la préparation s'arrête et la mémoire est rendue
  useEffect(() => () => stop.current?.abort(), []);
  const ios = typeof navigator !== "undefined" && /iphone|ipad|ipod/i.test(navigator.userAgent) && !!navigator.canShare;
  async function prepare() {
    if (!ios) { window.open(href, "_blank"); return; }
    const ctl = (stop.current = new AbortController());
    setPct(0);
    try {
      const info = await (await fetch(`${href}&url=1`, { signal: ctl.signal })).json();
      const r = await fetch(info.url, { signal: ctl.signal });
      if (!r.ok || !r.body) throw new Error("Fichier indisponible");
      const total = Number(r.headers.get("content-length")) || 0, reader = r.body.getReader(), parts: BlobPart[] = [];
      for (let got = 0; ;) {
        const { done, value } = await reader.read();
        if (done) break;
        parts.push(value); got += value.length;
        if (total) setPct(Math.min(99, Math.round((got / total) * 100)));
      }
      const f = new File(parts, info.name || "fichier", { type: info.type || r.headers.get("content-type") || "" });
      if (navigator.canShare({ files: [f] })) setFile(f); else window.open(href, "_blank");
    } catch { if (!ctl.signal.aborted) window.open(href, "_blank"); }
    finally { if (!ctl.signal.aborted) setPct(null); }
  }
  // Le partage doit partir d'un appui : 2e bouton une fois le fichier prêt
  if (file) return <button className="primary" onClick={() => navigator.share({ files: [file] }).then(() => setFile(null)).catch(() => {})}><Download size={16} /> Enregistrer dans Photos</button>;
  return <button className={main ? "primary" : ""} disabled={pct !== null} onClick={prepare}><Download size={16} /> {pct === null ? label : `Préparation…${pct ? ` ${pct} %` : ""}`}</button>;
}


// Aperçu réseau affiché à côté du lecteur (vidéo verticale, sur ordinateur)
function MockPhone({ kind, src, poster, d }: { kind: Mock; src: string; poster: string; d: Data }) {
  const ref = useRef<HTMLVideoElement>(null);
  const [playing, setPlaying] = useState(false);
  const [now, setNow] = useState(0);
  const [duration, setDuration] = useState(0);
  return (
    <div className={`liv-stage mock-${kind}`}>
      <div className="mock-screen" onClick={() => ref.current && (ref.current.paused ? ref.current.play() : ref.current.pause())}>
        <video ref={ref} src={src} poster={poster || undefined} playsInline preload="metadata" loop
          onPlay={() => setPlaying(true)} onPause={() => setPlaying(false)} onContextMenu={(e) => e.preventDefault()}
          onTimeUpdate={(e) => setNow(e.currentTarget.currentTime)} onLoadedMetadata={(e) => setDuration(e.currentTarget.duration)} />
        {!playing && <span className="mock-play"><Play size={30} fill="#fff" /></span>}
        <div className="mock-ui">
          <div className="mock-side">
            <span><Heart size={26} />{kind === "short" ? "12 k" : "24,3 k"}</span>
            <span><MessageCircle size={26} />318</span>
            {kind === "reel" ? <span><Send size={24} /></span> : <span><Share2 size={24} />Partager</span>}
            {kind !== "short" && <span><Bookmark size={24} /></span>}
            <span><MoreHorizontal size={22} /></span>
          </div>
          <div className="mock-caption">
            <b><span className="mock-avatar">{(d.client || "M")[0]}</span>{(d.client || "maderino").toLowerCase().replace(/\s+/g, "")} {kind !== "tiktok" && <em>{kind === "short" ? "S'abonner" : "Suivre"}</em>}</b>
            <span>{d.title}</span>
            <span className="mock-music"><Music2 size={12} /> Son original · {d.client || "maderino"}</span>
          </div>
          <div className="mock-progress"><i style={{ width: duration ? `${(now / duration) * 100}%` : 0 }} /></div>
        </div>
      </div>
    </div>
  );
}

// Livraison d'un dossier Frame.io : navigation dans les sous-dossiers, aperçu, retours et téléchargement par fichier
type Item = { id: string; name: string; type: string; mediaType: string; version: number; sig: string; thumb?: string; updatedAt?: string; count?: number };
// « Lien valable encore 12 jours »
const daysLeft = (iso?: string) => {
  if (!iso) return "";
  const n = Math.ceil((Date.parse(iso) - Date.now()) / 864e5);
  return n <= 0 ? "Lien expiré" : n === 1 ? "Lien valable encore 1 jour" : `Lien valable encore ${n} jours`;
};
const ago = (iso?: string) => {
  if (!iso) return "";
  const days = Math.floor((Date.now() - Date.parse(iso)) / 864e5);
  return days <= 0 ? "aujourd'hui" : days === 1 ? "hier" : days < 30 ? `il y a ${days} j` : new Date(iso).toLocaleDateString("fr-FR", { day: "numeric", month: "short", year: "numeric" });
};
type Media = { qualities?: { key: string; label: string; url: string }[]; name: string; mediaType: string; play: string; thumb: string; canDownload: boolean };
function FolderDelivery({ d, token, reload }: { d: Data; token: string; reload: () => Promise<unknown> }) {
  const base = `/api/livraison/${token}`;
  // Fil d'Ariane : dossiers ouverts depuis le dossier livré (le premier = racine)
  const [path, setPath] = useState<{ id: string; name: string; sig: string; stack?: boolean }[]>([{ id: "", name: d.title, sig: "" }]);
  const loc = path[path.length - 1];
  const [data, setData] = useState<{ items: Item[] } | null>(null);
  const [error, setError] = useState("");
  const [file, setFile] = useState<Item | null>(null);
  const [media, setMedia] = useState<Media | null>(null);
  const [fq, setFq] = useState("");
  const fResume = useRef(0);
  const fVideo = useRef<HTMLVideoElement>(null);
  const [author, setAuthor] = useState("");
  const [text, setText] = useState("");
  const [now, setNow] = useState(0);
  const [atTime, setAtTime] = useState(true);
  const [busy, setBusy] = useState(false);
  const [sendErr, setSendErr] = useState("");

  useEffect(() => { setAuthor(readAuthor("liv", d.client || token)); }, []);
  useEffect(() => {
    setData(null); setError("");
    fetchJson(`${base}/folder?id=${loc.id}&sig=${loc.sig}${loc.stack ? "&stack=1" : ""}`).then(({ ok, j }) => { if (!ok) throw new Error(j.error); setData(j); }).catch((e) => setError(e.message));
  }, [loc.id]);
  useEffect(() => {
    setMedia(null); setNow(0);
    if (file) fetchJson(`${base}/file?id=${file.id}&sig=${file.sig}`).then(({ ok, j }) => ok && setMedia(j)).catch(() => {});
  }, [file?.id]);

  const files = data?.items.filter((x) => x.type !== "folder" && x.type !== "version_stack") ?? [];
  // Livraison d'un dossier : on affiche le vrai nom du fichier (comme sur Frame.io)
  const fname = (x: Item | null) => x?.name ?? "";
  const isVid = (m?: string) => !m || m.startsWith("video");
  const icon = (x: Item) => x.type === "folder" ? <Folder size={22} /> : x.type === "version_stack" ? <Layers size={22} /> : x.mediaType.startsWith("image") ? <FileImage size={22} /> : <Film size={22} />;
  const dl = (f: Item) => `${base}/file?id=${f.id}&sig=${f.sig}&download=1`;
  async function downloadFolder() {
    for (const f of files) {
      const el = document.createElement("iframe"); el.style.display = "none"; el.src = dl(f);
      document.body.appendChild(el); setTimeout(() => el.remove(), 120_000);
      await new Promise((ok) => setTimeout(ok, 1200));
    }
  }
  const [voice, setVoice] = useState("");
  const hasMine = !!d.messages?.some((m) => m.fromMe);
  const vid = isVid(media?.mediaType);
  // Avec un fichier ouvert et un moment (ou sans message de ma part) : retour sur le fichier ; sinon réponse à mon message
  async function submit(e?: React.FormEvent) {
    e?.preventDefault();
    if (busy || (!text.trim() && !voice)) return;
    const asComment = !!file && d.feedback !== "off" && ((vid && atTime) || !hasMine);
    setBusy(true); setSendErr("");
    const body = asComment
      ? { action: "comment", author, text, audio: voice || undefined, fileId: file!.id, fileName: file!.name, time: atTime && vid ? now : null }
      : { action: "reply", author, text, audio: voice || undefined };
    const { ok, j } = await send(base, body);
    setBusy(false);
    if (!ok) setSendErr(j.error);
    else { setText(""); setVoice(""); saveAuthor("liv", d.client || token, author); reload(); }
  }
  const cs = d.comments.filter((c) => c.fileId === file?.id).sort((a, b) => (a.time ?? 1e9) - (b.time ?? 1e9));
  const feed = [
    ...cs.map((c) => ({ author: c.author, id: `c${c.id}`, mine: false, text: c.text, audio: c.audio ?? "", time: c.time, resolved: c.resolved, at: c.createdAt })),
    ...(d.messages ?? []).map((m) => ({ author: m.author, id: `m${m.id}`, mine: m.fromMe, text: m.text, audio: m.audio, time: null as number | null, resolved: false, at: m.createdAt })),
  ].sort((x, y) => Date.parse(x.at) - Date.parse(y.at));
  const seekTo = (t: number) => { if (fVideo.current) { fVideo.current.currentTime = t; fVideo.current.play().catch(() => {}); } };

  return (
    <div className="liv dark">
      <div className="liv-bg" style={media?.thumb || (media && !isVid(media.mediaType)) ? { backgroundImage: `url("${media.thumb || media.play}")` } : undefined} />
      <div className="liv-top"><a className="logo-link" href="https://maderinoprod.com" target="_blank" rel="noreferrer" aria-label="maderinoprod.com"><Logo /></a>{d.space ? <a className="liv-space" href={d.space}>← Tout mon espace</a> : <span className="muted small">Livraison privée</span>}</div>
      <header className="liv-hero">
        <div className="liv-hero-text">
          <span className="eyebrow">{d.client ? `livraison · ${d.client}` : "livraison"}</span>
          <h1>{d.title}</h1>
          {d.message && <p className="liv-msg">{d.message}</p>}
          <div className="liv-chips">
            <span>Dossier</span>
            <span>Envoyé le {new Date(d.createdAt).toLocaleDateString("fr-FR", { day: "numeric", month: "long", year: "numeric" })}</span>
            {d.expiresAt && <span className="liv-days">{daysLeft(d.expiresAt)}</span>}
          </div>
        </div>
        <div className="liv-cta">
          {d.reviewUrl && (
            // Avis Google en haut de la page, aux couleurs maderino
            <a className="liv-review-btn" href={d.reviewUrl} target="_blank" rel="noreferrer">
              <span className="stars">{[0, 1, 2, 3, 4].map((k) => <Star key={k} size={13} fill="currentColor" strokeWidth={0} />)}</span>
              Laisser un avis Google <ArrowUpRight size={15} />
            </a>
          )}
          {d.download && files.length > 0 && <SaveAll reviewUrl={d.reviewUrl} count={files.length} src={(i) => `${dl(files[i])}&url=1`} direct={(i) => dl(files[i])} fallback={downloadFolder} label={`Télécharger ce dossier (${files.length})`} noun={files.every((x) => x.mediaType.startsWith("image")) ? "photos" : files.some((x) => x.mediaType.startsWith("image")) ? "fichiers" : "vidéos"} />}
        </div>
      </header>

      <div className={`liv-main ${(file && d.feedback !== "off") || d.messages?.some((m) => m.fromMe) ? "" : "solo"}`}>
        <div className="liv-player">
          <div className="liv-crumbs">
            {path.map((p, i, all) => (
              <span key={p.id || "root"}>
                <button className="ghost" disabled={i === all.length - 1} onClick={() => { setFile(null); setPath(path.slice(0, i + 1)); }}>{p.name}</button>
                {i < all.length - 1 && <ChevronRight size={14} />}
              </span>
            ))}
          </div>
          {file && (
            <div className="liv-fileview">
              {!media && <div className="liv-wait"><MiniLoader label="Chargement de la vidéo" /></div>}
              {media && (isVid(media.mediaType)
                ? <>
                  {(media.qualities?.length ?? 0) > 1 && (
                    <div className="liv-quality">
                      <span className="muted small">Qualité</span>
                      {media.qualities!.map((x) => <button key={x.key} className={(fq || media.qualities![0].key) === x.key ? "on" : ""} onClick={() => { fResume.current = fVideo.current?.currentTime ?? 0; setFq(x.key); }}>{x.label}</button>)}
                    </div>
                  )}
                  <video ref={fVideo} key={`${file.id}-${fq}`} src={(media.qualities?.find((x) => x.key === fq) ?? media.qualities?.[0])?.url || media.play} onLoadedMetadata={(e) => { if (fResume.current) { e.currentTarget.currentTime = fResume.current; fResume.current = 0; e.currentTarget.play().catch(() => {}); } }} poster={media.thumb || undefined} controls playsInline preload="metadata" controlsList="nodownload" onContextMenu={(e) => e.preventDefault()} onTimeUpdate={(e) => setNow(e.currentTarget.currentTime)} /></>
                : <img src={media.play} alt="" onContextMenu={(e) => e.preventDefault()} />)}
              <div className="liv-actions">
                <span className="liv-file">{fname(file)}</span>
                <span style={{ flex: 1 }} />
                {media?.canDownload && <a href={dl(file)} target="_blank" rel="noreferrer"><button><Download size={15} /> Télécharger</button></a>}
                <button onClick={() => setFile(null)}>Fermer</button>
              </div>
            </div>
          )}
          {error && <p className="neg">{error}</p>}
          {!data && !error && <MiniLoader label="Ouverture du dossier" />}
          {data?.items.length === 0 && <p className="muted">Dossier vide.</p>}
          {data && data.items.some((x) => x.type === "folder") && (
            <>
              <span className="rdv-group-label">Dossiers</span>
              <div className="liv-folders">
                {data.items.filter((x) => x.type === "folder").map((x) => (
                  <button key={x.id} className="ghost liv-folder" onClick={() => { setFile(null); setPath([...path, { id: x.id, name: x.name, sig: x.sig }]); }}>
                    <span className="liv-cover">
                      {x.thumb ? <img src={x.thumb} alt="" loading="lazy" /> : <Folder size={34} />}
                    </span>
                    <span className="liv-folder-info">
                      <b>{x.name}</b>
                      <small>{x.count !== undefined ? `${x.count} élément${x.count > 1 ? "s" : ""} · ` : ""}{ago(x.updatedAt)}</small>
                    </span>
                  </button>
                ))}
              </div>
            </>
          )}
          {data && data.items.some((x) => x.type !== "folder") && (
            <>
              <span className="rdv-group-label">Fichiers</span>
              <div className="liv-browser">
                {data.items.filter((x) => x.type !== "folder").map((x) => (
                  <button key={x.id} className={`ghost liv-entry ${file?.id === x.id ? "on" : ""}`} onClick={() => x.type === "version_stack" ? (setFile(null), setPath([...path, { id: x.id, name: x.name, sig: x.sig, stack: true }])) : setFile(x)}>
                    <span className="liv-thumb">
                      {x.thumb ? <img src={x.thumb} alt="" loading="lazy" /> : <span className="liv-entry-ic">{icon(x)}</span>}
                      {!x.mediaType.startsWith("image") && x.thumb && <i><Play size={14} fill="#fff" /></i>}
                    </span>
                    <span className="liv-entry-name">{fname(x)}</span>
                    <small className="muted">{ago(x.updatedAt)}</small>
                    {d.comments.some((c) => c.fileId === x.id && !c.resolved) && <b>{d.comments.filter((c) => c.fileId === x.id && !c.resolved).length}</b>}
                  </button>
                ))}
              </div>
            </>
          )}
        </div>

        {((file && d.feedback !== "off") || hasMine) && <aside className="liv-side imsg">
          <h3><MessageCircle size={16} /> Échange{file ? ` · ${fname(file)}` : ""}</h3>
          <div className="imsg-list">
            {feed.length === 0 && <p className="muted small">{vid ? "Mets pause sur un moment précis et écris ton retour, ou envoie un vocal." : "Écris ton retour sur ce fichier, ou envoie un vocal."}</p>}
            {feed.map((x, i) => {
              const prev = feed[i - 1];
              const showTime = !prev || Date.parse(x.at) - Date.parse(prev.at) > 30 * 60_000;
              return (
                <div key={x.id}>
                  {showTime && <div className="imsg-time">{new Date(x.at).toLocaleString("fr-FR", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" })}</div>}
                  <div className={`imsg-row ${x.mine ? "in" : "out"} ${x.resolved ? "done" : ""}`}>
                    {x.mine && <img className="imsg-avatar" src="/icons/icon-192.png" alt="maderino production" />}
                    <div className="imsg-bubble">
                      {(x.time !== null || x.resolved) && <span className="imsg-meta">
                        {x.time !== null && <button type="button" className="imsg-tc" onClick={() => seekTo(x.time!)}>{tc(x.time)}</button>}
                        {x.resolved && <span>✓ corrigé</span>}
                      </span>}
                      {x.audio && <VoicePlayer src={x.audio} />}
                      {x.text && !(x.audio && /^Message vocal$/.test(x.text)) && <p>{x.text}</p>}
                    </div>
                    {!x.mine && <span className="imsg-initial">{((x.author || author || d.client || "?").trim()[0] || "?").toUpperCase()}</span>}
                  </div>
                </div>
              );
            })}
          </div>
          <form className="imsg-form" onSubmit={submit}>
            {!author && <input className="imsg-name" placeholder="Ton prénom" value={author} onChange={(e) => setAuthor(e.target.value)} />}
            {file && vid && d.feedback !== "off" && (
              <button type="button" className={`liv-when ${atTime ? "on" : ""}`} onClick={() => setAtTime(!atTime)} title="Touche pour changer">
                <Clock size={13} /> {atTime ? <>Au moment <b>{tc(now)}</b></> : "Message général"}
              </button>
            )}
            <div className="imsg-bar">
              {voice
                ? <div className="imsg-voice"><VoicePlayer src={voice} /><button type="button" className="ghost" onClick={() => setVoice("")}>✕</button></div>
                : <>
                    <VoiceButton onDone={setVoice} />
                    <textarea rows={1} placeholder={file && vid && atTime && d.feedback !== "off" ? `Ton retour à ${tc(now)}…` : "iMessage"} value={text} onChange={(e) => setText(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); submit(); } }} />
                  </>}
              <button className="imsg-send" disabled={busy || (!text.trim() && !voice)} aria-label="Envoyer"><ArrowUp size={16} /></button>
            </div>
            {sendErr && <p className="neg small">{sendErr}</p>}
          </form>
        </aside>}
      </div>
      <footer className="liv-foot"><a className="logo-link" href="https://maderinoprod.com" target="_blank" rel="noreferrer" aria-label="maderinoprod.com"><Logo /></a><span className="muted small">Merci pour ta confiance · maderino production</span></footer>
    </div>
  );
}
