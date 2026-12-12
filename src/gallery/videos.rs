// Videotheque d'exercices : upload staff, lecture et likes.
use axum::{
    extract::{Multipart, Path, Query, State},
    http::{HeaderMap, StatusCode},
    response::{IntoResponse, Json},
};
use serde::{Deserialize, Serialize};

use crate::{
    gallery::likes::{toggle_like, LikeState},
    infra::state::{AppState, LIKES, VIDEOS, VIDEOS_DIR},
};

// Plus lourde qu'avant : la video est compressee automatiquement apres l'envoi.
pub const MAX_VIDEO: usize = 500 * 1024 * 1024;

#[derive(Serialize, Deserialize, Clone)]
pub struct VideoMeta {
    pub id: String,
    pub exercise: String,
    pub name: String,
    pub ext: String,
    // Cadrage ("x% y%") : zone gardee quand la video remplit l'ecran.
    #[serde(default)]
    pub pos: String,
}

#[derive(Deserialize)]
pub struct VideoQuery {
    pub exercise: Option<String>,
    // Administration : aussi les videos d'un theme hors de sa periode.
    #[serde(default)]
    pub all: bool,
}

#[derive(Serialize)]
pub struct VideoInfo {
    pub id: String,
    pub exercise: String,
    pub name: String,
    pub likes: usize,
    pub pos: String,
    // Theme temporaire (vide : toute l'annee).
    pub theme: String,
}

pub async fn videos_list(
    State(state): State<AppState>,
    headers: HeaderMap,
    Query(q): Query<VideoQuery>,
) -> Result<Json<Vec<VideoInfo>>, StatusCode> {
    let me = crate::auth::user(&state, &headers).await?;
    let hidden = if q.all && me.role == "staff" {
        Default::default()
    } else {
        crate::gallery::campaigns::hidden(&state).await
    };
    let themes = state.media_themes.lock().await.clone();
    let videos = state.videos.lock().await;
    let likes = state.likes.lock().await;
    let out: Vec<VideoInfo> = videos
        .iter()
        .filter(|v| {
            q.exercise
                .as_deref()
                .map(|e| e == v.exercise)
                .unwrap_or(true)
                && !hidden.contains(&format!("video:{}", v.id))
        })
        .map(|v| VideoInfo {
            id: v.id.clone(),
            exercise: v.exercise.clone(),
            name: v.name.clone(),
            pos: v.pos.clone(),
            theme: themes
                .get(&format!("video:{}", v.id))
                .cloned()
                .unwrap_or_default(),
            likes: likes.videos.get(&v.id).map(|l| l.len()).unwrap_or(0),
        })
        .collect();
    Ok(Json(out))
}

