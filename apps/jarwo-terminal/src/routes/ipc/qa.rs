//! QA: Docker's state, the VMs that run, the playground (its size, the
//! element picked, the steps recorded, the examples, an agent exploring from
//! them), the QA sessions and the recordings.

use serde_json::{json, Value};

use super::{root, Routed};
use crate::domains::{pipeline, qa};
use crate::helpers::params::arg;

/// The agent asked for, else QA's tester, the reviewer, the executor, the generator.
fn agent_for(p: &Value, s: &pipeline::Orchestration) -> String {
    let picked = arg::<String>(p, "agent").unwrap_or_default();
    let agent = [picked.as_str(), s.qa.agent.as_str(), s.reviewer.as_str(), s.executor.as_str(), s.generator.as_str()]
        .into_iter().map(str::trim).find(|a| !a.is_empty()).unwrap_or_default().to_string();
    agent
}

pub fn route(method: &str, p: &Value) -> Routed {
    Some(match method {
        "qa_status" => root(p).map(|root| {
            let s = pipeline::orchestration(&root);
            let vms: Vec<Value> = qa::list().into_iter().map(|mut v| {
                let name = v["name"].as_str().unwrap_or_default().to_string();
                v["view"] = json!(qa::live_url(&name, false));
                v["stage"] = json!(qa::stage(&name));
                v
            }).collect();
            let playground = qa::playground_state(&root);
            // The Pipeline's testers that hold a VM now (the playground's agents are in `log`).
            let testers: Vec<Value> = qa::bound().into_iter()
                .filter(|(_, vm)| playground["name"] != vm.as_str())
                .map(|(session, vm)| json!({ "session": session, "vm": vm }))
                .collect();
            json!({
                "vm": qa::status(),
                "vms": vms,
                "playground": playground,
                "recordings": qa::recordings(&root, s.qa.keep_days),
                "qa": s.qa,
                "log": qa::playground_sessions(&root),
                "testers": testers,
                "examples": qa::examples(&root),
            })
        }),
        "qa_playground_start" => root(p).and_then(|root| {
            let q = pipeline::orchestration(&root).qa;
            qa::playground_start(&root, &qa::VmSpec { ram_gb: q.ram_gb, cpus: q.cpus, disk_gb: q.disk_gb, screen: q.screen, url: q.app_url })
        }),
        "qa_playground_stop" => root(p).and_then(|root| qa::playground_stop(&root)),
        "qa_playground_ask" => root(p).and_then(|root| {
            let s = pipeline::orchestration(&root);
            qa::playground_ask(&root, &agent_for(p, &s), &arg::<String>(p, "text")?, &s.qa.app_url)
        }),
        "qa_playground_explore" => root(p).and_then(|root| {
            let s = pipeline::orchestration(&root);
            let ids: Vec<String> = arg(p, "ids")?;
            qa::playground_explore(&root, &agent_for(p, &s), &ids, arg::<u32>(p, "tries").unwrap_or(5), &s.qa.app_url)
        }),
        // The VM's size, from the playground's own card (the same settings as Orkestrasi › QA).
        "qa_size_save" => root(p).and_then(|root| {
            let mut s = pipeline::orchestration(&root);
            if let Ok(n) = arg::<u32>(p, "ram_gb") { s.qa.ram_gb = n; }
            if let Ok(n) = arg::<u32>(p, "cpus") { s.qa.cpus = n; }
            if let Ok(n) = arg::<u32>(p, "disk_gb") { s.qa.disk_gb = n; }
            if let Ok(v) = arg::<String>(p, "screen") { s.qa.screen = v; }
            if let Ok(v) = arg::<String>(p, "app_url") { s.qa.app_url = v; }
            pipeline::orchestration_save(&root, s).map(|_| json!(pipeline::orchestration(&root).qa))
        }),
        "qa_playground_pick" => root(p).and_then(|root| qa::playground_pick(&root, arg(p, "x")?, arg(p, "y")?)),
        "qa_record_start" => root(p).and_then(|root| qa::record_start(&root)),
        "qa_record_steps" => root(p).and_then(|root| qa::record_steps(&root)),
        "qa_record_stop" => root(p).and_then(|root| qa::record_stop(&root)),
        "qa_example_save" => root(p).and_then(|root| {
            let marks: Vec<qa::Mark> = arg(p, "marks").unwrap_or_default();
            qa::example_save(&root, &arg::<String>(p, "name")?, arg(p, "steps").unwrap_or_default(), marks).map(|e| json!(e))
        }),
        "qa_example_delete" => root(p).and_then(|root| qa::example_delete(&root, &arg::<String>(p, "id")?).map(|_| json!({}))),
        "qa_vm_stop" => arg::<String>(p, "name").map(|name| json!({ "stopped": qa::stop(&name, None) })),
        "qa_live" => arg::<String>(p, "name").map(|name| json!({ "url": qa::live_url(&name, arg::<bool>(p, "control").unwrap_or(false)) })),
        "qa_recording_open" => root(p).and_then(|root| qa::open_recording(&root, &arg::<String>(p, "file")?).map(|_| json!({}))),
        // Uji fitur: the tests agents ran on this PC, with their proof.
        "uji_list" => root(p).map(|root| json!(qa::feature::list(&root, pipeline::orchestration(&root).qa.keep_days))),
        "uji_file" => root(p).and_then(|root| qa::feature::file(&root, &arg::<String>(p, "id")?, &arg::<String>(p, "file")?, arg(p, "offset").unwrap_or(0))),
        "uji_stop" => root(p).and_then(|root| qa::feature::stop(&root, &arg::<String>(p, "id")?).map(|_| json!({}))),
        "uji_pause" => root(p).and_then(|root| qa::feature::pause(&root, &arg::<String>(p, "id")?, arg(p, "on")?).map(|_| json!({}))),
        "uji_again" => root(p).and_then(|root| qa::feature::again(&root, &arg::<String>(p, "id")?, Some(&arg::<String>(p, "command")?)).map(|id| json!({ "id": id }))),
        "uji_open" => root(p).and_then(|root| qa::feature::open(&root, &arg::<String>(p, "id")?, &arg::<String>(p, "what").unwrap_or_default()).map(|_| json!({}))),
        // One recording by its file name, or every one with file "".
        "qa_recording_delete" => root(p).and_then(|root| qa::delete_recordings(&root, &arg::<String>(p, "file").unwrap_or_default()).map(|n| json!({ "deleted": n }))),
        _ => return None,
    })
}
