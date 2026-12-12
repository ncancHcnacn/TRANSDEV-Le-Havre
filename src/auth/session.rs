// Sessions a jeton : creation, verification (user/staff), deconnexion.
use super::*;

// Session : fermee SESSION_MAX apres la connexion (une journee de service),
// sans deconnexion pour inactivite.
pub(super) const SESSION_MAX: u64 = 12 * 3600;

// Cle d'une session sur le disque : empreinte SHA-256 du jeton (une copie des
// donnees ne permet pas de reprendre une session).
pub(super) fn session_key(token: &str) -> String {
    use sha2::{Digest, Sha256};
    Sha256::digest(token.as_bytes())
        .iter()
        .map(|b| format!("{b:02x}"))
        .collect()
}

#[derive(Serialize, Deserialize, Clone)]
pub struct Session {
    pub user: String,
    // Fin absolue.
    pub exp: u64,
    // Ancien champ (derniere activite), garde pour relire les sessions existantes.
    #[serde(default)]
    pub last: u64,
}

// Jeton de session : 32 octets du generateur cryptographique de l'OS.
pub(super) fn new_token() -> String {
    random_hex(32)
}

pub(super) fn bearer(headers: &HeaderMap) -> Option<&str> {
    headers
        .get(axum::http::header::AUTHORIZATION)?
        .to_str()
        .ok()?
        .strip_prefix("Bearer ")
}

// Session obligatoire (401 sinon) : le compte connecte.
pub async fn user(state: &AppState, headers: &HeaderMap) -> Result<User, StatusCode> {
    authed(state, headers).await.ok_or(StatusCode::UNAUTHORIZED)
}

// Reserve au staff (401 sans session, 403 pour un conducteur).
pub async fn staff(state: &AppState, headers: &HeaderMap) -> Result<User, StatusCode> {
    let me = user(state, headers).await?;
    if me.role != "staff" {
        return Err(StatusCode::FORBIDDEN);
    }
    Ok(me)
}

pub async fn authed(state: &AppState, headers: &HeaderMap) -> Option<User> {
    let token = bearer(headers)?;
    let uid = {
        let now = now_secs();
        let mut sessions = state.sessions.lock().await;
        let key = session_key(token);
        let s = sessions.get(&key)?;
        if s.exp <= now {
            sessions.remove(&key);
            state.db.save(SESSIONS, &*sessions).await;
            return None;
        }
        s.user.clone()
    };
    state
        .users
        .lock()
        .await
        .iter()
        .find(|u| u.id == uid)
        .cloned()
}

// Cree une session et purge celles expirees.
pub(super) async fn open_session(state: &AppState, user_id: &str) -> String {
    let token = new_token();
    let now = now_secs();
    let mut sessions = state.sessions.lock().await;
    sessions.retain(|_, s| s.exp > now);
    sessions.insert(
        session_key(&token),
        Session {
            user: user_id.to_string(),
            exp: now + SESSION_MAX,
            last: now,
        },
    );
    state.db.save(SESSIONS, &*sessions).await;
    token
}

pub async fn auth_logout(State(state): State<AppState>, headers: HeaderMap) -> StatusCode {
    if let Some(token) = bearer(&headers) {
        let mut sessions = state.sessions.lock().await;
        if sessions.remove(&session_key(token)).is_some() {
            state.db.save(SESSIONS, &*sessions).await;
        }
    }
    StatusCode::NO_CONTENT
}
