import OpenOutside from "@/components/OpenOutside";
import { inAppExit } from "@/lib/inApp";
import type { Metadata } from "next";
import { PUBLIC_URL } from "@/lib/site";

export const metadata: Metadata = { metadataBase: new URL(PUBLIC_URL), title: "Fichiers à télécharger · maderino production", description: "Ton projet est prêt. Lien valable 48 h.", robots: { index: false } };

export default function Layout({ children, params }: { children: React.ReactNode; params: { token: string } }) {
  const exit = inAppExit(`/t/${encodeURIComponent(decodeURIComponent(params.token))}`);
  return exit ? <OpenOutside {...exit}>{children}</OpenOutside> : children;
}
