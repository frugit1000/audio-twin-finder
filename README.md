# 🧬 Audio Twin Finder

Le site qui trouve ton **vrai** jumeau musical, contrairement à l'Audio Twin de Spotify Wrapped 2026 qui reste anonyme. Ici, les utilisateurs se connectent avec leur compte Spotify, le site les matche **entre eux**, et le système de **révélation mutuelle** 🤝 permet de se contacter : le contact ne s'affiche que si les DEUX personnes ont cliqué "se révéler".

> ⚠️ Note : Spotify ne révèle jamais l'identité de l'Audio Twin officiel du Wrapped (ni dans l'app, ni dans l'API). Ce projet est la seule façon de "trouver qui c'est" : constituer sa propre base d'utilisateurs consentants et les matcher entre eux.

## 🚀 Installation en 5 minutes

### 1. Créer l'app Spotify
1. Va sur https://developer.spotify.com/dashboard
2. **Create app** → nom : "Audio Twin Finder"
3. **Redirect URI** : `http://localhost:3000/callback.html` (et l'URL de ton hébergement quand tu déploies)
4. Copie le **Client ID**

### 2. Configurer
Ouvre `public/app.js` et remplace :
```js
const SPOTIFY_CLIENT_ID = "TON_CLIENT_ID_ICI";
```

### 3. Lancer
```bash
npm install
npm start
```
Puis ouvre http://localhost:3000 🎧

## 🏗️ Architecture

```
├── server.js            # Serveur Express : profils, matching, révélation mutuelle, compteur
├── public/
│   ├── index.html       # Interface (accueil + compteur, analyse, résultats, contact)
│   ├── callback.html    # Page de retour OAuth Spotify
│   ├── app.js           # Connexion Spotify PKCE + logique client
│   └── style.css        # Styles façon Wrapped
└── data.json            # Base de profils + révélations (créée automatiquement)
```

## 🧮 L'algorithme

Score de compatibilité (0-100) combiné :
- **50%** top artistes en commun (pondéré par le rang : ton artiste n°1 pèse plus que le n°20)
- **30%** top morceaux en commun (même pondération)
- **20%** genres en commun (similarité Jaccard)

## 🤝 Le système de révélation mutuelle

Comme dans l'esprit de l'Audio Twin, le mystère est préservé :
1. Chacun renseigne son contact (Insta, Discord…) dans la zone "✉️ Ton contact"
2. Sur chaque carte de jumeau, un bouton **"🤝 Se révéler"**
3. Tant qu'une seule personne a révélé : l'autre voit juste "⏳ en attente"
4. Quand les DEUX ont révélé : les contacts s'affichent de chaque côté 🎉

Le serveur ne renvoie **jamais** le contact d'une personne tant que la révélation n'est pas mutuelle.

## 🔐 Confidentialité & sécurité

- Connexion via OAuth PKCE officiel Spotify : le mot de passe ne passe jamais par le site
- Le Client ID est public par design (PKCE), aucun secret dans le frontend
- Le token d'accès n'est jamais stocké côté serveur
- Seuls sont stockés : pseudo, pays, top 20 artistes (IDs), top 30 morceaux (IDs), genres, contact (optionnel)
- Le contact n'est exposé qu'après révélation mutuelle, uniquement à la personne concernée

## 🌍 Déploiement sur Render (gratuit)

1. Push le code sur un repo GitHub
2. Sur https://render.com → **New +** → **Web Service** → connecte le repo
3. Build Command : `npm install` · Start Command : `node server.js` · Instance : **Free**
4. Une fois l'URL obtenue (`https://xxx.onrender.com`), ajoute `https://xxx.onrender.com/callback.html` dans les Redirect URIs de ton app Spotify
5. Teste avec 2-3 potes pour valider le matching

À savoir : l'app dort après 15 min d'inactivité (réveil ~1 min) et `data.json` est éphémère sur le free tier. Dès que ça décolle, branche une base Postgres gratuite (Neon) pour persister les données.
