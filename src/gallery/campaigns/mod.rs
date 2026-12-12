// Themes temporaires (campagnes) : Noel, Octobre rose, Novembre bleu...
// Le staff choisit le nom, la couleur et la periode. Les photos des rappels et
// les videos d'exercices envoyees pour un theme ne sont montrees que pendant sa
// periode. A la fin, le staff peut telecharger leur archive (.tar) ; GRACE_DAYS
// jours apres la fin, ces medias sont supprimes du serveur. Le theme reste
// (couleur des actus qui le citent) jusqu'a ce que le staff le supprime.
use crate::{
    infra::db::Db,
    infra::state::{
        now_secs, uid, AppState, CAMPAIGNS, LIKES, MEDIA_THEMES, PHOTOS_DIR, VIDEOS, VIDEOS_DIR,
    },
};
use axum::{
    extract::{Path, State},
    http::{header, HeaderMap, StatusCode},
    response::{IntoResponse, Json},
};
use serde::{Deserialize, Serialize};
use std::{
    collections::{HashMap, HashSet},
    io::{Read, Write},
};

mod archive;
pub use archive::*;

pub const GRACE_DAYS: u64 = 14;

const MAX_CAMPAIGNS: usize = 50;

const MAX_SPAN: u64 = 366 * 86400;

#[derive(Serialize, Deserialize, Clone)]
pub struct Campaign {
    #[serde(default)]
    pub id: String,
    pub name: String,
    pub color: String,
    // Secondes : debut inclus, fin exclue (lendemain du dernier jour, 0 h).
    pub start: u64,
    pub end: u64,
    // Medias supprimes (delai de grace depasse).
    #[serde(default)]
    pub purged: bool,
}

// Medias rattaches a un theme : "photo:<fichier>" ou "video:<id>" -> id du theme.
pub type MediaThemes = HashMap<String, String>;

pub async fn load_campaigns(db: &Db) -> Vec<Campaign> {
    db.load(CAMPAIGNS).await.unwrap_or_default()
}

pub async fn load_media_themes(db: &Db) -> MediaThemes {
    db.load(MEDIA_THEMES).await.unwrap_or_default()
}

pub fn valid_color(c: &str) -> bool {
    c.len() == 7 && c.starts_with('#') && c[1..].bytes().all(|b| b.is_ascii_hexdigit())
}

fn valid(c: &Campaign) -> bool {
    let name = c.name.trim();
    !name.is_empty()
        && name.chars().count() <= 40
        && !name.chars().any(char::is_control)
        && valid_color(&c.color)
        && c.start < c.end
        && c.end - c.start <= MAX_SPAN
}

pub fn active(c: &Campaign, now: u64) -> bool {
    !c.purged && c.start <= now && now < c.end
}

// Theme qui accepte encore des envois (pas termine).
pub async fn open_theme(state: &AppState, id: &str) -> bool {
    let now = now_secs();
    state
        .campaigns
        .lock()
        .await
        .iter()
        .any(|c| c.id == id && !c.purged && now < c.end)
}

// Medias a cacher aux conducteurs : rattaches a un theme hors de sa periode.
pub async fn hidden(state: &AppState) -> HashSet<String> {
    let now = now_secs();
    let live: HashSet<String> = state
        .campaigns
        .lock()
        .await
        .iter()
        .filter(|c| active(c, now))
        .map(|c| c.id.clone())
        .collect();
    state
        .media_themes
        .lock()
        .await
        .iter()
        .filter(|(_, t)| !live.contains(*t))
        .map(|(k, _)| k.clone())
        .collect()
}

// Theme d'un media ("photo:<fichier>", "video:<id>"), vide sinon.
pub async fn theme_of(state: &AppState, key: &str) -> String {
    state
        .media_themes
        .lock()
        .await
        .get(key)
        .cloned()
        .unwrap_or_default()
}

// Medias d'un theme en cours (mis en avant dans les rappels).
pub async fn live_media(state: &AppState) -> HashSet<String> {
    let now = now_secs();
    let live: HashSet<String> = state
        .campaigns
        .lock()
        .await
        .iter()
        .filter(|c| active(c, now))
        .map(|c| c.id.clone())
        .collect();
    state
        .media_themes
        .lock()
        .await
        .iter()
        .filter(|(_, t)| live.contains(*t))
        .map(|(k, _)| k.clone())
        .collect()
}

pub async fn tag_media(state: &AppState, key: String, theme: &str) {
    if theme.is_empty() {
        return;
    }
    let mut m = state.media_themes.lock().await;
    m.insert(key, theme.to_string());
    state.db.save(MEDIA_THEMES, &*m).await;
}

pub async fn untag_media(state: &AppState, keys: &[String]) {
    let mut m = state.media_themes.lock().await;
    if keys.iter().fold(false, |ch, k| m.remove(k).is_some() || ch) {
        state.db.save(MEDIA_THEMES, &*m).await;
    }
}

#[derive(Serialize)]
pub struct CampaignList {
    pub items: Vec<Campaign>,
    pub grace_days: u64,
    // Staff seulement : medias rattaches (compteurs, pastilles).
    #[serde(skip_serializing_if = "Option::is_none")]
    pub media: Option<MediaThemes>,
}

// GET /api/campaigns : tout compte (couleurs des actus) ; medias pour le staff.
pub async fn campaigns_get(
    State(state): State<AppState>,
    headers: HeaderMap,
) -> Result<Json<CampaignList>, StatusCode> {
    let me = crate::auth::user(&state, &headers).await?;
    let items = state.campaigns.lock().await.clone();
    let media = if me.role == "staff" {
        Some(state.media_themes.lock().await.clone())
    } else {
        None
    };
    Ok(Json(CampaignList {
        items,
        grace_days: GRACE_DAYS,
        media,
    }))
}

