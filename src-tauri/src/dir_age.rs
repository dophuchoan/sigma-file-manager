// SPDX-License-Identifier: GPL-3.0-or-later
// License: GNU GPLv3 or later. See the license file in the project root for more information.
// Copyright © 2021 - present Aleksey Hoffman. All rights reserved.

//! Recursive newest-modified lookup for folder Age badges: a parent
//! folder's age reflects its newest descendant, not only its own mtime
//! (a child folder changing does not bump ancestors on Windows).

use crate::utils::normalize_path;
use serde::Serialize;
use std::fs;
use std::path::{Path, PathBuf};
use std::time::{Duration, Instant, UNIX_EPOCH};

/// Guards so a huge tree degrades to "best found so far" instead of
/// walking forever: item cap, depth cap and a per-path time budget.
pub const MAX_SCANNED_ENTRIES: u64 = 20_000;
pub const MAX_DEPTH: usize = 16;
const TIME_BUDGET: Duration = Duration::from_millis(1_000);

#[derive(Debug, Clone, Serialize, PartialEq)]
pub struct NewestDescendantResult {
    pub path: String,
    /// Newest mtime (ms since epoch) among the folder and descendants.
    pub newest_time: u64,
    /// Path of the entry that provided `newest_time`.
    pub newest_path: String,
    /// False when a cap stopped the walk early (best found so far).
    pub complete: bool,
    pub scanned: u64,
}

fn mtime_ms(metadata: &fs::Metadata) -> u64 {
    metadata
        .modified()
        .ok()
        .and_then(|time| time.duration_since(UNIX_EPOCH).ok())
        .map(|duration| duration.as_millis() as u64)
        .unwrap_or(0)
}

pub fn newest_descendant_with_limits(
    root: &Path,
    max_entries: u64,
    max_depth: usize,
    deadline: Instant,
) -> NewestDescendantResult {
    let root_display = normalize_path(&root.to_string_lossy());
    let mut newest_time = 0_u64;
    let mut newest_path = root_display.clone();
    let mut scanned = 0_u64;
    let mut complete = true;

    if let Ok(metadata) = fs::symlink_metadata(root) {
        newest_time = mtime_ms(&metadata);
    }

    // Iterative DFS; symlinks are never followed, so loops cannot form.
    let mut stack: Vec<(PathBuf, usize)> = vec![(root.to_path_buf(), 0)];

    while let Some((dir, depth)) = stack.pop() {
        if scanned >= max_entries || Instant::now() >= deadline {
            complete = false;
            break;
        }

        let Ok(read_dir) = fs::read_dir(&dir) else {
            // Inaccessible folder: skip it, keep the best found so far.
            continue;
        };

        for entry in read_dir {
            if scanned >= max_entries {
                complete = false;
                break;
            }
            if scanned % 256 == 0 && Instant::now() >= deadline {
                complete = false;
                break;
            }

            let Ok(entry) = entry else {
                continue;
            };
            scanned += 1;

            let Ok(file_type) = entry.file_type() else {
                continue;
            };

            if let Ok(metadata) = entry.metadata() {
                let modified = mtime_ms(&metadata);
                if modified > newest_time {
                    newest_time = modified;
                    newest_path = normalize_path(&entry.path().to_string_lossy());
                }
            }

            if file_type.is_dir() {
                if depth + 1 < max_depth {
                    stack.push((entry.path(), depth + 1));
                } else {
                    complete = false;
                }
            }
        }
    }

    NewestDescendantResult {
        path: root_display,
        newest_time,
        newest_path,
        complete,
        scanned,
    }
}

#[tauri::command]
pub async fn get_newest_descendants_batch(
    paths: Vec<String>,
) -> Vec<NewestDescendantResult> {
    tokio::task::spawn_blocking(move || {
        paths
            .iter()
            .map(|path| {
                newest_descendant_with_limits(
                    Path::new(path),
                    MAX_SCANNED_ENTRIES,
                    MAX_DEPTH,
                    Instant::now() + TIME_BUDGET,
                )
            })
            .collect()
    })
    .await
    .unwrap_or_default()
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::time::SystemTime;

    fn set_mtime(path: &Path, ms: u64) {
        let time = UNIX_EPOCH + Duration::from_millis(ms);
        let file = fs::OpenOptions::new().write(true).open(path);
        if let Ok(file) = file {
            let _ = file.set_modified(time);
        }
    }

    #[test]
    fn finds_newest_descendant_not_own_mtime() {
        let root = std::env::temp_dir().join(format!("sigma-dir-age-{}", std::process::id()));
        let _ = fs::remove_dir_all(&root);
        let child = root.join("target");
        fs::create_dir_all(&child).unwrap();
        let file = child.join("out.bin");
        fs::write(&file, b"x").unwrap();

        let now_ms = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .unwrap()
            .as_millis() as u64;
        // Parent looks 2h old, descendant file is 15m old.
        set_mtime(&file, now_ms - 15 * 60_000);
        set_mtime(&child, now_ms - 15 * 60_000);
        set_mtime(&root, now_ms - 2 * 3_600_000);

        let result = newest_descendant_with_limits(
            &root,
            MAX_SCANNED_ENTRIES,
            MAX_DEPTH,
            Instant::now() + TIME_BUDGET,
        );

        assert!(result.complete);
        assert!(
            result.newest_time >= now_ms - 16 * 60_000,
            "newest {} should be ~15m old, not parent 2h",
            result.newest_time
        );
        assert!(result.newest_path.contains("target"));
        let _ = fs::remove_dir_all(&root);
    }

    #[test]
    fn entry_cap_degrades_to_best_found() {
        let root = std::env::temp_dir().join(format!("sigma-dir-age-cap-{}", std::process::id()));
        let _ = fs::remove_dir_all(&root);
        fs::create_dir_all(&root).unwrap();
        for index in 0..10 {
            fs::write(root.join(format!("f{index}.txt")), b"x").unwrap();
        }

        let result = newest_descendant_with_limits(
            &root,
            3,
            MAX_DEPTH,
            Instant::now() + TIME_BUDGET,
        );

        assert!(!result.complete);
        assert!(result.scanned <= 3);
        assert!(result.newest_time > 0);
        let _ = fs::remove_dir_all(&root);
    }
}
