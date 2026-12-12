// Staff : annuaire, contacts, horaires et absences.
use super::*;

#[derive(Deserialize)]
pub struct HoursPayload {
    pub days: std::collections::HashMap<String, DayHours>,
    pub label: String,
}

#[derive(Deserialize)]
pub struct TimeOffPayload {
    pub from: String,
    pub to: String,
    pub label: String,
}

pub async fn staff_list(
    State(state): State<AppState>,
    headers: HeaderMap,
) -> Result<Json<Vec<UserPublic>>, StatusCode> {
    let me = crate::auth::user(&state, &headers).await?;
    let users = state.users.lock().await;
    // Conducteur : seulement les comptes joignables ; staff : tous (admin).
    Ok(Json(
        users
            .iter()
            .filter(|u| u.role == "staff" && (me.role == "staff" || u.contactable))
            .map(|u| u.public())
            .collect(),
    ))
}

// Annuaire des comptes pour la messagerie de l'administration (staff) :
// identite seulement, sans horaires ni cles.
#[derive(Serialize)]
pub struct Contact {
    pub id: String,
    pub matricule: String,
    pub display: String,
    pub role: String,
    pub function: Option<String>,
    // Le compte a active le chiffrement (peut recevoir des messages).
    pub reachable: bool,
}

// GET /api/users : tous les comptes (staff uniquement).
pub async fn users_list(
    State(state): State<AppState>,
    headers: HeaderMap,
) -> Result<Json<Vec<Contact>>, StatusCode> {
    let me = crate::auth::staff(&state, &headers).await?;
    let mut list: Vec<Contact> = state
        .users
        .lock()
        .await
        .iter()
        .filter(|u| u.id != me.id)
        .map(|u| Contact {
            id: u.id.clone(),
            matricule: u.matricule.clone(),
            display: u.display.clone(),
            role: u.role.clone(),
            function: u.function.clone(),
            reachable: !u.devices.is_empty(),
        })
        .collect();
    list.sort_by(|a, b| a.display.to_lowercase().cmp(&b.display.to_lowercase()));
    Ok(Json(list))
}

#[derive(Deserialize)]
pub struct ContactPayload {
    pub contactable: bool,
}

// PUT /api/staff/:id/contact : l'administration choisit qui est joignable.
pub async fn staff_contact(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path(id): Path<String>,
    Json(p): Json<ContactPayload>,
) -> Result<Json<UserPublic>, StatusCode> {
    crate::auth::staff(&state, &headers).await?;
    let mut users = state.users.lock().await;
    let u = users
        .iter_mut()
        .find(|u| u.id == id && u.role == "staff" && u.function.is_some())
        .ok_or(StatusCode::NOT_FOUND)?;
    u.contactable = p.contactable;
    let out = u.public();
    state.db.save(USERS, &*users).await;
    Ok(Json(out))
}

pub async fn me_hours(
    State(state): State<AppState>,
    headers: HeaderMap,
    Json(p): Json<HoursPayload>,
) -> Result<Json<UserPublic>, StatusCode> {
    let me = crate::auth::staff(&state, &headers).await?;
    if p.days.is_empty() || p.days.len() > 7 || p.label.is_empty() || p.label.len() > 80 {
        return Err(StatusCode::BAD_REQUEST);
    }
    for (day, h) in &p.days {
        let day_ok = day.len() == 1 && day.chars().all(|c| ('0'..='6').contains(&c));
        if !day_ok || !valid_hm(&h.start) || !valid_hm(&h.end) || h.start >= h.end {
            return Err(StatusCode::BAD_REQUEST);
        }
    }
    let mut users = state.users.lock().await;
    let u = users
        .iter_mut()
        .find(|u| u.id == me.id)
        .ok_or(StatusCode::UNAUTHORIZED)?;
    u.hours = Some(Hours {
        days: p.days,
        label: p.label,
    });
    let out = u.clone();
    state.db.save(USERS, &*users).await;
    Ok(Json(out.public()))
}

pub async fn me_timeoff_list(
    State(state): State<AppState>,
    headers: HeaderMap,
) -> Result<Json<Vec<TimeOff>>, StatusCode> {
    let me = crate::auth::staff(&state, &headers).await?;
    Ok(Json(me.timeoff))
}

pub async fn me_timeoff_add(
    State(state): State<AppState>,
    headers: HeaderMap,
    Json(p): Json<TimeOffPayload>,
) -> Result<Json<TimeOff>, StatusCode> {
    let me = crate::auth::staff(&state, &headers).await?;
    if !valid_day(&p.from) || !valid_day(&p.to) || p.from > p.to {
        return Err(StatusCode::BAD_REQUEST);
    }
    let label = p.label.trim().to_string();
    if label.is_empty() || label.len() > 60 {
        return Err(StatusCode::BAD_REQUEST);
    }
    let mut users = state.users.lock().await;
    let u = users
        .iter_mut()
        .find(|u| u.id == me.id)
        .ok_or(StatusCode::UNAUTHORIZED)?;
    if u.timeoff.len() >= 50 {
        return Err(StatusCode::BAD_REQUEST);
    }
    let entry = TimeOff {
        id: uid(),
        from: p.from,
        to: p.to,
        label,
    };
    u.timeoff.push(entry.clone());
    state.db.save(USERS, &*users).await;
    Ok(Json(entry))
}

pub async fn me_timeoff_del(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path(id): Path<String>,
) -> Result<StatusCode, StatusCode> {
    let me = crate::auth::staff(&state, &headers).await?;
    let mut users = state.users.lock().await;
    let u = users
        .iter_mut()
        .find(|u| u.id == me.id)
        .ok_or(StatusCode::UNAUTHORIZED)?;
    let before = u.timeoff.len();
    u.timeoff.retain(|t| t.id != id);
    if u.timeoff.len() == before {
        return Err(StatusCode::NOT_FOUND);
    }
    state.db.save(USERS, &*users).await;
    Ok(StatusCode::NO_CONTENT)
}
