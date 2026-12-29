use async_trait::async_trait;
use axum::{middleware, Router as AxumRouter};
use loco_rs::{
    app::{AppContext, Hooks},
    bgworker::Queue,
    boot::{create_app, BootResult, StartMode},
    controller::AppRoutes,
    environment::Environment,
    task::Tasks,
    Result,
};
use sea_orm_migration::{MigrationTrait, MigratorTrait};
use std::path::Path;
use std::sync::Arc;

pub struct EmptyMigrator;

#[async_trait]
impl MigratorTrait for EmptyMigrator {
    fn migrations() -> Vec<Box<dyn MigrationTrait>> {
        vec![]
    }
}
use utoipa::OpenApi;
use utoipa_swagger_ui::SwaggerUi;

use crate::application::{ports::ThreadStreamBus, use_cases::SdlcOrchestrationUseCases};
use crate::controllers::{hardening, observability, openapi::ApiDoc, rag, stream, threads, workflows};
use crate::infrastructure::{
    embedder::DeterministicOrRigEmbedder,
    ontology_middleware::ontology_slice_guard,
    rig_engine::RigSdlcEngine,
    sqlite_repo::SqliteStore,
    stream_bus::BroadcastThreadStreamBus,
};

pub struct App;

#[async_trait]
impl Hooks for App {
    fn app_name() -> &'static str {
        "rimora-rust-loco"
    }

    async fn boot(mode: StartMode, environment: &Environment, config: loco_rs::config::Config) -> Result<BootResult> {
        create_app::<Self, EmptyMigrator>(mode, environment, config).await
    }

    fn routes(_ctx: &AppContext) -> AppRoutes {
        AppRoutes::with_default_routes()
    }

    async fn after_routes(router: AxumRouter, ctx: &AppContext) -> Result<AxumRouter> {
        let store = Arc::new(
            SqliteStore::init(&ctx.config.database.uri)
                .expect("Failed to initialize SQLite + sqlite-vec store"),
        );
        let embedder = Arc::new(DeterministicOrRigEmbedder::new());
        let stream_bus: Arc<dyn ThreadStreamBus> = Arc::new(BroadcastThreadStreamBus::new());
        let engine = Arc::new(RigSdlcEngine::new(
            store.clone(),
            embedder.clone(),
            stream_bus.clone(),
        ));

        let use_cases = Arc::new(SdlcOrchestrationUseCases::new(
            store.clone(),
            store.clone(),
            store,
            embedder,
            engine,
        ));

        let api_routes = AxumRouter::new()
            .merge(workflows::routes(use_cases.clone()))
            .merge(threads::routes(use_cases.clone()))
            .merge(stream::routes(use_cases.clone(), stream_bus))
            .merge(rag::routes(use_cases))
            .merge(observability::routes())
            .merge(hardening::routes())
            .layer(middleware::from_fn(ontology_slice_guard));

        let docs_routes = SwaggerUi::new("/docs").url("/openapi.json", ApiDoc::openapi());

        Ok(router.merge(api_routes).merge(docs_routes))
    }

    fn register_tasks(_tasks: &mut Tasks) {}
    async fn connect_workers(_ctx: &AppContext, _queue: &Queue) -> Result<()> {
        Ok(())
    }
    async fn truncate(_ctx: &AppContext) -> Result<()> {
        Ok(())
    }
    async fn seed(_ctx: &AppContext, _path: &Path) -> Result<()> {
        Ok(())
    }
}
