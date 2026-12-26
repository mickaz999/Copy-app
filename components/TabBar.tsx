"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { CalendarDays, Clapperboard, House, Menu, MessagesSquare } from "lucide-react";

const TABS = [
  { href: "/", label: "Accueil", icon: House },
  { href: "/planning", label: "Planning", icon: CalendarDays },
  { href: "/livraisons", label: "Livraisons", icon: Clapperboard },
  { href: "/messages", label: "Messages", icon: MessagesSquare },
];

// Téléphone : les 4 écrans les plus utilisés sous le pouce, le reste dans le menu
export default function TabBar({ toAnswer, onMenu }: { toAnswer: number; onMenu: () => void }) {
  const path = usePathname();
  // Les toiles inspi prennent tout l'écran
  if (path.startsWith("/inspi/")) return null;
  return (
    <nav className="tabbar" aria-label="Navigation principale">
      {TABS.map(({ href, label, icon: Icon }) => (
        <Link key={href} href={href} className={path === href ? "on" : ""} aria-current={path === href ? "page" : undefined}>
          <span className="tabbar-ic"><Icon size={21} />{href === "/messages" && toAnswer > 0 && <em>{toAnswer > 9 ? "9+" : toAnswer}</em>}</span>
          {label}
        </Link>
      ))}
      <button type="button" className="ghost" onClick={onMenu}><span className="tabbar-ic"><Menu size={21} /></span>Menu</button>
    </nav>
  );
}
