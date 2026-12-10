# Suivi d'optimiseurs solaires (données Tigo Energy Intelligence)

> **À lire d'abord : l'API demande un abonnement payant.** Tigo Energy n'ouvre
> son API qu'aux comptes avec un abonnement **EI Premium** (environ 20 $ US par
> an et par site jusqu'à 35 modules, avec un essai d'un mois, voir les
> [tarifs EI](https://www.tigoenergy.com/ei/pricing)). Avec l'offre gratuite EI
> Basic, rien ne pourra probablement être lu : le cloud devrait refuser l'accès
> (sans doute HTTP 403, non vérifié avec un vrai compte) et le statut le dit.

> **Vos données sortent du service Tigo.** Cette intégration transmet les
> données de vos systèmes (Service Data) hors du service Tigo, vers votre
> Gladys. Tigo Energy, Inc. n'est pas responsable de leur confidentialité, de
> leur sécurité ni de leur intégrité une fois hors de son service (conditions de
> l'API Tigo, section 4.1).

Tigo, Tigo Energy, Energy Intelligence et le logo Tigo sont des marques de Tigo
Energy, Inc. Cette intégration est non officielle, sans lien avec Tigo Energy,
Inc. ni approuvée par elle ; les marques ne servent ici qu'à dire d'où viennent
les données.

Elle lit les systèmes solaires de votre compte Tigo Energy Intelligence (EI) par
l'**API REST officielle v3** (`api2.tigoenergy.com`), **en lecture seule** : elle
ne modifie jamais rien sur votre installation. Elle a été écrite d'après la
documentation officielle de l'API (le PDF « Tigo REST API V3 » que Tigo publie
sur son centre d'aide) et vérifiée contre un faux serveur construit d'après
elle : **jamais testée avec un vrai appareil** ni un vrai compte pour
l'instant. Les retours sont bienvenus.

## Ce que vous obtenez

Un appareil par système du compte (10 au plus), nommé « Tigo – <nom du
système> » (le préfixe dit d'où viennent les données de vos tableaux de bord) :

| Fonction                    | Source (API)          | Remarques                                                                                                  |
| --------------------------- | --------------------- | ---------------------------------------------------------------------------------------------------------- |
| Puissance solaire (W)       | `last_power_dc`       | puissance DC de la dernière mise à jour                                                                    |
| Production solaire (index)  | `lifetime_energy_dc`  | total depuis la mise en service, en kWh, pour le tableau de l'énergie ; vérifié avant que Gladys le compte |
| Production solaire (30 min) | calculée par Gladys   | à partir de l'index                                                                                        |
| Production du jour (kWh)    | `daily_energy_dc`     | une valeur simple, comptée par personne                                                                    |
| Alertes récentes            | `recent_alerts_count` | non documenté par Tigo : seulement si la liste des systèmes le donne (toutes les 15 min)                   |
| État du système             | `status`              | non documenté par Tigo : seulement si la liste le donne (« Active »…)                                      |

Ces deux derniers champs sont lus par des clients de la communauté mais absents
de la documentation officielle : les fonctions n'apparaissent qu'une fois que le
cloud les envoie, et peuvent ne jamais apparaître.

- Une valeur n'est publiée que si son heure de mise à jour (`updated_on`) est
  nouvelle et date de moins de 2 heures selon l'horloge du serveur Tigo. La
  nuit, ou passerelle hors ligne, rien de neuf n'arrive : les dernières valeurs
  restent et le statut dit l'âge des données. Une valeur inconnue n'est jamais
  publiée comme 0.
- L'**index de production** ne baisse pas et ne saute pas de lui-même : une baisse, ou une
  hausse plus rapide que la « Puissance maximale d'un système », est retenue (la
  dernière bonne valeur est renvoyée) et affichée dans le statut, jusqu'à ce que
  vous cliquiez sur **Accepter les index retenus**. Une valeur de 0 n'est jamais
  publiée.

## Configuration

1. **Identifiant (e-mail)** et **Mot de passe** de votre compte Tigo EI. Le mot
   de passe est gardé par Gladys dans sa base, jamais réaffiché, et envoyé
   seulement à Tigo Energy à la connexion. Le jeton de session qu'elle donne est
   gardé en mémoire seulement, dans aucun fichier. Aucun des deux n'entre dans
   les journaux.
2. **Intervalle de relecture** : 5 minutes par défaut (1 minute au moins).
   Chaque lecture demande un résumé par système, à 2 secondes d'écart ; la
   liste des systèmes est lue toutes les 15 minutes. L'intervalle appliqué
   n'est jamais inférieur à 30 secondes par système (3 systèmes : 90 s au
   moins ; 10 systèmes : 5 minutes), pour que le budget du jour tienne toute la
   journée. Le cloud Tigo met ses données à jour toutes les quelques minutes.
3. **Puissance maximale d'un système** (kW) : la marge de la vérification de
   l'index.
4. Enregistrez, puis ajoutez les appareils depuis l'onglet **Découverte**.

## Limites et sécurité

- Les conditions de l'API Tigo plafonnent les appels à 100 par minute et par
  compte : cette intégration en envoie quelques-uns par lecture, environ 3 000
  par jour au plus quels que soient les réglages, et jamais plus de 4 000
  (atteint par un défaut, elle attend le jour UTC suivant). Une réponse
  « ralentissez » (HTTP 429) met tout en pause pour la durée demandée (15
  minutes sans durée, 6 heures au plus), une erreur du serveur (5xx) de 5 à 60
  minutes ; ces pauses tiennent après un redémarrage.
- Un identifiant ou un mot de passe refusé (HTTP 401 à la connexion) arrête
  toute requête jusqu'à ce que vous en saisissiez d'autres, ou que vous
  cliquiez sur **Tester la connexion** pour les essayer une fois. Une session
  refusée (401 juste après une connexion) ou un accès refusé (403) n'est jamais
  pris pour un mauvais mot de passe : nouvel essai après une attente qui double
  à chaque fois (10, 20, 40 minutes avec l'intervalle par défaut) jusqu'à une
  heure : au plus tard toutes les heures.
- Un système illisible (y compris un 401 sur son seul résumé) attend de son
  côté, jusqu'à une heure entre deux essais ; les autres continuent.

## Données et conditions

- Données : Tigo Energy. Le statut de l'intégration et le préfixe « Tigo – »
  des appareils le disent.
- **Vos données sont transmises hors du service Tigo** (vers votre Gladys) :
  Tigo Energy, Inc. n'est pas responsable de leur confidentialité, de leur
  sécurité ni de leur intégrité une fois hors de son service (conditions de
  l'API Tigo, section 4.1). Cette intégration ne les transmet à personne
  d'autre : elles ne circulent qu'entre votre Gladys et Tigo Energy.
- Vous utilisez l'API avec votre propre compte : en l'utilisant, vous acceptez
  les [conditions de l'API Tigo](https://www.tigoenergy.com/api-terms-and-conditions).
- L'API « v4 » plus récente qu'utilisent certains clients de la communauté est
  celle de l'application mobile Tigo : elle n'est pas utilisée ici.
