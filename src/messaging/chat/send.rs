// Envoi, suppression et cles de chiffrement des messages.
use super::*;

// Destinataires legitimes d'un fil et leurs cles publiques : l'interlocuteur
// et tout le staff de la fonction (un collegue peut reprendre la conversation).
pub async fn chat_keys(
    State(state): State<AppState>,
    headers: HeaderMap,
    Query(q): Query<ChatQuery>,
) -> Result<Json<Vec<Recipient>>, StatusCode> {
    let me = crate::auth::user(&state, &headers).await?;
    let role = q.role.ok_or(StatusCode::BAD_REQUEST)?;
    let users = state.users.lock().await;
    let driver = thread_peer(&me, &role, q.user.as_deref(), &users)?;
    Ok(Json(
        users
            .iter()
            .filter(|u| u.id == driver || member(u, &role))
            .flat_map(|u| {
                u.devices.iter().map(|d| Recipient {
                    id: d.id.clone(),
                    user: u.id.clone(),
                    display: u.display.clone(),
                    pubkey: d.pubkey.clone(),
                })
            })
            .collect(),
    ))
}

// Controle de forme de l'enveloppe (le contenu reste illisible pour le serveur).
pub(super) fn valid_payload(p: &str) -> bool {
    if p.is_empty() || p.len() > MAX_PAYLOAD {
        return false;
    }
    let Ok(v) = serde_json::from_str::<serde_json::Value>(p) else {
        return false;
    };
    v.get("v").and_then(|x| x.as_u64()) == Some(1)
        && v.get("iv").map(|x| x.is_string()).unwrap_or(false)
        && v.get("ct").map(|x| x.is_string()).unwrap_or(false)
        && v.get("spk").map(|x| x.is_string()).unwrap_or(false)
        && v.get("k").map(|x| x.is_object()).unwrap_or(false)
}

pub async fn chat_post(
    State(state): State<AppState>,
    headers: HeaderMap,
    Json(p): Json<ChatPost>,
) -> Result<Json<Message>, StatusCode> {
    let me = crate::auth::user(&state, &headers).await?;
    if !valid_payload(&p.payload) {
        return Err(StatusCode::BAD_REQUEST);
    }
    let users = state.users.lock().await.clone();
    let mut convs = state.convs.lock().await;
    let mut msgs = state.messages.lock().await;
    if purge(&mut convs, &mut msgs) {
        state.db.save(CONVS, &*convs).await;
    }
    let now = now_secs();
    let conv = match p.conv.as_deref() {
        Some(id) => {
            let c = my_conv(&me, &mut convs, id)?.clone();
            // Personne pour recevoir : fonction sans membre.
            if !users.iter().any(|u| member(u, &c.role)) {
                return Err(StatusCode::FORBIDDEN);
            }
            c
        }
        None => {
            let ttl = if p.ttl == 0 { DEFAULT_TTL } else { p.ttl };
            if !TTLS.contains(&ttl) || p.subject.len() > MAX_SUBJECT || !valid_payload(&p.subject) {
                return Err(StatusCode::BAD_REQUEST);
            }
            let driver = thread_peer(&me, &p.role, p.to.as_deref(), &users)?;
            if !member(&me, &p.role) {
                // Un conducteur n'ouvre une conversation qu'avec une fonction
                // rendue joignable par l'admin (il peut toujours repondre dans
                // une conversation ouverte par elle).
                let joignable = users
                    .iter()
                    .any(|u| member(u, &p.role) && (me.role == "staff" || u.contactable));
                if !joignable {
                    return Err(StatusCode::FORBIDDEN);
                }
            }
            let c = Conv {
                id: format!("c-{}", uid()),
                role: p.role,
                driver,
                subject: p.subject,
                by: me.id.clone(),
                at: now,
                exp: now + ttl,
            };
            convs.push(c.clone());
            state.db.save(CONVS, &*convs).await;
            c
        }
    };
    let new_conv = p.conv.is_none();
    crate::messaging::alerts::on_message(&state, &me, &conv.role, &conv.id, new_conv, &users).await;
    let msg = Message {
        id: format!("m-{}", uid()),
        from: me.id.clone(),
        from_display: me.display.clone(),
        role: conv.role,
        driver: conv.driver,
        payload: p.payload,
        conv: conv.id,
        at: now,
        exp: conv.exp,
    };
    msgs.push(msg.clone());
    state.db.save(CHAT, &*msgs).await;
    Ok(Json(msg))
}

