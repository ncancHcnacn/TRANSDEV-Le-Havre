// Guides du Manuel : publies par le staff, lus par les conducteurs connectes.
//
// Un guide a une version texte (pas-a-pas : instruction + image facultative
// par etape), une version video (+ description), ou les deux : le conducteur
// choisit alors au debut. Il est classe dans une categorie (technique, bonnes
// pratiques, administratif) et peut finir par un quiz. Les medias sont des fichiers a nom aleatoire
// dans data/guide-media, servis sous /media/guides/ (lecture partielle
// "Range" : indispensable pour la video sur iOS, et pour ne pas charger
// 100 Mo en memoire).
use axum::{
    extract::{Multipart, State},
    http::{HeaderMap, StatusCode},
    response::Json,
};
use serde::{Deserialize, Serialize};
use std::path::{Path, PathBuf};
use tokio::io::AsyncWriteExt;

use crate::{
    infra::db::Db,
    infra::state::{now_secs, uid, AppState, GUIDES, GUIDE_MEDIA_DIR},
};

pub const MAX_IMAGE: usize = 5 * 1024 * 1024;
pub const MAX_VIDEO: usize = 500 * 1024 * 1024;
const MAX_GUIDES: usize = 100;
const MAX_STEPS: usize = 30;
const MAX_QUIZ: usize = 10;
pub const CATS: &[&str] = &["technique", "pratique", "admin"];
// Un media envoye mais jamais reference est supprime apres ce delai.
const ORPHAN_GRACE: u64 = 24 * 3600;

#[derive(Serialize, Deserialize, Clone)]
pub struct Step {
    pub t: String,
    #[serde(default)]
    pub img: String, // nom de fichier media, ou vide
}

// Question a choix multiple : `ok` est l'indice de la bonne reponse.
#[derive(Serialize, Deserialize, Clone)]
pub struct Question {
    pub q: String,
    pub a: Vec<String>,
    pub ok: usize,
}

#[derive(Serialize, Deserialize, Clone)]
pub struct Guide {
    pub id: String,
    pub name: String,
    pub icon: String,
    // "steps" | "video" | "both" : recalcule a l'enregistrement (formats presents).
    #[serde(default)]
    pub kind: String,
    // Vide pour les guides enregistres avant les categories : voir cat_for.
    #[serde(default)]
    pub cat: String,
    #[serde(default)]
    pub steps: Vec<Step>,
    #[serde(default)]
    pub video: String,
    #[serde(default)]
    pub text: String,
    #[serde(default)]
    pub quiz: Vec<Question>,
}

// Categorie des guides qui n'en ont pas encore. Technique : fonctionnement du
// materiel et incidents (sabrage, mode degrade, rampe...). Bonnes pratiques :
// gestes et habitudes du conducteur (reglage du poste, prise de service).
fn cat_for(g: &Guide) -> &'static str {
    let n = base_name(&g.name);
    if ["poste", "pds-bus"].contains(&g.id.as_str())
        || n.contains("prise de service")
        || n.contains("réglage du poste")
    {
        "pratique"
    } else {
        "technique"
    }
}

fn kind_of(g: &Guide) -> &'static str {
    match (!g.steps.is_empty(), !g.video.is_empty()) {
        (true, true) => "both",
        (false, true) => "video",
        _ => "steps",
    }
}

// Anciennes donnees : un meme manuel existait en deux guides, "X" (texte) et
// "X (video)". On les fusionne en un seul guide qui a les deux versions.
fn base_name(n: &str) -> String {
    let n = n.trim();
    let n = n
        .strip_suffix("(vidéo)")
        .or_else(|| n.strip_suffix("(video)"))
        .unwrap_or(n);
    n.trim().to_lowercase()
}

