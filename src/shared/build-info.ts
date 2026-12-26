/**
 * Which build is actually running.
 *
 * Support conversations keep stalling on "are you on the new code?" — a free host
 * rebuilds on push, but a deploy can silently fail or serve a cached image. These
 * variables are set by most PaaS providers; locally we fall back to "dev".
 */
export function getBuildRevision(): string {
    const raw = process.env.RENDER_GIT_COMMIT
        ?? process.env.GIT_COMMIT
        ?? process.env.COMMIT_SHA
        ?? process.env.SOURCE_VERSION
        ?? process.env.WORKERS_CI_COMMIT_SHA
        ?? "";
    const trimmed = raw.trim();
    if (trimmed.length >= 7)
        return trimmed.slice(0, 7);
    return trimmed || "dev";
}

export function getBuildBranch(): string {
    return (process.env.RENDER_GIT_BRANCH
        ?? process.env.GIT_BRANCH
        ?? process.env.CF_PAGES_BRANCH
        ?? "").trim() || "unknown";
}
