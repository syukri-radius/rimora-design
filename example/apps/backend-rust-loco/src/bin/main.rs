use loco_rs::cli;
use rimora_rust_loco::app::{App, EmptyMigrator};

#[tokio::main]
async fn main() -> loco_rs::Result<()> {
    cli::main::<App, EmptyMigrator>().await
}
