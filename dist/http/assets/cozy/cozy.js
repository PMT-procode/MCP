const $ = id => document.getElementById(id);
const labels = { overview: 'Tổng quan', clients: 'Client của bạn', activity: 'Nhật ký server', performance: 'Hiệu suất', settings: 'Tùy chỉnh' };
const stored = (store, key, fallback = '') => { try { return store.getItem(key) ?? fallback; } catch { return fallback; } };
const save = (store, key, value) => { try { store.setItem(key, value); return true; } catch { return false; } };
const forget = (store, key) => { try { store.removeItem(key); } catch {} };
let token = stored(sessionStorage, 'cozy-token');
let interval = Number(stored(localStorage, 'cozy-refresh', '5000'));
if (![2000, 5000, 10000, 30000].includes(interval)) interval = 5000;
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
let logLimit = Number(stored(localStorage, 'cozy-log-limit', '100'));
if (![50, 100, 250].includes(logLimit)) logLimit = 100;
let logCursor = '';
let requestCount = 0;
let requestErrors = 0;
let responseBytes = 0;
const responseHistory = [];
const renderSignatures = new WeakMap();
let tasks;
try { tasks = JSON.parse(stored(localStorage, 'cozy-tasks', '[]')); } catch { tasks = []; }
if (!Array.isArray(tasks)) tasks = [];
tasks = tasks.filter(task => task && typeof task.text === 'string' && typeof task.id === 'string').slice(0, 100);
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
    requestCount++;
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
    const raw = await response.text();
    const declared = Number(response.headers.get('content-length'));
    responseBytes += Number.isFinite(declared) && declared > 0 ? declared : new TextEncoder().encode(raw).length;
    return JSON.parse(raw);
}
function node(tag, className, text) { const element = document.createElement(tag); if (className) element.className = className; if (text !== undefined) element.textContent = String(text); return element; }
function renderClients(target, items) {
    const signature = JSON.stringify(items.map(client => ({ ...client, lastPollAgeMs: Math.floor((client.lastPollAgeMs || 0) / 10000) })));
    if (renderSignatures.get(target) === signature) return;
    renderSignatures.set(target, signature);
    const fragment = document.createDocumentFragment();
    if (!items.length) {
        const empty = node('div', 'empty');
        empty.append(node('strong', '', 'Khu vườn đang đợi khách'));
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
    const filter = $('client-filter').value;
    renderClients($('client-list'), clients.filter(client =>
        (filter === 'all' || filter === 'active' && client.active || filter === 'stale' && !client.active || filter === 'mobile' && client.mobile)
        && [client.username, client.placeName, client.platform, client.transport].join(' ').toLocaleLowerCase('vi').includes(query)));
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
    renderPerformance();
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
    const signature = JSON.stringify(items);
    if (renderSignatures.get($('log-list')) === signature) return;
    renderSignatures.set($('log-list'), signature);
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
    if (!lastSuccess || $('connection').dataset.state !== 'online') return;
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
            const query = page === 'activity' ? `?logs=1&limit=${logLimit}${logCursor ? `&cursor=${encodeURIComponent(logCursor)}` : ''}` : '';
            const data = await getJson(`/api/workspace${query}`, controller.signal);
            measuredLatency = Math.round(performance.now() - started);
            responseHistory.push(measuredLatency);
            if (responseHistory.length > 30) responseHistory.shift();
            snapshot = data;
            lastSuccess = Date.now();
            uptimeAt = lastSuccess;
            authorizationNeeded = false;
            failures = 0;
            connection('Server đã kết nối', 'online');
            renderSnapshot(data);
            if (page === 'activity' && !document.hidden) {
                if (Array.isArray(data.logs)) { logs = data.logs.slice(0, logLimit); renderLogs(); }
                logCursor = data.logCursor || logCursor;
            }
        } catch (error) {
            if (!document.hidden) {
                requestErrors++;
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
            renderPerformance();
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
    snapshot = null; logs = []; logCursor = ''; renderSignatures.delete($('client-preview')); renderSignatures.delete($('client-list')); lastSuccess = 0; uptimeAt = 0; authorizationNeeded = false;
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
$('client-filter').addEventListener('change', filterClients);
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
function renderPerformance() {
    $('perf-last').textContent = measuredLatency === null ? '—' : `${compact(measuredLatency)} ms`;
    $('perf-avg').textContent = responseHistory.length ? `${compact(responseHistory.reduce((a, b) => a + b, 0) / responseHistory.length)} ms` : '—';
    $('perf-requests').textContent = compact(requestCount);
    $('perf-errors').textContent = compact(requestErrors);
    $('perf-transfer').textContent = `${compact(responseBytes / 1024)} KiB nội dung phản hồi`;
    const maximum = Math.max(1, ...responseHistory);
    const bars = document.createDocumentFragment();
    for (const value of responseHistory) {
        const bar = node('span'); bar.style.height = `${Math.max(3, value / maximum * 100)}%`; bar.title = `${value} ms`; bars.append(bar);
    }
    $('latency-chart').replaceChildren(bars);
    $('latency-chart').setAttribute('aria-label', `${responseHistory.length} lần đo, đơn vị mili giây: ${responseHistory.join(', ')}`);
    if (responseHistory.length) $('latency-range').textContent = `Nhanh nhất ${Math.min(...responseHistory)} ms · chậm nhất ${maximum} ms · ${responseHistory.length} lần đo`;
    const ping = snapshot?.selfPing;
    if (!ping) return;
    $('ping-state').textContent = !ping.enabled ? 'Đang tắt' : ping.running ? 'Đang kiểm tra' : ping.reason === 'request_failed' ? 'Chờ thử lại' : 'Đã bật';
    $('ping-interval').textContent = `${ping.intervalMs / 1000} giây`;
    $('ping-last').textContent = ping.lastAt ? new Date(ping.lastAt).toLocaleTimeString('vi-VN') : 'Chưa gọi';
    $('ping-next').textContent = ping.nextAt ? new Date(ping.nextAt).toLocaleTimeString('vi-VN') : 'Chưa lên lịch';
    $('ping-counts').textContent = `${ping.successes} / ${ping.failures}`;
    $('ping-status').textContent = ping.lastStatus ? `${ping.lastStatus} / ${ping.latencyMs} ms` : '—';
}
function renderTasks() {
    const fragment = document.createDocumentFragment();
    for (const task of tasks) {
        const row = node('li'); const label = node('label'); const checkbox = node('input'); checkbox.type = 'checkbox'; checkbox.checked = Boolean(task.done);
        const title = node('span', task.done ? 'completed' : '', task.text);
        checkbox.addEventListener('change', () => { task.done = checkbox.checked; persistTasks(); });
        label.append(checkbox, title);
        const remove = node('button', '', 'Xóa'); remove.type = 'button'; remove.setAttribute('aria-label', `Xóa việc: ${task.text}`);
        remove.addEventListener('click', () => { tasks = tasks.filter(item => item.id !== task.id); persistTasks(); });
        row.append(label, remove); fragment.append(row);
    }
    $('task-list').replaceChildren(fragment);
    $('task-summary').textContent = `${tasks.filter(task => task.done).length} / ${tasks.length} việc đã xong · lưu trên thiết bị này.`;
}
function persistTasks() { if (!save(localStorage, 'cozy-tasks', JSON.stringify(tasks))) notice('Chưa lưu được việc cần làm trên trình duyệt này.'); renderTasks(); }
$('task-form').addEventListener('submit', event => {
    event.preventDefault(); const text = $('task-input').value.trim();
    if (!text) return;
    if (tasks.length >= 100) return notice('Tối đa 100 việc. Xóa việc cũ để thêm mới.');
    tasks.push({ id: crypto.randomUUID(), text: text.slice(0, 180), done: false }); $('task-input').value = ''; persistTasks();
});
$('density').value = stored(localStorage, 'cozy-density', 'comfortable');
document.body.dataset.density = $('density').value || 'comfortable';
$('density').addEventListener('change', () => { document.body.dataset.density = $('density').value; save(localStorage, 'cozy-density', $('density').value); });
$('log-limit').value = String(logLimit);
$('log-limit').addEventListener('change', () => { logLimit = Number($('log-limit').value); logCursor = ''; save(localStorage, 'cozy-log-limit', String(logLimit)); if (inFlight) rerun = true; else refresh(); });
$('copy-address').addEventListener('click', async () => { try { await navigator.clipboard.writeText(location.origin); notice('Đã sao chép địa chỉ workspace, không kèm token.'); } catch { notice(`Địa chỉ workspace: ${location.origin}`); } });
$('export-clients').addEventListener('click', () => {
    if (!snapshot?.clients?.items.length) return notice('Chưa có client để xuất.');
    const cell = value => { let text = String(value ?? ''); if (/^\s*[=+@-]|^[\t\r\n]/.test(text)) text = `'${text}`; return `"${text.replaceAll('"', '""')}"`; };
    const rows = [['Username', 'Game', 'Platform', 'Transport', 'Status'], ...snapshot.clients.items.map(client => [client.username, client.placeName, client.platform, client.transport, client.active ? 'active' : 'stale'])];
    download('cozy-clients.csv', '\ufeff' + rows.map(row => row.map(cell).join(',')).join('\r\n'), 'text/csv;charset=utf-8');
    notice('Danh sách có tên client. Kiểm tra trước khi chia sẻ.');
});
document.addEventListener('keydown', event => {
    if (event.ctrlKey || event.metaKey || event.altKey || event.repeat || /^(INPUT|TEXTAREA|SELECT)$/.test(event.target?.tagName) || event.target?.isContentEditable) return;
    if (event.key.toLowerCase() === 'r') { event.preventDefault(); if (!inFlight) refresh(); }
    if (event.key === '/') { event.preventDefault(); if (page === 'clients') $('client-search').focus(); else if (page === 'activity') $('log-search').focus(); }
});
renderTasks();
renderPerformance();
navigate();
updateRefreshLabel();
refresh();
