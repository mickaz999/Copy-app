"use client";
import { useEffect, useState } from "react";
import { api } from "@/lib/api";
import DropLinks from "@/components/DropLinks";
import { FrameProject } from "@/components/FramePicker";

// Dépôts de rushs : liens envoyés aux clients et fichiers reçus (page à part des livraisons)
export default function Depots() {
  const [r2, setR2] = useState<boolean | null>(null);
  const [projects, setProjects] = useState<FrameProject[]>([]);
  useEffect(() => {
    api<{ configured: boolean }>("r2").then((x) => setR2(x.configured)).catch(() => setR2(false));
    api<{ projects: FrameProject[] }>("frameio/projects").then((x) => setProjects(x.projects ?? [])).catch(() => {});
  }, []);
  return (
    <div className="content">
      <div className="eyebrow">dépôts</div>
      <h1 className="title">tes <span className="accent">rushs reçus.</span></h1>
      {r2 !== null && <DropLinks projects={projects} r2={r2} />}
    </div>
  );
}
