// Popups a usage unique : un message publie par le staff, affiche une seule
// fois a chaque destinataire (tout le monde, ou une seule personne), puis
// plus jamais une fois ferme.
use axum::{
    extract::{Path, State},
    http::{HeaderMap, StatusCode},
    response::Json,
};
use serde::{Deserialize, Serialize};

use crate::{
    auth::User,
    infra::db::Db,
    infra::state::{now_secs, uid, AppState, POPUPS},
};

const MAX_POPUPS: usize = 100;

#[derive(Serialize, Deserialize, Clone)]
pub struct Popup {
    pub id: String,
    pub title: String,
    pub text: String,
    // None = tout le monde ; sinon l'identifiant du seul destinataire.
    #[serde(default)]
    pub target: Option<String>,
    // Actu a ouvrir depuis la popup (ex. un sondage), facultatif.
    #[serde(default)]
    pub news: Option<String>,
    pub at: u64,
    // Comptes qui l'ont deja vue (et ne la reverront pas).
    #[serde(default)]
    pub seen: Vec<String>,
}

pub async fn load_popups(db: &Db) -> Vec<Popup> {
    db.load(POPUPS).await.unwrap_or_default()
}

fn for_me(p: &Popup, me: &User) -> bool {
    p.target.as_deref().is_none_or(|t| t == me.id) && !p.seen.contains(&me.id)
}

#[derive(Serialize)]
pub struct PopupView {
    pub id: String,
    pub title: String,
    pub text: String,
    pub news: Option<String>,
}

// GET /api/popups/next : la plus ancienne popup pas encore vue (ou rien).
pub async fn popup_next(
    State(state): State<AppState>,
    headers: HeaderMap,
) -> Result<Json<Option<PopupView>>, StatusCode> {
    let me = crate::auth::user(&state, &headers).await?;
    let list = state.popups.lock().await;
    Ok(Json(list.iter().find(|p| for_me(p, &me)).map(|p| {
        PopupView {
            id: p.id.clone(),
            title: p.title.clone(),
            text: p.text.clone(),
            news: p.news.clone(),
        }
    })))
}

// POST /api/popups/:id/seen : fermee, ne s'affichera plus pour ce compte.
pub async fn popup_seen(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path(id): Path<String>,
) -> Result<StatusCode, StatusCode> {
    let me = crate::auth::user(&state, &headers).await?;
    let mut list = state.popups.lock().await;
    let p = list
        .iter_mut()
        .find(|p| p.id == id)
        .ok_or(StatusCode::NOT_FOUND)?;
    if for_me(p, &me) {
        p.seen.push(me.id);
        state.db.save(POPUPS, &*list).await;
    }
    Ok(StatusCode::NO_CONTENT)
}

#[derive(Serialize)]
pub struct PopupAdmin {
    pub id: String,
    pub title: String,
    pub text: String,
    pub news: Option<String>,
    pub at: u64,
    // Nom affiche du destinataire (None = tout le monde).
    pub target: Option<String>,
    pub seen: usize,
}

// GET /api/popups : liste (staff), avec le nombre de comptes qui l'ont vue.
pub async fn popups_list(
    State(state): State<AppState>,
    headers: HeaderMap,
) -> Result<Json<Vec<PopupAdmin>>, StatusCode> {
    crate::auth::staff(&state, &headers).await?;
    let users = state.users.lock().await;
    let list = state.popups.lock().await;
    Ok(Json(
        list.iter()
            .rev()
            .map(|p| PopupAdmin {
                id: p.id.clone(),
                title: p.title.clone(),
                text: p.text.clone(),
                news: p.news.clone(),
                at: p.at,
                target: p.target.as_ref().map(|t| {
                    users
                        .iter()
                        .find(|u| &u.id == t)
                        .map(|u| u.display.clone())
                        .unwrap_or_else(|| "Compte supprimé".into())
                }),
                seen: p.seen.len(),
            })
            .collect(),
    ))
}

#[derive(Deserialize)]
pub struct PopupPayload {
    pub title: String,
    pub text: String,
    #[serde(default)]
    pub target: Option<String>,
    #[serde(default)]
    pub news: Option<String>,
}

fn valid(p: &PopupPayload) -> bool {
    let len = |s: &str, max: usize| s.chars().count() <= max;
    !p.title.trim().is_empty()
        && len(&p.title, 80)
        && len(&p.text, 500)
        && p.news.as_deref().is_none_or(|n| len(n, 40))
}

// POST /api/popups : creation (staff).
pub async fn popup_create(
    State(state): State<AppState>,
    headers: HeaderMap,
    Json(p): Json<PopupPayload>,
) -> Result<StatusCode, StatusCode> {
    crate::auth::staff(&state, &headers).await?;
    let target = p.target.clone().filter(|t| !t.is_empty());
    if !valid(&p) {
        return Err(StatusCode::BAD_REQUEST);
    }
    if let Some(t) = &target {
        if !state.users.lock().await.iter().any(|u| &u.id == t) {
            return Err(StatusCode::BAD_REQUEST);
        }
    }
    let mut list = state.popups.lock().await;
    if list.len() >= MAX_POPUPS {
        list.remove(0); // la plus ancienne laisse sa place
    }
    list.push(Popup {
        id: uid(),
        title: p.title.trim().to_string(),
        text: p.text.trim().to_string(),
        target,
        news: p.news.filter(|n| !n.is_empty()),
        at: now_secs(),
        seen: Vec::new(),
    });
    state.db.save(POPUPS, &*list).await;
    Ok(StatusCode::CREATED)
}

// DELETE /api/popups/:id (staff).
pub async fn popup_delete(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path(id): Path<String>,
) -> Result<StatusCode, StatusCode> {
    crate::auth::staff(&state, &headers).await?;
    let mut list = state.popups.lock().await;
    let n = list.len();
    list.retain(|p| p.id != id);
    if list.len() == n {
        return Err(StatusCode::NOT_FOUND);
    }
    state.db.save(POPUPS, &*list).await;
    Ok(StatusCode::NO_CONTENT)
}
