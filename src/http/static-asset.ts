import fs from "node:fs";
import { createHash } from "node:crypto";
import { gzipSync } from "node:zlib";
import type { IncomingMessage, ServerResponse } from "node:http";

/** Compress once per process; revalidate rather than serving stale deployments. */
export function createStaticAsset(file: string, contentType: string): (req: IncomingMessage, res: ServerResponse) => void {
    let asset: { plain: Buffer; gzip: Buffer; digest: string } | null = null;
    return (req, res) => {
        if (!asset) {
            const plain = fs.readFileSync(file);
            asset = { plain, gzip: gzipSync(plain), digest: createHash("sha256").update(plain).digest("hex").slice(0, 24) };
        }
        const encodings = String(req.headers["accept-encoding"] || "").split(",");
        const compressed = encodings.some(value => {
            const [name, ...parameters] = value.trim().split(";");
            const quality = parameters.find(parameter => parameter.trim().startsWith("q="));
            return name === "gzip" && (!quality || Number(quality.trim().slice(2)) > 0);
        });
        const etag = `"${asset.digest}-${compressed ? "gzip" : "plain"}"`;
        const headers = { "Content-Type": contentType, "Cache-Control": "public, max-age=0, must-revalidate", "Vary": "Accept-Encoding", "ETag": etag, "X-Content-Type-Options": "nosniff" };
        const candidates = String(req.headers["if-none-match"] || "").split(",").map(value => value.trim().replace(/^W\//, ""));
        if (candidates.includes(etag) || candidates.includes("*")) {
            res.writeHead(304, headers);
            res.end();
            return;
        }
        const body = compressed ? asset.gzip : asset.plain;
        res.writeHead(200, { ...headers, "Content-Length": body.length, ...(compressed ? { "Content-Encoding": "gzip" } : {}) });
        res.end(body);
    };
}