// POST /api/campaigns : creer (sans id) ou modifier un theme (staff).
pub async fn campaign_save(
    State(state): State<AppState>,
    headers: HeaderMap,
    Json(mut c): Json<Campaign>,
) -> Result<Json<Campaign>, StatusCode> {
    crate::auth::staff(&state, &headers).await?;
    c.name = c.name.trim().to_string();
    if !valid(&c) {
        return Err(StatusCode::BAD_REQUEST);
    }
    let mut list = state.campaigns.lock().await;
    if c.id.is_empty() {
        if list.len() >= MAX_CAMPAIGNS {
            return Err(StatusCode::CONFLICT);
        }
        c.id = uid();
        c.purged = false;
        list.push(c.clone());
    } else {
        let cur = list
            .iter_mut()
            .find(|x| x.id == c.id)
            .ok_or(StatusCode::NOT_FOUND)?;
        c.purged = cur.purged;
        *cur = c.clone();
    }
    state.db.save(CAMPAIGNS, &*list).await;
    Ok(Json(c))
}

// DELETE /api/campaigns/:id : le theme et ses medias, tout de suite (staff).
pub async fn campaign_delete(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path(id): Path<String>,
) -> Result<StatusCode, StatusCode> {
    crate::auth::staff(&state, &headers).await?;
    {
        let mut list = state.campaigns.lock().await;
        let n = list.len();
        list.retain(|c| c.id != id);
        if list.len() == n {
            return Err(StatusCode::NOT_FOUND);
        }
        state.db.save(CAMPAIGNS, &*list).await;
    }
    delete_media(&state, &id).await;
    Ok(StatusCode::NO_CONTENT)
}

// Supprime les photos et videos d'un theme (fichiers, fiches, likes).
async fn delete_media(state: &AppState, theme: &str) -> usize {
    let keys: Vec<String> = state
        .media_themes
        .lock()
        .await
        .iter()
        .filter(|(_, t)| t.as_str() == theme)
        .map(|(k, _)| k.clone())
        .collect();
    if keys.is_empty() {
        return 0;
    }
    let mut photos = vec![];
    let mut video_ids = vec![];
    for k in &keys {
        if let Some(n) = k.strip_prefix("photo:") {
            photos.push(n.to_string());
        } else if let Some(id) = k.strip_prefix("video:") {
            video_ids.push(id.to_string());
        }
    }
    for n in &photos {
        let _ = tokio::fs::remove_file(format!("{PHOTOS_DIR}/{n}")).await;
    }
    {
        let mut videos = state.videos.lock().await;
        let before = videos.len();
        videos.retain(|v| {
            if video_ids.contains(&v.id) {
                let _ = std::fs::remove_file(format!("{VIDEOS_DIR}/{}.{}", v.id, v.ext));
                false
            } else {
                true
            }
        });
        if videos.len() != before {
            state.db.save(VIDEOS, &*videos).await;
        }
    }
    {
        let mut likes = state.likes.lock().await;
        photos.iter().for_each(|n| {
            likes.photos.remove(n);
        });
        video_ids.iter().for_each(|id| {
            likes.videos.remove(id);
        });
        state.db.save(LIKES, &*likes).await;
    }
    untag_media(state, &keys).await;
    keys.len()
}

// Toutes les heures : medias des themes termines depuis GRACE_DAYS supprimes,
// archives telechargees de plus d'une heure effacees.
pub async fn purge_loop(state: AppState) {
    let mut tick = tokio::time::interval(std::time::Duration::from_secs(3600));
    loop {
        tick.tick().await;
        let now = now_secs();
        let due: Vec<String> = state
            .campaigns
            .lock()
            .await
            .iter()
            .filter(|c| !c.purged && now > c.end + GRACE_DAYS * 86400)
            .map(|c| c.id.clone())
            .collect();
        for id in due {
            let n = delete_media(&state, &id).await;
            let mut list = state.campaigns.lock().await;
            if let Some(c) = list.iter_mut().find(|c| c.id == id) {
                c.purged = true;
                tracing::info!("theme « {} » termine : {n} media(s) supprime(s)", c.name);
            }
            state.db.save(CAMPAIGNS, &*list).await;
        }
        clean_archives(3600);
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn rules_and_tar_header() {
        let c = |s, e| Campaign {
            id: "x".into(),
            name: "Noël".into(),
            color: "#1B7F3B".into(),
            start: s,
            end: e,
            purged: false,
        };
        assert!(valid(&c(10, 20)) && !valid(&c(20, 10)) && !valid(&c(0, MAX_SPAN + 1)));
        assert!(active(&c(10, 20), 10) && !active(&c(10, 20), 20) && !active(&c(10, 20), 9));
        assert!(valid_color("#aBc123") && !valid_color("red") && !valid_color("#12345g"));
        let h = tar_header("photos/a.jpg", 1234, 0);
        assert_eq!(&h[257..262], b"ustar");
        assert_eq!(&h[124..135], format!("{:011o}", 1234).as_bytes());
        let sum: u32 = h
            .iter()
            .enumerate()
            .map(|(i, &b)| {
                if (148..156).contains(&i) {
                    b' ' as u32
                } else {
                    b as u32
                }
            })
            .sum();
        assert_eq!(&h[148..154], format!("{sum:06o}").as_bytes());
    }
}
