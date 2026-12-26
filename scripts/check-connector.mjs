#!/usr/bin/env node
/**
 * Connector doctor: checks that a deployed bridge is ready to be added as a
 * ChatGPT / Claude remote MCP connector, and prints the exact reason when it is
 * not. Read-only apart from one throwaway OAuth client registration.
 *
 * Usage:
 *   node scripts/check-connector.mjs https://roblox-mcp-e17b.onrender.com
 *   node scripts/check-connector.mjs https://host <MCP_AUTH_TOKEN>
 *
 * Exit code 0 = ready, 1 = a check failed (the failing line says what to fix).
 */

const args = process.argv.slice(2).filter((arg) => !arg.startsWith("-"));
const rawUrl = args[0] ?? "http://localhost:16384";
const token = args[1] ?? process.env.MCP_AUTH_TOKEN ?? "";

const base = rawUrl.replace(/\/+$/, "").replace(/\/mcp$/, "");
const isLocal = /^https?:\/\/(localhost|127\.0\.0\.1)/.test(base);

let failures = 0;
const results = [];

function pass(label, detail = "") {
    results.push(`  [ OK ] ${label}${detail ? ` — ${detail}` : ""}`);
}

function fail(label, detail, hint) {
    failures += 1;
    results.push(`  [FAIL] ${label}${detail ? ` — ${detail}` : ""}`);
    if (hint)
        results.push(`         → ${hint}`);
}

function warn(label, detail, hint) {
    results.push(`  [warn] ${label}${detail ? ` — ${detail}` : ""}`);
    if (hint)
        results.push(`         → ${hint}`);
}

function info(line) {
    results.push(`         ${line}`);
}

async function getJson(path) {
    const response = await fetch(`${base}${path}`, {
        headers: { "User-Agent": "roblox-mcp-connector-doctor" },
        redirect: "manual",
    });
    const text = await response.text();
    let json;
    try {
        json = JSON.parse(text);
    }
    catch {
        json = undefined;
    }
    return { status: response.status, text, json };
}

function parseJsonRpc(body) {
    const trimmed = body.trim();
    if (trimmed.startsWith("{"))
        return JSON.parse(trimmed);
    for (const line of trimmed.split("\n")) {
        if (!line.startsWith("data:"))
            continue;
        try {
            return JSON.parse(line.slice(5).trim());
        }
        catch {
            // keep looking
        }
    }
    throw new Error(`unparseable JSON-RPC response: ${body.slice(0, 160)}`);
}