pub fn merge_pairs(items: Vec<Guide>) -> (Vec<Guide>, bool) {
    let mut out: Vec<Guide> = Vec::new();
    let mut changed = false;
    for mut g in items {
        if g.cat.is_empty() {
            g.cat = cat_for(&g).into();
            changed = true;
        }
        let twin = out.iter_mut().find(|o| {
            base_name(&o.name) == base_name(&g.name)
                && (o.video.is_empty() != g.video.is_empty())
                && (o.steps.is_empty() != g.steps.is_empty())
        });
        if let Some(o) = twin {
            if o.video.is_empty() {
                o.video = std::mem::take(&mut g.video);
                if o.text.is_empty() {
                    o.text = std::mem::take(&mut g.text);
                }
            } else {
                o.steps = std::mem::take(&mut g.steps);
                // On garde le nom et l'identifiant de la version texte.
                o.id = g.id;
                o.name = g.name;
            }
            o.quiz.extend(g.quiz);
            o.quiz.truncate(MAX_QUIZ);
            o.kind = kind_of(o).into();
            changed = true;
        } else {
            let k = kind_of(&g);
            if g.kind != k {
                g.kind = k.into();
                changed = true;
            }
            out.push(g);
        }
    }
    (out, changed)
}

#[derive(Serialize)]
pub struct GuideList {
    // null = jamais publie : le front affiche ses guides embarques.
    pub items: Option<Vec<Guide>>,
}

pub async fn load_guides(db: &Db) -> Option<Vec<Guide>> {
    let _ = std::fs::create_dir_all(GUIDE_MEDIA_DIR);
    let items: Vec<Guide> = db.load(GUIDES).await?;
    let (items, changed) = merge_pairs(items);
    if changed {
        db.save(GUIDES, &items).await;
    }
    Some(items)
}

fn media_dir() -> PathBuf {
    PathBuf::from(GUIDE_MEDIA_DIR)
}

// Nom de media genere par le serveur : hex + extension connue.
pub fn valid_media_name(n: &str) -> bool {
    let Some((stem, ext)) = n.rsplit_once('.') else {
        return false;
    };
    !stem.is_empty()
        && stem.len() <= 40
        && stem.chars().all(|c| c.is_ascii_hexdigit())
        && ["jpg", "png", "webp", "mp4", "webm", "mov"].contains(&ext)
}

fn is_video_name(n: &str) -> bool {
    n.ends_with(".mp4") || n.ends_with(".webm") || n.ends_with(".mov")
}

fn media_exists(n: &str) -> bool {
    valid_media_name(n) && media_dir().join(n).is_file()
}

fn valid_guide(g: &Guide) -> bool {
    let len = |s: &str, max: usize| s.chars().count() <= max;
    let base = !g.id.is_empty()
        && len(&g.id, 40)
        && g.id
            .chars()
            .all(|c| c.is_ascii_alphanumeric() || c == '-' || c == '_')
        && !g.name.trim().is_empty()
        && len(&g.name, 60)
        && !g.icon.is_empty()
        && len(&g.icon, 20)
        && g.icon.chars().all(|c| c.is_ascii_lowercase() || c == '-')
        && len(&g.text, 1000)
        && CATS.contains(&g.cat.as_str());
    if !base || (g.steps.is_empty() && g.video.is_empty()) {
        return false;
    }
    let steps_ok = g.steps.len() <= MAX_STEPS
        && g.steps.iter().all(|s| {
            !s.t.trim().is_empty()
                && len(&s.t, 500)
                && (s.img.is_empty() || (media_exists(&s.img) && !is_video_name(&s.img)))
        });
    let video_ok = g.video.is_empty() || (media_exists(&g.video) && is_video_name(&g.video));
    let quiz_ok = g.quiz.len() <= MAX_QUIZ
        && g.quiz.iter().all(|q| {
            !q.q.trim().is_empty()
                && len(&q.q, 300)
                && (2..=4).contains(&q.a.len())
                && q.a.iter().all(|a| !a.trim().is_empty() && len(a, 150))
                && q.ok < q.a.len()
        });
    steps_ok && video_ok && quiz_ok
}

