// Alertes par email du staff (managers de proximite surtout) : DEMONSTRATION.
// Quand quelqu'un ecrit a la fonction d'un membre du staff qui a donne son
// adresse, un email d'alerte est prepare. Il ne contient jamais le message
// (chiffre de bout en bout, illisible pour le serveur) : seulement qui a
// ecrit et a quel service. Aucun email ne part vraiment : ils vont dans une
// boite d'envoi en memoire, visible par le destinataire dans « Mon compte ».
// Pour la production : remplacer `deliver` par un envoi SMTP.
use axum::{
    extract::State,
    http::{HeaderMap, StatusCode},
    response::Json,
};
use serde::{Deserialize, Serialize};
use std::collections::HashMap;

use crate::{
    auth::User,
    infra::db::Db,
    infra::state::{now_secs, AppState, ALERTS},
};

// Pas plus d'un email par conversation et par destinataire toutes les 30 min.
const THROTTLE: u64 = 30 * 60;
const MAX_OUTBOX: usize = 200;

// compte -> adresse email d'alerte
pub type Alerts = HashMap<String, String>;

#[derive(Serialize, Clone)]
pub struct Email {
    #[serde(skip)]
    pub user: String,
    #[serde(skip)]
    pub key: String,
    pub to: String,
    pub subject: String,
    pub body: String,
    pub at: u64,
}

pub async fn load_alerts(db: &Db) -> Alerts {
    db.load(ALERTS).await.unwrap_or_default()
}

pub fn valid_email(s: &str) -> bool {
    let Some((local, domain)) = s.split_once('@') else {
        return false;
    };
    s.len() <= 120
        && !local.is_empty()
        && domain.contains('.')
        && !domain.starts_with('.')
        && !domain.ends_with('.')
        && !domain.contains('@')
        && s.chars().all(|c| c.is_ascii_graphic())
}

fn fn_label(role: &str) -> &'static str {
    match role {
        "infirmiere" => "Infirmière",
        "prevention" => "Prévention",
        "chef_equipe" => "Manager de proximité",
        _ => "Administration",
    }
}

// Message ecrit a la fonction `role` (conversation `conv`) par `from` :
// alerte pour les membres de la fonction qui l'ont activee.
pub async fn on_message(
    state: &AppState,
    from: &User,
    role: &str,
    conv: &str,
    new_conv: bool,
    users: &[User],
) {
    if crate::messaging::chat::member(from, role) {
        return;
    }
    let alerts = state.alerts.lock().await.clone();
    let now = now_secs();
    let mut outbox = state.outbox.lock().await;
    for u in users
        .iter()
        .filter(|u| u.id != from.id && crate::messaging::chat::member(u, role))
    {
        let Some(to) = alerts.get(&u.id) else {
            continue;
        };
        let key = format!("{}|{conv}", u.id);
        if outbox
            .iter()
            .any(|e| e.key == key && now.saturating_sub(e.at) < THROTTLE)
        {
            continue;
        }
        let what = if new_conv {
            "a ouvert une nouvelle conversation"
        } else {
            "vous a écrit"
        };
        outbox.push(Email {
            user: u.id.clone(),
            key,
            to: to.clone(),
            subject: format!("Mon Espace : {} {what}", from.display),
            body: format!(
                "Bonjour {},\n\n{} {what} ({}).\n\nLe message est chiffré : il ne peut être lu que dans l'application Mon Espace, rubrique Discuter.\n\nCet email est automatique, merci de ne pas y répondre.\nPour ne plus recevoir ces alertes : Mon Espace › Mon compte › Alertes par email.",
                u.prenom,
                from.display,
                fn_label(role)
            ),
            at: now,
        });
        tracing::info!("alerte email (demo) preparee pour le compte {}", u.id);
    }
    let n = outbox.len();
    if n > MAX_OUTBOX {
        outbox.drain(..n - MAX_OUTBOX);
    }
}

#[derive(Serialize)]
pub struct AlertsView {
    pub email: Option<String>,
    // Derniers emails prepares pour moi (apercu de la demonstration).
    pub emails: Vec<Email>,
}

pub async fn alerts_get(
    State(state): State<AppState>,
    headers: HeaderMap,
) -> Result<Json<AlertsView>, StatusCode> {
    let me = crate::auth::user(&state, &headers).await?;
    let email = state.alerts.lock().await.get(&me.id).cloned();
    let mut emails: Vec<Email> = state
        .outbox
        .lock()
        .await
        .iter()
        .filter(|e| e.user == me.id)
        .cloned()
        .collect();
    emails.reverse();
    emails.truncate(20);
    Ok(Json(AlertsView { email, emails }))
}

#[derive(Deserialize)]
pub struct AlertsPut {
    // Vide : alertes desactivees.
    pub email: String,
}

// PUT /api/me/alerts : staff seulement.
pub async fn alerts_put(
    State(state): State<AppState>,
    headers: HeaderMap,
    Json(p): Json<AlertsPut>,
) -> StatusCode {
    let me = match crate::auth::staff(&state, &headers).await {
        Ok(me) => me,
        Err(code) => return code,
    };
    let email = p.email.trim();
    if !email.is_empty() && !valid_email(email) {
        return StatusCode::BAD_REQUEST;
    }
    let mut alerts = state.alerts.lock().await;
    if email.is_empty() {
        alerts.remove(&me.id);
    } else {
        alerts.insert(me.id.clone(), email.to_string());
    }
    state.db.save(ALERTS, &*alerts).await;
    StatusCode::NO_CONTENT
}

// Compte supprime : plus d'alertes.
pub async fn forget_user(state: &AppState, id: &str) {
    let mut alerts = state.alerts.lock().await;
    if alerts.remove(id).is_some() {
        state.db.save(ALERTS, &*alerts).await;
    }
    state.outbox.lock().await.retain(|e| e.user != id);
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn email_addresses() {
        assert!(valid_email("manager@exemple.fr"));
        assert!(!valid_email("manager@exemple"));
        assert!(!valid_email("pas une adresse@exemple.fr"));
        assert!(!valid_email("@exemple.fr"));
        assert!(!valid_email("a@b@exemple.fr"));
    }
}
