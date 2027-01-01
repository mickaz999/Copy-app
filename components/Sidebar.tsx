"use client";
import { useVisibleInterval } from "@/lib/useVisibleInterval";
import Link from "next/link";
import { Mail, Send, CloudUpload, Inbox, House, ListChecks, Workflow, Calculator, CalendarClock, Clapperboard, Settings, CalendarDays, ChevronDown, ChevronRight, FileText, LogOut, Menu, Plus, Trash2, Wallet, X, Users, MessagesSquare, Target, Receipt } from "lucide-react";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { api } from "@/lib/api";
import Logo from "@/components/Logo";
import TabBar from "@/components/TabBar";

type Page = { id: string; title: string; icon: string; parentId: string | null };

export default function Sidebar() {
  const [pages, setPages] = useState<Page[]>([]);
  const [open, setOpen] = useState<Record<string, boolean>>({});
  // Menu tiroir sur téléphone, refermé à chaque changement de page
  const [menuOpen, setMenuOpen] = useState(false);
  const path = usePathname();
  const router = useRouter();

  useEffect(() => setMenuOpen(false), [path]);
  // Nombre de notifications non lues (rafraîchi toutes les 60 s et à chaque lecture)
  const [unread, setUnread] = useState(0);
  const getUnread = () => api<{ unread: number }>("inbox").then((r) => setUnread(r.unread)).catch(() => {});
  useVisibleInterval(getUnread, 180_000);
  useEffect(() => {
    window.addEventListener("inbox-changed", getUnread);
    return () => window.removeEventListener("inbox-changed", getUnread);
  }, []);

  // Conversations clients en attente de ma réponse
  const [toAnswer, setToAnswer] = useState(0);
  useVisibleInterval(
    () => api<{ toAnswer: boolean }[]>("messages").then((l) => setToAnswer(l.filter((c) => c.toAnswer).length)).catch(() => {}),
    300_000,
    [path],
  );

  const load = () => api<Page[]>("pages").then(setPages);
  useEffect(() => {
    load();
    window.addEventListener("pages-changed", load);
    return () => window.removeEventListener("pages-changed", load);
  }, []);

  async function add(parentId: string | null) {
    const p = await api<Page>("pages", "POST", { parentId });
    if (parentId) setOpen((o) => ({ ...o, [parentId]: true }));
    await load();
    router.push(`/p/${p.id}`);
  }

  async function remove(id: string) {
    if (!confirm("Supprimer cette page et ses sous-pages ?")) return;
    await api(`pages/${id}`, "DELETE");
    await load();
    if (path === `/p/${id}`) router.push("/planning");
  }

  function tree(parentId: string | null, depth: number): React.ReactNode {
    return pages
      .filter((p) => p.parentId === parentId)
      .map((p) => {
        const hasKids = pages.some((c) => c.parentId === p.id);
        return (
          <div key={p.id}>
            <Link href={`/p/${p.id}`} className={`navitem ${path === `/p/${p.id}` ? "active" : ""}`} style={{ paddingLeft: 8 + depth * 14 }}>
              <span
                className="muted"
                style={{ width: 12, visibility: hasKids ? "visible" : "hidden" }}
                onClick={(e) => { e.preventDefault(); setOpen((o) => ({ ...o, [p.id]: !o[p.id] })); }}
              >
                {open[p.id] ? <ChevronDown size={14} /> : <ChevronRight size={14} />}
              </span>
              <FileText size={16} className="nav-ic" />
              <span style={{ overflow: "hidden", textOverflow: "ellipsis" }}>{p.title || "Sans titre"}</span>
              <span className="actions">
                <button title="Sous-page" onClick={(e) => { e.preventDefault(); add(p.id); }}><Plus size={14} /></button>
                <button title="Supprimer" onClick={(e) => { e.preventDefault(); remove(p.id); }}><Trash2 size={14} /></button>
              </span>
            </Link>
            {open[p.id] && tree(p.id, depth + 1)}
          </div>
        );
      });
  }

  async function logout() {
    await fetch("/api/logout", { method: "POST" });
    window.location.href = "/login";
  }

  return (
    <>
      <header className="topbar">
        <Link href="/"><Logo /></Link>
        <Link href="/notifs" className="top-bell" aria-label={unread ? `Notifications, ${unread} non lue${unread > 1 ? "s" : ""}` : "Notifications"}><Inbox size={21} />{unread > 0 && <span className="burger-badge">{unread > 9 ? "9+" : unread}</span>}</Link>
        <button className="ghost burger" aria-label="Menu" onClick={() => setMenuOpen(!menuOpen)}>{menuOpen ? <X size={24} /> : <Menu size={24} />}{!menuOpen && unread > 0 && <span className="burger-badge">{unread > 9 ? "9+" : unread}</span>}</button>
      </header>
      <TabBar toAnswer={toAnswer} onMenu={() => setMenuOpen(true)} />
      {menuOpen && <div className="scrim" onClick={() => setMenuOpen(false)} />}
    <nav className={`sidebar ${menuOpen ? "open" : ""}`}>
      <Logo />
      {/* Rangé par moment de travail : des petits groupes se lisent plus vite qu'une liste de 16 */}
      <Link href="/" className={`navitem ${path === "/" ? "active" : ""}`}><House size={17} className="nav-ic" /> Accueil</Link>
      <Link href="/notifs" className={`navitem ${path === "/notifs" ? "active" : ""}`}><Inbox size={17} className="nav-ic" /> Notifications{unread > 0 && <span className="nav-badge">{unread > 99 ? "99+" : unread}</span>}</Link>
      <div className="section">Ma journée</div>
      <Link href="/planning?view=today" className="navitem"><ListChecks size={17} className="nav-ic" /> To-do du jour</Link>
      <Link href="/planning" className={`navitem ${path === "/planning" ? "active" : ""}`}><CalendarDays size={17} className="nav-ic" /> Planning</Link>
      <Link href="/rendez-vous" className={`navitem ${path === "/rendez-vous" ? "active" : ""}`}><CalendarClock size={17} className="nav-ic" /> Rendez-vous</Link>
      <div className="section">Clients</div>
      <Link href="/livraisons" className={`navitem ${path === "/livraisons" ? "active" : ""}`}><Clapperboard size={17} className="nav-ic" /> Livraisons</Link>
      <Link href="/messages" className={`navitem ${path === "/messages" ? "active" : ""}`}><MessagesSquare size={17} className="nav-ic" /> Messages{toAnswer > 0 && <span className="nav-badge">{toAnswer}</span>}</Link>
      <Link href="/mails" className={`navitem ${path === "/mails" ? "active" : ""}`}><Mail size={17} className="nav-ic" /> Mails</Link>
      <Link href="/depots" className={`navitem ${path === "/depots" ? "active" : ""}`}><CloudUpload size={17} className="nav-ic" /> Dépôts</Link>
      <Link href="/transferts" className={`navitem ${path === "/transferts" ? "active" : ""}`}><Send size={17} className="nav-ic" /> Maderino Transfert</Link>
      <Link href="/clients" className={`navitem ${path === "/clients" ? "active" : ""}`}><Users size={17} className="nav-ic" /> Clients</Link>
      <Link href="/prospection" className={`navitem ${path === "/prospection" ? "active" : ""}`}><Target size={17} className="nav-ic" /> Prospection</Link>
      <div className="section">Argent</div>
      <Link href="/devis" className={`navitem ${path === "/devis" ? "active" : ""}`}><Calculator size={17} className="nav-ic" /> Devis</Link>
      <Link href="/factures" className={`navitem ${path === "/factures" ? "active" : ""}`}><Receipt size={17} className="nav-ic" /> Factures</Link>
      <Link href="/compta" className={`navitem ${path === "/compta" ? "active" : ""}`}><Wallet size={17} className="nav-ic" /> Compta EI</Link>
      <div className="section">Idées</div>
      <Link href="/inspi" className={`navitem ${path.startsWith("/inspi") ? "active" : ""}`}><Workflow size={17} className="nav-ic" /> Espaces inspi</Link>
      <div className="section">
        Pages
        <button className="ghost" title="Nouvelle page" onClick={() => add(null)}><Plus size={15} /></button>
      </div>
      {tree(null, 0)}
      <div className="side-end">
        <Link href="/reglages" className={`navitem ${path === "/reglages" ? "active" : ""}`}><Settings size={17} className="nav-ic" /> Réglages</Link>
        <div className="navitem muted" onClick={logout}><LogOut size={16} className="nav-ic" /> Déconnexion</div>
      </div>
    </nav>
    </>
  );
}