#[derive(Deserialize)]
pub struct KeysPost {
    pub keys: serde_json::Map<String, serde_json::Value>,
}

// Cles emballees pour mes propres appareils seulement.
pub(super) fn valid_keys(me: &User, p: &KeysPost) -> bool {
    let ok_entry = |v: &serde_json::Value| {
        ["iv", "w", "spk"].iter().all(|f| {
            v.get(f)
                .and_then(|x| x.as_str())
                .map(|s| !s.is_empty() && s.len() <= 200)
                .unwrap_or(false)
        })
    };
    !p.keys.is_empty()
        && p.keys.len() <= crate::auth::MAX_DEVICES
        && p.keys
            .iter()
            .all(|(d, v)| me.devices.iter().any(|x| &x.id == d) && ok_entry(v))
}

// POST /api/chat/:id/keys : un appareil qui lit deja un message le rend
// lisible sur les autres appareils DU MEME compte (historique sur PC +
// telephone). Le serveur ajoute seulement des cles emballees opaques.
pub async fn chat_keys_add(
    State(state): State<AppState>,
    headers: HeaderMap,
    axum::extract::Path(id): axum::extract::Path<String>,
    Json(p): Json<KeysPost>,
) -> StatusCode {
    let Some(me) = authed(&state, &headers).await else {
        return StatusCode::UNAUTHORIZED;
    };
    if !valid_keys(&me, &p) {
        return StatusCode::BAD_REQUEST;
    }
    let mut msgs = state.messages.lock().await;
    let Some(m) = msgs.iter_mut().find(|m| m.id == id) else {
        return StatusCode::NOT_FOUND;
    };
    if !in_thread(&me, m) {
        return StatusCode::FORBIDDEN;
    }
    match add_keys(&m.payload, p.keys, MAX_PAYLOAD) {
        Ok(out) => m.payload = out,
        Err(e) => return e,
    }
    state.db.save(CHAT, &*msgs).await;
    StatusCode::NO_CONTENT
}

// Ajoute des cles emballees a une enveloppe (sans remplacer les existantes).
pub(super) fn add_keys(
    payload: &str,
    keys: serde_json::Map<String, serde_json::Value>,
    max: usize,
) -> Result<String, StatusCode> {
    let mut env =
        serde_json::from_str::<serde_json::Value>(payload).map_err(|_| StatusCode::BAD_REQUEST)?;
    let k = env
        .get_mut("k")
        .and_then(|k| k.as_object_mut())
        .ok_or(StatusCode::BAD_REQUEST)?;
    for (d, v) in keys {
        k.entry(d).or_insert(v);
    }
    let out = env.to_string();
    if out.len() > max {
        return Err(StatusCode::PAYLOAD_TOO_LARGE);
    }
    Ok(out)
}

// POST /api/convs/:id/keys : meme chose pour l'objet de la conversation.
pub async fn conv_keys_add(
    State(state): State<AppState>,
    headers: HeaderMap,
    axum::extract::Path(id): axum::extract::Path<String>,
    Json(p): Json<KeysPost>,
) -> StatusCode {
    let Some(me) = authed(&state, &headers).await else {
        return StatusCode::UNAUTHORIZED;
    };
    if !valid_keys(&me, &p) {
        return StatusCode::BAD_REQUEST;
    }
    let mut convs = state.convs.lock().await;
    let c = match my_conv(&me, &mut convs, &id) {
        Ok(c) => c,
        Err(e) => return e,
    };
    if c.subject.is_empty() {
        return StatusCode::NOT_FOUND;
    }
    match add_keys(&c.subject, p.keys, MAX_SUBJECT) {
        Ok(out) => c.subject = out,
        Err(e) => return e,
    }
    state.db.save(CONVS, &*convs).await;
    StatusCode::NO_CONTENT
}

// DELETE /api/chat/:id : l'auteur supprime son message (pour tout le monde).
pub async fn chat_delete(
    State(state): State<AppState>,
    headers: HeaderMap,
    axum::extract::Path(id): axum::extract::Path<String>,
) -> StatusCode {
    let Some(me) = authed(&state, &headers).await else {
        return StatusCode::UNAUTHORIZED;
    };
    let mut msgs = state.messages.lock().await;
    let Some(i) = msgs.iter().position(|m| m.id == id) else {
        return StatusCode::NOT_FOUND;
    };
    if msgs[i].from != me.id {
        return StatusCode::FORBIDDEN;
    }
    msgs.remove(i);
    state.db.save(CHAT, &*msgs).await;
    StatusCode::NO_CONTENT
}
