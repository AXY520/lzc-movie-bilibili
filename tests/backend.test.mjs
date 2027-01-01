import assert from "node:assert/strict";
import { createHash, randomBytes } from "node:crypto";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import vm from "node:vm";

const source = readFileSync(new URL("../backend.js", import.meta.url), "utf8");
const manifest = JSON.parse(readFileSync(new URL("../plugin.json", import.meta.url), "utf8"));
const LIVE_VIDEO = "BV1R81fzdEmb";
const LIVE_MID = "34842921";
const LIVE_DANMAKU_VIDEO = "BV16J1fzYEg1";
const MOCK_VIDEO = "BV1TESTTEST1";
const MOCK_MID = "42";
const DANMAKU_PATH = "/x/v2/dm/web/seg.so";
const JSON_CONTENT_TYPE = "application/json; charset=utf-8";

function createSandbox({ settings = {}, transport = fetch, cookieHeaders = true,
  base64Field = "valueBase64", failCachePut = false } = {}) {
  const kv = new Map();
  const cache = new Map();
  const requests = [];
  const batches = [];
  const ranges = [];
  const signedUrls = [];
  let now = Date.now();

  async function send(url, options) {
    const { timeoutMs = 10000, ...init } = options;
    requests.push({ path: new URL(url).pathname, url, ...init });
    return transport(url, { ...init, signal: AbortSignal.timeout(timeoutMs) });
  }

  async function jsonFetch(url, options) {
    const response = await send(url, options);
    const body = options.method === "HEAD" ? "" : await response.text();
    const setCookies = response.headers.getSetCookie();
    return {
      ok: response.ok, status: response.status, url: response.url,
      headers: { get: name => response.headers.get(name), ...(cookieHeaders ? { setCookies: () => setCookies } : {}) },
      setCookies,
      json: () => JSON.parse(body), text: () => body,
    };
  }

  const host = {
    settings: { get: key => settings[key] },
    kv: {
      get(key) {
        const entry = kv.get(key);
        if (!entry || entry.expires <= now) return { found: false };
        return { found: true, value: structuredClone(entry.value) };
      },
      set(key, value, options) {
        assert.equal(options?.scope, undefined);
        kv.set(key, { value: structuredClone(value), expires: options?.ttlSec ? now + options.ttlSec * 1000 : Infinity });
      },
      delete(key) { kv.delete(key); },
    },
    fetch(target, options = {}) {
      if (!Array.isArray(target)) return jsonFetch(target, options);
      batches.push(target.length);
      return Promise.all(Array.from(target, ({ url, ...init }) => jsonFetch(url, init)));
    },
    cache: {
      async fetchToCache({ key, url, headers, ttlSec, timeoutMs, maxBytes }) {
        const danmaku = new URL(url).pathname === DANMAKU_PATH;
        if (danmaku) {
          assert.equal(headers.Range, undefined);
          assert.equal(headers["Accept-Encoding"], "identity");
          assert.equal(ttlSec, 1800);
        } else {
          assert.match(headers.Range, /^bytes=\d+-\d+$/);
          assert.equal(ttlSec, 3600);
        }
        assert.equal(headers.Referer, "https://www.bilibili.com/");
        assert.ok(!headers.Cookie);
        const response = await send(url, { headers, timeoutMs });
        if (!danmaku) ranges.push({ url, range: headers.Range, status: response.status });
        if (response.status !== (danmaku ? 200 : 206)) {
          await response.body?.cancel();
          return { status: response.status };
        }
        const bytes = Buffer.from(await response.arrayBuffer());
        assert.ok(bytes.length <= maxBytes);
        cache.set(key, { bytes, expires: now + ttlSec * 1000 });
        if (danmaku) return { ok: true, size: bytes.length };
        return { status: response.status, size: bytes.length };
      },
      get(key, opts) {
        const utf8 = /^dm:v1:/.test(key);
        assert.equal(opts?.encoding, utf8 ? "utf8" : "base64");
        const entry = cache.get(key);
        if (!entry || entry.expires <= now) return { found: false };
        if (utf8) return { found: true, value: entry.bytes.toString("utf8"), contentType: entry.contentType };
        return { found: true, [base64Field]: entry.bytes.toString("base64") };
      },
      put(key, value, { ttlSec, contentType }) {
        if (failCachePut) throw new Error("Cache write failed");
        cache.set(key, { bytes: Buffer.from(value, "utf8"), expires: now + ttlSec * 1000, contentType });
        return { ok: true };
      },
    },
    crypto: {
      randomHex: size => randomBytes(size).toString("hex"),
      hash: (name, data) => createHash(name).update(Buffer.from(data, "base64")).digest("base64"),
    },
    serve: {
      signUrl(route, params, { pathSuffix, ttlSec }) {
        assert.ok(manifest.contributes.serve.some(item => item.route === route && item.auth === "signed"));
        assert.ok(Number.isInteger(ttlSec) && ttlSec > 0);
        const url = new URL("https://movie.invalid/serve/" + route + "/" + pathSuffix);
        for (const [key, value] of Object.entries(params)) url.searchParams.set(key, String(value));
        for (const [key, value] of Object.entries({ u: "mock-user", exp: Math.floor(now / 1000) + ttlSec, sig: "signature" })) {
          assert.ok(!Object.hasOwn(params, key), "Host overwrites signed query parameter " + key);
          url.searchParams.set(key, String(value));
        }
        signedUrls.push(url);
        return url.toString();
      },
    },
  };

  const script = new vm.Script(source, { filename: "backend.js" });
  function load() {
    const module = { exports: {} };
    const sandbox = vm.createContext({
      module, host, URL, URLSearchParams, TextEncoder, TextDecoder, atob, btoa, AbortController, structuredClone,
      queueMicrotask, console, Date: class extends Date { static now() { return now; } },
    }, { codeGeneration: { strings: false, wasm: false } });
    for (const name of ["Buffer", "process", "require", "setTimeout", "clearTimeout", "setInterval", "fetch"]) {
      assert.equal(vm.runInContext("typeof " + name, sandbox), "undefined");
    }
    script.runInContext(sandbox);
    return module.exports;
  }

  return {
    settings, requests, batches, ranges, signedUrls, kv, cache, signUrl: host.serve.signUrl,
    advance(ms) { now += ms; },
    action: async (name, payload) => structuredClone(await load().actions[name](payload)),
    serve: async (url, extra) => {
      const parsed = new URL(url);
      assert.equal(parsed.searchParams.get("u"), "mock-user");
      assert.equal(parsed.searchParams.get("sig"), "signature");
      assert.ok(Number(parsed.searchParams.get("exp")) >= Math.floor(now / 1000));
      return structuredClone(await load().serve[parsed.pathname.split("/")[2]]({
        query: Object.fromEntries(parsed.searchParams), ...extra,
      }));
    },
    routes: () => Object.keys(load().serve),
    actions: () => Object.keys(load().actions),
  };
}

function status(action, result) {
  assert.equal(result.ok, true, action + " " + (result.notice || result.reason || ""));
}

