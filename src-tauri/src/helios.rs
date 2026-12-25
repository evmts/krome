//! Tauri commands that run a Helios light client and expose verified chain data
//! to the frontend. The JS side lives in src/lib/rust-bridge.ts.

use std::future::{poll_fn, Future};
use std::path::PathBuf;
use std::pin::pin;
use std::sync::{Arc, Mutex};
use std::task::Poll;
use std::time::Duration;

use serde_json::Value;
use tauri::async_runtime::TokioRuntime;
use tauri::{AppHandle, Manager, State};

use helios::core::execution::rpc::{http_rpc::HttpRpc, ExecutionRpc};
use helios::core::time::{interval_at, Instant};
use helios::core::types::BlockTag;
use helios::ethereum::config::networks::Network;
use helios::ethereum::database::FileDB;
use helios::ethereum::spec::Ethereum;
use helios::ethereum::{EthereumClient, EthereumClientBuilder};

/// Consensus RPC used when the frontend does not pass one.
pub const DEFAULT_CONSENSUS_RPC: &str = "https://www.lightclientdata.org";

/// How long `start_helios` waits for the first sync. Generous because a first
/// run verifies months of sync committee updates; it exists so an RPC that
/// stalls or never serves blocks ends in an error instead of a hang.
const SYNC_TIMEOUT: Duration = Duration::from_secs(300);

/// How long `start_helios` waits for the execution RPC to return its chain ID.
const EXECUTION_RPC_TIMEOUT: Duration = Duration::from_secs(15);

type Client = EthereumClient<FileDB>;

/// Runs a client's background tasks. Helios spawns tasks that neither
/// `Client::shutdown` nor dropping the client stops (its block-tracking task
/// busy-loops once the consensus task exits), so each client gets a runtime
/// that takes its tasks down with it.
struct HeliosRuntime(Option<TokioRuntime>);

impl HeliosRuntime {
    fn new() -> Result<Self, String> {
        TokioRuntime::new()
            .map(|runtime| Self(Some(runtime)))
            .map_err(|e| format!("Failed to create Helios runtime: {e}"))
    }

    /// Calls `f` so that any task it spawns belongs to this runtime.
    fn scope<T>(&self, f: impl FnOnce() -> T) -> T {
        let _guard = self.0.as_ref().map(|runtime| runtime.enter());
        f()
    }
}

impl Drop for HeliosRuntime {
    fn drop(&mut self) {
        // Dropping a runtime directly panics inside async code; this does not.
        if let Some(runtime) = self.0.take() {
            runtime.shutdown_background();
        }
    }
}

/// A Helios client together with the runtime its background tasks run on.
pub struct RunningClient {
    client: Client,
    _runtime: HeliosRuntime,
}

/// The running Helios client, if any. Commands clone the `Arc` so requests do
/// not hold the lock across `.await` and never race each other for the client.
#[derive(Default)]
pub struct HeliosState(pub Mutex<Option<Arc<RunningClient>>>);

impl HeliosState {
    fn get(&self) -> Result<Arc<RunningClient>, String> {
        self.0
            .lock()
            .map_err(|_| "Helios state lock poisoned".to_string())?
            .clone()
            .ok_or_else(|| "Client not started".to_string())
    }

    fn replace(
        &self,
        client: Option<Arc<RunningClient>>,
    ) -> Result<Option<Arc<RunningClient>>, String> {
        let mut guard = self
            .0
            .lock()
            .map_err(|_| "Helios state lock poisoned".to_string())?;
        Ok(std::mem::replace(&mut *guard, client))
    }
}

/// Maps an EVM chain ID to a Helios network. Keep in sync with
/// `SUPPORTED_CHAIN_IDS` in src/lib/helios-config.ts.
pub fn get_network(chain_id: u64) -> Result<Network, String> {
    match chain_id {
        1 => Ok(Network::Mainnet),
        _ => Err(format!("Unsupported chain ID: {chain_id}")),
    }
}

/// Picks the consensus RPC, treating a missing or blank value as the default.
pub fn resolve_consensus_rpc(consensus_rpc: Option<String>) -> String {
    consensus_rpc
        .map(|url| url.trim().to_string())
        .filter(|url| !url.is_empty())
        .unwrap_or_else(|| DEFAULT_CONSENSUS_RPC.to_string())
}

