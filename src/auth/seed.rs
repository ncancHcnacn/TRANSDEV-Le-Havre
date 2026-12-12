// Comptes de demonstration (DEMO_ACCOUNTS=1) et premier administrateur.
use super::*;

// Mot de passe des comptes de demonstration.
pub(super) const DEMO_PASSWORD: &str = "1234";

pub(super) const DEMO_IDS: &[&str] = &["u-infirmiere", "u-prevention", "u-chef", "u-conducteur"];

// Comptes de demonstration (mot de passe 1234) : seulement si DEMO_ACCOUNTS=1.
// Hors demo, ils sont retires s'ils ont garde ce mot de passe.
pub fn demo_mode() -> bool {
    matches!(
        std::env::var("DEMO_ACCOUNTS").as_deref(),
        Ok("1" | "true" | "yes")
    )
}

pub(super) fn seed_users() -> Vec<User> {
    vec![
        User {
            id: "u-infirmiere".into(),
            matricule: "8001".into(),
            prenom: "Claire".into(),
            nom: "Petit".into(),
            display: "Claire Petit".into(),
            role: "staff".into(),
            function: Some("infirmiere".into()),
            hours: Some(Hours {
                days: ["1", "2", "3", "4", "5"]
                    .into_iter()
                    .map(|d| {
                        (
                            d.to_string(),
                            DayHours {
                                start: "08:00".into(),
                                end: "16:00".into(),
                            },
                        )
                    })
                    .collect(),
                label: "Lun–Ven 8h–16h".into(),
            }),
            timeoff: vec![],
            pass: hash_password(DEMO_PASSWORD),
            pubkey: None,
            devices: vec![],
            contactable: true,
            must_change: false,
        },
        User {
            id: "u-prevention".into(),
            matricule: "8002".into(),
            prenom: "Karim".into(),
            nom: "Benali".into(),
            display: "Karim Benali".into(),
            role: "staff".into(),
            function: Some("prevention".into()),
            hours: Some(Hours {
                days: ["1", "2", "3", "4", "5"]
                    .into_iter()
                    .map(|d| {
                        (
                            d.to_string(),
                            DayHours {
                                start: "09:00".into(),
                                end: "17:00".into(),
                            },
                        )
                    })
                    .collect(),
                label: "Lun–Ven 9h–17h".into(),
            }),
            timeoff: vec![],
            pass: hash_password(DEMO_PASSWORD),
            pubkey: None,
            devices: vec![],
            contactable: true,
            must_change: false,
        },
        User {
            id: "u-chef".into(),
            matricule: "8003".into(),
            prenom: "Sophie".into(),
            nom: "Leroy".into(),
            display: "Sophie Leroy".into(),
            role: "staff".into(),
            function: Some("chef_equipe".into()),
            hours: Some(Hours {
                days: ["1", "2", "3", "4", "5"]
                    .into_iter()
                    .map(|d| {
                        (
                            d.to_string(),
                            DayHours {
                                start: "07:00".into(),
                                end: "15:00".into(),
                            },
                        )
                    })
                    .collect(),
                label: "Lun–Ven 7h–15h".into(),
            }),
            timeoff: vec![],
            pass: hash_password(DEMO_PASSWORD),
            pubkey: None,
            devices: vec![],
            contactable: true,
            must_change: false,
        },
        User {
            id: "u-conducteur".into(),
            matricule: "9007".into(),
            prenom: "Robin".into(),
            nom: "Martin".into(),
            display: "Robin Martin".into(),
            role: "conducteur".into(),
            function: None,
            hours: None,
            timeoff: vec![],
            pass: hash_password(DEMO_PASSWORD),
            pubkey: None,
            devices: vec![],
            contactable: true,
            must_change: false,
        },
    ]
}

