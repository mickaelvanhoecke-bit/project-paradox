# Vigie Paradox – moteur configurable (candidat, non publié)

## Objectif
Le même classificateur statistique local francophone de Vigie (120 exemples pédagogiques synthétiques, huit thèmes, questions préécrites) est désormais réutilisable dans chaque scénario générique. Il ne génère pas de réponses, ne note pas, ne valide aucune décision et ne télécharge aucun modèle. Aucun appel réseau, compte IA, abonnement, envoi de données, ou dépense supplémentaire.

- Pendant le jeu, l'équipe déclenche explicitement une réflexion sur son texte de décision. Vigie sélectionne des questions par classification, complète par des pistes adaptées aux **indicateurs effectivement configurés** et à leurs statuts confirmés (pas de seuil privé), aux objectifs/contraintes publiés et aux événements déjà révélés de la phase. Les champs et jauges historiques fixes ne sont pas utilisés. Thème non reconnu : affiche clairement le repli sur questions de réflexion.
- Au débrief, le Maître du Jeu dispose d’un bilan pédagogique actualisé, par équipe, avec comptages des décisions enregistrées par phase et statut, état courant des indicateurs, thèmes détectés et questions à approfondir. Vigie ne déduit pas de lien causal entre décisions et valeurs. Les décisions brutes, notes internes, retours GM, effets bruts, seuils et objectifs non publiés ne sont pas reproduits.
- Ce bilan toutes équipes est destiné au **Maître du Jeu**. Son bouton d'impression ouvre le dialogue d'impression du navigateur (imprimer ou enregistrer en PDF si proposé), à partir de `#pdf-print-area` existant. Le contenu imprimable est effacé après impression et changement de contexte. Le bilan ne constitue pas un document à transmettre indistinctement aux étudiants.

## Intégration
Charger `js/vigie-generic.js` après `js/vigie-local.js` dans le HTML. Le moteur générique appelle le module après confirmation de son `pp_generic_snapshot`, avec son contexte d'autorisation d'origine `{view,role,route,session,team}` et les lignes du snapshot. En contexte équipe, lire le champ de décision existant au lieu de créer un second formulaire :

```js
const vigie = PP.genericVigie?.mountCoach(root, {
  snapshot: data, context: ctx, readDecision: () => decisionTextarea.value
});
decisionTextarea.addEventListener('input', () => vigie?.clear());
```

Le module ne soumet ni ne modifie le champ, n'effectue aucun appel Supabase et ne change aucun état de jeu. `mountCoach` accepte aussi `readJustification` facultatif si deux champs sont présents. Sans callback, une zone de réflexion autonome non envoyée peut être utilisée (le rendu hôte la recrée lorsque le snapshot change).

Le moteur GM peut afficher le bilan, notamment lorsque la partie est terminée :

```js
PP.genericVigie?.mountDebrief(root, {
  snapshot: data, context: ctx, teams: PP.state.teams, decisions: data.decisions || []
});
```

Les décisions attendues comportent `id, session_id, team_id, phase_index, decision_text, status, submitted_at` ; les autres champs sont ignorés (y compris `feedback`, `effects`, `event_id`). Les statuts admis sont `pending/accepted/rejected`; le bilan déduplique les identifiants, refuse les lignes d’une autre session, équipe hors roster ou phase future. La classification textuelle est bornée à 100 décisions récentes par équipe, avec comptage total non tronqué et limite explicite. Le bilan peut aussi être créé seul via `buildDebrief` pour une autre surface de rendu GM, sans reproduction de données privées.

Appeler `PP.genericVigie?.reset()` à l'effacement du moteur. Les clics vérifient encore compte, rôle, session, équipe, route et présence du panneau dans le DOM ; il faut néanmoins conserver les RLS/RPC côté serveur comme seule barrière d’autorisation des données. Le module ne doit être monté qu'avec le **snapshot confirmé et filtré**, jamais le scénario privé ou des valeurs non vérifiées.

## Recette
`node tests/vigie-generic.cjs` (8 groupes, JSDOM de l'index réel).
- Deux cas synthétiques aux phases/indicateurs/unités distincts et coaching basé sur le statut réellement fourni.
- Classification, repli sur questions générales, contrôle d'entrée vide, invalidation de résultat à la modification.
- Aucune requête, mutation du texte/état/snapshot, note/validation, fuite de seuils, futures cartes, données d'autres équipes ou sessions.
- Autorisation équipe stricte; refus Candide, compte inactif, déconnexion, rôle ou route périmés.
- Bilan GM, dédupliqué, comptages transparents, 100 classifications récentes ; pas de données brutes confidentielles.
- Injection HTML testée dans texte de décision et titre d'indicateur.
- Déclenchement du dialogue d'impression simulé, isolation du print area et nettoyage après impression.
- Aucune écriture distante et aucun déploiement. Restent la recette navigateur réelle avec impression PDF, multi-appareils et base de validation distante. Le test JSDOM ne prouve pas une impression PDF physique ni la compatibilité Safari/iPhone.
