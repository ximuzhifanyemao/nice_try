//! Windows 任务栏缩略图工具栏：把「暂停/继续」「结束打卡」「全部功能」挂到任务栏缩略图上，
//! 与音乐软件的上一首/播放/下一首同一位置，不用展开窗口就能控制计时。
//!
//! 三块职责：
//! 1. 用 ITaskbarList3 添加/更新缩略图按钮，图标由 GDI 手工栅格化（不引入二进制资源）；
//! 2. 子类化主窗口 WndProc，接住 THBN_CLICKED，向前端 emit `taskbar:*` 事件；
//! 3. 接收前端回写的计时阶段（空闲/计时中/暂停），切换按钮图标与可用状态。
//!
//! COM 对象是单线程套间的，所有 ITaskbarList3 调用都必须在主线程完成：
//! 命令里先 run_on_main_thread，再碰 COM。

use tauri::AppHandle;

/// 初始化任务栏缩略图按钮（失败只记日志，不影响应用启动）
pub fn setup(app: &AppHandle) {
  #[cfg(windows)]
  imp::setup(app);
  #[cfg(not(windows))]
  let _ = app;
}

/// 前端把当前计时阶段回写过来：idle / running / paused / pomo-running / pomo-paused
#[tauri::command]
pub fn taskbar_set_state(app: AppHandle, state: String) {
  #[cfg(windows)]
  imp::set_state(&app, &state);
  #[cfg(not(windows))]
  {
    let _ = (app, state);
  }
}

#[cfg(windows)]
mod imp {
  use std::ffi::c_void;
  use std::ptr;
  use std::sync::OnceLock;

  use tauri::{AppHandle, Emitter, Manager};
  use windows::core::BOOL;
  use windows::Win32::Foundation::{HWND, LPARAM, LRESULT, WPARAM};
  use windows::Win32::Graphics::Gdi::{
    CreateBitmap, CreateDIBSection, DeleteObject, BITMAPINFO, BITMAPINFOHEADER, BI_RGB,
    DIB_RGB_COLORS, HGDIOBJ,
  };
  use windows::Win32::System::Com::{
    CoCreateInstance, CoInitializeEx, CLSCTX_INPROC_SERVER, COINIT_APARTMENTTHREADED,
  };
  use windows::Win32::UI::Shell::{
    DefSubclassProc, ITaskbarList3, SetWindowSubclass, TaskbarList, THBF_DISABLED, THBF_ENABLED,
    THBN_CLICKED, THB_FLAGS, THB_ICON, THB_TOOLTIP, THUMBBUTTON,
  };
  use windows::Win32::UI::WindowsAndMessaging::{
    CreateIconIndirect, HICON, ICONINFO, WM_COMMAND,
  };
  use windows::core::IUnknown;

  /// 三个按钮的 id（THBN_CLICKED 会原样带回来）
  const BTN_TOGGLE: u32 = 1;
  const BTN_STOP: u32 = 2;
  const BTN_EXPAND: u32 = 3;
  /// SetWindowSubclass 的 subclass id（任意稳定值即可）
  const SUBCLASS_ID: usize = 0x4B59;

  /// 计时阶段：只需要区分按钮图标与可用状态，番茄钟与正计时共用一套
  #[derive(Clone, Copy, PartialEq, Eq)]
  enum Phase {
    Idle,
    Running,
    Paused,
  }

  /// 任务栏 COM 对象与图标。Box::leak 后地址存进 RUNTIME，生命周期与应用相同。
  struct Runtime {
    hwnd: HWND,
    taskbar: ITaskbarList3,
    icon_play: HICON,
    icon_pause: HICON,
    icon_stop: HICON,
    icon_expand: HICON,
  }

  /// 子类化回调需要拿到 AppHandle 才能 emit 事件（Box::leak，生命周期与应用相同）
  struct SubclassCtx {
    app: AppHandle,
  }

  /// 存 Runtime 的地址而不是结构本身：ITaskbarList3 只能在主线程访问，
  /// 这里只做「指针搬运」，真正解引用都发生在 run_on_main_thread 闭包里。
  static RUNTIME: OnceLock<usize> = OnceLock::new();

  pub fn setup(app: &AppHandle) {
    if let Err(err) = unsafe { try_setup(app) } {
      log::warn!("任务栏缩略图按钮初始化失败：{err}");
    }
  }

