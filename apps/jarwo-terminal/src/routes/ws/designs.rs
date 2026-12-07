//! The design reviews an agent sent from a session (tampilkan_desain), for the phone.

use serde_json::{json, Value};

use super::{blocking, Request};
use crate::domains::design::review;

pub async fn route(req: &Request) -> Option<Vec<Value>> {
    let (id, request_id) = (req.id.clone(), req.request_id.clone());
    Some(vec![blocking(&req.request_id, move || Ok(json!({ "type": "designs", "request_id": request_id, "items": review::list(&id) }))).await])
}
