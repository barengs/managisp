use std::time::Duration;
use tokio::net::UdpSocket;

#[derive(Clone, Debug, PartialEq)]
pub enum SnmpValue {
    Integer(i64),
    OctetString(String),
    Bytes(Vec<u8>),
    Null,
    Oid(String),
    TimeTicks(u64),
    Counter(u64),
    Other(u8),
}

impl SnmpValue {
    pub fn as_text(&self) -> Option<String> {
        match self {
            Self::OctetString(s) => Some(s.clone()),
            Self::Oid(s) => Some(s.clone()),
            Self::Integer(n) => Some(n.to_string()),
            Self::Counter(n) => Some(n.to_string()),
            Self::TimeTicks(ticks) => {
                let secs = ticks / 100;
                let days = secs / 86400;
                let hrs = (secs % 86400) / 3600;
                let mins = (secs % 3600) / 60;
                Some(format!("{days}d {hrs}h {mins}m"))
            }
            Self::Bytes(b) => Some(hex::encode(b)),
            _ => None,
        }
    }

    pub fn as_i64(&self) -> Option<i64> {
        match self {
            Self::Integer(n) => Some(*n),
            Self::Counter(n) => Some(*n as i64),
            Self::TimeTicks(n) => Some(*n as i64),
            Self::OctetString(s) => s.trim().parse::<i64>().ok(),
            _ => None,
        }
    }
}

pub fn parse_oid(oid: &str) -> Result<Vec<u32>, String> {
    let trimmed = oid.trim().trim_start_matches('.');
    if trimmed.is_empty() {
        return Err("Empty OID".into());
    }
    trimmed
        .split('.')
        .map(|p| p.parse::<u32>().map_err(|_| format!("Invalid OID segment: {p}")))
        .collect()
}

pub fn oid_lt_or_eq(a: &str, b: &str) -> bool {
    let pa = parse_oid(a).unwrap_or_default();
    let pb = parse_oid(b).unwrap_or_default();
    pa <= pb
}

pub fn encode_oid_bytes(oid: &str) -> Result<Vec<u8>, String> {
    let parts = parse_oid(oid)?;
    if parts.len() < 2 {
        return Err("OID must have at least 2 arcs".into());
    }
    let mut out = vec![(parts[0] * 40 + parts[1]) as u8];
    for &arc in &parts[2..] {
        if arc < 0x80 {
            out.push(arc as u8);
        } else {
            let mut stack = Vec::new();
            let mut v = arc;
            stack.push((v & 0x7F) as u8);
            v >>= 7;
            while v > 0 {
                stack.push(((v & 0x7F) as u8) | 0x80);
                v >>= 7;
            }
            stack.reverse();
            out.extend_from_slice(&stack);
        }
    }
    Ok(out)
}

pub fn decode_oid_bytes(data: &[u8]) -> Result<String, String> {
    if data.is_empty() {
        return Err("Empty OID bytes".into());
    }
    let first = data[0];
    let mut arcs = vec![(first / 40) as u32, (first % 40) as u32];
    let mut current: u32 = 0;
    for &b in &data[1..] {
        current = current
            .checked_shl(7)
            .ok_or_else(|| "OID overflow".to_string())?
            | ((b & 0x7F) as u32);
        if (b & 0x80) == 0 {
            arcs.push(current);
            current = 0;
        }
    }
    Ok(arcs
        .into_iter()
        .map(|n| n.to_string())
        .collect::<Vec<_>>()
        .join("."))
}

fn encode_length(len: usize) -> Vec<u8> {
    if len < 0x80 {
        vec![len as u8]
    } else if len <= 0xFF {
        vec![0x81, len as u8]
    } else {
        vec![0x82, ((len >> 8) & 0xFF) as u8, (len & 0xFF) as u8]
    }
}

fn wrap_tlv(tag: u8, payload: &[u8]) -> Vec<u8> {
    let mut out = vec![tag];
    out.extend_from_slice(&encode_length(payload.len()));
    out.extend_from_slice(payload);
    out
}

fn encode_int(val: i32) -> Vec<u8> {
    let bytes = val.to_be_bytes();
    let mut slice: &[u8] = &bytes;
    while slice.len() > 1 {
        if (slice[0] == 0x00 && (slice[1] & 0x80) == 0)
            || (slice[0] == 0xFF && (slice[1] & 0x80) != 0)
        {
            slice = &slice[1..];
        } else {
            break;
        }
    }
    wrap_tlv(0x02, slice)
}

