// Appels video dans une conversation.
//
// Une personne du fil envoie une DEMANDE d'appel, discrete : pas de sonnerie,
// pas de vibration, juste une petite carte dans l'appli de l'autre cote, qui
// accepte quand elle peut (jamais en conduite). L'appel lui-meme passe en
// pair-a-pair (WebRTC, chiffre DTLS-SRTP) : le serveur ne fait que relayer
// les messages de mise en relation (offre, reponse, candidats reseau), en
// memoire seulement, et ne voit jamais l'image ni le son.
use crate::{
    auth::{authed, User},
    infra::state::{now_secs, uid, AppState},
    messaging::chat::{member, thread_peer, ChatQuery},
};
use axum::{
    extract::{Path, Query, State},
    http::{HeaderMap, StatusCode},
    response::Json,
};
use serde::{Deserialize, Serialize};
use std::collections::HashMap;

mod ice;
pub use ice::*;

// Une demande sans reponse expire apres 2 min ; un appel sans signe de vie
// (aucune des deux parties ne l'interroge) se termine apres 30 s.
const RING_SECS: u64 = 120;

const IDLE_SECS: u64 = 30;

const KEEP_ENDED: u64 = 60;

const MAX_SIGNAL: usize = 16 * 1024;

const MAX_SIGNALS: usize = 200;

#[derive(Clone)]
pub struct Call {
    pub id: String,
    pub role: String,
    pub driver: String,
    pub from: String,
    pub from_display: String,
    pub answerer: Option<String>,
    pub answerer_display: String,
    pub state: &'static str,  // "ringing" | "active" | "ended"
    pub reason: &'static str, // fin : "declined" | "cancelled" | "ended" | "missed"
    pub created: u64,
    pub seen_from: u64,
    pub seen_answerer: u64,
    pub ended_at: u64,
    pub signals: Vec<Signal>,
    pub next: u64,
}

#[derive(Clone, Serialize)]
pub struct Signal {
    pub n: u64,
    #[serde(skip)]
    pub to: String,
    pub kind: String,
    pub data: String,
}

pub type Calls = HashMap<String, Call>;

#[derive(Serialize)]
pub struct CallView {
    pub id: String,
    pub role: String,
    pub driver: String,
    pub from_display: String,
    pub with: String,
    pub mine: bool,
    pub state: &'static str,
    pub reason: &'static str,
    pub at: u64,
}

fn participant(u: &User, c: &Call) -> bool {
    u.id == c.driver || member(u, &c.role)
}

// Fin des demandes oubliees et des appels abandonnes ; oubli des appels finis.
fn tidy(calls: &mut Calls, now: u64) {
    for c in calls.values_mut() {
        if c.state == "ringing" && now.saturating_sub(c.created) > RING_SECS {
            c.state = "ended";
            c.reason = "missed";
            c.ended_at = now;
        }
        if c.state == "active" && now.saturating_sub(c.seen_from.max(c.seen_answerer)) > IDLE_SECS {
            c.state = "ended";
            c.reason = "ended";
            c.ended_at = now;
        }
    }
    calls.retain(|_, c| c.state != "ended" || now.saturating_sub(c.ended_at) < KEEP_ENDED);
}

fn view(c: &Call, me: &User) -> CallView {
    let mine = c.from == me.id;
    CallView {
        id: c.id.clone(),
        role: c.role.clone(),
        driver: c.driver.clone(),
        from_display: c.from_display.clone(),
        with: if mine {
            c.answerer_display.clone()
        } else {
            c.from_display.clone()
        },
        mine,
        state: c.state,
        reason: c.reason,
        at: c.created,
    }
}