/// Validates and trims an RPC URL on the Rust side of the IPC boundary so a
/// compromised WebView cannot pass non-http(s) schemes or hostless URLs.
pub fn validate_rpc_url(label: &str, raw: &str) -> Result<String, String> {
    let trimmed = raw.trim();
    let parsed =
        tauri::Url::parse(trimmed).map_err(|_| format!("{label} must be a valid http(s) URL"))?;
    let scheme = parsed.scheme();
    let has_empty_authority = trimmed
        .split_once(':')
        .and_then(|(_, rest)| rest.strip_prefix("//"))
        .is_none_or(|rest| {
            rest.is_empty()
                || rest.starts_with(['/', '\\', '?', '#'])
                || rest.starts_with(char::is_whitespace)
        });
    if (scheme != "http" && scheme != "https") || !parsed.has_host() || has_empty_authority {
        return Err(format!("{label} must be a valid http(s) URL"));
    }
    Ok(trimmed.to_string())
}

/// Helios checkpoint storage, scoped per network inside the app data dir so it
/// never lands in the process working directory.
pub fn data_dir(app_data_dir: PathBuf, network: Network) -> PathBuf {
    app_data_dir
        .join("helios")
        .join(format!("{network:?}").to_lowercase())
}

/// Resolves to `None` if `future` is still pending after `limit`.
async fn with_timeout<F: Future>(limit: Duration, future: F) -> Option<F::Output> {
    let mut future = pin!(future);
    let mut deadline = interval_at(Instant::now() + limit, limit);
    poll_fn(|cx| match future.as_mut().poll(cx) {
        Poll::Ready(output) => Poll::Ready(Some(output)),
        Poll::Pending => deadline.poll_tick(cx).map(|_| None),
    })
    .await
}

/// Asks the execution RPC for its chain ID. Helios syncs and serves the latest
/// block without this endpoint, so a dead or wrong-network one would otherwise
/// look like a successful start. This does not show that the endpoint supports
/// everything Helios may ask for later, such as `eth_getProof`.
async fn check_execution_rpc(url: &str, chain_id: u64, limit: Duration) -> Result<(), String> {
    let rpc = HttpRpc::<Ethereum>::new(url)
        .map_err(|_| "Failed to create execution RPC client".to_owned())?;
    let served = with_timeout(limit, rpc.chain_id())
        .await
        .ok_or_else(|| {
            format!(
                "Execution RPC did not return its chain ID within {} seconds. It may be unreachable or rate limited.",
                limit.as_secs()
            )
        })?
        // An upstream error may expose the endpoint URL or an entire response.
        .map_err(|_| "Execution RPC check failed. Verify the endpoint and access settings.".to_owned())?;
    if served != chain_id {
        return Err(format!(
            "Execution RPC serves chain {served}, expected {chain_id}"
        ));
    }
    Ok(())
}

/// Builds a client and waits for its first sync. On error, everything the
/// attempt spawned is stopped.
async fn launch(
    builder: EthereumClientBuilder,
    sync_timeout: Duration,
) -> Result<RunningClient, String> {
    let runtime = HeliosRuntime::new()?;
    let client = runtime
        .scope(|| builder.build())
        .map_err(|e| format!("Failed to build client: {e:?}"))?;
    let mut running = RunningClient {
        client,
        _runtime: runtime,
    };

    running
        .client
        .start()
        .await
        .map_err(|e| format!("Failed to start client: {e:?}"))?;
    with_timeout(sync_timeout, running.client.wait_synced())
        .await
        .ok_or_else(|| {
            format!(
                "Helios did not sync within {} seconds. Check the consensus RPC and the system clock.",
                sync_timeout.as_secs()
            )
        })?;
    Ok(running)
}

/// Checks the execution RPC, syncs a new client and makes it the active one. On
/// error, `state` keeps the client it had.
async fn start_client(
    state: &HeliosState,
    chain_id: u64,
    execution_rpc: &str,
    builder: EthereumClientBuilder,
    sync_timeout: Duration,
) -> Result<(), String> {
    check_execution_rpc(execution_rpc, chain_id, EXECUTION_RPC_TIMEOUT).await?;
    let running = launch(builder.execution_rpc(execution_rpc), sync_timeout).await?;

    // Swap in the new client, then stop the old one outside the lock. Its
    // runtime goes away with the last command still reading from it.
    if let Some(previous) = state.replace(Some(Arc::new(running)))? {
        previous.client.shutdown().await;
    }
    Ok(())
}

