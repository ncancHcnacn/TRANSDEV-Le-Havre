// Compression automatique des videos envoyees (exercices, guides du Manuel).
// Apres l'envoi, ffmpeg re-encode la video en arriere-plan : H.264 + AAC,
// 1280 px max sur le grand cote, demarrage rapide (faststart). Le fichier
// n'est remplace que si le resultat est nettement plus petit. Une seule
// compression a la fois (le serveur reste disponible). Sans ffmpeg installe,
// les videos restent telles quelles.
use std::{
    collections::HashMap,
    path::Path,
    sync::{Mutex, OnceLock},
    time::Duration,
};
use tokio::{process::Command, sync::Semaphore};

static SLOT: Semaphore = Semaphore::const_new(1);
// Compression terminee : ancien nom de media de guide -> nouveau (.mov -> .mp4),
// pour un editeur reste ouvert sur l'ancien nom.
static RENAMED: OnceLock<Mutex<HashMap<String, String>>> = OnceLock::new();
const MAX_SECS: u64 = 30 * 60;

pub fn ffmpeg_available() -> bool {
    static OK: OnceLock<bool> = OnceLock::new();
    *OK.get_or_init(|| {
        let ok = std::process::Command::new("ffmpeg")
            .arg("-version")
            .stdout(std::process::Stdio::null())
            .stderr(std::process::Stdio::null())
            .status()
            .is_ok_and(|s| s.success());
        if ok {
            tracing::info!("videos : compression automatique active (ffmpeg)");
        } else {
            tracing::info!("videos : ffmpeg absent, pas de compression automatique");
        }
        ok
    })
}

// Arguments ffmpeg : 1280 px max sur le grand cote (portrait ou paysage).
fn args(src: &Path, dst: &Path) -> Vec<String> {
    let s = |x: &str| x.to_string();
    vec![
        s("-nostdin"),
        s("-hide_banner"),
        s("-loglevel"),
        s("error"),
        s("-y"),
        s("-i"),
        src.display().to_string(),
        s("-map"),
        s("0:v:0"),
        s("-map"),
        s("0:a:0?"),
        s("-vf"),
        s("scale='if(gt(iw,ih),min(1280,iw),-2)':'if(gt(iw,ih),-2,min(1280,ih))'"),
        s("-c:v"),
        s("libx264"),
        s("-preset"),
        s("veryfast"),
        s("-crf"),
        s("28"),
        s("-pix_fmt"),
        s("yuv420p"),
        s("-c:a"),
        s("aac"),
        s("-b:a"),
        s("96k"),
        s("-movflags"),
        s("+faststart"),
        s("-threads"),
        s("2"),
        s("-f"),
        s("mp4"),
        dst.display().to_string(),
    ]
}

// Compresse `src` vers `out` (MP4). Vrai si `out` est ecrit et nettement plus
// petit que `src` (qui n'est pas supprime ici, sauf s'il s'agit du meme fichier).
pub async fn shrink(src: &Path, out: &Path) -> bool {
    if !ffmpeg_available() {
        return false;
    }
    let _slot = SLOT.acquire().await;
    let Some(name) = out.file_name().and_then(|n| n.to_str()) else {
        return false;
    };
    let tmp = out.with_file_name(format!(".{name}.zip.part"));
    let run = Command::new("ffmpeg")
        .args(args(src, &tmp))
        .kill_on_drop(true)
        .status();
    let ok = matches!(
        tokio::time::timeout(Duration::from_secs(MAX_SECS), run).await,
        Ok(Ok(st)) if st.success()
    );
    let size = |p: &Path| std::fs::metadata(p).map(|m| m.len()).unwrap_or(0);
    let (before, after) = (size(src), size(&tmp));
    // Video supprimee pendant la compression, echec, ou gain trop faible.
    if !ok || after == 0 || after * 10 > before * 9 || !src.exists() {
        let _ = tokio::fs::remove_file(&tmp).await;
        if ok {
            tracing::info!("video {name} : deja compacte, gardee telle quelle");
        }
        return false;
    }
    if tokio::fs::rename(&tmp, out).await.is_err() {
        let _ = tokio::fs::remove_file(&tmp).await;
        return false;
    }
    tracing::info!(
        "video {name} compressee : {} Mo -> {} Mo",
        before / 1_048_576,
        after / 1_048_576
    );
    true
}

// Cadrage d'une image ou video recadree : point focal "x% y%" (0 a 100),
// applique en object-position / background-position. Vide = centre.
pub fn valid_pos(p: &str) -> bool {
    if p.is_empty() {
        return true;
    }
    let pct = |s: &str| {
        s.strip_suffix('%')
            .filter(|n| (1..=3).contains(&n.len()) && n.bytes().all(|b| b.is_ascii_digit()))
            .and_then(|n| n.parse::<u8>().ok())
            .is_some_and(|n| n <= 100)
    };
    matches!(p.split_once(' '), Some((x, y)) if pct(x) && pct(y))
}

pub fn note_renamed(old: &str, new: &str) {
    let m = RENAMED.get_or_init(|| Mutex::new(HashMap::new()));
    if let Ok(mut m) = m.lock() {
        m.insert(old.to_string(), new.to_string());
    }
}

// Nom a jour d'un media de guide (apres compression), sinon le meme.
pub fn current_name(n: &str) -> String {
    RENAMED
        .get()
        .and_then(|m| m.lock().ok().and_then(|m| m.get(n).cloned()))
        .unwrap_or_else(|| n.to_string())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn ffmpeg_args_and_renames() {
        let a = args(Path::new("in.mov"), Path::new(".x.mp4.zip.part"));
        assert_eq!(a.last().unwrap(), ".x.mp4.zip.part");
        assert!(a.windows(2).any(|w| w[0] == "-f" && w[1] == "mp4"));
        note_renamed("abc.mov", "abc.mp4");
        assert_eq!(current_name("abc.mov"), "abc.mp4");
        assert_eq!(current_name("autre.mp4"), "autre.mp4");
        assert!(valid_pos("") && valid_pos("50% 30%") && valid_pos("0% 100%"));
        assert!(
            !valid_pos("101% 0%")
                && !valid_pos("50%")
                && !valid_pos("a% 1%")
                && !valid_pos("1% 2% 3%")
        );
    }
}
