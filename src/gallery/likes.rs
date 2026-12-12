// Likes communautaires (videos et photos).
use serde::{Deserialize, Serialize};
use std::collections::HashMap;

#[derive(Serialize, Deserialize, Clone, Default)]
pub struct Likes {
    #[serde(default)]
    pub videos: HashMap<String, Vec<String>>,
    #[serde(default)]
    pub photos: HashMap<String, Vec<String>>,
}

#[derive(Serialize)]
pub struct LikeState {
    pub liked: bool,
    pub count: usize,
}

pub fn toggle_like(map: &mut HashMap<String, Vec<String>>, id: &str, uid: &str) -> LikeState {
    let voters = map.entry(id.to_string()).or_default();
    let liked = if let Some(p) = voters.iter().position(|u| u == uid) {
        voters.remove(p);
        false
    } else {
        voters.push(uid.to_string());
        true
    };
    LikeState {
        liked,
        count: voters.len(),
    }
}