#[tauri::command]
pub async fn start_helios(
    state: State<'_, HeliosState>,
    app_handle: AppHandle,
    rpc_url: String,
    consensus_rpc: Option<String>,
    chain_id: u64,
) -> Result<(), String> {
    let network = get_network(chain_id)?;
    let execution_rpc = validate_rpc_url("RPC URL", &rpc_url)?;
    let consensus_rpc = validate_rpc_url("Consensus RPC", &resolve_consensus_rpc(consensus_rpc))?;
    let app_data_dir = app_handle
        .path()
        .app_data_dir()
        .map_err(|e| format!("Failed to resolve app data dir: {e}"))?;

    let builder = EthereumClientBuilder::new()
        .network(network)
        .consensus_rpc(&consensus_rpc)
        .data_dir(data_dir(app_data_dir, network));
    start_client(&state, chain_id, &execution_rpc, builder, SYNC_TIMEOUT).await
}

#[tauri::command]
pub async fn get_latest_block(state: State<'_, HeliosState>) -> Result<Value, String> {
    let running = state.get()?;
    let block = running
        .client
        .get_block_by_number(BlockTag::Latest, false)
        .await
        .map_err(|e| format!("Failed to get block: {e:?}"))?;
    serde_json::to_value(block).map_err(|e| format!("Serialization error: {e:?}"))
}

#[cfg(test)]
mod tests {
    use super::*;

    proptest::proptest! {
        #[test]
        fn explicit_authority(scheme in "(?i:https?)", host in "[a-z]{1,16}") {
            let url = format!("{scheme}://{host}.example");
            let result = validate_rpc_url("RPC", &url);
            if scheme.is_ascii() {
                proptest::prop_assert_eq!(result, Ok(url));
            } else {
                proptest::prop_assert!(result.is_err());
            }
            for delimiter in ["/", "\\", "#", "?"] {
                let malformed = format!("{scheme}://{delimiter}{host}.example");
                proptest::prop_assert!(validate_rpc_url("RPC", &malformed).is_err());
            }
        }
    }

    #[test]
    fn mainnet_is_supported() {
        assert!(matches!(get_network(1), Ok(Network::Mainnet)));
    }

    #[test]
    fn unsupported_chain_reports_its_id() {
        assert_eq!(get_network(10).unwrap_err(), "Unsupported chain ID: 10");
    }

    /// Property: every chain ID except 1 is rejected with a message that
    /// names it. Uses a deterministic xorshift stream so no extra crates are
    /// needed and failures reproduce exactly.
    #[test]
    fn property_only_chain_one_is_supported() {
        let mut x: u64 = 0x9E37_79B9_7F4A_7C15;
        let mut ids = vec![0, 2, u64::MAX, 11_155_111, 17_000];
        for _ in 0..10_000 {
            x ^= x << 13;
            x ^= x >> 7;
            x ^= x << 17;
            ids.push(x);
        }
        for id in ids.into_iter().filter(|&id| id != 1) {
            let err = get_network(id).expect_err("non-mainnet chain must be rejected");
            assert!(err.ends_with(&id.to_string()), "{err}");
        }
    }

    #[test]
    fn consensus_rpc_defaults_when_missing_or_blank() {
        assert_eq!(resolve_consensus_rpc(None), DEFAULT_CONSENSUS_RPC);
        assert_eq!(
            resolve_consensus_rpc(Some("  ".into())),
            DEFAULT_CONSENSUS_RPC
        );
        assert_eq!(
            resolve_consensus_rpc(Some(" https://c.example ".into())),
            "https://c.example"
        );
    }

    #[test]
    fn data_dir_is_scoped_by_network() {
        assert_eq!(
            data_dir(PathBuf::from("/app"), Network::Mainnet),
            PathBuf::from("/app/helios/mainnet")
        );
    }

    #[test]
    fn state_reports_not_started() {
        let state = HeliosState::default();
        assert_eq!(state.get().err().as_deref(), Some("Client not started"));
        assert!(state.replace(None).unwrap().is_none());
    }

    #[test]
    fn with_timeout_bounds_a_pending_future() {
        tauri::async_runtime::block_on(async {
            let limit = Duration::from_millis(20);
            let pending = std::future::pending::<()>();
            assert_eq!(with_timeout(limit, pending).await, None);
            assert_eq!(with_timeout(limit, async { 7 }).await, Some(7));
        });
    }

    #[test]
    fn dropping_a_helios_runtime_in_async_code_stops_its_tasks() {
        let alive = Arc::new(());
        let held = alive.clone();
        tauri::async_runtime::block_on(async move {
            let runtime = HeliosRuntime::new().unwrap();
            runtime.0.as_ref().unwrap().spawn(async move {
                let _held = held;
                std::future::pending::<()>().await;
            });
        });
        let deadline = std::time::Instant::now() + Duration::from_secs(10);
        while Arc::strong_count(&alive) > 1 {
            assert!(std::time::Instant::now() < deadline, "task still alive");
            std::thread::sleep(Duration::from_millis(5));
        }
    }

