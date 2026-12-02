// ============================================================
// Audio Twin Finder - client
// Connexion Spotify OAuth PKCE + matching + révélation mutuelle
// + compteur public d'inscrits sur la page d'accueil
// ============================================================

// ⚠️ CONFIG : remplace par les valeurs de ton app Spotify
//   https://developer.spotify.com/dashboard
const SPOTIFY_CLIENT_ID = "b14523e92bea4fb48c4a8fe8432d7648";
const REDIRECT_URI = window.location.origin + "/callback.html";

const SCOPES = "user-read-email user-top-read";
const AUTH_URL = "https://accounts.spotify.com/authorize";
const TOKEN_URL = "https://accounts.spotify.com/api/token";
const API = "https://api.spotify.com/v1";

// ---------- PKCE ----------
function randomString(len) {
  const chars = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-._~";
  const arr = new Uint8Array(len);
  crypto.getRandomValues(arr);
  return Array.from(arr, b => chars[b % chars.length]).join("");
}
async function pkceChallenge(verifier) {
  const hash = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(verifier));
  return btoa(String.fromCharCode(...new Uint8Array(hash)))
    .replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

// ---------- Vues ----------
const $ = id => document.getElementById(id);
const show = id => ["view-login", "view-analyse", "view-result"].forEach(v => $(v).classList.toggle("hidden", v !== id));

function analyse(msg) { $("analyse-msg").textContent = msg; show("view-analyse"); }

// ---------- Compteur d'inscrits (page d'accueil) ----------
async function afficherCompteur() {
  try {
    const r = await fetch("/api/stats");
    if (!r.ok) return;
    const { totalUsers } = await r.json();
    if (totalUsers <= 0) return; // pas encore d'inscrits : on n'affiche rien
    $("stats-counter").classList.remove("hidden");
    $("stats-s").textContent = totalUsers > 1 ? "s" : "";
    // petit compte animé pour le style 😉
    const el = $("stats-number");
    const start = Math.max(0, totalUsers - 12);
    let n = start;
    el.textContent = n;
    const timer = setInterval(() => {
      n++;
      el.textContent = n;
      if (n >= totalUsers) clearInterval(timer);
    }, Math.min(120, 600 / Math.max(1, totalUsers - start)));
  } catch { /* silencieux */ }
}

async function login() {
  const verifier = randomString(64);
  localStorage.setItem("pkce_verifier", verifier);
  const args = new URLSearchParams({
    client_id: SPOTIFY_CLIENT_ID,
    response_type: "code",
    redirect_uri: REDIRECT_URI,
    code_challenge_method: "S256",
    code_challenge: await pkceChallenge(verifier),
    scope: SCOPES,
  });
  location.href = `${AUTH_URL}?${args}`;
}

async function getTokenFromCode(code) {
  const body = new URLSearchParams({
    client_id: SPOTIFY_CLIENT_ID,
    grant_type: "authorization_code",
    code,
    redirect_uri: REDIRECT_URI,
    code_verifier: localStorage.getItem("pkce_verifier"),
  });
  const r = await fetch(TOKEN_URL, { method: "POST", body });
  if (!r.ok) throw new Error("Échec de l'échange de token");
  return (await r.json()).access_token;
}

async function fetchJSON(url, token) {
  const r = await fetch(url, { headers: { Authorization: "Bearer " + token } });
  if (!r.ok) throw new Error("Erreur API Spotify: " + r.status);
  return r.json();
}

async function creerProfil(token) {
  analyse("Lecture de ton profil…");
  $("progress-bar").style.width = "30%";

  const me = await fetchJSON(`${API}/me`, token);
  analyse("Analyse de tes top artistes…");
  $("progress-bar").style.width = "60%";

  const artists = await fetchJSON(`${API}/me/top/artists?limit=20&time_range=medium_term`, token);
  analyse("Analyse de tes top morceaux…");
  $("progress-bar").style.width = "85%";

  const tracks = await fetchJSON(`${API}/me/top/tracks?limit=30&time_range=medium_term`, token);

  const genres = [...new Set(artists.items.flatMap(a => a.genres || []))].slice(0, 20);
  const profil = {
    userId: me.id,
    displayName: me.display_name || "Anonyme",
    image: me.images?.[0]?.url || null,
    country: me.country || "?",
    topArtists: artists.items.map(a => a.id),
    topTracks: tracks.items.map(t => t.id),
    genres,
  };

  await fetch("/api/profile", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(profil),
  });
  // on mémorise l'ID pour actualiser les matchs sans se reconnecter
  localStorage.setItem("at_userId", profil.userId);
  return { profil, artists: artists.items };
}

// ---------- Affichage des jumeaux ----------
let monUserId = null;

async function chargerJumeaux(artistsName) {
  const r = await fetch(`/api/twins?userId=${encodeURIComponent(monUserId)}`);
  if (!r.ok) { show("view-login"); return; }
  const data = await r.json();
  show("view-result");

  // pré-remplir le champ contact
  if (data.myContact !== null) $("contact-input").value = data.myContact;

  $("result-sub").textContent = data.totalUsers > 1
    ? `Parmi ${data.totalUsers} inscrits · top 10 des compatibilités`
    : `Tu es le 1er inscrit ! Reviens quand il y aura du monde, ou partage le site 🔗`;

  const list = $("twins-list");
  list.innerHTML = "";
  if (!data.twins || data.twins.length === 0) {
    list.innerHTML = `<div class="empty">Aucun jumeau trouvé pour l'instant 😢<br>Mais tu es inscrit·e : dès que quelqu'un aux goûts proches arrivera, il apparaîtra ici.<br>Partage le site (surtout à ceux qui écoutent comme toi) !</div>`;
    return;
  }
  data.twins.forEach(t => list.appendChild(carteJumeau(t, artistsName)));
}

