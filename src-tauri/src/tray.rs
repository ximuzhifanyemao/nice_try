//! 系统托盘 + 关闭按钮行为。
//!
//! - 托盘常驻：左键单击恢复主窗口；右键菜单可直接暂停/继续、结束打卡，
//!   以及「显示主界面 / 退出 DiveDeep」
//! - 关闭行为偏好由前端（localStorage）同步过来：
//!   - exit：点 ✕ 直接退出（默认，保持原有行为）
//!   - tray：点 ✕ 只隐藏窗口，计时继续在后台跑，托盘图标可恢复

use std::sync::atomic::{AtomicBool, Ordering};

use tauri::menu::{Menu, MenuItem, PredefinedMenuItem};
use tauri::tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent};
use tauri::{AppHandle, Emitter, Manager, Wry};

/// 关闭窗口时是否隐藏到托盘（true = 隐藏；false = 直接退出）
pub struct CloseBehavior(AtomicBool);

impl Default for CloseBehavior {
  fn default() -> Self {
    Self(AtomicBool::new(false))
  }
}

/// 托盘菜单里的计时项：前端同步阶段时更新文案与可用状态
struct TrayMenuState {
  toggle: MenuItem<Wry>,
  stop: MenuItem<Wry>,
}

/// 把主窗口还原到前台（托盘点击 / 单实例二次启动都用它）
pub fn show_main(app: &AppHandle) {
  if let Some(window) = app.get_webview_window("main") {
    let _ = window.unminimize();
    let _ = window.show();
    let _ = window.set_focus();
  }
}

/// 创建托盘图标与菜单（失败只记日志，不影响应用启动）
pub fn setup(app: &AppHandle) {
  if let Err(err) = try_setup(app) {
    log::warn!("系统托盘初始化失败：{err}");
  }
}

fn try_setup(app: &AppHandle) -> tauri::Result<()> {
  let show = MenuItem::with_id(app, "show", "显示主界面", true, None::<&str>)?;
  let toggle = MenuItem::with_id(app, "toggle", "暂停计时", false, None::<&str>)?;
  let stop = MenuItem::with_id(app, "stop", "结束并打卡", false, None::<&str>)?;
  let quit = MenuItem::with_id(app, "quit", "退出 DiveDeep", true, None::<&str>)?;
  let sep_top = PredefinedMenuItem::separator(app)?;
  let sep_bottom = PredefinedMenuItem::separator(app)?;
  let menu = Menu::with_items(
    app,
    &[&show, &sep_top, &toggle, &stop, &sep_bottom, &quit],
  )?;

  let mut builder = TrayIconBuilder::with_id("main-tray")
    .tooltip("DiveDeep")
    .menu(&menu)
    // 左键单击直接恢复窗口，右键才弹菜单
    .show_menu_on_left_click(false)
    .on_menu_event(|app, event| match event.id.as_ref() {
      "show" => show_main(app),
      // 与任务栏缩略图按钮共用同一套前端事件：暂停/继续/结束都落到共享计时状态
      "toggle" => {
        let _ = app.emit("taskbar:toggle", ());
      }
      "stop" => {
        let _ = app.emit("taskbar:stop", ());
      }
      "quit" => app.exit(0),
      _ => {}
    })
    .on_tray_icon_event(|tray, event| {
      if let TrayIconEvent::Click {
        button: MouseButton::Left,
        button_state: MouseButtonState::Up,
        ..
      } = event
      {
        show_main(tray.app_handle());
      }
    });

  if let Some(icon) = app.default_window_icon() {
    builder = builder.icon(icon.clone());
  }
  builder.build(app)?;

  let _ = app.manage(TrayMenuState { toggle, stop });
  Ok(())
}

/// 前端计时阶段变化时更新托盘菜单：
/// - 空闲：两项禁用
/// - 计时中：显示「暂停计时」
/// - 已暂停：显示「继续计时」
pub fn apply_timer_state(app: &AppHandle, active: bool, paused: bool) {
  let Some(state) = app.try_state::<TrayMenuState>() else {
    return;
  };
  let _ = state.toggle.set_text(if paused { "继续计时" } else { "暂停计时" });
  let _ = state.toggle.set_enabled(active);
  let _ = state.stop.set_enabled(active);
}

/// 拦截主窗口的关闭请求：偏好为「隐藏到托盘」时不真正退出，只隐藏窗口
pub fn setup_close_guard(app: &AppHandle) {
  let Some(window) = app.get_webview_window("main") else {
    return;
  };
  let handle = app.clone();
  window.on_window_event(move |event| {
    if let tauri::WindowEvent::CloseRequested { api, .. } = event {
      if handle.state::<CloseBehavior>().0.load(Ordering::Relaxed) {
        api.prevent_close();
        if let Some(win) = handle.get_webview_window("main") {
          let _ = win.hide();
        }
      }
    }
  });
}

/// 前端同步关闭行为：hide=true 表示点 ✕ 时隐藏到托盘
#[tauri::command]
pub fn set_close_behavior(app: AppHandle, hide: bool) {
  app
    .state::<CloseBehavior>()
    .0
    .store(hide, Ordering::Relaxed);
}