    /// A consensus RPC that accepts connections but never answers must fail the
    /// start, and the abandoned sync must not keep running.
    #[test]
    fn stalled_consensus_rpc_fails_the_start_and_stops_syncing() {
        let server = std::net::TcpListener::bind("127.0.0.1:0").unwrap();
        let url = format!("http://{}", server.local_addr().unwrap());
        let connection = std::thread::spawn(move || {
            let (mut stream, _) = server.accept().unwrap();
            stream
                .set_read_timeout(Some(Duration::from_secs(20)))
                .unwrap();
            // Reads the request, then waits for the client to hang up.
            std::io::copy(&mut stream, &mut std::io::sink())
        });

        let builder = EthereumClientBuilder::new()
            .network(Network::Mainnet)
            .execution_rpc(&url)
            .consensus_rpc(&url)
            .data_dir(std::env::temp_dir().join("krome-stalled-consensus-rpc"));
        let result = tauri::async_runtime::block_on(launch(builder, Duration::from_secs(3)));

        let error = result.err().expect("start must fail");
        assert!(error.contains("did not sync within 3 seconds"), "{error}");
        let hung_up = connection.join().unwrap();
        assert!(hung_up.is_ok(), "sync still connected: {hung_up:?}");
    }

    /// Answers one HTTP request on localhost and returns the request's body.
    fn serve_once(
        status: &'static str,
        body: &'static str,
    ) -> (String, std::thread::JoinHandle<String>) {
        use std::io::{BufRead, BufReader, Read, Write};

        let server = std::net::TcpListener::bind("127.0.0.1:0").unwrap();
        let url = format!("http://{}", server.local_addr().unwrap());
        let request = std::thread::spawn(move || {
            let mut stream = BufReader::new(server.accept().unwrap().0);
            let mut length = 0;
            loop {
                let mut line = String::new();
                stream.read_line(&mut line).unwrap();
                match line.trim().to_lowercase().split_once(':') {
                    Some(("content-length", value)) => length = value.trim().parse().unwrap(),
                    Some(_) => {}
                    None if line.trim().is_empty() => break,
                    None => {} // Request line
                }
            }
            let mut request = vec![0; length];
            stream.read_exact(&mut request).unwrap();
            let size = body.len();
            let reply = format!(
                "HTTP/1.1 {status}\r\ncontent-length: {size}\r\nconnection: close\r\n\r\n{body}"
            );
            stream.get_mut().write_all(reply.as_bytes()).unwrap();
            String::from_utf8(request).unwrap()
        });
        (url, request)
    }

    /// An RPC that accepts connections but never answers. Leaked, because
    /// Helios exits the process if a sync sees its connection reset.
    fn stalled_rpc() -> (String, &'static std::net::TcpListener) {
        let server = Box::leak(Box::new(
            std::net::TcpListener::bind("127.0.0.1:0").unwrap(),
        ));
        server.set_nonblocking(true).unwrap();
        (format!("http://{}", server.local_addr().unwrap()), server)
    }

