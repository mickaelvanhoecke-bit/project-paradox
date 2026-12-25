# Candidat de correction — 25 décembre 2026

**Ne pas déployer cette branche sur GitHub Pages avant validation complète.** Le frontend dépend du patch SQL `supabase/patches/atomic-arbitrage.sql`. Ce patch est appliqué et vérifié uniquement dans le projet Supabase de validation, pas en production.

## Correctifs
- Validation arbitragée transactionnelle via RPC invoker et contrôle du Maître du Jeu : verrou sur l'arbitrage, deltas calculés sur la ligne serveur, unicité explicite, référence UUID et rejet des anciens préfixes ambigus. En cas d'échec, la transaction est annulée. Les rejeux sont sans effet supplémentaire.
- Soumission équipe par UUID réutilisable lorsque la réponse est incertaine ; le bouton est protégé contre les envois simultanés.
- Chronomètre : durée restante persistée par session, temps calculé à partir de l'échéance absolue, absence de faux succès réseau.
- PDF : rapport partageable par défaut, rapport interne explicitement confidentiel et confirmé ; impression en flux normal. Le rapport partageable global reste destiné à la promotion, pas à une équipe isolée.
- Brouillons de messagerie préservés pendant les réponses du serveur ; sept équipes désormais proposées.

## Reproduire localement
```sh
npm ci
node --test tests/regressions.cjs
node tests/atomic-arbitrage.cjs
node tests/critical-ui.cjs
```
Le dossier tests/fixtures reconstruit un schéma synthétique et les politiques de sécurité nécessaires, sans données client, ni identifiants réels.

## Résultats
- 14 contrôles de base isolée (PGlite), 10 contrôles DOM simulé, 6 régressions historiques.
- Supabase de validation (Postgres 17) : sept assertions sur les impacts, les rejeux, la durée et les droits Candide ; transaction de données fictives annulée. Aucune promotion de test résiduelle.
- Deux appels PostgreSQL chevauchants sur la base de validation : un seul débit de 1 000 € (budget 99 000 €), un seul feedback. Données fictives jetables nettoyées, zéro résidu vérifié.
- Moteur PDF alternatif : 3 pages, 56/56 observations visibles, aucune note privée dans le débrief partageable.
- Production : aucune migration ni publication.

## Recette à terminer
Vrai navigateur Safari/iOS et Chrome, phase 4 jusqu'au PDF réel et WebSocket/charge 35 utilisateurs. Revoir la pagination du journal ; contrôler la pagination des messages dans un navigateur réel. Avant publication, sauvegarde du schéma et des données, contrôle de l'absence de session active, migration serveur puis déploiement frontend coordonné et test de fumée ; plan de retour arrière.

## Complément : historique messagerie (25 décembre)
- Pagination à curseur composé horodatage/UUID, limitée à l'équipe active. Chargement explicite des messages précédents, fusion sans doublon avec les nouvelles notifications, position de défilement préservée, cache vidé lors d'un accès révoqué ou d'une erreur.
- 7 contrôles DOM supplémentaires, dont 250 messages et horodatages identiques, actualisation, retrait d'accès, changement de fil. PostgreSQL de validation : transaction fictive annulée, 250 messages récupérés en 3 pages et aucun doublon ni ligne de l'autre équipe. Ce test SQL vérifie la sémantique du curseur ; recette HTTP et navigateurs à compléter.
- Les documents pédagogiques de référence restent hors du dépôt public. L'application doit permettre des tailles de promotion configurables, sans hypothèse sur le nombre d'équipes.
