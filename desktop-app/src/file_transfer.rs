use base64::Engine;
use serde::Serialize;
use std::collections::HashMap;
use std::fs::{self, File};
use std::io::Write;
use std::path::{Path, PathBuf};

pub const MAX_TRANSFER_BYTES: u64 = 64 * 1024 * 1024; // 64 MB
pub const CHUNK_RAW_BYTES: usize = 48 * 1024; // 48 KB -> ~64 KB base64 per WS message

#[derive(Debug, Clone, Serialize)]
pub struct FileTransferItem {
    pub id: String,
    pub name: String,
    pub direction: String, // "send" | "receive"
    pub size_bytes: u64,
    pub transferred_bytes: u64,
    pub percent: u8,
    pub status: String, // "transferring" | "completed" | "error" | "canceled"
    pub saved_path: String,
    pub peer: String,
    pub error: String,
    pub time: String,
}

pub struct IncomingFile {
    pub transfer_id: String,
    pub file_name: String,
    pub expected_size: u64,
    pub received_bytes: u64,
    pub part_path: PathBuf,
    pub final_path: PathBuf,
    pub file: File,
    pub peer: String,
}

pub fn sanitize_filename(raw: &str) -> String {
    let base = raw
        .rsplit(['/', '\\'])
        .next()
        .unwrap_or("")
        .trim()
        .trim_matches('.');
    let cleaned: String = base
        .chars()
        .map(|ch| {
            if ch.is_control() || matches!(ch, '<' | '>' | ':' | '"' | '/' | '\\' | '|' | '?' | '*')
            {
                '_'
            } else {
                ch
            }
        })
        .collect();
    let trimmed = cleaned.trim();
    if trimmed.is_empty() {
        "dosya.bin".to_string()
    } else {
        trimmed.chars().take(160).collect()
    }
}

pub fn unique_target_path(dir: &Path, clean_name: &str) -> PathBuf {
    let candidate = dir.join(clean_name);
    if !candidate.exists() {
        return candidate;
    }
    let p = Path::new(clean_name);
    let stem = p.file_stem().and_then(|s| s.to_str()).unwrap_or("dosya");
    let ext = p.extension().and_then(|s| s.to_str());
    for i in 1..=999 {
        let next_name = match ext {
            Some(e) if !e.is_empty() => format!("{} ({}).{}", stem, i, e),
            _ => format!("{} ({})", stem, i),
        };
        let next = dir.join(next_name);
        if !next.exists() {
            return next;
        }
    }
    dir.join(format!("{}_{}", stem, std::process::id()))
}

pub struct IncomingRegistry {
    dir: PathBuf,
    active: HashMap<String, IncomingFile>,
}

impl IncomingRegistry {
    pub fn new(dir: PathBuf) -> Self {
        Self {
            dir,
            active: HashMap::new(),
        }
    }

    pub fn dir(&self) -> &Path {
        &self.dir
    }

    pub fn begin_offer(
        &mut self,
        transfer_id: &str,
        raw_name: &str,
        size_bytes: u64,
        peer: &str,
    ) -> Result<(String, PathBuf), String> {
        if transfer_id.trim().is_empty() {
            return Err("Gecersiz transfer kimligi".into());
        }
        if size_bytes > MAX_TRANSFER_BYTES {
            return Err(format!(
                "Dosya boyutu siniri asildi (maks. {} MB)",
                MAX_TRANSFER_BYTES / (1024 * 1024)
            ));
        }
        fs::create_dir_all(&self.dir).map_err(|e| format!("Klasor olusturulamadi: {}", e))?;

        let clean_name = sanitize_filename(raw_name);
        let final_path = unique_target_path(&self.dir, &clean_name);
        let safe_tid: String = transfer_id
            .chars()
            .filter(|c| c.is_ascii_alphanumeric() || *c == '_' || *c == '-')
            .take(48)
            .collect();
        let part_path = self.dir.join(format!(".nyx_{}.part", safe_tid));
        let file = File::create(&part_path).map_err(|e| format!("Dosya acilamadi: {}", e))?;

        self.active.insert(
            transfer_id.to_string(),
            IncomingFile {
                transfer_id: transfer_id.to_string(),
                file_name: clean_name.clone(),
                expected_size: size_bytes,
                received_bytes: 0,
                part_path: part_path.clone(),
                final_path: final_path.clone(),
                file,
                peer: peer.to_string(),
            },
        );
        Ok((clean_name, final_path))
    }

