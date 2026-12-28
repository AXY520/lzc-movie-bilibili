import assert from "node:assert/strict";
import { createHash, randomBytes } from "node:crypto";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import vm from "node:vm";

const source = readFileSync(new URL("../backend.js", import.meta.url), "utf8");
const manifest = JSON.parse(readFileSync(new URL("../plugin.json", import.meta.url), "utf8"));
const LIVE_VIDEO = "BV1R81fzdEmb";
const LIVE_MID = "34842921";
const MOCK_VIDEO = "BV1TESTTEST1";
const MOCK_MID = "42";

function createSandbox({ settings = {}, transport = fetch } = {}) {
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
    return {
      ok: response.ok, status: response.status, url: response.url,
      headers: { get: name => response.headers.get(name) },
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
    },
    fetch(target, options = {}) {
      if (!Array.isArray(target)) return jsonFetch(target, options);
      batches.push(target.length);
      return Promise.all(Array.from(target, ({ url, ...init }) => jsonFetch(url, init)));
    },
    cache: {
      async fetchToCache({ key, url, headers, ttlSec, timeoutMs, maxBytes }) {
        assert.match(headers.Range, /^bytes=\d+-\d+$/);
        assert.equal(ttlSec, 3600);
        assert.equal(headers.Referer, "https://www.bilibili.com/");
        assert.ok(!headers.Cookie);
        const response = await send(url, { headers, timeoutMs });
        ranges.push({ url, range: headers.Range, status: response.status });
        if (response.status !== 206) {
          await response.body?.cancel();
          return { status: response.status };
        }
        const bytes = Buffer.from(await response.arrayBuffer());
        assert.ok(bytes.length <= maxBytes);
        cache.set(key, { bytes, expires: now + ttlSec * 1000 });
        return { status: response.status, size: bytes.length };
      },
      get(key, opts) {
        assert.equal(opts?.encoding, "base64");
        const entry = cache.get(key);
        if (!entry || entry.expires <= now) return { found: false };
        return { found: true, valueBase64: entry.bytes.toString("base64") };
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
    settings, requests, batches, ranges, signedUrls, kv, cache,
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

function fixture({ failInitialIndex = false, failSubmissions = false, course = false } = {}) {
  const owner = { mid: MOCK_MID, name: "测试 UP", face: "//i.example.net/avatar.jpg" };
  const raw = {
    aid: 10, cid: 101, bvid: MOCK_VIDEO, owner, title: "测试视频", pic: "http://i.example.net/video.jpg", duration: 240,
    pubdate: 41, pages: [{ cid: 101, page: 1, part: "第一集", duration: 120 }, { cid: 102, page: 2, part: "第二集", duration: 120 }],
  };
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
  assert.equal(manifest.minAppVersion, "1.0.8");
  assert.deepEqual(manifest.permissions, ["network", "storage"]);
  assert.deepEqual(manifest.runtime, { backend: "backend.js", frontend: { entry: "frontend.mjs", style: "style.css" } });
  assert.deepEqual(sb.routes(), ["stream", "master", "media", "seg"]);
  assert.deepEqual(manifest.contributes.serve, sb.routes().map(route => ({ route, auth: "signed" })));
  assert.deepEqual(sb.actions(), ["listFeed", "searchVideos", "homeVideos", "inspectVideo", "preparePlay", "reportProgress",
    "toggleSubscription", "listSubscriptions", "removeFromToview"]);
  const secret = manifest.settings.find(item => item.key === "bilibiliCookie");
  assert.equal(secret.secret, true);
  assert.equal(secret.type, "password");
  assert.ok(manifest.settings.every(item => !(item.secret && item.frontendReadable)));
});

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

test("sandbox authenticated feeds, secure settings and throttled history writeback", async () => {
  const sb = createSandbox({ transport: fixture(), settings: { bilibiliCookie: "SESSDATA=mock; bili_jct=mock-csrf; DedeUserID=77" } });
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
    assert.match(data.notice, /Cookie/);
    assert.equal(data.loggedIn, false);
  }
  const home = await sb.action("homeVideos", { limit: 3 });
  assert.equal(home.items.length, 3);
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