function masterTracks(master) {
  assert.equal(master.status, 200, master.body);
  assert.match(master.contentType, /^application\/vnd.apple.mpegurl/);
  assert.match(master.body, /^#EXTM3U\n#EXT-X-VERSION:7\n/);
  const audioUrl = /#EXT-X-MEDIA:TYPE=AUDIO,[^\n]*URI="([^"]+)"/.exec(master.body)?.[1];
  const videoUrls = Array.from(master.body.matchAll(/#EXT-X-STREAM-INF:[^\n]*RESOLUTION=\d+x\d+,CODECS="[^"]+",AUDIO="audio",NAME="[^"]+"\n([^\n]+)/g), row => row[1]);
  assert.ok(audioUrl);
  assert.ok(videoUrls.length);
  return { audioUrl, videoUrls };
}

function mediaSegments(media) {
  assert.equal(media.status, 200, media.body);
  assert.match(media.body, /^#EXTM3U\n#EXT-X-VERSION:7\n/);
  assert.match(media.body, /#EXT-X-PLAYLIST-TYPE:VOD/);
  assert.match(media.body, /#EXT-X-MAP:URI="https:[^"]+",BYTERANGE="\d+@\d+"/);
  assert.match(media.body, /#EXT-X-ENDLIST\n$/);
  const segments = Array.from(media.body.matchAll(/#EXTINF:([\d.]+),\n#EXT-X-BYTERANGE:(\d+)@(\d+)\n([^\n]+)/g),
    ([, duration, length, offset, url]) => ({ duration: Number(duration), length: Number(length), offset: Number(offset), url }));
  assert.ok(segments.length);
  const target = Number(/#EXT-X-TARGETDURATION:(\d+)/.exec(media.body)?.[1]);
  for (const [i, segment] of segments.entries()) {
    assert.ok(target >= Math.round(segment.duration));
    if (i) assert.equal(segment.offset, segments[i - 1].offset + segments[i - 1].length);
  }
  return segments;
}

function proxyStream(response) {
  assert.equal(response.kind, "proxyStream", response.body);
  assert.match(response.url, /^https:\/\//);
  assert.equal(response.cacheTtlSec, 300);
  assert.equal(response.headers.Referer, "https://www.bilibili.com/");
  assert.equal(response.headers.Origin, "https://www.bilibili.com");
  assert.match(response.headers["User-Agent"], /Chrome/);
  assert.ok(!response.headers.Range);
  assert.ok(!response.headers.Cookie);
}

function sidx(version, firstOffset) {
  const entries = version === 1 ? 40 : 32;
  const bytes = Buffer.alloc(entries + 24);
  bytes.writeUInt32BE(bytes.length, 0);
  bytes.write("sidx", 4);
  bytes.writeUInt8(version, 8);
  bytes.writeUInt32BE(1000, 16);
  if (version === 1) bytes.writeBigUInt64BE(BigInt(firstOffset), 28);
  else bytes.writeUInt32BE(firstOffset, 24);
  bytes.writeUInt16BE(2, entries - 2);
  bytes.writeUInt32BE(500, entries);
  bytes.writeUInt32BE(4444, entries + 4);
  bytes.writeUInt32BE(700, entries + 12);
  bytes.writeUInt32BE(5555, entries + 16);
  return bytes;
}

function protoVarint(value) {
  let remaining = BigInt(value);
  const bytes = [];
  while (remaining >= 128n) {
    bytes.push(Number(remaining & 127n) | 128);
    remaining >>= 7n;
  }
  return Buffer.from([...bytes, Number(remaining)]);
}

function protoBytes(field, bytes) {
  return Buffer.concat([protoVarint(field * 8 + 2), protoVarint(bytes.length), bytes]);
}

function danmakuElement({ id = 0, progress, mode = 1, color = 16777215, midHash = "", content }) {
  const fields = [[1, id], [2, progress], [3, mode], [4, 25], [5, color], [8, 1700000000], [9, 10]];
  return protoBytes(1, Buffer.concat([
    ...fields.flatMap(([field, value]) => [protoVarint(field * 8), protoVarint(value)]),
    protoBytes(6, Buffer.from(midHash)), protoBytes(7, Buffer.from(content)),
    protoBytes(12, Buffer.from("unknown")),
    Buffer.from([13 * 8 + 1]), Buffer.alloc(8), Buffer.from([14 * 8 + 5]), Buffer.alloc(4),
  ]));
}

function danmakuUrl(sb, params) {
  return sb.signUrl("danmaku", params, { pathSuffix: "danmaku.json", ttlSec: 7200 });
}

function fixture({ failInitialIndex = false, failSubmissions = false, course = false, singlePart = false } = {}) {
  const owner = { mid: MOCK_MID, name: "测试 UP", face: "//i.example.net/avatar.jpg" };
  const raw = {
    aid: 10, cid: 101, bvid: MOCK_VIDEO, owner, title: "测试视频", pic: "http://i.example.net/video.jpg", duration: 240,
    pubdate: 41, pages: [{ cid: 101, page: 1, part: "第一集", duration: 120 }, { cid: 102, page: 2, part: "第二集", duration: 120 }],
  };
  if (singlePart) raw.pages.pop();
  const bytes0 = sidx(0, 7);
  const bytes1 = sidx(1, 2 ** 32 + 3);
  const dashTrack = (id, codecs, name, length, dimensions) => ({
    id, codecs, ...dimensions, bandwidth: 10000, baseUrl: "https://cdn.example.net/" + name,
    backupUrl: ["https://backup.example.net/" + name],
    SegmentBase: { Initialization: "0-99", indexRange: "100-" + (99 + length) },
  });
  const json = data => Response.json({ code: 0, data });
  return async (input, init) => {
    const url = new URL(input);
    const p = url.searchParams;
    const path = url.pathname;
    if (url.hostname === "b23.tv") return new Response(null, { status: 302, headers: { Location: "https://www.bilibili.com/video/" + MOCK_VIDEO + "?p=2" } });
    if (url.hostname.endsWith(".example.net")) {
      if (init.method === "HEAD") return new Response(null, { headers: { "Content-Length": "1536" } });
      const payload = path === "/audio" ? bytes1 : Buffer.from(bytes0);
      if ((failInitialIndex && path !== "/audio") || path === "/sd") payload.fill(0);
      return new Response(payload, { status: 206, headers: { "Content-Range": "bytes " + init.headers.Range.slice(6) + "/1536" } });
    }
    if (path === "/x/web-interface/nav") return json({ mid: 77, wbi_img: {
      img_url: "https://i.example.net/" + "a".repeat(32) + ".png",
      sub_url: "https://i.example.net/" + "b".repeat(32) + ".png",
    } });
    if (path === "/x/web-interface/view") {
      if (course) return json({ ...raw, ugc_season: { id: 4, title: "合集", sections: [{ episodes: [
        { bvid: MOCK_VIDEO, cid: 101, aid: 10, title: "测试视频", arc: raw },
        { bvid: "BV1TESTTEST2", cid: 103, aid: 11, title: "续集", arc: { ...raw, duration: 120 } },
      ] }] } });
      return json(raw);
    }
    if (path === "/x/player/wbi/playurl") {
      assert.match(p.get("w_rid"), /^[a-f\d]{32}$/);
      assert.ok(Number(p.get("wts")) > 0);
      if (p.get("fnval") === "1") {
        assert.equal(p.get("platform"), "html5");
        assert.equal(p.get("high_quality"), "1");
        assert.ok(Number(p.get("qn")) <= 80);
        return json({ format: "mp4", durl: [{
          url: "https://cdn.example.net/mp4", backup_url: ["https://backup.example.net/mp4"],
        }], quality: 80 });
      }
      assert.equal(p.get("fnval"), "4048");
      assert.equal(p.get("fourk"), "1");
      return json({ dash: { duration: 10, audio: [dashTrack(30280, "mp4a.40.2", "audio", bytes1.length)], video: [
        dashTrack(120, "hev1.1.6.L153", "4k-h265", bytes0.length, { width: 3840, height: 2160 }),
        dashTrack(120, "avc1.640033", "4k-h264", bytes0.length, { width: 3840, height: 2160 }),
        dashTrack(32, "avc1.64001f", "sd", bytes0.length, { width: 720, height: 480 }),
      ] } });
    }
    if (path === "/x/web-interface/card") return json({ card: owner, follower: 66 });
    if (path === "/x/space/wbi/acc/info") return json(owner);
    if (path === "/x/space/wbi/arc/search") {
      assert.match(p.get("w_rid"), /^[a-f\d]{32}$/);
      if (failSubmissions) return Response.json({ code: -500 });
      const start = p.get("pn") === "2" ? 24 : 0;
      return json({ list: { vlist: Array.from({ length: 24 }, (_, i) => ({
        ...raw, bvid: "BV1CREATOR" + String(start + i).padStart(2, "0"), aid: start + i + 1, mid: MOCK_MID,
        owner: undefined, author: owner.name, duration: undefined, length: "2:01", created: 100 - start - i,
      })) }, page: { count: 72 } });
    }
    if (path === "/x/frontend/finger/spi") return json({ b_3: "mock-device-3", b_4: "mock-device-4" });
    if (path === "/x/web-interface/search/type") {
      if (!init.headers.Cookie?.includes("buvid4=mock-device-4")) return Response.json({ code: -412 });
      assert.match(init.headers.Cookie, /buvid3=mock-device-3/);
      return json({ result: p.get("search_type") === "bili_user" ? [{ mid: MOCK_MID, uname: owner.name }] :
        [{ ...raw, title: '测试 <em class="keyword">关键词</em>' }], numPages: 2 });
    }
    if (path === "/x/polymer/web-dynamic/v1/feed/all") {
      if (p.get("page") === "2") assert.equal(p.get("offset"), "next+/");
      return json({ has_more: p.get("page") === "1", offset: p.get("page") === "1" ? "next+/" : "",
        items: [{ modules: { module_author: { ...owner, pub_ts: 42 },
          module_dynamic: { major: { archive: { ...raw, duration_text: "4:00", stat: { play: "88" } } } } } }] });
    }
    if (path === "/x/relation/followings") return json({ list: [{ mid: 59, uname: "B站关注" }] });
    if (path === "/x/v2/history/toview/web") return json({ list: [{ ...raw, progress: 31 }] });
    if (path === "/x/v3/fav/folder/created/list-all") return json({ list: [{ id: 456, title: "收藏夹", media_count: 27 }] });
    if (path === "/x/v3/fav/resource/list") {
      assert.equal(p.get("media_id"), "456");
      assert.equal(p.get("ps"), "20");
      return json({ medias: [{ ...raw, type: 2 }], has_more: p.get("pn") === "1" });
    }
    if (["/x/v2/history/report", "/x/v2/history/toview/del"].includes(path)) {
      assert.equal(init.method, "POST");
      assert.equal(new URLSearchParams(init.body).get("csrf"), "mock-csrf");
      return json(null);
    }
    throw new Error("Unexpected fixture request " + path);
  };
}

test("manifest and public modules match the v2 contract", () => {
  const sb = createSandbox();
  assert.equal(manifest.apiVersion, "2.0");
  assert.equal(manifest.id, "lzc-movie-bilibili");
  assert.equal(manifest.version, "1.0.5");
  assert.equal(manifest.minAppVersion, "1.0.8");
  assert.deepEqual(manifest.permissions, ["network", "storage"]);
  assert.deepEqual(manifest.runtime, { backend: "backend.js", frontend: { entry: "frontend.mjs", style: "style.css" } });
  assert.deepEqual(sb.routes(), ["stream", "master", "media", "seg", "danmaku"]);
  assert.deepEqual(manifest.contributes.serve, sb.routes().map(route => ({ route, auth: "signed" })));
  assert.deepEqual(sb.actions(), ["listFeed", "searchVideos", "homeVideos", "inspectVideo", "preparePlay", "reportProgress",
    "toggleSubscription", "listSubscriptions", "removeFromToview", "authStatus", "bilibiliQrGenerate", "bilibiliQrPoll", "logout"]);
  assert.equal(manifest.settings.find(item => item.key === "bilibiliCookie"), undefined);
  assert.ok(manifest.settings.every(item => !item.secret));
  assert.deepEqual(manifest.settings.find(item => item.key === "enableDanmaku"), {
    key: "enableDanmaku", label: "播放时加载 B站弹幕", type: "boolean", default: true, frontendReadable: true,
    description: "开启后播放 B站视频时自动加载视频弹幕，需懒猫影视支持自定义流弹幕透传",
  });
});

test("B站 covers and avatars use CDN thumbnails while preserving existing variants and other images", async () => {
  const archive = "https://i0.hdslb.com/bfs/archive/";
  const face = "https://i1.hdslb.com/bfs/face/up.jpg";
  const faceThumbnail = face + "@128w_128h_1c.webp";
  const collection = "https://i2.hdslb.com/bfs/ugc/season.png";
  const cases = [
    ["//i0.hdslb.com/bfs/archive/video.jpg?x=a@b#cover", archive + "video.jpg@640w_360h_1c.webp?x=a@b#cover"],
    ...[archive + "small.jpg@320w_180h.webp", archive + "motion.GIF?x=1", archive + "vector.svg#image",
      "https://i0.hdslb.com.example/bfs/archive/cover.jpg", "https://images.example.net/cover.jpg"]
      .map(url => [url, url]),
  ];
  const owner = { mid: MOCK_MID, name: "测试 UP", face: face.replace("https:", "http:") };
  const raw = {
    aid: 10, cid: 101, bvid: MOCK_VIDEO, owner, title: "测试视频", pic: cases[0][0],
    pages: [{ cid: 101, page: 1, part: "第一集", cover: cases[1][0] }],
    ugc_season: { id: 4, title: "合集", cover: collection, sections: [{ episodes: [
      { bvid: "BV1TESTTEST2", cid: 103, title: "续集", arc: { pic: archive + "next.jpg" } },
    ] }] },
  };
  const fallback = fixture();
  const sb = createSandbox({ transport: (input, init) => {
    const { pathname } = new URL(input);
    if (pathname === "/x/web-interface/view") return Response.json({ code: 0, data: raw });
    if (pathname === "/x/web-interface/popular") {
      return Response.json({ code: 0, data: { list: cases.map(([pic]) => ({ ...raw, pic })) } });
    }
    return fallback(input, init);
  } });
  const feed = await sb.action("listFeed", { tab: "popular" });
  assert.deepEqual(feed.items.map(item => item.cover), cases.map(([, expected]) => expected));
  assert.ok(feed.items.every(item => item.ownerFace === faceThumbnail));

  const otherFaces = [faceThumbnail, face.replace(".jpg", ".gif"), face.replace(".jpg", ".svg"), archive + "other.jpg"];
  sb.kv.set("subs:v1", { value: [face, ...otherFaces].map((face, index) => ({ mid: String(42 + index), face })), expires: Infinity });
  const subscriptions = await sb.action("listSubscriptions");
  assert.deepEqual(subscriptions.items.map(up => up.face), [faceThumbnail, ...otherFaces]);

  const detail = await sb.action("inspectVideo", { bvid: MOCK_VIDEO });
  status("inspectVideo", detail);
  assert.equal(detail.cover, cases[0][1]);
  assert.equal(detail.owner.face, faceThumbnail);
  assert.equal(detail.parts[0].cover, cases[1][1]);
  assert.equal(detail.collection.cover, collection + "@640w_360h_1c.webp");
  assert.equal(detail.collection.episodes[0].cover, archive + "next.jpg@640w_360h_1c.webp");

  const play = await sb.action("preparePlay", { bvid: MOCK_VIDEO, mode: "mp4", playlist: [
    { bvid: "BV1TESTTEST2", cover: archive + "next.jpg" },
    { bvid: "BV1TESTTEST3", cover: "/local.jpg" },
  ] });
  status("preparePlay", play);
  assert.deepEqual(play.items.map(item => item.logo), [detail.collection.episodes[0].cover, detail.cover, detail.parts[0].cover]);
  assert.ok(play.items.every(item => new URL(item.logo).protocol === "https:"));
});

test("sandbox danmaku decodes Protobuf, filters and sorts comments, and serves the cached JSON", async () => {
  const largeId = 9007199254740992n;
  const segments = new Map([
    [1, Buffer.concat([
      protoBytes(2, Buffer.from("unknown top-level field")),
      danmakuElement({ id: 14, progress: 12250, mode: 4, color: 16711680, content: "底部" }),
      protoBytes(1, Buffer.from([8, 128])),
      danmakuElement({ id: largeId, progress: 1020, mode: 2, midHash: "deadbeef", content: "滚动 😀" }),
      danmakuElement({ id: 15, progress: 10, mode: 7, content: "高级弹幕" }),
      danmakuElement({ id: 16, progress: 20, mode: 8, content: "代码弹幕" }),
      Buffer.from([10, 10, 8]),
    ])],
    [2, Buffer.concat([
      danmakuElement({ id: largeId, progress: 500, mode: 1, content: "重复弹幕" }),
      danmakuElement({ id: largeId + 1n, progress: 2000, mode: 3, content: "另一条 64 位 ID" }),
      danmakuElement({ id: 18, progress: 2250, mode: 6, content: "反向滚动" }),
      danmakuElement({ id: 19, progress: 2750, mode: 5, content: "顶部" }),
      danmakuElement({ id: 20, progress: 3000, content: " \n " }),
    ])],
    [4, danmakuElement({ progress: 4500, content: "无 ID" })],
  ]);
  let active = 0;
  let maxActive = 0;
  const sb = createSandbox({ transport: async input => {
    const { pathname, searchParams } = new URL(input);
    assert.equal(pathname, DANMAKU_PATH);
    assert.equal(searchParams.get("oid"), "101");
    assert.equal(searchParams.get("type"), "1");
    assert.deepEqual([...searchParams.keys()], ["type", "oid", "segment_index"]);
    const index = Number(searchParams.get("segment_index"));
    maxActive = Math.max(maxActive, ++active);
    await Promise.resolve();
    active--;
    if (index === 3) throw new Error("Segment fetch failed");
    return new Response(segments.get(index));
  } });
  const url = danmakuUrl(sb, { cid: 101, duration: 99999 });
  const response = await sb.serve(url);
  assert.equal(response.kind, "body");
  assert.equal(response.status, 200);
  assert.equal(response.contentType, JSON_CONTENT_TYPE);
  assert.deepEqual(response.headers, { "Cache-Control": "private, max-age=1800" });
  assert.deepEqual(JSON.parse(response.body), { count: 6, comments: [
    { cid: Number(largeId), p: "1.02,1,16777215,deadbeef", m: "滚动 😀" },
    { cid: Number(largeId + 1n), p: "2.00,1,16777215,0", m: "另一条 64 位 ID" },
    { cid: 18, p: "2.25,1,16777215,0", m: "反向滚动" },
    { cid: 19, p: "2.75,5,16777215,0", m: "顶部" },
    { cid: 5, p: "4.50,1,16777215,0", m: "无 ID" },
    { cid: 14, p: "12.25,4,16711680,0", m: "底部" },
  ] });
  assert.deepEqual(sb.requests.map(({ url }) => Number(new URL(url).searchParams.get("segment_index"))),
    Array.from({ length: 20 }, (_, index) => index + 1));
  assert.equal(maxActive, 4);
  const key = "dm:v1:101";
  assert.equal(sb.cache.get(key).bytes.toString("utf8"), response.body);
  sb.advance(1799000);
  assert.deepEqual(await sb.serve(url), { kind: "cacheFile", key, contentType: JSON_CONTENT_TYPE });
  assert.equal(sb.requests.length, 20);
  sb.advance(1000);
  assert.equal((await sb.serve(url)).kind, "body");
  assert.equal(sb.requests.length, 40);
});

test("sandbox danmaku probes without duration and still returns JSON when the cache write fails", async () => {
  const sb = createSandbox({ base64Field: "value", failCachePut: true, transport: async input => {
    const index = Number(new URL(input).searchParams.get("segment_index"));
    if (index > 2) return new Response();
    return new Response(danmakuElement({ id: index, progress: index === 1 ? 345000 : 370000, content: "探测" }));
  } });
  const invalid = await sb.serve(danmakuUrl(sb, {}));
  assert.deepEqual(JSON.parse(invalid.body), { count: 0, comments: [] });
  assert.equal(sb.requests.length, 0);
  const response = await sb.serve(danmakuUrl(sb, { cid: 101 }));
  assert.equal(response.status, 200);
  assert.deepEqual(JSON.parse(response.body), { count: 2, comments: [
    { cid: 1, p: "345.00,1,16777215,0", m: "探测" },
    { cid: 2, p: "370.00,1,16777215,0", m: "探测" },
  ] });
  assert.deepEqual(sb.requests.map(({ url }) => new URL(url).searchParams.get("segment_index")), ["1", "2", "3"]);
  assert.equal(sb.cache.has("dm:v1:101"), false);
});

test("preparePlay signs danmaku for known cids and respects enableDanmaku", async () => {
  const sb = createSandbox({ transport: fixture({ singlePart: true }) });
  const payload = { bvid: MOCK_VIDEO, mode: "mp4", playlist: [
    { bvid: "BV1TESTTEST2", cid: 0 }, { bvid: MOCK_VIDEO }, { bvid: "BV1TESTTEST3", cid: 103 },
  ] };
  const byDefault = await sb.action("preparePlay", payload);
  status("preparePlay", byDefault);
  assert.deepEqual(byDefault.items.map(({ cid }) => cid), [0, 101, 103]);
  assert.ok(!Object.hasOwn(byDefault.items[0], "danmaku"));
  for (const [item, expectedDuration] of [[byDefault.items[1], "120"], [byDefault.items[2], null]]) {
    assert.equal(item.danmaku.format, "dandanplay");
    const signed = new URL(item.danmaku.url);
    assert.equal(signed.pathname, "/serve/danmaku/danmaku.json");
    assert.equal(signed.searchParams.get("cid"), String(item.cid));
    assert.equal(signed.searchParams.get("duration"), expectedDuration);
  }
  sb.settings.enableDanmaku = true;
  assert.equal((await sb.action("preparePlay", payload)).items[1].danmaku.format, "dandanplay");
  sb.settings.enableDanmaku = false;
  const signedBefore = sb.signedUrls.filter(url => url.pathname.includes("/danmaku/")).length;
  const disabled = await sb.action("preparePlay", payload);
  status("preparePlay", disabled);
  assert.ok(disabled.items.every(item => !Object.hasOwn(item, "danmaku")));
  assert.equal(sb.signedUrls.filter(url => url.pathname.includes("/danmaku/")).length, signedBefore);
});

const QR_KEY = "test key/+";
const QR_URL = "https://passport.bilibili.com/x/passport-login/web/confirm?source=main-fe-header&qrcode_key=" + encodeURIComponent(QR_KEY);
const QR_PATH = "/x/passport-login/web/qrcode";
const NAV_PATH = "/x/web-interface/nav";
const SIGNED_OUT = { loggedIn: false, source: "none", mid: "", name: "", face: "", updatedAt: 0 };

function qrGenerateResponse() {
  return Response.json({ code: 0, data: { qrcode_key: QR_KEY, url: QR_URL } });
}

function parseQrSvg(svgDataUrl) {
  const prefix = "data:image/svg+xml;charset=utf-8,";
  assert.ok(svgDataUrl.startsWith(prefix));
  const svg = decodeURIComponent(svgDataUrl.slice(prefix.length));
  const match = /^<svg xmlns="http:\/\/www\.w3\.org\/2000\/svg" viewBox="0 0 (\d+) \1" shape-rendering="crispEdges"><rect width="\1" height="\1" fill="#ffffff" rx="1\.5"\/><path d="((?:M\d+ \d+h\d+v1h-\d+z)+)" fill="#111318"\/><\/svg>$/.exec(svg);
  assert.ok(match, "The data URL contains a complete QR SVG");
  const size = Number(match[1]) - 8;
  assert.ok(size >= 21 && (size - 17) % 4 === 0);
  const grid = Array.from({ length: size }, () => new Uint8Array(size));
  for (const [, x, y, run, reverse] of match[2].matchAll(/M(\d+) (\d+)h(\d+)v1h-(\d+)z/g)) {
    assert.equal(run, reverse);
    assert.ok(+x >= 4 && +y >= 4 && +x + +run <= size + 4 && +y < size + 4, "Four-module white border");
    grid[y - 4].fill(1, x - 4, +x + +run - 4);
  }
  assert.deepEqual(grid[0].slice(0, 8), Uint8Array.of(1, 1, 1, 1, 1, 1, 1, 0));
  const formatBits = [
    ...[0, 1, 2, 3, 4, 5, 7, 8].map((column) => grid[8][column]),
    ...[7, 5, 4, 3, 2, 1, 0].map((row) => grid[row][8]),
  ];
  assert.equal(formatBits.reduce((n, bit) => n * 2 + bit, 0), 0x77c4, "Level L, mask 0 format bits");
  return grid;
}

function readVersion6Qr(svgDataUrl) {
  const grid = parseQrSvg(svgDataUrl);
  const size = grid.length;
  assert.equal(size, 41);

  const reserved = (r, c) => (r <= 8 && c <= 8) || (r <= 8 && c >= 33) || (r >= 33 && c <= 8) ||
    r === 6 || c === 6 || (r >= 32 && r <= 36 && c >= 32 && c <= 36);
  const bits = [];
  for (let col = size - 1, up = true; col > 0; col -= 2, up = !up) {
    if (col === 6) col--;
    for (let row = 0; row < size; row++) {
      const r = up ? size - 1 - row : row;
      for (const c of [col, col - 1]) {
        if (!reserved(r, c)) bits.push(grid[r][c] ^ Number((r + c) % 2 === 0));
      }
    }
  }
  // Version 6-L interleaves the data from two blocks of 68 codewords each.
  const dataBits = Array.from({ length: 136 }, (_, word) => {
    const start = (2 * (word % 68) + Math.floor(word / 68)) * 8;
    return bits.slice(start, start + 8);
  }).flat();
  let offset = 0;
  function read(count) {
    const value = dataBits.slice(offset, offset + count).reduce((n, bit) => n * 2 + bit, 0);
    offset += count;
    return value;
  }
  assert.equal(read(4), 4, "Byte mode");
  return new TextDecoder().decode(Uint8Array.from({ length: read(8) }, () => read(8)));
}

test("QR generation yields a decodable SVG for the official login URL and records its expiry", async () => {
  const sb = createSandbox({ transport: async (input, init) => {
    assert.equal(input, "https://passport.bilibili.com" + QR_PATH + "/generate?source=main-fe-header");
    assert.equal(init.headers.Cookie, undefined);
    return qrGenerateResponse();
  } });
  const qr = await sb.action("bilibiliQrGenerate");
  const entry = sb.kv.get("qr:" + QR_KEY);
  assert.equal(qr.key, QR_KEY);
  assert.equal(qr.url, QR_URL);
  assert.equal(readVersion6Qr(qr.qrSvgDataUrl), QR_URL);
  assert.equal(entry.value.expiresAt, qr.expiresAt);
  assert.equal(entry.expires - qr.expiresAt, 60_000);
  sb.advance(240_000);
  assert.equal((await sb.action("bilibiliQrPoll", { key: qr.key })).status, "expired");
  assert.equal(sb.requests.length, 1);
});

for (const cookieHeaders of [true, false]) {
  test("QR polling and logout use user KV and " + (cookieHeaders ? "headers.setCookies()" : "res.setCookies"), async () => {
    const qrCookie = "SESSDATA=qr%2Ctoken; bili_jct=qr-csrf; sid=qr-sid; DedeUserID=42; DedeUserID__ckMd5=uid-check";
    const codes = [86101, 86090, 86038, 0];
    const useFixture = fixture();
    const sb = createSandbox({ cookieHeaders, transport: async (input, init) => {
      const url = new URL(input);
      if (url.pathname === QR_PATH + "/generate") return qrGenerateResponse();
      if (url.pathname === QR_PATH + "/poll") {
        assert.equal(url.hostname, "passport.bilibili.com");
        assert.equal(url.searchParams.get("source"), "main-fe-header");
        assert.equal(url.searchParams.get("qrcode_key"), QR_KEY);
        assert.equal(init.headers.Cookie, undefined);
        const code = codes.shift();
        if (code !== 0) return Response.json({ code: 0, data: { code } });
        return Response.json({ code: 0, data: {
          code, url: "https://www.bilibili.com/?SESSDATA=url-token&bili_jct=qr-csrf&DedeUserID=42&DedeUserID__ckMd5=uid-check",
        } }, { headers: [
          ["Set-Cookie", "SESSDATA=qr%2Ctoken; Domain=.bilibili.com; HttpOnly"],
          ["Set-Cookie", "bili_jct=qr-csrf; Path=/"],
          ["Set-Cookie", "sid=qr-sid; Expires=Wed, 21 Oct 2037 07:28:00 GMT"],
        ] });
      }
      if (url.pathname === NAV_PATH) {
        assert.equal(init.headers.Cookie, qrCookie);
        return Response.json({ code: 0, data: {
          isLogin: true, mid: 42, uname: "扫码账号", face: "//i.example.net/avatar.jpg",
        } });
      }
      return useFixture(input, init);
    } });
    assert.deepEqual(await sb.action("authStatus"), SIGNED_OUT);
    sb.kv.set("following:v1:42", { value: [], expires: Infinity });
    assert.equal((await sb.action("bilibiliQrPoll", { key: QR_KEY })).status, "expired");
    await sb.action("bilibiliQrGenerate");
    for (const expected of ["pending", "scanned", "expired"]) {
      assert.equal((await sb.action("bilibiliQrPoll", { key: QR_KEY })).status, expected);
    }
    assert.ok(!sb.kv.has("qr:" + QR_KEY));
    await sb.action("bilibiliQrGenerate");
    const success = await sb.action("bilibiliQrPoll", { key: QR_KEY });
    assert.equal(success.status, "success");
    assert.deepEqual(success.auth, {
      loggedIn: true, source: "qr", mid: "42", name: "扫码账号", face: "https://i.example.net/avatar.jpg",
      updatedAt: sb.kv.get("auth:v1").value.updatedAt,
    });
    assert.ok(success.auth.updatedAt > 0);
    assert.equal(sb.kv.get("auth:v1").value.cookie, qrCookie);
    assert.ok(!sb.kv.has("qr:" + QR_KEY));
    assert.ok(!sb.kv.has("following:v1:42"));
    assert.deepEqual(await sb.action("authStatus"), success.auth);
    await sb.action("listFeed", { tab: "toview" });
    assert.equal(sb.requests.at(-1).headers.Cookie, qrCookie);
    assert.equal(sb.requests.filter(request => request.path === NAV_PATH).length, 1);

    sb.kv.set("following:v1:42", { value: [], expires: Infinity });
    assert.deepEqual(await sb.action("logout"), SIGNED_OUT);
    assert.ok(!sb.kv.has("auth:v1"));
    assert.ok(!sb.kv.has("following:v1:42"));
    assert.deepEqual(await sb.action("authStatus"), SIGNED_OUT);
  });
}

test("sandbox search retries -412 with B站 device cookies and follows signed-out short links", async () => {
  const sb = createSandbox({ transport: fixture() });
  const search = await sb.action("listFeed", { tab: "toview", keyword: "关键词" });
  assert.deepEqual(sb.batches, [2]);
  assert.equal(search.items[0]?.title, "测试 关键词");
  assert.equal(search.matchedUps[0]?.mid, MOCK_MID);
  assert.equal(search.hasMore, true);
  assert.equal(sb.requests.filter(row => row.path === "/x/frontend/finger/spi").length, 1);
  const next = await sb.action("listFeed", { keyword: "关键词", page: 2 });
  assert.deepEqual(next.matchedUps, []);
  const direct = await sb.action("searchVideos", { keyword: "分享 b23.tv/movie" });
  assert.equal(direct.items[0]?.cid, 102);
  assert.equal(direct.items[0]?.pagesCount, 2);
  assert.equal(direct.items[0]?.directMatch, true);
  const creator = await sb.action("listFeed", { keyword: "space.bilibili.com/" + MOCK_MID });
  assert.equal(creator.matchedUps[0]?.mid, MOCK_MID);
  assert.ok(creator.items.length);
  const unavailable = createSandbox({ transport: fixture({ failSubmissions: true }) });
  const creatorNotice = await unavailable.action("listFeed", { keyword: "uid:" + MOCK_MID });
  assert.equal(creatorNotice.notice, "已识别 UP 主，暂时无法获取投稿：B站接口暂不可用（-500）");
  assert.equal(creatorNotice.matchedUps[0]?.mid, MOCK_MID);
});

test("sandbox weekly popular signs both endpoints, retries with device cookies and caches pages", async () => {
  const seriesList = "/x/web-interface/popular/series/list";
  const seriesOne = "/x/web-interface/popular/series/one";
  const devicePath = "/x/frontend/finger/spi";
  const loginCookie = "SESSDATA=mock; bili_jct=mock-csrf; DedeUserID=77; sid=mock-sid";
  const retryCookie = loginCookie + "; buvid3=mock-device-3; buvid4=mock-device-4";
  const secondVideo = "BV1TESTTEST2";
  const fallback = fixture();
  const sb = createSandbox({ transport: (input, init) => {
    const { pathname } = new URL(input);
    if (pathname === seriesList) return Response.json({ code: 0, data: { list: [{ number: 10 }, { number: 11 }] } });
    if (pathname === seriesOne) {
      if (init.headers.Cookie !== retryCookie) return Response.json({ code: -352 });
      return Response.json({ code: 0, data: { list: [
        { bvid: MOCK_VIDEO, aid: 10, cid: 101 },
        { bvid: secondVideo, aid: 11, cid: 102 },
      ] } });
    }
    return fallback(input, init);
  } });
  sb.kv.set("auth:v1", { value: { cookie: loginCookie }, expires: Infinity });

  const query = { tab: "popular", subFilter: "weekly", pageSize: 1 };
  const first = await sb.action("listFeed", { ...query, page: 1 });
  assert.deepEqual(first.items.map(item => item.bvid), [MOCK_VIDEO], first.notice);
  assert.equal(first.activeSubFilter, "weekly");
  assert.equal(first.loggedIn, true);
  assert.equal(first.hasMore, true);
  assert.deepEqual(sb.requests.map(row => row.path), [NAV_PATH, seriesList, seriesOne, devicePath, seriesOne]);
  const [, list, initial, device, retry] = sb.requests;
  assert.equal(list.headers.Cookie, loginCookie);
  assert.equal(initial.headers.Cookie, loginCookie);
  assert.equal(device.headers.Cookie, loginCookie);
  assert.equal(retry.headers.Cookie, retryCookie);
  for (const row of [list, initial, retry]) {
    const params = new URL(row.url).searchParams;
    assert.match(params.get("w_rid"), /^[a-f\d]{32}$/);
    assert.ok(Number(params.get("wts")) > 0);
    if (row.path === seriesOne) assert.equal(params.get("number"), "11");
  }
  assert.equal(sb.kv.get("weekly:v1")?.value.length, 2);

  const requestCount = sb.requests.length;
  const second = await sb.action("listFeed", { ...query, page: 2 });
  assert.deepEqual(second.items.map(item => item.bvid), [secondVideo], second.notice);
  assert.equal(second.hasMore, false);
  assert.equal(sb.requests.length, requestCount);
});

test("sandbox weekly popular falls back to the public App API and caches normalized videos", async t => {
  const seriesList = "/x/web-interface/popular/series/list";
  const seriesOne = "/x/web-interface/popular/series/one";
  const appSeries = "/x/v2/show/popular/selected/series";
  const appVideos = "/x/v2/show/popular/selected";
  const loginCookie = "SESSDATA=mock; bili_jct=mock-csrf; DedeUserID=77";
  const retryCookie = loginCookie + "; buvid3=mock-device-3; buvid4=mock-device-4";
  const series = [{ number: 405 }, { number: 406 }];
  const secondVideo = "BV1TESTTEST2";
  const cover = "http://i2.hdslb.com/bfs/archive/weekly.jpg";
  const fallback = fixture();
  for (const [code, data] of [[-352, series], [-412, { list: series }]]) {
    await t.test("Web still returns " + code + " after device retry", async () => {
      const sb = createSandbox({ transport: (input, init) => {
        const { pathname } = new URL(input);
        if (pathname === seriesList || pathname === seriesOne) return Response.json({ code });
        if (pathname === appSeries) return Response.json({ code: 0, data });
        if (pathname === appVideos) {
          return Response.json({ code: 0, data: { list: [
            { goto: "av", bvid: MOCK_VIDEO, param: "117863465615436", title: "每周视频", cover,
              cover_right_text_1: "11:43", author_id: 702149749, right_desc_1: "测试 UP",
              right_desc_2: "352.4万观看 · 2026年12月28日" },
            { goto: "bangumi", bvid: "BV1TESTTEST3", title: "非视频条目" },
            { bvid: secondVideo, param: "11", title: "第二条" },
          ] } });
        }
        return fallback(input, init);
      } });
      sb.kv.set("auth:v1", { value: { cookie: loginCookie }, expires: Infinity });

      const query = { tab: "popular", subFilter: "weekly", pageSize: 1 };
      const first = await sb.action("listFeed", { ...query, page: 1 });
      assert.equal(first.items.length, 1, first.notice);
      assert.equal(first.activeSubFilter, "weekly");
      assert.equal(first.loggedIn, true);
      assert.equal(first.hasMore, true);
      const [item] = first.items;
      assert.equal(item.bvid, MOCK_VIDEO);
      assert.equal(item.aid, 117863465615436);
      assert.equal(item.title, "每周视频");
      assert.equal(item.cover, "https://i2.hdslb.com/bfs/archive/weekly.jpg@640w_360h_1c.webp");
      assert.equal(item.ownerMid, "702149749");
      assert.equal(item.ownerName, "测试 UP");
      assert.equal(item.duration, 703);
      assert.equal(item.viewCount, 3524000);
      assert.equal(item.pubdate, Date.parse("2026-12-28T00:00:00+08:00") / 1000);

      assert.deepEqual(sb.requests.map(row => row.path), [
        NAV_PATH, seriesList, "/x/frontend/finger/spi", seriesList, appSeries, seriesOne, seriesOne, appVideos,
      ]);
      const [, list, , listRetry, appSeriesRequest, videos, videosRetry, appVideosRequest] = sb.requests;
      assert.equal(list.headers.Cookie, loginCookie);
      assert.equal(videos.headers.Cookie, loginCookie);
      assert.equal(listRetry.headers.Cookie, retryCookie);
      assert.equal(videosRetry.headers.Cookie, retryCookie);
      for (const row of [appSeriesRequest, appVideosRequest]) {
        const url = new URL(row.url);
        assert.equal(url.origin, "https://app.bilibili.com");
        assert.equal(url.searchParams.get("type"), "weekly_selected");
        assert.equal(url.searchParams.has("w_rid"), false);
        assert.equal(row.headers.Cookie, undefined);
      }
      assert.equal(new URL(appVideosRequest.url).searchParams.get("number"), "406");
      assert.equal(sb.kv.get("weekly:v1")?.value.length, 2);

      const requestCount = sb.requests.length;
      const second = await sb.action("listFeed", { ...query, page: 2 });
      assert.deepEqual(second.items.map(item => item.bvid), [secondVideo], second.notice);
      assert.equal(second.items[0].viewCount, 0);
      assert.equal(second.items[0].pubdate, 0);
      assert.equal(second.hasMore, false);
      assert.equal(sb.requests.length, requestCount);
    });
  }
});

test("sandbox public popular signs the request and retries -352 with device cookies", async () => {
  const path = "/x/web-interface/popular";
  const deviceCookie = "buvid3=mock-device-3; buvid4=mock-device-4";
  const fallback = fixture();
  const sb = createSandbox({ transport: (input, init) => {
    if (new URL(input).pathname !== path) return fallback(input, init);
    if (init.headers.Cookie !== deviceCookie) return Response.json({ code: -352 });
    return Response.json({ code: 0, data: { list: [{ bvid: MOCK_VIDEO, aid: 10, cid: 101 }], no_more: true } });
  } });

  const feed = await sb.action("listFeed", { tab: "popular" });
  assert.deepEqual(feed.items.map(item => item.bvid), [MOCK_VIDEO], feed.notice);
  assert.equal(feed.activeSubFilter, "");
  assert.equal(feed.hasMore, false);
  assert.deepEqual(sb.requests.map(row => row.path), [NAV_PATH, path, "/x/frontend/finger/spi", path]);
  const [, initial, , retry] = sb.requests;
  assert.equal(initial.headers.Cookie, undefined);
  assert.equal(retry.headers.Cookie, deviceCookie);
  for (const row of [initial, retry]) {
    const params = new URL(row.url).searchParams;
    assert.match(params.get("w_rid"), /^[a-f\d]{32}$/);
    assert.ok(Number(params.get("wts")) > 0);
    assert.equal(params.get("pn"), "1");
    assert.equal(params.get("ps"), "24");
  }

  const dynamic = await sb.action("listFeed", { tab: "dynamic" });
  assert.deepEqual(dynamic.items.map(item => item.bvid), [MOCK_VIDEO], dynamic.notice);
  assert.deepEqual(dynamic.subFilters, []);
  assert.match(dynamic.notice, /当前展示热门视频/);
});

test("sandbox weekly popular keeps the selected filter and all options when upstream fails", async () => {
  const fallback = fixture();
  const sb = createSandbox({ transport: (input, init) => {
    if (new URL(input).pathname === "/x/web-interface/popular/series/list") return Response.json({ code: -500 });
    return fallback(input, init);
  } });
  const feed = await sb.action("listFeed", { tab: "popular", subFilter: "weekly" });
  assert.deepEqual(feed.items, []);
  assert.equal(feed.activeSubFilter, "weekly");
  assert.deepEqual(feed.subFilters.map(filter => filter.value), [
    "", "weekly", "rank:0", "rank:1", "rank:3", "rank:4", "rank:36", "rank:188", "rank:177", "rank:181",
  ]);
  assert.equal(feed.notice, "B站接口暂不可用（-500）");
});

test("sandbox subscription cache, aggregate, real page parameters, and local progress across VM instances", async () => {
  const sb = createSandbox({ transport: fixture() });
  const added = await sb.action("toggleSubscription", { mid: MOCK_MID });
  assert.equal(added.subscribed, true);
  assert.equal(added.items[0]?.fans, 66);
  assert.deepEqual((await sb.action("listSubscriptions")).items, added.items);
  const merged = await sb.action("listFeed", { tab: "subscriptions", page: 1, pageSize: 10 });
  const other = await sb.action("listFeed", { tab: "subscriptions", page: 2, pageSize: 10 });
  assert.equal(merged.subFilters[1]?.value, MOCK_MID);
  assert.equal(merged.items.length, 10);
  assert.notEqual(merged.items[0].id, other.items[0]?.id);
  assert.equal(sb.requests.filter(row => row.path === "/x/space/wbi/arc/search").length, 1);
  const selected = await sb.action("listFeed", { tab: "subscriptions", subFilter: MOCK_MID, page: 2 });
  assert.equal(selected.items.length, 24);
  assert.equal(selected.activeSubFilter, MOCK_MID);
  assert.ok(sb.requests.some(row => row.path === "/x/space/wbi/arc/search" && new URL(row.url).searchParams.get("pn") === "2"));
  const dynamic = await sb.action("listFeed", { tab: "dynamic" });
  assert.ok(dynamic.items[0]?.subscribed);

  const payload = { itemId: "bili:" + MOCK_VIDEO + ":102", durationSec: 120 };
  assert.equal((await sb.action("reportProgress", { ...payload, positionSec: 38 })).progressSec, 38);
  const detail = await sb.action("inspectVideo", { bvid: MOCK_VIDEO });
  assert.equal(detail.parts[1]?.progressSec, 38);
  assert.equal(detail.owner.subscribed, true);
  assert.deepEqual(detail.qualities.map(({ qn, needsLogin }) => [qn, needsLogin]), [[120, true], [32, false]]);
  const play = await sb.action("preparePlay", { bvid: MOCK_VIDEO, cid: 102, mode: "mp4" });
  status("preparePlay", play);
  assert.equal(play.streamType, "mp4");
  assert.equal(play.startIndex, 1);
  assert.equal(play.items[1].startTime, 38);
  assert.equal((await sb.action("reportProgress", { ...payload, positionSec: 107 })).completed, true);
  const replay = await sb.action("preparePlay", { bvid: MOCK_VIDEO, cid: 102, mode: "mp4" });
  assert.equal(replay.items[1].startTime, 0);
  assert.equal((await sb.action("inspectVideo", { bvid: MOCK_VIDEO })).parts[1]?.completed, true);
  const removed = await sb.action("toggleSubscription", { mid: MOCK_MID });
  assert.deepEqual(removed, { subscribed: false, count: 0, items: [] });
  assert.deepEqual((await sb.action("listSubscriptions")).items, []);
});

test("sandbox authenticated feeds, QR user KV session and throttled history writeback", async () => {
  const sb = createSandbox({ transport: fixture() });
  sb.kv.set("auth:v1", {
    value: { cookie: "SESSDATA=mock; bili_jct=mock-csrf; DedeUserID=77", mid: "77", name: "Mock", face: "", updatedAt: 1 },
    expires: Infinity,
  });
  const dynamic = await sb.action("listFeed", { tab: "dynamic" });
  assert.equal(dynamic.loggedIn, true);
  assert.equal(dynamic.items[0]?.duration, 240);
  assert.equal(dynamic.nextCursor, "next+/");
  const nextDynamic = await sb.action("listFeed", { tab: "dynamic", page: 2, cursor: dynamic.nextCursor });
  assert.equal(nextDynamic.hasMore, false);
  const following = await sb.action("listFeed", { tab: "subscriptions", subFilter: "59" });
  assert.equal(following.subFilters[1]?.value, "59");
  await sb.action("listFeed", { tab: "subscriptions", subFilter: "59" });
  assert.equal(sb.requests.filter(row => row.path === "/x/relation/followings").length, 1);
  const toview = await sb.action("listFeed", { tab: "toview" });
  assert.equal(toview.items[0]?.progressSec, 31);
  const favorites = await sb.action("listFeed", { tab: "favorites", page: 2 });
  assert.deepEqual(favorites.subFilters, [{ value: "456", label: "收藏夹", count: 27 }]);
  assert.equal(favorites.activeSubFilter, "456");
  assert.equal(favorites.hasMore, false);
  assert.equal((await sb.action("homeVideos", { kind: "toview" })).items.length, 1);
  sb.settings.showHomeSection = false;
  assert.deepEqual(await sb.action("homeVideos"), { items: [] });
  const report = { bvid: MOCK_VIDEO, aid: 10, cid: 101, durationSec: 120, positionSec: 30 };
  assert.equal((await sb.action("reportProgress", report)).synced, true);
  assert.equal((await sb.action("reportProgress", { ...report, positionSec: 50 })).synced, false);
  await sb.action("reportProgress", { ...report, positionSec: 55, trigger: "episode-switch" });
  sb.advance(15001);
  await sb.action("reportProgress", { ...report, positionSec: 115 });
  assert.deepEqual(sb.requests.filter(row => row.path === "/x/v2/history/report").map(row =>
    new URLSearchParams(row.body).get("progress")), ["30", "55", "-1"]);
  assert.deepEqual(await sb.action("removeFromToview", { aid: 10 }), { ok: true });
});

test("sandbox DASH v0 and v1 indexes, quality deduplication, lazy episodes, CDN retry and range fallback", async () => {
  const sb = createSandbox({ transport: fixture({ course: true }) });
  const play = await sb.action("preparePlay", { bvid: MOCK_VIDEO, cid: 102, mode: "hls", codec: "avc" });
  status("preparePlay", play);
  assert.equal(play.streamType, "hls");
  assert.equal(play.startIndex, 1);
  assert.equal(play.items.length, 3);
  assert.ok(play.items.every(item => !Object.hasOwn(item, "headers") && !item.isLive));
  assert.ok(play.items.every(item => item.danmaku.format === "dandanplay" &&
    Number(new URL(item.danmaku.url).searchParams.get("cid")) === item.cid));
  assert.equal(sb.requests.filter(row => row.path === "/x/player/wbi/playurl").length, 1);
  const master = await sb.serve(play.items[play.startIndex].url);
  const { audioUrl, videoUrls } = masterTracks(master);
  assert.equal(videoUrls.length, 2);
  assert.match(master.body, /CODECS="avc1.640033,mp4a.40.2"/);
  assert.doesNotMatch(master.body, /hev1/);
  const segments = mediaSegments(await sb.serve(videoUrls[0]));
  assert.equal(segments.length, 2);
  assert.deepEqual(segments.map(({ duration, offset, length }) => [duration, offset, length]), [
    [4.444, 163, 500], [5.555, 663, 700],
  ]);
  const audios = mediaSegments(await sb.serve(audioUrl));
  assert.equal(audios[0].offset, 2 ** 32 + 167);
  const fallback = mediaSegments(await sb.serve(videoUrls[1]));
  assert.equal(fallback.length, 1);
  assert.equal(fallback[0].offset + fallback[0].length, 1536);
  const seg = await sb.serve(segments[0].url);
  proxyStream(seg);
  assert.equal(new URL(seg.url).hostname, "cdn.example.net");
  const refreshed = await sb.serve(segments[0].url, { upstreamStatus: 403 });
  proxyStream(refreshed);
  assert.equal(new URL(refreshed.url).hostname, "backup.example.net");
  masterTracks(await sb.serve(play.items[2].url));
  sb.advance(16 * 60 * 1000);
  proxyStream(await sb.serve(segments[0].url));
  const sid = new URL(segments[0].url).searchParams.get("sid");
  sb.kv.delete("play:v1:" + sid);
  proxyStream(await sb.serve(segments[0].url));
});

test("proxy routes infer host retries per session track and respect the re-entry window", async () => {
  const sb = createSandbox({ transport: fixture() });
  const play = await sb.action("preparePlay", { bvid: MOCK_VIDEO, mode: "hls" });
  status("preparePlay HLS", play);
  const { audioUrl, videoUrls } = masterTracks(await sb.serve(play.items[0].url));
  const videoSeg = mediaSegments(await sb.serve(videoUrls[0]))[0].url;
  const audioSeg = mediaSegments(await sb.serve(audioUrl))[0].url;
  const mp4 = await sb.action("preparePlay", { bvid: MOCK_VIDEO, mode: "mp4" });
  status("preparePlay MP4", mp4);
  const urls = [videoSeg, mp4.items[0].url];
  const playurlCount = () => sb.requests.filter(row => row.path === "/x/player/wbi/playurl").length;
  async function assertCDN(url, hostname) {
    const response = await sb.serve(url);
    proxyStream(response);
    assert.equal(new URL(response.url).hostname, hostname);
  }

  const initialCalls = playurlCount();
  for (const url of urls) await assertCDN(url, "cdn.example.net");
  sb.advance(1499);
  for (const url of urls) await assertCDN(url, "cdn.example.net");
  assert.equal(playurlCount(), initialCalls);

  sb.advance(1500);
  await assertCDN(audioSeg, "cdn.example.net");
  assert.equal(playurlCount(), initialCalls);
  for (const url of urls) await assertCDN(url, "backup.example.net");
  assert.equal(playurlCount(), initialCalls + 2);

  sb.advance(240001);
  for (const url of urls) await assertCDN(url, "backup.example.net");
  assert.equal(playurlCount(), initialCalls + 2);
});

test("sandbox falls back from invalid sidx to signed MP4, including for lazy episodes", async () => {
  const sb = createSandbox({ transport: fixture({ failInitialIndex: true }) });
  const play = await sb.action("preparePlay", { bvid: MOCK_VIDEO, mode: "auto" });
  status("preparePlay", play);
  assert.equal(play.mode, "mp4");
  assert.equal(play.streamType, play.mode);
  assert.match(play.items[0].url, /\/stream\/video\.mp4\?/);
  proxyStream(await sb.serve(play.items[0].url));
  const redirect = await sb.serve(play.items[1].url);
  assert.equal(redirect.status, 302);
  proxyStream(await sb.serve(redirect.headers.Location));
  const failed = await sb.action("preparePlay", { bvid: "invalid" });
  assert.equal(failed.ok, false);
  assert.ok(failed.error);
  assert.equal(failed.error, failed.notice);
  assert.equal(failed.reason, failed.notice);
});

test("live B站 QR generation renders the issued official login URL", { timeout: 15000 }, async () => {
  const sb = createSandbox();
  const { key, url, qrSvgDataUrl } = await sb.action("bilibiliQrGenerate");
  assert.ok(key);
  const loginUrl = new URL(url);
  assert.equal(loginUrl.protocol, "https:");
  assert.ok(loginUrl.hostname.endsWith(".bilibili.com"));
  assert.equal(loginUrl.searchParams.get("qrcode_key"), key);
  parseQrSvg(qrSvgDataUrl);
});

test("live B站 public popular, virtual ranking pages and signed-out feeds", { timeout: 35000 }, async () => {
  const sb = createSandbox();
  const popular = await sb.action("listFeed", { tab: "popular" });
  assert.ok(popular.items.length, popular.notice);
  assert.equal(popular.loggedIn, false);
  assert.ok(popular.subFilters.some(filter => filter.value === "weekly"));
  assert.ok(popular.items[0].cover.startsWith("https://"));
  const rank1 = await sb.action("listFeed", { tab: "popular", subFilter: "rank:0", page: 1 });
  const rankingRequests = sb.requests.filter(row => row.path === "/x/web-interface/ranking/v2").length;
  const rank2 = await sb.action("listFeed", { tab: "popular", subFilter: "rank:0", page: 2 });
  assert.equal(rank1.items.length, 24, rank1.notice);
  assert.equal(rank2.items.length, 24, rank2.notice);
  assert.ok(rank1.hasMore && rank2.hasMore);
  assert.ok(rank2.items.every(item => !rank1.items.some(first => first.bvid === item.bvid)));
  assert.equal(sb.requests.filter(row => row.path === "/x/web-interface/ranking/v2").length, rankingRequests);
  const dynamic = await sb.action("listFeed", { tab: "dynamic" });
  assert.ok(dynamic.items.length, dynamic.notice);
  assert.match(dynamic.notice, /当前展示热门视频/);
  for (const tab of ["toview", "favorites"]) {
    const data = await sb.action("listFeed", { tab });
    assert.deepEqual(data.items, []);
    assert.match(data.notice, /登录 B站/);
    assert.equal(data.loggedIn, false);
  }
  const home = await sb.action("homeVideos", { limit: 3 });
  assert.equal(home.items.length, 3);

  const weekly1 = await sb.action("listFeed", { tab: "popular", subFilter: "weekly", page: 1 });
  assert.ok(weekly1.items.length, weekly1.notice);
  assert.equal(weekly1.activeSubFilter, "weekly");
  assert.match(weekly1.items[0].cover, /^https:\/\//);
  const weeklyPaths = ["/x/web-interface/popular/series/one", "/x/v2/show/popular/selected"];
  const weeklyRequestCount = () => sb.requests.filter(row => weeklyPaths.includes(row.path)).length;
  const weeklyRequests = weeklyRequestCount();
  assert.ok(weeklyRequests > 0);
  if (weekly1.hasMore) {
    const weekly2 = await sb.action("listFeed", { tab: "popular", subFilter: "weekly", page: 2 });
    assert.ok(weekly2.items.length, weekly2.notice);
    assert.equal(weekly2.activeSubFilter, "weekly");
    assert.match(weekly2.items[0].cover, /^https:\/\//);
    assert.equal(weeklyRequestCount(), weeklyRequests);
  }
});

test("live B站 public video and UP search plus BV and av direct links", { timeout: 35000 }, async () => {
  const sb = createSandbox();
  const result = await sb.action("listFeed", { tab: "favorites", keyword: "Linux", pageSize: 5 });
  assert.equal(result.items.length, 5, result.notice);
  assert.ok(result.matchedUps.length > 0 && result.matchedUps.length <= 4, result.notice);
  const direct = await sb.action("listFeed", { tab: "popular", keyword: LIVE_VIDEO });
  assert.equal(direct.items.length, 1, direct.notice);
  assert.equal(direct.items[0].bvid, LIVE_VIDEO);
  assert.equal(direct.items[0].directMatch, true);
  assert.ok(direct.items[0].cid && direct.items[0].aid && direct.items[0].duration > 0);
  assert.equal(direct.notice, "已识别视频，点击即可播放");
  const av = await sb.action("searchVideos", { keyword: "bilibili.com/video/av" + direct.items[0].aid });
  assert.equal(av.items[0]?.bvid, LIVE_VIDEO, av.notice);
});

test("live B站 popular video seg.so decodes Chinese danmaku into dandanplay JSON", { timeout: 20000 }, async t => {
  const responses = [];
  const sb = createSandbox({ transport: async (url, init) => {
    const response = await fetch(url, init);
    if (new URL(url).pathname === DANMAKU_PATH) responses.push(response);
    return response;
  } });
  const direct = await sb.action("listFeed", { keyword: LIVE_DANMAKU_VIDEO });
  const video = direct.items[0];
  assert.equal(video?.bvid, LIVE_DANMAKU_VIDEO, direct.notice);
  assert.ok(video.cid && video.duration > 0);
  const url = danmakuUrl(sb, { cid: video.cid, duration: video.duration });
  const response = await sb.serve(url);
  assert.equal(response.status, 200);
  assert.equal(response.contentType, JSON_CONTENT_TYPE);
  assert.ok(responses.length > 0);
  for (const upstream of responses) {
    assert.equal(upstream.status, 200);
    assert.equal(upstream.headers.get("content-encoding"), null);
  }
  const { count, comments } = JSON.parse(response.body);
  assert.equal(count, comments.length);
  assert.ok(comments.some(({ m }) => /\p{Script=Han}/u.test(m)));
  let lastTime = -1;
  for (const comment of comments) {
    const { cid, p, m } = comment;
    assert.deepEqual(Object.keys(comment), ["cid", "p", "m"]);
    assert.ok(Number.isFinite(cid) && cid > 0);
    assert.match(p, /^\d+\.\d{2},[145],\d+,[^,]+$/);
    assert.ok(typeof m === "string" && m.trim());
    const time = Number(p.split(",")[0]);
    assert.ok(time >= lastTime);
    lastTime = time;
  }
  assert.equal((await sb.serve(url)).kind, "cacheFile");
  t.diagnostic(`${video.bvid} cid=${video.cid}: ${count} comments from ${responses.length} segment(s)`);
});

test("live B站 creator landing, local aggregation and single creator pagination", { timeout: 45000 }, async t => {
  const sb = createSandbox();
  const direct = await sb.action("listFeed", { keyword: "space.bilibili.com/" + LIVE_MID });
  assert.equal(direct.matchedUps[0]?.mid, LIVE_MID, direct.notice);
  await sb.action("toggleSubscription", direct.matchedUps[0]);
  const aggregate = await sb.action("listFeed", { tab: "subscriptions" });
  const individual = await sb.action("listFeed", { tab: "subscriptions", subFilter: LIVE_MID, page: 2 });
  await t.test("creator profile with latest submissions", () => assert.ok(direct.items.length, direct.notice));
  await t.test("aggregated feeds for local subscriptions", () => {
    assert.ok(aggregate.items.length, aggregate.notice);
    assert.ok(aggregate.items.every(item => item.ownerMid === LIVE_MID && item.subscribed));
  });
  await t.test("selected creator page 2", () => {
    assert.equal(individual.activeSubFilter, LIVE_MID);
    assert.ok(individual.items.length, individual.notice);
    assert.ok(individual.items.every(item => !aggregate.items.some(first => first.bvid === item.bvid)));
  });
});

test("live B站 multi-part inspection, HLS from real video/audio sidx byte ranges, and MP4 proxy", { timeout: 55000 }, async () => {
  const sb = createSandbox();
  const detail = await sb.action("inspectVideo", { input: "bilibili.com/video/" + LIVE_VIDEO });
  status("inspectVideo", detail);
  assert.ok(detail.parts.length > 1);
  assert.ok(detail.qualities.length);
  const cid = detail.parts[0].cid;
  const hls = await sb.action("preparePlay", { bvid: LIVE_VIDEO, cid, mode: "hls" });
  status("preparePlay HLS", hls);
  assert.equal(hls.mode, "hls", JSON.stringify(sb.ranges.map(({ status }) => status)));
  assert.ok(detail.parts.every(part => hls.items.some(item => item.id === part.id)));
  assert.ok(hls.items.every(item => !Object.hasOwn(item, "headers")));
  const { audioUrl, videoUrls } = masterTracks(await sb.serve(hls.items[hls.startIndex].url));
  for (const url of [audioUrl, videoUrls[0]]) {
    const segments = mediaSegments(await sb.serve(url));
    assert.ok(segments.length > 1);
    proxyStream(await sb.serve(segments[0].url));
  }
  assert.ok(sb.ranges.filter(entry => entry.status === 206).length >= 2);
  const mp4 = await sb.action("preparePlay", { bvid: LIVE_VIDEO, cid, mode: "mp4" });
  status("preparePlay MP4", mp4);
  assert.equal(mp4.mode, "mp4");
  proxyStream(await sb.serve(mp4.items[mp4.startIndex].url));
});
