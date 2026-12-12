// Etat partage : types persistants, chargement/sauvegarde JSON, constantes.
use rand_core::{OsRng, RngCore};
use std::{collections::HashMap, sync::Arc};
use tokio::sync::Mutex;

use crate::{
    auth::{Session, User},
    content::guides::Guide,
    content::news::NewsItem,
    content::radio::Store,
    gallery::likes::Likes,
    gallery::videos::VideoMeta,
    infra::db::{Coll, Db, Shape},
    messaging::chat::Message,
};

// Collections enregistrees en base (voir db.rs) ; `file` = ancien fichier
// JSON, importe une fois au premier demarrage avec la base.
const fn coll(table: &'static str, file: &'static str, shape: Shape) -> Coll {
    Coll { table, file, shape }
}
pub const USERS: Coll = coll("users", "data/users.json", Shape::List);
// Sessions indexees par empreinte du jeton.
pub const SESSIONS: Coll = coll("sessions", "data/sessions-v2.json", Shape::Map);
pub const CHAT: Coll = coll("messages", "data/chat.json", Shape::List);
pub const CONVS: Coll = coll("convs", "data/convs.json", Shape::List);
pub const ALERTS: Coll = coll("alerts", "data/alerts.json", Shape::Map);
pub const VAULTS: Coll = coll("vaults", "data/vaults.json", Shape::Map);
pub const VIDEOS: Coll = coll("videos", "data/videos.json", Shape::List);
pub const LIKES: Coll = coll("likes", "data/likes.json", Shape::Map2);
pub const NEWS: Coll = coll("news", "data/news.json", Shape::List);
pub const GUIDES: Coll = coll("guides", "data/guides.json", Shape::List);
pub const GOALS: Coll = coll("goals", "data/goals.json", Shape::List);
pub const STATS: Coll = coll("stats", "data/stats.json", Shape::Map2);
pub const READS: Coll = coll("reads", "data/reads.json", Shape::Map2);
pub const TICKETS: Coll = coll("tickets", "data/tickets.json", Shape::List);
pub const RADIO: Coll = coll("radio", "data/radio.json", Shape::Map2);
pub const POPUPS: Coll = coll("popups", "data/popups.json", Shape::List);
pub const ANSWERS: Coll = coll("answers", "data/answers.json", Shape::Map);
pub const SUGGESTIONS: Coll = coll("suggestions", "data/suggestions.json", Shape::List);
pub const CAMPAIGNS: Coll = coll("campaigns", "data/campaigns.json", Shape::List);
pub const MEDIA_THEMES: Coll = coll("media_themes", "data/media_themes.json", Shape::Map);
pub const ALL: &[Coll] = &[
    USERS,
    SESSIONS,
    CHAT,
    CONVS,
    ALERTS,
    VAULTS,
    VIDEOS,
    LIKES,
    NEWS,
    GUIDES,
    GOALS,
    STATS,
    READS,
    TICKETS,
    RADIO,
    POPUPS,
    ANSWERS,
    SUGGESTIONS,
    CAMPAIGNS,
    MEDIA_THEMES,
];
// Fichiers (photos, videos) : restent dans le volume de donnees.
pub const PHOTOS_DIR: &str = "data/photos";
pub const VIDEOS_DIR: &str = "data/videos";
pub const GUIDE_MEDIA_DIR: &str = "data/guide-media";
// Ancien fichier de sessions (jetons en clair) : supprime au demarrage.
pub const OLD_SESSIONS_PATH: &str = "data/sessions.json";

// (fil, nom affiche, expiration en secondes)
// (echecs, bloque_jusqu_a, dernier_echec)
pub type LoginFail = (u32, u64, u64);
pub type Typing = (String, String, u64);

#[derive(Clone)]
pub struct AppState {
    pub db: Db,
    pub radio: Arc<Mutex<Store>>,
    pub users: Arc<Mutex<Vec<User>>>,
    pub sessions: Arc<Mutex<HashMap<String, Session>>>,
    // Toujours verrouiller `convs` avant `messages`.
    pub convs: Arc<Mutex<Vec<crate::messaging::chat::Conv>>>,
    pub messages: Arc<Mutex<Vec<Message>>>,
    pub videos: Arc<Mutex<Vec<VideoMeta>>>,
    pub likes: Arc<Mutex<Likes>>,
    // None = jamais publie : le front garde ses actus embarquees.
    pub news: Arc<Mutex<Option<Vec<NewsItem>>>>,
    pub guides: Arc<Mutex<Option<Vec<Guide>>>>,
    pub goals: Arc<Mutex<Vec<crate::content::goals::Goal>>>,
    pub stats: Arc<Mutex<crate::content::stats::Stats>>,
    pub reads: Arc<Mutex<crate::messaging::notifs::Reads>>,
    // "en train d'ecrire" : cle fil|utilisateur -> (fil, nom affiche, expiration)
    pub typing: Arc<Mutex<HashMap<String, Typing>>>,
    pub tickets: Arc<Mutex<Vec<crate::content::tickets::Ticket>>>,
    // Echecs de connexion (memoire seulement) : cle -> (echecs, bloque_jusqu_a, dernier_echec).
    pub login_fails: Arc<Mutex<HashMap<String, LoginFail>>>,
    // Plafond quotidien des evenements comptes dans les objectifs, par compte
    // (memoire seulement, jamais ecrit) : "jour|compte|evenement" -> nombre.
    pub stat_caps: Arc<Mutex<HashMap<String, u32>>>,
    // Identifiants d'evenements deja comptes (avec l'heure) : un lot renvoye
    // par le telephone n'est pas compte deux fois.
    pub stat_seen: Arc<Mutex<HashMap<String, u64>>>,
    // Appels video : demandes et mise en relation (memoire seulement).
    pub calls: Arc<Mutex<crate::messaging::calls::Calls>>,
    pub popups: Arc<Mutex<Vec<crate::content::popups::Popup>>>,
    // Themes temporaires et medias rattaches (voir campaigns.rs).
    // Toujours verrouiller `campaigns` avant `media_themes`.
    pub campaigns: Arc<Mutex<Vec<crate::gallery::campaigns::Campaign>>>,
    pub media_themes: Arc<Mutex<crate::gallery::campaigns::MediaThemes>>,
    pub answers: Arc<Mutex<crate::content::polls::Answers>>,
    pub suggestions: Arc<Mutex<Vec<crate::content::suggestions::Suggestion>>>,
    // Alertes email du staff (adresses) et boite d'envoi de demonstration.
    pub alerts: Arc<Mutex<crate::messaging::alerts::Alerts>>,
    pub outbox: Arc<Mutex<Vec<crate::messaging::alerts::Email>>>,
    // Coffres de cle (code de messagerie), voir vault.rs.
    pub vaults: Arc<Mutex<crate::messaging::vault::Vaults>>,
}

pub fn now_secs() -> u64 {
    std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map(|d| d.as_secs())
        .unwrap_or(0)
}

// Hex aleatoire cryptographique (n octets).
pub fn random_hex(n: usize) -> String {
    let mut b = vec![0u8; n];
    OsRng.fill_bytes(&mut b);
    b.iter().map(|x| format!("{x:02x}")).collect()
}

// Identifiant unique : horodatage (tri chronologique) + alea (pas de collision
// meme pour deux creations dans la meme nanoseconde).
pub fn uid() -> String {
    let nanos = std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map(|d| d.as_nanos())
        .unwrap_or(0);
    format!("{nanos:x}{}", random_hex(4))
}
