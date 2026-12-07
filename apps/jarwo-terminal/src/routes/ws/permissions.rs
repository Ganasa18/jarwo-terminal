//! Permission cards on the phone: the list, "I have it" and the answer.

use serde_json::{json, Value};

use super::Request;
use crate::domains::remote::permissions;

pub fn route(kind: &str, req: &Request) -> Option<Vec<Value>> {
    let permission = req.body["permission_id"].as_str().unwrap_or_default();
    Some(match kind {
        "permissions" => vec![json!({"type":"permissions", "request_id":req.request_id, "permissions":permissions::snapshot()})],
        "permission_ack" => {
            permissions::acknowledge(&req.id, permission);
            Vec::new()
        }
        "permission_answer" => {
            let accepted = permissions::answer(&req.id, permission, req.body["decision"].as_str().unwrap_or_default());
            vec![json!({"type":"permission_answer", "request_id":req.request_id, "id":req.id, "permission_id":permission, "accepted":accepted})]
        }
        _ => return None,
    })
}
