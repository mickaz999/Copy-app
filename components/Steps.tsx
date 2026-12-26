import { Check } from "lucide-react";

// Étapes d'un parcours : on voit d'un coup d'œil où on en est et ce qu'il reste.
// `at` = numéro de l'étape en cours (0 pour la première) ; at = steps.length quand tout est fait.
export default function Steps({ steps, at }: { steps: string[]; at: number }) {
  return (
    <ol className="steps" aria-label="Étapes">
      {steps.map((s, i) => (
        <li key={s} className={i < at ? "done" : i === at ? "now" : ""} aria-current={i === at ? "step" : undefined}>
          <i />
          <span>{i < at && <Check size={13} strokeWidth={3} aria-label="fait" />}{s}</span>
        </li>
      ))}
    </ol>
  );
}
