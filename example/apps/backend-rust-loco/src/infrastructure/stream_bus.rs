use std::collections::HashMap;
use std::sync::Mutex;
use tokio::sync::broadcast;

use crate::application::ports::ThreadStreamBus;
use crate::domain::entities::SseThreadEvent;

pub struct BroadcastThreadStreamBus {
    sender: broadcast::Sender<SseThreadEvent>,
    history: Mutex<HashMap<String, Vec<SseThreadEvent>>>,
}

impl BroadcastThreadStreamBus {
    pub fn new() -> Self {
        let (sender, _) = broadcast::channel(512);
        Self {
            sender,
            history: Mutex::new(HashMap::new()),
        }
    }
}

impl ThreadStreamBus for BroadcastThreadStreamBus {
    fn publish(&self, event: SseThreadEvent) {
        if let Ok(mut guard) = self.history.lock() {
            let entry = guard.entry(event.thread_id.clone()).or_default();
            entry.push(event.clone());
            if entry.len() > 250 {
                entry.remove(0);
            }
        }
        let _ = self.sender.send(event);
    }

    fn history(&self, thread_id: &str) -> Vec<SseThreadEvent> {
        self.history
            .lock()
            .ok()
            .and_then(|g| g.get(thread_id).cloned())
            .unwrap_or_default()
    }

    fn subscribe(&self) -> broadcast::Receiver<SseThreadEvent> {
        self.sender.subscribe()
    }
}
