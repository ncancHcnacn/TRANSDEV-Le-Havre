// Archive .tar des photos et videos d'un theme (telechargement staff).
use super::*;

pub(super) const ARCHIVE_DIR: &str = "data/archives";

pub(super) fn clean_archives(max_age: u64) {
    let Ok(rd) = std::fs::read_dir(ARCHIVE_DIR) else {
        return;
    };
    for e in rd.flatten() {
        let old = e
            .metadata()
            .and_then(|m| m.modified())
            .ok()
            .and_then(|t| t.elapsed().ok())
            .is_some_and(|d| d.as_secs() > max_age);
        if old {
            let _ = std::fs::remove_file(e.path());
        }
    }
}

// En-tete tar (ustar) d'un fichier : lisible partout (Windows 10+, macOS, Linux).
pub(super) fn tar_header(name: &str, size: u64, mtime: u64) -> [u8; 512] {
    let mut h = [0u8; 512];
    let put =
        |h: &mut [u8; 512], at: usize, s: &str| h[at..at + s.len()].copy_from_slice(s.as_bytes());
    put(&mut h, 0, &name[..name.len().min(99)]);
    put(&mut h, 100, "0000644\0");
    put(&mut h, 108, "0000000\0");
    put(&mut h, 116, "0000000\0");
    put(&mut h, 124, &format!("{size:011o}\0"));
    put(&mut h, 136, &format!("{mtime:011o}\0"));
    put(&mut h, 148, "        ");
    h[156] = b'0';
    put(&mut h, 257, "ustar\0");
    put(&mut h, 263, "00");
    let sum: u32 = h.iter().map(|&b| b as u32).sum();
    put(&mut h, 148, &format!("{sum:06o}\0 "));
    h
}

pub(super) fn write_tar(out: &std::path::Path, files: &[(String, String)]) -> std::io::Result<()> {
    let mut w = std::io::BufWriter::new(std::fs::File::create(out)?);
    for (path, name) in files {
        let Ok(mut f) = std::fs::File::open(path) else {
            continue;
        };
        let meta = f.metadata()?;
        let mtime = meta
            .modified()
            .ok()
            .and_then(|t| t.duration_since(std::time::UNIX_EPOCH).ok())
            .map_or(0, |d| d.as_secs());
        w.write_all(&tar_header(name, meta.len(), mtime))?;
        let mut buf = vec![0u8; 1 << 16];
        let mut n_total = 0u64;
        loop {
            let n = f.read(&mut buf)?;
            if n == 0 {
                break;
            }
            w.write_all(&buf[..n])?;
            n_total += n as u64;
        }
        let pad = (512 - (n_total % 512) as usize) % 512;
        w.write_all(&vec![0u8; pad])?;
    }
    w.write_all(&[0u8; 1024])?;
    w.flush()
}

// GET /api/campaigns/:id/archive : photos et videos du theme en un .tar (staff).
pub async fn campaign_archive(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path(id): Path<String>,
    req: axum::extract::Request,
) -> Result<axum::response::Response, StatusCode> {
    use tower::ServiceExt;
    crate::auth::staff(&state, &headers).await?;
    let name = state
        .campaigns
        .lock()
        .await
        .iter()
        .find(|c| c.id == id)
        .map(|c| c.name.clone())
        .ok_or(StatusCode::NOT_FOUND)?;
    let keys: Vec<String> = state
        .media_themes
        .lock()
        .await
        .iter()
        .filter(|(_, t)| **t == id)
        .map(|(k, _)| k.clone())
        .collect();
    let videos = state.videos.lock().await.clone();
    let mut files = vec![];
    for k in keys {
        if let Some(n) = k.strip_prefix("photo:") {
            files.push((format!("{PHOTOS_DIR}/{n}"), format!("photos/{n}")));
        } else if let Some(v) = k
            .strip_prefix("video:")
            .and_then(|vid| videos.iter().find(|v| v.id == vid))
        {
            files.push((
                format!("{VIDEOS_DIR}/{}.{}", v.id, v.ext),
                format!("videos/{}-{}.{}", v.exercise, v.id, v.ext),
            ));
        }
    }
    if files.is_empty() {
        return Err(StatusCode::NOT_FOUND);
    }
    let _ = std::fs::create_dir_all(ARCHIVE_DIR);
    let out = std::path::PathBuf::from(format!("{ARCHIVE_DIR}/{}.tar", uid()));
    let path = out.clone();
    tokio::task::spawn_blocking(move || write_tar(&path, &files))
        .await
        .map_err(|_| StatusCode::INTERNAL_SERVER_ERROR)?
        .map_err(|_| StatusCode::INTERNAL_SERVER_ERROR)?;
    let res = tower_http::services::ServeFile::new(&out)
        .oneshot(req)
        .await
        .map_err(|_| StatusCode::INTERNAL_SERVER_ERROR)?;
    let slug: String = name
        .chars()
        .map(|c| {
            if c.is_ascii_alphanumeric() {
                c.to_ascii_lowercase()
            } else {
                '-'
            }
        })
        .collect();
    let mut res = res.into_response();
    if let Ok(v) = format!("attachment; filename=\"theme-{slug}.tar\"").parse() {
        res.headers_mut().insert(header::CONTENT_DISPOSITION, v);
    }
    Ok(res)
}
