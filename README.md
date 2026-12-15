document-explorer 🗂️
====================

Widget Staffbase **« Explorateur de documents »** : affiche, dans une Page ou une News, une arborescence de dossiers et de fichiers construite à partir des collections du File Manager. Les lecteurs naviguent dans l'arbre des dossiers, ouvrent ou téléchargent les fichiers et cherchent par nom ; les personnes qui ont accès à Studio > Fichiers peuvent aussi y créer des dossiers et gérer les fichiers, sans quitter la page.

Le widget interroge la plateforme avec la session de la personne qui lit la page : **aucun jeton d'API n'est embarqué**, et chaque lecteur ne voit que ce que la plateforme l'autorise à consulter.

Installation
------------

1. Dans Staffbase Studio, installez un widget personnalisé avec l'URL :

   ```
   https://dragboon.github.io/staffbase-widget-arbo/staffbase.document-explorer.js
   ```

2. Ouvrez une Page ou une News dans l'éditeur, insérez le bloc **Explorateur de documents**, sélectionnez-le, cliquez sur **Modifier**, réglez les champs ci-dessous, puis publiez.

La fonctionnalité Collections doit être activée sur la plateforme.

Un dossier = une collection
---------------------------

Staffbase n'a pas de dossiers : le widget en dessine à partir des noms de collections. **Une collection est un dossier si son nom commence par « / » et porte son chemin complet.**

| Nom de la collection | Résultat |
|---|---|
| `/RH` | Dossier « RH » à la racine. |
| `/RH/Contrats` | Dossier « Contrats » dans « RH ». |
| `Logos` | Pas un dossier : n'apparaît jamais dans l'explorateur. |

Les collections existantes n'entrent donc pas dans l'arbre tant qu'on ne les y met pas. Pour transformer une collection en dossier : dans Studio > Fichiers, la renommer avec un « / » en tête (« Contrats » devient « /RH/Contrats »). Le nom, chemin compris, est limité à 200 caractères.

Chemins : les espaces autour des segments sont ignorés (« /RH / Contrats » = « /RH/Contrats ») et la casse compte. Si plusieurs collections portent le même chemin, la première trouvée est le dossier ; l'aperçu de l'éditeur signale les autres.

Configuration
-------------

| Champ | Effet |
|---|---|
| Dossier racine | Chemin du premier dossier affiché, par ex. `/RH/Contrats`. Vide : tous les dossiers visibles. |
| Titre | Vide : nom du dossier racine. « - » : aucun titre. |
| Tri des fichiers | Par nom (défaut) ou les plus récents d'abord. |
| Afficher la taille et la date | Ajoute la taille et la date sous le nom de chaque fichier. |
| Permettre la gestion | Actif par défaut. Décoché : le bloc est en lecture seule, même pour les personnes qui ont accès à Studio > Fichiers. |

Les textes vus par les lecteurs sont en français, ou en anglais si la langue de la page commence par `en`. Couleurs et typographie suivent le thème de la plateforme.

Lecture
-------

Tout lecteur voit, parmi les dossiers que la plateforme l'autorise à consulter : à gauche l'arbre des dossiers, à droite le dossier ouvert (fil d'Ariane, recherche, sous-dossiers puis fichiers). L'arbre se déplie avec le chevron ou au clavier : flèches pour se déplacer, Début et Fin pour aller au premier et au dernier dossier, Entrée ou Espace pour ouvrir. Un clic sur un fichier l'ouvre, le bouton à droite le télécharge. La recherche par nom porte sur le dossier courant et ses sous-dossiers (jusqu'à 30 dossiers parcourus).

Quand le bloc fait moins de 600 px de large (application mobile, colonne étroite), l'arbre se replie derrière un bouton qui indique le chemin du dossier ouvert ; choisir un dossier referme le volet.

Si un lecteur voit « /RH/Contrats » mais pas « /RH », « RH » s'affiche et s'ouvre, sans fichiers.

Gestion
-------

Quand « Permettre la gestion » est actif, les personnes qui ont accès à Studio > Fichiers voient en plus, sur les dossiers qu'elles gèrent :