  unsafe fn try_setup(app: &AppHandle) -> Result<(), String> {
    let Some(window) = app.get_webview_window("main") else {
      return Err("找不到主窗口".into());
    };
    let hwnd = window.hwnd().map_err(|e| e.to_string())?;

    // 主线程可能已被 wry 初始化过 COM（MTA），重复初始化失败可忽略
    let _ = CoInitializeEx(None, COINIT_APARTMENTTHREADED);
    let taskbar: ITaskbarList3 = CoCreateInstance(
      &TaskbarList,
      None::<&IUnknown>,
      CLSCTX_INPROC_SERVER,
    )
    .map_err(|e| format!("创建 ITaskbarList3 失败：{e}"))?;
    taskbar.HrInit().map_err(|e| format!("任务栏初始化失败：{e}"))?;

    let icon_play = make_icon(IconKind::Play)?;
    let icon_pause = make_icon(IconKind::Pause)?;
    let icon_stop = make_icon(IconKind::Stop)?;
    let icon_expand = make_icon(IconKind::Expand)?;

    let runtime = Box::new(Runtime {
      hwnd,
      taskbar,
      icon_play,
      icon_pause,
      icon_stop,
      icon_expand,
    });

    runtime
      .taskbar
      .ThumbBarAddButtons(hwnd, &buttons(&runtime, Phase::Idle))
      .map_err(|e| format!("添加任务栏按钮失败：{e}"))?;

    let ctx = Box::into_raw(Box::new(SubclassCtx { app: app.clone() })) as usize;
    if !SetWindowSubclass(hwnd, Some(wnd_proc), SUBCLASS_ID, ctx).as_bool() {
      return Err("窗口消息子类化失败".into());
    }

    let _ = RUNTIME.set(Box::into_raw(runtime) as usize);
    Ok(())
  }

  /// 前端回写的阶段变化：主线程里更新三个按钮的图标/提示/可用状态
  pub fn set_state(app: &AppHandle, state: &str) {
    let Some(&ptr) = RUNTIME.get() else {
      return;
    };
    let phase = match state {
      "running" | "pomo-running" => Phase::Running,
      "paused" | "pomo-paused" => Phase::Paused,
      _ => Phase::Idle,
    };
    let app = app.clone();
    let _ = app.run_on_main_thread(move || unsafe {
      let runtime = &*(ptr as *const Runtime);
      let list = buttons(runtime, phase);
      if runtime
        .taskbar
        .ThumbBarUpdateButtons(runtime.hwnd, &list)
        .is_err()
      {
        // 窗口刚显示/任务栏重建时 first update 可能失败，补一次添加
        let _ = runtime.taskbar.ThumbBarAddButtons(runtime.hwnd, &list);
      }
    });
  }

  fn buttons(runtime: &Runtime, phase: Phase) -> [THUMBBUTTON; 3] {
    let (toggle_icon, toggle_tip, toggle_enabled) = match phase {
      Phase::Idle => (runtime.icon_play, "暂无进行中的计时", false),
      Phase::Running => (runtime.icon_pause, "暂停计时", true),
      Phase::Paused => (runtime.icon_play, "继续计时", true),
    };
    let stop_enabled = phase != Phase::Idle;

    [
      THUMBBUTTON {
        dwMask: THB_ICON | THB_TOOLTIP | THB_FLAGS,
        iId: BTN_TOGGLE,
        hIcon: toggle_icon,
        szTip: tip(toggle_tip),
        dwFlags: if toggle_enabled {
          THBF_ENABLED
        } else {
          THBF_DISABLED
        },
        ..Default::default()
      },
      THUMBBUTTON {
        dwMask: THB_ICON | THB_TOOLTIP | THB_FLAGS,
        iId: BTN_STOP,
        hIcon: runtime.icon_stop,
        szTip: tip("结束并打卡"),
        dwFlags: if stop_enabled {
          THBF_ENABLED
        } else {
          THBF_DISABLED
        },
        ..Default::default()
      },
      THUMBBUTTON {
        dwMask: THB_ICON | THB_TOOLTIP | THB_FLAGS,
        iId: BTN_EXPAND,
        hIcon: runtime.icon_expand,
        szTip: tip("打开全部功能"),
        dwFlags: THBF_ENABLED,
        ..Default::default()
      },
    ]
  }

  /// THUMBBUTTON.szTip 是定长 UTF-16 缓冲
  fn tip(text: &str) -> [u16; 260] {
    let mut buf = [0u16; 260];
    for (i, unit) in text.encode_utf16().take(259).enumerate() {
      buf[i] = unit;
    }
    buf
  }

  /// 窗口消息钩子：任务栏按钮点击会以 WM_COMMAND + THBN_CLICKED 送进来
  unsafe extern "system" fn wnd_proc(
    hwnd: HWND,
    msg: u32,
    wparam: WPARAM,
    lparam: LPARAM,
    _uid: usize,
    refdata: usize,
  ) -> LRESULT {
    if msg == WM_COMMAND {
      let packed = wparam.0 as u32;
      let id = packed & 0xFFFF;
      let code = (packed >> 16) & 0xFFFF;
      if code == THBN_CLICKED {
        let ctx = &*(refdata as *const SubclassCtx);
        match id {
          BTN_TOGGLE => {
            let _ = ctx.app.emit("taskbar:toggle", ());
          }
          BTN_STOP => {
            let _ = ctx.app.emit("taskbar:stop", ());
          }
          BTN_EXPAND => {
            // 最小化状态下先还原窗口，再交给前端决定「切到全部功能」还是保持当前模式
            if let Some(window) = ctx.app.get_webview_window("main") {
              let _ = window.unminimize();
              let _ = window.show();
              let _ = window.set_focus();
            }
            let _ = ctx.app.emit("taskbar:expand", ());
          }
          _ => {}
        }
      }
    }
    DefSubclassProc(hwnd, msg, wparam, lparam)
  }

