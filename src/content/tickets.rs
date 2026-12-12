// Signalements (tickets) issus de Mobirecord.
//
// L'export CSV de Mobirecord (separateur ";") est importe par le staff
// (ecran Administration ou POST /api/tickets/import, automatisable). Chaque
// agent voit les tickets ou il apparait (Agent ou Declarant, reperes par le
// matricule entre parentheses). Un ticket nouveau ou modifie (statut, date de
// modification...) declenche une notification pour l'agent concerne.
use axum::{
    extract::{Path, State},
    http::{HeaderMap, StatusCode},
    response::Json,
};
use serde::{Deserialize, Serialize};

use crate::{
    auth::{authed, User},
    infra::db::Db,
    infra::state::{now_secs, AppState, TICKETS},
};

pub const MAX_IMPORT: usize = 10 * 1024 * 1024;

#[derive(Serialize, Deserialize, Clone, PartialEq)]
pub struct Change {
    pub at: u64,
    pub statut: String,
    // Date de modification Mobirecord ("AAAA-MM-JJ HH:MM") et auteur.
    pub modified: String,
    pub by: String,
}

#[derive(Serialize, Deserialize, Clone, Default)]
pub struct Ticket {
    // Identifiant stable : le numero, suffixe si l'export contient plusieurs
    // tickets differents sous le meme numero (vu dans l'export anonymise).
    #[serde(default)]
    pub id: String,
    pub num: String,
    pub statut: String,
    pub created: String,
    pub event: String,
    pub end: String,
    pub declarant: String,
    pub declarant_mat: String,
    pub agent: String,
    pub agent_mat: String,
    pub materiel: String,
    pub ligne: String,
    pub direction: String,
    #[serde(rename = "type")]
    pub kind: String,
    pub categorie: String,
    pub sous_categorie: String,
    pub consequences: String,
    pub precisions: String,
    pub modified: String,
    pub modified_by: String,
    // Moment (serveur) de la derniere arrivee ou mise a jour : sert aux notifications.
    pub changed: u64,
    // "new" ou "update" : nature du dernier changement.
    pub change: String,
    pub history: Vec<Change>,
}

impl Ticket {
    // Champs dont un changement vaut "mise a jour" pour l'agent.
    fn fingerprint(&self) -> String {
        [
            &self.statut,
            &self.modified,
            &self.modified_by,
            &self.consequences,
            &self.precisions,
            &self.sous_categorie,
            &self.end,
        ]
        .map(|s| s.as_str())
        .join("|")
    }
    pub fn concerns(&self, matricule: &str) -> bool {
        !matricule.is_empty() && (self.agent_mat == matricule || self.declarant_mat == matricule)
    }
}

pub async fn load_tickets(db: &Db) -> Vec<Ticket> {
    let mut list: Vec<Ticket> = db.load(TICKETS).await.unwrap_or_default();
    // Fichier d'avant les identifiants : l'identifiant est le numero.
    for t in list.iter_mut().filter(|t| t.id.is_empty()) {
        t.id = t.num.clone();
    }
    list
}

// --- CSV (";" et guillemets, retours a la ligne possibles dans un champ) ---
pub fn parse_csv(src: &str) -> Vec<Vec<String>> {
    let src = src.trim_start_matches('\u{feff}');
    let sep = if src.lines().next().unwrap_or("").contains(';') {
        ';'
    } else {
        ','
    };
    let mut rows = vec![];
    let mut row = vec![];
    let mut field = String::new();
    let mut quoted = false;
    let mut chars = src.chars().peekable();
    while let Some(c) = chars.next() {
        if quoted {
            match c {
                '"' if chars.peek() == Some(&'"') => {
                    field.push('"');
                    chars.next();
                }
                '"' => quoted = false,
                _ => field.push(c),
            }
            continue;
        }
        match c {
            '"' if field.is_empty() => quoted = true,
            c if c == sep => row.push(std::mem::take(&mut field)),
            '\r' => {}
            '\n' => {
                row.push(std::mem::take(&mut field));
                if row.iter().any(|f| !f.is_empty()) {
                    rows.push(std::mem::take(&mut row));
                } else {
                    row.clear();
                }
            }
            _ => field.push(c),
        }
    }
    row.push(field);
    if row.iter().any(|f| !f.is_empty()) {
        rows.push(row);
    }
    rows
}

// "09/12/2026" + "10:02" -> "2026-12-09 10:02" (triable).
fn datetime(d: &str, h: &str) -> String {
    let p: Vec<&str> = d.trim().split('/').collect();
    let day = if p.len() == 3 {
        format!("{}-{}-{}", p[2], p[1], p[0])
    } else {
        d.trim().to_string()
    };
    format!("{} {}", day, h.trim()).trim().to_string()
}

// "MARTIN Alex (9000)" -> "9000".
fn matricule_of(s: &str) -> String {
    s.rsplit_once('(')
        .and_then(|(_, r)| r.split_once(')'))
        .map(|(m, _)| m.trim().to_string())
        .filter(|m| m.len() == 4 && m.bytes().all(|b| b.is_ascii_digit()))
        .unwrap_or_default()
}

