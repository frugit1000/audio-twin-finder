// ============================================================
// Audio Twin Finder - serveur de matching
// Stocke les profils des inscrits, calcule les jumeaux, gère
// la révélation mutuelle et un compteur public d'inscrits.
// ============================================================
const express = require("express");
const fs = require("fs");
const path = require("path");

const app = express();
app.use(express.json());
app.use(express.static(path.join(__dirname, "public")));

const DATA_FILE = path.join(__dirname, "data.json");

function loadData() {
  try {
    return JSON.parse(fs.readFileSync(DATA_FILE, "utf8"));
  } catch {
    return { profiles: [], reveals: {} };
  }
}
function saveData(d) {
  fs.writeFileSync(DATA_FILE, JSON.stringify(d, null, 2));
}

// ---------- Algorithme de matching ----------

function weightedOverlap(listA, listB) {
  // listA/listB : tableaux ordonnés (rang 1 = top). Poids 1/rang, normalisé.
  let score = 0;
  let max = 0;
  listA.forEach((id, i) => (max += 1 / (i + 1)));
  listB.forEach((id, i) => (max += 1 / (i + 1)));
  const setB = new Set(listB);
  listA.forEach((id, i) => {
    if (setB.has(id)) score += 1 / (i + 1);
  });
  return max > 0 ? score / (max / 2) : 0; // 0..~2, 1 = parfait
}

function jaccard(a, b) {
  const A = new Set(a), B = new Set(b);
  let inter = 0;
  A.forEach(x => { if (B.has(x)) inter++; });
  const uni = A.size + B.size - inter;
  return uni > 0 ? inter / uni : 0;
}

function similarity(me, other) {
  const sArtists = Math.min(weightedOverlap(me.topArtists, other.topArtists), 1);
  const sTracks = Math.min(weightedOverlap(me.topTracks, other.topTracks), 1);
  const sGenres = jaccard(me.genres || [], other.genres || []);
  // Pondération : artistes 50%, morceaux 30%, genres 20%
  return Math.round((sArtists * 0.5 + sTracks * 0.3 + sGenres * 0.2) * 100);
}

// ---------- API ----------

// Compteur public d'inscrits (affiché sur la page d'accueil)
app.get("/api/stats", (req, res) => {
  const data = loadData();
  res.json({ totalUsers: data.profiles.length });
});

// Enregistrer / mettre à jour son profil (après connexion Spotify)
app.post("/api/profile", (req, res) => {
  const { userId, displayName, image, country, topArtists, topTracks, genres, contact } = req.body || {};
  if (!userId || !Array.isArray(topArtists) || !Array.isArray(topTracks)) {
    return res.status(400).json({ error: "Champs manquants (userId, topArtists, topTracks requis)" });
  }
  const data = loadData();
  const profile = {
    userId, displayName: displayName || "Anonyme", image: image || null,
    country: country || "?", topArtists, topTracks, genres: genres || [],
    // on conserve le contact déjà renseigné si pas renvoyé
    contact: contact !== undefined ? contact : (data.profiles.find(p => p.userId === userId)?.contact || null),
    updatedAt: new Date().toISOString()
  };
  const i = data.profiles.findIndex(p => p.userId === userId);
  if (i >= 0) data.profiles[i] = profile;
  else data.profiles.push(profile);
  saveData(data);
  res.json({ ok: true, total: data.profiles.length });
});

// Mettre à jour son contact (Instagram, Discord…) sans repasser par Spotify
app.patch("/api/contact", (req, res) => {
  const { userId, contact } = req.body || {};
  if (!userId) return res.status(400).json({ error: "userId requis" });
  const data = loadData();
  const p = data.profiles.find(p => p.userId === userId);
  if (!p) return res.status(404).json({ error: "Profil non trouvé" });
  p.contact = contact || null;
  saveData(data);
  res.json({ ok: true });
});

// Se révéler à un jumeau. Le contact ne devient visible que si
// les DEUX ont révélé (révélation mutuelle).
app.post("/api/reveal", (req, res) => {
  const { userId, targetId } = req.body || {};
  if (!userId || !targetId) return res.status(400).json({ error: "userId et targetId requis" });
  const data = loadData();
  data.reveals = data.reveals || {};
  data.reveals[userId] = data.reveals[userId] || {};
  data.reveals[userId][targetId] = true;
  saveData(data);
  const mutual = !!(data.reveals[targetId] && data.reveals[targetId][userId]);
  res.json({ ok: true, mutual });
});

// Trouver ses jumeaux parmi les inscrits
app.get("/api/twins", (req, res) => {
  const userId = req.query.userId;
  const data = loadData();
  const me = data.profiles.find(p => p.userId === userId);
  if (!me) return res.status(404).json({ error: "Profil non trouvé, connecte-toi d'abord" });

  const reveals = data.reveals || {};
  const mesReveals = reveals[userId] || {};

  const matches = data.profiles
    .filter(p => p.userId !== userId)
    .map(p => {
      const iRevealed = !!mesReveals[p.userId];
      const theyRevealed = !!(reveals[p.userId] && reveals[p.userId][userId]);
      const mutual = iRevealed && theyRevealed;
      return {
        userId: p.userId, displayName: p.displayName, image: p.image,
        country: p.country, updatedAt: p.updatedAt,
        score: similarity(me, p),
        artistsCommuns: me.topArtists.filter(a => p.topArtists.includes(a)),
        tracksCommuns: me.topTracks.filter(t => p.topTracks.includes(t)),
        // --- révélation mutuelle ---
        iRevealed,       // tu as cliqué "se révéler"
        theyRevealed,    // l'autre a cliqué (sans exposer son contact)
        mutual,          // les deux : on peut s'afficher mutuellement
        contact: mutual ? p.contact : null, // uniquement si révélation mutuelle !
      };
    })
    .filter(m => m.score > 0)
    .sort((a, b) => b.score - a.score)
    .slice(0, 10);
  res.json({ twins: matches, totalUsers: data.profiles.length, myContact: me.contact || null });
});

const PORT = process.env.PORT || 3000;
app.listen(PORT, () => console.log(`🎧 Audio Twin Finder sur http://localhost:${PORT}`));