pub fn build_snmp_v2c_pdu(
    pdu_tag: u8, // 0xA0 GetRequest, 0xA1 GetNextRequest
    request_id: i32,
    community: &str,
    oids: &[&str],
) -> Result<Vec<u8>, String> {
    let mut varbinds = Vec::new();
    for oid in oids {
        let oid_tlv = wrap_tlv(0x06, &encode_oid_bytes(oid)?);
        let null_tlv = vec![0x05, 0x00];
        let mut vb = Vec::with_capacity(oid_tlv.len() + 2);
        vb.extend_from_slice(&oid_tlv);
        vb.extend_from_slice(&null_tlv);
        varbinds.extend_from_slice(&wrap_tlv(0x30, &vb));
    }
    let vbl = wrap_tlv(0x30, &varbinds);

    let mut pdu_body = Vec::new();
    pdu_body.extend_from_slice(&encode_int(request_id));
    pdu_body.extend_from_slice(&encode_int(0)); // error-status
    pdu_body.extend_from_slice(&encode_int(0)); // error-index
    pdu_body.extend_from_slice(&vbl);
    let pdu = wrap_tlv(pdu_tag, &pdu_body);

    let mut msg_body = Vec::new();
    msg_body.extend_from_slice(&encode_int(1)); // SNMP v2c = 1
    msg_body.extend_from_slice(&wrap_tlv(0x04, community.as_bytes()));
    msg_body.extend_from_slice(&pdu);
    Ok(wrap_tlv(0x30, &msg_body))
}

fn read_tlv(buf: &[u8], pos: &mut usize) -> Result<(u8, Vec<u8>), String> {
    if *pos >= buf.len() {
        return Err("Unexpected EOF in ASN.1 TLV".into());
    }
    let tag = buf[*pos];
    *pos += 1;
    if *pos >= buf.len() {
        return Err("Unexpected EOF reading length".into());
    }
    let len_byte = buf[*pos];
    *pos += 1;
    let len = if (len_byte & 0x80) == 0 {
        len_byte as usize
    } else {
        let num_bytes = (len_byte & 0x7F) as usize;
        if num_bytes == 0 || num_bytes > 4 || *pos + num_bytes > buf.len() {
            return Err("Invalid BER length encoding".into());
        }
        let mut l = 0usize;
        for _ in 0..num_bytes {
            l = (l << 8) | (buf[*pos] as usize);
            *pos += 1;
        }
        l
    };
    if *pos + len > buf.len() {
        return Err("TLV length exceeds buffer".into());
    }
    let data = buf[*pos..*pos + len].to_vec();
    *pos += len;
    Ok((tag, data))
}

fn decode_signed_int(bytes: &[u8]) -> i64 {
    if bytes.is_empty() {
        return 0;
    }
    let mut v: i64 = if (bytes[0] & 0x80) != 0 { -1 } else { 0 };
    for &b in bytes {
        v = (v << 8) | (b as i64);
    }
    v
}

fn decode_unsigned_int(bytes: &[u8]) -> u64 {
    let mut v: u64 = 0;
    for &b in bytes {
        v = (v << 8) | (b as u64);
    }
    v
}

pub fn parse_snmp_response(packet: &[u8]) -> Result<(i32, Vec<(String, SnmpValue)>), String> {
    let mut pos = 0;
    let (tag, msg) = read_tlv(packet, &mut pos)?;
    if tag != 0x30 {
        return Err("Not an SNMP SEQUENCE".into());
    }
    let mut mpos = 0;
    let (_vtag, _ver) = read_tlv(&msg, &mut mpos)?;
    let (_ctag, _comm) = read_tlv(&msg, &mut mpos)?;
    let (pdu_tag, pdu) = read_tlv(&msg, &mut mpos)?;
    if pdu_tag != 0xA2 {
        return Err(format!("Unexpected SNMP PDU tag: 0x{pdu_tag:02x}"));
    }
    let mut ppos = 0;
    let (_rtag, req_bytes) = read_tlv(&pdu, &mut ppos)?;
    let req_id = decode_signed_int(&req_bytes) as i32;
    let (_etag, err_status) = read_tlv(&pdu, &mut ppos)?;
    let (_eitag, _err_idx) = read_tlv(&pdu, &mut ppos)?;
    let err_code = decode_signed_int(&err_status);
    let (_vbl_tag, vbl) = read_tlv(&pdu, &mut ppos)?;

    if err_code != 0 {
        return Err(format!("SNMP agent returned error-status {err_code}"));
    }

    let mut results = Vec::new();
    let mut vpos = 0;
    while vpos < vbl.len() {
        let (vb_tag, vb) = read_tlv(&vbl, &mut vpos)?;
        if vb_tag != 0x30 {
            continue;
        }
        let mut inner = 0;
        let (_oid_tag, oid_bytes) = read_tlv(&vb, &mut inner)?;
        let oid = decode_oid_bytes(&oid_bytes)?;
        let (val_tag, val_bytes) = read_tlv(&vb, &mut inner)?;
        let val = match val_tag {
            0x02 => SnmpValue::Integer(decode_signed_int(&val_bytes)),
            0x04 => match String::from_utf8(val_bytes.clone()) {
                Ok(s) if !s.chars().any(|c| c.is_control() && c != '\n' && c != '\r' && c != '\t') => {
                    SnmpValue::OctetString(s.trim().to_string())
                }
                _ => SnmpValue::Bytes(val_bytes),
            },
            0x05 => SnmpValue::Null,
            0x06 => SnmpValue::Oid(decode_oid_bytes(&val_bytes).unwrap_or_default()),
            0x41 | 0x42 | 0x46 => SnmpValue::Counter(decode_unsigned_int(&val_bytes)),
            0x43 => SnmpValue::TimeTicks(decode_unsigned_int(&val_bytes)),
            0x80..=0x82 => continue, // noSuchObject / noSuchInstance / endOfMibView
            other => SnmpValue::Other(other),
        };
        results.push((oid, val));
    }
    Ok((req_id, results))
}

