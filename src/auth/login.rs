// Connexion : mots de passe (argon2), freins aux essais repetes.
use super::*;

// Essais de connexion, blocage de 30 s doublant a chaque echec (max 15 min)
// au-dela de :
// - FREE_TRIES echecs pour un matricule depuis une meme adresse ;
// - FREE_TRIES_IP echecs depuis une adresse, tous matricules confondus ;
// - FREE_TRIES_MAT echecs sur un matricule, toutes adresses confondues (frein
//   aux attaques reparties ; assez haut pour qu'un tiers ne puisse pas bloquer
//   un collegue en trois essais).
// Les echecs sont oublies apres 15 min sans nouvel essai.
pub(super) const FREE_TRIES: u32 = 3;

pub(super) const FREE_TRIES_IP: u32 = 10;

pub(super) const FREE_TRIES_MAT: u32 = 20;

pub(super) const LOCK_BASE: u64 = 30;

pub(super) const LOCK_MAX: u64 = 15 * 60;

pub(super) const FAIL_FORGET: u64 = 15 * 60;

// Mot de passe : 8 caracteres minimum, pas uniquement des chiffres.
pub const MIN_PASSWORD: usize = 8;

pub(super) const MAX_PASSWORD: usize = 128;

#[derive(Deserialize)]
pub struct AuthPayload {
    #[serde(alias = "username")]
    pub matricule: String,
    pub password: String,
}

pub(super) fn hash_password(pw: &str) -> String {
    let salt = SaltString::generate(&mut OsRng);
    Argon2::default()
        .hash_password(pw.as_bytes(), &salt)
        .map(|h| h.to_string())
        .unwrap_or_default()
}

pub(super) fn verify_password(pw: &str, hash: &str) -> bool {
    PasswordHash::new(hash)
        .ok()
        .map(|h| Argon2::default().verify_password(pw.as_bytes(), &h).is_ok())
        .unwrap_or(false)
}

// Adresse du client. L'en-tete X-Forwarded-For (derniere entree, ajoutee par
// le proxy nginx) n'est cru que si la connexion vient de la machine ou du
// reseau prive Docker : depuis ailleurs, il serait falsifiable.
pub(super) fn trusted_proxy(ip: std::net::IpAddr) -> bool {
    match ip {
        std::net::IpAddr::V4(v) => v.is_loopback() || v.is_private(),
        std::net::IpAddr::V6(v) => {
            v.is_loopback()
                || v.to_ipv4_mapped()
                    .is_some_and(|m| m.is_loopback() || m.is_private())
        }
    }
}

pub(super) fn client_ip(headers: &HeaderMap, peer: std::net::SocketAddr) -> String {
    if !trusted_proxy(peer.ip()) {
        return peer.ip().to_string();
    }
    headers
        .get("x-forwarded-for")
        .and_then(|v| v.to_str().ok())
        .and_then(|v| v.rsplit(',').next())
        .map(|s| s.trim().to_string())
        .filter(|s| !s.is_empty())
        .unwrap_or_else(|| peer.ip().to_string())
}

// Secondes de blocage restantes pour ces cles (0 = libre).
pub(super) async fn locked_for(state: &AppState, keys: &[String]) -> u64 {
    let now = now_secs();
    let fails = state.login_fails.lock().await;
    keys.iter()
        .filter_map(|k| fails.get(k))
        .map(|&(_, until, _)| until.saturating_sub(now))
        .max()
        .unwrap_or(0)
}

// Duree de blocage apres `n` echecs, au-dela de `free` essais libres.
pub fn lock_secs(n: u32, free: u32) -> u64 {
    if n < free {
        return 0;
    }
    LOCK_BASE
        .saturating_mul(1u64 << (n - free).min(10))
        .min(LOCK_MAX)
}

pub(super) async fn record_fail(state: &AppState, keys: &[(String, u32)]) -> u64 {
    let now = now_secs();
    let mut fails = state.login_fails.lock().await;
    fails.retain(|_, &mut (_, until, last)| until > now || now - last < FAIL_FORGET);
    let mut wait = 0;
    for (k, free) in keys {
        let free = *free;
        let e = fails.entry(k.clone()).or_insert((0, 0, now));
        if now - e.2 >= FAIL_FORGET {
            e.0 = 0;
        }
        e.0 += 1;
        e.2 = now;
        let lock = lock_secs(e.0, free);
        if lock > 0 {
            e.1 = now + lock;
            wait = wait.max(lock);
        }
    }
    wait
}

pub(super) fn too_many(retry: u64) -> axum::response::Response {
    use axum::response::IntoResponse;
    (
        StatusCode::TOO_MANY_REQUESTS,
        [(axum::http::header::RETRY_AFTER, retry.to_string())],
        Json(serde_json::json!({ "retry": retry })),
    )
        .into_response()
}

