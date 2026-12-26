# Cách dùng — hướng dẫn nhanh (tiếng Việt)

Toàn bộ luồng chỉ có 3 mảnh, và cả 3 phải trỏ về **cùng một URL**:

```
Roblox (executor)  ──WS/HTTP──►  Bridge (server này)  ◄──MCP──  AI client (Claude, Cursor, /ai)
```

Mảnh thứ nhất là script bạn dán vào executor, mảnh thứ hai là server đang chạy
(Render / Tunnel / máy bạn), mảnh thứ ba là AI.

## 0. Bạn cần có trước

| Thứ | Ghi chú |
| --- | --- |
| URL của bridge | `https://<ten>.onrender.com` (Render free) hoặc `https://xxx.trycloudflare.com` (Tunnel) hoặc `http://localhost:16384` (máy bạn). Xem [Free Hosting](free-hosting.md) |
| `MCP_AUTH_TOKEN` | Chuỗi random bạn tự đặt, đã set trong env của server. Chưa set = server public |
| Executor | Delta / CodeX / VegaX / Wave / MacSploit… cần `loadstring` + `request` |
| AI client | Claude (web/app), Cursor, Claude Code, hoặc chat có sẵn tại `<URL>/ai` |

## 1. Kiểm tra server sống

Mở trên trình duyệt:

```text
<URL>/health
```

Phải thấy JSON kiểu:

```json
{ "status": "ok", "role": "primary", "startedAt": 1735000000000, "uptimeMs": 12400, "auth": "enabled" }
```

- `auth: "disabled"` → bạn chưa set `MCP_AUTH_TOKEN`, ai biết URL cũng điều khiển được.
- Không mở được → Render free đang ngủ: chờ ~1 phút rồi tải lại (cold start).

## 2. Dán loader vào executor (phía Roblox)

Vào game trước, rồi dán vào executor (hoặc để trong Auto Execute):

```lua
getgenv().BridgeURL = "https://<ten>.onrender.com"   -- KHÔNG có dấu / ở cuối
getgenv().MCP_AUTH_TOKEN = "<đúng token trong env>"  -- LUÔN có ngoặc kép
loadstring(game:HttpGet(getgenv().BridgeURL .. "/mobile-connector.luau"))()
```

> **Token luôn phải đặt trong ngoặc kép.** Viết `MCP_AUTH_TOKEN = 04102012`
> (không ngoặc) thì Lua đọc thành **số** `4102012` — mất số `0` đầu, header thành
> `Bearer 4102012` ≠ token server `04102012` → **401**. Loader bản mới có in cảnh
> báo khi gặp token không phải string.

Nếu server ở máy bạn: `getgenv().BridgeURL = "localhost:16384"`.

Bản có bắt lỗi + gợi ý khi server đang ngủ (Render free), dùng khi lần đầu chạy:

```lua
getgenv().BridgeURL = "https://<ten>.onrender.com"
getgenv().MCP_AUTH_TOKEN = "<token>"
local ok, err = pcall(function()
    loadstring(game:HttpGet(getgenv().BridgeURL .. "/mobile-connector.luau"))()
end)
if not ok then
    warn("[MCP] nạp connector thất bại: " .. tostring(err))
    warn("[MCP] server ngủ? Mở " .. getgenv().BridgeURL .. "/health bằng trình duyệt đợi ~1 phút rồi chạy lại.")
end
```

Kiểm tra URL trước khi dán (trên điện thoại cũng được): mở
`https://<ten>.onrender.com/mobile-connector.luau` — phải thấy code Luau, không phải
trang lỗi. Dán URL **trần**, đừng để dính `[ ]` hay `( )` do tự động format.

Dấu hiệu thành công: console executor in ra
`[Mobile MCP] Connected! Client ID: ...`, và

- mở dashboard `<URL>/` → client Roblox của bạn hiện trong danh sách;
- hoặc để AI gọi tool `list-clients`.

Kiểm tra token đang dùng trong executor (dán riêng dòng này nếu nghi 401):

```lua
print(tostring(getgenv().MCP_AUTH_TOKEN), #tostring(getgenv().MCP_AUTH_TOKEN))
```

Nếu chuỗi in ra khác token trong env Render (nhất là thiếu số `0` đầu) thì sửa lại
dòng gán cho có ngoặc kép.

> Chạy lại script lần 2 sẽ không nhân đôi kết nối — loader tự bỏ qua nếu đã nạp
> (`getgenv().MCP_Loaded`). Muốn nạp lại: `getgenv().MCP_Loaded = nil` rồi chạy lại.

## 3. Nối AI client

### Claude (web / app) — dùng OAuth, không dán `?token=`

