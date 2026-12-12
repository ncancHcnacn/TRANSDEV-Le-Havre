// Mon compte : cle de chiffrement, appareils, suppression de compte.
use super::*;

#[derive(Deserialize)]
pub struct PubkeyPayload {
    pub pubkey: String,
    // Identifiant de l'appareil (genere sur l'appareil) et libelle lisible.
    pub device: String,
    #[serde(default)]
    pub label: String,
}

// Publie la cle publique de chiffrement du chat de l'appareil courant.
pub async fn me_pubkey(
    State(state): State<AppState>,
    headers: HeaderMap,
    Json(p): Json<PubkeyPayload>,
) -> Result<Json<UserPublic>, StatusCode> {
    let me = crate::auth::user(&state, &headers).await?;
    // Les ids "v-" sont reserves au coffre (code de messagerie, voir vault.rs).
    if !valid_pubkey(&p.pubkey)
        || !valid_device_id(&p.device)
        || crate::messaging::vault::is_vault_dev(&p.device)
    {
        return Err(StatusCode::BAD_REQUEST);
    }
    let label: String = p.label.chars().take(40).collect();
    let mut users = state.users.lock().await;
    let u = users
        .iter_mut()
        .find(|u| u.id == me.id)
        .ok_or(StatusCode::UNAUTHORIZED)?;
    match u.devices.iter_mut().find(|d| d.id == p.device) {
        Some(d) => {
            d.pubkey = p.pubkey;
            d.label = label;
            d.at = now_secs();
        }
        None => {
            // Trop d'appareils : on oublie le plus ancien (jamais le coffre).
            if u.devices.len() >= MAX_DEVICES {
                if let Some(i) = (0..u.devices.len())
                    .filter(|&i| !crate::messaging::vault::is_vault_dev(&u.devices[i].id))
                    .min_by_key(|&i| u.devices[i].at)
                {
                    u.devices.remove(i);
                }
            }
            u.devices.push(Device {
                id: p.device,
                pubkey: p.pubkey,
                label,
                at: now_secs(),
            });
        }
    }
    let out = u.public();
    state.db.save(USERS, &*users).await;
    Ok(Json(out))
}

// DELETE /api/me/devices/:id : oublier un appareil (perdu, change...).
pub async fn me_device_del(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path(id): Path<String>,
) -> Result<Json<UserPublic>, StatusCode> {
    let me = crate::auth::user(&state, &headers).await?;
    let mut users = state.users.lock().await;
    let u = users
        .iter_mut()
        .find(|u| u.id == me.id)
        .ok_or(StatusCode::UNAUTHORIZED)?;
    // Le coffre se remplace par un nouveau code, il ne se retire pas.
    if crate::messaging::vault::is_vault_dev(&id) {
        return Err(StatusCode::BAD_REQUEST);
    }
    u.devices.retain(|d| d.id != id);
    let out = u.public();
    state.db.save(USERS, &*users).await;
    Ok(Json(out))
}

// ---------- Suppression de compte ----------
// Efface le compte et ses donnees personnelles cote serveur : sessions,
// conversations dont il est l'interlocuteur, messages qu'il a ecrits, accuses
// de lecture et appels en cours. Refuse de supprimer le dernier compte staff
// (sinon plus personne ne peut administrer l'application).
pub(super) async fn remove_account(state: &AppState, id: &str) -> Result<(), StatusCode> {
    {
        let mut users = state.users.lock().await;
        let Some(target) = users.iter().find(|u| u.id == id) else {
            return Err(StatusCode::NOT_FOUND);
        };
        if target.role == "staff" && users.iter().filter(|u| u.role == "staff").count() <= 1 {
            return Err(StatusCode::CONFLICT);
        }
        users.retain(|u| u.id != id);
        state.db.save(USERS, &*users).await;
    }
    {
        let mut sessions = state.sessions.lock().await;
        sessions.retain(|_, s| s.user != id);
        state.db.save(SESSIONS, &*sessions).await;
    }
    {
        crate::messaging::alerts::forget_user(state, id).await;
        crate::messaging::vault::forget_user(state, id).await;
        let mut convs = state.convs.lock().await;
        let mut msgs = state.messages.lock().await;
        let (nc, nm) = (convs.len(), msgs.len());
        convs.retain(|c| c.driver != id);
        msgs.retain(|m| m.driver != id && m.from != id);
        if convs.len() != nc {
            state.db.save(crate::infra::state::CONVS, &*convs).await;
        }
        if msgs.len() != nm {
            state.db.save(crate::infra::state::CHAT, &*msgs).await;
        }
    }
    {
        let mut reads = state.reads.lock().await;
        if reads.remove(id).is_some() {
            state.db.save(crate::infra::state::READS, &*reads).await;
        }
    }
    state
        .typing
        .lock()
        .await
        .retain(|k, _| !k.ends_with(&format!("|{id}")));
    crate::messaging::calls::forget_user(state, id).await;
    tracing::info!("compte supprime");
    Ok(())
}

#[derive(Deserialize)]
pub struct DeletePayload {
    pub password: String,
}

// DELETE /api/me : l'utilisateur supprime son propre compte (mot de passe exige).
pub async fn me_delete(
    State(state): State<AppState>,
    headers: HeaderMap,
    Json(p): Json<DeletePayload>,
) -> axum::response::Response {
    use axum::response::IntoResponse;
    let Some(me) = authed(&state, &headers).await else {
        return StatusCode::UNAUTHORIZED.into_response();
    };
    if !verify_password(&p.password, &me.pass) {
        tokio::time::sleep(std::time::Duration::from_millis(800)).await;
        return (StatusCode::FORBIDDEN, "Mot de passe incorrect.").into_response();
    }
    match remove_account(&state, &me.id).await {
        Ok(()) => StatusCode::NO_CONTENT.into_response(),
        Err(StatusCode::CONFLICT) => (
            StatusCode::CONFLICT,
            "Vous êtes le dernier compte d'administration : créez-en un autre avant de supprimer celui-ci.",
        )
            .into_response(),
        Err(s) => s.into_response(),
    }
}

// DELETE /api/users/:id : l'administration supprime un compte (pas le sien).
pub async fn user_delete(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path(id): Path<String>,
) -> StatusCode {
    let me = match crate::auth::staff(&state, &headers).await {
        Ok(me) => me,
        Err(code) => return code,
    };
    if me.id == id {
        return StatusCode::BAD_REQUEST; // son propre compte : depuis « Mon compte »
    }
    match remove_account(&state, &id).await {
        Ok(()) => StatusCode::NO_CONTENT,
        Err(s) => s,
    }
}