- **Dossiers** : une barre d'outils au-dessus de la liste agit sur le dossier ouvert. Dans un dossier : « Déposer des fichiers » (plusieurs à la fois, ou par glisser-déposer n'importe où sur le dossier ouvert), « Nouveau sous-dossier » et le menu « Dossier » (renommer, déplacer, gérer les droits, supprimer un dossier vide). Un **clic droit** sur un dossier, dans l'arbre ou dans la liste, offre les mêmes commandes sans l'ouvrir, sauf le dépôt (au clavier : touche Menu ou Maj+F10). Le dossier racine de l'explorateur ne se renomme, ne se déplace et ne se supprime pas (c'est le réglage « Dossier racine » du bloc).
- **Fichiers** : menu « ⋯ » de chaque ligne : déplacer, copier vers un autre dossier, retirer du dossier, nouvelle version avec une note, historique des versions, supprimer de la plateforme (la fenêtre liste d'abord les pages qui utilisent le fichier).

Toute action destructrice demande une confirmation. **Gérer un dossier**, comme dans Studio : avoir le droit d'administration (`ACCESS_ADMIN_SETTINGS`), ou figurer dans sa liste « Gérer », directement, par un de ses groupes ou par « Tous les utilisateurs ». Un dossier manquant se juge sur le plus proche dossier au-dessus de lui ; tout en haut, « Nouveau dossier » reste offert à qui a accès aux Fichiers. Sur un dossier qu'elle ne gère pas, la personne ne fait que consulter, et seuls les dossiers qu'elle gère lui sont proposés comme destination. La plateforme reste juge : en cas de refus, le message « Vous n'avez pas le droit de modifier ce dossier. » s'affiche.

**Staffbase n'hérite pas les droits** : chaque collection a les siens. Le widget s'en approche de trois façons.

À la création, un dossier reçoit des droits :

- à la racine, un nouveau dossier est **lisible par tous les utilisateurs** de la plateforme et géré par son créateur ; pour des documents sensibles, restreindre sa lecture avec « Gérer les droits » avant d'y déposer des fichiers ;
- dans un autre dossier, il copie les droits du plus proche dossier parent qui a une collection ; s'il n'y en a pas, seul son créateur y a accès.

« Gérer les droits » les change ensuite, dossier par dossier, comme « Partager la collection » dans Studio : « Vue » et « Gérer » s'ouvrent à tous les utilisateurs, ou à des utilisateurs et groupes choisis. La case « Appliquer aussi à tous ses sous-dossiers », cochée par défaut, recopie « Vue » et « Gérer » sur chaque sous-dossier, en remplaçant leurs droits, y compris ceux que la personne ne voit pas si elle peut lister toutes les collections ; les sous-dossiers refusés sont nommés dans le message. À la différence de Studio, qui masque la personne connectée et affiche « Aucun » quand elle est seule, la fenêtre montre à tous la même liste : la personne connectée y est marquée « (vous) », et ne peut pas s'en retirer. Enregistrer n'ajoute personne d'autre que les noms affichés ; la plateforme ajoute les gestionnaires aux lecteurs. Déplacer un dossier ne change pas ses droits.

Enfin, **un dossier n'apparaît qu'à ceux qui peuvent lire tous les dossiers au-dessus de lui**, même si ses propres droits sont plus larges (rouvert à part dans Studio, ou déplacé sous un dossier plus fermé). Ce n'est qu'un affichage : ses fichiers restent lisibles hors du widget (Studio, autres widgets, liens directs) ; seule la recopie des droits les protège. Pour ne pas cacher le sous-dossier d'un dossier supprimé dans Studio, que la section suivante recrée, le widget lit alors la liste de toutes les collections ; une personne qui ne peut pas la lire (un lecteur ordinaire, a priori) ne voit pas ce sous-dossier tant que son parent n'est pas recréé.

**Un dossier supprimé ou renommé dans Studio est recréé.** Studio n'agit que sur une collection : les sous-dossiers restent à leur place, et leur dossier parent manque. Il reste affiché, et la première action d'un gestionnaire sur lui (dépôt, sous-dossier, droits, renommage, déplacement, fichier qui y est déplacé ou copié) le recrée, ce qu'un message annonce :

- il est recréé **vide**, avec les droits d'un nouveau dossier et ses propres parents s'ils manquent aussi. Un dossier renommé dans Studio garde ses fichiers sous son nouveau nom ;
- l'affichage de la page ne recrée rien ;
- un dossier qui existe, mais que la personne n'a pas le droit de voir, n'est pas recréé : un message le dit. Elle peut quand même y créer un sous-dossier ;
- renommer, déplacer ou supprimer un dossier depuis le widget ne laisse aucun dossier manquant : rien n'est recréé. Seule exception, qui ne se distingue pas d'une suppression dans Studio : agir sur un dossier qu'un collègue vient de supprimer, depuis une page qui l'affiche encore.

Dans l'éditeur de Studio, l'aperçu n'offre jamais la gestion : on gère depuis la page publiée. Sous l'aperçu, un texte réservé à l'éditeur indique combien de dossiers sont visibles et signale les chemins en double.

Fonctionnement
--------------

Le widget fait ces appels depuis la même origine que l'app, avec les cookies de session du lecteur. Un identifiant n'est inséré dans une URL que s'il ne contient que lettres, chiffres, `_` et `-` (64 caractères au plus). Les écritures envoient le jeton CSRF lu sur `/auth/discover` ; s'il est périmé, il est relu et la requête rejouée une fois.

| Besoin | Route | Constaté le 11/12/2026 |
|---|---|---|
| Collections visibles | `GET /api/medialibrary/collections?limit=500&sortBy=collectionNameAsc&cursor=…` | Une collection créée apparaît dans la liste de son créateur. |
| Toutes les collections | `GET /api/medialibrary/collections/all` (mêmes paramètres) | « Toutes les collections » de Studio, lue avant de recréer un dossier, avant de recopier des droits sur les sous-dossiers, et quand un dossier visible a un dossier absent au-dessus de lui. Testé avec un compte administrateur le 14/12/2026. |
| Fichiers d'une collection | `GET /api/medialibrary/collections/{id}/entries` | Utilisé aussi par widget-collection. |
| Droit de gestion | `GET /api/medialibrary/discover` | `discoverRights` contient `ACCESS_FILE_MANAGER`. |
| Jeton CSRF | `GET /auth/discover` | `csrfToken`. |
| Droits : tous les utilisateurs | `GET /auth/discover` | `user.branchID`, placé dans `accessorIds` ou `adminIds`, vaut « Tous les utilisateurs » dans Studio (constaté le 14/12/2026). |
| Qui gère un dossier | `GET /auth/discover` | `rights` (contient `ACCESS_ADMIN_SETTINGS` pour un administrateur, constaté le 15/12/2026) et `user.groupIDs`, lus par Studio pour la même règle ; `groupIDs` est absent pour un compte sans groupe, non vérifié pour un membre de groupe. |
| Droits : chercher, nommer | `GET /api/search?types=user,adminUserGroup&q=…`, `GET /api/profiles/public/{id}`, `GET /api/groups/{id}` | Routes de Studio (constaté le 14/12/2026) ; un identifiant de groupe n'a pas de profil (404), et inversement. |
| Créer, renommer, supprimer une collection | `POST /api/medialibrary/collections`, `PUT …/{id}` (`name`, `accessorIds`, `adminIds` obligatoires), `DELETE …/{id}` | « / » accepté et conservé ; noms non uniques ; nom de plus de 200 caractères refusé (400) ; le créateur est ajouté à `accessorIds` et `adminIds` ; supprimer une collection garde ses fichiers. |
| Ajouter / retirer des fichiers | `POST …/{id}/entries`, `POST …/{id}/entries/delete` | Ajout idempotent. |
| Déposer un fichier | `POST /api/media`, puis `PUT /api/medialibrary/entries/{id}` | 1 Mo : 200 ; 120 Mo : 202 en 43 s, ajoutable aussitôt à une collection. Les espaces du nom deviennent « _ ». |
| Nouvelle version | `PUT /api/media/{id}` ; historique `GET /api/media/{id}/changelog` | Testé. |
| Supprimer un fichier | `DELETE /api/media/{id}` ; usages `GET /api/medialibrary/{id}/usage` | Testé. |

Les écritures sans l'en-tête `x-csrf-token` sont refusées (403).

> Staffbase ne documente ces routes que pour un accès par jeton d'API. L'accès avec la session du lecteur a été vérifié le 11 décembre 2026 sur une plateforme de test, avec un compte administrateur ; Staffbase peut le modifier sans préavis.

Limites connues
---------------

- Routes internes : l'accès par session n'est pas garanti par Staffbase.
- Renommer ou déplacer un dossier = une modification par collection, sans transaction. Si l'une échoue, le widget s'arrête, indique ce qui est fait et ce qui reste, et « Réessayer » termine.
- Deux gestionnaires qui modifient la même collection en même temps : le dernier gagne.
- La plateforme accepte deux collections de même nom : le widget refuse de créer un dossier existant, mais deux créations simultanées donnent un doublon, signalé dans l'aperçu de l'éditeur.
- Renommer, déplacer ou supprimer un dossier qui a un doublon ne touche pas le doublon : il reprend l'ancien chemin et y réapparaît comme dossier.
- Un dossier sans sous-dossier, supprimé dans Studio ou dont le nom y perd son « / », disparaît de l'explorateur sans laisser de trace : il n'est recréé que depuis une page qui l'affichait encore.
- Le créateur d'un dossier en devient lecteur et gestionnaire, en plus des droits fixés à la création.
- Renommer ou déplacer un dossier dont un sous-dossier est géré par d'autres s'arrête sur ce sous-dossier (refus de la plateforme) ; « Réessayer » n'y change rien.
- Un dépôt dont le classement dans le dossier échoue laisse le fichier sur la plateforme, sans dossier ; le déposer à nouveau le crée en double.
- Supprimer un fichier le retire de toutes les pages et collections.
- Studio continue d'afficher les collections en liste plate, chacune avec ses propres droits.
- Recopier les droits n'est pas une transaction : un refus sur un sous-dossier n'arrête pas les autres, et ce sous-dossier garde ses droits.
- La recherche parcourt au plus 30 dossiers.

**À vérifier avant la mise en production** :

- Ce que voit un compte lecteur ordinaire : collections ouvertes à son groupe, pas de droit `ACCESS_FILE_MANAGER`, création d'une collection refusée (403).
- Ce que voit un gestionnaire qui n'est pas administrateur : recherche d'utilisateurs et de groupes dans « Gérer les droits », et lecture de toutes les collections. Si cette lecture lui est refusée, rien n'est recréé ; si elle ne lui rend que les collections qu'il voit, il peut recréer en double un dossier qu'il ne voit pas.
- L'enregistrement des droits par un administrateur absent de la liste des gestionnaires : le widget ne l'y ajoute pas, et l'accord de la plateforme n'est pas vérifié.
- L'application mobile : non vérifié.

Développement
-------------

Nécessite Node.js 22 (Staffbase demande Node.js 20 ou plus et npm 9 ou plus).

```
npm install
npm test             # tests Jest
npm run type-check   # TypeScript
npm run lint         # ESLint
npm start            # aperçu local sur http://localhost:9000
npm run build        # bundle dans dist/
```

En local, l'API Staffbase n'est pas joignable : l'aperçu sert surtout à vérifier l'icône et le formulaire de configuration (colonne de droite).

| Fichier | Rôle |
|---|---|
| `src/index.tsx` | Déclaration du bloc auprès de Staffbase : attributs, icône, rendu lecteur et éditeur. |
| `src/configuration-schema.ts` | Formulaire de configuration affiché dans Studio. |
| `src/tree.ts` | Noms de collections, chemins et arbre de dossiers. |
| `src/api/` | Appels à la plateforme : collections, fichiers, utilisateurs et groupes, jeton CSRF. |
| `src/operations/` | Opérations sur les dossiers (créer, recréer, renommer, déplacer, supprimer, droits) et les fichiers (déposer, déplacer). |
| `src/explorer/` | Interface : `explorer.tsx` (disposition, volet en forme étroite, fil d'Ariane, liste), `folder-tree.tsx` (arbre et clavier), `actions.tsx` (barre d'outils, menus), `rights-dialog.tsx` (droits d'un dossier), `styles.ts` (boutons neutres), recherche, fenêtres de confirmation, `texts.ts`. |
| `src/editor-preview.tsx` | Aperçu dans l'éditeur, avec le diagnostic. |
| `src/platform-style.ts` | Typographie et couleurs du thème Staffbase. |
| `src/installation-id.ts` | Langue de la page. |
| `test/neutral-buttons.ts` | Aide de test : tout bouton doit porter `dex-btn` et n'avoir aucun style en ligne qui contredise la feuille neutre de `styles.ts` (Staffbase style tous les boutons). |
| `dev/` | Simulation de la plateforme pour `npm start` et les tests. |

Déploiement
-----------

Chaque push sur `main` lance [le workflow de déploiement](.github/workflows/deploy.yml) : types, lint, tests, build, puis publication sur GitHub Pages à l'URL d'installation ci-dessus. Prérequis : Settings > Pages > Build and deployment > Source = « GitHub Actions ». Si une vérification échoue, rien n'est publié et la version précédente reste en ligne.

Le script est servi avec un cache de 10 minutes : une nouvelle version peut mettre ce temps à apparaître sur les pages. Si le formulaire de configuration ou l'icône ont changé, réinstallez le widget dans Studio.

Licence
-------

Apache 2.0 — voir [LICENSE](LICENSE) et [NOTICE](NOTICE).
