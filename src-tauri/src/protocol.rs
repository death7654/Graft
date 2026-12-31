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
                length = value.trim().parse::<usize>().ok()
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
