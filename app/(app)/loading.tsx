// Affiché tout de suite au changement de page : la forme de l'écran, avant son contenu
export default function Loading() {
  return (
    <div className="content wide" aria-busy="true">
      <div className="skel" style={{ width: 89, height: 13 }} />
      <div className="skel" style={{ width: "55%", height: 55, margin: "13px 0 34px" }} />
      <div className="skel" style={{ height: 89, marginBottom: 21 }} />
      <div className="skel" style={{ height: 233 }} />
    </div>
  );
}
