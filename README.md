# 📡 Job Radar — suivi de candidatures en temps réel

Deux onglets :
- **📊 Suivi** : tableau de bord de tes candidatures Gmail (chiffres clés, graphiques, tableau triable et filtrable :
  sans réponse, à relancer, réponses, entretiens, refus).
- **⚡ Live** : colonnes façon TweetDeck : fil en direct, **nouvelles offres** de tes alertes (Indeed, Hellowork, LinkedIn,
  Apec, WTTJ…) et Radar, ton recruteur IA.

Une **notification système instantanée** arrive dès qu'un recruteur répond ou qu'une offre tombe, quel que soit l'onglet ouvert.


### Télécharger

- 🍏 **Mac** (Apple Silicon et Intel) : [Job-Radar.dmg](https://github.com/PabloFlex/job-radar/releases/latest/download/Job-Radar.dmg)
- 🪟 **Windows** : [Job-Radar.exe](https://github.com/PabloFlex/job-radar/releases/latest/download/Job-Radar.exe)

### Installer

**Mac**
1. Ouvre le `.dmg` et glisse **Job Radar** dans **Applications**.
2. Première ouverture :
   - fais un **clic droit → Ouvrir → Ouvrir** ;
   - si le Mac bloque quand même : **Réglages Système → Confidentialité et sécurité → Ouvrir quand même**.

**Windows**
1. Lance `Job-Radar.exe`.
2. Si Windows affiche « Windows a protégé votre ordinateur », clique **Informations complémentaires → Exécuter quand même**.

Ensuite, clique **Se connecter avec Google**, règle ta recherche, et c'est parti.
Les mises à jour se proposent toutes seules.

## Partager Job Radar (appli Mac / Windows, sans terminal)

```bash
npm run build
```
Ça fabrique dans `dist/` :
- `Job-Radar-Mac.zip` : **Job Radar.app** pour Apple Silicon et Intel, avec Node.js inclus ;
- `Job-Radar-Windows.zip` : **Job Radar.exe**, un seul fichier.

La personne double-clique, et la configuration (Gmail, mots-clés, CV, Radar, démarrage auto) se fait dans le
navigateur, sur l'écran de bienvenue. Les applis ne contiennent **aucune** donnée perso : ni config, ni CV, ni candidatures.
Leurs données vont dans `~/Library/Application Support/Job Radar` (Mac) ou `%APPDATA%\Job Radar` (Windows).
Les applis ne sont pas signées : voir le LISEZMOI dans chaque zip pour la première ouverture.

## Publier une mise à jour

Les applis vérifient toutes les 3 h s'il existe une nouvelle version. Si oui, elles affichent un bandeau
« Mettre à jour » et envoient une notification. Un clic installe la nouvelle version et relance l'appli. Les données sont gardées.

1. Une fois : dans `build/update.json`, mets `"url"`, l'adresse où seront publiées les mises à jour, et éventuellement
   `"deployCmd"`, la commande qui les met en ligne. Refais ensuite les applis avec `npm run build` et partage-les.
2. Après chaque modification :
   ```bash
   npm run release -- "Ce qui change"
   ```
   La commande incrémente la version, fabrique un paquet signé dans `dist/update/`, refait les applis, puis le met en ligne avec `deployCmd`.

Les paquets sont signés avec ta clé privée `build/.keys/update-private.pem` :
- **ne la partage jamais** : ni le dossier source, ni ce fichier ;
- **garde-la précieusement** : sans elle, les applis déjà installées refusent toute nouvelle mise à jour.

Une mise à jour non signée ou modifiée est refusée. Si une mise à jour plante 3 fois au démarrage,
l'appli revient toute seule à la version d'origine.

## Installation pour développer (npm)

1. Installe **Node.js LTS** : https://nodejs.org
2. Dézippe le dossier `job-radar` où tu veux (ex. `Documents/job-radar`) et ouvre un terminal dedans.
3. Crée un **mot de passe d'application Gmail** : https://myaccount.google.com/apppasswords
   (la validation en 2 étapes doit être activée) et vérifie que l'**IMAP est activé** dans Gmail
   (⚙️ → Voir tous les paramètres → Transfert et POP/IMAP).
4. Lance :
   ```
   npm install
   npm run setup
   npm start
   ```
   `setup` te demande ton adresse, le mot de passe d'application, la date de départ (15/11/2026 par défaut),
   teste la connexion et installe le **démarrage automatique** à l'ouverture de ta session.

Le dashboard s'ouvre sur **http://localhost:4242**. Au premier lancement il analyse tous tes mails depuis mi-novembre (barre de progression), puis passe en **EN DIRECT**.

## 🤖 Radar : ton recruteur IA + mutateur de CV

Colonne **Radar** : un agent (Claude) avec une casquette de recruteur tech / chasseur de têtes mobile à Paris.
Il lit ton CV, ton tracker et les offres reçues, et fait des recherches web sur des sites emploi/tech
(WTTJ, Apec, Hellowork, Glassdoor, Free-Work, Levels.fyi, etc.) pour les tendances et les salaires, en citant ses sources.

**✂️ Mutateur de CV** (bouton « ✂️ CV » sur une offre, « 📄 Mon CV », ou demandé par Radar) : il adapte ton CV à l'offre
(titre, accroche, compétences, bullets), avec un score avant/après, ce qui manque, des questions pour toi, des conseils
et un message d'approche. Tu compares section par section, tu gardes l'original ou la version adaptée, tu retouches, puis
**Aperçu / PDF** (même mise en page que ton CV). Il n'invente jamais d'expérience : ce qui manque, il te le demande.
Ton CV maître est dans `cv/cv.json` (+ `cv/photo.jpg`), les variantes dans `cv/variantes/`.

**Activation** (une fois) :
1. Connexion à l'API Claude (compte sur platform.claude.com, facturé à l'usage) : `ant auth login`
   (outil `ant` : https://platform.claude.com/docs/en/cli-sdks-libraries/cli/quickstart), **ou** une clé API créée sur
   https://platform.claude.com/keys/api-keys et collée pendant `npm run setup` (le plus simple sous Windows).
2. `npm run agent:setup` (crée l'agent une fois ; à relancer si tu modifies `src/agent-def.js`).

## Comment ça marche

- **Temps réel** : connexion IMAP permanente avec IDLE → Gmail « pousse » chaque nouveau mail en ~1-2 s. Reconnexion auto + vérif de secours toutes les 60 s.
- **Classement auto** : accusé de réception, candidature vue, entretien / échange proposé, refus, proposition, message. Les réponses sont rattachées à la bonne candidature (même fil, même expéditeur, même entreprise/poste).
- **À relancer** : badge orange après 10 jours sans nouvelles (réglable). Bouton « J'ai relancé » sur la fiche.
- **Offres** : extraites des mails d'alerte, avec un score « match » selon tes mots-clés. ⭐ Garder / ✓ Postulé (crée la fiche) / ✕ masquer.
- **Corrections** : clique une fiche pour changer l'entreprise, le poste, forcer un statut, ajouter des notes, ou **fusionner** deux fiches.
- **Option** : API France Travail (gratuite) pour des offres en direct en plus des alertes (proposé dans `npm run setup`).

Tout reste sur ton ordi : `config.json` (identifiants) et `data/db.json` (données). Le serveur n'écoute que sur `127.0.0.1`.

## Commandes utiles

| Commande | Effet |
|---|---|
| `npm start` | Lance (ou ouvre si déjà lancé) |
| `npm run setup` | Reconfigurer |
| `npm run autostart:install` / `autostart:remove` | Activer / retirer le lancement au démarrage |
| `npm run agent:setup` | Créer / mettre à jour l'agent Radar |
| `npm test` | Tester le classement des mails |

Logs : `data/job-radar.log`. Pour tout recalculer : menu ⋯ → « Tout recalculer depuis Gmail ».


## Code signing policy

Free code signing provided by [SignPath.io](https://about.signpath.io), certificate by [SignPath Foundation](https://signpath.org).

- **Committers and reviewers:** [PabloFlex](https://github.com/PabloFlex)
- **Approvers:** [PabloFlex](https://github.com/PabloFlex)

The Windows executable is built from this repository by GitHub Actions only (`.github/workflows/release.yml`); no locally built binary is ever signed.

## Privacy policy

Job Radar runs entirely on the user's computer and has no server of its own. It does not collect telemetry or analytics. It connects only to:

- **Gmail** (IMAP), with the user's own Google sign-in or app password, to read job-application e-mails;
- **Google** (accounts.google.com, oauth2.googleapis.com), only when the user chooses "Sign in with Google";
- **GitHub** (this repository's Releases), to check for and download signed updates;
- **geo.api.gouv.fr**, to look up French cities typed in the search settings;
- services the user explicitly connects in the settings with their own keys: **France Travail API**, **Adzuna API**, and the **Claude API** (Anthropic) for the optional "Radar" assistant, CV tailoring and web job watch.

E-mails, applications, CV and settings are stored only in the user's local data folder and are never sent elsewhere, except the excerpts the user asks the optional Claude assistant to analyse.
