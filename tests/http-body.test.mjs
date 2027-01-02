import assert from 'node:assert/strict';
import { Readable } from 'node:stream';
import { EventEmitter } from 'node:events';
import test from 'node:test';
import { readBody, readJsonBody, HttpBodyError } from '../dist/http/body.js';
import { dispatchHttp, loadRoutes } from '../dist/http/router.js';

test('JSON preserves Vietnamese and emoji split across UTF-8 chunks', async () => {
    const expected = { message: 'Tiếng Việt 😀 · xây dựng' };
    const bytes = Buffer.from(JSON.stringify(expected));
    const req = Readable.from([...bytes].map(byte => Buffer.from([byte])));
    assert.deepEqual(await readJsonBody(req), expected);
});

test('malformed JSON returns a typed client error', async () => {
    await assert.rejects(readJsonBody(Readable.from([Buffer.from('{') ])), error => error instanceof HttpBodyError && error.status === 400);
});

test('interrupted bodies reject rather than waiting indefinitely', async () => {
    const req = new EventEmitter();
    const result = readBody(req);
    req.emit('data', Buffer.from('partial'));
    req.emit('aborted');
    await assert.rejects(result, error => error instanceof HttpBodyError && error.status === 400);
});

test('routing distinguishes missing paths and unsupported methods', async () => {
    await loadRoutes();
    const response = () => ({ status: null, headers: {}, body: '', writeHead(status, headers) { this.status = status; this.headers = headers; }, end(body) { this.body = body; } });
    const missing = response();
    await dispatchHttp({ url: '/not-a-real-dashboard-path', method: 'GET', headers: {} }, missing);
    assert.equal(missing.status, 404);
    assert.deepEqual(JSON.parse(missing.body), { error: 'Not found' });
    const unsupported = response();
    await dispatchHttp({ url: '/health', method: 'PATCH', headers: {} }, unsupported);
    assert.equal(unsupported.status, 405);
    assert.equal(unsupported.headers.Allow, 'GET');
});
