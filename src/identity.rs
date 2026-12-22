// Stable application identity shared by the desktop shell, backend and ACP.
use serde_json::{Value, json};
pub const NAME: &str = "Songestra";
pub const PACKAGE: &str = env!("CARGO_PKG_NAME");
pub const VERSION: &str = env!("CARGO_PKG_VERSION");
pub const SESSION_HEADER: &str = "x-songestra";
pub const CHAT_HEADER: &str = "x-songestra-chat";
#[cfg(any(test, target_os = "macos"))]
pub const BUNDLE_ID: &str = "app.songestra.desktop";

pub fn client_info() -> Value {
    json!({"name":PACKAGE, "title":NAME,"version":VERSION})
}

pub fn bootstrap(token: &str) -> String {
    let config = json!({"session":token,"header":SESSION_HEADER});
    format!("window.songestraDesktop=Object.freeze({config});")
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn bundle_matches_runtime() {
        let plist = include_str!("../packaging/Info.plist");
        for (key, value) in [
            ("CFBundleName", NAME),
            ("CFBundleDisplayName", NAME),
            ("CFBundleIdentifier", BUNDLE_ID),
            ("CFBundleShortVersionString", VERSION),
        ] {
            assert!(
                plist.contains(&format!("<key>{key}</key><string>{value}</string>")),
                "{key}"
            );
        }
        assert_eq!(PACKAGE, NAME.to_ascii_lowercase());
        assert_ne!(SESSION_HEADER, CHAT_HEADER);
    }
}
