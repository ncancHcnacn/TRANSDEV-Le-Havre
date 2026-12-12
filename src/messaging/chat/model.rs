// Conversations et messages : types, chargement, droits d'acces, purge.
use super::*;

// Texte ou message vocal (60 s max, chiffre) : 512 Kio par enveloppe.
pub(super) const MAX_PAYLOAD: usize = 512 * 1024;

// Objet chiffre : quelques dizaines de caracteres + cles des destinataires.
pub(super) const MAX_SUBJECT: usize = 32 * 1024;

#[derive(Serialize, Deserialize, Clone)]
pub struct Conv {
    pub id: String,
    pub role: String,
    // Interlocuteur face a la fonction.
    pub driver: String,
    // Objet chiffre (meme enveloppe qu'un message) ; vide = conversation
    // anterieure aux objets.
    #[serde(default)]
    pub subject: String,
    pub by: String,
    pub at: u64,
    // Suppression de la conversation et de tous ses messages.
    pub exp: u64,
}

#[derive(Serialize, Deserialize, Clone)]
pub struct Message {
    pub id: String,
    pub from: String,
    pub from_display: String,
    pub role: String,
    // Interlocuteur du fil face a la fonction (nom historique : souvent un
    // conducteur, parfois un membre du staff d'une autre fonction).
    #[serde(default)]
    pub driver: String,
    #[serde(default)]
    pub payload: String,
    // Conversation du message (voir Conv).
    #[serde(default)]
    pub conv: String,
    pub at: u64,
    // Message ephemere : supprime du serveur a cette date (0 = ancien message).
    #[serde(default)]
    pub exp: u64,
}

// Message dans une conversation existante (`conv`), ou premier message d'une
// nouvelle conversation (`role`, `to`, `subject` chiffre, `ttl`).
#[derive(Deserialize)]
pub struct ChatPost {
    #[serde(default)]
    pub conv: Option<String>,
    #[serde(default)]
    pub role: String,
    pub to: Option<String>,
    pub payload: String,
    #[serde(default)]
    pub subject: String,
    // Delai avant suppression de la conversation (secondes), voir TTLS.
    #[serde(default)]
    pub ttl: u64,
}

// Durees proposees : 1 h, 24 h, 7 jours, 30 jours.
pub const TTLS: &[u64] = &[3600, 86400, 7 * 86400, 30 * 86400];

pub(super) const DEFAULT_TTL: u64 = 86400;

// Supprime conversations et messages expires (et les messages orphelins) ;
// vrai si quelque chose a ete retire.
pub fn purge(convs: &mut Vec<Conv>, msgs: &mut Vec<Message>) -> bool {
    let now = now_secs();
    let (nc, nm) = (convs.len(), msgs.len());
    convs.retain(|c| c.exp > now);
    msgs.retain(|m| (m.exp == 0 || m.exp > now) && convs.iter().any(|c| c.id == m.conv));
    convs.len() != nc || msgs.len() != nm
}

// Tache de fond : les conversations expirees disparaissent aussi du disque.
pub async fn purge_loop(state: AppState) {
    let mut tick = tokio::time::interval(std::time::Duration::from_secs(30));
    loop {
        tick.tick().await;
        let mut convs = state.convs.lock().await;
        let mut msgs = state.messages.lock().await;
        if purge(&mut convs, &mut msgs) {
            state.db.save(CONVS, &*convs).await;
            state.db.save(CHAT, &*msgs).await;
        }
    }
}

#[derive(Deserialize)]
pub struct ChatQuery {
    pub role: Option<String>,
    pub user: Option<String>,
    // Le telephone a deja dechiffre les messages anterieurs a cette date : on
    // ne renvoie pas leur enveloppe (les messages vocaux pesent lourd).
    #[serde(default)]
    pub since: u64,
    pub conv: Option<String>,
    // Lecture technique (synchronisation des cles) : ne marque pas comme lu.
    #[serde(default)]
    pub peek: bool,
}

