# Prépa Deal

Site de vente et espace membre du kit de préparation aux entretiens PE / M&A / Transaction Services.

## Fonctionnement

- `public/` : le site (accueil, demande d'accès, connexion, espace membre `/kit/`, administration `/admin.html`).
- `netlify/functions/` : l'API d'accès (connexion, contenu du kit, fichiers Excel filigranés, administration).
- `netlify/lib/core.mjs` : toute la logique ; `kit-data.mjs` et `kit-files.mjs` contiennent le contenu protégé.
- Les acheteurs et leurs appareils sont stockés dans Netlify Blobs (store `prepadeal`).

## Variables d'environnement (Netlify > Site > Environment variables)

| Variable | Rôle |
| --- | --- |
| `SESSION_SECRET` | Longue chaîne aléatoire (40 caractères ou plus). Ne jamais la changer ensuite : tous les codes deviendraient invalides. |
| `ADMIN_KEY` | Mot de passe de la page `/admin.html` (12 caractères minimum). |
| `CONTACT_EMAIL` | Adresse affichée aux acheteurs en cas de problème d'appareils. |

## Tests

```
npm install
npm test                                  # tests de l'API
SESSION_SECRET=... ADMIN_KEY=... npm run dev   # site complet en local sur http://localhost:8888
```
