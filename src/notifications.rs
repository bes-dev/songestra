// Scheduling happens in Rust so WebKit timer throttling cannot suppress an alert.
use axum::Json;
use serde_json::{Value, json};
use std::sync::atomic::{AtomicBool, Ordering};
static DESKTOP: AtomicBool = AtomicBool::new(false);
static ENABLED: AtomicBool = AtomicBool::new(false);
pub fn init(desktop: bool) {
    let available = desktop && platform::available();
    DESKTOP.store(available, Ordering::Relaxed);
    ENABLED.store(
        available && std::path::Path::new("notifications.enabled").is_file(),
        Ordering::Relaxed,
    );
}
pub async fn settings() -> Json<Value> {
    Json(
        json!({"available":DESKTOP.load(Ordering::Relaxed),"enabled":ENABLED.load(Ordering::Relaxed)}),
    )
}
pub async fn configure(Json(on): Json<bool>) -> Json<Value> {
    if !DESKTOP.load(Ordering::Relaxed) {
        return settings().await;
    }
    let enabled = on && platform::authorize().await;
    let file = "notifications.enabled";
    if enabled {
        if std::fs::write(file, b"1").is_err() {
            return Json(json!({"error":"Could not save notification preference."}));
        }
    } else if let Err(e) = std::fs::remove_file(file)
        && e.kind() != std::io::ErrorKind::NotFound
    {
        return Json(json!({"error":"Could not save notification preference."}));
    }
    ENABLED.store(enabled, Ordering::Relaxed);
    settings().await
}
pub fn send(id: &str, title: &str, body: &str) {
    if ENABLED.load(Ordering::Relaxed) {
        platform::send(id, title, body)
    }
}
#[cfg(not(target_os = "macos"))]
mod platform {
    pub fn available() -> bool {
        false
    }
    pub async fn authorize() -> bool {
        false
    }
    pub fn send(_: &str, _: &str, _: &str) {}
}
#[cfg(target_os = "macos")]
mod platform {
    use block2::RcBlock;
    use objc2::runtime::Bool;
    use objc2_foundation::{NSBundle, NSError, NSString};
    use objc2_user_notifications::{
        UNAuthorizationOptions, UNMutableNotificationContent, UNNotificationRequest,
        UNUserNotificationCenter,
    };
    pub fn available() -> bool {
        NSBundle::mainBundle()
            .bundleIdentifier()
            .is_some_and(|id| id.to_string() == crate::identity::BUNDLE_ID)
    }
    pub async fn authorize() -> bool {
        let (send, mut recv) = tokio::sync::mpsc::channel(1);
        {
            let block = RcBlock::new(move |allowed: Bool, _: *mut NSError| {
                let _ = send.try_send(allowed.as_bool());
            });
            UNUserNotificationCenter::currentNotificationCenter()
                .requestAuthorizationWithOptions_completionHandler(
                    UNAuthorizationOptions::Alert,
                    &block,
                );
        }
        recv.recv().await.unwrap_or(false)
    }
    pub fn send(id: &str, title: &str, body: &str) {
        objc2::rc::autoreleasepool(|_| {
            let content = UNMutableNotificationContent::new();
            content.setTitle(&NSString::from_str(title));
            content.setBody(&NSString::from_str(body));
            let req = UNNotificationRequest::requestWithIdentifier_content_trigger(
                &NSString::from_str(id),
                &content,
                None,
            );
            let completed = RcBlock::new(|err: *mut NSError| {
                if !err.is_null() {
                    eprintln!("macOS did not accept the notification")
                }
            });
            UNUserNotificationCenter::currentNotificationCenter()
                .addNotificationRequest_withCompletionHandler(&req, Some(&completed));
        });
    }
}