// "3-3-C1 || C1" -> "C1".
fn short_line(s: &str) -> String {
    s.rsplit("||").next().unwrap_or("").trim().to_string()
}

fn clip(s: &str) -> String {
    s.trim().chars().take(300).collect()
}

// Numeros en double dans un meme export : suffixes -a, -b... (ordre stable
// par date d'evenement), sinon l'identifiant est le numero.
fn assign_ids(list: &mut [Ticket]) {
    let mut count = std::collections::HashMap::new();
    for t in list.iter() {
        *count.entry(t.num.clone()).or_insert(0) += 1;
    }
    let mut order: Vec<usize> = (0..list.len()).collect();
    order.sort_by(|&a, &b| (&list[a].num, &list[a].event).cmp(&(&list[b].num, &list[b].event)));
    let mut seen = std::collections::HashMap::new();
    for i in order {
        let n = list[i].num.clone();
        list[i].id = if count[&n] > 1 {
            let k: &mut u8 = seen.entry(n.clone()).or_insert(0);
            *k += 1;
            format!("{n}-{}", (b'a' + *k - 1) as char)
        } else {
            n
        };
    }
}

pub fn rows_to_tickets(rows: &[Vec<String>]) -> Result<Vec<Ticket>, &'static str> {
    let (head, body) = rows.split_first().ok_or("fichier vide")?;
    let col = |name: &str| {
        head.iter()
            .position(|h| h.trim().eq_ignore_ascii_case(name))
    };
    let num =
        col("Numéro").ok_or("colonne « Numéro » absente : est-ce bien un export Mobirecord ?")?;
    let get = |r: &Vec<String>, name: &str| {
        col(name)
            .and_then(|i| r.get(i))
            .map(|s| clip(s))
            .unwrap_or_default()
    };
    let mut list: Vec<Ticket> = body
        .iter()
        .filter(|r| r.get(num).map(|n| !n.trim().is_empty()).unwrap_or(false))
        .map(|r| {
            let agent = get(r, "Agent");
            let declarant = get(r, "Déclarant");
            Ticket {
                num: clip(&r[num]),
                statut: get(r, "Statut"),
                created: datetime(&get(r, "Création"), &get(r, "Heure création")),
                event: datetime(&get(r, "Date évènement"), &get(r, "Heure début")),
                end: get(r, "Heure fin"),
                declarant_mat: matricule_of(&declarant),
                agent_mat: matricule_of(&agent),
                declarant,
                agent,
                materiel: get(r, "Matériel"),
                ligne: short_line(&get(r, "Ligne")),
                direction: get(r, "Direction"),
                kind: get(r, "Type"),
                categorie: get(r, "Catégorie"),
                sous_categorie: get(r, "Sous-catégorie"),
                consequences: get(r, "Consequences"),
                precisions: get(r, "Précisions"),
                modified: datetime(&get(r, "Date modification"), &get(r, "Heure modification")),
                modified_by: get(r, "Auteur modification"),
                ..Default::default()
            }
        })
        .collect();
    assign_ids(&mut list);
    Ok(list)
}

#[derive(Serialize, Default, Debug, PartialEq)]
pub struct ImportResult {
    pub total: usize,
    pub new: usize,
    pub updated: usize,
    pub unchanged: usize,
}

// Fusionne un export : nouveaux tickets ajoutes, existants mis a jour si un
// champ suivi a change. Les tickets absents de l'export sont conserves
// (un export peut ne couvrir qu'une periode).
pub fn merge(store: &mut Vec<Ticket>, incoming: Vec<Ticket>, now: u64) -> ImportResult {
    let mut res = ImportResult {
        total: incoming.len(),
        ..Default::default()
    };
    for mut t in incoming {
        let change = Change {
            at: now,
            statut: t.statut.clone(),
            modified: t.modified.clone(),
            by: t.modified_by.clone(),
        };
        match store.iter_mut().find(|x| x.id == t.id) {
            None => {
                t.changed = now;
                t.change = "new".into();
                t.history = vec![change];
                store.push(t);
                res.new += 1;
            }
            Some(old) if old.fingerprint() != t.fingerprint() => {
                t.history = std::mem::take(&mut old.history);
                if t.history.last().map(|h| &h.statut) != Some(&t.statut) {
                    t.history.push(change);
                }
                t.changed = now;
                t.change = "update".into();
                *old = t;
                res.updated += 1;
            }
            Some(_) => res.unchanged += 1,
        }
    }
    store.sort_by(|a, b| b.created.cmp(&a.created).then(b.id.cmp(&a.id)));
    res
}

pub fn read_key(num: &str) -> String {
    format!("ticket|{num}")
}

#[derive(Serialize)]
pub struct TicketView {
    #[serde(flatten)]
    pub t: Ticket,
    // Non vu par l'utilisateur depuis le dernier changement.
    pub unread: bool,
}

// Un signalement n'est visible que par les agents concernes (Agent ou
// Declarant) : l'administration importe l'export mais ne le consulte pas.
fn visible(me: &User, t: &Ticket) -> bool {
    t.concerns(&me.matricule)
}

