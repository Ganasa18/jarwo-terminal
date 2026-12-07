// Adapted from Coucou (github.com/Louis-CFM/coucou, windows/src-tauri/src/platform/windows.rs,
// commit 98a767c), Copyright (c) 2026 Louis Raillé, MIT License — see
// ../../../jarwo-terminal-hook/LICENSE-COUCOU. Changes for Jarwo Buddy: windows-sys
// instead of the windows crate, only what the agent hooks need.
// Jarwo Terminal keeps the SID only.

//! Win32 for the agent hooks: our SID, which the pipe name carries.

use windows_sys::Win32::Foundation::{CloseHandle, LocalFree, HANDLE};
use windows_sys::Win32::Security::Authorization::ConvertSidToStringSidW;
use windows_sys::Win32::Security::{GetTokenInformation, TokenUser, TOKEN_QUERY, TOKEN_USER};
use windows_sys::Win32::System::Threading::{GetCurrentProcess, OpenProcessToken};

/// The SID of the account this process runs as, as `S-1-5-21-…`. jarwo-terminal-hook
/// computes the same string for the pipe name.
pub fn current_user_sid() -> Option<String> {
    unsafe {
        let mut token: HANDLE = std::ptr::null_mut();
        if OpenProcessToken(GetCurrentProcess(), TOKEN_QUERY, &mut token) == 0 {
            return None;
        }
        let mut needed = 0u32;
        GetTokenInformation(token, TokenUser, std::ptr::null_mut(), 0, &mut needed);
        if needed == 0 {
            CloseHandle(token);
            return None;
        }
        let mut buf = vec![0u8; needed as usize];
        let ok = GetTokenInformation(token, TokenUser, buf.as_mut_ptr().cast(), needed, &mut needed) != 0;
        CloseHandle(token);
        if !ok {
            return None;
        }
        let user = &*(buf.as_ptr() as *const TOKEN_USER);
        let mut text: *mut u16 = std::ptr::null_mut();
        if ConvertSidToStringSidW(user.User.Sid, &mut text) == 0 || text.is_null() {
            return None;
        }
        let len = (0..).take_while(|i| *text.add(*i) != 0).count();
        let sid = String::from_utf16(std::slice::from_raw_parts(text, len)).ok();
        LocalFree(text.cast());
        sid
    }
}
