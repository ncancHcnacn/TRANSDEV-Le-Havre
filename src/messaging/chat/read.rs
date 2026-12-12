// Lecture : liste des conversations, messages d'un fil, delai de suppression.
use super::*;

// Mes conversations : celles de ma fonction et celles ou je suis l'interlocuteur.
pub async fn threads(
    State(state): State<AppState>,
    headers: HeaderMap,
) -> Result<Json<Vec<Thread>>, StatusCode> {
    let me = crate::auth::user(&state, &headers).await?;
    let users = state.users.lock().await.clone();
    let convs = state.convs.lock().await;
    let msgs = state.messages.lock().await;
    let now = now_secs();
    let name = |id: &str| {
        users
            .iter()
            .find(|u| u.id == id)
            .map(|u| u.display.clone())
            .unwrap_or_else(|| "Compte supprimé".into())
    };
    let mut out: Vec<Thread> = convs
        .iter()
        .filter(|c| c.exp > now && in_conv(&me, c))
        .map(|c| {
            let mine = msgs.iter().filter(|m| m.conv == c.id && m.exp > now);
            let (count, last) = mine.fold((0, c.at), |(n, l), m| (n + 1, l.max(m.at)));
            Thread {
                id: c.id.clone(),
                role: c.role.clone(),
                user_id: c.driver.clone(),
                display: if member(&me, &c.role) {
                    name(&c.driver)
                } else {
                    users
                        .iter()
                        .find(|u| member(u, &c.role))
                        .map(|u| u.display.clone())
                        .unwrap_or_else(|| c.role.clone())
                },
                subject: c.subject.clone(),
                at: c.at,
                exp: c.exp,
                last_at: last,
                count,
            }
        })
        .collect();
    out.sort_by(|a, b| b.last_at.cmp(&a.last_at));
    Ok(Json(out))
}

// GET /api/chat?conv= : messages d'une conversation.
pub async fn chat_get(
    State(state): State<AppState>,
    headers: HeaderMap,
    Query(q): Query<ChatQuery>,
) -> Result<Json<Vec<Message>>, StatusCode> {
    let me = crate::auth::user(&state, &headers).await?;
    let id = q.conv.ok_or(StatusCode::BAD_REQUEST)?;
    {
        let mut convs = state.convs.lock().await;
        my_conv(&me, &mut convs, &id)?;
    }
    let now = now_secs();
    let list: Vec<Message> = state
        .messages
        .lock()
        .await
        .iter()
        .filter(|m| m.conv == id && m.exp > now)
        .map(|m| {
            let mut m = m.clone();
            if m.at < q.since {
                m.payload.clear();
            }
            m
        })
        .collect();
    // Ouvrir la conversation = lire : ses notifications disparaissent.
    if let Some(last) = list.iter().map(|m| m.at).max().filter(|_| !q.peek) {
        crate::messaging::notifs::mark_conv_read(&state, &me.id, &id, last).await;
    }
    Ok(Json(list))
}

#[derive(Deserialize)]
pub struct ConvTtl {
    pub ttl: u64,
}

// PUT /api/convs/:id : nouveau delai avant suppression (compte a partir de
// maintenant), pour l'un ou l'autre des participants.
pub async fn conv_ttl(
    State(state): State<AppState>,
    headers: HeaderMap,
    axum::extract::Path(id): axum::extract::Path<String>,
    Json(p): Json<ConvTtl>,
) -> Result<Json<u64>, StatusCode> {
    let me = crate::auth::user(&state, &headers).await?;
    if !TTLS.contains(&p.ttl) {
        return Err(StatusCode::BAD_REQUEST);
    }
    let mut convs = state.convs.lock().await;
    let c = my_conv(&me, &mut convs, &id)?;
    let (old, exp) = (c.exp, now_secs() + p.ttl);
    c.exp = exp;
    let mut msgs = state.messages.lock().await;
    // Un message garde une echeance plus proche choisie avant (anciens fils).
    for m in msgs.iter_mut().filter(|m| m.conv == id) {
        m.exp = if m.exp == old { exp } else { m.exp.min(exp) };
    }
    state.db.save(CONVS, &*convs).await;
    state.db.save(CHAT, &*msgs).await;
    Ok(Json(exp))
}
