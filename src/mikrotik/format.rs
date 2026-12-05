use rand::Rng;

const DIGITS: &[u8] = b"23456789";
const UPPER: &[u8] = b"ABCDEFGHJKMNPRSTUVWXYZ";
const LOWER: &[u8] = b"abcdefghijkmnprstuvwxyz";
const UPPER_LOWER: &[u8] = b"ABCDEFGHJKMNPRSTUVWXYZabcdefghijkmnprstuvwxyz";
const NUM_LOWER: &[u8] = b"23456789abcdefghijkmnprstuvwxyz";
const NUM_UPPER: &[u8] = b"23456789ABCDEFGHJKMNPRSTUVWXYZ";
const NUM_UPPER_LOWER: &[u8] = b"23456789ABCDEFGHJKMNPRSTUVWXYZabcdefghijkmnprstuvwxyz";

fn sample_chars(alphabet: &[u8], len: usize) -> String {
    let mut rng = rand::rng();
    (0..len)
        .map(|_| {
            let idx = rng.random_range(0..alphabet.len());
            alphabet[idx] as char
        })
        .collect()
}

/// Generates a `(username, password)` pair preserving MIKHMON v3's ambiguity-reduced alphabets.
pub fn generate_voucher_credentials(
    user_mode: &str,
    length: usize,
    prefix: &str,
    charset: &str,
) -> (String, String) {
    let len = length.clamp(3, 8);
    if user_mode == "vc" {
        let digit_tail = match len {
            3 => 1,
            4 | 5 => 2,
            6 | 7 => 3,
            _ => 4,
        };
        let code = match charset {
            "lower" => format!(
                "{}{}{}",
                prefix,
                sample_chars(LOWER, len - digit_tail),
                sample_chars(DIGITS, digit_tail)
            ),
            "upper" => format!(
                "{}{}{}",
                prefix,
                sample_chars(UPPER, len - digit_tail),
                sample_chars(DIGITS, digit_tail)
            ),
            "upplow" => format!(
                "{}{}{}",
                prefix,
                sample_chars(UPPER_LOWER, len - digit_tail),
                sample_chars(DIGITS, digit_tail)
            ),
            "num" => format!("{}{}", prefix, sample_chars(DIGITS, len)),
            "mix" => format!("{}{}", prefix, sample_chars(NUM_LOWER, len)),
            "mix1" => format!("{}{}", prefix, sample_chars(NUM_UPPER, len)),
            "mix2" => format!("{}{}", prefix, sample_chars(NUM_UPPER_LOWER, len)),
            _ => format!("{}{}", prefix, sample_chars(NUM_LOWER, len)),
        };
        (code.clone(), code)
    } else {
        let u_part = match charset {
            "lower" => sample_chars(LOWER, len),
            "upper" => sample_chars(UPPER, len),
            "upplow" => sample_chars(UPPER_LOWER, len),
            "mix" => sample_chars(NUM_LOWER, len),
            "mix1" => sample_chars(NUM_UPPER, len),
            "mix2" => sample_chars(NUM_UPPER_LOWER, len),
            _ => sample_chars(LOWER, len),
        };
        let username = format!("{prefix}{u_part}");
        let password = sample_chars(DIGITS, len);
        (username, password)
    }
}

/// Formats bytes in binary (1024) units (Byte, KiB, MiB, GiB...).
pub fn format_bytes(bytes: u64, decimals: usize) -> String {
    const UNITS: [&str; 9] = ["Byte", "KiB", "MiB", "GiB", "TiB", "PiB", "EiB", "ZiB", "YiB"];
    let mut size = bytes as f64;
    let mut idx = 0usize;
    while size >= 1024.0 && idx < UNITS.len() - 1 {
        size /= 1024.0;
        idx += 1;
    }
    if idx == 0 {
        format!("{bytes} Byte")
    } else {
        format!("{size:.decimals$} {}", UNITS[idx])
    }
}

/// Converts RouterOS duration strings like `1w2d3h4m5s` or `45s` into `1w 2d 03:04:05`.
pub fn format_dtm(dtm: &str) -> String {
    if dtm.is_empty() {
        return String::new();
    }
    let mut weeks = 0u64;
    let mut days = 0u64;
    let mut hours = 0u64;
    let mut mins = 0u64;
    let mut secs = 0u64;
    let mut num_buf = String::new();
    let mut parsed_any = false;

    for ch in dtm.chars() {
        if ch.is_ascii_digit() {
            num_buf.push(ch);
        } else if let Ok(val) = num_buf.parse::<u64>() {
            parsed_any = true;
            match ch {
                'w' => weeks = val,
                'd' => days = val,
                'h' => hours = val,
                'm' => mins = val,
                's' => secs = val,
                _ => return dtm.to_string(),
            }
            num_buf.clear();
        } else {
            return dtm.to_string();
        }
    }

    if !parsed_any || !num_buf.is_empty() {
        return dtm.to_string();
    }

    let mut prefix = String::new();
    if weeks > 0 {
        prefix.push_str(&format!("{weeks}w "));
    }
    if days > 0 {
        prefix.push_str(&format!("{days}d "));
    }
    format!("{prefix}{hours:02}:{mins:02}:{secs:02}")
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn voucher_avoids_ambiguous_chars() {
        for _ in 0..100 {
            let (u, p) = generate_voucher_credentials("vc", 6, "HS-", "upplow");
            assert_eq!(u, p);
            assert!(u.starts_with("HS-"));
            assert_eq!(u.len(), 9);
            let body = &u[3..];
            for bad in ['0', '1', 'l', 'L', 'o', 'O', 'q', 'Q', 'I'] {
                assert!(!body.contains(bad), "unexpected ambiguous char {bad} in {body}");
            }
        }
    }

    #[test]
    fn formats_routeros_durations_cleanly() {
        assert_eq!(format_dtm("45s"), "00:00:45");
        assert_eq!(format_dtm("5m3s"), "00:05:03");
        assert_eq!(format_dtm("1w2d3h4m5s"), "1w 2d 03:04:05");
        assert_eq!(format_dtm("2h30m"), "02:30:00");
    }
}