// GET /api/tickets : mes signalements (500 max).
pub async fn tickets_get(
    State(state): State<AppState>,
    headers: HeaderMap,
) -> Result<Json<Vec<TicketView>>, StatusCode> {
    let me = crate::auth::user(&state, &headers).await?;
    let reads = state
        .reads
        .lock()
        .await
        .get(&me.id)
        .cloned()
        .unwrap_or_default();
    let list = state
        .tickets
        .lock()
        .await
        .iter()
        .filter(|t| visible(&me, t))
        .take(500)
        .map(|t| TicketView {
            unread: t.changed > reads.get(&read_key(&t.id)).copied().unwrap_or(0),
            t: t.clone(),
        })
        .collect();
    Ok(Json(list))
}

// GET /api/tickets/:id : detail ; l'ouvrir vaut lecture (notification effacee).
pub async fn ticket_get(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path(id): Path<String>,
) -> Result<Json<Ticket>, StatusCode> {
    let me = crate::auth::user(&state, &headers).await?;
    let t = state
        .tickets
        .lock()
        .await
        .iter()
        .find(|t| t.id == id)
        .cloned()
        .ok_or(StatusCode::NOT_FOUND)?;
    if !visible(&me, &t) {
        return Err(StatusCode::NOT_FOUND);
    }
    crate::messaging::notifs::mark_key(&state, &me.id, &read_key(&id), t.changed).await;
    Ok(Json(t))
}

// POST /api/tickets/import : corps = export CSV Mobirecord (staff).
pub async fn tickets_import(
    State(state): State<AppState>,
    headers: HeaderMap,
    body: String,
) -> Result<Json<ImportResult>, (StatusCode, String)> {
    let me = authed(&state, &headers)
        .await
        .ok_or((StatusCode::UNAUTHORIZED, String::new()))?;
    if me.role != "staff" {
        return Err((StatusCode::FORBIDDEN, String::new()));
    }
    let incoming =
        rows_to_tickets(&parse_csv(&body)).map_err(|e| (StatusCode::BAD_REQUEST, e.to_string()))?;
    let mut store = state.tickets.lock().await;
    let res = merge(&mut store, incoming, now_secs());
    state.db.save(TICKETS, &*store).await;
    tracing::info!("import tickets : {res:?}");
    Ok(Json(res))
}

// Notifications de tickets pour un agent : nouveaux ou mis a jour, non lus.
pub fn unread_for<'a>(
    tickets: &'a [Ticket],
    me: &User,
    reads: &std::collections::HashMap<String, u64>,
) -> Vec<&'a Ticket> {
    tickets
        .iter()
        .filter(|t| t.concerns(&me.matricule))
        .filter(|t| t.changed > reads.get(&read_key(&t.id)).copied().unwrap_or(0))
        .collect()
}

#[cfg(test)]
mod tests {
    use super::*;

    const CSV: &str = "\u{feff}Numéro;Statut;Création;Heure création;Date évènement;Heure début;Heure fin;Déclarant;Auteur modification;Date modification;Heure modification;Agent;Ligne;Précisions\n\
54615;Non traité;09/12/2026;09:57;09/12/2026;09:52;;MARTIN Camille (9001);;09/12/2026;09:58;MARTIN Morgan (9002);3-3-C1 || C1;\"Porte; avant\"\n";

    #[test]
    fn import_et_mise_a_jour() {
        let t = rows_to_tickets(&parse_csv(CSV)).unwrap();
        assert_eq!(t.len(), 1);
        assert_eq!(t[0].agent_mat, "9002");
        assert_eq!(t[0].declarant_mat, "9001");
        assert_eq!(t[0].ligne, "C1");
        assert_eq!(t[0].created, "2026-12-09 09:57");
        assert_eq!(t[0].precisions, "Porte; avant");
        let mut store = vec![];
        assert_eq!(merge(&mut store, t.clone(), 10).new, 1);
        assert_eq!(merge(&mut store, t, 20).unchanged, 1);
        assert_eq!(store[0].changed, 10);
        let maj = CSV.replace("Non traité", "Traité par l'atelier");
        let r = merge(&mut store, rows_to_tickets(&parse_csv(&maj)).unwrap(), 30);
        assert_eq!(r.updated, 1);
        assert_eq!(store[0].changed, 30);
        assert_eq!(store[0].change, "update");
        assert_eq!(store[0].history.len(), 2);
    }

    #[test]
    fn numeros_en_double() {
        let two = format!("{CSV}54615;Non traité;09/12/2026;09:57;09/12/2026;08:00;;X (9003);;09/12/2026;09:58;Y (9004);;\n");
        let t = rows_to_tickets(&parse_csv(&two)).unwrap();
        let mut ids: Vec<_> = t.iter().map(|x| x.id.clone()).collect();
        ids.sort();
        assert_eq!(ids, ["54615-a", "54615-b"]);
        let mut store = vec![];
        assert_eq!(merge(&mut store, t.clone(), 1).new, 2);
        assert_eq!(merge(&mut store, t, 2).unchanged, 2);
    }

    #[test]
    fn export_invalide() {
        assert!(rows_to_tickets(&parse_csv("a;b\n1;2\n")).is_err());
    }
}