pub async fn guides_get(
    State(state): State<AppState>,
    headers: HeaderMap,
) -> Result<Json<GuideList>, StatusCode> {
    crate::auth::user(&state, &headers).await?;
    Ok(Json(GuideList {
        items: state.guides.lock().await.clone(),
    }))
}

// Remplace la liste complete (le staff edite la liste cote client).
pub async fn guides_put(
    State(state): State<AppState>,
    headers: HeaderMap,
    Json(mut items): Json<Vec<Guide>>,
) -> Result<StatusCode, StatusCode> {
    crate::auth::staff(&state, &headers).await?;
    // Video compressee entre-temps (.mov -> .mp4) : nouveau nom.
    for g in &mut items {
        if !g.video.is_empty() {
            g.video = crate::infra::media::current_name(&g.video);
        }
    }
    if items.len() > MAX_GUIDES || !items.iter().all(valid_guide) {
        return Err(StatusCode::BAD_REQUEST);
    }
    for g in &mut items {
        g.kind = kind_of(g).into();
    }
    let mut guides = state.guides.lock().await;
    state.db.save(GUIDES, &items).await;
    prune_orphans(&items);
    *guides = Some(items);
    Ok(StatusCode::NO_CONTENT)
}

// Supprime les medias qui ne sont plus utilises (apres un delai de grace,
// pour ne pas effacer un envoi en cours d'edition).
fn prune_orphans(items: &[Guide]) {
    let used: std::collections::HashSet<&str> = items
        .iter()
        .flat_map(|g| {
            g.steps
                .iter()
                .map(|s| s.img.as_str())
                .chain(std::iter::once(g.video.as_str()))
        })
        .filter(|n| !n.is_empty())
        .collect();
    let Ok(rd) = std::fs::read_dir(media_dir()) else {
        return;
    };
    let now = std::time::SystemTime::now();
    for e in rd.flatten() {
        let name = e.file_name().to_string_lossy().to_string();
        if used.contains(name.as_str()) {
            continue;
        }
        let old = e
            .metadata()
            .and_then(|m| m.modified())
            .ok()
            .and_then(|t| now.duration_since(t).ok())
            .map(|d| d.as_secs() > ORPHAN_GRACE)
            .unwrap_or(false);
        if old {
            let _ = std::fs::remove_file(e.path());
        }
    }
}

// Envoi d'une image d'etape ou d'une video de guide (staff). Le fichier est
// ecrit au fil de l'eau et la taille controlee a chaque morceau.
pub async fn media_upload(
    State(state): State<AppState>,
    headers: HeaderMap,
    mut mp: Multipart,
) -> Result<Json<serde_json::Value>, StatusCode> {
    crate::auth::staff(&state, &headers).await?;
    while let Some(mut field) = mp.next_field().await.map_err(|_| StatusCode::BAD_REQUEST)? {
        let (ext, max) = match field.content_type().unwrap_or("") {
            "image/jpeg" => ("jpg", MAX_IMAGE),
            "image/png" => ("png", MAX_IMAGE),
            "image/webp" => ("webp", MAX_IMAGE),
            "video/mp4" => ("mp4", MAX_VIDEO),
            "video/webm" => ("webm", MAX_VIDEO),
            "video/quicktime" => ("mov", MAX_VIDEO),
            _ => continue,
        };
        let _ = tokio::fs::create_dir_all(media_dir()).await;
        let name = format!("{}{:x}.{ext}", uid(), now_secs());
        let path = media_dir().join(&name);
        let tmp = media_dir().join(format!(".{name}.part"));
        let res = write_field(&mut field, &tmp, max).await;
        match res {
            Ok(0) => {
                let _ = tokio::fs::remove_file(&tmp).await;
                return Err(StatusCode::BAD_REQUEST);
            }
            Ok(_) => {
                tokio::fs::rename(&tmp, &path)
                    .await
                    .map_err(|_| StatusCode::INTERNAL_SERVER_ERROR)?;
                if is_video_name(&name) {
                    compress_later(state.clone(), name.clone());
                }
                return Ok(Json(serde_json::json!({ "name": name })));
            }
            Err(code) => {
                let _ = tokio::fs::remove_file(&tmp).await;
                return Err(code);
            }
        }
    }
    Err(StatusCode::UNSUPPORTED_MEDIA_TYPE)
}

