import Sidebar from "@/components/Sidebar";
import BusyBar from "@/components/BusyBar";

export default function AppLayout({ children }: { children: React.ReactNode }) {
  return (
    <div className="shell">
      <BusyBar />
      <Sidebar />
      <main className="main">{children}</main>
    </div>
  );
}
