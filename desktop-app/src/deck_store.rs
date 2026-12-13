use serde::{Deserialize, Serialize};
use std::fs;
use std::path::PathBuf;

use crate::identity::app_data_dir;

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
pub struct DeckAction {
    pub kind: String,
    #[serde(default)]
    pub value: String,
    #[serde(default)]
    pub keys: Vec<String>,
    #[serde(default)]
    pub obs_host: Option<String>,
    #[serde(default)]
    pub obs_password: Option<String>,
}

impl DeckAction {
    pub fn hotkey(keys: &[&str]) -> Self {
        Self {
            kind: "hotkey".to_string(),
            value: String::new(),
            keys: keys.iter().map(|s| (*s).to_string()).collect(),
            obs_host: None,
            obs_password: None,
        }
    }

    pub fn simple(kind: &str, value: &str) -> Self {
        Self {
            kind: kind.to_string(),
            value: value.to_string(),
            keys: Vec::new(),
            obs_host: None,
            obs_password: None,
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
pub struct DeckButton {
    pub slot: usize,
    pub id: String,
    pub label: String,
    #[serde(default)]
    pub sublabel: String,
    #[serde(default = "default_icon")]
    pub icon: String,
    #[serde(default = "default_color")]
    pub color: String,
    pub action: DeckAction,
}

fn default_icon() -> String {
    "bolt".to_string()
}

fn default_color() -> String {
    "#e4e4e7".to_string()
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
pub struct DeckProfile {
    pub id: String,
    pub name: String,
    pub rows: usize,
    pub cols: usize,
    pub buttons: Vec<DeckButton>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
pub struct DeckStore {
    pub active_profile_id: String,
    pub profiles: Vec<DeckProfile>,
}

pub fn deck_store_path() -> PathBuf {
    app_data_dir().join("deck_profiles.json")
}

pub fn load_deck_store() -> DeckStore {
    let path = deck_store_path();
    if let Ok(raw) = fs::read_to_string(&path) {
        if let Ok(mut store) = serde_json::from_str::<DeckStore>(&raw) {
            if !store.profiles.is_empty() {
                if !store.profiles.iter().any(|p| p.id == store.active_profile_id) {
                    store.active_profile_id = store.profiles[0].id.clone();
                }
                return store;
            }
        }
    }
    let store = default_store();
    let _ = save_deck_store(&store);
    store
}

pub fn save_deck_store(store: &DeckStore) -> Result<(), String> {
    let dir = app_data_dir();
    fs::create_dir_all(&dir).map_err(|e| format!("Klasor olusturulamadi: {}", e))?;
    let json = serde_json::to_string_pretty(store).map_err(|e| format!("JSON hatasi: {}", e))?;
    fs::write(deck_store_path(), json).map_err(|e| format!("Kayit hatasi: {}", e))
}

impl DeckStore {
    pub fn active_profile(&self) -> Option<&DeckProfile> {
        self.profiles
            .iter()
            .find(|p| p.id == self.active_profile_id)
            .or_else(|| self.profiles.first())
    }

    pub fn get_slot(&self, slot: usize) -> Option<&DeckButton> {
        self.active_profile()
            .and_then(|p| p.buttons.iter().find(|b| b.slot == slot))
    }

    pub fn upsert_button(&mut self, profile_id: &str, mut btn: DeckButton) -> Result<(), String> {
        let target_id = if profile_id.is_empty() {
            self.active_profile_id.clone()
        } else {
            profile_id.to_string()
        };
        let profile = self
            .profiles
            .iter_mut()
            .find(|p| p.id == target_id)
            .ok_or_else(|| "Profil bulunamadi".to_string())?;
        let max_slots = profile.rows * profile.cols;
        if btn.slot >= max_slots {
            return Err(format!("Gecersiz slot indeksi: {}", btn.slot));
        }
        if btn.id.trim().is_empty() {
            btn.id = format!("btn_{}_{}", target_id, btn.slot);
        }
        if let Some(existing) = profile.buttons.iter_mut().find(|b| b.slot == btn.slot) {
            *existing = btn;
        } else {
            profile.buttons.push(btn);
            profile.buttons.sort_by_key(|b| b.slot);
        }
        Ok(())
    }

    pub fn delete_slot(&mut self, profile_id: &str, slot: usize) -> Result<(), String> {
        let target_id = if profile_id.is_empty() {
            self.active_profile_id.clone()
        } else {
            profile_id.to_string()
        };
        let profile = self
            .profiles
            .iter_mut()
            .find(|p| p.id == target_id)
            .ok_or_else(|| "Profil bulunamadi".to_string())?;
        profile.buttons.retain(|b| b.slot != slot);
        Ok(())
    }

    pub fn move_or_swap(
        &mut self,
        profile_id: &str,
        from_slot: usize,
        to_slot: usize,
    ) -> Result<(), String> {
        if from_slot == to_slot {
            return Ok(());
        }
        let target_id = if profile_id.is_empty() {
            self.active_profile_id.clone()
        } else {
            profile_id.to_string()
        };
        let profile = self
            .profiles
            .iter_mut()
            .find(|p| p.id == target_id)
            .ok_or_else(|| "Profil bulunamadi".to_string())?;
        let max_slots = profile.rows * profile.cols;
        if from_slot >= max_slots || to_slot >= max_slots {
            return Err("Slot sinir disi".to_string());
        }

        let from_idx = profile.buttons.iter().position(|b| b.slot == from_slot);
        let to_idx = profile.buttons.iter().position(|b| b.slot == to_slot);

        match (from_idx, to_idx) {
            (Some(fi), Some(ti)) => {
                profile.buttons[fi].slot = to_slot;
                profile.buttons[ti].slot = from_slot;
            }
            (Some(fi), None) => {
                profile.buttons[fi].slot = to_slot;
            }
            (None, Some(ti)) => {
                profile.buttons[ti].slot = from_slot;
            }
            (None, None) => {}
        }
        profile.buttons.sort_by_key(|b| b.slot);
        Ok(())
    }

    pub fn resize_active(&mut self, rows: usize, cols: usize) -> Result<(), String> {
        let r = rows.clamp(2, 5);
        let c = cols.clamp(3, 6);
        let active_id = self.active_profile_id.clone();
        let profile = self
            .profiles
            .iter_mut()
            .find(|p| p.id == active_id)
            .ok_or_else(|| "Aktif profil bulunamadi".to_string())?;
        profile.rows = r;
        profile.cols = c;
        let max_slots = r * c;
        profile.buttons.retain(|b| b.slot < max_slots);
        Ok(())
    }

    pub fn create_profile(&mut self, name: &str, rows: usize, cols: usize) -> String {
        let clean_name = if name.trim().is_empty() {
            format!("Profil {}", self.profiles.len() + 1)
        } else {
            name.trim().to_string()
        };
        let base_slug: String = clean_name
            .to_lowercase()
            .chars()
            .map(|ch| if ch.is_ascii_alphanumeric() { ch } else { '-' })
            .collect();
        let mut id = format!("prof-{}", base_slug.trim_matches('-'));
        if id == "prof-" {
            id = format!("prof-{}", self.profiles.len() + 1);
        }
        let mut suffix = 2usize;
        let orig = id.clone();
        while self.profiles.iter().any(|p| p.id == id) {
            id = format!("{}-{}", orig, suffix);
            suffix += 1;
        }
        self.profiles.push(DeckProfile {
            id: id.clone(),
            name: clean_name,
            rows: rows.clamp(2, 5),
            cols: cols.clamp(3, 6),
            buttons: Vec::new(),
        });
        self.active_profile_id = id.clone();
        id
    }

    pub fn delete_profile(&mut self, profile_id: &str) -> Result<(), String> {
        if self.profiles.len() <= 1 {
            return Err("Son kalan profil silinemez".to_string());
        }
        let before = self.profiles.len();
        self.profiles.retain(|p| p.id != profile_id);
        if self.profiles.len() == before {
            return Err("Profil bulunamadi".to_string());
        }
        if self.active_profile_id == profile_id {
            self.active_profile_id = self.profiles[0].id.clone();
        }
        Ok(())
    }

    pub fn set_active(&mut self, profile_id: &str) -> Result<(), String> {
        if self.profiles.iter().any(|p| p.id == profile_id) {
            self.active_profile_id = profile_id.to_string();
            Ok(())
        } else {
            Err("Profil bulunamadi".to_string())
        }
    }
}

fn mk_btn(
    slot: usize,
    id: &str,
    label: &str,
    sublabel: &str,
    icon: &str,
    color: &str,
    action: DeckAction,
) -> DeckButton {
    DeckButton {
        slot,
        id: id.to_string(),
        label: label.to_string(),
        sublabel: sublabel.to_string(),
        icon: icon.to_string(),
        color: color.to_string(),
        action,
    }
}

pub fn default_store() -> DeckStore {
    let main_studio = DeckProfile {
        id: "main-studio".to_string(),
        name: "Main Studio".to_string(),
        rows: 3,
        cols: 5,
        buttons: vec![
            mk_btn(0, "ms_play", "Oynat", "Medya", "play", "#22c55e", DeckAction::simple("media", "play_pause")),
            mk_btn(1, "ms_prev", "Önceki", "Parça", "prev", "#e4e4e7", DeckAction::simple("media", "prev")),
            mk_btn(2, "ms_next", "Sonraki", "Parça", "next", "#e4e4e7", DeckAction::simple("media", "next")),
            mk_btn(3, "ms_mute", "Sessize Al", "Ses", "mute", "#ef4444", DeckAction::simple("media", "mute")),
            mk_btn(4, "ms_lock", "Kilitle", "Win+L", "lock", "#f59e0b", DeckAction::simple("power", "lock")),
            mk_btn(5, "ms_copy", "Kopyala", "Ctrl+C", "copy", "#a1a1aa", DeckAction::hotkey(&["ctrl", "c"])),
            mk_btn(6, "ms_paste", "Yapıştır", "Ctrl+V", "paste", "#a1a1aa", DeckAction::hotkey(&["ctrl", "v"])),
            mk_btn(7, "ms_undo", "Geri Al", "Ctrl+Z", "undo", "#a1a1aa", DeckAction::hotkey(&["ctrl", "z"])),
            mk_btn(8, "ms_snip", "Ekran Al", "Win+Shift+S", "camera", "#e4e4e7", DeckAction::hotkey(&["win", "shift", "s"])),
            mk_btn(9, "ms_alttab", "Pencere", "Alt+Tab", "layers", "#a1a1aa", DeckAction::hotkey(&["alt", "tab"])),
            mk_btn(10, "ms_taskmgr", "Görev Yön.", "Ctrl+Shift+Esc", "terminal", "#e4e4e7", DeckAction::hotkey(&["ctrl", "shift", "esc"])),
            mk_btn(11, "ms_desktop", "Masaüstü", "Win+D", "monitor", "#a1a1aa", DeckAction::hotkey(&["win", "d"])),
            mk_btn(12, "ms_browser", "Tarayıcı", "deck.nyxvion", "globe", "#e4e4e7", DeckAction::simple("url", "https://deck.nyxvion.com")),
        ],
    };

    let gaming_obs = DeckProfile {
        id: "gaming-obs".to_string(),
        name: "Gaming & OBS".to_string(),
        rows: 3,
        cols: 5,
        buttons: vec![
            mk_btn(0, "go_scene1", "Ana Sahne", "OBS", "video", "#e4e4e7", DeckAction::simple("obs", "Main Scene")),
            mk_btn(1, "go_scene2", "Konuşma", "OBS", "mic", "#a1a1aa", DeckAction::simple("obs", "Just Chatting")),
            mk_btn(2, "go_brb", "Az Sonra", "OBS", "coffee", "#f59e0b", DeckAction::simple("obs", "BRB")),
            mk_btn(3, "go_clip", "Klip Al", "Alt+F10", "sparkles", "#e4e4e7", DeckAction::hotkey(&["alt", "f10"])),
            mk_btn(4, "go_mic", "Mikrofon", "Ctrl+M", "mic", "#ef4444", DeckAction::hotkey(&["ctrl", "m"])),
        ],
    };

    DeckStore {
        active_profile_id: main_studio.id.clone(),
        profiles: vec![main_studio, gaming_obs],
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_deck_store_crud_and_swap() {
        let mut store = default_store();
        assert_eq!(store.active_profile().unwrap().buttons.len(), 13);

        // Upsert into empty slot 13
        let new_btn = mk_btn(
            13,
            "custom_13",
            "Not Defteri",
            "App",
            "folder",
            "#22c55e",
            DeckAction::simple("app", "notepad.exe"),
        );
        store.upsert_button("main-studio", new_btn.clone()).unwrap();
        assert_eq!(store.get_slot(13).unwrap().label, "Not Defteri");

        // Move empty slot swap (13 -> 14 empty)
        store.move_or_swap("main-studio", 13, 14).unwrap();
        assert!(store.get_slot(13).is_none());
        assert_eq!(store.get_slot(14).unwrap().label, "Not Defteri");

        // Swap two populated slots (0 and 14)
        store.move_or_swap("main-studio", 0, 14).unwrap();
        assert_eq!(store.get_slot(0).unwrap().label, "Not Defteri");
        assert_eq!(store.get_slot(14).unwrap().label, "Oynat");

        // Delete slot 14
        store.delete_slot("main-studio", 14).unwrap();
        assert!(store.get_slot(14).is_none());

        // Resize active profile to 2x4 (8 slots) truncates slots >= 8
        store.resize_active(2, 4).unwrap();
        let active = store.active_profile().unwrap();
        assert_eq!(active.rows, 2);
        assert_eq!(active.cols, 4);
        assert!(active.buttons.iter().all(|b| b.slot < 8));

        // Create, switch, and delete profile
        let pid = store.create_profile("Streaming Pro", 3, 4);
        assert_eq!(store.active_profile_id, pid);
        store.set_active("gaming-obs").unwrap();
        assert_eq!(store.active_profile_id, "gaming-obs");
        store.delete_profile(&pid).unwrap();
        assert!(!store.profiles.iter().any(|p| p.id == pid));

        // Serialization round-trip
        let json = serde_json::to_string(&store).unwrap();
        let parsed: DeckStore = serde_json::from_str(&json).unwrap();
        assert_eq!(parsed, store);
    }
}
