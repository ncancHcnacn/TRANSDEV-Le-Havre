// Sondages et questionnaires anonymes attaches a une actu.
//
// Anonymat : la liste des votants (empreintes, triee) et la liste des reponses
// sont separees, et chaque reponse est inseree a une position aleatoire. On
// sait qui a deja repondu (pour bloquer le double vote), jamais quoi.
use axum::{
    extract::{Path, State},
    http::{HeaderMap, StatusCode},
    response::Json,
};
use rand_core::{OsRng, RngCore};
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use std::collections::HashMap;

use crate::{
    infra::db::Db,
    infra::state::{AppState, ANSWERS},
};

#[derive(Serialize, Deserialize, Clone, PartialEq)]
pub struct Question {
    pub q: String,
    // "one" : choix unique parmi `options` ; "text" : reponse libre.
    pub kind: String,
    #[serde(default)]
    pub options: Vec<String>,
}

#[derive(Serialize, Deserialize, Clone, PartialEq)]
pub struct Form {
    pub questions: Vec<Question>,
}

pub fn valid_form(f: &Form) -> bool {
    let len = |s: &str, max: usize| !s.trim().is_empty() && s.chars().count() <= max;
    (1..=10).contains(&f.questions.len())
        && f.questions.iter().all(|q| {
            len(&q.q, 200)
                && match q.kind.as_str() {
                    "one" => {
                        (2..=8).contains(&q.options.len()) && q.options.iter().all(|o| len(o, 80))
                    }
                    "text" => q.options.is_empty(),
                    _ => false,
                }
        })
}

// Reponses d'une actu. `sig` = empreinte du formulaire : s'il est modifie,
// les anciennes reponses ne correspondent plus et sont effacees.
#[derive(Serialize, Deserialize, Clone, Default)]
pub struct Tally {
    pub sig: String,
    pub voters: Vec<String>,
    pub rows: Vec<Vec<String>>,
}
pub type Answers = HashMap<String, Tally>;

pub async fn load_answers(db: &Db) -> Answers {
    db.load(ANSWERS).await.unwrap_or_default()
}

fn hex(b: &[u8]) -> String {
    b.iter().map(|x| format!("{x:02x}")).collect()
}
fn sig(f: &Form) -> String {
    hex(&Sha256::digest(serde_json::to_vec(f).unwrap_or_default()))
}
fn voter(news: &str, user: &str) -> String {
    hex(&Sha256::digest(format!("vote|{news}|{user}").as_bytes()))
}

async fn form_of(state: &AppState, id: &str) -> Option<Form> {
    state
        .news
        .lock()
        .await
        .as_ref()?
        .iter()
        .find(|n| n.id == id)?
        .form
        .clone()
}

#[derive(Serialize)]
pub struct QResult {
    // Choix unique : nombre de voix par option.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub counts: Option<Vec<usize>>,
    // Reponses libres : staff seulement.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub texts: Option<Vec<String>>,
}

#[derive(Serialize)]
pub struct PollState {
    pub answered: bool,
    pub total: usize,
    // Resultats : apres avoir repondu (choix seulement), ou staff (tout).
    pub results: Option<Vec<QResult>>,
}

fn results(f: &Form, t: &Tally, staff: bool) -> Vec<QResult> {
    f.questions
        .iter()
        .enumerate()
        .map(|(i, q)| {
            let col = t.rows.iter().filter_map(|r| r.get(i));
            if q.kind == "one" {
                QResult {
                    counts: Some(
                        q.options
                            .iter()
                            .map(|o| col.clone().filter(|a| *a == o).count())
                            .collect(),
                    ),
                    texts: None,
                }
            } else {
                QResult {
                    counts: None,
                    texts: staff.then(|| col.filter(|a| !a.is_empty()).cloned().collect()),
                }
            }
        })
        .collect()
}