async function main() {
    results.push(`Connector doctor — ${base}`);

    // 1. Reachability + auth state
    try {
        const health = await getJson("/health");
        if (health.status !== 200 || health.json?.status !== "ok") {
            fail("GET /health", `status ${health.status}`, "the server is not running or the URL is wrong. On Render free, sleep + cold start can take ~1 minute — retry.");
        }
        else {
            pass("GET /health", `auth=${health.json.auth}, role=${health.json.role ?? "?"}`);
            if (health.json.auth !== "enabled")
                fail("MCP_AUTH_TOKEN", "auth disabled — the server is public", "set MCP_AUTH_TOKEN on the host and restart; anyone with the URL can drive Roblox otherwise.");
            else
                pass("auth enabled", "connectors must supply the token");
        }
    }
    catch (error) {
        fail("GET /health", error.message, "DNS/TLS problem or the host is asleep. Open the URL in a browser first.");
    }

    // 2. HTTPS (ChatGPT and Claude connect from their cloud, not from your device)
    if (isLocal) {
        warn("public HTTPS URL", base, "this is a local address; ChatGPT/Claude cannot reach it. Everything below still validates the server itself. Deploy to Render/Tunnel/free VM (or use the dashboard /ai chat).");
    }
    else if (!base.startsWith("https://")) {
        fail("public HTTPS URL", base, "must be https://, not http://");
    }
    else {
        pass("public HTTPS URL");
    }

    // 3. OAuth discovery
    let metadata;
    try {
        const protectedResource = await getJson("/.well-known/oauth-protected-resource/mcp");
        if (protectedResource.status === 200 && protectedResource.json?.resource) {
            const resource = String(protectedResource.json.resource);
            pass("protected-resource metadata", `resource=${resource}`);
            if (new URL(resource).host !== new URL(base).host) {
                fail("resource host", resource, `metadata points at a different host. Set PUBLIC_BASE_URL=${base} (or unset it) and redeploy.`);
            }
            const scopes = protectedResource.json.scopes_supported ?? [];
            if (scopes.includes("offline_access"))
                pass("offline_access advertised", "ChatGPT keeps the connection alive across token expiry");
            else
                fail("offline_access advertised", `scopes=${JSON.stringify(scopes)}`, "upgrade the deployment: ChatGPT may drop the connector when the access token expires.");
        }
        else {
            fail("GET /.well-known/oauth-protected-resource/mcp", `status ${protectedResource.status}`, "OAuth is off (no MCP_AUTH_TOKEN?) or the deployment is older than main. Redeploy the latest commit.");
        }

        const server = await getJson("/.well-known/oauth-authorization-server");
        metadata = server.json;
        if (server.status === 200 && metadata?.authorization_endpoint) {
            pass("authorization-server metadata", `issuer=${metadata.issuer}`);
            for (const field of ["authorization_endpoint", "token_endpoint", "registration_endpoint"]) {
                if (metadata[field])
                    pass(field.replace(/_/g, " "), metadata[field]);
                else
                    fail(field.replace(/_/g, " "), "missing", "redeploy the latest main; ChatGPT needs dynamic client registration.");
            }
            const pkce = metadata.code_challenge_methods_supported ?? [];
            if (pkce.includes("S256"))
                pass("PKCE S256");
            else
                fail("PKCE S256", JSON.stringify(pkce), "ChatGPT requires code_challenge_method=S256.");
            const grants = metadata.grant_types_supported ?? [];
            if (grants.includes("refresh_token"))
                pass("refresh_token grant");
            else
                fail("refresh_token grant", JSON.stringify(grants), "without refresh tokens ChatGPT re-prompts for authorization hourly.");
        }
        else {
            fail("GET /.well-known/oauth-authorization-server", `status ${server.status}`, "same cause as above: OAuth disabled or stale deployment.");
        }
    }
    catch (error) {
        fail("OAuth discovery", error.message, "the host is unreachable or returns HTML instead of JSON (wrong path / wrong service).");
    }

    // 4. Dynamic client registration + authorize page
    if (metadata?.registration_endpoint) {
        try {
            const response = await fetch(metadata.registration_endpoint, {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({
                    client_name: "Roblox MCP connector doctor",
                    redirect_uris: ["https://chatgpt.com/connector_platform_oauth_redirect"],
                }),
            });
            const body = await response.json().catch(() => ({}));
            if (response.ok && body.client_id)
                pass("dynamic client registration", body.client_id);
            else
                fail("dynamic client registration", `status ${response.status} ${JSON.stringify(body).slice(0, 120)}`, "ChatGPT cannot register itself; check the server logs.");
        }
        catch (error) {
            fail("dynamic client registration", error.message);
        }
    }

    // 5. MCP handshake + tool annotations
    if (token) {
        try {
            const init = await fetch(`${base}/mcp?token=${encodeURIComponent(token)}`, {
                method: "POST",
                headers: { Accept: "application/json, text/event-stream", "Content-Type": "application/json" },
                body: JSON.stringify({
                    jsonrpc: "2.0",
                    id: 1,
                    method: "initialize",
                    params: {
                        protocolVersion: "2025-11-25",
                        capabilities: {},
                        clientInfo: { name: "connector-doctor", version: "1.0.0" },
                    },
                }),
            });
            if (init.status === 401) {
                fail("MCP initialize", "401 Unauthorized", "the token argument does not match MCP_AUTH_TOKEN on the host (watch for leading zeros and stray spaces).");
            }
            else if (init.status !== 200) {
                fail("MCP initialize", `status ${init.status}`);
            }
            else {
                pass("MCP initialize");
                const sessionId = init.headers.get("mcp-session-id");
                const list = await fetch(`${base}/mcp?token=${encodeURIComponent(token)}`, {
                    method: "POST",
                    headers: {
                        Accept: "application/json, text/event-stream",
                        "Content-Type": "application/json",
                        ...(sessionId ? { "mcp-session-id": sessionId } : {}),
                    },
                    body: JSON.stringify({ jsonrpc: "2.0", id: 2, method: "tools/list", params: {} }),
                });
                const tools = parseJsonRpc(await list.text())?.result?.tools ?? [];
                if (tools.length === 0) {
                    fail("tools/list", "no tools returned", "the bridge is up but the tool registry is empty — redeploy the latest main.");
                }
                else {
                    const readOnly = tools.filter((tool) => tool.annotations?.readOnlyHint === true).length;
                    const unannotated = tools.filter((tool) => typeof tool.annotations?.readOnlyHint !== "boolean");
                    pass("tools/list", `${tools.length} tools (${readOnly} read-only)`);
                    if (unannotated.length > 0) {
                        fail("readOnlyHint annotations", `${unannotated.length} tools missing the hint`, `ChatGPT treats them as write actions: ${unannotated.map((t) => t.name).slice(0, 5).join(", ")}`);
                    }
                    else {
                        pass("readOnlyHint on every tool", "read tools run without a confirmation prompt");
                    }
                }
            }
        }
        catch (error) {
            fail("MCP handshake", error.message);
        }
    }
    else {
        info("No token given: skipping the MCP handshake. Re-run with the token to verify /mcp and the tool list.");
    }

    // 6. Roblox side is not visible from here — remind the operator.
    info("A Roblox client must be attached separately: BridgeURL + MCP_AUTH_TOKEN in the executor, then list-clients.");

    process.stdout.write(`${results.join("\n")}\n`);
    if (failures === 0) {
        process.stdout.write(`\nReady: add ${base}/mcp as a custom MCP server in ChatGPT (auth: OAuth).\n`);
        return 0;
    }
    process.stdout.write(`\n${failures} check(s) failed. Fix the lines marked [FAIL] and run again.\n`);
    return 1;
}

main().then((code) => {
    process.exitCode = code;
}).catch((error) => {
    console.error(`[doctor] ${error.stack || error.message}`);
    process.exitCode = 1;
});
