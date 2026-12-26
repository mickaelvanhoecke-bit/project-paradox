# Recette du moteur générique : arbitrages et chronomètre (26 décembre, candidat non publié)

## Usage et limites

- Le Maître du Jeu prépare et lance un scénario depuis le Studio privé. Chaque équipe saisit sa décision et sa justification, en sélectionnant éventuellement une carte révélée dans la phase actuelle. Vigie peut examiner le raisonnement **localement**, sans noter ou modifier la partie.
- Le Maître du Jeu accepte ou refuse. L'acceptation permet de saisir des écarts signés (et non une nouvelle valeur absolue), sur n'importe quel indicateur du scénario de l'équipe. Le serveur calcule toutes les valeurs et seuils atomiquement, confirme la révision, enregistre le retour et les effets. Un refus ne modifie aucun indicateur. Un arbitrage en attente empêche la sortie de phase : aucun arbitrage n'est accepté automatiquement. Les effets ne sont pas encore des règles préparamétrées dans le Studio, et les événements ne sont pas encore ciblés par équipe.
- Le chronomètre est réglable par le GM de 1 à 1 440 minutes. Pause et reprise utilisent la date serveur et les secondes restantes persistées. La phase suivante ou la clôture remet à zéro le chronomètre. L'affichage est un compte à rebours **indicatif** calculé côté client à partir de la date serveur ; pas de verrouillage automatique des décisions ni de transition à l'expiration. Durées préconfigurées, droits et décalage d'horloge réel restent à tester.
- Les équipes ne voient que leur propre journal ; les Candides actifs consultent sans modifier, les GM arbitrent. Les actions portent un UUID idempotent et les validations/commandes une révision attendue. La soumission derive l'équipe du compte partagé authentifié, pas d'un identifiant proposé par le client. Les décisions restent sous RLS et ne sont pas publiées directement dans Realtime. Les notifications contiennent des codes fixes, pas de texte privé. Les drafts de saisie sont conservés pendant relecture/retry et purgés au changement de compte/promotion/équipe.
- Débrief GM à l'issue de la simulation : graphiquement imprimable/PDF, toutes les équipes de la promotion, états de jauges et questions Vigie. Ni note automatique, causalité inventée, texte brut de décision, feedback privé ou seuil secret. IA non générative : aucun compte externe, téléchargement de modèles ou coût.

## Ordre des migrations (base de validation isolée exclusivement)
Vérifier snapshot/sauvegarde, versions PostgreSQL, fonctions d'autorisation et compatibilité, puis appliquer uniquement les migrations manquantes : 
1. atomic-arbitrage.sql
2. scenario-versions.sql
3. persistent-notifications.sql
4. generic-engine.sql
5. generic-decisions.sql
6. generic-timer.sql
7. generic-notifications.sql
8. generic-decision-notifications.sql

Toutes transactionnelles. Les tables nouvelles ont RLS et grants SELECT seulement ; RPC de mutation authentifiées avec contrôle du rôle/droits, noms qualifiés et search_path vide. Les snapshots sont SECURITY INVOKER. Vérifier les advisors de sécurité et performances du serveur avant toute migration réelle. Flags GENERIC_REALTIME et PERSISTENT_NOTIFICATIONS maintenus false tant que les migrations et tests distants isolés n'ont pas été confirmés. Ne jamais tester avec une promotion réelle. En rollback, revenir au frontend précédent et désactiver flags, préserver tables, journaux et données ; ne supprimer aucune ligne. Ne retirer des fonctions/tables qu'en base de test vide et sauvegardée après avoir inspecté les dépendances. Les protections legacy doivent rester en place.

## Vérifications locales
- 5 groupes SQL décisions, 4 DOM décisions, 4 SQL timer, 3 DOM timer, 8 Vigie, 8 SQL notifications et 7 DOM notifications ; plus 2 parcours intégrés séquentiels (35 alternants simulés / 11 ou 7 comptes partagés / 4 phases, 140 décisions + arbitrages chacun). Tous exécutés sur PGlite isolé et JSDOM avec contrôle d'accès, replays, erreurs et confidentialité.
- Chromium réel 131 hors-ligne : l'index et les scripts de l'application, avec Supabase simulé, vérifient le formulaire de décision, l'analyse Vigie, le chrono, l'arbitrage et le PDF A4 réel. Largeurs 320/390/768/1024/1366 px sans dépassement horizontal ni erreur JS. PDF synthétique, sans feedback ou décision brute. Ce test n'est ni un test réseau Supabase ni un test des appareils physiques.
- Le test navigateur nécessite Python, Playwright et un Chromium installé localement ; `CHROMIUM_EXECUTABLE=/chemin/chromium python tests/generic-browser-smoke.py`. Aucun lien ou requête ne doit atteindre une base hébergée ; HTTP externes sont interceptés. Les autres suites : `npm test`.
