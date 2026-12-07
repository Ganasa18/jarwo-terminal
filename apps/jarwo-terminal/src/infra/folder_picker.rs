//! The Windows folder dialog (IFileOpenDialog with FOS_PICKFOLDERS). Only the
//! owner's choice comes back; callers still check it like a typed path.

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

#[cfg(target_os = "linux")]
pub fn pick_titled(_owner: isize, _title: &str) -> Result<Option<String>, String> {
    crate::infra::platform::pick_folder()
}

#[cfg(not(any(windows, target_os = "linux")))]
pub fn pick_titled(_owner: isize, _title: &str) -> Result<Option<String>, String> {
    Err("hanya di Windows".to_owned())
}