  /* ── 图标：32×32 手工栅格化，白色图形 + 透明底，深浅任务栏都清晰 ── */

  #[derive(Clone, Copy)]
  enum IconKind {
    Play,
    Pause,
    Stop,
    Expand,
  }

  const ICON_SIZE: i32 = 32;

  fn make_icon(kind: IconKind) -> Result<HICON, String> {
    let mut pixels = vec![0u32; (ICON_SIZE * ICON_SIZE) as usize];
    let white = 0xFFFF_FFFFu32;

    match kind {
      IconKind::Play => {
        // 右向三角形：左边 x=10，尖端 x≈24
        for y in 8..24 {
          let t = 1.0 - ((y as f32 + 0.5) - 16.0).abs() / 8.0;
          let x_end = (10.0 + t * 14.0).round() as i32;
          for x in 10..x_end {
            pixels[(y * ICON_SIZE + x) as usize] = white;
          }
        }
      }
      IconKind::Pause => {
        for y in 8..24 {
          for x in 9..14 {
            pixels[(y * ICON_SIZE + x) as usize] = white;
          }
          for x in 18..23 {
            pixels[(y * ICON_SIZE + x) as usize] = white;
          }
        }
      }
      IconKind::Stop => {
        // 圆角方块（圆角半径 2px）
        for y in 9..23 {
          for x in 9..23 {
            let dx = if x < 11 {
              11 - x
            } else if x > 20 {
              x - 20
            } else {
              0
            };
            let dy = if y < 11 {
              11 - y
            } else if y > 20 {
              y - 20
            } else {
              0
            };
            if dx * dx + dy * dy <= 4 {
              pixels[(y * ICON_SIZE + x) as usize] = white;
            }
          }
        }
      }
      IconKind::Expand => {
        // 窗口轮廓 + 标题栏：与全功能按钮的界面图标同语义
        for y in 8..24 {
          for x in 8..24 {
            let border = x < 10 || x >= 22 || y < 10 || y >= 22;
            let header = (12..14).contains(&y);
            if border || header {
              pixels[(y * ICON_SIZE + x) as usize] = white;
            }
          }
        }
      }
    }

    unsafe { icon_from_pixels(&pixels) }
  }

  unsafe fn icon_from_pixels(pixels: &[u32]) -> Result<HICON, String> {
    let bmi = BITMAPINFO {
      bmiHeader: BITMAPINFOHEADER {
        biSize: std::mem::size_of::<BITMAPINFOHEADER>() as u32,
        biWidth: ICON_SIZE,
        biHeight: -ICON_SIZE, // 负数 = 自上而下，避免图标上下颠倒
        biPlanes: 1,
        biBitCount: 32,
        biCompression: BI_RGB.0,
        ..Default::default()
      },
      ..Default::default()
    };

    let mut bits: *mut c_void = ptr::null_mut();
    let color = CreateDIBSection(None, &bmi, DIB_RGB_COLORS, &mut bits, None, 0)
      .map_err(|e| format!("创建 DIB 失败：{e}"))?;
    if bits.is_null() {
      return Err("DIB 像素地址为空".into());
    }
    ptr::copy_nonoverlapping(pixels.as_ptr(), bits as *mut u32, pixels.len());

    // 单色掩码：1 = 透明。32bpp 图标主要靠 alpha，掩码只为兼容旧绘制路径
    let row_bytes = (((ICON_SIZE + 15) / 16) * 2) as usize;
    let mut mask_bits = vec![0u8; row_bytes * ICON_SIZE as usize];
    for y in 0..ICON_SIZE {
      for x in 0..ICON_SIZE {
        if pixels[(y * ICON_SIZE + x) as usize] >> 24 == 0 {
          mask_bits[y as usize * row_bytes + (x / 8) as usize] |= 0x80 >> (x % 8);
        }
      }
    }
    let mask = CreateBitmap(
      ICON_SIZE,
      ICON_SIZE,
      1,
      1,
      Some(mask_bits.as_ptr() as *const c_void),
    );

    let info = ICONINFO {
      fIcon: BOOL(1),
      xHotspot: 0,
      yHotspot: 0,
      hbmMask: mask,
      hbmColor: color,
    };
    let icon = CreateIconIndirect(&info).map_err(|e| format!("创建图标失败：{e}"))?;

    let _ = DeleteObject(HGDIOBJ(color.0));
    let _ = DeleteObject(HGDIOBJ(mask.0));
    Ok(icon)
  }
}
