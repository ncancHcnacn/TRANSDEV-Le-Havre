// Comptes et horaires : argon2, sessions a jeton, dispos staff.
use crate::infra::state::{now_secs, random_hex, uid, AppState, SESSIONS, USERS};
use argon2::{
    password_hash::{PasswordHasher, SaltString},
    Argon2, PasswordHash, PasswordVerifier,
};
use axum::{
    extract::{Path, State},
    http::{HeaderMap, StatusCode},
    response::Json,
};
use rand_core::OsRng;
use serde::{Deserialize, Serialize};

mod account;
mod login;
mod model;
mod seed;
mod session;
mod staff;
pub use account::*;
pub use login::*;
pub use model::*;
pub use seed::*;
pub use session::*;
pub use staff::*;

// Cle publique P-256 brute (65 octets) encodee en base64 : 88 caracteres.
pub(crate) fn valid_pubkey(k: &str) -> bool {
    k.len() == 88
        && k.ends_with('=')
        && k.chars()
            .all(|c| c.is_ascii_alphanumeric() || c == '+' || c == '/' || c == '=')
}

pub(crate) fn valid_device_id(d: &str) -> bool {
    !d.is_empty() && d.len() <= 40 && d.chars().all(|c| c.is_ascii_alphanumeric() || c == '-')
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn regles_mot_de_passe() {
        assert!(!super::password_ok("1234", "9007"));
        assert!(!super::password_ok("12345678", "9007"));
        assert!(!super::password_ok("abc9007xyz", "9007"));
        assert!(!super::password_ok("court1", "9007"));
        assert!(super::password_ok("bus-du-matin", "9007"));
    }

    #[test]
    fn blocage_progressif() {
        assert_eq!(lock_secs(1, FREE_TRIES), 0);
        assert_eq!(lock_secs(2, FREE_TRIES), 0);
        assert_eq!(lock_secs(3, FREE_TRIES), 30);
        assert_eq!(lock_secs(4, FREE_TRIES), 60);
        assert_eq!(lock_secs(5, FREE_TRIES), 120);
        assert_eq!(lock_secs(40, FREE_TRIES), LOCK_MAX);
        assert_eq!(lock_secs(9, FREE_TRIES_IP), 0);
    }
}
