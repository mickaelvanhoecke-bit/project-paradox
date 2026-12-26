# Studio — import indépendant des cartes événement

Le Maître du Jeu prépare d'abord un scénario (PDF texte ou version privée enregistrée), puis utilise « Importer des cartes événement ». Jusqu'à huit PDF texte, 30 Mo par fichier et 60 Mo au total, sont analysés localement. Un PDF scanné sans texte est signalé, sans import silencieux ni OCR distant.

- Les cartes numérotées et les documents paginés « CARTE 01 / 12 » sont découpés. Une carte sans séparateur identifiable reste un seul brouillon à vérifier, et le texte intégral reste consultable localement.
- Corriger titre et texte visible des équipes, sélectionner les cartes, attribuer une phase (par carte ou en lot). Un repère d'activation historique « PARADOXE 4 » n'est jamais assimilé automatiquement à une phase. Aucun ajout sans phase existante et relecture explicite.
- Les consignes clairement privées et les anciens protocoles Excel sont isolés dans l'aperçu. Le formateur adapte les références Excel présentes dans le reste du texte ; aucun effet numérique n'est inventé ou appliqué. Le PDF source et les notes isolées ne sont pas sauvegardés dans la simulation. Les sources restent chez leur propriétaire.
- Le brouillon existant n'est modifié qu'après ajout explicite, l'approbation précédente est invalidée si le contenu change. Les doublons identiques titre/description/phase sont ignorés, les identifiants sont uniques, les choix et textes sont modifiables. La projection publique reste sans cartes futures ni notes, et seul le moteur générique existant révèle les événements en entrant dans la phase choisie.
- Aucun nouveau schéma, composant payant ou accès réseau nécessaire. Annulation, changement de rôle et erreurs d'extraction empêchent les résultats tardifs. Un PDF texte et le scénario sont toujours nécessaires pour un import automatisé ; aucune reconstruction à partir d'une image seule.

## Recette (26 décembre 2026)

- `node --test tests/event-card-import.test.mjs` : huit groupes de tests, y compris import réel de PDF synthétiques, références internes à une carte, phases ambiguës, sélection en lot, déduplication, confidentialité, annulation et changement de rôle.
- `npm test` : suite complète réussie, y compris PGlite, notifications, arbitrages et deux parcours locaux de 35 alternants simulés.
- `tests/event-card-browser-smoke.py` : vrai Chromium hors ligne, portabilité de 320 à 1366 px, scénario et deux PDF supplémentaires, aperçu de trois cartes, attribution explicite, export JSON, changement de rôle et aucune erreur JS.
- Source pédagogique originale de décembre 2026 testée uniquement dans l'environnement local autorisé : 12 cartes sur 12 identifiées, 12 protocoles isolés, aucune phase déduite d'un repère « PARADOXE 4 ». En base PGlite éphémère, affectation volontaire à la quatrième phase d'un scénario fictif : aucune carte révélée phases 1–3, douze révélées phase 4. Aucun fichier pédagogique réel, texte source ou donnée confidentielle n'est inclus dans ce dépôt ni envoyé à une base distante.

La production n'est pas modifiée. Les tests physiques du portail de recette restent à effectuer avant publication officielle.
