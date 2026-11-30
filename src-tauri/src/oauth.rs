use base64::engine::general_purpose::URL_SAFE_NO_PAD;
use base64::Engine;
use rand::RngCore;
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use std::io::{ErrorKind, Read, Write};
use std::net::TcpListener;
use std::sync::atomic::{AtomicBool, Ordering};
use std::time::{Duration, Instant};
use tauri_plugin_opener::OpenerExt;
use url::Url;

const MS_AUTH_URL: &str = "https://login.microsoftonline.com/common/oauth2/v2.0/authorize";
const MS_TOKEN_URL: &str = "https://login.microsoftonline.com/common/oauth2/v2.0/token";
const MS_SCOPES: &str = "offline_access openid profile email https://outlook.office.com/IMAP.AccessAsUser.All https://outlook.office.com/SMTP.Send";
const OAUTH_TIMEOUT_SECS: u64 = 120;

static OAUTH_CANCELLED: AtomicBool = AtomicBool::new(false);

#[derive(Debug, Serialize)]
pub struct OAuthTokenResult {
    pub access_token: String,
    pub refresh_token: Option<String>,
    pub expires_in: u64,
    pub email: Option<String>,
}

#[derive(Debug, Deserialize)]
struct TokenEndpointResponse {
    access_token: Option<String>,
    refresh_token: Option<String>,
    expires_in: Option<u64>,
    id_token: Option<String>,
    error: Option<String>,
    error_description: Option<String>,
}

fn generate_random_b64url(num_bytes: usize) -> String {
    let mut bytes = vec![0u8; num_bytes];
    rand::thread_rng().fill_bytes(&mut bytes);
    URL_SAFE_NO_PAD.encode(bytes)
}

fn extract_email_from_id_token(id_token: &str) -> Option<String> {
    let parts: Vec<&str> = id_token.split('.').collect();
    if parts.len() < 2 {
        return None;
    }
    let decoded = URL_SAFE_NO_PAD.decode(parts[1]).ok()?;
    let json: serde_json::Value = serde_json::from_slice(&decoded).ok()?;
    json.get("email")
        .or_else(|| json.get("preferred_username"))
        .and_then(|v| v.as_str())
        .map(|s| s.to_string())
}

#[tauri::command]
pub fn cancel_microsoft_oauth() {
    OAUTH_CANCELLED.store(true, Ordering::SeqCst);
}

