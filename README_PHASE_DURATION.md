# Durée indicative par phase

Chaque phase du Studio accepte une durée facultative de 1 à 1 440 minutes entières. La ligne PDF explicitement libellée « Durée : 30 minutes » est préremplie, mais soumise à relecture ; si la durée est contradictoire, sans unité ou exprimée dans une autre unité, elle n'est pas inventée. La valeur peut être modifiée ou effacée au formulaire. Aucun JSON à éditer à la main.

Après approbation et enregistrement de la version privée, la durée qualifiée d'indicative apparaît dans la projection approuvée destinée aux participants, sans exposition des événements futurs, notes ou seuils. Elle préremplit le chronomètre du Maître du Jeu sur la phase actuelle. Le bouton « Durée prévue » restaure le préréglage. L'animateur peut toujours choisir une autre durée, démarrer, mettre en pause ou reprendre : aucune phase ou minuterie ne démarre automatiquement. Les anciennes versions sans ce champ conservent leur structure et leur comportement.

## Migration additive

Appliquer `supabase/patches/scenario-phase-duration.sql` après `scenario-versions.sql` (et avant publication de ce client). Remplace uniquement deux fonctions IMMUTABLE/SECURITY INVOKER, sans table ni données modifiées, et conserve leurs grants et leur search_path. Le serveur refuse chaînes, objets, nombres non entiers ou hors plage ; l'absence/null conserve l'ancien format. La projection calculée doit correspondre exactement à celle validée par le Maître du Jeu.

En recette, migration `validation_scenario_phase_duration_20261226` appliquée à la seule base de validation après comparaison exacte des définitions et autorisations. Empreintes et comptes des tables versions, projections, sessions, generic_runtime identiques avant/après. Tests SQL distants à lecture seule : 30 correct, zéro/1 441/décimal/chaîne rejetés, la projection exclut les descriptions privées et préserve l'ancien format. Deux alertes de sécurité préexistantes, aucune nouvelle. Aucun changement de production. Une restauration des deux anciennes définitions n'est pertinente qu'avant l'introduction d'une version utilisant ce champ ; après cela conserver la migration additive afin de respecter les versions immuables.

## Recette

- `node --test tests/scenario-phase-duration.test.mjs` : analyse PDF, formulaire, relecture, anciennes versions, SQL PGlite, rôles, projection et non déclenchement.
- `node tests/generic-timer-ui.cjs` : durée prévue, override, récupération de la durée, passage de phase et comportement historique.
- `npm test` : suite complète des contrôles.
- `tests/event-card-browser-smoke.py` et `tests/generic-browser-smoke.py` : entrée réelle hors ligne, import PDF/JSON et chrono, tests responsive.
