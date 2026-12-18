# Signer Job-Radar.exe gratuitement avec SignPath

SignPath Foundation signe gratuitement les logiciels open source.
Une fois Job-Radar.exe signé, Windows ne le bloque plus comme « éditeur inconnu ».
Le dépôt est déjà prêt :
- licence MIT ;
- sections « Code signing policy » et « Privacy policy » dans le README ;
- étape de signature dans `.github/workflows/release.yml`, qui s'active toute seule une fois configurée.

> ⚠️ Ces étapes sont écrites de mémoire, sans avoir pu consulter le site de SignPath.
> En cas de différence, suis ce que dit leur site.

## 1. Faire la demande

Va sur https://signpath.org et cherche le formulaire de demande (*Apply*). Réponses à donner :

- **Project name** : Job Radar
- **Repository** : https://github.com/PabloFlex/job-radar
- **License** : MIT
- **Homepage / code signing policy** : https://github.com/PabloFlex/job-radar#code-signing-policy
- **Description** (en anglais) :
  > Job Radar is a free, open-source desktop app that tracks a job seeker's applications from their own Gmail inbox
  > and notifies them in real time when a recruiter replies or a matching job offer is posted.
  > Everything runs locally on the user's computer. Windows builds are produced exclusively by GitHub Actions
  > from this repository (Node.js single executable application).
- **Build** : GitHub Actions (`.github/workflows/release.yml`).

## 2. Une fois accepté

Dans le tableau de bord SignPath (https://app.signpath.io) :

1. Crée le projet **`job-radar`**, relié au dépôt GitHub.
2. Ajoute la **configuration d'artefact** suivante :
   ```xml
   <artifact-configuration xmlns="http://signpath.io/artifact-configuration/v1">
     <zip-file>
       <pe-file path="Job-Radar.exe" />
     </zip-file>
   </artifact-configuration>
   ```
3. Crée la règle de signature **`release-signing`**.
4. Crée un **jeton API** (utilisateur CI, avec le rôle « submitter »).
5. Dans GitHub, va dans **Settings → Secrets and variables → Actions** :
   - onglet **Secrets** : `SIGNPATH_API_TOKEN` = le jeton API ;
   - onglet **Variables** : `SIGNPATH_ORGANIZATION_ID` = l'identifiant de ton organisation SignPath.
     Si tes noms diffèrent de ceux de cette page, ajoute aussi `SIGNPATH_PROJECT_SLUG` et `SIGNPATH_POLICY_SLUG`.

La version suivante (`npm run release -- "…"`) sera signée. Dans le journal GitHub, l'étape
« Exe final » affiche « ✅ Exe signé par SignPath ».
