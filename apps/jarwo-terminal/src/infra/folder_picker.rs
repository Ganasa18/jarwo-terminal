//! The Windows folder dialog (IFileOpenDialog with FOS_PICKFOLDERS), and the
//! file dialog that hands local files to an agent (paths only, nothing is
//! copied). Only the owner's choice comes back; callers still check it like a
//! typed path.

/// `Ok(None)` = cancelled. Runs the dialog on the calling thread (its own
/// COM apartment), modal to `owner`.
pub fn pick(owner: isize) -> Result<Option<String>, String> {
    pick_titled(owner, "Pilih folder project")
}

#[cfg(windows)]
pub fn pick_titled(owner: isize, title: &str) -> Result<Option<String>, String> {
    use windows::Win32::Foundation::HWND;
    use windows::Win32::System::Com::{CoCreateInstance, CoInitializeEx, CoTaskMemFree, CoUninitialize, CLSCTX_INPROC_SERVER, COINIT_APARTMENTTHREADED};
    use windows::Win32::UI::Shell::{FileOpenDialog, IFileOpenDialog, FOS_FORCEFILESYSTEM, FOS_PICKFOLDERS, SIGDN_FILESYSPATH};
    /// HRESULT_FROM_WIN32(ERROR_CANCELLED): the owner closed the dialog.
    const CANCELLED: u32 = 0x8007_04C7;
    unsafe {
        let init = CoInitializeEx(None, COINIT_APARTMENTTHREADED);
        let result = (|| -> windows::core::Result<Option<String>> {
            let dialog: IFileOpenDialog = CoCreateInstance(&FileOpenDialog, None, CLSCTX_INPROC_SERVER)?;
            let options = dialog.GetOptions()?;
            dialog.SetOptions(options | FOS_PICKFOLDERS | FOS_FORCEFILESYSTEM)?;
            dialog.SetTitle(&windows::core::HSTRING::from(title))?;
            if let Err(e) = dialog.Show(Some(HWND(owner as _))) {
                return if e.code().0 as u32 == CANCELLED { Ok(None) } else { Err(e) };
            }
            let item = dialog.GetResult()?;
            let name = item.GetDisplayName(SIGDN_FILESYSPATH)?;
            let path = name.to_string().unwrap_or_default();
            CoTaskMemFree(Some(name.0 as _));
            Ok(Some(path))
        })();
        if init.is_ok() {
            CoUninitialize();
        }
        result.map_err(|e| format!("dialog folder gagal: {}", e.message()))
    }
}

/// Files to hand to an agent; empty = cancelled. Starts in `start` when given.
#[cfg(windows)]
pub fn pick_files(owner: isize, title: &str, start: &str) -> Result<Vec<String>, String> {
    use windows::core::{w, HSTRING};
    use windows::Win32::Foundation::HWND;
    use windows::Win32::System::Com::{CoCreateInstance, CoInitializeEx, CoTaskMemFree, CoUninitialize, CLSCTX_INPROC_SERVER, COINIT_APARTMENTTHREADED};
    use windows::Win32::UI::Shell::Common::COMDLG_FILTERSPEC;
    use windows::Win32::UI::Shell::{FileOpenDialog, IFileOpenDialog, IShellItem, SHCreateItemFromParsingName, FOS_ALLOWMULTISELECT, FOS_FILEMUSTEXIST, FOS_FORCEFILESYSTEM, SIGDN_FILESYSPATH};
    const CANCELLED: u32 = 0x8007_04C7;
    unsafe {
        let init = CoInitializeEx(None, COINIT_APARTMENTTHREADED);
        let result = (|| -> windows::core::Result<Vec<String>> {
            let dialog: IFileOpenDialog = CoCreateInstance(&FileOpenDialog, None, CLSCTX_INPROC_SERVER)?;
            let options = dialog.GetOptions()?;
            dialog.SetOptions(options | FOS_ALLOWMULTISELECT | FOS_FILEMUSTEXIST | FOS_FORCEFILESYSTEM)?;
            dialog.SetTitle(&HSTRING::from(title))?;
            let types = [
                COMDLG_FILTERSPEC { pszName: w!("Semua file"), pszSpec: w!("*.*") },
                COMDLG_FILTERSPEC { pszName: w!("Gambar"), pszSpec: w!("*.png;*.jpg;*.jpeg;*.gif;*.webp;*.bmp") },
            ];
            dialog.SetFileTypes(&types)?;
            if !start.is_empty() {
                if let Ok(folder) = SHCreateItemFromParsingName::<_, _, IShellItem>(&HSTRING::from(start), None) {
                    let _ = dialog.SetFolder(&folder);
                }
            }
            if let Err(e) = dialog.Show(Some(HWND(owner as _))) {
                return if e.code().0 as u32 == CANCELLED { Ok(Vec::new()) } else { Err(e) };
            }
            let items = dialog.GetResults()?;
            let mut paths = Vec::new();
            for i in 0..items.GetCount()? {
                let name = items.GetItemAt(i)?.GetDisplayName(SIGDN_FILESYSPATH)?;
                paths.push(name.to_string().unwrap_or_default());
                CoTaskMemFree(Some(name.0 as _));
            }
            Ok(paths)
        })();
        if init.is_ok() {
            CoUninitialize();
        }
        result.map_err(|e| format!("dialog file gagal: {}", e.message()))
    }
}

#[cfg(target_os = "linux")]
pub fn pick_files(_owner: isize, title: &str, start: &str) -> Result<Vec<String>, String> {
    let mut args = vec!["--file-selection".to_string(), "--multiple".into(), "--separator=\n".into(), format!("--title={title}")];
    if !start.is_empty() {
        args.push(format!("--filename={start}/"));
    }
    let output = std::process::Command::new("zenity").args(&args).output().map_err(|_| "Dialog file memerlukan zenity".to_owned())?;
    if output.status.code() == Some(1) {
        return Ok(Vec::new());
    }
    if !output.status.success() {
        return Err("dialog file tidak bisa dibuka".into());
    }
    Ok(String::from_utf8_lossy(&output.stdout).lines().filter(|l| !l.is_empty()).map(str::to_string).collect())
}

#[cfg(not(any(windows, target_os = "linux")))]
pub fn pick_files(_owner: isize, _title: &str, _start: &str) -> Result<Vec<String>, String> {
    Err("hanya di Windows".to_owned())
}

#[cfg(target_os = "linux")]
pub fn pick_titled(_owner: isize, _title: &str) -> Result<Option<String>, String> {
    crate::infra::platform::pick_folder()
}

#[cfg(not(any(windows, target_os = "linux")))]
pub fn pick_titled(_owner: isize, _title: &str) -> Result<Option<String>, String> {
    Err("hanya di Windows".to_owned())
}
