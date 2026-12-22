use crate::identity;
use anyhow::Result;
#[cfg(target_os = "macos")]
use muda::{Menu, PredefinedMenuItem as Item, Submenu};
use tao::{
    dpi::LogicalSize,
    event::{Event, WindowEvent},
    event_loop::{ControlFlow, EventLoopBuilder},
    window::WindowBuilder,
};
use wry::WebViewBuilder;

pub fn show(token: String, host: &str, test: bool) -> Result<()> {
    let events = EventLoopBuilder::<bool>::with_user_event().build();
    let window = WindowBuilder::new()
        .with_title(identity::NAME)
        .with_inner_size(LogicalSize::new(1220., 870.))
        .with_min_inner_size(LogicalSize::new(430., 610.))
        .build(&events)?;
    #[cfg(target_os = "macos")]
    let menu = Menu::with_items(&[
        &Submenu::with_items(
            identity::NAME,
            true,
            &[&Item::hide(None), &Item::quit(None)],
        )?,
        &Submenu::with_items(
            "Edit",
            true,
            &[
                &Item::undo(None),
                &Item::redo(None),
                &Item::cut(None),
                &Item::copy(None),
                &Item::paste(None),
                &Item::select_all(None),
            ],
        )?,
        &Submenu::with_items(
            "Window",
            true,
            &[&Item::minimize(None), &Item::close_window(None)],
        )?,
    ])?;
    #[cfg(target_os = "macos")]
    menu.init_for_nsapp();

    #[cfg(target_os = "macos")]
    let mut builder = WebViewBuilder::new();
    #[cfg(not(target_os = "macos"))]
    let mut context = wry::WebContext::new(Some(std::env::current_dir()?.join("WebView")));
    #[cfg(not(target_os = "macos"))]
    let mut builder = WebViewBuilder::new_with_web_context(&mut context);
    if test {
        std::thread::spawn(|| {
            std::thread::sleep(std::time::Duration::from_secs(70));
            std::process::exit(2)
        });
        builder = builder
            .with_incognito(true)
            .with_autoplay(true)
            .with_initialization_script(include_str!("../packaging/smoke.js"))
            .with_ipc_handler(|req| {
                eprintln!("Desktop test: {}", req.body());
                if req.body().starts_with("step ") {
                    return;
                }
                std::process::exit(if req.body() == "passed" { 0 } else { 1 })
            });
    } else {
        let proxy = events.create_proxy();
        builder =
            builder
                .with_autoplay(true)
                .with_ipc_handler(move |req| match req.body().as_str() {
                    "stage:enter" => {
                        let _ = proxy.send_event(true);
                    }
                    "stage:exit" => {
                        let _ = proxy.send_event(false);
                    }
                    _ => {}
                });
    }
    let address = format!("http://{host}/");
    let builder = builder
        .with_permission_handler(|_| wry::PermissionResponse::Default)
        .with_initialization_script(identity::bootstrap(&token))
        .with_url(&address)
        .with_navigation_handler(move |s| s.starts_with(&address))
        .with_new_window_req_handler(|_, _| wry::NewWindowResponse::Deny);
    #[cfg(target_os = "linux")]
    let view = {
        use tao::platform::unix::WindowExtUnix;
        use wry::WebViewBuilderExtUnix;
        builder.build_gtk(window.default_vbox().unwrap())?
    };
    #[cfg(not(target_os = "linux"))]
    let view = builder.build(&window)?;
    let mut expanded = false;
    events.run(move |event, _, flow| {
        let _keep = (&view, &window);
        #[cfg(target_os = "macos")]
        let _menu = &menu;
        #[cfg(not(target_os = "macos"))]
        let _context = &context;
        *flow = ControlFlow::Wait;
        if let Event::UserEvent(on) = event {
            if on && window.fullscreen().is_none() {
                expanded = true;
                window.set_fullscreen(Some(tao::window::Fullscreen::Borderless(None)));
            } else if !on && expanded {
                expanded = false;
                window.set_fullscreen(None);
            }
        }
        if let Event::WindowEvent {
            event: WindowEvent::CloseRequested,
            ..
        } = event
        {
            *flow = ControlFlow::Exit;
        }
    });
}
