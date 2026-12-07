mod queue;

use anyhow::{Context, Result, bail};
use chrono::{SecondsFormat, Utc};
use queue::{Pending, Queue};
use reqwest::Client;
use serde_json::{Value, json};
use std::{env, time::Duration};
use uuid::Uuid;

const DEVICE: &str = "gate-demo-01";

#[tokio::main]
async fn main() -> Result<()> {
    let args: Vec<_> = env::args().skip(1).collect();
    let path = env::var("GATE_DB").unwrap_or_else(|_| "queue.sqlite".into());
    let queue = Queue::open(&path)?;
    match args.iter().map(String::as_str).collect::<Vec<_>>().as_slice() {
        ["enqueue", direction, card] => enqueue(&queue, direction, card, false),
        ["enqueue", direction, card, "--drop-reply"] => enqueue(&queue, direction, card, true),
        ["pending"] => {
            println!("{}", queue.count()?);
            Ok(())
        }
        ["run"] | [] => run(queue).await,
        _ => bail!("gate-device run | pending | enqueue ENTRY|EXIT DEMO-CARD-001 [--drop-reply]"),
    }
}

fn enqueue(queue: &Queue, direction: &str, card: &str, drop_reply: bool) -> Result<()> {
    if !matches!(direction, "ENTRY" | "EXIT")
        || !card.strip_prefix("DEMO-CARD-").is_some_and(|n| n.len() == 3 && n.bytes().all(|b| b.is_ascii_digit()))
    {
        bail!("use ENTRY or EXIT and a synthetic card DEMO-CARD-000 through DEMO-CARD-999");
    }
    let id = Uuid::new_v4().to_string();
    let payload = json!({
        "event_id": id, "device_id": DEVICE, "direction": direction, "card_id": card,
        "occurred_at": Utc::now().to_rfc3339_opts(SecondsFormat::Millis, true)
    });
    queue.push(&id, &payload.to_string(), drop_reply)?;
    println!("{id}");
    Ok(())
}

async fn run(queue: Queue) -> Result<()> {
    let base = env::var("GATE_API").context("GATE_API is required")?;
    let traces = env::var("OTEL_TRACES_URL").ok();
    let http = Client::builder()
        .timeout(Duration::from_secs(3))
        .redirect(reqwest::redirect::Policy::none())
        .build()?;
    let heartbeat = format!("{base}/api/devices/{DEVICE}/heartbeat");
    let passages = format!("{base}/api/passages");
    let mut send_tick = tokio::time::interval(Duration::from_secs(1));
    let mut heartbeat_tick = tokio::time::interval(Duration::from_secs(5));
    send_tick.set_missed_tick_behavior(tokio::time::MissedTickBehavior::Delay);
    heartbeat_tick.set_missed_tick_behavior(tokio::time::MissedTickBehavior::Delay);
    let mut terminate = tokio::signal::unix::signal(tokio::signal::unix::SignalKind::terminate())?;
    loop {
        tokio::select! {
            _ = tokio::signal::ctrl_c() => return Ok(()),
            _ = terminate.recv() => return Ok(()),
            _ = heartbeat_tick.tick() => {
                let _ = http.post(&heartbeat).send().await;
            }
            _ = send_tick.tick() => {
                for event in queue.ready()? {
                    if !send(&http, &passages, traces.as_deref(), &queue, &event).await? {
                        break;
                    }
                }
            }
        }
    }
}

async fn send(http: &Client, url: &str, traces: Option<&str>, queue: &Queue, event: &Pending) -> Result<bool> {
    let trace_id = event.id.replace('-', "");
    let span_id = Uuid::new_v4().simple().to_string()[..16].to_owned();
    let start = unix_nanos();
    let mut request = http.post(url)
        .header("content-type", "application/json")
        .header("traceparent", format!("00-{trace_id}-{span_id}-01"))
        .body(event.payload.clone());
    if event.drop_reply {
        request = request.header("x-gate-demo-drop", "1");
    }

    let result = async {
        let response = request.send().await?;
        let status = response.status().as_u16();
        let body: Value = response.json().await?;
        let id_matches = body["eventId"].as_str() == Some(event.id.as_str());
        Ok::<_, reqwest::Error>(match (status, body["result"].as_str(), id_matches) {
            (201, Some("created"), true) => "created",
            (200, Some("duplicate"), true) => "duplicate",
            _ => "no_ack",
        })
    }.await.unwrap_or("transport_error");
    let end = unix_nanos();
    let acked = matches!(result, "created" | "duplicate");
    queue.settle(event, acked)?;
    let attempt = event.attempts + 1;
    eprintln!("{} event_id={} trace_id={trace_id} attempt={attempt} result={result}", Utc::now(), event.id);

    if let Some(endpoint) = traces {
        let span = json!({
            "traceId": trace_id, "spanId": span_id, "name": "passage.send", "kind": 3,
            "startTimeUnixNano": start, "endTimeUnixNano": end,
            "attributes": [
                {"key":"gate.event_id","value":{"stringValue":event.id}},
                {"key":"gate.attempt","value":{"intValue":attempt.to_string()}},
                {"key":"gate.result","value":{"stringValue":result}}
            ],
            "status": {"code": if acked { 1 } else { 2 }}
        });
        let payload = json!({"resourceSpans":[{
            "resource":{"attributes":[{"key":"service.name","value":{"stringValue":"gate-device"}}]},
            "scopeSpans":[{"scope":{"name":"gate-device"},"spans":[span]}]
        }]});
        match http.post(endpoint).timeout(Duration::from_secs(1)).json(&payload).send().await {
            Ok(response) if response.status().is_success() => {}
            _ => eprintln!("event_id={} trace export failed", event.id),
        }
    }
    Ok(acked)
}

fn unix_nanos() -> String {
    std::time::SystemTime::UNIX_EPOCH.elapsed().unwrap_or_default().as_nanos().to_string()
}
