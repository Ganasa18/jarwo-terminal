//! QA: Docker's state, the VMs that run, the playground, the recordings.

use serde_json::{json, Value};

use super::{root, Routed};
use crate::domains::{pipeline, qa};
use crate::helpers::params::arg;

pub fn route(method: &str, p: &Value) -> Routed {
    Some(match method {
        "qa_status" => root(p).map(|root| {
            let s = pipeline::orchestration(&root);
            let vms: Vec<Value> = qa::list().into_iter().map(|mut v| {
                let name = v["name"].as_str().unwrap_or_default().to_string();
                v["view"] = json!(qa::live_url(&name, false));
                v
            }).collect();
            json!({
                "vm": qa::status(),
                "vms": vms,
                "playground": qa::playground_state(&root),
                "recordings": qa::recordings(&root, s.qa.keep_days),
                "qa": s.qa,
            })
        }),
        "qa_playground_start" => root(p).and_then(|root| {
            let q = pipeline::orchestration(&root).qa;
            qa::playground_start(&root, &qa::VmSpec { ram_gb: q.ram_gb, cpus: q.cpus, disk_gb: q.disk_gb, screen: q.screen, url: q.app_url })
        }),
        "qa_playground_stop" => root(p).and_then(|root| qa::playground_stop(&root)),
        "qa_playground_ask" => root(p).and_then(|root| {
            let s = pipeline::orchestration(&root);
            let picked = arg::<String>(p, "agent").unwrap_or_default();
            let agent = [picked.as_str(), s.qa.agent.as_str(), s.reviewer.as_str(), s.executor.as_str(), s.generator.as_str()]
                .into_iter().map(str::trim).find(|a| !a.is_empty()).unwrap_or_default().to_string();
            qa::playground_ask(&root, &agent, &arg::<String>(p, "text")?, &s.qa.app_url)
        }),
        "qa_vm_stop" => arg::<String>(p, "name").map(|name| json!({ "stopped": qa::stop(&name, None) })),
        "qa_live" => arg::<String>(p, "name").map(|name| json!({ "url": qa::live_url(&name, arg::<bool>(p, "control").unwrap_or(false)) })),
        "qa_recording_open" => root(p).and_then(|root| qa::open_recording(&root, &arg::<String>(p, "file")?).map(|_| json!({}))),
        _ => return None,
    })
}