// Premier compte d'administration (hors demo) : ADMIN_MATRICULE et
// ADMIN_PASSWORD, cree seulement s'il n'existe aucun compte staff. Le mot de
// passe est provisoire : il doit etre change a la premiere connexion.
pub(super) fn bootstrap_admin(users: &mut Vec<User>) -> bool {
    if users.iter().any(|u| u.role == "staff") {
        return false;
    }
    let mat = norm_matricule(&std::env::var("ADMIN_MATRICULE").unwrap_or_default());
    let pw = std::env::var("ADMIN_PASSWORD").unwrap_or_default();
    if !valid_matricule(&mat) || pw.len() < MIN_PASSWORD {
        tracing::warn!(
            "aucun compte staff : definir ADMIN_MATRICULE (4 chiffres) et ADMIN_PASSWORD \
             ({MIN_PASSWORD} caracteres min.) pour creer le premier compte, ou DEMO_ACCOUNTS=1"
        );
        return false;
    }
    let function = std::env::var("ADMIN_FUNCTION")
        .ok()
        .filter(|f| crate::messaging::chat::FUNCTIONS.contains(&f.as_str()))
        .unwrap_or_else(|| "chef_equipe".into());
    users.push(User {
        id: "u-admin".into(),
        matricule: mat.clone(),
        prenom: "Administrateur".into(),
        nom: String::new(),
        display: "Administrateur".into(),
        role: "staff".into(),
        function: Some(function),
        hours: None,
        contactable: true,
        timeoff: vec![],
        pass: hash_password(&pw),
        pubkey: None,
        devices: vec![],
        must_change: true,
    });
    tracing::info!("premier compte d'administration cree : {mat}");
    true
}

// Charge les comptes. Mode demo : garantit les 4 comptes de demonstration.
// Sinon : retire ceux qui ont garde le mot de passe de demo.
pub async fn load_users(db: &crate::infra::db::Db) -> Vec<User> {
    let stored: Option<Vec<User>> = db.load(USERS).await;
    let first = stored.is_none();
    let mut users = stored.unwrap_or_default();
    let before = users.len();
    users.retain(|u| !u.pass.is_empty());
    let demo = demo_mode();
    if !demo {
        users.retain(|u| {
            let weak = DEMO_IDS.contains(&u.id.as_str()) && verify_password(DEMO_PASSWORD, &u.pass);
            if weak {
                tracing::warn!(
                    "compte de demonstration {} desactive (mode reel)",
                    u.matricule
                );
            }
            !weak
        });
    }
    let mut dirty = users.len() != before;
    dirty |= !demo && bootstrap_admin(&mut users);
    let seeds = if demo { seed_users() } else { vec![] };
    for seed in seeds {
        match users.iter_mut().find(|u| u.id == seed.id) {
            // Ancien compte demo (identifiant texte) : matricule + nom/prenom.
            Some(u) => {
                // Ancien compte demo : matricule a 4 chiffres + nom/prenom.
                if u.matricule != seed.matricule {
                    u.matricule = seed.matricule;
                    dirty = true;
                }
                if u.prenom != seed.prenom || u.nom != seed.nom {
                    u.prenom = seed.prenom;
                    u.nom = seed.nom;
                    dirty = true;
                }
            }
            None => {
                users.push(seed);
                dirty = true;
            }
        }
    }
    for u in users.iter_mut() {
        // Ancienne cle unique -> appareil dont l'id est celui du compte (les
        // anciens messages, chiffres pour l'id du compte, restent lisibles).
        if let Some(k) = u.pubkey.take() {
            if u.devices.is_empty() {
                u.devices.push(Device {
                    id: u.id.clone(),
                    pubkey: k,
                    label: "Appareil".into(),
                    at: 0,
                });
            }
            dirty = true;
        }
        let full = format!("{} {}", u.prenom, u.nom).trim().to_string();
        if !full.is_empty() && u.display != full {
            u.display = full;
            dirty = true;
        }
    }
    if dirty || first {
        db.save(USERS, &users).await;
    }
    tracing::info!(
        "comptes charges : {}{}",
        users.len(),
        if demo {
            " (demo 9007/8001/8002/8003, mot de passe 1234)"
        } else {
            ""
        }
    );
    users
}
