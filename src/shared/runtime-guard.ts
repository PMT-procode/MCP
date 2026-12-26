/**
 * Runtime guard.
 *
 * The bridge needs global `fetch`, `AbortSignal.timeout`, `crypto.randomUUID`,
 * and a modern `ws`/MCP SDK — all of which require Node.js 18 or newer. Older
 * runtimes (for example the ancient Node.js that 32-bit emulators such as iSH on
 * iOS can run) fail much later with cryptic errors, so we say it up front.
 */
export const MINIMUM_NODE_MAJOR = 18;

export function nodeMajor(version: string): number {
    const major = Number.parseInt(version.split(".")[0] ?? "", 10);
    return Number.isFinite(major) ? major : Number.NaN;
}

/**
 * Returns a human-readable explanation when the runtime is too old, or null when
 * the version is supported. Kept pure so it can be unit tested.
 */
export function describeUnsupportedRuntime(version: string = process.versions.node): string | null {
    const major = nodeMajor(version);
    if (Number.isNaN(major)) {
        return `[Runtime] Could not parse the Node.js version "${version}". Node.js ${MINIMUM_NODE_MAJOR}+ is required.`;
    }
    if (major >= MINIMUM_NODE_MAJOR) {
        return null;
    }
    return [
        `[Runtime] Node.js ${MINIMUM_NODE_MAJOR}+ is required, but this process is Node.js ${version}.`,
        "  Global fetch, AbortSignal.timeout, and the MCP SDK do not exist on older runtimes.",
        "  Typical cause: a 32-bit x86 emulator (iSH on iOS, some Android chroots) can only run",
        "  Node.js 12-14, because newer Node.js builds use instructions those emulators lack.",
        "  Run the bridge on a supported host instead: Render free tier, an always-free VM,",
        "  a PC/Android device with Termux, or Cloudflare Containers — see docs/free-hosting.md",
        "  and docs/setup-ios-terminal.md.",
    ].join("\n");
}
