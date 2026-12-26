# Règles d'interface

## 1. Espacements : la grille Fibonacci

Valeurs autorisées pour `padding`, `margin` et `gap` : **1, 2, 3, 5, 8, 13, 21, 34, 55, 89**.

| Écart | Usage |
| --- | --- |
| 8 | entre petits éléments (boutons, lignes, champs) |
| 13 | à l'intérieur d'un groupe |
| 21 | entre cartes, et marge intérieure des grandes cartes |
| 34 | entre grandes parties de l'écran |

Exception : les marges négatives qui centrent un élément au pixel (points de liaison, bouton lecture).

## 2. Les 9 lois UX

| Loi | Dans l'app |
| --- | --- |
| Jakob | barre du bas sur téléphone, comme les apps connues (`TabBar`) |
| Esthétique-utilisabilité | la grille ci-dessus, partout |
| Hick | un seul bouton orange (`primary`) par écran ; choix actif = `pick-on`, en noir |
| Miller | menu et formulaires en petits groupes (6 au plus) |
| Fitts | 44 px minimum au doigt, sauf calendrier et grilles denses |
| Doherty | réponse visible en moins de 0,4 s (`BusyBar`, `loading.tsx`) |
| Von Restorff | une seule chose mise en avant (« à faire maintenant » sur l'accueil) |
| Gradient d'objectif | étapes visibles (`Steps`) : RDV, dépôt, livraison, devis |
| Pic-fin | écran de fin soigné (`end-card`) : dépôt, transfert, RDV |
