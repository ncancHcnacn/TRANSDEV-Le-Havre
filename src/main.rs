// Point d'entree : chargement de l'etat, taches de fond, serveur HTTP.
// Organisation du code (un dossier par domaine) : voir docs/ARCHITECTURE.md.
mod auth;
mod content;
mod gallery;
mod infra;
mod messaging;
mod routes;

use content::{goals, guides, news, polls, popups, stats, suggestions, tickets};
use gallery::campaigns;
use infra::{db, media, state};
use messaging::{alerts, calls, chat, notifs, vault};

use std::collections::HashMap;
use std::sync::Arc;
use tokio::sync::Mutex;
use tracing_subscriber::{layer::SubscriberExt, util::SubscriberInitExt};

use state::{AppState, LIKES, RADIO, SESSIONS, VIDEOS};

#[tokio::main]
async fn main() {
    tracing_subscriber::registry()
        .with(tracing_subscriber::fmt::layer())
        .init();

    let _ = std::fs::remove_file(state::OLD_SESSIONS_PATH);
    // Base SQLite (conteneur rqlite) : DB_URL, par defaut le service compose "db".
    let db_url = std::env::var("DB_URL").unwrap_or_else(|_| "http://db:4001".into());
    let db = db::Db::connect(&db_url, state::ALL).await;
    tracing::info!("base de donnees : {db_url}");
    let mut msgs = chat::load_messages(&db).await;
    let convs = chat::load_convs(&db, &mut msgs).await;
    let state = AppState {
        radio: Arc::new(Mutex::new(db.load(RADIO).await.unwrap_or_default())),
        users: Arc::new(Mutex::new(auth::load_users(&db).await)),
        sessions: Arc::new(Mutex::new(db.load(SESSIONS).await.unwrap_or_default())),
        convs: Arc::new(Mutex::new(convs)),
        messages: Arc::new(Mutex::new(msgs)),
        videos: Arc::new(Mutex::new(db.load(VIDEOS).await.unwrap_or_default())),
        likes: Arc::new(Mutex::new(db.load(LIKES).await.unwrap_or_default())),
        news: Arc::new(Mutex::new(news::load_news(&db).await)),
        guides: Arc::new(Mutex::new(guides::load_guides(&db).await)),
        typing: Arc::new(Mutex::new(HashMap::new())),
        login_fails: Arc::new(Mutex::new(HashMap::new())),
        stat_caps: Arc::new(Mutex::new(HashMap::new())),
        stat_seen: Arc::new(Mutex::new(HashMap::new())),
        calls: Arc::new(Mutex::new(HashMap::new())),
        tickets: Arc::new(Mutex::new(tickets::load_tickets(&db).await)),
        reads: Arc::new(Mutex::new(notifs::load_reads(&db).await)),
        stats: Arc::new(Mutex::new(stats::load_stats(&db).await)),
        goals: Arc::new(Mutex::new(goals::load_goals(&db).await)),
        popups: Arc::new(Mutex::new(popups::load_popups(&db).await)),
        answers: Arc::new(Mutex::new(polls::load_answers(&db).await)),
        suggestions: Arc::new(Mutex::new(suggestions::load_suggestions(&db).await)),
        alerts: Arc::new(Mutex::new(alerts::load_alerts(&db).await)),
        outbox: Arc::new(Mutex::new(Vec::new())),
        vaults: Arc::new(Mutex::new(vault::load_vaults(&db).await)),
        campaigns: Arc::new(Mutex::new(campaigns::load_campaigns(&db).await)),
        media_themes: Arc::new(Mutex::new(campaigns::load_media_themes(&db).await)),
        db: db.clone(),
    };

    // Messages ephemeres : purge reguliere des messages expires.
    tokio::spawn(chat::purge_loop(state.clone()));
    // Themes termines : medias supprimes apres le delai de grace.
    tokio::spawn(campaigns::purge_loop(state.clone()));

    let app = routes::router(state);

    let port: u16 = std::env::var("PORT")
        .ok()
        .and_then(|v| v.parse().ok())
        .unwrap_or(8080);
    let listener = tokio::net::TcpListener::bind(("0.0.0.0", port))
        .await
        .expect("bind");
    calls::check_ice_config();
    media::ffmpeg_available();
    tracing::info!("Mon Espace sur http://{}", listener.local_addr().unwrap());
    axum::serve(
        listener,
        app.into_make_service_with_connect_info::<std::net::SocketAddr>(),
    )
    .await
    .expect("serveur");
}
