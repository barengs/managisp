use aes_gcm::{
    aead::{Aead, KeyInit},
    Aes256Gcm, Nonce,
};
use base64::{engine::general_purpose::STANDARD, Engine};
use rand::RngCore;
use sha2::{Digest, Sha256};

fn derive_key() -> [u8; 32] {
    let raw = std::env::var("MANAGISP_MASTER_KEY")
        .unwrap_or_else(|_| "managisp-local-dev-master-key-set-env-in-production".to_string());
    let mut hasher = Sha256::new();
    hasher.update(raw.as_bytes());
    hasher.finalize().into()
}

/// Encrypts sensitive router API passwords with AES-256-GCM (12-byte random nonce prepended).
pub fn encrypt_secret(plaintext: &str) -> Result<String, String> {
    let key = derive_key();
    let cipher = Aes256Gcm::new_from_slice(&key).map_err(|e| e.to_string())?;
    let mut nonce_bytes = [0u8; 12];
    rand::rng().fill_bytes(&mut nonce_bytes);
    let nonce = Nonce::from_slice(&nonce_bytes);
    let ciphertext = cipher
        .encrypt(nonce, plaintext.as_bytes())
        .map_err(|e| e.to_string())?;

    let mut out = Vec::with_capacity(12 + ciphertext.len());
    out.extend_from_slice(&nonce_bytes);
    out.extend_from_slice(&ciphertext);
    Ok(STANDARD.encode(out))
}

/// Decrypts an AES-256-GCM base64 payload created by [`encrypt_secret`].
pub fn decrypt_secret(encoded: &str) -> Result<String, String> {
    if encoded.is_empty() {
        return Ok(String::new());
    }
    let data = STANDARD.decode(encoded).map_err(|e| e.to_string())?;
    if data.len() < 13 {
        return Err("invalid encrypted payload".to_string());
    }
    let (nonce_bytes, ciphertext) = data.split_at(12);
    let key = derive_key();
    let cipher = Aes256Gcm::new_from_slice(&key).map_err(|e| e.to_string())?;
    let nonce = Nonce::from_slice(nonce_bytes);
    let plaintext = cipher
        .decrypt(nonce, ciphertext)
        .map_err(|e| e.to_string())?;
    String::from_utf8(plaintext).map_err(|e| e.to_string())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn roundtrip_aes_gcm() {
        let secret = "Mikrotik$Secret#2026";
        let enc1 = encrypt_secret(secret).unwrap();
        let enc2 = encrypt_secret(secret).unwrap();
        assert_ne!(enc1, enc2, "random nonce must produce unique ciphertexts");
        assert_eq!(decrypt_secret(&enc1).unwrap(), secret);
        assert_eq!(decrypt_secret(&enc2).unwrap(), secret);
    }
}
