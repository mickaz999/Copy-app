import OpenOutside from "@/components/OpenOutside";
import { inAppExit } from "@/lib/inApp";
import DeadLink from "@/components/DeadLink";
import { isLegacy } from "@/lib/site";
import type { Metadata } from "next";
import { db } from "@/lib/db";
import { PUBLIC_URL, tokenOf } from "@/lib/site";

export async function generateMetadata({ params }: { params: { token: string } }): Promise<Metadata> {
  const l = await db.dropLink.findUnique({ where: { token: tokenOf(params.token) } }).catch(() => null);
  const title = l ? `Dépôt de rushs · ${l.title}` : "Dépôt de rushs · maderino production";
  const description = "Dépose tes fichiers ici, ils m'arrivent directement. Aucun compte à créer.";
  return { metadataBase: new URL(PUBLIC_URL), title, description, openGraph: { title, description, type: "website", siteName: "maderino production" }, twitter: { card: "summary_large_image", title, description } };
}

export default function Layout({ children, params }: { children: React.ReactNode; params: { token: string } }) {
  if (isLegacy(params.token, 16)) return <DeadLink />;
  const exit = inAppExit(`/d/${encodeURIComponent(decodeURIComponent(params.token))}`);
  return exit ? <OpenOutside {...exit}>{children}</OpenOutside> : children;
}
