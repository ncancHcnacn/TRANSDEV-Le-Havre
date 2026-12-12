// Classement radio partage : cumul anonyme des ecoutes + top 3.
use axum::{
    extract::State,
    http::{HeaderMap, StatusCode},
    response::Json,
};
use serde::{Deserialize, Serialize};
use std::collections::HashMap;

use crate::{
    auth::authed,
    infra::state::{AppState, RADIO},
};

#[derive(Default, Serialize, Deserialize)]
pub struct Store {
    #[serde(default)]
    pub stations: HashMap<String, Station>,
}

#[derive(Serialize, Deserialize, Clone)]
pub struct Station {
    pub name: String,
    pub seconds: u64,
}

#[derive(Deserialize)]
pub struct ListenPayload {
    pub url: String,
    pub name: String,
    pub seconds: u64,
}

#[derive(Serialize)]
pub struct TopEntry {
    pub url: String,
    pub name: String,
    pub seconds: u64,
}

pub async fn radio_top(State(state): State<AppState>) -> Json<Vec<TopEntry>> {
    let store = state.radio.lock().await;
    let mut top: Vec<TopEntry> = store
        .stations
        .iter()
        .map(|(url, s)| TopEntry {
            url: url.clone(),
            name: s.name.clone(),
            seconds: s.seconds,
        })
        .collect();
    top.sort_by(|a, b| b.seconds.cmp(&a.seconds));
    top.truncate(3);
    Json(top)
}

// Cumul reserve aux comptes connectes (evite le gonflage anonyme du top).
pub async fn radio_listen(
    State(state): State<AppState>,
    headers: HeaderMap,
    Json(p): Json<ListenPayload>,
) -> StatusCode {
    if authed(&state, &headers).await.is_none() {
        return StatusCode::UNAUTHORIZED;
    }
    if p.seconds == 0 || p.seconds > 3600 || p.name.is_empty() || p.name.len() > 160 {
        return StatusCode::UNPROCESSABLE_ENTITY;
    }
    if !(p.url.starts_with("http://") || p.url.starts_with("https://")) || p.url.len() > 500 {
        return StatusCode::UNPROCESSABLE_ENTITY;
    }
    let mut store = state.radio.lock().await;
    let entry = store.stations.entry(p.url).or_insert(Station {
        name: p.name.clone(),
        seconds: 0,
    });
    entry.name = p.name;
    entry.seconds = entry.seconds.saturating_add(p.seconds);
    state.db.save(RADIO, &*store).await;
    drop(store);
    crate::content::stats::add(&state, "radio_sec", p.seconds).await;
    StatusCode::NO_CONTENT
}
