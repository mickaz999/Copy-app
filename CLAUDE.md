# Maderino App — où tout se passe

- **Le seul vrai code est ce repo** : `github.com/mickaz999/Copy-app`, branche **`main`**. C'est elle que Netlify déploie.
- Toujours partir de `origin/main` à jour (`git fetch` puis une branche depuis `origin/main`) : les vieilles branches locales sont en retard et leur schéma Prisma ne correspond plus à la base.
- La base (`DATABASE_URL`, Neon) est **la prod**. Ne jamais lancer `prisma db push` à la main, encore moins avec `--accept-data-loss` : le build Netlify (`npm run build`) applique le schéma de `main` tout seul.
- Ajout de champ = colonne avec `@default(...)` dans `prisma/schema.prisma`, appliquée au prochain déploiement.
