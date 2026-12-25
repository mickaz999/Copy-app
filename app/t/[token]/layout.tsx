import OpenOutside from "@/components/OpenOutside";
import { inAppPhone } from "@/lib/inApp";
import type { Metadata } from "next";
import { PUBLIC_URL } from "@/lib/site";

export const metadata: Metadata = { metadataBase: new URL(PUBLIC_URL), title: "Fichiers à télécharger · maderino production", description: "Ton projet est prêt. Lien valable 48 h.", robots: { index: false } };

export default function Layout({ children }: { children: React.ReactNode }) {
  const phone = inAppPhone();
  return phone ? <OpenOutside phone={phone}>{children}</OpenOutside> : children;
}
