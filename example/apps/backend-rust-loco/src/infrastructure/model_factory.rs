use rig_core::client::ProviderClient;
use rig_core::providers::openai;

use crate::domain::entities::NodeKind;

const DEFAULT_OPENCODE_BASE_URL: &str = "https://opencode.ai/zen/go/v1";

#[derive(Debug, Clone)]
pub struct ModelConfig {
    pub provider: &'static str,
    pub api_key: Option<String>,
    pub base_url: Option<String>,
    pub model: String,
}

/// Resolve API credentials and per-node-kind model for OpenCode Go AI API
/// (OpenAI-compatible endpoint) with fallback to standard OpenAI env vars.
pub fn resolve_model_config(node_kind: &NodeKind) -> ModelConfig {
    let opencode_key = std::env::var("OPENCODE_API_KEY").ok().filter(|s| !s.is_empty());
    let openai_key = std::env::var("OPENAI_API_KEY").ok().filter(|s| !s.is_empty());
    let is_opencode = opencode_key.is_some();
    let api_key = opencode_key.or(openai_key);

    if api_key.is_none() {
        return ModelConfig {
            provider: "offline",
            api_key: None,
            base_url: None,
            model: "offline-deterministic".to_string(),
        };
    }

    let base_url = std::env::var("OPENCODE_BASE_URL")
        .ok()
        .filter(|s| !s.is_empty())
        .or_else(|| std::env::var("OPENAI_BASE_URL").ok().filter(|s| !s.is_empty()))
        .or_else(|| is_opencode.then(|| DEFAULT_OPENCODE_BASE_URL.to_string()));

    let fallback_model = std::env::var("RIMORA_MODEL_DEFAULT")
        .ok()
        .filter(|s| !s.is_empty())
        .or_else(|| std::env::var("OPENCODE_MODEL").ok().filter(|s| !s.is_empty()))
        .unwrap_or_else(|| {
            if is_opencode {
                "glm-5".to_string()
            } else {
                "gpt-4o-mini".to_string()
            }
        });

    let kind_env = match node_kind {
        NodeKind::Intake => "RIMORA_MODEL_INTAKE",
        NodeKind::DesignTdd => "RIMORA_MODEL_DESIGN",
        NodeKind::HitlGate => "RIMORA_MODEL_DEFAULT",
        NodeKind::TddCoder => "RIMORA_MODEL_CODER",
        NodeKind::QaVerify => "RIMORA_MODEL_QA",
    };

    let model = std::env::var(kind_env)
        .ok()
        .filter(|s| !s.is_empty())
        .unwrap_or(fallback_model);

    ModelConfig {
        provider: if is_opencode { "opencode-go" } else { "openai" },
        api_key,
        base_url,
        model,
    }
}

pub fn build_openai_compat_client(cfg: &ModelConfig) -> Option<openai::Client> {
    let api_key = cfg.api_key.as_deref()?;
    match cfg.base_url.as_deref() {
        Some(url) => openai::Client::builder()
            .api_key(api_key)
            .base_url(url)
            .build()
            .ok(),
        None => Some(openai::Client::from_env()),
    }
}