// Compression en arriere-plan (voir media.rs) ; une video .mov/.webm devient
// .mp4 : les guides qui la citent sont mis a jour.
fn compress_later(state: AppState, name: String) {
    tokio::spawn(async move {
        let Some((stem, ext)) = name.rsplit_once('.') else {
            return;
        };
        let new = format!("{stem}.mp4");
        let (src, out) = (media_dir().join(&name), media_dir().join(&new));
        if !crate::infra::media::shrink(&src, &out).await || ext == "mp4" {
            return;
        }
        crate::infra::media::note_renamed(&name, &new);
        let mut guides = state.guides.lock().await;
        if let Some(items) = guides.as_mut() {
            let mut changed = false;
            for g in items.iter_mut().filter(|g| g.video == name) {
                g.video = new.clone();
                changed = true;
            }
            if changed {
                state.db.save(GUIDES, &*items).await;
            }
        }
        let _ = tokio::fs::remove_file(&src).await;
    });
}

pub(crate) async fn write_field(
    field: &mut axum::extract::multipart::Field<'_>,
    tmp: &Path,
    max: usize,
) -> Result<usize, StatusCode> {
    let mut file = tokio::fs::File::create(tmp)
        .await
        .map_err(|_| StatusCode::INTERNAL_SERVER_ERROR)?;
    let mut total = 0usize;
    while let Some(chunk) = field
        .chunk()
        .await
        .map_err(|_| StatusCode::PAYLOAD_TOO_LARGE)?
    {
        total += chunk.len();
        if total > max {
            return Err(StatusCode::PAYLOAD_TOO_LARGE);
        }
        file.write_all(&chunk)
            .await
            .map_err(|_| StatusCode::INTERNAL_SERVER_ERROR)?;
    }
    file.flush()
        .await
        .map_err(|_| StatusCode::INTERNAL_SERVER_ERROR)?;
    Ok(total)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn media_names() {
        assert!(valid_media_name("18ef8e44887110f3abcd.mp4"));
        assert!(!valid_media_name("../users.json"));
        assert!(!valid_media_name("abc.svg"));
        assert!(!valid_media_name(".mp4"));
        assert!(!valid_media_name("zz.png"));
    }

    fn g(id: &str, name: &str, steps: usize, video: &str) -> Guide {
        Guide {
            id: id.into(),
            name: name.into(),
            icon: "tram".into(),
            kind: String::new(),
            cat: String::new(),
            steps: (0..steps)
                .map(|i| Step {
                    t: format!("etape {i}"),
                    img: String::new(),
                })
                .collect(),
            video: video.into(),
            text: String::new(),
            quiz: vec![],
        }
    }

    #[test]
    fn merges_text_and_video_versions() {
        let (out, changed) = merge_pairs(vec![
            g("v-sabrage", "Sabrage d'aiguille (vidéo)", 0, "ab.mp4"),
            g("sabrage", "Sabrage d'aiguille", 3, ""),
            g("rampe", "Rampe UFR", 2, ""),
        ]);
        assert!(changed);
        assert_eq!(out.len(), 2);
        let s = &out[0];
        assert_eq!(
            (s.id.as_str(), s.name.as_str()),
            ("sabrage", "Sabrage d'aiguille")
        );
        assert_eq!(
            (s.steps.len(), s.video.as_str(), s.kind.as_str()),
            (3, "ab.mp4", "both")
        );
        assert_eq!(out[1].kind, "steps");
        assert_eq!(
            (out[0].cat.as_str(), out[1].cat.as_str()),
            ("technique", "technique")
        );
        let (p, _) = merge_pairs(vec![g("pds-bus", "Prise de service bus", 2, "")]);
        assert_eq!(p[0].cat, "pratique");
        let (_, again) = merge_pairs(out);
        assert!(!again);
    }
}
