import fs from "node:fs";
import path from "node:path";
import type { IncomingMessage, ServerResponse } from "node:http";
import { assetsDir } from "../../paths.js";
let cached: string | null = null;
export function GET(_req: IncomingMessage, res: ServerResponse): void {
    cached ??= fs.readFileSync(path.join(assetsDir, "cozy", "cozy.js"), "utf8");
    res.writeHead(200, { "Content-Type": "text/javascript; charset=utf-8", "Cache-Control": "no-cache" });
    res.end(cached);
}