pub async fn auth_login(
    State(state): State<AppState>,
    axum::extract::ConnectInfo(peer): axum::extract::ConnectInfo<std::net::SocketAddr>,
    headers: HeaderMap,
    Json(p): Json<AuthPayload>,
) -> axum::response::Response {
    use axum::response::IntoResponse;
    let mat = norm_matricule(&p.matricule);
    let ip = client_ip(&headers, peer);
    let keys = [
        (format!("mi:{mat}|{ip}"), FREE_TRIES),
        (format!("ip:{ip}"), FREE_TRIES_IP),
        (format!("m:{mat}"), FREE_TRIES_MAT),
    ];
    let names: Vec<String> = keys.iter().map(|k| k.0.clone()).collect();
    let wait = locked_for(&state, &names).await;
    if wait > 0 {
        return too_many(wait);
    }
    match check_login(&state, &mat, &p.password).await {
        Some(user) => {
            {
                let mut fails = state.login_fails.lock().await;
                for k in &names {
                    fails.remove(k);
                }
            }
            let token = open_session(&state, &user.id).await;
            Json(serde_json::json!({ "token": token, "user": user.public() })).into_response()
        }
        None => {
            // Delai fixe sur chaque echec, puis blocage progressif.
            tokio::time::sleep(std::time::Duration::from_millis(800)).await;
            let wait = record_fail(&state, &keys).await;
            if wait > 0 {
                tracing::warn!("connexion bloquee {wait} s pour '{mat}'");
                too_many(wait)
            } else {
                StatusCode::UNAUTHORIZED.into_response()
            }
        }
    }
}

pub(super) async fn check_login(state: &AppState, mat: &str, password: &str) -> Option<User> {
    let users = state.users.lock().await;
    if !valid_matricule(mat) {
        return None;
    }
    let user = users
        .iter()
        .find(|u| norm_matricule(&u.matricule) == mat)
        .cloned();
    let total = users.len();
    drop(users);
    let Some(user) = user else {
        tracing::warn!("matricule inconnu : '{}' ({} comptes en base)", mat, total);
        return None;
    };
    if !verify_password(password, &user.pass) {
        tracing::warn!("mauvais mot de passe pour '{}'", mat);
        return None;
    }
    Some(user)
}

pub async fn auth_me(
    State(state): State<AppState>,
    headers: HeaderMap,
) -> Result<Json<UserPublic>, StatusCode> {
    authed(&state, &headers)
        .await
        .map(|u| Json(u.public()))
        .ok_or(StatusCode::UNAUTHORIZED)
}

// Regles du mot de passe choisi par l'utilisateur.
pub fn password_ok(pw: &str, matricule: &str) -> bool {
    let n = pw.chars().count();
    (MIN_PASSWORD..=MAX_PASSWORD).contains(&n)
        && !pw.chars().all(|c| c.is_ascii_digit())
        && !pw.contains(matricule)
        && pw != DEMO_PASSWORD
}

#[derive(Deserialize)]
pub struct PasswordPayload {
    pub old: String,
    pub new: String,
}

// PUT /api/me/password : changer son mot de passe (l'ancien est exige). Les
// autres sessions du compte sont fermees ; celle-ci reste ouverte.
pub async fn me_password(
    State(state): State<AppState>,
    headers: HeaderMap,
    Json(p): Json<PasswordPayload>,
) -> axum::response::Response {
    use axum::response::IntoResponse;
    let Some(me) = authed(&state, &headers).await else {
        return StatusCode::UNAUTHORIZED.into_response();
    };
    if !verify_password(&p.old, &me.pass) {
        tokio::time::sleep(std::time::Duration::from_millis(800)).await;
        return (StatusCode::FORBIDDEN, "Mot de passe actuel incorrect.").into_response();
    }
    if !password_ok(&p.new, &me.matricule) || p.new == p.old {
        return (
            StatusCode::UNPROCESSABLE_ENTITY,
            "Mot de passe trop faible : 8 caractères minimum, pas uniquement des chiffres, sans votre matricule, différent de l'actuel.",
        )
            .into_response();
    }
    let hash = hash_password(&p.new);
    let out = {
        let mut users = state.users.lock().await;
        let Some(u) = users.iter_mut().find(|u| u.id == me.id) else {
            return StatusCode::UNAUTHORIZED.into_response();
        };
        u.pass = hash;
        u.must_change = false;
        let out = u.public();
        state.db.save(USERS, &*users).await;
        out
    };
    let keep = bearer(&headers).map(session_key).unwrap_or_default();
    let mut sessions = state.sessions.lock().await;
    sessions.retain(|k, s| s.user != me.id || *k == keep);
    state.db.save(SESSIONS, &*sessions).await;
    Json(out).into_response()
}
