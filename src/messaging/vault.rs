// Coffre de cle (« code de messagerie ») : retrouver son historique chiffre
// sur un nouvel appareil, meme si l'ancien est perdu.
//
// Chaque compte peut avoir une cle de compte, en plus des cles d'appareil.
// Sa cle privee est chiffree SUR LE TELEPHONE avec une cle derivee du code de
// messagerie (PBKDF2-SHA256, 600 000 iterations, AES-GCM) ; le serveur ne
// stocke que ce coffre opaque et la cle publique. La cle de compte est
// declaree comme un appareil (id "v-...") : chaque message est donc aussi
// chiffre pour elle. Sur un nouvel appareil, le code ouvre le coffre et tout
// l'historique redevient lisible. Sans le code, le serveur ne peut rien lire.
use axum::{
    extract::State,
    http::{HeaderMap, StatusCode},
    response::Json,
};
use serde::{Deserialize, Serialize};
use std::collections::HashMap;

use crate::{
    auth::{authed, valid_device_id, valid_pubkey, Device},
    infra::db::Db,
    infra::state::{now_secs, AppState, USERS, VAULTS},
};

pub const PREFIX: &str = "v-";
const MAX_VAULT: usize = 4096;
pub const LABEL: &str = "Coffre (code de messagerie)";

#[derive(Serialize, Deserialize, Clone)]
pub struct Vault {
    // Appareil virtuel de la cle de compte.
    pub dev: String,
    // {v, salt, iter, iv, ct} : cle privee chiffree par le code (opaque ici).
    pub vault: String,
}

pub type Vaults = HashMap<String, Vault>;

pub async fn load_vaults(db: &Db) -> Vaults {
    db.load(VAULTS).await.unwrap_or_default()
}

pub fn is_vault_dev(id: &str) -> bool {
    id.starts_with(PREFIX)
}

fn valid_vault(s: &str) -> bool {
    if s.len() > MAX_VAULT {
        return false;
    }
    let Ok(v) = serde_json::from_str::<serde_json::Value>(s) else {
        return false;
    };
    let text = |k: &str| {
        v.get(k)
            .and_then(|x| x.as_str())
            .is_some_and(|x| !x.is_empty())
    };
    v.get("v").and_then(|x| x.as_u64()) == Some(1)
        && v.get("iter")
            .and_then(|x| x.as_u64())
            .is_some_and(|n| n >= 100_000)
        && text("salt")
        && text("iv")
        && text("ct")
}

// GET /api/me/vault : mon coffre (null si pas encore de code de messagerie).
pub async fn vault_get(
    State(state): State<AppState>,
    headers: HeaderMap,
) -> Result<Json<Option<Vault>>, StatusCode> {
    let me = crate::auth::user(&state, &headers).await?;
    Ok(Json(state.vaults.lock().await.get(&me.id).cloned()))
}

#[derive(Deserialize)]
pub struct VaultPut {
    pub dev: String,
    pub pubkey: String,
    pub vault: String,
}

// PUT /api/me/vault : creer le coffre, changer de code (meme cle) ou repartir
// d'une nouvelle cle (code oublie : l'ancien appareil-coffre est retire).
pub async fn vault_put(
    State(state): State<AppState>,
    headers: HeaderMap,
    Json(p): Json<VaultPut>,
) -> StatusCode {
    let Some(me) = authed(&state, &headers).await else {
        return StatusCode::UNAUTHORIZED;
    };
    if !is_vault_dev(&p.dev)
        || !valid_device_id(&p.dev)
        || !valid_pubkey(&p.pubkey)
        || !valid_vault(&p.vault)
    {
        return StatusCode::BAD_REQUEST;
    }
    let mut vaults = state.vaults.lock().await;
    {
        let mut users = state.users.lock().await;
        let Some(u) = users.iter_mut().find(|u| u.id == me.id) else {
            return StatusCode::UNAUTHORIZED;
        };
        // Changement de code : meme cle, la cle publique ne doit pas changer.
        if let Some(d) = u.devices.iter().find(|d| d.id == p.dev) {
            if d.pubkey != p.pubkey {
                return StatusCode::CONFLICT;
            }
        } else {
            u.devices.retain(|d| !is_vault_dev(&d.id));
            u.devices.push(Device {
                id: p.dev.clone(),
                pubkey: p.pubkey,
                label: LABEL.into(),
                at: now_secs(),
            });
        }
        state.db.save(USERS, &*users).await;
    }
    vaults.insert(
        me.id.clone(),
        Vault {
            dev: p.dev,
            vault: p.vault,
        },
    );
    state.db.save(VAULTS, &*vaults).await;
    StatusCode::NO_CONTENT
}

pub async fn forget_user(state: &AppState, id: &str) {
    let mut v = state.vaults.lock().await;
    if v.remove(id).is_some() {
        state.db.save(VAULTS, &*v).await;
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn vault_shape() {
        assert!(valid_vault(
            r#"{"v":1,"iter":600000,"salt":"cw==","iv":"aXY=","ct":"Y3Q="}"#
        ));
        // Trop peu d'iterations : code trop facile a casser.
        assert!(!valid_vault(
            r#"{"v":1,"iter":1000,"salt":"cw==","iv":"aXY=","ct":"Y3Q="}"#
        ));
        assert!(!valid_vault(
            r#"{"v":1,"iter":600000,"salt":"cw==","iv":"aXY="}"#
        ));
        assert!(is_vault_dev("v-0123") && !is_vault_dev("d-0123"));
    }
}
