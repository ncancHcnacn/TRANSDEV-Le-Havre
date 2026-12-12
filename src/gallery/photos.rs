// Photos boisson : partage, tirage aleatoire et moderation staff.
// Tout est reserve aux comptes connectes (aucune image publique).
use axum::{
    extract::{Multipart, Path, State},
    http::{header, HeaderMap, HeaderName, StatusCode},
    response::{IntoResponse, Json},
};
use std::path::PathBuf;

use crate::{
    gallery::likes::{toggle_like, LikeState, Likes},
    infra::state::{uid, AppState, LIKES, PHOTOS_DIR},
};

pub const MAX_PHOTO: usize = 5 * 1024 * 1024;
const MAX_PHOTOS: usize = 200;

fn dir() -> PathBuf {
    PathBuf::from(PHOTOS_DIR)
}

fn mime_of(name: &str) -> &'static str {
    match name.rsplit('.').next() {
        Some("png") => "image/png",
        Some("gif") => "image/gif",
        Some("webp") => "image/webp",
        _ => "image/jpeg",
    }
}

fn list_files() -> Vec<String> {
    let mut files: Vec<String> = std::fs::read_dir(dir())
        .ok()
        .map(|rd| {
            rd.filter_map(|e| e.ok())
                .filter_map(|e| e.file_name().into_string().ok())
                .filter(|n| safe_photo_name(n).is_some())
                .collect()
        })
        .unwrap_or_default();
    files.sort(); // noms = horodatage hex : ordre chronologique
    files
}

fn forget_likes(likes: &mut Likes, names: &[String]) {
    for n in names {
        likes.photos.remove(n);
    }
}

pub async fn drink_upload(
    State(state): State<AppState>,
    headers: HeaderMap,
    mut mp: Multipart,
) -> Result<Json<serde_json::Value>, StatusCode> {
    // Seule l'administration publie les photos des rappels hydratation.
    crate::auth::staff(&state, &headers).await?;
    // Theme temporaire facultatif (champ "theme" avant la photo).
    let mut theme = String::new();
    while let Some(field) = mp.next_field().await.map_err(|_| StatusCode::BAD_REQUEST)? {
        if field.name() == Some("theme") {
            theme = field.text().await.map_err(|_| StatusCode::BAD_REQUEST)?;
            if !theme.is_empty() && !crate::gallery::campaigns::open_theme(&state, &theme).await {
                return Err(StatusCode::BAD_REQUEST);
            }
            continue;
        }
        let ctype = field.content_type().unwrap_or("").to_string();
        let ext = match ctype.as_str() {
            "image/jpeg" => "jpg",
            "image/png" => "png",
            "image/gif" => "gif",
            "image/webp" => "webp",
            _ => continue,
        };
        let bytes = field
            .bytes()
            .await
            .map_err(|_| StatusCode::PAYLOAD_TOO_LARGE)?;
        if bytes.is_empty() || bytes.len() > MAX_PHOTO {
            return Err(StatusCode::PAYLOAD_TOO_LARGE);
        }
        let _ = std::fs::create_dir_all(dir());
        let fname = format!("{}.{ext}", uid());
        std::fs::write(dir().join(&fname), &bytes)
            .map_err(|_| StatusCode::INTERNAL_SERVER_ERROR)?;
        crate::gallery::campaigns::tag_media(&state, format!("photo:{fname}"), &theme).await;
        // Garde les MAX_PHOTOS plus recentes (et oublie leurs likes).
        let files = list_files();
        if files.len() > MAX_PHOTOS {
            let old: Vec<String> = files[..files.len() - MAX_PHOTOS].to_vec();
            for n in &old {
                let _ = std::fs::remove_file(dir().join(n));
            }
            let mut likes = state.likes.lock().await;
            forget_likes(&mut likes, &old);
            state.db.save(LIKES, &*likes).await;
            drop(likes);
            let keys: Vec<String> = old.iter().map(|n| format!("photo:{n}")).collect();
            crate::gallery::campaigns::untag_media(&state, &keys).await;
        }
        return Ok(Json(serde_json::json!({ "id": fname })));
    }
    Err(StatusCode::BAD_REQUEST)
}

pub async fn drink_random(
    State(state): State<AppState>,
    headers: HeaderMap,
) -> Result<impl IntoResponse, StatusCode> {
    crate::auth::user(&state, &headers).await?;
    // Photos d'un theme seulement pendant sa periode ; un theme en cours est
    // mis en avant (une fois sur deux).
    let hidden = crate::gallery::campaigns::hidden(&state).await;
    let files: Vec<String> = list_files()
        .into_iter()
        .filter(|n| !hidden.contains(&format!("photo:{n}")))
        .collect();
    let live = crate::gallery::campaigns::live_media(&state).await;
    let themed: Vec<String> = files
        .iter()
        .filter(|n| live.contains(&format!("photo:{n}")))
        .cloned()
        .collect();
    let mut b = [0u8; 8];
    rand_core::RngCore::fill_bytes(&mut rand_core::OsRng, &mut b);
    let r = u64::from_le_bytes(b);
    let pool = if !themed.is_empty() && r % 2 == 0 {
        &themed
    } else {
        &files
    };
    if pool.is_empty() {
        return Err(StatusCode::NOT_FOUND);
    }
    let name = &pool[((r / 2) % pool.len() as u64) as usize];
    // Theme photo affiche sur la photo (pastille cote client).
    let theme = crate::gallery::campaigns::theme_of(&state, &format!("photo:{name}")).await;
    let bytes = tokio::fs::read(dir().join(name))
        .await
        .map_err(|_| StatusCode::NOT_FOUND)?;
    Ok((
        [
            (header::CONTENT_TYPE, mime_of(name).to_string()),
            (HeaderName::from_static("x-photo-id"), name.clone()),
            (HeaderName::from_static("x-photo-theme"), theme),
            (header::CACHE_CONTROL, "no-store".to_string()),
        ],
        bytes,
    ))
}