// GET /api/news/:id/poll
pub async fn poll_get(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path(id): Path<String>,
) -> Result<Json<PollState>, StatusCode> {
    let me = crate::auth::user(&state, &headers).await?;
    let form = form_of(&state, &id).await.ok_or(StatusCode::NOT_FOUND)?;
    let all = state.answers.lock().await;
    let empty = Tally::default();
    let t = all
        .get(&id)
        .filter(|t| t.sig == sig(&form))
        .unwrap_or(&empty);
    let answered = t.voters.binary_search(&voter(&id, &me.id)).is_ok();
    let staff = me.role == "staff";
    Ok(Json(PollState {
        answered,
        total: t.rows.len(),
        results: (answered || staff).then(|| results(&form, t, staff)),
    }))
}

#[derive(Deserialize)]
pub struct AnswerPayload {
    pub answers: Vec<String>,
}

fn valid_answers(f: &Form, a: &[String]) -> bool {
    a.len() == f.questions.len()
        && f.questions.iter().zip(a).all(|(q, x)| match q.kind.as_str() {
            "one" => q.options.contains(x),
            _ => x.chars().count() <= 1000,
        })
        // Au moins une reponse (un questionnaire 100 % libre laisse vide ne compte pas).
        && a.iter().any(|x| !x.trim().is_empty())
}

// POST /api/news/:id/poll : une seule reponse par compte.
pub async fn poll_answer(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path(id): Path<String>,
    Json(p): Json<AnswerPayload>,
) -> Result<Json<PollState>, StatusCode> {
    let me = crate::auth::user(&state, &headers).await?;
    let form = form_of(&state, &id).await.ok_or(StatusCode::NOT_FOUND)?;
    let answers: Vec<String> = p.answers.iter().map(|s| s.trim().to_string()).collect();
    if !valid_answers(&form, &answers) {
        return Err(StatusCode::BAD_REQUEST);
    }
    let s = sig(&form);
    // Verrou des actus relache avant celui des reponses (meme ordre que news_put).
    let alive: Vec<String> = state
        .news
        .lock()
        .await
        .iter()
        .flatten()
        .map(|n| n.id.clone())
        .collect();
    let mut all = state.answers.lock().await;
    let t = all.entry(id.clone()).or_default();
    if t.sig != s {
        *t = Tally {
            sig: s,
            ..Tally::default()
        };
    }
    let v = voter(&id, &me.id);
    let Err(pos) = t.voters.binary_search(&v) else {
        return Err(StatusCode::CONFLICT);
    };
    t.voters.insert(pos, v);
    let at = (OsRng.next_u64() % (t.rows.len() as u64 + 1)) as usize;
    t.rows.insert(at, answers);
    let staff = me.role == "staff";
    let view = PollState {
        answered: true,
        total: t.rows.len(),
        results: Some(results(&form, t, staff)),
    };
    // Plus d'actu (supprimee) : ses reponses partent avec elle.
    all.retain(|k, _| alive.contains(k));
    state.db.save(ANSWERS, &*all).await;
    Ok(Json(view))
}

// Apres publication des actus : efface les reponses des actus supprimees.
pub async fn prune(state: &AppState, alive: &[String]) {
    let mut all = state.answers.lock().await;
    let n = all.len();
    all.retain(|k, _| alive.iter().any(|a| a == k));
    if all.len() != n {
        state.db.save(ANSWERS, &*all).await;
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn poll() -> Form {
        Form {
            questions: vec![Question {
                q: "Pause préférée ?".into(),
                kind: "one".into(),
                options: vec!["Café".into(), "Thé".into()],
            }],
        }
    }

    #[test]
    fn forms() {
        assert!(valid_form(&poll()));
        let mut f = poll();
        f.questions[0].options.truncate(1);
        assert!(!valid_form(&f));
        f.questions[0].kind = "script".into();
        assert!(!valid_form(&f));
        assert!(!valid_form(&Form { questions: vec![] }));
    }

    #[test]
    fn answers() {
        let f = poll();
        assert!(valid_answers(&f, &["Thé".into()]));
        assert!(!valid_answers(&f, &["Bière".into()]));
        assert!(!valid_answers(&f, &[]));
        let t = Tally {
            sig: sig(&f),
            voters: vec![],
            rows: vec![vec!["Thé".into()], vec!["Café".into()], vec!["Thé".into()]],
        };
        assert_eq!(results(&f, &t, false)[0].counts, Some(vec![1, 2]));
    }
}