pub async fn video_upload(
    State(state): State<AppState>,
    headers: HeaderMap,
    mut mp: Multipart,
) -> Result<Json<serde_json::Value>, StatusCode> {
    crate::auth::staff(&state, &headers).await?;
    // Fichier ecrit au fil de l'eau (jamais entier en memoire).
    let _ = tokio::fs::create_dir_all(VIDEOS_DIR).await;
    let id = crate::infra::state::uid();
    let mut exercise = String::new();
    let mut theme = String::new();
    let mut file: Option<(&'static str, String)> = None;
    let tmp = std::path::PathBuf::from(format!("{VIDEOS_DIR}/.{id}.part"));
    // Envoi refuse : le fichier partiel est efface.
    let fail = |code: StatusCode| {
        let t = tmp.clone();
        async move {
            let _ = tokio::fs::remove_file(t).await;
            Err(code)
        }
    };
    while let Some(mut field) = mp.next_field().await.map_err(|_| StatusCode::BAD_REQUEST)? {
        if field.name().unwrap_or("") == "exercise" {
            exercise = field.text().await.map_err(|_| StatusCode::BAD_REQUEST)?;
        } else if field.name().unwrap_or("") == "theme" {
            theme = field.text().await.map_err(|_| StatusCode::BAD_REQUEST)?;
            if !theme.is_empty() && !crate::gallery::campaigns::open_theme(&state, &theme).await {
                return fail(StatusCode::BAD_REQUEST).await;
            }
        } else if field.file_name().is_some() && file.is_none() {
            let ext = match field.content_type().unwrap_or("video/mp4") {
                "video/webm" => "webm",
                "video/quicktime" => "mov",
                t if t.starts_with("video/") => "mp4",
                _ => return Err(StatusCode::UNSUPPORTED_MEDIA_TYPE),
            };
            let oname = field.file_name().unwrap_or("video").to_string();
            match crate::content::guides::write_field(&mut field, &tmp, MAX_VIDEO).await {
                Ok(n) if n > 0 => file = Some((ext, oname)),
                Ok(_) => return fail(StatusCode::BAD_REQUEST).await,
                Err(code) => return fail(code).await,
            }
        }
    }
    let exercise = exercise.trim().to_string();
    let Some((ext, oname)) = file else {
        return Err(StatusCode::BAD_REQUEST);
    };
    if exercise.is_empty()
        || exercise.len() > 40
        || !exercise.chars().all(|c| c.is_ascii_lowercase() || c == '-')
    {
        return fail(StatusCode::BAD_REQUEST).await;
    }
    tokio::fs::rename(
        format!("{VIDEOS_DIR}/.{id}.part"),
        format!("{VIDEOS_DIR}/{id}.{ext}"),
    )
    .await
    .map_err(|_| StatusCode::INTERNAL_SERVER_ERROR)?;
    let meta = VideoMeta {
        id: id.clone(),
        exercise,
        name: oname.chars().filter(|c| !c.is_control()).take(80).collect(),
        ext: ext.into(),
        pos: String::new(),
    };
    let mut videos = state.videos.lock().await;
    videos.push(meta);
    state.db.save(VIDEOS, &*videos).await;
    drop(videos);
    crate::gallery::campaigns::tag_media(&state, format!("video:{id}"), &theme).await;
    compress_later(state.clone(), id.clone(), ext.to_string());
    Ok(Json(serde_json::json!({ "id": id })))
}

// Compression en arriere-plan (voir media.rs) ; .mov/.webm -> .mp4.
fn compress_later(state: AppState, id: String, ext: String) {
    tokio::spawn(async move {
        let src = std::path::PathBuf::from(format!("{VIDEOS_DIR}/{id}.{ext}"));
        let out = std::path::PathBuf::from(format!("{VIDEOS_DIR}/{id}.mp4"));
        if !crate::infra::media::shrink(&src, &out).await || ext == "mp4" {
            return;
        }
        let mut videos = state.videos.lock().await;
        match videos.iter_mut().find(|v| v.id == id) {
            Some(v) => {
                v.ext = "mp4".into();
                state.db.save(VIDEOS, &*videos).await;
                let _ = tokio::fs::remove_file(&src).await;
            }
            // Supprimee pendant la compression.
            None => {
                let _ = tokio::fs::remove_file(&out).await;
            }
        }
    });
}

pub async fn video_file(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path(id): Path<String>,
    req: axum::extract::Request,
) -> Result<axum::response::Response, StatusCode> {
    use tower::ServiceExt;
    crate::auth::user(&state, &headers).await?;
    let meta = state
        .videos
        .lock()
        .await
        .iter()
        .find(|v| v.id == id)
        .cloned()
        .ok_or(StatusCode::NOT_FOUND)?;
    // Lecture en flux, par morceaux (Range) : jamais la video entiere en memoire.
    let path = format!("{VIDEOS_DIR}/{}.{}", meta.id, meta.ext);
    if !std::path::Path::new(&path).is_file() {
        return Err(StatusCode::NOT_FOUND);
    }
    let res = tower_http::services::ServeFile::new(path)
        .oneshot(req)
        .await
        .map_err(|_| StatusCode::INTERNAL_SERVER_ERROR)?;
    // Ni cache ni proposition d'enregistrement : la video se lit dans l'appli.
    let mut res = res.into_response();
    let h = res.headers_mut();
    h.insert(
        axum::http::header::CACHE_CONTROL,
        axum::http::HeaderValue::from_static("private, no-store"),
    );
    h.insert(
        axum::http::header::CONTENT_DISPOSITION,
        axum::http::HeaderValue::from_static("inline"),
    );
    Ok(res)
}

#[derive(Deserialize)]
pub struct PosBody {
    pub pos: String,
}

// Cadrage d'une video (staff).
pub async fn video_pos(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path(id): Path<String>,
    Json(b): Json<PosBody>,
) -> Result<StatusCode, StatusCode> {
    crate::auth::staff(&state, &headers).await?;
    if !crate::infra::media::valid_pos(&b.pos) {
        return Err(StatusCode::BAD_REQUEST);
    }
    let mut videos = state.videos.lock().await;
    let v = videos
        .iter_mut()
        .find(|v| v.id == id)
        .ok_or(StatusCode::NOT_FOUND)?;
    v.pos = b.pos;
    state.db.save(VIDEOS, &*videos).await;
    Ok(StatusCode::NO_CONTENT)
}

pub async fn video_delete(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path(id): Path<String>,
) -> Result<StatusCode, StatusCode> {
    crate::auth::staff(&state, &headers).await?;
    let mut videos = state.videos.lock().await;
    let pos = videos
        .iter()
        .position(|v| v.id == id)
        .ok_or(StatusCode::NOT_FOUND)?;
    let meta = videos.remove(pos);
    state.db.save(VIDEOS, &*videos).await;
    drop(videos);
    let _ = std::fs::remove_file(format!("{VIDEOS_DIR}/{}.{ext}", meta.id, ext = meta.ext));
    let mut likes = state.likes.lock().await;
    likes.videos.remove(&id);
    state.db.save(LIKES, &*likes).await;
    drop(likes);
    crate::gallery::campaigns::untag_media(&state, &[format!("video:{id}")]).await;
    Ok(StatusCode::NO_CONTENT)
}

pub async fn video_like(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path(id): Path<String>,
) -> Result<Json<LikeState>, StatusCode> {
    let me = crate::auth::user(&state, &headers).await?;
    let videos = state.videos.lock().await;
    if !videos.iter().any(|v| v.id == id) {
        return Err(StatusCode::NOT_FOUND);
    }
    drop(videos);
    let mut likes = state.likes.lock().await;
    let st = toggle_like(&mut likes.videos, &id, &me.id);
    state.db.save(LIKES, &*likes).await;
    Ok(Json(st))
}

pub async fn video_like_state(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path(id): Path<String>,
) -> Result<Json<LikeState>, StatusCode> {
    let me = crate::auth::user(&state, &headers).await?;
    let videos = state.videos.lock().await;
    if !videos.iter().any(|v| v.id == id) {
        return Err(StatusCode::NOT_FOUND);
    }
    drop(videos);
    let likes = state.likes.lock().await;
    let voters = likes.videos.get(&id);
    Ok(Json(LikeState {
        liked: voters.map(|v| v.contains(&me.id)).unwrap_or(false),
        count: voters.map(|v| v.len()).unwrap_or(0),
    }))
}

pub async fn videos_top(
    State(state): State<AppState>,
    headers: HeaderMap,
) -> Result<Json<Vec<VideoInfo>>, StatusCode> {
    crate::auth::user(&state, &headers).await?;
    let hidden = crate::gallery::campaigns::hidden(&state).await;
    let themes = state.media_themes.lock().await.clone();
    let videos = state.videos.lock().await;
    let likes = state.likes.lock().await;
    let mut top: Vec<VideoInfo> = videos
        .iter()
        .filter(|v| !hidden.contains(&format!("video:{}", v.id)))
        .map(|v| VideoInfo {
            id: v.id.clone(),
            exercise: v.exercise.clone(),
            name: v.name.clone(),
            pos: v.pos.clone(),
            theme: themes
                .get(&format!("video:{}", v.id))
                .cloned()
                .unwrap_or_default(),
            likes: likes.videos.get(&v.id).map(|l| l.len()).unwrap_or(0),
        })
        .filter(|v| v.likes > 0)
        .collect();
    top.sort_by(|a, b| b.likes.cmp(&a.likes));
    top.truncate(3);
    Ok(Json(top))
}