// POST /api/calls?role=..&user=.. : demande d'appel dans ce fil.
pub async fn call_request(
    State(state): State<AppState>,
    headers: HeaderMap,
    Query(q): Query<ChatQuery>,
) -> Result<Json<CallView>, StatusCode> {
    let me = crate::auth::user(&state, &headers).await?;
    let role = q.role.clone().ok_or(StatusCode::BAD_REQUEST)?;
    let driver = {
        let users = state.users.lock().await;
        thread_peer(&me, &role, q.user.as_deref(), &users)?
    };
    let now = now_secs();
    let mut calls = state.calls.lock().await;
    tidy(&mut calls, now);
    // Une seule demande a la fois par personne : la precedente est annulee.
    for c in calls
        .values_mut()
        .filter(|c| c.from == me.id && c.state == "ringing")
    {
        c.state = "ended";
        c.reason = "cancelled";
        c.ended_at = now;
    }
    let c = Call {
        id: uid(),
        role,
        driver,
        from: me.id.clone(),
        from_display: me.display.clone(),
        answerer: None,
        answerer_display: String::new(),
        state: "ringing",
        reason: "",
        created: now,
        seen_from: now,
        seen_answerer: 0,
        ended_at: 0,
        signals: vec![],
        next: 1,
    };
    let out = view(&c, &me);
    calls.insert(c.id.clone(), c);
    Ok(Json(out))
}

// GET /api/calls : demandes recues (en attente) et mes appels en cours.
pub async fn calls_list(
    State(state): State<AppState>,
    headers: HeaderMap,
) -> Result<Json<Vec<CallView>>, StatusCode> {
    let me = crate::auth::user(&state, &headers).await?;
    let mut calls = state.calls.lock().await;
    tidy(&mut calls, now_secs());
    let mut list: Vec<CallView> = calls
        .values()
        .filter(|c| {
            (c.state == "ringing" && c.from != me.id && participant(&me, c))
                || (c.state != "ended"
                    && (c.from == me.id || c.answerer.as_deref() == Some(&me.id)))
        })
        .map(|c| view(c, &me))
        .collect();
    list.sort_by_key(|c| c.at);
    Ok(Json(list))
}

#[derive(Serialize)]
pub struct CallState {
    #[serde(flatten)]
    pub call: CallView,
    pub signals: Vec<Signal>,
}

#[derive(Deserialize)]
pub struct After {
    #[serde(default)]
    pub after: u64,
}

// GET /api/calls/:id?after=n : etat de l'appel et messages de mise en relation.
pub async fn call_get(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path(id): Path<String>,
    Query(a): Query<After>,
) -> Result<Json<CallState>, StatusCode> {
    let me = crate::auth::user(&state, &headers).await?;
    let now = now_secs();
    let mut calls = state.calls.lock().await;
    tidy(&mut calls, now);
    let c = calls.get_mut(&id).ok_or(StatusCode::NOT_FOUND)?;
    if !participant(&me, c) && c.from != me.id {
        return Err(StatusCode::NOT_FOUND);
    }
    if c.from == me.id {
        c.seen_from = now;
    } else if c.answerer.as_deref() == Some(&me.id) {
        c.seen_answerer = now;
    }
    let signals = c
        .signals
        .iter()
        .filter(|s| s.to == me.id && s.n > a.after)
        .cloned()
        .collect();
    Ok(Json(CallState {
        call: view(c, &me),
        signals,
    }))
}

// POST /api/calls/:id/accept : la premiere personne qui accepte prend l'appel.
pub async fn call_accept(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path(id): Path<String>,
) -> Result<Json<CallView>, StatusCode> {
    let me = crate::auth::user(&state, &headers).await?;
    let now = now_secs();
    let mut calls = state.calls.lock().await;
    tidy(&mut calls, now);
    let c = calls.get_mut(&id).ok_or(StatusCode::NOT_FOUND)?;
    if c.from == me.id || !participant(&me, c) {
        return Err(StatusCode::NOT_FOUND);
    }
    if c.state != "ringing" {
        return Err(StatusCode::CONFLICT); // deja pris, annule ou expire
    }
    c.state = "active";
    c.answerer = Some(me.id.clone());
    c.answerer_display = me.display.clone();
    c.seen_answerer = now;
    c.seen_from = now;
    Ok(Json(view(c, &me)))
}

// POST /api/calls/:id/end : refuser (« plus tard »), annuler ou raccrocher.
pub async fn call_end(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path(id): Path<String>,
) -> StatusCode {
    let Some(me) = authed(&state, &headers).await else {
        return StatusCode::UNAUTHORIZED;
    };
    let now = now_secs();
    let mut calls = state.calls.lock().await;
    let Some(c) = calls.get_mut(&id) else {
        return StatusCode::NO_CONTENT;
    };
    let caller = c.from == me.id;
    let answerer = c.answerer.as_deref() == Some(&me.id);
    if !(caller || answerer || (c.state == "ringing" && participant(&me, c))) {
        return StatusCode::NOT_FOUND;
    }
    if c.state != "ended" {
        c.reason = match (c.state, caller) {
            ("ringing", true) => "cancelled",
            ("ringing", false) => "declined",
            _ => "ended",
        };
        c.state = "ended";
        c.ended_at = now;
    }
    StatusCode::NO_CONTENT
}

