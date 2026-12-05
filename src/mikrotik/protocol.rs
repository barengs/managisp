use std::collections::HashMap;
use std::io;
use tokio::io::{AsyncRead, AsyncReadExt};

/// Encodes a RouterOS API word length into 1..5 bytes according to the MikroTik spec.
pub fn encode_length(len: usize) -> Vec<u8> {
    if len < 0x80 {
        vec![len as u8]
    } else if len < 0x4000 {
        let v = (len as u16) | 0x8000;
        vec![(v >> 8) as u8, (v & 0xFF) as u8]
    } else if len < 0x20_0000 {
        let v = (len as u32) | 0x00C0_0000;
        vec![((v >> 16) & 0xFF) as u8, ((v >> 8) & 0xFF) as u8, (v & 0xFF) as u8]
    } else if len < 0x1000_0000 {
        let v = (len as u32) | 0xE000_0000;
        vec![
            ((v >> 24) & 0xFF) as u8,
            ((v >> 16) & 0xFF) as u8,
            ((v >> 8) & 0xFF) as u8,
            (v & 0xFF) as u8,
        ]
    } else {
        let v = len as u32;
        vec![
            0xF0,
            ((v >> 24) & 0xFF) as u8,
            ((v >> 16) & 0xFF) as u8,
            ((v >> 8) & 0xFF) as u8,
            (v & 0xFF) as u8,
        ]
    }
}

/// Decodes a 1..5 byte RouterOS API word length from an async stream.
pub async fn read_length<R: AsyncRead + Unpin>(reader: &mut R) -> io::Result<usize> {
    let first = reader.read_u8().await?;
    if (first & 0x80) == 0 {
        return Ok(first as usize);
    }
    if (first & 0xC0) == 0x80 {
        let b2 = reader.read_u8().await? as usize;
        return Ok((((first & 0x3F) as usize) << 8) + b2);
    }
    if (first & 0xE0) == 0xC0 {
        let b2 = reader.read_u8().await? as usize;
        let b3 = reader.read_u8().await? as usize;
        return Ok((((first & 0x1F) as usize) << 16) + (b2 << 8) + b3);
    }
    if (first & 0xF0) == 0xE0 {
        let b2 = reader.read_u8().await? as usize;
        let b3 = reader.read_u8().await? as usize;
        let b4 = reader.read_u8().await? as usize;
        return Ok((((first & 0x0F) as usize) << 24) + (b2 << 16) + (b3 << 8) + b4);
    }
    let b2 = reader.read_u8().await? as usize;
    let b3 = reader.read_u8().await? as usize;
    let b4 = reader.read_u8().await? as usize;
    let b5 = reader.read_u8().await? as usize;
    Ok((b2 << 24) + (b3 << 16) + (b4 << 8) + b5)
}

#[derive(Debug, Clone, Default)]
pub struct ParsedReply {
    pub rows: Vec<HashMap<String, String>>,
    pub traps: Vec<HashMap<String, String>>,
    pub fatals: Vec<String>,
    pub ret: Option<String>,
}

/// Parses raw words belonging to a RouterOS API response sequence up to `!done`.
pub fn parse_reply(sentences: &[Vec<String>]) -> ParsedReply {
    let mut parsed = ParsedReply::default();

    for sentence in sentences {
        let Some(tag) = sentence.first() else {
            continue;
        };
        let mut attrs = HashMap::new();
        for word in sentence.iter().skip(1) {
            if let Some(rest) = word.strip_prefix('=') {
                if let Some((k, v)) = rest.split_once('=') {
                    attrs.insert(k.to_string(), v.to_string());
                } else {
                    attrs.insert(rest.to_string(), String::new());
                }
            }
        }
        match tag.as_str() {
            "!re" => parsed.rows.push(attrs),
            "!trap" => parsed.traps.push(attrs),
            "!fatal" => {
                if let Some(msg) = sentence.get(1) {
                    parsed.fatals.push(msg.clone());
                }
            }
            "!done" => {
                if let Some(ret) = attrs.remove("ret") {
                    parsed.ret = Some(ret);
                }
            }
            _ => {}
        }
    }

    parsed
}

#[cfg(test)]
mod tests {
    use super::*;
    use tokio::io::BufReader;

    #[tokio::test]
    async fn encode_and_decode_lengths() {
        for len in [0usize, 1, 127, 128, 16383, 16384, 2_097_151, 2_097_152] {
            let encoded = encode_length(len);
            let mut reader = BufReader::new(encoded.as_slice());
            let decoded = read_length(&mut reader).await.unwrap();
            assert_eq!(decoded, len);
        }
    }

    #[test]
    fn parse_sentences_handles_re_trap_done() {
        let sentences = vec![
            vec!["!re".into(), "=.id=*1".into(), "=name=voucher1".into()],
            vec!["!done".into(), "=ret=42".into()],
        ];
        let parsed = parse_reply(&sentences);
        assert_eq!(parsed.rows.len(), 1);
        assert_eq!(parsed.rows[0].get("name").unwrap(), "voucher1");
        assert_eq!(parsed.ret.as_deref(), Some("42"));
    }
}
