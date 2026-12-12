// Table des routes : API (par domaine) et fichiers statiques de la PWA.
use axum::{
    extract::DefaultBodyLimit,
    http::{header, HeaderName, HeaderValue, Method},
    routing::{delete, get, post, put},
    Router,
};
use tower_http::{
    cors::CorsLayer, services::ServeDir, set_header::SetResponseHeaderLayer, trace::TraceLayer,
};

use crate::auth;
use crate::content::{goals, guides, news, polls, popups, radio, stats, suggestions, tickets};
use crate::gallery::{campaigns, photos, videos};
use crate::infra::state::{self, AppState};
use crate::messaging::{alerts, calls, chat, notifs, vault};

// Origines autorisees a appeler l'API depuis l'app mobile (Capacitor) :
// iOS = capacitor://localhost, Android = https://localhost. Surchargeable
// via CORS_ORIGINS (liste separee par des virgules).
const CSP: &str = "default-src 'self'; script-src 'self'; style-src 'self'; \
    img-src 'self' data: blob:; media-src 'self' blob: https: http:; \
    connect-src 'self' https://*.api.radio-browser.info; object-src 'none'; \
    base-uri 'none'; form-action 'self'; frame-ancestors 'none'";

fn cors() -> CorsLayer {
    let origins = std::env::var("CORS_ORIGINS")
        .unwrap_or_else(|_| "capacitor://localhost,https://localhost,http://localhost".into());
    let list: Vec<HeaderValue> = origins
        .split(',')
        .filter_map(|o| HeaderValue::from_str(o.trim()).ok())
        .collect();
    CorsLayer::new()
        .allow_origin(list)
        .allow_methods([Method::GET, Method::POST, Method::PUT, Method::DELETE])
        .allow_headers([header::AUTHORIZATION, header::CONTENT_TYPE])
        .expose_headers([
            HeaderName::from_static("x-photo-id"),
            HeaderName::from_static("x-photo-theme"),
        ])
}