#[derive(Deserialize)]
pub struct SignalIn {
    pub kind: String,
    pub data: String,
}

// POST /api/calls/:id/signal : offre, reponse ou candidat reseau pour l'autre.
pub async fn call_signal(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path(id): Path<String>,
    Json(s): Json<SignalIn>,
) -> StatusCode {
    let Some(me) = authed(&state, &headers).await else {
        return StatusCode::UNAUTHORIZED;
    };
    if !["offer", "answer", "ice"].contains(&s.kind.as_str()) || s.data.len() > MAX_SIGNAL {
        return StatusCode::BAD_REQUEST;
    }
    let mut calls = state.calls.lock().await;
    let Some(c) = calls.get_mut(&id) else {
        return StatusCode::NOT_FOUND;
    };
    if c.state != "active" {
        return StatusCode::CONFLICT;
    }
    let Some(other) = (if c.from == me.id {
        c.answerer.clone()
    } else if c.answerer.as_deref() == Some(&me.id) {
        Some(c.from.clone())
    } else {
        None
    }) else {
        return StatusCode::NOT_FOUND;
    };
    if c.signals.len() >= MAX_SIGNALS {
        return StatusCode::TOO_MANY_REQUESTS;
    }
    let n = c.next;
    c.next += 1;
    c.signals.push(Signal {
        n,
        to: other,
        kind: s.kind,
        data: s.data,
    });
    StatusCode::NO_CONTENT
}

// Compte supprime : fin de ses appels.
pub async fn forget_user(state: &AppState, id: &str) {
    state
        .calls
        .lock()
        .await
        .retain(|_, c| c.from != id && c.driver != id && c.answerer.as_deref() != Some(id));
}

#[cfg(test)]
mod tests {
    use super::*;

    fn call(state: &'static str, created: u64, seen: u64) -> Call {
        Call {
            id: "c".into(),
            role: "prevention".into(),
            driver: "d".into(),
            from: "d".into(),
            from_display: "D".into(),
            answerer: None,
            answerer_display: String::new(),
            state,
            reason: "",
            created,
            seen_from: seen,
            seen_answerer: seen,
            ended_at: 0,
            signals: vec![],
            next: 1,
        }
    }

    #[test]
    fn turn_credentials_follow_coturn_rest_api() {
        // Valeur de reference : HMAC-SHA1 de RFC 2202 (cle "Jefe").
        assert_eq!(
            turn_password("Jefe", "what do ya want for nothing?"),
            "7/zfauXrL6LSdBbV8YTfnCWafHk="
        );
        let urls = "stun:t.exemple.fr:3478, turn:t.exemple.fr:3478?transport=udp,http://mauvais";
        let s = ice_servers(urls, "un-secret-de-test-assez-long", "u1", 1000);
        assert_eq!(s.len(), 2);
        assert_eq!(s[0].urls, ["stun:t.exemple.fr:3478"]);
        assert_eq!(
            s[1].username.as_deref(),
            Some(&format!("{}:u1", 1000 + CRED_SECS)[..])
        );
        assert!(s[1].credential.is_some());
        // Secret trop court : pas de relais TURN, STUN seulement.
        assert_eq!(ice_servers(urls, "court", "u1", 1000).len(), 1);
        assert!(ice_servers("", "un-secret-de-test-assez-long", "u1", 1000).is_empty());
    }

    #[test]
    fn unanswered_and_idle_calls_end() {
        let mut calls = Calls::new();
        calls.insert("a".into(), call("ringing", 0, 0));
        calls.insert("b".into(), call("active", 0, 0));
        calls.insert("c".into(), call("active", 0, 1000));
        tidy(&mut calls, 1010);
        assert_eq!(calls["a"].reason, "missed");
        assert_eq!(calls["b"].state, "ended");
        assert_eq!(calls["c"].state, "active");
        tidy(&mut calls, 1010 + KEEP_ENDED);
        assert!(!calls.contains_key("a") && calls.contains_key("c"));
    }
}
