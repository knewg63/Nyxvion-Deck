fn main() {
    if std::env::var("CARGO_CFG_TARGET_OS").unwrap_or_default() == "windows" {
        let mut res = winresource::WindowsResource::new();
        if std::path::Path::new("nyxvion.ico").exists() {
            res.set_icon("nyxvion.ico");
        }
        res.set("ProductName", "Nyxvion Decks");
        res.set("FileDescription", "Nyxvion Decks Desktop Agent");
        let _ = res.compile();
    }
}
