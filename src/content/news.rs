// Actus / bannieres : publiees par le staff, lues par tous (copie locale hors ligne).
use axum::{
    extract::State,
    http::{HeaderMap, StatusCode},
    response::Json,
};
use serde::{Deserialize, Serialize};

use crate::{
    infra::db::Db,
    infra::state::{AppState, NEWS},
};

pub const MAX_NEWS_BODY: usize = 8 * 1024 * 1024;
const MAX_ITEMS: usize = 40;
const MAX_IMG: usize = 600 * 1024;

#[derive(Serialize, Deserialize, Clone)]
pub struct NewsItem {
    pub id: String,
    pub tag: String,
    pub title: String,
    pub text: String,
    pub detail: String,
    #[serde(default)]
    pub img: String,
    // Cadrage de la photo ("x% y%"), voir media::valid_pos.
    #[serde(default, skip_serializing_if = "String::is_empty")]
    pub pos: String,
    pub cls: String,
    #[serde(default)]
    pub pinned: bool,
    // Sondage / questionnaire anonyme (voir polls.rs), facultatif.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub form: Option<crate::content::polls::Form>,
}

#[derive(Serialize)]
pub struct NewsList {
    // null = jamais publie : le front affiche ses actus embarquees.
    pub items: Option<Vec<NewsItem>>,
}

// None = jamais publie : le front garde ses actus embarquees.
pub async fn load_news(db: &Db) -> Option<Vec<NewsItem>> {
    db.load(NEWS).await
}

// Image : data URL base64 d'un format image courant (jamais d'URL externe ni
// de contenu actif type SVG).
fn valid_img(s: &str) -> bool {
    if s.is_empty() {
        return true;
    }
    // Photos embarquees des actus par defaut (static/img/actus).
    if let Some(name) = s
        .strip_prefix("./img/actus/")
        .and_then(|n| n.strip_suffix(".jpg"))
    {
        return !name.is_empty()
            && name
                .chars()
                .all(|c| c.is_ascii_lowercase() || c.is_ascii_digit() || c == '-');
    }
    if s.len() > MAX_IMG {
        return false;
    }
    let Some(b64) = ["jpeg", "png", "webp", "gif"]
        .iter()
        .find_map(|t| s.strip_prefix(&format!("data:image/{t};base64,")))
    else {
        return false;
    };
    b64.chars()
        .all(|c| c.is_ascii_alphanumeric() || c == '+' || c == '/' || c == '=')
}

fn valid_item(n: &NewsItem) -> bool {
    let len = |s: &str, max: usize| s.chars().count() <= max;
    !n.id.is_empty()
        && len(&n.id, 40)
        && n.id
            .chars()
            .all(|c| c.is_ascii_alphanumeric() || c == '-' || c == '_')
        && len(&n.tag, 40)
        && !n.title.trim().is_empty()
        && len(&n.title, 80)
        && len(&n.text, 140)
        && len(&n.detail, 4000)
        && ["s1", "s2", "s3", "s4", "s5", "s6"].contains(&n.cls.as_str())
        && valid_img(&n.img)
        && crate::infra::media::valid_pos(&n.pos)
        && n.form
            .as_ref()
            .is_none_or(crate::content::polls::valid_form)
}

pub async fn news_get(State(state): State<AppState>) -> Json<NewsList> {
    Json(NewsList {
        items: state.news.lock().await.clone(),
    })
}

// Remplace la liste complete (le staff edite la liste cote client).
pub async fn news_put(
    State(state): State<AppState>,
    headers: HeaderMap,
    Json(items): Json<Vec<NewsItem>>,
) -> Result<StatusCode, StatusCode> {
    crate::auth::staff(&state, &headers).await?;
    if items.len() > MAX_ITEMS || !items.iter().all(valid_item) {
        return Err(StatusCode::BAD_REQUEST);
    }
    let ids: Vec<String> = items.iter().map(|n| n.id.clone()).collect();
    {
        let mut news = state.news.lock().await;
        state.db.save(NEWS, &items).await;
        *news = Some(items);
    }
    crate::content::polls::prune(&state, &ids).await;
    Ok(StatusCode::NO_CONTENT)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn img_rules() {
        assert!(valid_img(""));
        assert!(valid_img("data:image/png;base64,iVBORw0KGgo="));
        assert!(!valid_img("data:image/svg+xml;base64,PHN2Zz4="));
        assert!(!valid_img("https://evil.example/x.png"));
        assert!(valid_img("./img/actus/securite.jpg"));
        assert!(!valid_img("./img/actus/../../x.jpg"));
        assert!(!valid_img("./img/actus/x.svg"));
        assert!(!valid_img("data:image/png;base64,\" onerror=alert(1)"));
    }
}