async fn send_snmp_once(
    host: &str,
    port: i32,
    community: &str,
    pdu_tag: u8,
    req_id: i32,
    oids: &[&str],
    timeout_ms: u64,
) -> Result<Vec<(String, SnmpValue)>, String> {
    let target = format!("{host}:{port}");
    let sock = UdpSocket::bind("0.0.0.0:0")
        .await
        .map_err(|e| format!("UDP bind error: {e}"))?;
    sock.connect(&target)
        .await
        .map_err(|e| format!("UDP connect ke {target} gagal: {e}"))?;
    let req = build_snmp_v2c_pdu(pdu_tag, req_id, community, oids)?;
    sock.send(&req)
        .await
        .map_err(|e| format!("SNMP send gagal: {e}"))?;

    let mut buf = vec![0u8; 8192];
    let n = tokio::time::timeout(Duration::from_millis(timeout_ms), sock.recv(&mut buf))
        .await
        .map_err(|_| format!("SNMP timeout ({timeout_ms}ms) ke {target}"))?
        .map_err(|e| format!("SNMP recv error: {e}"))?;

    let (_rid, pairs) = parse_snmp_response(&buf[..n])?;
    Ok(pairs)
}

pub async fn snmp_get(
    host: &str,
    port: i32,
    community: &str,
    oids: &[&str],
    timeout_ms: u64,
) -> Result<Vec<(String, SnmpValue)>, String> {
    send_snmp_once(host, port, community, 0xA0, 1001, oids, timeout_ms).await
}

pub async fn snmp_walk(
    host: &str,
    port: i32,
    community: &str,
    base_oid: &str,
    max_rows: usize,
    timeout_ms: u64,
) -> Result<Vec<(String, SnmpValue)>, String> {
    let prefix = format!("{}.", base_oid.trim_start_matches('.'));
    let mut current = base_oid.trim_start_matches('.').to_string();
    let mut out = Vec::new();
    let mut req_id = 2000;

    for _ in 0..max_rows {
        req_id += 1;
        let pairs =
            send_snmp_once(host, port, community, 0xA1, req_id, &[current.as_str()], timeout_ms)
                .await?;
        let Some((next_oid, val)) = pairs.into_iter().next() else {
            break;
        };
        if !next_oid.starts_with(&prefix) && next_oid != base_oid {
            break;
        }
        if oid_lt_or_eq(&next_oid, &current) {
            break;
        }
        current = next_oid.clone();
        out.push((next_oid, val));
    }
    Ok(out)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn roundtrip_oid_and_snmp_response() {
        let encoded = encode_oid_bytes("1.3.6.1.4.1.3902.1012").unwrap();
        let decoded = decode_oid_bytes(&encoded).unwrap();
        assert_eq!(decoded, "1.3.6.1.4.1.3902.1012");

        // Build a synthetic SNMP v2c GetResponse packet and parse it
        let oid_tlv = wrap_tlv(0x06, &encode_oid_bytes("1.3.6.1.2.1.1.1.0").unwrap());
        let val_tlv = wrap_tlv(0x04, b"ZTE ZXA10 C320");
        let mut vb = Vec::new();
        vb.extend_from_slice(&oid_tlv);
        vb.extend_from_slice(&val_tlv);
        let vbl = wrap_tlv(0x30, &wrap_tlv(0x30, &vb));

        let mut pdu = Vec::new();
        pdu.extend_from_slice(&encode_int(77));
        pdu.extend_from_slice(&encode_int(0));
        pdu.extend_from_slice(&encode_int(0));
        pdu.extend_from_slice(&vbl);

        let mut msg = Vec::new();
        msg.extend_from_slice(&encode_int(1));
        msg.extend_from_slice(&wrap_tlv(0x04, b"public"));
        msg.extend_from_slice(&wrap_tlv(0xA2, &pdu));
        let pkt = wrap_tlv(0x30, &msg);

        let (rid, rows) = parse_snmp_response(&pkt).unwrap();
        assert_eq!(rid, 77);
        assert_eq!(rows.len(), 1);
        assert_eq!(rows[0].0, "1.3.6.1.2.1.1.1.0");
        assert_eq!(rows[0].1.as_text().as_deref(), Some("ZTE ZXA10 C320"));
    }
}
