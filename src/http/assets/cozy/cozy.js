const $ = id => document.getElementById(id);
const labels = { overview: 'Tổng quan', clients: 'Client của bạn', activity: 'Nhật ký server', settings: 'Tùy chỉnh' };
const stored = (store, key, fallback = '') => { try { return store.getItem(key) ?? fallback; } catch { return fallback; } };
const save = (store, key, value) => { try { store.setItem(key, value); return true; } catch { return false; } };
const forget = (store, key) => { try { store.removeItem(key); } catch {} };
let token = stored(sessionStorage, 'cozy-token');
let interval = Number(stored(localStorage, 'cozy-refresh', '10000'));
if (![5000, 10000, 30000].includes(interval)) interval = 10000;
let page = 'overview';
let snapshot = null;
let logs = [];
let timer;
let toastTimer;
let inFlight = null;
let controller;
let rerun = false;
let failures = 0;
let blockedUntil = 0;
let authorizationNeeded = false;
let paused = stored(localStorage, 'cozy-paused') === 'true';
let lastSuccess = 0;
let measuredLatency = null;
let uptimeAt = 0;
const compact = value => Number.isFinite(value) ? new Intl.NumberFormat('vi-VN', { maximumFractionDigits: 1 }).format(value) : '—';
const duration = ms => { const seconds = Math.floor(ms / 1000); return seconds < 60 ? `${seconds}s` : seconds < 3600 ? `${Math.floor(seconds / 60)}m` : `${Math.floor(seconds / 3600)}h ${Math.floor(seconds % 3600 / 60)}m`; };
function notice(message) { $('toast').textContent = message; $('toast').hidden = false; clearTimeout(toastTimer); toastTimer = setTimeout(() => { $('toast').hidden = true; }, 4500); }
function connection(message, state = '') { $('connection').textContent = message; $('connection').dataset.state = state; }
function retryDelay(value) {
    if (!value) return 30000;
    const seconds = Number(value);
    if (Number.isFinite(seconds) && seconds >= 0) return Math.min(seconds * 1000, 86400000);
    const date = Date.parse(value);
    return Number.isFinite(date) ? Math.max(1000, Math.min(date - Date.now(), 86400000)) : 30000;
}
async function getJson(path, signal) {
    const headers = token ? { Authorization: `Bearer ${token}` } : {};
    const response = await fetch(path, { headers, signal, cache: 'no-store', redirect: 'error' });
    if (response.status === 429 || response.status === 503) {
        blockedUntil = Date.now() + retryDelay(response.headers.get('Retry-After'));
        throw new Error(response.status === 429 ? 'Server đang giới hạn request. Đang chờ trước khi thử lại.' : 'Server đang khởi động hoặc bận. Sẽ thử lại sau.');
    }
    if (response.status === 401 || response.status === 403) {
        authorizationNeeded = true;
        throw new Error('Cần auth token · mở Tùy chỉnh');
    }
    if (!response.ok) throw new Error(`Server trả lỗi ${response.status}. Sẽ thử lại sau.`);
    return response.json();
}
function node(tag, className, text) { const element = document.createElement(tag); if (className) element.className = className; if (text !== undefined) element.textContent = String(text); return element; }
function renderClients(target, items) {
    const fragment = document.createDocumentFragment();
    if (!items.length) {
        const empty = node('div', 'empty');
        empty.append(node('span', 'empty-icon', '♧'), node('strong', '', 'Khu vườn đang đợi khách'));
        empty.append(node('small', '', 'Chưa có client phù hợp. Kết nối hiện tại sẽ tự xuất hiện ở đây.'));
        fragment.append(empty);
    }
    for (const client of items) {
        const row = node('article', 'client-row');
        const info = node('div', 'client-info');
        info.append(node('strong', '', client.username || 'Client chưa có tên'));
        info.append(node('small', '', [client.placeName || 'Chưa rõ game', client.platform || (client.mobile ? 'Mobile' : 'Desktop'), client.transport || '—'].join(' · ')));
        const age = Number.isFinite(client.lastPollAgeMs) ? ` · ${duration(client.lastPollAgeMs)} trước` : '';
        const pill = node('span', `pill${client.active ? '' : ' stale'}`, client.active ? 'Kết nối' : 'Chờ phản hồi');
        pill.title = `Lần polling cuối${age || ': không có dữ liệu'}`;
        row.append(node('span', 'client-avatar', (client.username || 'C').slice(0, 1).toUpperCase()), info, pill);
        fragment.append(row);
    }
    target.replaceChildren(fragment);
}
function filterClients() {
    const query = $('client-search').value.toLocaleLowerCase('vi').trim();
    const clients = snapshot?.clients?.items || [];
    renderClients($('client-list'), clients.filter(client => [client.username, client.placeName, client.platform, client.transport].join(' ').toLocaleLowerCase('vi').includes(query)));
}
function updateRefreshLabel() { $('health-refresh').textContent = paused ? 'Đã tạm dừng' : authorizationNeeded ? 'Cần đăng nhập' : `${interval / 1000} giây / lần`; }
function renderSnapshot(data) {
    const count = data.clients?.count ?? 0;
    $('stat-clients').textContent = compact(count);
    $('nav-count').textContent = compact(count);
    $('stat-client-note').textContent = count ? 'Một khu vườn có bạn đồng hành' : 'Sẵn sàng đón kết nối mới';
    $('stat-latency').textContent = `${compact(measuredLatency)} ms`;
    $('stat-memory').textContent = `${compact(data.server?.memoryMb)} MB`;
    $('stat-uptime').textContent = duration(data.server?.uptimeMs || 0);
    $('stat-build').textContent = `Build ${data.server?.revision || '—'} · Node ${data.server?.node || '—'}`;
    $('health-server').textContent = 'Đang hoạt động';
    $('health-auth').textContent = data.server?.auth === 'enabled' ? 'Đã bật' : 'Chưa bật';
    $('health-errors').textContent = compact(data.errors?.count ?? 0);
    renderClients($('client-preview'), (data.clients?.items || []).slice(0, 3));
    filterClients();
    updateClock();
    updateRefreshLabel();
}
function redact(value) {
    let output = String(value ?? '');
    if (token) output = output.split(token).join('[đã che]');
    return output.replace(/(Bearer\s+)[^\s"',;]+/gi, '$1[đã che]')
        .replace(/((?:api[_-]?key|auth[_-]?token|access[_-]?token|password|secret|token)\s*["']?\s*[:=]\s*["']?)[^\s"'&,;}]+/gi, '$1[đã che]')
        .replace(/\bsk-[A-Za-z0-9_-]{8,}/g, '[đã che]');
}
function filteredLogs() {
    const query = $('log-search').value.toLocaleLowerCase('vi');
    const level = $('log-level').value;
    return logs.filter(log => (level === 'all' || log.level === level) && redact(log.message).toLocaleLowerCase('vi').includes(query));
}
function renderLogs() {
    const items = filteredLogs();
    const fragment = document.createDocumentFragment();
    for (const log of items) {
        const row = node('article', 'log-row');
        row.dataset.level = log.level;
        const date = new Date(log.timestamp);
        const time = node('time', '', Number.isNaN(date.getTime()) ? '—' : date.toLocaleTimeString('vi-VN'));
        if (!Number.isNaN(date.getTime())) { time.dateTime = date.toISOString(); time.title = date.toLocaleString('vi-VN'); }
        row.append(time, node('span', 'level', log.level), node('pre', '', redact(log.message)));
        fragment.append(row);
    }
    if (!items.length) fragment.append(node('p', 'empty', logs.length ? 'Không có dòng nào khớp bộ lọc.' : 'Chưa có nhật ký trong lần tải này.'));
    $('log-list').replaceChildren(fragment);
    $('log-summary').textContent = `${items.length} / ${logs.length} dòng · token phổ biến được che tự động; kiểm tra lại trước khi chia sẻ.`;
}
function updateClock() {
    if (!lastSuccess) return;
    const age = Date.now() - lastSuccess;
    $('last-update').textContent = `Cập nhật ${duration(age)} trước${age > interval * 3 ? ' · dữ liệu có thể đã cũ' : ''}`;
    $('footer-status').textContent = `Lần đồng bộ ${new Date(lastSuccess).toLocaleTimeString('vi-VN')}`;
    if (snapshot && uptimeAt) $('stat-uptime').textContent = duration((snapshot.server?.uptimeMs || 0) + Date.now() - uptimeAt);
}
function schedule() {
    clearTimeout(timer);
    if (paused || document.hidden || authorizationNeeded) return;
    const delay = Math.max(Math.min(60000, interval * Math.pow(2, Math.min(failures, 3))), blockedUntil - Date.now());
    timer = setTimeout(() => refresh(), Math.min(Math.max(1000, delay), 86400000));
}
async function refresh() {
    if (inFlight) return inFlight;
    clearTimeout(timer);
    if (document.hidden) return;
    if (Date.now() < blockedUntil) { connection(`Đang chờ · ${duration(blockedUntil - Date.now())}`, 'error'); schedule(); return; }
    $('refresh').disabled = true;
    controller = new AbortController();
    const timeout = setTimeout(() => controller.abort('timeout'), 12000);
    inFlight = (async () => {
        try {
            const started = performance.now();
            const data = await getJson('/api/diagnostics', controller.signal);
            measuredLatency = Math.round(performance.now() - started);
            snapshot = data;
            lastSuccess = Date.now();
            uptimeAt = lastSuccess;
            authorizationNeeded = false;
            failures = 0;
            renderSnapshot(data);
            connection('Server đã kết nối', 'online');
            if (page === 'activity' && !document.hidden) {
                const result = await getJson('/api/server-logs?limit=100', controller.signal);
                logs = Array.isArray(result.logs) ? result.logs.slice(0, 100) : [];
                renderLogs();
            }
        } catch (error) {
            if (!document.hidden) {
                failures = Math.min(failures + 1, 3);
                const message = controller.signal.aborted ? 'Server phản hồi chậm · sẽ thử lại' : error.message || 'Chưa thể kết nối';
                connection(authorizationNeeded ? 'Cần auth token' : 'Chờ kết nối lại', 'error');
                $('health-server').textContent = authorizationNeeded ? 'Cần auth token' : 'Chưa kết nối';
                $('last-update').textContent = `${message}${lastSuccess ? ' · đang giữ dữ liệu cũ' : ''}`;
                $('footer-status').textContent = message;
                if (authorizationNeeded) $('token-feedback').textContent = 'Nhập MCP_AUTH_TOKEN đúng như cấu hình trên Render để xem dữ liệu.';
                if (!snapshot) {
                    $('client-preview').replaceChildren(node('p', 'empty', message));
                    $('client-list').replaceChildren(node('p', 'empty', message));
                }
            }
        } finally {
            clearTimeout(timeout);
            inFlight = null;
            $('refresh').disabled = false;
            updateRefreshLabel();
            if (rerun && !document.hidden && !authorizationNeeded && Date.now() >= blockedUntil) { rerun = false; refresh(); }
            else { rerun = false; schedule(); }
        }
    })();
    return inFlight;
}
function navigate() {
    const key = location.hash.slice(1);
    const previous = page;
    page = Object.hasOwn(labels, key) ? key : 'overview';
    document.querySelectorAll('[data-page]').forEach(element => { element.hidden = element.id !== page; });
    document.querySelectorAll('[data-nav]').forEach(link => { const active = link.dataset.nav === page; link.classList.toggle('active', active); if (active) link.setAttribute('aria-current', 'page'); else link.removeAttribute('aria-current'); });
    $('page-label').textContent = labels[page];
    document.title = `${labels[page]} · Cozy Craft`;
    if (page === 'activity' && previous !== page && !authorizationNeeded) { if (inFlight) rerun = true; else refresh(); }
}
function download(filename, content, type) {
    const url = URL.createObjectURL(new Blob([content], { type }));
    const link = node('a'); link.href = url; link.download = filename; link.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
}
$('export').addEventListener('click', () => {
    if (!snapshot) return notice('Chưa có dữ liệu để xuất. Kết nối server trước nhé.');
    const { server, clients, metrics, errors } = snapshot;
    // Deliberately omit client identities, raw logs, route messages and tokens.
    const report = { exportedAt: new Date().toISOString(), observedAt: new Date(lastSuccess).toISOString(), server: { mode: server.mode, auth: server.auth, uptimeMs: server.uptimeMs, memoryMb: server.memoryMb, node: server.node, revision: server.revision }, clientCount: clients.count, handlerErrors: errors.count, metrics: { calls: metrics.calls, errors: metrics.errors, inFlight: metrics.inFlight, p50Ms: metrics.p50Ms, p95Ms: metrics.p95Ms }, dashboardRoundTripMs: measuredLatency };
    download('cozy-diagnostics.json', JSON.stringify(report, null, 2), 'application/json');
    notice('Đã xuất báo cáo, không kèm danh tính client hay log thô.');
});
$('download-logs').addEventListener('click', () => {
    if (!logs.length) return notice('Chưa có nhật ký để tải.');
    download('cozy-server-logs.txt', filteredLogs().map(log => `${log.timestamp} [${log.level}] ${redact(log.message)}`).join('\n'), 'text/plain;charset=utf-8');
    notice('Đã che token phổ biến. Kiểm tra nội dung trước khi chia sẻ.');
});
$('connection-form').addEventListener('submit', event => {
    event.preventDefault(); token = $('token').value.trim();
    save(sessionStorage, 'cozy-token', token);
    authorizationNeeded = false; failures = 0;
    $('token-feedback').textContent = 'Đã lưu trong phiên tab. Đang kiểm tra kết nối…';
    if (inFlight) { rerun = true; controller.abort(); } else refresh();
});
$('forget-token').addEventListener('click', () => {
    token = ''; forget(sessionStorage, 'cozy-token'); $('token').value = '';
    snapshot = null; logs = []; lastSuccess = 0; uptimeAt = 0; authorizationNeeded = false;
    ['stat-clients', 'stat-latency', 'stat-memory', 'stat-uptime', 'nav-count', 'health-auth', 'health-errors'].forEach(id => { $(id).textContent = '—'; });
    $('stat-build').textContent = 'Phiên bản —';
    $('stat-client-note').textContent = 'Đang chờ dữ liệu';
    $('client-preview').replaceChildren(); $('client-list').replaceChildren(); renderLogs();
    $('token-feedback').textContent = 'Đã quên token và xóa dữ liệu đang hiển thị.';
    if (inFlight) { rerun = true; controller.abort(); } else refresh();
});
$('refresh').addEventListener('click', () => { authorizationNeeded = false; refresh(); });
$('refresh-rate').value = String(interval);
$('refresh-rate').addEventListener('change', () => { interval = Number($('refresh-rate').value); save(localStorage, 'cozy-refresh', String(interval)); updateRefreshLabel(); schedule(); });
$('pause-refresh').checked = paused;
$('pause-refresh').addEventListener('change', () => { paused = $('pause-refresh').checked; save(localStorage, 'cozy-paused', String(paused)); updateRefreshLabel(); schedule(); notice(paused ? 'Đã tạm dừng. Vẫn có thể bấm làm mới.' : 'Đã bật tự làm mới.'); });
$('notes').value = stored(localStorage, 'cozy-notes');
$('notes').addEventListener('input', () => { $('notes-feedback').textContent = save(localStorage, 'cozy-notes', $('notes').value) ? 'Đã lưu trên thiết bị này.' : 'Trình duyệt không cho lưu. Ghi chú chỉ còn trong tab này.'; });
$('token').value = token;
$('client-search').addEventListener('input', filterClients);
$('log-search').addEventListener('input', renderLogs);
$('log-level').addEventListener('change', renderLogs);
window.addEventListener('hashchange', navigate);
window.addEventListener('online', () => { if (!paused && !authorizationNeeded) refresh(); });
document.addEventListener('visibilitychange', () => {
    clearTimeout(timer);
    if (document.hidden) controller?.abort();
    else { updateClock(); if (!paused && !authorizationNeeded) { if (inFlight) rerun = true; else refresh(); } }
});
setInterval(() => { if (!document.hidden) updateClock(); }, 1000);
navigate();
updateRefreshLabel();
refresh();