fn safe_photo_name(id: &str) -> Option<String> {
    if id.len() > 64
        || id.starts_with('.')
        || id.contains("..")
        || !id
            .chars()
            .all(|c| c.is_ascii_alphanumeric() || c == '.' || c == '-' || c == '_')
    {
        return None;
    }
    Some(id.to_string())
}

pub async fn photos_list(
    State(state): State<AppState>,
    headers: HeaderMap,
) -> Result<Json<Vec<String>>, StatusCode> {
    crate::auth::staff(&state, &headers).await?;
    let mut files = list_files();
    files.reverse();
    Ok(Json(files))
}

pub async fn photo_get(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path(id): Path<String>,
) -> Result<impl IntoResponse, StatusCode> {
    crate::auth::user(&state, &headers).await?;
    let name = safe_photo_name(&id).ok_or(StatusCode::BAD_REQUEST)?;
    let bytes = tokio::fs::read(dir().join(&name))
        .await
        .map_err(|_| StatusCode::NOT_FOUND)?;
    Ok((
        [
            (header::CONTENT_TYPE, mime_of(&name)),
            (header::CACHE_CONTROL, "no-store"),
        ],
        bytes,
    ))
}

pub async fn photo_delete(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path(id): Path<String>,
) -> Result<StatusCode, StatusCode> {
    crate::auth::staff(&state, &headers).await?;
    let name = safe_photo_name(&id).ok_or(StatusCode::BAD_REQUEST)?;
    std::fs::remove_file(dir().join(&name)).map_err(|_| StatusCode::NOT_FOUND)?;
    crate::gallery::campaigns::untag_media(&state, &[format!("photo:{name}")]).await;
    let mut likes = state.likes.lock().await;
    forget_likes(&mut likes, &[name]);
    state.db.save(LIKES, &*likes).await;
    Ok(StatusCode::NO_CONTENT)
}

pub async fn photo_like(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path(id): Path<String>,
) -> Result<Json<LikeState>, StatusCode> {
    let me = crate::auth::user(&state, &headers).await?;
    let name = safe_photo_name(&id).ok_or(StatusCode::BAD_REQUEST)?;
    if !dir().join(&name).exists() {
        return Err(StatusCode::NOT_FOUND);
    }
    let mut likes = state.likes.lock().await;
    let st = toggle_like(&mut likes.photos, &name, &me.id);
    state.db.save(LIKES, &*likes).await;
    Ok(Json(st))
}

pub async fn photo_like_state(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path(id): Path<String>,
) -> Result<Json<LikeState>, StatusCode> {
    let me = crate::auth::user(&state, &headers).await?;
    let name = safe_photo_name(&id).ok_or(StatusCode::BAD_REQUEST)?;
    if !dir().join(&name).exists() {
        return Err(StatusCode::NOT_FOUND);
    }
    let likes = state.likes.lock().await;
    let voters = likes.photos.get(&name);
    Ok(Json(LikeState {
        liked: voters.map(|v| v.contains(&me.id)).unwrap_or(false),
        count: voters.map(|v| v.len()).unwrap_or(0),
    }))
}

pub async fn photos_top(
    State(state): State<AppState>,
    headers: HeaderMap,
) -> Result<Json<Vec<PhotoTop>>, StatusCode> {
    crate::auth::user(&state, &headers).await?;
    let hidden = crate::gallery::campaigns::hidden(&state).await;
    let themes = state.media_themes.lock().await.clone();
    let likes = state.likes.lock().await;
    let mut top: Vec<PhotoTop> = likes
        .photos
        .iter()
        .filter(|(id, v)| {
            !v.is_empty()
                && dir().join(id.as_str()).exists()
                && !hidden.contains(&format!("photo:{id}"))
        })
        .map(|(id, v)| PhotoTop {
            id: id.clone(),
            likes: v.len(),
            theme: themes
                .get(&format!("photo:{id}"))
                .cloned()
                .unwrap_or_default(),
        })
        .collect();
    top.sort_by(|a, b| b.likes.cmp(&a.likes).then(b.id.cmp(&a.id)));
    top.truncate(3);
    Ok(Json(top))
}

#[derive(serde::Serialize)]
pub struct PhotoTop {
    pub id: String,
    pub likes: usize,
    #[serde(skip_serializing_if = "String::is_empty")]
    pub theme: String,
}
