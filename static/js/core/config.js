// Configuration d'execution : web (meme origine) ou app mobile (Capacitor).
//
// Sur le web, l'API est servie par le meme serveur : chemins relatifs.
// Dans l'app native, la page est embarquee (capacitor://localhost ou
// https://localhost) : il faut l'adresse complete du serveur, reglable depuis
// l'ecran de connexion et memorisee sur le telephone.

// Capacitor injecte window.Capacitor dans la WebView native.
export const isNative = !!(window.Capacitor && typeof window.Capacitor.isNativePlatform === "function" && window.Capacitor.isNativePlatform());

// Adresse par defaut du serveur pour l'app (a adapter avant la demo).
const DEFAULT_NATIVE_API = "https://mon-espace.example.org";

const API_KEY = "monespace-api-base";

export function apiBase() {
  if (!isNative) return "";
  try { return localStorage.getItem(API_KEY) || DEFAULT_NATIVE_API; } catch { return DEFAULT_NATIVE_API; }
}

export function setApiBase(url) {
  const clean = String(url || "").trim().replace(/\/+$/, "");
  try {
    if (clean) localStorage.setItem(API_KEY, clean);
    else localStorage.removeItem(API_KEY);
  } catch { /* ignore */ }
}

export const apiUrl = (path) => apiBase() + path;