    pub fn append_chunk(&mut self, transfer_id: &str, data_b64: &str) -> Result<(u64, u64), String> {
        let entry = self
            .active
            .get_mut(transfer_id)
            .ok_or_else(|| "Aktif transfer bulunamadi".to_string())?;
        let bytes = base64::engine::general_purpose::STANDARD
            .decode(data_b64.trim())
            .map_err(|e| format!("Base64 hatasi: {}", e))?;
        let next_total = entry.received_bytes.saturating_add(bytes.len() as u64);
        if next_total > MAX_TRANSFER_BYTES {
            return Err("Transfer boyut siniri asildi".into());
        }
        entry
            .file
            .write_all(&bytes)
            .map_err(|e| format!("Yazma hatasi: {}", e))?;
        entry.received_bytes = next_total;
        Ok((entry.received_bytes, entry.expected_size))
    }

    pub fn complete(&mut self, transfer_id: &str) -> Result<(String, PathBuf, u64), String> {
        let mut entry = self
            .active
            .remove(transfer_id)
            .ok_or_else(|| "Transfer bulunamadi".to_string())?;
        entry
            .file
            .flush()
            .map_err(|e| format!("Flush hatasi: {}", e))?;
        drop(entry.file);

        let dest = if entry.final_path.exists() {
            unique_target_path(&self.dir, &entry.file_name)
        } else {
            entry.final_path
        };
        if let Err(e) = fs::rename(&entry.part_path, &dest) {
            let _ = fs::remove_file(&entry.part_path);
            return Err(format!("Dosya tasinamadi: {}", e));
        }
        Ok((entry.file_name, dest, entry.received_bytes))
    }

    pub fn cancel(&mut self, transfer_id: &str) {
        if let Some(entry) = self.active.remove(transfer_id) {
            drop(entry.file);
            let _ = fs::remove_file(&entry.part_path);
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_sanitize_and_unique_path_and_assemble() {
        assert_eq!(sanitize_filename("../../evil/..\\hello*?.txt"), "hello__.txt");
        assert_eq!(sanitize_filename("..."), "dosya.bin");

        let tmp = std::env::temp_dir().join(format!("nyxvion_ft_test_{}", std::process::id()));
        let _ = fs::remove_dir_all(&tmp);
        fs::create_dir_all(&tmp).unwrap();

        let mut reg = IncomingRegistry::new(tmp.clone());
        let (name, _path) = reg.begin_offer("tr_1", "test_not.txt", 11, "Telefon").unwrap();
        assert_eq!(name, "test_not.txt");

        let b64_1 = base64::engine::general_purpose::STANDARD.encode(b"Merhaba ");
        let b64_2 = base64::engine::general_purpose::STANDARD.encode(b"PC!");
        reg.append_chunk("tr_1", &b64_1).unwrap();
        let (rx, exp) = reg.append_chunk("tr_1", &b64_2).unwrap();
        assert_eq!(rx, 11);
        assert_eq!(exp, 11);

        let (_cname, saved, total) = reg.complete("tr_1").unwrap();
        assert_eq!(total, 11);
        assert_eq!(fs::read_to_string(&saved).unwrap(), "Merhaba PC!");

        // Duplicate filename should auto-increment cleanly
        let (_n2, p2) = reg.begin_offer("tr_2", "test_not.txt", 2, "Telefon").unwrap();
        assert!(p2.file_name().unwrap().to_str().unwrap().contains("(1)"));
        reg.cancel("tr_2");

        let _ = fs::remove_dir_all(&tmp);
    }
}
