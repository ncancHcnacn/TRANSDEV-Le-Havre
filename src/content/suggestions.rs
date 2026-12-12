// Boite a suggestions anonyme : il faut un compte pour deposer (limite les
// abus), mais l'auteur n'est jamais enregistre, et la date est arrondie au jour.
use axum::{
    extract::{Path, State},
    http::{HeaderMap, StatusCode},
    response::Json,
};
use serde::{Deserialize, Serialize};

use crate::{
    content::stats::today,
    infra::db::Db,
    infra::state::{random_hex, AppState, SUGGESTIONS},
};

const MAX_KEPT: usize = 500;
const PER_DAY: u32 = 5;

#[derive(Serialize, Deserialize, Clone)]
pub struct Suggestion {
    pub id: String,
    pub text: String,
    pub day: String, // AAAA-MM-JJ, sans heure
}

pub async fn load_suggestions(db: &Db) -> Vec<Suggestion> {
    db.load(SUGGESTIONS).await.unwrap_or_default()
}

#[derive(Deserialize)]
pub struct SuggestionPayload {
    pub text: String,
}

// POST /api/suggestions : depot anonyme (5 par jour et par compte, compteur
// en memoire seulement).
pub async fn suggestion_post(
    State(state): State<AppState>,
    headers: HeaderMap,
    Json(p): Json<SuggestionPayload>,
) -> Result<StatusCode, StatusCode> {
    let me = crate::auth::user(&state, &headers).await?;
    let text = p.text.trim();
    let n = text.chars().count();
    if !(3..=1000).contains(&n) {
        return Err(StatusCode::BAD_REQUEST);
    }
    let date = today();
    {
        let mut caps = state.stat_caps.lock().await;
        caps.retain(|k, _| k.starts_with(&date));
        let c = caps
            .entry(format!("{date}|{}|suggestion", me.id))
            .or_default();
        if *c >= PER_DAY {
            return Err(StatusCode::TOO_MANY_REQUESTS);
        }
        *c += 1;
    }
    let mut list = state.suggestions.lock().await;
    if list.len() >= MAX_KEPT {
        list.remove(0);
    }
    list.push(Suggestion {
        id: random_hex(8), // aleatoire : uid() trahirait l'heure exacte
        text: text.to_string(),
        day: date,
    });
    state.db.save(SUGGESTIONS, &*list).await;
    Ok(StatusCode::CREATED)
}

// GET /api/suggestions : lecture (staff), plus recentes d'abord.
pub async fn suggestions_list(
    State(state): State<AppState>,
    headers: HeaderMap,
) -> Result<Json<Vec<Suggestion>>, StatusCode> {
    crate::auth::staff(&state, &headers).await?;
    let mut list = state.suggestions.lock().await.clone();
    list.reverse();
    Ok(Json(list))
}

// DELETE /api/suggestions/:id (staff) : suggestion traitee.
pub async fn suggestion_delete(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path(id): Path<String>,
) -> Result<StatusCode, StatusCode> {
    crate::auth::staff(&state, &headers).await?;
    let mut list = state.suggestions.lock().await;
    let n = list.len();
    list.retain(|s| s.id != id);
    if list.len() == n {
        return Err(StatusCode::NOT_FOUND);
    }
    state.db.save(SUGGESTIONS, &*list).await;
    Ok(StatusCode::NO_CONTENT)
}
