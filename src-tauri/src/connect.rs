// "Continue with ZK Store" from the desktop app (see packages/zk/zkBrowserSignIn.ts).
//
// The web view has no passkeys, so the sign-in runs in the user's own browser.
// ZK Store sends the browser back to http://127.0.0.1:{port}/connect-return
// with the answer in the URL fragment; the page served there posts the
// fragment to /connect-answer, and the web view picks it up with
// `connect_answer`. The answer is encrypted to a key only the web view holds,
// so nothing here can read it.
use std::io::{BufRead, BufReader, Read, Write};
use std::net::{TcpListener, TcpStream};
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};

/// The latest answer the browser posted, until the web view takes it.
#[derive(Default)]
pub struct ConnectAnswer(pub Arc<Mutex<Option<String>>>);

const RETURN_PAGE: &str = r#"<!doctype html>
<html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width">
<title>Desk</title></head>
<body style="font-family:system-ui,sans-serif;text-align:center;padding:3em 1em">
<p id="m">Finishing sign-in…</p>
<script>
fetch("/connect-answer", { method: "POST", body: location.hash })
  .then(function (r) {
    if (!r.ok) throw new Error();
    history.replaceState(null, "", location.pathname);
    document.getElementById("m").textContent = "Signed in. You can close this tab and go back to Desk.";
  })
  .catch(function () {
    document.getElementById("m").textContent = "Desk isn't listening any more. Start the sign-in again from Desk.";
  });
</script></body></html>"#;

/// Starts a listener on a free 127.0.0.1 port for ten minutes; returns the port.
#[tauri::command]
pub fn connect_listen(state: tauri::State<ConnectAnswer>) -> Result<u16, String> {
    let listener = TcpListener::bind("127.0.0.1:0").map_err(|e| e.to_string())?;
    let port = listener.local_addr().map_err(|e| e.to_string())?.port();
    listener.set_nonblocking(true).map_err(|e| e.to_string())?;
    let slot = state.0.clone();
    *slot.lock().unwrap() = None;
    std::thread::spawn(move || {
        let until = Instant::now() + Duration::from_secs(600);
        while Instant::now() < until {
            match listener.accept() {
                Ok((stream, _)) => {
                    if handle(stream, &slot) {
                        break;
                    }
                }
                Err(_) => std::thread::sleep(Duration::from_millis(100)),
            }
        }
    });
    Ok(port)
}

/// The answer the browser sent back, once (`#zk-store:…`), or nothing yet.
#[tauri::command]
pub fn connect_answer(state: tauri::State<ConnectAnswer>) -> Option<String> {
    state.0.lock().unwrap().take()
}

/// Opens the ZK Store sign-in page in the user's default browser.
#[tauri::command]
pub fn open_in_browser(url: String) -> Result<(), String> {
    // https, or a ZK Store server on this computer (self-hosted, local testing)
    let local = [
        "http://localhost:",
        "http://localhost/",
        "http://127.0.0.1:",
        "http://127.0.0.1/",
    ];
    if !url.starts_with("https://") && !local.iter().any(|p| url.starts_with(p)) {
        return Err("Only https addresses open in the browser".into());
    }
    #[cfg(target_os = "linux")]
    let mut cmd = std::process::Command::new("xdg-open");
    #[cfg(target_os = "macos")]
    let mut cmd = std::process::Command::new("open");
    #[cfg(target_os = "windows")]
    let mut cmd = {
        let mut c = std::process::Command::new("rundll32");
        c.arg("url.dll,FileProtocolHandler");
        c
    };
    cmd.arg(&url).spawn().map(|_| ()).map_err(|e| e.to_string())
}

/// Answers one request. Returns true once an answer has arrived.
fn handle(mut stream: TcpStream, slot: &Arc<Mutex<Option<String>>>) -> bool {
    let _ = stream.set_nonblocking(false);
    let _ = stream.set_read_timeout(Some(Duration::from_secs(5)));
    let mut reader = BufReader::new(match stream.try_clone() {
        Ok(s) => s,
        Err(_) => return false,
    });
    let mut line = String::new();
    if reader.read_line(&mut line).is_err() {
        return false;
    }
    let mut parts = line.split_whitespace();
    let method = parts.next().unwrap_or("").to_string();
    let path = parts
        .next()
        .unwrap_or("/")
        .split('?')
        .next()
        .unwrap_or("/")
        .to_string();
    let mut length = 0usize;
    loop {
        let mut header = String::new();
        if reader.read_line(&mut header).is_err() || header.trim().is_empty() {
            break;
        }
        if let Some((name, value)) = header.split_once(':') {
            if name.trim().eq_ignore_ascii_case("content-length") {
                length = value.trim().parse().unwrap_or(0).min(64 * 1024);
            }
        }
    }
    let (status, body, done) = match (method.as_str(), path.as_str()) {
        ("GET", "/connect-return") => ("200 OK", RETURN_PAGE.to_string(), false),
        ("POST", "/connect-answer") => {
            let mut buf = vec![0u8; length];
            if reader.read_exact(&mut buf).is_err() {
                ("400 Bad Request", String::new(), false)
            } else {
                let answer = String::from_utf8_lossy(&buf).into_owned();
                if answer.contains("zk-store:") {
                    *slot.lock().unwrap() = Some(answer);
                    ("204 No Content", String::new(), true)
                } else {
                    ("400 Bad Request", String::new(), false)
                }
            }
        }
        _ => ("404 Not Found", String::new(), false),
    };
    let head = format!(
        "HTTP/1.1 {status}\r\nContent-Type: text/html; charset=utf-8\r\nContent-Length: {}\r\nCache-Control: no-store\r\nConnection: close\r\n\r\n",
        body.len()
    );
    let _ = stream.write_all(head.as_bytes());
    let _ = stream.write_all(body.as_bytes());
    done
}
