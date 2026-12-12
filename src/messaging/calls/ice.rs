// Relais STUN/TURN : identifiants temporaires (format TURN REST API de coturn).
use super::*;

// ---------- Relais STUN/TURN ----------
// Sur deux reseaux differents (4G <-> Wi-Fi), les telephones ne se joignent pas
// directement : STUN leur donne leur adresse publique, et TURN (coturn, voir
// docker-compose.yml) relaie l'image quand le direct est impossible. Le flux
// reste chiffre de bout en bout (DTLS-SRTP) : le relais ne peut pas le lire.
//
// ICE_URLS : adresses separees par des virgules, ex.
//   stun:turn.exemple.fr:3478,turn:turn.exemple.fr:3478?transport=udp,turn:turn.exemple.fr:3478?transport=tcp
// TURN_SECRET : secret partage avec coturn (--static-auth-secret), 16 caracteres min.
// Identifiants temporaires (« TURN REST API ») : utilisateur = "expiration:compte",
// mot de passe = base64(HMAC-SHA1(secret, utilisateur)), valables CRED_SECS.
pub(super) const CRED_SECS: u64 = 6 * 3600;

pub(super) const MIN_SECRET: usize = 16;

#[derive(Serialize, PartialEq, Debug)]
pub struct IceServer {
    pub urls: Vec<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub username: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub credential: Option<String>,
}

pub(super) fn b64(data: &[u8]) -> String {
    const T: &[u8; 64] = b"ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
    let mut out = String::new();
    for c in data.chunks(3) {
        let n = (u32::from(c[0]) << 16)
            | (u32::from(*c.get(1).unwrap_or(&0)) << 8)
            | u32::from(*c.get(2).unwrap_or(&0));
        for i in 0..4 {
            if i <= c.len() {
                out.push(T[(n >> (18 - 6 * i)) as usize & 63] as char);
            } else {
                out.push('=');
            }
        }
    }
    out
}

pub fn turn_password(secret: &str, username: &str) -> String {
    use hmac::{Hmac, Mac};
    let mut mac = <Hmac<sha1::Sha1> as Mac>::new_from_slice(secret.as_bytes())
        .expect("HMAC : cle de toute taille");
    mac.update(username.as_bytes());
    b64(&mac.finalize().into_bytes())
}

// Liste des serveurs pour ce compte (vide = reseau local seulement).
pub fn ice_servers(urls: &str, secret: &str, user: &str, now: u64) -> Vec<IceServer> {
    let list: Vec<String> = urls
        .split(',')
        .map(|u| u.trim().to_string())
        .filter(|u| u.starts_with("stun:") || u.starts_with("turn:") || u.starts_with("turns:"))
        .collect();
    let (turn, stun): (Vec<String>, Vec<String>) =
        list.into_iter().partition(|u| !u.starts_with("stun:"));
    let mut out = vec![];
    if !stun.is_empty() {
        out.push(IceServer {
            urls: stun,
            username: None,
            credential: None,
        });
    }
    if !turn.is_empty() && secret.len() >= MIN_SECRET {
        let username = format!("{}:{user}", now + CRED_SECS);
        let credential = turn_password(secret, &username);
        out.push(IceServer {
            urls: turn,
            username: Some(username),
            credential: Some(credential),
        });
    }
    out
}

// GET /api/calls/ice : serveurs STUN/TURN et identifiants temporaires.
pub async fn call_ice(
    State(state): State<AppState>,
    headers: HeaderMap,
) -> Result<Json<Vec<IceServer>>, StatusCode> {
    let me = crate::auth::user(&state, &headers).await?;
    let urls = std::env::var("ICE_URLS").unwrap_or_default();
    let secret = std::env::var("TURN_SECRET").unwrap_or_default();
    Ok(Json(ice_servers(&urls, &secret, &me.id, now_secs())))
}

// Verification au demarrage : configuration TURN incomplete = avertissement.
pub fn check_ice_config() {
    let urls = std::env::var("ICE_URLS").unwrap_or_default();
    let secret = std::env::var("TURN_SECRET").unwrap_or_default();
    if urls.contains("turn") && secret.len() < MIN_SECRET {
        tracing::warn!("ICE_URLS contient un relais TURN mais TURN_SECRET est absent ou trop court ({MIN_SECRET} caracteres min.) : relais desactive");
    } else if urls.trim().is_empty() {
        tracing::info!("appels video : reseau local seulement (ICE_URLS non defini)");
    } else {
        tracing::info!("appels video : relais STUN/TURN configure");
    }
}
