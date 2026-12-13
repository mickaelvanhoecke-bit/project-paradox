# Project Paradox — Architecture Modulaire (v4)

## Structure du dossier
- `index.html` : Portail unifié (Connexion + Console GM + Interface Équipe)
- `css/style.css` : Design Apple Liquid Glass (Mode clair par défaut + Mode sombre + Impression PDF)
- `js/config.js` : Configuration Supabase & règles de calcul partagées
- `js/studio.js` : Studio de paramétrage (Sessions, Bibliothèque de cartes crises, Gestion des équipes)
- `js/gm.js` : Console Maître du Jeu (Pilotage, Paradoxes, Boîte de réception arbitrages, IA, Audit)
- `js/equipe.js` : Interface Équipe (Jauges, Feuille de route interactive, Arbitrages, Retours GM)
- `js/app.js` : Authentification persistante & routage automatique selon le rôle (`gm` ou `team`)

## Mise en ligne gratuite en 30 secondes (Netlify Drop)
1. Rendez-vous sur https://app.netlify.com/drop (créez un compte gratuit si besoin).
2. Glissez-déposez simplement le dossier décompressé `project-paradox` dans la fenêtre.
3. Votre application est immédiatement accessible en HTTPS (`https://...netlify.app`) avec prise en charge native du Trousseau iCloud / Touch ID sur Mac, iPad et iPhone.
