use async_trait::async_trait;
use sha2::{Digest, Sha256};

use crate::application::ports::EmbeddingProvider;
use crate::domain::repositories::DomainError;
use crate::infrastructure::sqlite_repo::EMBEDDING_DIM;

pub struct DeterministicOrRigEmbedder;

impl DeterministicOrRigEmbedder {
    pub fn new() -> Self {
        Self
    }
}

#[async_trait]
impl EmbeddingProvider for DeterministicOrRigEmbedder {
    fn dimension(&self) -> usize {
        EMBEDDING_DIM
    }

    async fn embed_text(&self, text: &str) -> Result<Vec<f32>, DomainError> {
        let mut out = vec![0.0_f32; EMBEDDING_DIM];
        for tok in text
            .to_lowercase()
            .split(|c: char| !c.is_alphanumeric() && c != '_')
            .filter(|s| !s.is_empty())
        {
            let digest = Sha256::digest(tok.as_bytes());
            for i in 0..EMBEDDING_DIM {
                let b = digest[i % digest.len()] as f32;
                out[i] += (b - 128.0) / 128.0;
            }
        }
        let norm = out.iter().map(|v| v * v).sum::<f32>().sqrt().max(1e-6);
        for v in &mut out {
            *v /= norm;
        }
        Ok(out)
    }
}