pub fn router(state: AppState) -> Router {
    // Limites de taille appliquees pendant la lecture du corps (et non apres
    // l'avoir charge entierement en memoire). Marge pour l'enveloppe multipart.
    let photo_limit = DefaultBodyLimit::max(photos::MAX_PHOTO + 64 * 1024);
    let video_limit = DefaultBodyLimit::max(videos::MAX_VIDEO + 64 * 1024);

    Router::new()
        .route("/api/health", get(|| async { "ok" }))
        .route("/api/radio-top", get(radio::radio_top))
        .route("/api/radio-listen", post(radio::radio_listen))
        .route(
            "/api/drink-photos",
            get(photos::photos_list)
                .post(photos::drink_upload)
                .layer(photo_limit),
        )
        .route("/api/drink-photos/random", get(photos::drink_random))
        .route(
            "/api/campaigns",
            get(campaigns::campaigns_get).post(campaigns::campaign_save),
        )
        .route("/api/campaigns/:id", delete(campaigns::campaign_delete))
        .route(
            "/api/campaigns/:id/archive",
            get(campaigns::campaign_archive),
        )
        .route("/api/drink-photos/top", get(photos::photos_top))
        .route(
            "/api/drink-photos/:id",
            get(photos::photo_get).delete(photos::photo_delete),
        )
        .route(
            "/api/drink-photos/:id/like",
            get(photos::photo_like_state).post(photos::photo_like),
        )
        .route(
            "/api/videos",
            get(videos::videos_list)
                .post(videos::video_upload)
                .layer(video_limit),
        )
        .route("/api/videos/top", get(videos::videos_top))
        .route(
            "/api/videos/:id",
            get(videos::video_file).delete(videos::video_delete),
        )
        .route("/api/videos/:id/pos", put(videos::video_pos))
        .route(
            "/api/videos/:id/like",
            get(videos::video_like_state).post(videos::video_like),
        )
        .route(
            "/api/news",
            get(news::news_get)
                .put(news::news_put)
                .layer(DefaultBodyLimit::max(news::MAX_NEWS_BODY)),
        )
        .route(
            "/api/guides",
            get(guides::guides_get).put(guides::guides_put),
        )
        .route(
            "/api/guides/media",
            post(guides::media_upload).layer(DefaultBodyLimit::max(guides::MAX_VIDEO + 64 * 1024)),
        )
        // Medias des guides : noms aleatoires, lecture partielle (Range) geree.
        .nest_service("/media/guides", ServeDir::new(state::GUIDE_MEDIA_DIR))
        .route("/api/auth/login", post(auth::auth_login))
        .route("/api/auth/logout", post(auth::auth_logout))
        .route("/api/auth/me", get(auth::auth_me))
        .route(
            "/api/auth/demo",
            get(|| async { axum::Json(serde_json::json!({ "demo": auth::demo_mode() })) }),
        )
        .route("/api/staff", get(auth::staff_list))
        .route("/api/users", get(auth::users_list))
        .route("/api/staff/:id/contact", put(auth::staff_contact))
        .route("/api/threads", get(chat::threads))
        .route("/api/chat", get(chat::chat_get).post(chat::chat_post))
        .route("/api/chat/:id", delete(chat::chat_delete))
        .route("/api/chat/:id/keys", post(chat::chat_keys_add))
        .route("/api/convs/:id", put(chat::conv_ttl))
        .route("/api/convs/:id/keys", post(chat::conv_keys_add))
        .route("/api/me/devices/:id", delete(auth::me_device_del))
        .route("/api/me", delete(auth::me_delete))
        .route("/api/users/:id", delete(auth::user_delete))
        .route(
            "/api/calls",
            get(calls::calls_list).post(calls::call_request),
        )
        .route("/api/calls/ice", get(calls::call_ice))
        .route("/api/calls/:id", get(calls::call_get))
        .route("/api/calls/:id/accept", post(calls::call_accept))
        .route("/api/calls/:id/end", post(calls::call_end))
        .route("/api/calls/:id/signal", post(calls::call_signal))
        .route(
            "/api/stats",
            get(stats::stats_get)
                .post(stats::stats_post)
                .layer(DefaultBodyLimit::max(16 * 1024)),
        )
        .route("/api/goals", get(goals::goals_get).put(goals::goals_put))
        .route("/api/notifs", get(notifs::notifs_get))
        .route("/api/notifs/read", post(notifs::notifs_read_all))
        .route(
            "/api/news/:id/poll",
            get(polls::poll_get).post(polls::poll_answer),
        )
        .route(
            "/api/popups",
            get(popups::popups_list).post(popups::popup_create),
        )
        .route("/api/popups/next", get(popups::popup_next))
        .route("/api/popups/:id", delete(popups::popup_delete))
        .route("/api/popups/:id/seen", post(popups::popup_seen))
        .route(
            "/api/suggestions",
            get(suggestions::suggestions_list).post(suggestions::suggestion_post),
        )
        .route(
            "/api/suggestions/:id",
            delete(suggestions::suggestion_delete),
        )
        .route("/api/tickets", get(tickets::tickets_get))
        .route("/api/tickets/:num", get(tickets::ticket_get))
        .route(
            "/api/tickets/import",
            post(tickets::tickets_import).layer(DefaultBodyLimit::max(tickets::MAX_IMPORT)),
        )
        .route("/api/chat/keys", get(chat::chat_keys))
        .route(
            "/api/chat/typing",
            get(chat::typing_get)
                .post(chat::typing_set)
                .delete(chat::typing_clear),
        )
        .route("/api/me/hours", put(auth::me_hours))
        .route("/api/me/vault", get(vault::vault_get).put(vault::vault_put))
        .route(
            "/api/me/alerts",
            get(alerts::alerts_get).put(alerts::alerts_put),
        )
        .route("/api/me/pubkey", put(auth::me_pubkey))
        .route("/api/me/password", put(auth::me_password))
        .route(
            "/api/me/timeoff",
            get(auth::me_timeoff_list).post(auth::me_timeoff_add),
        )
        .route("/api/me/timeoff/:id", delete(auth::me_timeoff_del))
        .nest_service(
            "/",
            // no-cache : le navigateur revalide chaque fichier (ETag/Last-Modified,
            // reponse 304 legere). Sans cela il melange page neuve et vieux modules
            // JS, et un seul import casse bloque toute l'application.
            tower::ServiceBuilder::new()
                .layer(SetResponseHeaderLayer::overriding(
                    header::CACHE_CONTROL,
                    HeaderValue::from_static("no-cache"),
                ))
                // Politique de securite : scripts et styles de l'appli seulement
                // (aucun script ou style en ligne), flux radio en https/http,
                // recherche de radios sur radio-browser, page non integrable.
                .layer(SetResponseHeaderLayer::overriding(
                    header::CONTENT_SECURITY_POLICY,
                    HeaderValue::from_static(CSP),
                ))
                .layer(SetResponseHeaderLayer::overriding(
                    header::X_CONTENT_TYPE_OPTIONS,
                    HeaderValue::from_static("nosniff"),
                ))
                .service(ServeDir::new("static").append_index_html_on_directories(true)),
        )
        .layer(cors())
        .layer(TraceLayer::new_for_http())
        .with_state(state)
}
