use image::codecs::jpeg::JpegEncoder;
use image::{imageops::FilterType, RgbImage};
use serde::Serialize;
use std::io::Cursor;
use windows::Win32::Foundation::{BOOL, LPARAM, RECT};
use windows::Win32::Graphics::Gdi::{
    BitBlt, CreateCompatibleBitmap, CreateCompatibleDC, DeleteDC, DeleteObject,
    EnumDisplayMonitors, GetDC, GetDIBits, ReleaseDC, SelectObject, BITMAPINFO, BITMAPINFOHEADER,
    BI_RGB, DIB_RGB_COLORS, HDC, HMONITOR, SRCCOPY,
};

#[derive(Debug, Clone, Serialize)]
pub struct MonitorInfo {
    pub index: usize,
    pub width: i32,
    pub height: i32,
    pub left: i32,
    pub top: i32,
    pub label: String,
}

unsafe extern "system" fn monitor_enum_proc(
    _hmon: HMONITOR,
    _hdc: HDC,
    rect: *mut RECT,
    lparam: LPARAM,
) -> BOOL {
    if rect.is_null() {
        return BOOL(1);
    }
    let list = &mut *(lparam.0 as *mut Vec<RECT>);
    list.push(*rect);
    BOOL(1)
}

pub fn list_monitors() -> Vec<MonitorInfo> {
    let mut rects: Vec<RECT> = Vec::new();
    unsafe {
        let _ = EnumDisplayMonitors(
            HDC::default(),
            None,
            Some(monitor_enum_proc),
            LPARAM(&mut rects as *mut Vec<RECT> as isize),
        );
    }

    // Sort primary monitor (left==0 && top==0) first
    rects.sort_by_key(|r| (!(r.left == 0 && r.top == 0), r.left, r.top));

    let mut monitors: Vec<MonitorInfo> = rects
        .into_iter()
        .enumerate()
        .map(|(i, r)| {
            let w = (r.right - r.left).max(1);
            let h = (r.bottom - r.top).max(1);
            let idx = i + 1;
            MonitorInfo {
                index: idx,
                width: w,
                height: h,
                left: r.left,
                top: r.top,
                label: format!("Ekran {} ({}x{})", idx, w, h),
            }
        })
        .collect();

    if monitors.is_empty() {
        monitors.push(MonitorInfo {
            index: 1,
            width: 1920,
            height: 1080,
            left: 0,
            top: 0,
            label: "Ekran 1 (1920x1080)".to_string(),
        });
    }
    monitors
}

pub fn get_monitor(index: usize) -> MonitorInfo {
    let monitors = list_monitors();
    monitors
        .iter()
        .find(|m| m.index == index)
        .cloned()
        .unwrap_or_else(|| monitors[0].clone())
}

/// Captures a monitor via native Win32 GDI BitBlt and packs a 12-byte NX binary JPEG frame.
pub fn capture_nx_frame(
    mon: &MonitorInfo,
    frame_id: u32,
    quality: u8,
    max_width: u32,
) -> Result<Vec<u8>, String> {
    let w = mon.width.max(1) as u32;
    let h = mon.height.max(1) as u32;
    let mut bgra = vec![0u8; (w * h * 4) as usize];

    unsafe {
        let screen_dc = GetDC(None);
        if screen_dc.is_invalid() {
            return Err("GetDC failed".into());
        }
        let mem_dc = CreateCompatibleDC(screen_dc);
        if mem_dc.is_invalid() {
            let _ = ReleaseDC(None, screen_dc);
            return Err("CreateCompatibleDC failed".into());
        }
        let bmp = CreateCompatibleBitmap(screen_dc, mon.width, mon.height);
        if bmp.is_invalid() {
            let _ = DeleteDC(mem_dc);
            let _ = ReleaseDC(None, screen_dc);
            return Err("CreateCompatibleBitmap failed".into());
        }

        let old = SelectObject(mem_dc, bmp);
        let blt_res = BitBlt(mem_dc, 0, 0, mon.width, mon.height, screen_dc, mon.left, mon.top, SRCCOPY);

        let mut bmi = BITMAPINFO::default();
        bmi.bmiHeader = BITMAPINFOHEADER {
            biSize: std::mem::size_of::<BITMAPINFOHEADER>() as u32,
            biWidth: mon.width,
            biHeight: -mon.height, // top-down DIB
            biPlanes: 1,
            biBitCount: 32,
            biCompression: BI_RGB.0,
            ..Default::default()
        };

        let dib_ok = if blt_res.is_ok() {
            GetDIBits(
                mem_dc,
                bmp,
                0,
                h,
                Some(bgra.as_mut_ptr() as *mut _),
                &mut bmi,
                DIB_RGB_COLORS,
            ) > 0
        } else {
            false
        };

        let _ = SelectObject(mem_dc, old);
        let _ = DeleteObject(bmp);
        let _ = DeleteDC(mem_dc);
        let _ = ReleaseDC(None, screen_dc);

        if !dib_ok {
            return Err("BitBlt/GetDIBits failed (locked desktop?)".into());
        }
    }

    // Convert BGRA -> RGB
    let mut rgb = Vec::with_capacity((w * h * 3) as usize);
    for px in bgra.chunks_exact(4) {
        rgb.push(px[2]);
        rgb.push(px[1]);
        rgb.push(px[0]);
    }

    let img = RgbImage::from_raw(w, h, rgb).ok_or("RgbImage build failed")?;
    let final_img = if max_width > 0 && w > max_width {
        let new_h = ((h as f64) * (max_width as f64 / w as f64)).round().max(1.0) as u32;
        image::imageops::resize(&img, max_width, new_h, FilterType::Triangle)
    } else {
        img
    };

    let fw = final_img.width().min(u16::MAX as u32) as u16;
    let fh = final_img.height().min(u16::MAX as u32) as u16;

    let mut packet = Vec::with_capacity(12 + 64 * 1024);
    packet.extend_from_slice(b"NX");
    packet.extend_from_slice(&frame_id.to_be_bytes());
    packet.extend_from_slice(&fw.to_be_bytes());
    packet.extend_from_slice(&fh.to_be_bytes());
    packet.extend_from_slice(&0u16.to_be_bytes());

    let mut jpeg_buf = Cursor::new(Vec::with_capacity(64 * 1024));
    let mut enc = JpegEncoder::new_with_quality(&mut jpeg_buf, quality.clamp(25, 92));
    enc.encode_image(&final_img).map_err(|e| e.to_string())?;
    packet.extend_from_slice(&jpeg_buf.into_inner());

    Ok(packet)
}
