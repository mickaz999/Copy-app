"use client";
import { Download, Share2, X } from "lucide-react";

export type Pdf = { file: File; url: string };

// Sur mobile (surtout l'app installée sur l'écran d'accueil), un PDF ouvert dans un onglet est souvent impossible à
// récupérer. On charge le fichier d'abord, puis l'utilisateur le partage (WhatsApp, Mail, Fichiers…) ou l'enregistre
// d'un tap : le partage doit partir d'un vrai clic, d'où ce panneau en deux temps.
export const canShareFiles = () =>
  typeof navigator !== "undefined" && !!navigator.canShare && navigator.canShare({ files: [new File([""], "x.pdf", { type: "application/pdf" })] });

export async function loadPdf(src: string, name: string): Promise<Pdf> {
  const res = await fetch(src);
  if (!res.ok) throw new Error("PDF introuvable.");
  // Le nom vient du serveur (« Facture F-2026-012.pdf »), sinon celui proposé
  const fromServer = res.headers.get("Content-Disposition")?.match(/filename="([^"]+)"/)?.[1];
  const n = fromServer ? decodeURIComponent(fromServer) : name;
  const blob = await res.blob();
  // Un devis signé peut être une photo : on garde son vrai type et son extension
  const type = blob.type || "application/pdf";
  const file = new File([blob], /\.\w+$/.test(n) ? n : `${n}.pdf`, { type });
  return { file, url: URL.createObjectURL(file) };
}

export function PdfSheet({ pdf, onClose }: { pdf: Pdf; onClose: () => void }) {
  const close = () => { URL.revokeObjectURL(pdf.url); onClose(); };
  return (
    <div className="overlay" onClick={close}>
      <div className="modal" style={{ maxWidth: 380 }} onClick={(e) => e.stopPropagation()}>
        <div className="row" style={{ justifyContent: "space-between" }}><b>{pdf.file.name}</b><button className="ghost small" onClick={close}><X size={16} /></button></div>
        <div className="row modal-actions" style={{ flexWrap: "wrap" }}>
          {canShareFiles() && <button className="primary" onClick={() => navigator.share({ files: [pdf.file] }).catch(() => {})}><Share2 size={16} /> Envoyer / Enregistrer</button>}
          <a className="ghost gbutton" href={pdf.url} download={pdf.file.name}><Download size={16} /> Télécharger</a>
          <a className="ghost gbutton" href={pdf.url} target="_blank" rel="noreferrer">Ouvrir</a>
        </div>
      </div>
    </div>
  );
}
