use axum::{
    extract::{Path, State},
    response::{
        sse::{Event, KeepAlive, Sse},
        Response,
    },
    routing::get,
    Router,
};
use chrono::Utc;
use futures_util::{stream, StreamExt};
use std::{convert::Infallible, sync::Arc};
use tokio_stream::wrappers::BroadcastStream;

use crate::application::{ports::ThreadStreamBus, use_cases::SdlcOrchestrationUseCases};
use crate::controllers::errors::map_domain_error;
use crate::domain::{
    entities::{SseEventType, SseThreadEvent},
    repositories::DomainError,
};

#[derive(Clone)]
pub struct StreamState {
    pub uc: Arc<SdlcOrchestrationUseCases>,
    pub bus: Arc<dyn ThreadStreamBus>,
}

#[utoipa::path(
    get,
    path = "/api/v1/threads/{id}/stream",
    params(("id" = String, Path, description = "Thread ID")),
    responses(
        (status = 200, description = "SSE real-time stream (text/event-stream)", body = SseThreadEvent),
        (status = 404, description = "Thread not found")
    )
)]
pub async fn stream_thread(
    Path(id): Path<String>,
    State(st): State<StreamState>,
) -> Result<Sse<impl futures_util::Stream<Item = Result<Event, Infallible>>>, Response> {
    let thread = st
        .uc
        .get_thread(&id)
        .await
        .map_err(map_domain_error)?
        .ok_or_else(|| map_domain_error(DomainError::NotFound(format!("Thread {id} not found"))))?;

    let snapshot = SseThreadEvent {
        event_type: SseEventType::Snapshot,
        thread_id: thread.id.clone(),
        node_id: thread.current_node_id.clone(),
        phase: "SYNC".into(),
        status: thread.status.clone(),
        delta: format!(
            "Synced thread checkpoint ({:?}) at node {}",
            thread.status, thread.current_node_id
        ),
        ontology_version: thread.ontology_version.clone(),
        timestamp: Utc::now().to_rfc3339(),
    };

    let mut initial_events = vec![snapshot];
    initial_events.extend(st.bus.history(&id));

    let replay_stream = stream::iter(initial_events.into_iter().map(|evt| {
        let name = evt.event_type.as_str();
        let payload = serde_json::to_string(&evt).unwrap_or_default();
        Ok::<Event, Infallible>(Event::default().event(name).data(payload))
    }));

    let rx = st.bus.subscribe();
    let thread_filter = id.clone();
    let live_stream = BroadcastStream::new(rx).filter_map(move |msg| {
        let thread_filter = thread_filter.clone();
        async move {
            match msg {
                Ok(evt) if evt.thread_id == thread_filter => {
                    let name = evt.event_type.as_str();
                    let payload = serde_json::to_string(&evt).unwrap_or_default();
                    Some(Ok::<Event, Infallible>(Event::default().event(name).data(payload)))
                }
                _ => None,
            }
        }
    });

    Ok(Sse::new(replay_stream.chain(live_stream)).keep_alive(KeepAlive::default()))
}

pub fn routes(uc: Arc<SdlcOrchestrationUseCases>, bus: Arc<dyn ThreadStreamBus>) -> Router {
    Router::new()
        .route("/api/v1/threads/{id}/stream", get(stream_thread))
        .with_state(StreamState { uc, bus })
}
