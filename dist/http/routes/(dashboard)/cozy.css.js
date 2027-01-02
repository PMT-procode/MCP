import path from "node:path";
import { assetsDir } from "../../paths.js";
import { createStaticAsset } from "../../static-asset.js";
export const GET = createStaticAsset(path.join(assetsDir, "cozy", "cozy.css"), "text/css; charset=utf-8");
