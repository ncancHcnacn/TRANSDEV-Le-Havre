// Notifications internes : messages non lus par fil, tickets Mobirecord.
// Le serveur ne connait que les metadonnees (qui, quand) : le texte reste chiffre.
// "Lu" = l'utilisateur a ouvert le fil (GET /api/chat) apres le message.
use axum::{
    extract::State,
    http::{HeaderMap, StatusCode},
    response::Json,
};
use serde::Serialize;
use std::collections::HashMap;

use crate::{
    infra::db::Db,
    infra::state::{AppState, READS},
};

// utilisateur -> (fil "role|conducteur" -> horodatage de derniere lecture)
pub type Reads = HashMap<String, HashMap<String, u64>>;

pub async fn load_reads(db: &Db) -> Reads {
    db.load(READS).await.unwrap_or_default()
}

pub async fn mark_conv_read(state: &AppState, user: &str, conv: &str, at: u64) {
    mark_key(state, user, &format!("conv|{conv}"), at).await;
}

// Lecture d'une source quelconque ("role|conducteur" pour un fil, "ticket|num"...).
pub async fn mark_key(state: &AppState, user: &str, k: &str, at: u64) {
    let mut r = state.reads.lock().await;
    let e = r.entry(user.to_string()).or_default();
    if e.get(k).copied().unwrap_or(0) < at {
        e.insert(k.to_string(), at);
        state.db.save(READS, &*r).await;
    }
}

#[derive(Serialize)]
pub struct Notif {
    pub kind: &'static str,
    // Conversation concernee (kind "chat").
    #[serde(skip_serializing_if = "Option::is_none")]
    pub conv: Option<String>,
    pub role: String,
    // Interlocuteur du fil (le client l'ignore s'il n'est pas cote fonction).
    pub user: Option<String>,
    pub title: String,
    pub count: usize,
    pub at: u64,
    // Ticket concerne (kind "ticket") et resume du changement.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub ticket: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub text: Option<String>,
}

pub async fn notifs_get(
    State(state): State<AppState>,
    headers: HeaderMap,
) -> Result<Json<Vec<Notif>>, StatusCode> {
    let me = crate::auth::user(&state, &headers).await?;
    Ok(Json(collect(&state, &me).await))
}

// POST /api/notifs/read : tout marquer comme lu (fils et signalements en attente).
pub async fn notifs_read_all(
    State(state): State<AppState>,
    headers: HeaderMap,
) -> Result<StatusCode, StatusCode> {
    let me = crate::auth::user(&state, &headers).await?;
    for n in collect(&state, &me).await {
        let key = match (&n.conv, &n.ticket) {
            (Some(c), _) => format!("conv|{c}"),
            (_, Some(t)) => crate::content::tickets::read_key(t),
            _ => continue,
        };
        mark_key(&state, &me.id, &key, n.at).await;
    }
    Ok(StatusCode::NO_CONTENT)
}

async fn collect(state: &AppState, me: &crate::auth::User) -> Vec<Notif> {
    let reads = state
        .reads
        .lock()
        .await
        .get(&me.id)
        .cloned()
        .unwrap_or_default();
    let users = state.users.lock().await;
    let msgs = state.messages.lock().await;
    let mut by: HashMap<String, Notif> = HashMap::new();
    for m in msgs.iter() {
        if !crate::messaging::chat::in_thread(me, m) || m.from == me.id {
            continue;
        }
        // Cote fonction : le fil porte le nom de l'interlocuteur ; sinon, celui
        // du membre du staff de la fonction.
        let side = me.role == "staff" && me.function.as_deref() == Some(m.role.as_str());
        let k = format!("conv|{}", m.conv);
        // Lecture enregistree avant les conversations separees : cle du fil.
        let old = reads.get(&format!("{}|{}", m.role, m.driver)).copied();
        if m.at <= reads.get(&k).copied().or(old).unwrap_or(0) {
            continue;
        }
        let n = by.entry(k).or_insert_with(|| Notif {
            kind: "chat",
            conv: Some(m.conv.clone()),
            role: m.role.clone(),
            user: Some(m.driver.clone()),
            title: if side {
                users
                    .iter()
                    .find(|u| u.id == m.driver)
                    .map(|u| u.display.clone())
                    .unwrap_or_default()
            } else {
                users
                    .iter()
                    .find(|u| u.role == "staff" && u.function.as_deref() == Some(m.role.as_str()))
                    .map(|u| u.display.clone())
                    .unwrap_or_else(|| m.role.clone())
            },
            count: 0,
            at: 0,
            ticket: None,
            text: None,
        });
        n.count += 1;
        n.at = n.at.max(m.at);
    }
    let mut list: Vec<Notif> = by.into_values().collect();
    // Tickets Mobirecord nouveaux ou mis a jour, pour l'agent concerne.
    for t in crate::content::tickets::unread_for(&state.tickets.lock().await, me, &reads) {
        let what = [t.precisions.as_str(), t.categorie.as_str()]
            .into_iter()
            .find(|s| !s.is_empty())
            .unwrap_or("Signalement");
        list.push(Notif {
            kind: "ticket",
            conv: None,
            role: String::new(),
            user: None,
            title: format!("Signalement n°{}", t.num),
            count: 1,
            at: t.changed,
            ticket: Some(t.id.clone()),
            text: Some(if t.change == "new" {
                format!("Nouveau · {what}")
            } else {
                format!("Mis à jour · {}", t.statut)
            }),
        });
    }
    list.sort_by(|a, b| b.at.cmp(&a.at));
    list
}
