# Mettre Job Radar sur GitHub et le partager avec tes proches

Le dépôt **public** `PabloFlex/job-radar` contient le code, sans aucune donnée perso ni clé.
Ses **Releases** proposent le `.dmg`, le `.exe` et les mises à jour signées.

À chaque `npm run release -- "Ce qui change"` :
1. GitHub fabrique les applis.
2. Il les **teste sur un vrai Mac et un vrai Windows**.
3. Il crée le `.dmg`.
4. Il publie le tout. Les applis installées proposent la mise à jour sous 3 h.

---

## 1. Connexion avec Google (une fois, environ 10 min)

1. Va sur https://console.cloud.google.com, puis **Nouveau projet** → nom « Job Radar ».
2. **API et services → Bibliothèque** → cherche **Gmail API** → **Activer**.
3. **Google Auth Platform** (ou « Écran de consentement OAuth ») :
   - **Branding** : nom de l'appli « Job Radar », ton adresse e-mail.
   - **Audience** :
     - type **Externe**, statut **En test** ;
     - dans **Utilisateurs test**, ajoute **l'adresse Gmail de chaque proche**, et la tienne (100 maximum).
   - **Accès aux données** → Ajouter des champs d'application → coche `https://mail.google.com/` (« Lire, rédiger, envoyer et supprimer définitivement… »). Job Radar ne fait que lire, mais IMAP n'existe qu'avec ce niveau d'accès.
   - **Clients** → **Créer un client** → type **Application de bureau** → nom « Job Radar ».
     Télécharge le fichier JSON.
4. Copie ce JSON dans `build/google.json` pour tes builds locaux. Ce fichier n'est pas envoyé sur GitHub.

À savoir sur le mode « En test » :
- Tes proches voient « Google n'a pas validé cette application ». Ils cliquent alors **Paramètres avancés → Accéder à Job Radar**.
- La connexion expire au bout de **7 jours**. Job Radar envoie une notification « Reconnecte-toi avec Google » : un clic suffit.
  Pour éviter ça, on peut utiliser le **mot de passe d'application**, dans Réglages → « Ou avec un mot de passe d'application ».
- Une proche ne peut se connecter que si tu l'as ajoutée dans **Utilisateurs test**.

## 2. GitHub (une fois)

1. Dans le dépôt, va dans **Settings → General → Danger Zone → Change visibility** et choisis **Public**.
2. Dans **Settings → Secrets and variables → Actions**, crée ces secrets :

   | Nom | Valeur |
   |---|---|
   | `UPDATE_PRIVATE_KEY` | tout le contenu de `build/.keys/update-private.pem` |
   | `GOOGLE_CLIENT_ID` | `client_id` du JSON Google |
   | `GOOGLE_CLIENT_SECRET` | `client_secret` du JSON Google |

   Aucun autre jeton n'est nécessaire : la publication passe par le jeton automatique de GitHub Actions.

## 3. Publier une version

```bash
npm run release -- "Première version"
```
Suis l'avancement dans l'onglet **Actions** du dépôt. Compte environ 10 minutes.

## 4. Le lien à donner à tes proches

```
https://github.com/PabloFlex/job-radar/releases/latest
```
Liens directs :
- Mac : `https://github.com/PabloFlex/job-radar/releases/latest/download/Job-Radar.dmg`
- Windows : `https://github.com/PabloFlex/job-radar/releases/latest/download/Job-Radar.exe`

## Garde précieusement

- `build/.keys/update-private.pem` :
  - c'est la clé qui signe les mises à jour ;
  - si tu la perds, les applis déjà installées refusent toute mise à jour, et il faut les réinstaller ;
  - fais-en une copie dans un gestionnaire de mots de passe.
