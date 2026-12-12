// Indicateur « en train d'ecrire » (memoire seulement).
use super::*;

// Indicateur "en train d'ecrire" : etat en memoire seulement (jamais ecrit sur
// disque), expire seul apres TYPING_TTL secondes sans nouveau signal.
pub(super) const TYPING_TTL: u64 = 5;

pub(super) async fn thread_of(
    state: &AppState,
    headers: &HeaderMap,
    q: &ChatQuery,
) -> Result<(User, String), StatusCode> {
    let me = authed(state, headers)
        .await
        .ok_or(StatusCode::UNAUTHORIZED)?;
    let id = q.conv.clone().ok_or(StatusCode::BAD_REQUEST)?;
    my_conv(&me, &mut state.convs.lock().await, &id)?;
    Ok((me, id))
}

// POST : je suis en train d'ecrire. DELETE : j'ai arrete (message envoye).
pub async fn typing_set(
    State(state): State<AppState>,
    headers: HeaderMap,
    Query(q): Query<ChatQuery>,
) -> Result<StatusCode, StatusCode> {
    let (me, key) = thread_of(&state, &headers, &q).await?;
    let mut t = state.typing.lock().await;
    let now = now_secs();
    t.retain(|_, v| v.2 > now);
    t.insert(
        format!("{key}|{}", me.id),
        (key, me.display, now + TYPING_TTL),
    );
    Ok(StatusCode::NO_CONTENT)
}

pub async fn typing_clear(
    State(state): State<AppState>,
    headers: HeaderMap,
    Query(q): Query<ChatQuery>,
) -> Result<StatusCode, StatusCode> {
    let (me, key) = thread_of(&state, &headers, &q).await?;
    state
        .typing
        .lock()
        .await
        .remove(&format!("{key}|{}", me.id));
    Ok(StatusCode::NO_CONTENT)
}

// GET : qui (a part moi) ecrit dans ce fil.
pub async fn typing_get(
    State(state): State<AppState>,
    headers: HeaderMap,
    Query(q): Query<ChatQuery>,
) -> Result<Json<Vec<String>>, StatusCode> {
    let (me, key) = thread_of(&state, &headers, &q).await?;
    let now = now_secs();
    let mine = format!("{key}|{}", me.id);
    let t = state.typing.lock().await;
    Ok(Json(
        t.iter()
            .filter(|(k, v)| v.0 == key && v.2 > now && **k != mine)
            .map(|(_, v)| v.1.clone())
            .collect(),
    ))
}
