// Comptes : utilisateur, appareils, horaires et absences du staff.
use super::*;

#[derive(Serialize, Deserialize, Clone, Default)]
pub struct DayHours {
    pub start: String,
    pub end: String,
}

// Horaires par jour ("1".."6","0", 0 = dimanche). Les donnees au vieux
// format (jours + plage unique) sont migrees a la lecture.
#[derive(Serialize, Clone, Default)]
pub struct Hours {
    pub days: std::collections::HashMap<String, DayHours>,
    pub label: String,
}

impl<'de> Deserialize<'de> for Hours {
    fn deserialize<D: serde::de::Deserializer<'de>>(d: D) -> Result<Self, D::Error> {
        #[derive(Deserialize)]
        struct OldShape {
            days: Vec<u8>,
            start: String,
            end: String,
            label: String,
        }
        #[derive(Deserialize)]
        struct NewShape {
            #[serde(default)]
            days: std::collections::HashMap<String, DayHours>,
            #[serde(default)]
            label: String,
        }
        #[derive(Deserialize)]
        #[serde(untagged)]
        enum Any {
            New(NewShape),
            Old(OldShape),
        }
        match Any::deserialize(d)? {
            Any::New(n) => Ok(Hours {
                days: n.days,
                label: n.label,
            }),
            Any::Old(o) => Ok(Hours {
                days: o
                    .days
                    .into_iter()
                    .map(|d| {
                        (
                            d.to_string(),
                            DayHours {
                                start: o.start.clone(),
                                end: o.end.clone(),
                            },
                        )
                    })
                    .collect(),
                label: o.label,
            }),
        }
    }
}

#[derive(Serialize, Deserialize, Clone)]
pub struct TimeOff {
    pub id: String,
    pub from: String, // YYYY-MM-DD
    pub to: String,
    pub label: String,
}

#[derive(Serialize, Deserialize, Clone)]
pub struct User {
    pub id: String,
    // Identifiant de connexion (anciennement "username").
    #[serde(alias = "username")]
    pub matricule: String,
    #[serde(default)]
    pub prenom: String,
    #[serde(default)]
    pub nom: String,
    // "Prenom Nom" (affiche dans les conversations), recalcule au chargement.
    pub display: String,
    pub role: String,             // "conducteur" | "staff"
    pub function: Option<String>, // "infirmiere" | "prevention" | "chef_equipe" (affiche « Manager de proximité »)
    pub hours: Option<Hours>,
    // Le conducteur peut ecrire a ce compte depuis la messagerie (choix admin).
    #[serde(default = "yes")]
    pub contactable: bool,
    #[serde(default)]
    pub timeoff: Vec<TimeOff>,
    #[serde(default)]
    pub pass: String, // hache argon2, jamais expose tel quel (voir UserPublic)
    // Ancienne cle unique (avant le multi-appareils) : migree dans `devices`.
    #[serde(default, skip_serializing)]
    pub pubkey: Option<String>,
    // Un appareil = une paire de cles ECDH P-256 (cle publique base64 ici, cle
    // privee jamais sortie de l'appareil). Chaque message est chiffre pour
    // tous les appareils des participants : PC et telephone lisent en meme temps.
    #[serde(default)]
    pub devices: Vec<Device>,
    // Mot de passe provisoire : a changer a la premiere connexion.
    #[serde(default)]
    pub must_change: bool,
}

// Vue publique d'un compte pour les reponses API (sans mot de passe).
#[derive(Serialize, Deserialize, Clone)]
pub struct Device {
    pub id: String,
    pub pubkey: String,
    pub label: String,
    pub at: u64,
}

pub const MAX_DEVICES: usize = 5;

pub(super) fn yes() -> bool {
    true
}

#[derive(Serialize, Clone)]
pub struct UserPublic {
    pub id: String,
    pub matricule: String,
    pub prenom: String,
    pub nom: String,
    pub display: String,
    pub role: String,
    pub function: Option<String>,
    pub hours: Option<Hours>,
    pub timeoff: Vec<TimeOff>,
    pub devices: Vec<Device>,
    pub contactable: bool,
    pub must_change: bool,
}

impl User {
    pub fn public(&self) -> UserPublic {
        UserPublic {
            id: self.id.clone(),
            matricule: self.matricule.clone(),
            prenom: self.prenom.clone(),
            nom: self.nom.clone(),
            display: self.display.clone(),
            role: self.role.clone(),
            function: self.function.clone(),
            hours: self.hours.clone(),
            timeoff: self.timeoff.clone(),
            devices: self.devices.clone(),
            contactable: self.contactable,
            must_change: self.must_change,
        }
    }
}

pub(super) fn valid_hm(s: &str) -> bool {
    let b = s.as_bytes();
    b.len() == 5
        && b[2] == b':'
        && b[0].is_ascii_digit()
        && b[1].is_ascii_digit()
        && b[3].is_ascii_digit()
        && b[4].is_ascii_digit()
        && s[0..2].parse::<u32>().map(|h| h < 24).unwrap_or(false)
        && s[3..5].parse::<u32>().map(|m| m < 60).unwrap_or(false)
}

pub(super) fn valid_day(s: &str) -> bool {
    s.len() == 10
        && s.is_ascii()
        && &s[4..5] == "-"
        && &s[7..8] == "-"
        && s[0..4]
            .parse::<u32>()
            .map(|y| (2020..=2100).contains(&y))
            .unwrap_or(false)
        && s[5..7]
            .parse::<u32>()
            .map(|m| (1..=12).contains(&m))
            .unwrap_or(false)
        && s[8..10]
            .parse::<u32>()
            .map(|d| (1..=31).contains(&d))
            .unwrap_or(false)
}

// Matricule : exactement 4 chiffres (espaces autour ignores).
pub fn norm_matricule(m: &str) -> String {
    m.trim().to_string()
}

pub fn valid_matricule(m: &str) -> bool {
    m.len() == 4 && m.bytes().all(|b| b.is_ascii_digit())
}
