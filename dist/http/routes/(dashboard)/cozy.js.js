import fs from "node:fs";
import path from "node:path";
import { assetsDir } from "../../paths.js";
let cached = null;
export function GET(_req, res) {
    cached ??= fs.readFileSync(path.join(assetsDir, "cozy", "cozy.js"), "utf8");
    res.writeHead(200, { "Content-Type": "text/javascript; charset=utf-8", "Cache-Control": "no-cache" });
    res.end(cached);
}