#[derive(Serialize)]
pub struct Thread {
    pub id: String,
    pub role: String,
    pub user_id: String,
    pub display: String,
    pub subject: String,
    pub at: u64,
    pub exp: u64,
    pub last_at: u64,
    pub count: usize,
}

// Un destinataire = un appareil (id d'appareil, compte, cle publique).
#[derive(Serialize)]
pub struct Recipient {
    pub id: String,
    pub user: String,
    pub display: String,
    pub pubkey: String,
}

// Fonctions joignables par la messagerie (un fil par conducteur et fonction).
pub const FUNCTIONS: &[&str] = &["infirmiere", "prevention", "chef_equipe"];

pub(super) fn valid_role(r: &str) -> bool {
    FUNCTIONS.contains(&r)
}

// Charge les messages en purgeant les anciens messages en clair (avant E2E).
pub async fn load_messages(db: &Db) -> Vec<Message> {
    let raw: Vec<serde_json::Value> = db.load(CHAT).await.unwrap_or_default();
    let before = raw.len();
    let msgs: Vec<Message> = raw
        .into_iter()
        .filter_map(|v| serde_json::from_value::<Message>(v).ok())
        .filter(|m| !m.payload.is_empty() && !m.driver.is_empty())
        .collect();
    let mut msgs = msgs;
    // Messages anterieurs aux messages ephemeres : duree maximale (30 jours).
    let max_ttl = TTLS[TTLS.len() - 1];
    for m in msgs.iter_mut().filter(|m| m.exp == 0) {
        m.exp = m.at + max_ttl;
    }
    let now = now_secs();
    msgs.retain(|m| m.exp > now);
    if msgs.len() != before {
        tracing::warn!(
            "chat : {} ancien(s) message(s) non chiffre(s) supprime(s)",
            before - msgs.len()
        );
        db.save(CHAT, &msgs).await;
    }
    msgs
}

// Conversations ; les messages d'avant les conversations separees sont
// regroupes en une conversation sans objet par (fonction, interlocuteur).
pub async fn load_convs(db: &Db, msgs: &mut [Message]) -> Vec<Conv> {
    let mut convs: Vec<Conv> = db.load(CONVS).await.unwrap_or_default();
    let mut changed = false;
    for m in msgs.iter_mut() {
        if convs.iter().any(|c| c.id == m.conv) {
            continue;
        }
        let id = format!("c-{}-{}", m.role, m.driver);
        match convs.iter_mut().find(|c| c.id == id) {
            Some(c) => {
                c.exp = c.exp.max(m.exp);
                c.at = c.at.min(m.at);
            }
            None => convs.push(Conv {
                id: id.clone(),
                role: m.role.clone(),
                driver: m.driver.clone(),
                subject: String::new(),
                by: m.from.clone(),
                at: m.at,
                exp: m.exp,
            }),
        }
        m.conv = id;
        changed = true;
    }
    if changed {
        tracing::info!("chat : anciens fils regroupes en conversations");
        db.save(CONVS, &convs).await;
        db.save(CHAT, &msgs.to_vec()).await;
    }
    convs
}

// Je participe a cette conversation (cote fonction ou cote interlocuteur).
pub fn in_conv(me: &User, c: &Conv) -> bool {
    member(me, &c.role) || c.driver == me.id
}

// Conversation `id` si j'y participe.
pub(super) fn my_conv<'a>(
    me: &User,
    convs: &'a mut [Conv],
    id: &str,
) -> Result<&'a mut Conv, StatusCode> {
    let c = convs
        .iter_mut()
        .find(|c| c.id == id && c.exp > now_secs())
        .ok_or(StatusCode::NOT_FOUND)?;
    if in_conv(me, c) {
        Ok(c)
    } else {
        Err(StatusCode::FORBIDDEN)
    }
}

// Je participe au fil de ce message (cote fonction ou cote interlocuteur).
pub fn in_thread(me: &User, m: &Message) -> bool {
    member(me, &m.role) || m.driver == me.id
}