    #[test]
    fn execution_rpc_check_asks_the_endpoint_for_its_chain() {
        let (url, request) = serve_once("200 OK", r#"{"jsonrpc":"2.0","id":0,"result":"0x1"}"#);
        let limit = Duration::from_secs(10);
        let result = tauri::async_runtime::block_on(check_execution_rpc(&url, 1, limit));
        assert_eq!(result, Ok(()));
        let request: Value = serde_json::from_str(&request.join().unwrap()).unwrap();
        assert_eq!(request["method"], "eth_chainId");
    }

    #[test]
    fn execution_rpc_check_rejects_unusable_endpoints() {
        let page: &'static str = Box::leak("<p>".repeat(5_000).into_boxed_str());
        for (status, body, expected) in [
            (
                "200 OK",
                r#"{"jsonrpc":"2.0","id":0,"result":"0xaa36a7"}"#,
                "Execution RPC serves chain 11155111, expected 1",
            ),
            (
                "200 OK",
                r#"{"jsonrpc":"2.0","id":0,"error":{"code":-32000,"message":"API key required"}}"#,
                "Execution RPC check failed",
            ),
            ("200 OK", "<html></html>", "Execution RPC check failed"),
            ("403 Forbidden", page, "Execution RPC check failed"),
        ] {
            let (url, _) = serve_once(status, body);
            let limit = Duration::from_secs(10);
            let error = tauri::async_runtime::block_on(check_execution_rpc(&url, 1, limit))
                .expect_err(expected);
            assert!(error.contains(expected), "{error}");
            assert!(!error.contains("API key required"));
            assert!(error.len() < 400, "{} bytes", error.len());
        }
    }

    #[test]
    fn execution_rpc_check_is_bounded() {
        let (url, _) = stalled_rpc();
        let limit = Duration::from_millis(100);
        let error = tauri::async_runtime::block_on(check_execution_rpc(&url, 1, limit))
            .expect_err("a silent endpoint must fail");
        assert!(error.contains("did not return its chain ID"), "{error}");
    }

    /// A failed start must leave the running client in place, and a bad
    /// execution RPC must fail it before Helios contacts the consensus RPC.
    #[test]
    fn failed_start_keeps_the_running_client() {
        let builder = |consensus_rpc: &str| {
            EthereumClientBuilder::new()
                .network(Network::Mainnet)
                .consensus_rpc(consensus_rpc)
                .data_dir(std::env::temp_dir().join("krome-failed-start"))
        };
        let runtime = HeliosRuntime::new().unwrap();
        let (url, _) = stalled_rpc();
        let client = runtime
            .scope(|| builder(&url).execution_rpc(&url).build())
            .unwrap();
        let running = Arc::new(RunningClient {
            client,
            _runtime: runtime,
        });
        let state = HeliosState(Mutex::new(Some(running.clone())));

        let (consensus_rpc, consensus) = stalled_rpc();
        let start = |execution_rpc: String| {
            tauri::async_runtime::block_on(start_client(
                &state,
                1,
                &execution_rpc,
                builder(&consensus_rpc),
                Duration::from_secs(2),
            ))
            .expect_err("start must fail")
        };

        let error = start(serve_once("401 Unauthorized", "no key").0);
        assert!(error.contains("Execution RPC check failed"), "{error}");
        assert!(consensus.accept().is_err(), "sync started");
        assert!(Arc::ptr_eq(&state.get().unwrap(), &running));

        let error = start(serve_once("200 OK", r#"{"jsonrpc":"2.0","id":0,"result":"0x1"}"#).0);
        assert!(error.contains("did not sync within 2 seconds"), "{error}");
        assert!(consensus.accept().is_ok(), "sync did not start");
        assert!(Arc::ptr_eq(&state.get().unwrap(), &running));
    }

    #[test]
    fn validate_rpc_url_accepts_http_and_https_and_trims() {
        assert_eq!(
            validate_rpc_url("RPC URL", "  https://rpc.example/eth  ").unwrap(),
            "https://rpc.example/eth"
        );
        assert_eq!(
            validate_rpc_url("RPC URL", "http://127.0.0.1:8545").unwrap(),
            "http://127.0.0.1:8545"
        );
        assert_eq!(
            validate_rpc_url("Consensus RPC", DEFAULT_CONSENSUS_RPC).unwrap(),
            DEFAULT_CONSENSUS_RPC
        );
    }

    #[test]
    fn validate_rpc_url_rejects_non_http_and_malformed_inputs() {
        for bad in [
            "",
            "   ",
            "not-a-url",
            "file:///etc/passwd",
            "ftp://example.com/rpc",
            "ws://127.0.0.1:8545",
            "wss://rpc.example",
            "javascript:alert(1)",
            "data:text/plain,hello",
            "http://",
            "https:///no-host",
            "Httpſ://a.example",
            "https:host.example/path://suffix",
        ] {
            let err = validate_rpc_url("RPC URL", bad).expect_err(bad);
            assert_eq!(err, "RPC URL must be a valid http(s) URL");
        }
    }

    /// Property: non-http(s) schemes are always rejected for arbitrary host/path suffixes.
    #[test]
    fn property_non_http_schemes_are_always_rejected() {
        let schemes = [
            "file",
            "ftp",
            "ws",
            "wss",
            "javascript",
            "data",
            "ssh",
            "mailto",
        ];
        let mut x: u64 = 0x517C_C1B7_2722_0A95;
        for scheme in schemes {
            for _ in 0..256 {
                x ^= x << 13;
                x ^= x >> 7;
                x ^= x << 17;
                let candidate = format!("{scheme}://host-{x:x}.example/path");
                assert!(
                    validate_rpc_url("RPC URL", &candidate).is_err(),
                    "must reject {candidate}"
                );
            }
        }
    }
}
