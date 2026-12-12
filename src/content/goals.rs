// Objectifs collaboratifs : un total collectif a atteindre sur une periode
// (ex. 5000 minutes de radio en 30 jours). La progression est calculee a partir
// des compteurs anonymes (stats.rs) : personne n'est suivi individuellement.
use axum::{
    extract::State,
    http::{HeaderMap, StatusCode},
    response::Json,
};
use serde::{Deserialize, Serialize};

use crate::{
    infra::db::Db,
    infra::state::{AppState, GOALS},
};

// metrique -> (evenement compte, diviseur, unite)
pub const METRICS: &[(&str, &str, u64)] = &[
    ("radio_min", "radio_sec", 60),
    ("seance_done", "seance_done", 1),
    ("hydro_drank", "hydro_drank", 1),
    ("guide_done", "guide_done", 1),
    ("photo_shared", "photo_shared", 1),
    ("quiz_done", "quiz_done", 1),
    ("breath_done", "breath_done", 1),
];
const MAX_GOALS: usize = 20;

#[derive(Serialize, Deserialize, Clone)]
pub struct Goal {
    pub id: String,
    pub title: String,
    pub metric: String,
    pub target: u64,
    pub start: String, // AAAA-MM-JJ inclus
    pub end: String,   // AAAA-MM-JJ inclus
}

#[derive(Serialize)]
pub struct GoalView {
    #[serde(flatten)]
    pub goal: Goal,
    pub progress: u64,
}

pub async fn load_goals(db: &Db) -> Vec<Goal> {
    db.load(GOALS).await.unwrap_or_default()
}

fn valid_day(d: &str) -> bool {
    let b = d.as_bytes();
    d.len() == 10
        && b[4] == b'-'
        && b[7] == b'-'
        && d.chars()
            .enumerate()
            .all(|(i, c)| i == 4 || i == 7 || c.is_ascii_digit())
}

fn valid(g: &Goal) -> bool {
    !g.id.is_empty()
        && g.id.len() <= 40
        && g.id
            .chars()
            .all(|c| c.is_ascii_alphanumeric() || c == '-' || c == '_')
        && !g.title.trim().is_empty()
        && g.title.chars().count() <= 80
        && METRICS.iter().any(|m| m.0 == g.metric)
        && (1..=10_000_000).contains(&g.target)
        && valid_day(&g.start)
        && valid_day(&g.end)
        && g.start <= g.end
}

pub async fn goals_get(
    State(state): State<AppState>,
    headers: HeaderMap,
) -> Result<Json<Vec<GoalView>>, StatusCode> {
    crate::auth::user(&state, &headers).await?;
    let goals = state.goals.lock().await.clone();
    let stats = state.stats.lock().await;
    Ok(Json(
        goals
            .into_iter()
            .map(|g| {
                let (_, ev, div) = METRICS
                    .iter()
                    .find(|m| m.0 == g.metric)
                    .copied()
                    .unwrap_or(("", "", 1));
                let key = format!("{ev}|");
                let raw: u64 = stats
                    .range(g.start.clone()..=g.end.clone())
                    .filter_map(|(_, day)| day.get(&key))
                    .sum();
                GoalView {
                    progress: raw / div,
                    goal: g,
                }
            })
            .collect(),
    ))
}

pub async fn goals_put(
    State(state): State<AppState>,
    headers: HeaderMap,
    Json(items): Json<Vec<Goal>>,
) -> Result<StatusCode, StatusCode> {
    crate::auth::staff(&state, &headers).await?;
    if items.len() > MAX_GOALS || !items.iter().all(valid) {
        return Err(StatusCode::BAD_REQUEST);
    }
    let mut g = state.goals.lock().await;
    state.db.save(GOALS, &items).await;
    *g = items;
    Ok(StatusCode::NO_CONTENT)
}

#[cfg(test)]
mod tests {
    #[test]
    fn days() {
        assert!(super::valid_day("2026-12-09"));
        assert!(!super::valid_day("2026-1-09"));
        assert!(!super::valid_day("../../etc"));
    }
}