function carteJumeau(t, artistsName) {
  const card = document.createElement("div");
  card.className = "twin-card";

  // --- bloc révélation mutuelle ---
  let revealHtml = "";
  if (t.mutual) {
    revealHtml = t.contact
      ? `<div class="twin-contact">💬 Contact : ${escapeHtml(t.contact)}</div>`
      : `<div class="reveal-status reveal-waiting">🤝 Révélation mutuelle ! Mais ${escapeHtml(t.displayName)} n'a pas encore renseigné son contact…</div>`;
  } else if (t.iRevealed) {
    revealHtml = `<div class="reveal-status reveal-waiting">⏳ Tu t'es révélé·e. En attente de ${escapeHtml(t.displayName)}…</div>`;
  } else {
    revealHtml = t.theyRevealed
      ? `<button class="btn-reveal" data-reveal="${t.userId}">🤝 ${escapeHtml(t.displayName)} s'est révélé·e à toi ! Se révéler aussi</button>`
      : `<button class="btn-reveal" data-reveal="${t.userId}">🤝 Se révéler à ${escapeHtml(t.displayName)}</button>`;
  }

  card.innerHTML = `
    ${t.image ? `<img src="${t.image}" alt="">` : `<div class="twin-avatar">🎧</div>`}
    <div class="twin-info">
      <div class="twin-name">${escapeHtml(t.displayName)} <span class="twin-score">🧬 ${t.score}%</span></div>
      <div class="twin-meta">📍 ${escapeHtml(t.country)} · vu le ${new Date(t.updatedAt).toLocaleDateString("fr")}</div>
      ${t.artistsCommuns.length ? `<div class="twin-common">🎵 Artistes en commun : ${t.artistsCommuns.map(id => escapeHtml(artistsName[id] || "?")).join(", ")}</div>` : ""}
      ${t.tracksCommuns.length ? `<div class="twin-common">🎶 ${t.tracksCommuns.length} morceau(x) en commun</div>` : ""}
      ${revealHtml}
    </div>`;

  const btn = card.querySelector("[data-reveal]");
  if (btn) {
    btn.addEventListener("click", async () => {
      btn.disabled = true;
      btn.textContent = "…";
      const r = await fetch("/api/reveal", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ userId: monUserId, targetId: btn.dataset.reveal }),
      });
      const res = await r.json();
      if (res.mutual && !$("contact-input").value.trim()) {
        alert("🎉 Révélation mutuelle ! Renseigne ton contact ci-dessus pour qu'iels puissent te joindre.");
      }
      chargerJumeaux(artistsName);
    });
  }
  return card;
}

function escapeHtml(s) {
  const d = document.createElement("div"); d.textContent = s ?? ""; return d.innerHTML;
}

// ---------- Point d'entrée ----------
(async function init() {
  $("btn-login").addEventListener("click", login);
  $("btn-refresh").addEventListener("click", async () => {
    monUserId = localStorage.getItem("at_userId");
    if (monUserId) await chargerJumeaux(JSON.parse(localStorage.getItem("at_artists") || "{}"));
    else show("view-login");
  });
  $("btn-contact").addEventListener("click", async () => {
    const contact = $("contact-input").value.trim();
    if (!contact) return;
    monUserId = monUserId || localStorage.getItem("at_userId");
    if (!monUserId) return;
    await fetch("/api/contact", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ userId: monUserId, contact }),
    });
    $("contact-saved").classList.remove("hidden");
    setTimeout(() => $("contact-saved").classList.add("hidden"), 2000);
  });

  // compteur d'inscrits visible dès la page d'accueil
  afficherCompteur();

  const token = sessionStorage.getItem("at_token");
  if (token) {
    try {
      const { profil, artists } = await creerProfil(token);
      const artistsName = Object.fromEntries(artists.map(a => [a.id, a.name]));
      localStorage.setItem("at_artists", JSON.stringify(artistsName));
      monUserId = profil.userId;
      analyse("Recherche de tes jumeaux…");
      $("progress-bar").style.width = "100%";
      await chargerJumeaux(artistsName);
      $("me-note").textContent = `Connecté en tant que ${profil.displayName}. Ton profil (top artistes + morceaux uniquement) est enregistré pour le matching.`;
      return;
    } catch (e) { sessionStorage.removeItem("at_token"); }
  }
  show("view-login");
})();

// ---------- Callback OAuth (appelé par callback.html) ----------
window.handleCallback = async function () {
  const params = new URLSearchParams(location.search);
  const code = params.get("code");
  const err = params.get("error");
  if (err || !code) {
    sessionStorage.removeItem("at_token");
    location.replace("/");
    return;
  }
  try {
    const token = await getTokenFromCode(code);
    sessionStorage.setItem("at_token", token);
    location.replace("/");
  } catch {
    location.replace("/?error=auth");
  }
};
