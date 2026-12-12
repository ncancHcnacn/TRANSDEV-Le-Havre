// Messagerie chiffree de bout en bout. Une conversation relie une fonction
// (infirmiere, prevention, manager de proximite : tout son staff) et un
// interlocuteur (conducteur ou autre membre du staff). Chaque conversation a
// son objet (chiffre lui aussi) et sa date de suppression, choisie a la
// creation et modifiable ensuite : plusieurs conversations separees peuvent
// exister entre les memes personnes.
//
// Le serveur ne voit jamais le texte : il stocke une enveloppe opaque (payload)
// chiffree sur le telephone (AES-GCM), dont la cle est re-chiffree pour chaque
// destinataire avec sa cle publique ECDH (voir static/js/crypto.js). Le serveur
// ne fait que router les enveloppes et designer les destinataires legitimes.
use crate::{
    auth::{authed, User},
    infra::db::Db,
    infra::state::{now_secs, uid, AppState, CHAT, CONVS},
};
use axum::{
    extract::{Query, State},
    http::{HeaderMap, StatusCode},
    response::Json,
};
use serde::{Deserialize, Serialize};

mod model;
mod read;
mod send;
mod typing;
pub use model::*;
pub use read::*;
pub use send::*;
pub use typing::*;

// Membre de la fonction `role` : il recoit les messages adresses a la fonction.
pub(crate) fn member(u: &User, role: &str) -> bool {
    u.role == "staff" && u.function.as_deref() == Some(role)
}

// Interlocuteur du fil demande : un membre de la fonction le designe (`user`,
// tout compte hors de la fonction) ; pour les autres, l'interlocuteur c'est moi.
pub(crate) fn thread_peer(
    me: &User,
    role: &str,
    user: Option<&str>,
    users: &[User],
) -> Result<String, StatusCode> {
    if !valid_role(role) {
        return Err(StatusCode::BAD_REQUEST);
    }
    if !member(me, role) {
        return Ok(me.id.clone());
    }
    let peer = user
        .filter(|s| !s.is_empty())
        .ok_or(StatusCode::BAD_REQUEST)?;
    users
        .iter()
        .find(|u| u.id == peer && !member(u, role))
        .map(|u| u.id.clone())
        .ok_or(StatusCode::NOT_FOUND)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn conv(id: &str, exp: u64) -> Conv {
        Conv {
            id: id.into(),
            role: "infirmiere".into(),
            driver: "u1".into(),
            subject: String::new(),
            by: "u1".into(),
            at: 0,
            exp,
        }
    }
    fn msg(id: &str, conv: &str, exp: u64) -> Message {
        Message {
            id: id.into(),
            from: "u1".into(),
            from_display: "U".into(),
            role: "infirmiere".into(),
            driver: "u1".into(),
            payload: "x".into(),
            conv: conv.into(),
            at: 0,
            exp,
        }
    }

    #[test]
    fn expired_conversation_takes_its_messages() {
        let later = now_secs() + 3600;
        let mut convs = vec![conv("a", later), conv("b", 1)];
        let mut msgs = vec![
            msg("1", "a", later),
            msg("2", "b", later),
            msg("3", "a", 1),
            msg("4", "zz", later),
        ];
        assert!(purge(&mut convs, &mut msgs));
        assert_eq!(convs.len(), 1);
        // Seul le message encore valable d'une conversation encore valable reste.
        assert_eq!(
            msgs.iter().map(|m| m.id.as_str()).collect::<Vec<_>>(),
            ["1"]
        );
        assert!(!purge(&mut convs, &mut msgs));
    }
}
