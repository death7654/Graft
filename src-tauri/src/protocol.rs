use serde_json::Value;
use std::io::{BufRead, Read, Write};
pub fn send(out: &mut impl Write, v: Value) -> Result<(), String> {
    let body = v.to_string();
    write!(out, "Content-Length: {}\r\n\r\n{}", body.len(), body)
        .and_then(|_| out.flush())
        .map_err(|e| e.to_string())
}
pub fn frame(input: &mut impl BufRead) -> Result<Value, String> {
    let mut length = None;
    let mut headers = input.take(8192);
    loop {
        let mut line = String::new();
        if headers.read_line(&mut line).map_err(|e| e.to_string())? == 0 {
            return Err("Server closed or headers too large".into());
        }
        if line == "\r\n" {
            break;
        }
        if let Some((key, value)) = line.split_once(':') {
            if key.eq_ignore_ascii_case("Content-Length") {
                if length.is_some() {
                    return Err("Duplicate Content-Length".into());
                }
                length = Some(
                    value
                        .trim()
                        .parse::<usize>()
                        .map_err(|_| "Invalid Content-Length")?,
                );
            }
        }
    }
    let n = length
        .filter(|n| *n <= 2_000_000)
        .ok_or("Invalid protocol response length")?;
    let mut buf = vec![0; n];
    input.read_exact(&mut buf).map_err(|e| e.to_string())?;
    serde_json::from_slice(&buf).map_err(|e| e.to_string())
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn rejects_ambiguous_truncated_or_large_frames() {
        for payload in [
            "Content-Length: 1\r\ncontent-length: 2\r\n\r\n{}",
            "Content-Length: 3\r\n\r\n{}",
            "Content-Length: 2000001\r\n\r\n",
        ] {
            assert!(frame(&mut payload.as_bytes()).is_err());
        }
        assert!(frame(&mut "Content-Length: 2\r\n\r\n{}".as_bytes()).is_ok());
    }
}