1. Claude → **Customize → Connectors → + → Add custom connector**.
2. URL: `https://<ten>.onrender.com/mcp` (chỉ vậy, không thêm gì).
3. OAuth Client ID / Secret: **để trống**.
4. Bấm **Connect** → trang authorize hiện ra → nhập đúng `MCP_AUTH_TOKEN` → **Authorize**.
5. Trong cuộc hội thoại: **+ → Connectors → bật Roblox MCP**.

Chi tiết + bảng lỗi: [Claude Remote Connector Guide](claude-connector.md).

### ChatGPT (chỉ bản web, cần gói trả phí)

- **Free/Go: KHÔNG thêm được custom MCP server** → dùng chat có sẵn `<URL>/ai`.
- Plus/Pro: **Plugins → + → Add custom MCP server**, URL `https://<host>/mcp`,
  auth **OAuth**, tick cảnh báo → *Create as a plugin* → authorize bằng
  `MCP_AUTH_TOKEN`. Plus/Pro thường chỉ chạy được tool **read-only**
  (`list-clients`, `get-game-info`, `script-grep`…); `execute` có thể bị chặn.
- Bản app điện thoại **chỉ có danh mục plugin dựng sẵn** (Marketing, Legal, Ahrefs,
  monday.com…) — không có mục "Add custom MCP server" và Roblox MCP sẽ **không bao giờ**
  hiện ở đó. Trên iPhone: **Safari → `chatgpt.com/plugins`** (nếu nó đòi mở app: bấm
  **aA → Request Desktop Website** rồi tải lại) → tạo ở đó. Sau khi cài, dùng plugin
  trong app bằng `@` vẫn được.

- **Business / Enterprise / Edu:** chỉ **Owner/Admin** tạo plugin: Admin console →
  **Plugins → Add → Create MCP plugin** → URL `/mcp` + auth **OAuth** → *Scan tools*
  → authorize → **Publish**; thành viên chỉ cần cài plugin rồi gõ `@`. Đây là nhóm gói
  duy nhất OpenAI ghi là hỗ trợ **đủ write tool** (`execute`, `remote-spy`…), mỗi lần
  ghi vẫn hỏi xác nhận.

Đầy đủ (bảng gói, từng bước cho workspace, fallback `?token=`, troubleshoot): [ChatGPT Connector Guide](chatgpt-connector.md).

### Cursor / Claude Code / client tự cấu hình header

```json
{
  "mcpServers": {
    "roblox": {
      "url": "https://<ten>.onrender.com/mcp",
      "headers": { "Authorization": "Bearer <token>" }
    }
  }
}
```

Client không gửi được header (một số bản web) thì dùng query param:
`https://<ten>.onrender.com/mcp?token=<token>`.

### Không cài gì cả — chat có sẵn

Mở `<URL>/ai`, nhập API key Anthropic-compatible (hoặc dùng endpoint bạn có), chat
ngay trong dashboard. Ảnh screenshot được truyền cho AI dưới dạng vision.

## 4. Dùng thật — vài câu lệnh mẫu

Nói với AI bằng tiếng Việt, nó tự chọn tool:

| Bạn nói | Tool chạy bên dưới |
| --- | --- |
| "Có client Roblox nào đang kết nối không?" | `list-clients` |
| "Game này tên gì, PlaceId bao nhiêu?" | `get-game-info` |
| "Cho tôi xem toàn bộ script trong `ReplicatedStorage`" | `get-descendants-tree`, `script-sources` |
| "Tìm script nào có chữ `Kick`" | `script-grep` |
| "Đọc nội dung script `ServerScriptService.Main`" | `get-script-content` |
| "Chạy đoạn code này: `print(game.PlaceId)`" | `execute` |
| "Tốc độ đi của nhân vật là bao nhiêu?" | `execute` / `get-player-state` |
| "Chụp màn hình game cho tôi xem" | `client-screenshot` (hoặc `screenshot-window` trên Windows) |
| "Bật spy remote, log mọi RemoteEvent 30 giây" | `remote-spy` |
| "Game này có anti-cheat gì?" | `scan-anticheat` |
| "Bấm nút `Play` trong GUI" | `click-button` / `type-text-box` |

Nguyên tắc an toàn: bắt đầu bằng tool **chỉ đọc** (`list-clients`, `get-game-info`,
`script-sources`), rồi mới cho phép `execute`. Trong Claude, đặt `execute` /
`execute-file` / remote spy thành **Ask every time**.

## 5. Chạy bridge ở máy bạn (tuỳ chọn)

```bash
npm ci && npm run build
node dist/index.js --http          # http://localhost:16384, stdio nếu bỏ --http
docker compose up -d               # hoặc bằng Docker
```

- `node dist/index.js` (không `--http`) = chế độ **stdio** cho Claude Desktop/Cursor
  chạy local: xem [Claude Desktop](setup-claude-desktop.md), [Cursor](setup-cursor.md).
