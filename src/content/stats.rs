// Statistiques d'usage anonymes : de simples compteurs par jour.
// Rien d'identifiant n'est stocke : seulement "tel evenement, telle cible, tel
// jour, N fois". Exception a l'envoi : les evenements qui font avancer les
// objectifs d'equipe exigent une session (sinon n'importe qui pourrait les
// gonfler) et sont plafonnes par compte et par jour, en memoire seulement.
use axum::{
    extract::State,
    http::{HeaderMap, StatusCode},
    response::Json,
};
use serde::Deserialize;
use std::collections::{BTreeMap, HashMap};

use crate::{
    auth::authed,
    infra::db::Db,
    infra::state::{now_secs, AppState, STATS},
};

// jour (AAAA-MM-JJ) -> "evenement|cible" -> nombre
pub type Stats = BTreeMap<String, BTreeMap<String, u64>>;

const EVENTS: &[&str] = &[
    "banner_view",
    "banner_click",
    "news_open",
    "page_view",
    "guide_open",
    "guide_done",
    "guide_quiz",
    "notif_click",
    "notif_readall",
    "chat_message",
    "hydro_drank",
    "hydro_reminder",
    "seance_start",
    "seance_done",
    "radio_play",
    "photo_shared",
    "quiz_done",
    "breath_done",
    "call_request",
    "call_join",
];
const MAX_BATCH: usize = 100;
// Identifiants d'evenements retenus 2 jours (renvois apres coupure reseau,
// fermeture de l'appli pendant l'envoi...), dans la limite de SEEN_MAX.
const SEEN_SECS: u64 = 2 * 86400;
const SEEN_MAX: usize = 500_000;
// Plafond par compte, par jour et par evenement d'objectif.
const GOAL_CAP: u32 = 30;

// Evenement compte dans un objectif d'equipe (voir goals::METRICS).
fn counts_for_goals(e: &str) -> bool {
    crate::content::goals::METRICS.iter().any(|m| m.1 == e)
}
const KEEP_DAYS: usize = 400;

pub async fn load_stats(db: &Db) -> Stats {
    db.load(STATS).await.unwrap_or_default()
}

#[derive(Deserialize)]
pub struct Event {
    pub e: String,
    #[serde(default)]
    pub r: String,
    // Identifiant aleatoire de l'evenement, tire par le telephone (anti-doublon).
    #[serde(default)]
    pub k: String,
}

fn valid(ev: &Event) -> bool {
    EVENTS.contains(&ev.e.as_str())
        && ev.r.len() <= 40
        && ev
            .r
            .chars()
            .all(|c| c.is_ascii_alphanumeric() || c == '-' || c == '_')
        && ev.k.len() <= 32
        && ev.k.chars().all(|c| c.is_ascii_alphanumeric())
}

// Retire les evenements deja recus (meme identifiant) et retient les nouveaux.
pub fn drop_seen(seen: &mut HashMap<String, u64>, batch: Vec<Event>, now: u64) -> Vec<Event> {
    if seen.len() > SEEN_MAX / 2 {
        seen.retain(|_, t| now.saturating_sub(*t) < SEEN_SECS);
    }
    if seen.len() >= SEEN_MAX {
        seen.clear(); // garde-fou memoire : au pire, un doublon possible
    }
    batch
        .into_iter()
        .filter(|ev| ev.k.is_empty() || seen.insert(ev.k.clone(), now).is_none())
        .collect()
}

pub fn today() -> String {
    // Jour UTC calcule sans dependance (algorithme de Howard Hinnant).
    let days = (crate::infra::state::now_secs() / 86400) as i64;
    let z = days + 719468;
    let era = z.div_euclid(146097);
    let doe = z - era * 146097;
    let yoe = (doe - doe / 1460 + doe / 36524 - doe / 146096) / 365;
    let doy = doe - (365 * yoe + yoe / 4 - yoe / 100);
    let mp = (5 * doy + 2) / 153;
    let d = doy - (153 * mp + 2) / 5 + 1;
    let m = if mp < 10 { mp + 3 } else { mp - 9 };
    let y = yoe + era * 400 + i64::from(m <= 2);
    format!("{y:04}-{m:02}-{d:02}")
}

// POST /api/stats : lot d'evenements anonymes (session exigee seulement pour
// les evenements d'objectif, sans jamais l'enregistrer).
pub async fn stats_post(
    State(state): State<AppState>,
    headers: HeaderMap,
    Json(batch): Json<Vec<Event>>,
) -> StatusCode {
    if batch.len() > MAX_BATCH || !batch.iter().all(valid) {
        return StatusCode::BAD_REQUEST;
    }
    let goal_events = batch.iter().any(|e| counts_for_goals(&e.e));
    let me = if goal_events {
        match authed(&state, &headers).await {
            Some(u) => Some(u.id),
            None => return StatusCode::UNAUTHORIZED,
        }
    } else {
        None
    };
    let date = today();
    let mut batch = drop_seen(&mut *state.stat_seen.lock().await, batch, now_secs());
    if let Some(id) = me {
        let mut caps = state.stat_caps.lock().await;
        caps.retain(|k, _| k.starts_with(&date));
        batch.retain(|ev| {
            if !counts_for_goals(&ev.e) {
                return true;
            }
            let n = caps.entry(format!("{date}|{id}|{}", ev.e)).or_default();
            *n += 1;
            *n <= GOAL_CAP
        });
    }
    let mut s = state.stats.lock().await;
    let day = s.entry(date).or_default();
    for ev in batch {
        *day.entry(format!("{}|{}", ev.e, ev.r)).or_default() += 1;
    }
    while s.len() > KEEP_DAYS {
        let first = s.keys().next().cloned().unwrap_or_default();
        s.remove(&first);
    }
    state.db.save(STATS, &*s).await;
    StatusCode::NO_CONTENT
}

// Ajout direct cote serveur (ex. secondes de radio deja recues par une route
// authentifiee) : on n'en garde que le total du jour, sans l'auteur.
pub async fn add(state: &AppState, event: &str, n: u64) {
    let mut s = state.stats.lock().await;
    *s.entry(today())
        .or_default()
        .entry(format!("{event}|"))
        .or_default() += n;
    state.db.save(STATS, &*s).await;
}

// GET /api/stats : reserve au staff.
pub async fn stats_get(
    State(state): State<AppState>,
    headers: HeaderMap,
) -> Result<Json<Stats>, StatusCode> {
    crate::auth::staff(&state, &headers).await?;
    Ok(Json(state.stats.lock().await.clone()))
}

#[cfg(test)]
mod tests {
    #[test]
    fn resent_events_count_once() {
        let ev = |k: &str| super::Event {
            e: "quiz_done".into(),
            r: String::new(),
            k: k.into(),
        };
        let mut seen = std::collections::HashMap::new();
        let first = super::drop_seen(&mut seen, vec![ev("a1"), ev("b2"), ev("b2")], 100);
        assert_eq!(first.len(), 2);
        let again = super::drop_seen(&mut seen, vec![ev("a1"), ev("c3"), ev("")], 200);
        assert_eq!(
            again.iter().map(|e| e.k.as_str()).collect::<Vec<_>>(),
            ["c3", ""]
        );
    }

    #[test]
    fn day_format() {
        let d = super::today();
        assert_eq!(d.len(), 10);
        assert_eq!(&d[4..5], "-");
    }
}