#[tauri::command]
pub async fn start_microsoft_oauth(
    app: tauri::AppHandle,
    client_id: String,
) -> Result<OAuthTokenResult, String> {
    let client_id = client_id.trim().to_string();
    if client_id.is_empty() {
        return Err("Microsoft Application (Client) ID is required.".to_string());
    }

    OAUTH_CANCELLED.store(false, Ordering::SeqCst);

    let listener = TcpListener::bind("127.0.0.1:0")
        .map_err(|e| format!("Failed to bind local OAuth callback port: {}", e))?;
    listener
        .set_nonblocking(true)
        .map_err(|e| format!("Failed to configure OAuth listener: {}", e))?;

    let port = listener
        .local_addr()
        .map_err(|e| format!("Failed to read local port: {}", e))?
        .port();
    let redirect_uri = format!("http://localhost:{}", port);

    let code_verifier = generate_random_b64url(32);
    let mut hasher = Sha256::new();
    hasher.update(code_verifier.as_bytes());
    let code_challenge = URL_SAFE_NO_PAD.encode(hasher.finalize());
    let expected_state = generate_random_b64url(16);

    let mut auth_url = Url::parse(MS_AUTH_URL).map_err(|e| e.to_string())?;
    auth_url
        .query_pairs_mut()
        .append_pair("client_id", &client_id)
        .append_pair("response_type", "code")
        .append_pair("redirect_uri", &redirect_uri)
        .append_pair("response_mode", "query")
        .append_pair("scope", MS_SCOPES)
        .append_pair("state", &expected_state)
        .append_pair("code_challenge", &code_challenge)
        .append_pair("code_challenge_method", "S256")
        .append_pair("prompt", "select_account");

    app.opener()
        .open_url(auth_url.as_str(), None::<&str>)
        .map_err(|e| format!("Failed to open browser for Microsoft sign-in: {}", e))?;

    tauri::async_runtime::spawn_blocking(move || {
        let start = Instant::now();
        let timeout = Duration::from_secs(OAUTH_TIMEOUT_SECS);

        let mut stream = loop {
            if OAUTH_CANCELLED.load(Ordering::SeqCst) {
                return Err("Microsoft sign-in was cancelled.".to_string());
            }
            if start.elapsed() >= timeout {
                return Err("Microsoft sign-in timed out. Please try again.".to_string());
            }

            match listener.accept() {
                Ok((s, _)) => {
                    let _ = s.set_nonblocking(false);
                    break s;
                }
                Err(ref e) if e.kind() == ErrorKind::WouldBlock => {
                    std::thread::sleep(Duration::from_millis(100));
                }
                Err(e) => {
                    return Err(format!("Failed to receive OAuth callback: {}", e));
                }
            }
        };

        let mut buffer = [0u8; 4096];
        let bytes_read = stream
            .read(&mut buffer)
            .map_err(|e| format!("Failed to read OAuth callback request: {}", e))?;
        let request = String::from_utf8_lossy(&buffer[..bytes_read]);

        let first_line = request.lines().next().unwrap_or("");
        let path_and_query = first_line.split_whitespace().nth(1).unwrap_or("/");
        let full_url = Url::parse(&format!("http://localhost{}", path_and_query))
            .map_err(|e| format!("Invalid callback URL: {}", e))?;

        let mut code: Option<String> = None;
        let mut state: Option<String> = None;
        let mut error_msg: Option<String> = None;

        for (k, v) in full_url.query_pairs() {
            match k.as_ref() {
                "code" => code = Some(v.into_owned()),
                "state" => state = Some(v.into_owned()),
                "error_description" => error_msg = Some(v.into_owned()),
                "error" if error_msg.is_none() => error_msg = Some(v.into_owned()),
                _ => {}
            }
        }

        let html_body = if error_msg.is_some() || code.is_none() {
            "<html><body style='font-family:sans-serif;text-align:center;padding:48px'><h2>Sign-in could not be completed</h2><p>You can close this tab and return to LegeRok.</p></body></html>"
        } else {
            "<html><body style='font-family:sans-serif;text-align:center;padding:48px'><h2>Signed in to LegeRok</h2><p>You can close this browser tab and return to LegeRok.</p></body></html>"
        };

        let response = format!(
            "HTTP/1.1 200 OK\r\nContent-Type: text/html; charset=utf-8\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{}",
            html_body.len(),
            html_body
        );
        let _ = stream.write_all(response.as_bytes());
        let _ = stream.flush();

        if let Some(err) = error_msg {
            return Err(format!("Microsoft sign-in failed: {}", err));
        }

        if state.as_deref() != Some(expected_state.as_str()) {
            return Err("OAuth state mismatch. Please try signing in again.".to_string());
        }

        let auth_code = code.ok_or_else(|| "No authorization code received.".to_string())?;

        // Exchange authorization code for tokens
        let http = reqwest::blocking::Client::new();
        let res = http
            .post(MS_TOKEN_URL)
            .form(&[
                ("client_id", client_id.as_str()),
                ("scope", MS_SCOPES),
                ("code", auth_code.as_str()),
                ("redirect_uri", redirect_uri.as_str()),
                ("grant_type", "authorization_code"),
                ("code_verifier", code_verifier.as_str()),
            ])
            .send()
            .map_err(|e| format!("Token exchange request failed: {}", e))?;

        let parsed: TokenEndpointResponse = res
            .json()
            .map_err(|e| format!("Failed to parse token response: {}", e))?;

        if let Some(err) = parsed.error {
            return Err(format!(
                "Microsoft token error: {} — {}",
                err,
                parsed.error_description.unwrap_or_default()
            ));
        }

        let access_token = parsed
            .access_token
            .ok_or_else(|| "Microsoft did not return an access token.".to_string())?;
        let email = parsed
            .id_token
            .as_deref()
            .and_then(extract_email_from_id_token);

        Ok(OAuthTokenResult {
            access_token,
            refresh_token: parsed.refresh_token,
            expires_in: parsed.expires_in.unwrap_or(3600),
            email,
        })
    })
    .await
    .map_err(|e| format!("Task join error: {}", e))?
}

#[tauri::command]
pub async fn refresh_microsoft_token(
    client_id: String,
    refresh_token: String,
) -> Result<OAuthTokenResult, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let http = reqwest::blocking::Client::new();
        let res = http
            .post(MS_TOKEN_URL)
            .form(&[
                ("client_id", client_id.trim()),
                ("scope", MS_SCOPES),
                ("refresh_token", refresh_token.as_str()),
                ("grant_type", "refresh_token"),
            ])
            .send()
            .map_err(|e| format!("Token refresh request failed: {}", e))?;

        let parsed: TokenEndpointResponse = res
            .json()
            .map_err(|e| format!("Failed to parse refresh response: {}", e))?;

        if let Some(err) = parsed.error {
            return Err(format!(
                "Microsoft token refresh failed: {} — {}",
                err,
                parsed.error_description.unwrap_or_default()
            ));
        }

        let access_token = parsed
            .access_token
            .ok_or_else(|| "Microsoft did not return a refreshed access token.".to_string())?;
        let email = parsed
            .id_token
            .as_deref()
            .and_then(extract_email_from_id_token);

        Ok(OAuthTokenResult {
            access_token,
            refresh_token: parsed.refresh_token.or(Some(refresh_token)),
            expires_in: parsed.expires_in.unwrap_or(3600),
            email,
        })
    })
    .await
    .map_err(|e| format!("Task join error: {}", e))?
}