- `--http` = mở cổng 16384 để Roblox + AI từ xa cùng vào.
- `npm run install:harnesses` = installer tương tác (cần Bun), tự ghi config client
  và in loader cho bạn.
- Cần Node ≥ 18; máy cũ hơn sẽ dừng ngay với thông báo (xem [iOS Terminal](setup-ios-terminal.md)).

## 6. Lỗi thường gặp

| Triệu chứng | Nguyên nhân | Xử lý |
| --- | --- | --- |
| `401 Unauthorized` | token trong client ≠ env server, dính space khi copy, hoặc **thiếu ngoặc kép** trong Lua (mất số 0 đầu) | So lại từng ký tự; `print(getgenv().MCP_AUTH_TOKEN)` trong executor phải in ra **đúng** chuỗi token |
| Connector "Connected" nhưng AI báo không có client | Roblox chưa nạp loader, hoặc `BridgeURL` sai host | Chạy lại loader; mở `<URL>/` xem client có hiện không |
| Loader báo lỗi HTTP trong executor | URL thiếu `https://`, hoặc server đang ngủ | Thêm scheme; chờ cold start rồi chạy lại |
| Executor mobile không có WebSocket | Delta/CodeX một số bản thiếu `WebSocket` | Loader tự fallback sang polling, chỉ chậm hơn |
| Trang `/` trắng | Đang deploy dở / thiếu asset | Mở `/health` trước; xem log của host |
| Mọi tool đều timeout | iOS suspend app, hoặc máy host sleep | Giữ app foreground; dùng host không sleep |
| ChatGPT báo `-32603: Internal error` sau khi đã cập nhật | (1) server còn chạy **build cũ**, (2) **tool snapshot** của ChatGPT cũ, (3) session cũ sau restart | (1) `/status` → thẻ Tools phải = **33**; ít hơn → Render **Manual Deploy → Clear build cache**; (2) admin console → Plugins → app → **Tool control → Refresh**; (3) cứ gọi lại, ChatGPT tự tạo session mới. Chi tiết: [ChatGPT guide](chatgpt-connector.md#-32603-internal-error-from-chatgpt) |
| AI nói "không tìm thấy client" dù executor vẫn mở | Registry nằm trong RAM của process; restart/ngủ là mất, connector phải đăng ký lại | Xem `/status` → Clients; chạy lại loader (`getgenv().MCP_Loaded = nil` rồi load) → gọi `list-clients` |
| Tool báo `Internal error` / `internal_error` | Trước đây handler throw thì SDK trả `-32603` trống rỗng | Bản mới bọc mọi tool: lỗi giờ ghi rõ tên tool + nguyên nhân. Xem thêm `<URL>/status` và `/api/diagnostics` để biết client còn sống hay không |
| ChatGPT trả "Không thể hiển thị phản hồi này" + link *Quyền truy cập tin cậy* | Policy an ninh mạng của OpenAI (executor/remote spy đọc như tool tấn công), **không phải lỗi connector** | Hỏi bằng tool read-only trước (`list-clients`, `get-game-info`), nói rõ đây là game/client của bạn, tránh chữ "bypass/hook/evade". Bước ghi chuyển sang `<URL>/ai`, Claude hoặc Cursor. Chi tiết: [ChatGPT guide](chatgpt-connector.md#không-thể-hiển-thị-phản-hồi-này--i-cant-show-this-response-cyber-policy) |
| Không thấy plugin Roblox MCP trong ChatGPT | Chưa **Install**, còn **Draft**, tạo ở personal settings, hoặc không phải Owner/Admin | Kiểm 4 nơi: `chatgpt.com/plugins`, admin.openai.com → Plugins → *Enabled* & *Drafts*, Settings → Apps → *Enabled Apps* (nhãn **Dev**). Trống cả 4 = plugin chưa được tạo (scan tools fail) → chạy `check-connector.mjs`. Thứ tự đúng: **admin console → Publish → Settings → Plugins → Install → chat mới → `@`**. Chi tiết: [ChatGPT guide](chatgpt-connector.md#i-created-it-but-i-cant-see-the-plugin) |
| Plugin tạo xong nhưng báo lỗi scan tools | Server unreachable / 401 / thiếu metadata OAuth | Chạy `node scripts/check-connector.mjs https://<host> <token>` để biết chính xác dòng nào sai |

## 7. Nhiều client / nhiều acc (2 Roblox cùng lúc)

Bridge **hỗ trợ nhiều client song song** — mỗi process Roblox tự đăng ký một
`sessionId` riêng, nên 2 acc là 2 client độc lập:

```lua
-- trên MỖI client (getgenv() là per-process, không dùng chung)
getgenv().BridgeURL = "https://<host>"
getgenv().MCP_AUTH_TOKEN = "<token>"
loadstring(game:HttpGet(getgenv().BridgeURL .. "/mobile-connector.luau"))()
```

Rồi trong AI: `list-clients` → thấy 2 dòng → `set-active-client` để chọn cái đang
thao tác (mặc định dùng client vừa kết nối/được chọn cuối).

### Acc 2 báo "server ngủ" / không nối được?

Thông báo đó nghĩa là **tải hoặc đăng ký connector thất bại trên client đó**, không
phải bridge từ chối client thứ hai (nó không có giới hạn số client). Ba nguyên nhân
theo thứ tự hay gặp:

| Dấu hiệu trong console executor | Nguyên nhân | Xử lý |
| --- | --- | --- |
| `[MCP] nạp connector thất bại: …` / `HttpGet` lỗi | `game:HttpGet` bị chặn ở instance đó, hoặc host đang ngủ | Mở `<URL>/health` bằng trình duyệt (đợi ~1 phút), rồi chạy lại script **sau khi** acc 1 đã `Connected` |
| `Failed to register … (HTTP 401 …)` | token khác / thiếu ngoặc kép (mất số 0 đầu) | `print(tostring(getgenv().MCP_AUTH_TOKEN), #tostring(getgenv().MCP_AUTH_TOKEN))` phải ra đúng chuỗi |
| `Failed to register … (HTTP 0 …)` / `the HTTP client itself failed` | không có response: host chưa dậy, hoặc executor của instance đó không có HTTP | Chạy `list-clients` xem client kia có sống không; thử `request` thủ công tới `/health` |
| Không có dòng nào in ra | script chưa thực sự chạy trên instance đó | Bấm Execute trong executor của **đúng** cửa sổ Roblox đó |

**Lưu ý mobile:** 2 acc trên **cùng một máy** thường phải dùng app clone / dual-app —
nhiều bản clone **không có executor** hoặc bị sandbox (không gọi được HTTP, không
chia sẻ `getgenv()`). Nếu acc 2 vẫn không nối: dùng 2 thiết bị (hoặc 1 PC + 1 điện
thoại) — đó là giới hạn của executor, không phải của bridge.

## 8. Trang chẩn đoán `/status`

Mở `<URL>/status` (không cần CDN, chạy tốt trên điện thoại):

- server: mode, port, node, uptime, RAM;
- **clients**: mỗi client kèm thời điểm poll cuối, nhãn `STALE` nếu quá 45s;
- tools: tổng số, bao nhiêu read-only / write;
- **lỗi handler gần đây** của server (thay cho màn hình trắng 500);
- snippet loader dựng sẵn theo đúng origin đang mở.

Cùng dữ liệu dạng JSON: `<URL>/api/diagnostics` (cần `Authorization: Bearer <token>`).
Trong AI chỉ cần gọi tool `bridge-diagnostics`.

Thẻ **MCP traffic** là chỗ đầu tiên cần xem khi ChatGPT/Claude báo lỗi: mỗi request
`/mcp` được ghi lại kèm status, có gửi session header hay không, user-agent, thời gian
và lỗi transport.

- **Trống trơn** mà AI vẫn báo lỗi → request **không tới server** (sai URL/token hoặc
  connector trỏ sang deployment khác).
- `401` → token lệch, authorize lại plugin.
- `404 session not found` → server đã restart, cứ gọi lại (ChatGPT tự mở session mới).
- `200` mà chat vẫn `-32603` → xem thẻ *Tool activity* để biết tool nào lỗi.
- `500` kèm message → đó là nguyên nhân thật, gửi mình đúng dòng đó.

Thẻ **Tool activity** cho biết tool nào chậm: số call, lỗi, p50/p95, avg/max theo từng tool,
và 6 call gần nhất — đây là chỗ trả lời "sao AI chậm/lỗi" thay vì đoán.

### Tool mới: `run-flow` (gộp nhiều bước vào 1 call)

Executor mobile trả lời qua polling nên mỗi call tốn ~1-2s. `run-flow` chạy tối đa 10
đoạn Luau tuần tự trong **một** call, trả báo cáo từng bước:

```json
{ "steps": [
    { "label": "đọc WalkSpeed", "code": "return game.Players.LocalPlayer.Character.Humanoid.WalkSpeed" },
    { "label": "bấm nút Shop", "code": "return true", "waitMs": 500 }
  ],
  "continueOnError": false
}
```

Mặc định **dừng ở bước lỗi đầu tiên**; đặt `continueOnError: true` để chạy hết.

## 9. Nhiều instance server

- Nhiều instance server: chế độ primary/secondary tự bầu, hoặc `--baseurl` để một
  instance chỉ làm relay về instance chính. Xem [Advanced](advanced.md).
