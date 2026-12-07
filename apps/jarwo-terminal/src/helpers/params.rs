//! Reading a call's JSON parameters: one key at a time, with the key's name
//! in the error ("id: invalid type …") so the window can show what was wrong.

use serde::{Deserialize, Serialize};
use serde_json::Value;

/// `params[key]` as `T`; a missing key reads as `null` (so `Option<T>` is optional).
/// `&str` borrows from `params` without copying.
pub fn arg<'a, T: Deserialize<'a>>(params: &'a Value, key: &str) -> Result<T, String> {
    T::deserialize(params.get(key).unwrap_or(&Value::Null)).map_err(|e| format!("{key}: {e}"))
}

/// The terminal size a call asks for (`cols`, `rows`), 120×30 when not given.
pub fn size(params: &Value) -> (u16, u16) {
    (arg::<u16>(params, "cols").unwrap_or(120), arg::<u16>(params, "rows").unwrap_or(30))
}

pub fn to_value<T: Serialize>(v: T) -> Result<Value, String> {
    serde_json::to_value(v).map_err(|e| e.to_string())
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn input_arguments_can_borrow_the_original_json_storage() {
        let params = json!({ "id": "session", "data": "x".repeat(1024 * 1024), "cols": 120 });
        let data: &str = arg(&params, "data").unwrap();
        assert_eq!(data.as_ptr(), params["data"].as_str().unwrap().as_ptr());
        assert_eq!(arg::<&str>(&params, "id").unwrap(), "session");
        assert_eq!(arg::<u16>(&params, "cols").unwrap(), 120);
        assert_eq!(arg::<String>(&params, "id").unwrap(), "session");
    }

    #[test]
    fn argument_errors_and_optional_defaults_stay_compatible() {
        let params = json!({ "data": false });
        assert_eq!(arg::<Option<bool>>(&params, "active").unwrap(), None);
        assert!(arg::<&str>(&params, "id").unwrap_err().starts_with("id:"));
        assert!(arg::<&str>(&params, "data").unwrap_err().starts_with("data:"));
    }
}
