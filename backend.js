"use strict";

const host = globalThis.host;
const API = "https://api.bilibili.com";
const APP_API = "https://app.bilibili.com";
const ORIGIN = "https://www.bilibili.com";
const PASSPORT_QR = "https://passport.bilibili.com/x/passport-login/web/qrcode";
const AUTH_KEY = "auth:v1";
const LOGIN_COOKIES = ["SESSDATA", "bili_jct", "DedeUserID", "DedeUserID__ckMd5", "sid"];
const DESKTOP_UA = "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";
const MEDIA_HEADERS = { "User-Agent": DESKTOP_UA, Referer: ORIGIN + "/", Origin: ORIGIN };
const WBI_MIXIN = [
  46, 47, 18, 2, 53, 8, 23, 32, 15, 50, 10, 31, 58, 3, 45, 35, 27, 43, 5, 49, 33, 9, 42, 19, 29, 28,
  14, 39, 12, 38, 41, 13, 37, 48, 7, 16, 24, 55, 40, 61, 26, 17, 0, 1, 60, 51, 30, 4, 22, 25, 54,
  21, 56, 59, 6, 63, 57, 62, 11, 36, 20, 34, 44, 52,
];
const PAGE_SIZE = 24;
const PLAY_TTL = 7200;
const PLAY_REFRESH_MS = 15 * 60 * 1000;
const PROXY_CACHE_TTL = 300;
const PROXY_RETRY_MIN_MS = 1500;
const PROXY_RETRY_MAX_MS = 240000;
const DANMAKU_TTL = 1800;
const DANMAKU_CONTENT_TYPE = "application/json; charset=utf-8";
const QUALITY_LABELS = {
  127: "8K 超高清", 126: "杜比视界", 125: "HDR 真彩色", 120: "4K 超清", 116: "1080P60 高帧率",
  112: "1080P+ 高码率", 80: "1080P 高清", 74: "720P60 高帧率", 64: "720P 高清",
  48: "720P", 32: "480P 清晰", 16: "360P 流畅", 6: "240P",
};
const POPULAR_FILTERS = [
  { value: "", label: "综合热门" },
  { value: "weekly", label: "每周必看" },
  ...[[0, "全站排行"], [1, "动画"], [3, "音乐"], [4, "游戏"], [36, "知识"],
    [188, "科技"], [177, "纪录片"], [181, "影视"]].map(([id, label]) => ({ value: "rank:" + id, label })),
];

function kvGet(key, fallback) {
  const result = host.kv.get(key);
  return result?.found ? result.value : fallback;
}

function kvSet(key, value, ttlSec) {
  host.kv.set(key, value, ttlSec ? { ttlSec } : undefined);
}

async function cached(key, ttlSec, load) {
  const value = kvGet(key, null);
  if (value !== null) return value;
  const fresh = await load();
  kvSet(key, fresh, ttlSec);
  return fresh;
}

function setting(key, fallback) {
  const value = host.settings.get(key);
  return value === undefined || value === null || value === "" ? fallback : value;
}

function int(value) {
  const n = Math.floor(Number(value));
  return Number.isSafeInteger(n) && n > 0 ? n : 0;
}

function midString(value) {
  return /^[1-9]\d{0,19}$/.test(String(value ?? "")) ? String(value) : "";
}

function bvidString(value) {
  const match = /^BV([A-Za-z0-9]{10})$/i.exec(String(value ?? ""));
  return match ? "BV" + match[1] : "";
}

function https(value) {
  return String(value || "").trim().replace(/^(?:http:)?\/\//i, "https://");
}

function biliThumbnail(value, avatar = false) {
  const url = https(value);
  const match = /^(https:\/\/i[a-z\d-]*\.hdslb\.com\/bfs\/)([^?#]+)([?#].*)?$/i.exec(url);
  if (!match) return url;
  const [, base, path, tail = ""] = match;
  if (/@|%40|\.(?:gif|svgz?)$/i.test(path) || (avatar && !path.startsWith("face/"))) return url;
  const size = avatar ? "128w_128h" : "640w_360h";
  return `${base}${path}@${size}_1c.webp${tail}`;
}

function cleanText(value) {
  const entities = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " " };
  return String(value ?? "").replace(/<\/?em\b[^>]*>/gi, "").replace(
    /&(#x[\da-f]+|#\d+|amp|lt|gt|quot|apos|nbsp);/gi,
    (entity, key) => {
      if (key[0] !== "#") return entities[key.toLowerCase()] || entity;
      const n = key[1].toLowerCase() === "x" ? parseInt(key.slice(2), 16) : Number(key.slice(1));
      return n <= 0x10ffff ? String.fromCodePoint(n) : entity;
    }
  ).trim();
}

function seconds(value) {
  const parts = String(value ?? "").split(":");
  return int(parts.reduce((total, part) => total * 60 + Number(part), 0));
}

function count(value) {
  const match = /^([\d.]+)\s*([万亿])$/.exec(String(value || ""));
  return match ? int(Number(match[1]) * (match[2] === "万" ? 10000 : 100000000)) : int(value);
}

function cookieParts(value) {
  const pairs = new Map();
  for (const part of String(value || "").split(";")) {
    const at = part.indexOf("=");
    const key = part.slice(0, at).trim();
    const val = part.slice(at + 1).trim();
    if (at > 0 && /^[\w-]+$/.test(key) && val && !/[\r\n]/.test(val)) pairs.set(key, val);
  }
  return pairs;
}

function accountFromCookie(pairs, source, profile = {}) {
  const loggedIn = pairs.has("SESSDATA");
  return {
    loggedIn,
    cookie: loggedIn ? Array.from(pairs, ([key, value]) => key + "=" + value).join("; ") : "",
    source: loggedIn ? source : "none",
    mid: loggedIn ? midString(profile.mid) || midString(pairs.get("DedeUserID")) : "",
    csrf: loggedIn ? pairs.get("bili_jct") || "" : "",
    name: loggedIn ? profile.name || "" : "",
    face: loggedIn ? profile.face || "" : "",
    updatedAt: loggedIn ? profile.updatedAt || 0 : 0,
  };
}

function account() {
  const saved = kvGet(AUTH_KEY, null);
  return accountFromCookie(cookieParts(saved?.cookie), "qr", saved || {});
}

function publicAuth({ loggedIn, source, mid, name, face, updatedAt }) {
  return { loggedIn, source, mid, name: name || (mid ? "UID " + mid : ""), face: biliThumbnail(face, true), updatedAt };
}

function requestHeaders(cookie) {
  return { ...MEDIA_HEADERS, Accept: "application/json, text/plain, */*", ...(cookie ? { Cookie: cookie } : {}) };
}

function queryString(params) {
  return Object.entries(params).map(([key, value]) => encodeURIComponent(key) + "=" + encodeURIComponent(String(value))).join("&");
}

function apiRequest(path, params, cookie, form) {
  const query = typeof params === "string" ? params : queryString(params || {});
  const headers = requestHeaders(cookie);
  const options = { timeoutMs: 8000, headers };
  if (form) {
    headers["Content-Type"] = "application/x-www-form-urlencoded";
    options.method = "POST";
    options.body = queryString(form);
  }
  return { url: API + path + (query ? "?" + query : ""), ...options };
}

async function sendRequest({ url, ...options }) {
  try {
    return await host.fetch(url, options);
  } catch {
    throw new Error("B站网络请求失败，请稍后重试");
  }
}

async function responseJson(res) {
  if (!res?.ok) {
    const error = new Error("B站请求失败（HTTP " + (res?.status || 0) + "）");
    error.code = res?.status === 412 ? -412 : res?.status;
    throw error;
  }
  try {
    return await res.json();
  } catch {
    throw new Error("B站接口返回了无法读取的数据");
  }
}

function apiData(json) {
  if (json?.code === 0) return json.data ?? json.result ?? {};
  const code = Number(json?.code) || 0;
  const error = new Error("B站接口暂不可用（" + code + "）");
  error.code = code;
  throw error;
}

async function api(path, params, acct, form) {
  return apiData(await responseJson(await sendRequest(apiRequest(path, params, acct?.cookie, form))));
}

async function appApi(path, params) {
  const url = APP_API + path + "?" + queryString(params);
  return apiData(await responseJson(await sendRequest({ url, headers: requestHeaders(), timeoutMs: 8000 })));
}

async function nav(acct) {
  // Anonymous nav returns -101 with public WBI keys in data.
  return await responseJson(await sendRequest(apiRequest("/x/web-interface/nav", {}, acct.cookie)));
}

async function accountProfile(acct) {
  try {
    const { code, data } = await nav(acct);
    if (code === -101 || data?.isLogin === false) return { loggedIn: false, mid: acct.mid };
    if (code === 0 && data) {
      return { mid: midString(data.mid) || acct.mid, name: String(data.uname || "").trim(), face: https(data.face) };
    }
  } catch {
    // A temporary nav failure still allows the UID from the Cookie to be shown.
  }
  return { mid: acct.mid };
}

async function authStatus() {
  return publicAuth(account());
}

function clearFollowingCaches(...mids) {
  for (const mid of new Set(mids.filter(Boolean))) host.kv.delete("following:v1:" + mid);
}

function qrRequest(path, params = {}) {
  return sendRequest({
    url: PASSPORT_QR + path + "?" + queryString({ ...params, source: "main-fe-header" }),
    headers: requestHeaders(),
    timeoutMs: 8000,
  });
}

function qrCookies(res, redirect) {
  const pairs = new Map();
  const headers = res.headers?.setCookies?.() ?? res.setCookies ?? [];
  for (const header of headers) {
    for (const [name, value] of cookieParts(String(header).split(";", 1)[0])) pairs.set(name, value);
  }
  if (redirect) {
    try {
      const { searchParams } = new URL(redirect);
      for (const name of LOGIN_COOKIES) {
        const value = searchParams.get(name);
        if (!pairs.has(name) && value && !/[;\r\n]/.test(value)) pairs.set(name, value);
      }
    } catch {
      // The response can carry the complete Cookie in Set-Cookie alone.
    }
  }
  return pairs;
}

async function wbiKey(acct) {
  return cached("wbi:v1", 1500, async () => {
    const img = (await nav(acct)).data?.wbi_img;
    const raw = [img?.img_url, img?.sub_url].map(url => String(url || "").split("/").pop().split(".")[0]).join("");
    if (!/^[a-z0-9]{64}$/i.test(raw)) throw new Error("B站 WBI 签名暂不可用");
    return WBI_MIXIN.slice(0, 32).map(i => raw[i]).join("");
  });
}

function wbiQuery(params, key) {
  const all = { ...params, wts: Math.floor(Date.now() / 1000) };
  const query = queryString(Object.fromEntries(Object.keys(all).sort().map(name => [name, String(all[name]).replace(/[!'()*]/g, "")])));
  const bytes = new TextEncoder().encode(query + key);
  const hash = atob(host.crypto.hash("md5", btoa(Array.from(bytes, byte => String.fromCharCode(byte)).join(""))));
  const hex = Array.from(hash, char => char.charCodeAt(0).toString(16).padStart(2, "0")).join("");
  return query + "&w_rid=" + hex;
}

async function wbiApi(path, params, acct, key) {
  return api(path, wbiQuery(params, key || await wbiKey(acct)), acct);
}

async function publicWbiApi(path, params, acct, key) {
  key ||= await wbiKey(acct);
  try {
    return await wbiApi(path, params, acct, key);
  } catch (error) {
    if (![-352, -412].includes(error.code)) throw error;
    return wbiApi(path, params, { cookie: await deviceCookie(acct) }, key);
  }
}

async function lookupInput(value) {
  const input = String(value ?? "").trim();
  const bv = bvidString(input);
  if (bv) return { bvid: bv };
  const av = /^av([1-9]\d{0,15})$/i.exec(input);
  if (av && int(av[1])) return { aid: int(av[1]) };
  const up = /^(?:uid|up)\s*:\s*([1-9]\d{0,19})$/i.exec(input);
  if (up) return { mid: up[1] };

  const link = input.match(/(?:https?:\/\/)?(?:(?:www\.|m\.|space\.)?bilibili\.com|b23\.tv)\/[^\s<>"，。]+/i)?.[0];
  if (!link) return null;
  let url = new URL(/^https?:\/\//i.test(link) ? link : "https://" + link);
  for (let hop = 0; hop < 6; hop++) {
    if (url.hostname === "space.bilibili.com") {
      const mid = midString(url.pathname.split("/")[1]);
      return mid ? { mid } : null;
    }
    if (["bilibili.com", "www.bilibili.com", "m.bilibili.com"].includes(url.hostname)) {
      const id = /^\/video\/([^/]+)/i.exec(url.pathname)?.[1];
      const bvid = bvidString(id);
      const aid = /^av([1-9]\d{0,15})$/i.test(id || "") ? int(id.slice(2)) : 0;
      if (bvid || aid) return { bvid, aid, page: int(url.searchParams.get("p")) };
      return null;
    }
    if (url.hostname !== "b23.tv" || url.username || url.password || url.port || !/^https?:$/.test(url.protocol)) break;
    const res = await host.fetch(url.toString(), { redirect: "manual", headers: MEDIA_HEADERS, timeoutMs: 6000 });
    const location = res.headers?.get("location");
    const next = res.status >= 300 && res.status < 400 ? location : res.url;
    if (!next) break;
    url = new URL(next, url);
  }
  throw new Error("无法解析 B站短链接");
}

function videoRef(payload) {
  return { bvid: bvidString(payload.bvid), aid: int(payload.aid) };
}

async function viewVideo(ref, acct) {
  if (!ref.bvid && !ref.aid) throw new Error("请输入有效的 BV 号、av 号或 B站视频链接");
  return api("/x/web-interface/view", ref.bvid ? { bvid: ref.bvid } : { aid: ref.aid }, acct);
}

function subscriptions() {
  return kvGet("subs:v1", []);
}

function upCard(row, source, subscribed) {
  const mid = midString(row.mid ?? row.uid);
  return {
    mid, name: cleanText(row.name || row.uname) || "UP 主 " + mid, face: https(row.face || row.upic),
    sign: cleanText(row.sign || row.usign), fans: int(row.fans ?? row.fan ?? row.follower),
    subscribed, source,
  };
}

function withAvatarThumbnail(up) {
  return { ...up, face: biliThumbnail(up.face, true) };
}

async function upInfo(mid, acct) {
  return cached("up:v1:" + mid, 600, async () => {
    let data;
    try {
      data = await wbiApi("/x/space/wbi/acc/info", { mid }, acct);
    } catch {
      const result = await api("/x/web-interface/card", { mid }, acct);
      data = { ...result.card, follower: result.follower };
    }
    return upCard({ ...data, mid }, "bili", false);
  });
}

function itemId(bvid, cid) {
  return "bili:" + bvid + ":" + cid;
}

function videoCard(row) {
  const bvid = bvidString(row.bvid || row.bv_id);
  const aid = int(row.aid ?? row.id);
  const owner = row.owner || row.upper || {};
  return {
    id: bvid || (aid ? "av" + aid : ""),
    bvid, aid, cid: int(row.cid ?? row.pages?.[0]?.cid ?? row.pages?.[0]?.id),
    title: cleanText(row.title), cover: https(row.pic || row.cover),
    ownerMid: midString(owner.mid ?? row.mid), ownerName: cleanText(owner.name || row.author || row.uname),
    ownerFace: https(owner.face || row.upic), duration: seconds(row.duration ?? row.length),
    viewCount: count(row.stat?.view ?? row.cnt_info?.play ?? row.play),
    pubdate: int(row.pubdate ?? row.pubtime ?? row.ctime ?? row.created),
    pagesCount: int(row.videos ?? row.page ?? row.pages?.length) || 1,
    progressSec: int(row.progress), completed: Number(row.progress) === -1,
    subscribed: false, directMatch: false, tag: cleanText(row.tname || row.tag),
  };
}

function mergeProgress(items, subs) {
  const progress = kvGet("progress:v1", {});
  const latest = new Map();
  for (const [key, record] of Object.entries(progress)) {
    const bvid = key.split(":")[1];
    if (!latest.has(bvid) || latest.get(bvid).updatedAt < record.updatedAt) latest.set(bvid, record);
  }
  return items.filter(item => item.id).map(item => {
    const record = progress[itemId(item.bvid, item.cid)] || latest.get(item.bvid);
    return {
      ...item, subscribed: subs.has(item.ownerMid),
      cover: biliThumbnail(item.cover), ownerFace: biliThumbnail(item.ownerFace, true),
      progressSec: record ? record.progressSec : item.progressSec,
      completed: record ? record.completed : item.completed,
    };
  });
}

function paged(list, page, pageSize) {
  const offset = (page - 1) * pageSize;
  return { items: list.slice(offset, offset + pageSize), hasMore: list.length > offset + pageSize };
}

function subMap(items = subscriptions()) {
  return new Map(items.map(item => [item.mid, item]));
}

async function accountMid(acct) {
  if (acct.mid) return acct.mid;
  if (acct.source === "settings") return (await settingsProfile(acct)).mid;
  return midString((await nav(acct)).data?.mid);
}

async function allSubscriptions(acct, local) {
  if (!acct.loggedIn) return local;
  try {
    const mid = await accountMid(acct);
    if (!mid) return local;
    const following = await cached("following:v1:" + mid, 600, async () => {
      const data = await api("/x/relation/followings", { vmid: mid, pn: 1, ps: 50 }, acct);
      return (data.list || []).map(row => upCard(row, "bili", true)).filter(up => up.mid);
    });
    const byMid = subMap(local);
    for (const up of following) if (!byMid.has(up.mid)) byMid.set(up.mid, up);
    return Array.from(byMid.values());
  } catch {
    return local;
  }
}

async function submissions(up, page, acct, key) {
  const playlistKey = "creator-list-active:v1:" + up.mid;
  if (!kvGet(playlistKey, false)) {
    try {
      const data = await publicWbiApi("/x/space/wbi/arc/search", { mid: up.mid, ps: PAGE_SIZE, pn: page, order: "pubdate" }, acct, key);
      const rows = data.list?.vlist || [];
      return {
        items: rows.map(row => videoCard({ ...row, owner: { mid: up.mid, name: row.author || up.name, face: up.face } })),
        hasMore: data.page?.count != null ? int(data.page.count) > page * PAGE_SIZE : rows.length === PAGE_SIZE,
      };
    } catch (error) {
      if (![-352, -412].includes(error.code)) throw error;
    }
  }
  const data = await creatorPlaylist(up, page);
  kvSet(playlistKey, true, 90);
  return data;
}

async function creatorPlaylist(up, page) {
  // The public 播放全部 list uses a video ID as its cursor.
  let oid = "";
  for (let current = 1; current <= page; current++) {
    const data = await cached("creator-list:v1:" + up.mid + ":" + oid, 90, async () => {
      const result = await api("/x/v2/medialist/resource/list", {
        type: 1, biz_id: up.mid, ps: PAGE_SIZE, sort_field: 1, desc: true, oid, otype: 2, with_current: !oid,
      });
      const rows = result.media_list || [];
      const next = int(rows[rows.length - 1]?.id);
      return {
        items: rows.filter(row => row.type === 2 || !row.type).map(row => videoCard({ ...row, upper: row.upper || up })),
        hasMore: Boolean(result.has_more && next && String(next) !== oid), next,
        total: int(result.total_count),
      };
    });
    if (current === page) return { items: data.items, hasMore: data.hasMore };
    if (!data.hasMore || (data.total && (page - 1) * PAGE_SIZE >= data.total)) break;
    oid = String(data.next);
  }
  return { items: [], hasMore: false };
}

async function aggregate(ups, page, pageSize, acct) {
  const key = await wbiKey(acct);
  const results = [];
  const chosen = ups.slice(0, 6);
  for (let i = 0; i < chosen.length; i += 2) {
    const pair = chosen.slice(i, i + 2);
    const batch = await Promise.allSettled(pair.map(up => cached("latest:v1:" + up.mid, 90, async () => {
      return (await submissions(up, 1, acct, key)).items;
    })));
    results.push(...batch);
  }
  const byId = new Map();
  for (const result of results) {
    if (result.status !== "fulfilled") continue;
    for (const item of result.value) if (item.id && !byId.has(item.id)) byId.set(item.id, item);
  }
  const notice = results.every(result => result.status === "fulfilled") ? "" : "部分 UP 主投稿暂时无法获取，请稍后刷新";
  return { ...paged(Array.from(byId.values()).sort((a, b) => b.pubdate - a.pubdate), page, pageSize), notice };
}

function weeklyAppRow(row) {
  const description = String(row.right_desc_2 || "");
  const play = /^([\d.]+\s*[万亿]?)\s*观看/.exec(description)?.[1];
  const date = /(\d{4})年(\d{1,2})月(\d{1,2})日/.exec(description);
  const pubdate = date ? Date.UTC(Number(date[1]), Number(date[2]) - 1, Number(date[3])) / 1000 - 8 * 3600 : 0;
  return {
    bvid: row.bvid, aid: row.param, title: row.title, cover: row.cover,
    duration: row.cover_right_text_1,
    owner: { mid: row.author_id, name: row.right_desc_1 },
    play, pubdate,
  };
}

async function popular(filter, page, pageSize, acct) {
  let data;
  if (filter === "weekly") {
    const list = await cached("weekly:v1", 300, async () => {
      const type = "weekly_selected";
      let series;
      try {
        series = (await publicWbiApi("/x/web-interface/popular/series/list", {}, acct)).list || [];
      } catch (error) {
        if (![-352, -412].includes(error.code)) throw error;
        const result = await appApi("/x/v2/show/popular/selected/series", { type });
        series = Array.isArray(result) ? result : result.list || [];
      }
      const number = Math.max(0, ...series.map(item => int(item.number)));
      if (!number) return [];
      try {
        return (await publicWbiApi("/x/web-interface/popular/series/one", { number }, acct)).list || [];
      } catch (error) {
        if (![-352, -412].includes(error.code)) throw error;
      }
      const result = await appApi("/x/v2/show/popular/selected", { type, number });
      return (result.list || []).filter(row => !row.goto || row.goto === "av").map(weeklyAppRow);
    });
    data = paged(list, page, pageSize);
  } else if (filter.startsWith("rank:")) {
    const rid = filter.slice(5);
    const list = await cached("rank:v1:" + rid, 180, async () => {
      return (await publicWbiApi("/x/web-interface/ranking/v2", { rid, type: "all" }, acct)).list || [];
    });
    data = paged(list, page, pageSize);
  } else {
    const result = await publicWbiApi("/x/web-interface/popular", { pn: page, ps: pageSize }, acct);
    data = { items: result.list || [], hasMore: result.no_more != null ? !result.no_more : result.list?.length === pageSize };
  }
  return { ...data, items: data.items.map(videoCard) };
}

async function dynamic(page, pageSize, cursor, acct, local) {
  if (!acct.loggedIn) {
    if (local.length) {
      const data = await aggregate(local, page, pageSize, acct);
      return { ...data, notice: data.notice || "登录 B站可同步动态，当前展示本地订阅更新" };
    }
    return {
      ...await popular("", page, pageSize, acct), subFilters: [],
      notice: "登录 B站可同步动态，当前展示热门视频",
    };
  }
  const data = await api("/x/polymer/web-dynamic/v1/feed/all", { type: "video", page, ...(cursor ? { offset: cursor } : {}) }, acct);
  const items = [];
  for (const row of data.items || []) {
    const archive = row.modules?.module_dynamic?.major?.archive;
    if (!archive) continue;
    const author = row.modules.module_author || {};
    items.push(videoCard({
      ...archive, aid: archive.aid || archive.jump_url?.match(/\/av(\d+)/i)?.[1], duration: archive.duration_text,
      owner: { mid: author.mid, name: author.name, face: author.face }, pubdate: author.pub_ts, play: archive.stat?.play,
    }));
  }
  return { items, hasMore: Boolean(data.has_more), nextCursor: String(data.offset || "") };
}

async function toview(page, pageSize, acct) {
  if (!acct.loggedIn) return { items: [], notice: "登录 B站后可查看稍后再看" };
  const data = await api("/x/v2/history/toview/web", {}, acct);
  return paged((data.list || []).map(videoCard), page, pageSize);
}

async function favorites(filter, page, acct) {
  const mid = acct.loggedIn ? await accountMid(acct) : "";
  if (!mid) return { items: [], loggedIn: false, notice: "登录 B站后可查看收藏夹" };
  const data = await api("/x/v3/fav/folder/created/list-all", { up_mid: mid }, acct);
  const subFilters = (data.list || []).map(row => ({ value: String(row.id), label: row.title, count: int(row.media_count) }));
  const activeSubFilter = subFilters.some(row => row.value === filter) ? filter : subFilters[0]?.value || "";
  if (!activeSubFilter) return { items: [], subFilters, notice: "暂无收藏夹" };
  const folder = await api("/x/v3/fav/resource/list", { media_id: activeSubFilter, pn: page, ps: 20, platform: "web" }, acct);
  return { items: (folder.medias || []).filter(row => row.type === 2 || !row.type).map(videoCard),
    subFilters, activeSubFilter, hasMore: Boolean(folder.has_more) };
}

async function deviceCookie(acct) {
  const device = await cached("bili-device:v1", 1800, async () => {
    const data = await api("/x/frontend/finger/spi", {}, acct);
    if (!data.b_3 || !data.b_4) throw new Error("B站暂不可用，请稍后重试");
    return { buvid3: data.b_3, buvid4: data.b_4 };
  });
  const pairs = cookieParts(acct.cookie);
  for (const [key, value] of Object.entries(device)) pairs.set(key, value);
  return Array.from(pairs, ([key, value]) => key + "=" + value).join("; ");
}

async function search(keyword, page, pageSize, acct, withUps) {
  const path = "/x/web-interface/search/type";
  const params = [{ search_type: "video", keyword, page, ...(pageSize ? { page_size: pageSize } : {}) }];
  if (withUps && page === 1) params.push({ search_type: "bili_user", keyword, page: 1 });
  const requests = params.map(query => apiRequest(path, query, acct.cookie));
  const responses = requests.length === 1 ? [await sendRequest(requests[0])] : await host.fetch(requests);
  let retryCookie;
  const results = await Promise.allSettled(params.map(async (query, i) => {
    try {
      return apiData(await responseJson(responses[i]));
    } catch (error) {
      if (error.code !== -412) throw error;
      retryCookie ||= deviceCookie(acct);
      return api(path, query, { cookie: await retryCookie });
    }
  }));
  const [videos, ups] = results;
  if (videos.status === "rejected" && ups?.status !== "fulfilled") throw videos.reason;
  const rows = videos.value?.result || [];
  return {
    items: rows.map(videoCard),
    matchedUps: (ups?.value?.result || []).filter(row => row.mid).slice(0, 4).map(row => upCard(row, "bili", false)),
    hasMore: int(videos.value?.numPages) > page,
    notice: videos.status === "rejected" ? "视频搜索暂不可用，请稍后重试" : "",
  };
}

async function keywordFeed(keyword, page, pageSize, acct, withUps) {
  const direct = await lookupInput(keyword);
  if (direct?.mid && withUps) {
    const up = await upInfo(direct.mid, acct);
    try {
      return { ...await submissions(up, page, acct), matchedUps: [up], notice: "已识别 UP 主主页" };
    } catch (error) {
      return { items: [], matchedUps: [up], notice: "已识别 UP 主，暂时无法获取投稿：" + error.message };
    }
  }
  if (direct?.bvid || direct?.aid) {
    const data = await viewVideo(direct, acct);
    const card = videoCard(data);
    card.cid = int(data.pages?.find(part => part.page === direct.page)?.cid) || card.cid;
    return { items: [{ ...card, directMatch: true }], notice: "已识别视频，点击即可播放" };
  }
  return search(keyword, page, pageSize, acct, withUps);
}

function playbackOptions(input) {
  const mode = input.mode || setting("streamMode", "auto");
  return {
    mode: ["auto", "hls", "mp4"].includes(mode) ? mode : "auto",
    qn: int(input.qn ?? setting("preferredQuality", 120)) || 120,
    codec: (input.codec || setting("preferredCodec", "avc")) === "hevc" ? "hevc" : "avc",
  };
}

function episode(row, defaults, progress) {
  const bvid = bvidString(row.bvid || defaults.bvid);
  const cid = int(row.cid || defaults.cid);
  const id = itemId(bvid, cid);
  const record = progress[id];
  return {
    id, bvid, cid, aid: int(row.aid || defaults.aid), title: cleanText(row.title || row.part || defaults.title),
    cover: biliThumbnail(row.cover || defaults.cover), duration: seconds(row.duration || defaults.duration),
    progressSec: record?.progressSec || 0, completed: Boolean(record?.completed),
  };
}

function describeVideo(data, local, progress) {
  const card = videoCard(data);
  const pages = data.pages?.length ? data.pages : [{ cid: data.cid, page: 1, part: data.title, duration: data.duration }];
  const parts = pages.map((part, i) => ({
    ...episode(part, card, progress), page: int(part.page) || i + 1, part: cleanText(part.part || data.title),
  }));
  const season = data.ugc_season;
  let collection = null;
  if (season) {
    const episodes = [];
    const seen = new Set();
    for (const section of season.sections || []) {
      for (const row of section.episodes || []) {
        const archive = videoCard(row.arc || {});
        const entry = episode({ ...row.page, ...row, cid: row.cid || row.page?.cid, title: row.title || row.page?.part },
          archive, progress);
        if (!entry.bvid || !entry.cid || seen.has(entry.id)) continue;
        seen.add(entry.id);
        episodes.push(entry);
      }
    }
    if (episodes.length) {
      collection = { id: String(season.id || ""), title: cleanText(season.title), cover: biliThumbnail(season.cover), episodes };
    }
  }
  const owner = upCard(data.owner || {}, local.has(card.ownerMid) ? "local" : "bili", local.has(card.ownerMid));
  return { ...card, cover: biliThumbnail(card.cover), owner: withAvatarThumbnail(owner), desc: String(data.desc || ""), parts, collection };
}

async function playurl(ref, options, acct, dash) {
  const query = {
    ...(ref.bvid ? { bvid: ref.bvid } : { avid: ref.aid }),
    cid: ref.cid,
    qn: dash ? options.qn : Math.min(80, options.qn),
    ...(dash ? { fnval: 4048, fourk: 1 } : { fnval: 1, platform: "html5", high_quality: 1 }),
  };
  return wbiApi("/x/player/wbi/playurl", query, acct);
}

function playableQualities(data) {
  const labels = new Map((data.support_formats || []).map(row => [int(row.quality), row.new_description || row.display_desc]));
  const values = data.dash?.video?.length ? data.dash.video.map(track => track.id) : data.accept_quality || [data.quality];
  return [...new Set(values.map(int).filter(Boolean))].sort((a, b) => b - a).map(qn => ({
    qn, label: labels.get(qn) || QUALITY_LABELS[qn] || String(qn), needsLogin: qn >= 80,
  }));
}

function dashRange(value) {
  const match = /^(\d+)-(\d+)$/.exec(String(value ?? ""));
  if (!match) return null;
  const start = Number(match[1]);
  const end = Number(match[2]);
  return Number.isSafeInteger(start) && Number.isSafeInteger(end) && end >= start ? { start, end } : null;
}

function mediaUrl(value) {
  try {
    const url = new URL(https(value));
    return url.protocol === "https:" && !url.username && !url.password ? url.toString() : "";
  } catch {
    return "";
  }
}

function dashTrack(row, kind) {
  const base = row.SegmentBase || row.segment_base || {};
  const init = dashRange(base.Initialization || base.initialization);
  const index = dashRange(base.indexRange || base.index_range);
  const urls = [row.baseUrl || row.base_url, ...(row.backupUrl || row.backup_url || [])].map(mediaUrl).filter(Boolean);
  const id = int(row.id);
  const codecs = String(row.codecs || "");
  if (!urls.length || !id || !/^[\w.]+$/.test(codecs) || !init || !index || init.end >= index.start ||
      index.end - index.start >= 1024 * 1024) return null;
  const codecid = int(row.codecid);
  const codec = /^(?:hev1|hvc1)/i.test(codecs) || codecid === 12 ? "hevc" : /^avc/i.test(codecs) ? "avc" : codecs.split(".")[0];
  const width = int(row.width);
  const height = int(row.height);
  if (kind === "video" && (!width || !height)) return null;
  return {
    id, tid: kind === "audio" ? String(id) : id + "-" + codec, codecs, codec, urls, url: urls[0],
    bandwidth: int(row.bandwidth), width, height, init, index,
  };
}

function makeDash(data, options) {
  const audios = (data.dash?.audio || []).map(row => dashTrack(row, "audio")).filter(Boolean);
  const ranked = (data.dash?.video || []).map(row => dashTrack(row, "video")).filter(Boolean);
  ranked.sort((a, b) => b.id - a.id || Number(b.codec === options.codec) - Number(a.codec === options.codec) ||
    b.bandwidth - a.bandwidth);
  const byQuality = new Map();
  for (const track of ranked) if (!byQuality.has(track.id)) byQuality.set(track.id, track);
  audios.sort((a, b) => b.bandwidth - a.bandwidth);
  return {
    video: Array.from(byQuality.values()), audio: audios[0],
    duration: int(data.dash?.duration) || Math.ceil(Number(data.timelength || 0) / 1000),
  };
}

function readUint64(view, offset) {
  return (BigInt(view.getUint32(offset)) << 32n) | BigInt(view.getUint32(offset + 4));
}

function parseSidx(base64, index) {
  const binary = atob(base64);
  const bytes = Uint8Array.from(binary, char => char.charCodeAt(0));
  const view = new DataView(bytes.buffer);
  for (let start = 0; start + 8 <= bytes.length;) {
    const size32 = view.getUint32(start);
    const headerSize = size32 === 1 ? 16 : 8;
    if (start + headerSize > bytes.length) break;
    const size = size32 === 1 ? Number(readUint64(view, start + 8)) : size32 || bytes.length - start;
    if (size < headerSize || size > bytes.length - start) break;
    if (view.getUint32(start + 4) !== 0x73696478) {
      start += size;
      continue;
    }

    // Offsets beyond the box header differ with the version's 32/64-bit fields.
    const fields = start + headerSize;
    const version = view.getUint8(fields);
    if (version !== 0 && version !== 1) break;
    const entriesStart = fields + (version === 0 ? 24 : 32);
    if (entriesStart > start + size) break;
    const timescale = view.getUint32(fields + 8);
    const firstOffset = version === 0 ? view.getUint32(fields + 16) : Number(readUint64(view, fields + 20));
    const count = view.getUint16(entriesStart - 2);
    if (!timescale || !count || entriesStart + count * 12 > start + size) break;
    let offset = index.end + 1 + firstOffset;
    const entries = [];
    for (let i = 0; i < count; i++) {
      const pos = entriesStart + i * 12;
      const ref = view.getUint32(pos);
      const length = ref & 0x7fffffff;
      const duration = view.getUint32(pos + 4) / timescale;
      if ((ref >>> 31) || !length || !duration || !Number.isSafeInteger(offset + length)) break;
      entries.push({ offset, length, duration });
      offset += length;
    }
    if (entries.length === count) return entries;
    break;
  }
  throw new Error("无效的 B站 DASH sidx 索引");
}

async function getSegments(session, kind, track) {
  const key = ["sidx:v1", session.ref.bvid || session.ref.aid, session.ref.cid, kind, track.tid,
    track.init.start, track.init.end, track.index.start, track.index.end].join(":");
  const range = track.index.start + "-" + track.index.end;
  const result = await host.cache.get(key, { encoding: "base64" });
  const b64 = result?.valueBase64 || result?.value;
  if (result?.found && b64) return parseSidx(b64, track.index);
  for (const url of [track.url, ...track.urls.filter(value => value !== track.url)]) {
    try {
      const fetched = await host.cache.fetchToCache({
        key, url, headers: { ...MEDIA_HEADERS, Range: "bytes=" + range }, ttlSec: 3600,
        timeoutMs: 5000, maxBytes: track.index.end - track.index.start + 1,
      });
      if (fetched?.status && fetched.status !== 206) continue;
      const result = await host.cache.get(key, { encoding: "base64" });
      const b64 = result?.valueBase64 || result?.value;
      if (result?.found && b64) {
        const segments = parseSidx(b64, track.index);
        track.url = url;
        return segments;
      }
    } catch {
      // A backup CDN URL may still serve the requested range.
    }
  }
  throw new Error("无法读取 B站 DASH 索引");
}

function saveSession(sid, session) {
  kvSet("play:v1:" + sid, session, PLAY_TTL + 3600);
}

async function openSession(ref, options, acct, { dashOnly = false, probe = true } = {}) {
  if (!ref.cid) {
    const data = await viewVideo(ref, acct);
    ref = { ...videoRef(data), cid: int(data.cid) };
  }
  if (!ref.cid || (!ref.bvid && !ref.aid)) throw new Error("缺少 B站视频分 P 信息");
  const session = { ref, options, resolvedAt: Date.now() };
  if (options.mode !== "mp4") {
    try {
      const dash = makeDash(await playurl(ref, options, acct, true), options);
      if (!dash.audio || !dash.video.length) throw new Error("无可播放的 DASH 音视频轨");
      if (probe) {
        const preferred = dash.video.find(track => track.id <= options.qn) || dash.video[dash.video.length - 1];
        await Promise.all([getSegments(session, "audio", dash.audio), getSegments(session, "video", preferred)]);
      }
      return { ...session, dash };
    } catch (error) {
      if (dashOnly) throw error;
    }
  }
  const data = await playurl(ref, options, acct, false);
  const file = data.durl?.length === 1 ? data.durl[0] : null;
  const mp4 = mediaUrl(file?.url);
  if (!mp4 || /flv/i.test(String(data.format || "")) || /\.flv(?:\?|$)/i.test(mp4)) {
    throw new Error("B站未返回可播放的单文件 MP4");
  }
  return { ...session, mp4, mp4Backups: (file.backup_url || file.backupUrl || []).map(mediaUrl).filter(Boolean) };
}

function signed(route, query) {
  const suffix = { master: "master.m3u8", media: "media.m3u8", seg: "segment.m4s", stream: "video.mp4", danmaku: "danmaku.json" };
  return host.serve.signUrl(route, query, { pathSuffix: suffix[route], ttlSec: PLAY_TTL });
}

function sessionQuery(session) {
  const { bvid, aid, cid } = session.ref;
  return { bvid, aid, cid, ...session.options };
}

function callIsRetry(req) {
  const status = Number(req.upstreamStatus ?? req.retry?.status);
  return status === 401 || status === 403 || req.retry === true;
}

function proxyServedKey(sid, track) {
  return "play:v1:" + sid + ":servedAt:" + track;
}

function linkIsStale(url) {
  const deadline = Number(new URL(url).searchParams.get("deadline"));
  return deadline > 0 && deadline * 1000 <= Date.now() + 60000;
}

async function resolveSession(req, route) {
  const query = req.query || {};
  const options = playbackOptions(query);
  const ref = { ...videoRef(query), cid: int(query.cid) };
  const dashOnly = route === "media" || route === "seg";
  const proxyTrack = route === "stream" ? "stream" : route === "seg" ? query.kind + ":" + query.tid : "";
  const cacheKey = ["lazy:v1", ref.bvid || ref.aid, ref.cid, options.qn, options.codec, options.mode, route].join(":");
  let sid = /^[a-f\d]{24}$/i.test(query.sid || "") ? query.sid : "";
  if (!sid && (ref.bvid || ref.aid)) sid = kvGet(cacheKey, "");
  const previous = sid ? kvGet("play:v1:" + sid, null) : null;
  const existingTrack = previous && dashOnly ? selectTrack(previous, query) : null;
  const currentUrl = route === "stream" ? previous?.mp4 : existingTrack?.url;
  const usable = previous && (route === "stream" ? previous.mp4 : dashOnly ? existingTrack : (previous.dash || previous.mp4));
  const now = Date.now();
  let retry = callIsRetry(req);
  if (usable && proxyTrack) {
    // The host can re-enter the proxy route with the original request after a 401 or 403.
    const key = proxyServedKey(sid, proxyTrack);
    const servedAt = kvGet(key, 0);
    const elapsed = now - servedAt;
    retry ||= servedAt > 0 && elapsed >= PROXY_RETRY_MIN_MS && elapsed <= PROXY_RETRY_MAX_MS;
    kvSet(key, now, PROXY_CACHE_TTL);
  }
  if (usable && !retry && now - previous.resolvedAt < PLAY_REFRESH_MS && (!currentUrl || !linkIsStale(currentUrl))) {
    return { sid, session: previous };
  }

  const wanted = route === "stream" ? "mp4" : dashOnly ? "hls" : (previous?.options.mode || options.mode);
  const session = await openSession(previous?.ref || ref, { ...(previous?.options || options), mode: wanted },
    account(), { dashOnly, probe: !dashOnly });
  const track = dashOnly ? selectTrack(session, query) : null;
  if (retry && track && track.url === existingTrack?.url && track.urls.length > 1) {
    track.url = track.urls[(track.urls.indexOf(track.url) + 1) % track.urls.length];
  }
  if (retry && session.mp4 === previous?.mp4 && session.mp4Backups?.length) session.mp4 = session.mp4Backups[0];
  sid ||= host.crypto.randomHex(12);
  saveSession(sid, session);
  if (route === "stream" || (route === "seg" && track)) {
    kvSet(proxyServedKey(sid, proxyTrack), Date.now(), PROXY_CACHE_TTL);
  }
  if (!query.sid) kvSet(cacheKey, sid, PLAY_TTL);
  return { sid, session };
}

function selectTrack(session, query) {
  if (query.kind === "audio" && session.dash?.audio?.tid === String(query.tid)) return session.dash.audio;
  if (query.kind === "video") return session.dash?.video.find(track => track.tid === String(query.tid));
  return null;
}

function hls(lines) {
  return {
    kind: "body", status: 200, contentType: "application/vnd.apple.mpegurl; charset=utf-8",
    headers: { "Cache-Control": "no-store" }, body: lines.join("\n") + "\n",
  };
}

function unavailable(error) {
  return {
    kind: "body", status: 502, contentType: "text/plain; charset=utf-8",
    body: error?.message?.startsWith("B站") ? error.message : "B站播放暂不可用",
  };
}

function proxy(url) {
  return { kind: "proxyStream", url, headers: MEDIA_HEADERS, cacheTtlSec: PROXY_CACHE_TTL };
}

function trackQuery(sid, session, kind, track) {
  return { sid, ...sessionQuery(session), kind, tid: track.tid };
}

async function fullRange(session, track) {
  const start = track.index.end + 1;
  const duration = Math.max(1, session.dash.duration);
  let length = 0;
  try {
    const response = await host.fetch(track.url, { method: "HEAD", headers: MEDIA_HEADERS, timeoutMs: 4000 });
    if (response.ok) length = int(response.headers?.get("content-length"));
  } catch {
    // The CDN may lack HEAD support.
  }
  return [{ offset: start, length: length > start ? length - start : Math.max(1, Math.ceil(duration * track.bandwidth / 8)), duration }];
}

function readProtoFields(bytes, onField) {
  let offset = 0;
  function varint() {
    let value = 0n;
    for (let shift = 0n; shift <= 63n && offset < bytes.length; shift += 7n) {
      const byte = bytes[offset++];
      if (shift === 63n && byte > 1) break;
      value |= BigInt(byte & 127) << shift;
      if (!(byte & 128)) return value;
    }
    throw new Error("Invalid Protobuf varint");
  }
  while (offset < bytes.length) {
    const tag = Number(varint());
    const field = tag >>> 3;
    if (!field || tag > 0xffffffff) throw new Error("Invalid Protobuf tag");
    const wire = tag & 7;
    if (wire === 0) {
      onField(field, wire, varint());
      continue;
    }
    const size = wire === 2 ? Number(varint()) : { 1: 8, 5: 4 }[wire];
    if (size === undefined || size > bytes.length - offset) throw new Error("Invalid Protobuf field length");
    const start = offset;
    offset += size;
    if (wire === 2) onField(field, wire, bytes.subarray(start, offset));
  }
}

function decodeDanmaku(base64) {
  const entries = [];
  const decoder = new TextDecoder();
  const numberFields = { 2: "progress", 3: "mode", 4: "fontsize", 5: "color", 8: "ctime" };
  try {
    const bytes = Uint8Array.from(atob(base64), char => char.charCodeAt(0));
    readProtoFields(bytes, (field, wire, message) => {
      if (field !== 1 || wire !== 2) return;
      const entry = { id: 0n, progress: 0, mode: 0, fontsize: 0, color: 0, midHash: "", content: "", ctime: 0 };
      try {
        readProtoFields(message, (field, wire, value) => {
          if (wire === 0 && field === 1) entry.id = value;
          else if (wire === 0 && numberFields[field]) entry[numberFields[field]] = Number(value);
          else if (wire === 2 && field === 6) entry.midHash = decoder.decode(value);
          else if (wire === 2 && field === 7) entry.content = decoder.decode(value);
        });
        entries.push(entry);
      } catch {
        // A malformed element does not affect the next length-delimited element.
      }
    });
  } catch {
    // Keep any complete elements decoded before the damaged segment data.
  }
  return entries;
}

async function fetchDanmakuSegment(cid, index) {
  const key = `dm:seg:v1:${cid}:${index}`;
  const url = `${API}/x/v2/dm/web/seg.so?type=1&oid=${cid}&segment_index=${index}`;
  try {
    // The host does not decode the deflate used by comment.bilibili.com XML.
    // Request uncompressed Protobuf and read the cached bytes as base64.
    const fetched = await host.cache.fetchToCache({
      key, url, headers: { ...MEDIA_HEADERS, "Accept-Encoding": "identity" },
      // Keep up to 20 requests within the route's time budget on synchronous hosts.
      ttlSec: DANMAKU_TTL, timeoutMs: 2000, maxBytes: 1024 * 1024,
    });
    if (fetched?.ok === false || (fetched?.status && fetched.status !== 200)) return [];
    const result = await host.cache.get(key, { encoding: "base64" });
    const base64 = result?.valueBase64 || result?.value;
    if (result?.found && base64) return decodeDanmaku(base64);
  } catch {
    // Leave failed segments out of the response.
  }
  return [];
}

async function loadDanmaku(cid, duration) {
  const entries = [];
  const seen = new Set();
  function addSegment(segment) {
    let maxProgress = -1;
    for (const entry of segment) {
      const mode = [1, 2, 3, 6].includes(entry.mode) ? 1 : entry.mode;
      if (![1, 4, 5].includes(mode) || !entry.content.trim() || !Number.isSafeInteger(entry.progress)) continue;
      maxProgress = Math.max(maxProgress, entry.progress);
      if (entries.length >= 15000 || seen.has(entry.id)) continue;
      if (entry.id) seen.add(entry.id);
      entries.push({ ...entry, mode });
    }
    return maxProgress;
  }

  const segmentCount = Math.max(1, Math.min(20, Math.ceil((duration || 360) / 360)));
  let firstSegmentEnd = -1;
  for (let index = 1; index <= segmentCount; index += 4) {
    const batch = await Promise.all(Array.from({ length: Math.min(4, segmentCount - index + 1) },
      (_, offset) => fetchDanmakuSegment(cid, index + offset)));
    for (const [offset, segment] of batch.entries()) {
      const end = addSegment(segment);
      if (index + offset === 1) firstSegmentEnd = end;
    }
  }
  if (!duration && firstSegmentEnd >= 340000) {
    for (let index = 2; index <= 4; index++) {
      if (addSegment(await fetchDanmakuSegment(cid, index)) < 0) break;
    }
  }

  return entries.sort((a, b) => a.progress - b.progress).map((entry, index) => ({
    cid: Number(entry.id) || index + 1,
    p: `${(entry.progress / 1000).toFixed(2)},${entry.mode},${entry.color},${entry.midHash || "0"}`,
    m: entry.content,
  }));
}

function danmakuResponse(comments) {
  return {
    kind: "body", status: 200, contentType: DANMAKU_CONTENT_TYPE,
    headers: { "Cache-Control": `private, max-age=${DANMAKU_TTL}` },
    body: JSON.stringify({ count: comments.length, comments }),
  };
}

const serve = {
  async stream(req = {}) {
    try {
      return proxy((await resolveSession(req, "stream")).session.mp4);
    } catch (error) {
      return unavailable(error);
    }
  },
  async master(req = {}) {
    try {
      const { sid, session } = await resolveSession(req, "master");
      if (!session.dash) {
        return { kind: "body", status: 302, headers: { Location: signed("stream", { sid }) }, body: "" };
      }
      const { audio, video } = session.dash;
      const audioUrl = signed("media", trackQuery(sid, session, "audio", audio));
      const lines = [
        "#EXTM3U", "#EXT-X-VERSION:7",
        '#EXT-X-MEDIA:TYPE=AUDIO,GROUP-ID="audio",NAME="默认音轨",DEFAULT=YES,AUTOSELECT=YES,URI="' + audioUrl + '"',
      ];
      for (const track of video) {
        const bandwidth = Math.max(1, track.bandwidth + audio.bandwidth);
        lines.push(
          "#EXT-X-STREAM-INF:BANDWIDTH=" + bandwidth + ",RESOLUTION=" + track.width + "x" + track.height +
          ',CODECS="' + track.codecs + "," + audio.codecs + '",AUDIO="audio",NAME="' + (QUALITY_LABELS[track.id] || track.id) + '"',
          signed("media", trackQuery(sid, session, "video", track)),
        );
      }
      return hls(lines);
    } catch (error) {
      return unavailable(error);
    }
  },
  async media(req = {}) {
    try {
      const { sid, session } = await resolveSession(req, "media");
      const track = selectTrack(session, req.query || {});
      if (!track) throw new Error("B站 DASH 音视频轨已不可用");
      let segments;
      const originalUrl = track.url;
      try {
        segments = await getSegments(session, req.query.kind, track);
        if (track.url !== originalUrl) saveSession(sid, session);
      } catch {
        segments = await fullRange(session, track);
      }
      const url = signed("seg", trackQuery(sid, session, req.query.kind, track));
      const lines = [
        "#EXTM3U", "#EXT-X-VERSION:7", "#EXT-X-PLAYLIST-TYPE:VOD", "#EXT-X-MEDIA-SEQUENCE:0",
        "#EXT-X-TARGETDURATION:" + Math.ceil(segments.reduce((max, segment) => Math.max(max, segment.duration), 0)),
        '#EXT-X-MAP:URI="' + url + '",BYTERANGE="' + (track.init.end - track.init.start + 1) + "@" + track.init.start + '"',
      ];
      for (const segment of segments) {
        lines.push("#EXTINF:" + segment.duration.toFixed(6) + ",",
          "#EXT-X-BYTERANGE:" + segment.length + "@" + segment.offset, url);
      }
      return hls([...lines, "#EXT-X-ENDLIST"]);
    } catch (error) {
      return unavailable(error);
    }
  },
  async seg(req = {}) {
    try {
      const { session } = await resolveSession(req, "seg");
      const track = selectTrack(session, req.query || {});
      if (!track) throw new Error("B站 DASH 音视频轨已不可用");
      return proxy(track.url);
    } catch (error) {
      return unavailable(error);
    }
  },
  async danmaku(req = {}) {
    try {
      const cid = int(req.query?.cid);
      const duration = int(req.query?.duration);
      if (!cid) return danmakuResponse([]);
      const key = `dm:v1:${cid}`;
      try {
        const cached = await host.cache.get(key, { encoding: "utf8" });
        if (cached?.found) return { kind: "cacheFile", key, contentType: DANMAKU_CONTENT_TYPE };
      } catch {
        // A cache read failure still allows a fresh fetch.
      }
      const response = danmakuResponse(await loadDanmaku(cid, duration));
      try {
        await host.cache.put(key, response.body, { ttlSec: DANMAKU_TTL, contentType: DANMAKU_CONTENT_TYPE });
      } catch {
        // The response is still usable without a cached copy.
      }
      return response;
    } catch {
      return danmakuResponse([]);
    }
  },
};

// QR Model 2, byte mode, error correction level L.
const QR_VERSION_SPECS_L = [
  { version: 1, totalCodewords: 26, ecCodewordsPerBlock: 7, group1Blocks: 1, group1DataCodewords: 19, group2Blocks: 0, group2DataCodewords: 0, alignmentCenters: [] },
  { version: 2, totalCodewords: 44, ecCodewordsPerBlock: 10, group1Blocks: 1, group1DataCodewords: 34, group2Blocks: 0, group2DataCodewords: 0, alignmentCenters: [6, 18] },
  { version: 3, totalCodewords: 70, ecCodewordsPerBlock: 15, group1Blocks: 1, group1DataCodewords: 55, group2Blocks: 0, group2DataCodewords: 0, alignmentCenters: [6, 22] },
  { version: 4, totalCodewords: 100, ecCodewordsPerBlock: 20, group1Blocks: 1, group1DataCodewords: 80, group2Blocks: 0, group2DataCodewords: 0, alignmentCenters: [6, 26] },
  { version: 5, totalCodewords: 134, ecCodewordsPerBlock: 26, group1Blocks: 1, group1DataCodewords: 108, group2Blocks: 0, group2DataCodewords: 0, alignmentCenters: [6, 30] },
  { version: 6, totalCodewords: 172, ecCodewordsPerBlock: 18, group1Blocks: 2, group1DataCodewords: 68, group2Blocks: 0, group2DataCodewords: 0, alignmentCenters: [6, 34] },
  { version: 7, totalCodewords: 196, ecCodewordsPerBlock: 20, group1Blocks: 2, group1DataCodewords: 78, group2Blocks: 0, group2DataCodewords: 0, alignmentCenters: [6, 22, 38] },
  { version: 8, totalCodewords: 242, ecCodewordsPerBlock: 24, group1Blocks: 2, group1DataCodewords: 97, group2Blocks: 0, group2DataCodewords: 0, alignmentCenters: [6, 24, 42] },
  { version: 9, totalCodewords: 292, ecCodewordsPerBlock: 30, group1Blocks: 2, group1DataCodewords: 116, group2Blocks: 0, group2DataCodewords: 0, alignmentCenters: [6, 26, 46] },
  { version: 10, totalCodewords: 346, ecCodewordsPerBlock: 18, group1Blocks: 2, group1DataCodewords: 68, group2Blocks: 2, group2DataCodewords: 69, alignmentCenters: [6, 28, 50] },
];

const QR_GF_EXP = new Uint8Array(512);
const QR_GF_LOG = new Uint8Array(256);
(function initGf() {
  let x = 1;
  for (let i = 0; i < 255; i++) {
    QR_GF_EXP[i] = x;
    QR_GF_LOG[x] = i;
    x <<= 1;
    if (x & 0x100) x ^= 0x11d;
  }
  for (let i = 255; i < 512; i++) QR_GF_EXP[i] = QR_GF_EXP[i - 255];
})();

function renderQrSvgDataUrl(text) {
  const bytes = new TextEncoder().encode(text);
  let spec = null;
  for (const s of QR_VERSION_SPECS_L) {
    const totalData = s.group1Blocks * s.group1DataCodewords + s.group2Blocks * s.group2DataCodewords;
    const countBits = s.version >= 10 ? 16 : 8;
    const maxBytes = Math.floor((totalData * 8 - 4 - countBits) / 8);
    if (bytes.length <= maxBytes) {
      spec = s;
      break;
    }
  }
  if (!spec) throw new Error("QR payload too long");

  const gfMul = (a, b) => (a === 0 || b === 0 ? 0 : QR_GF_EXP[QR_GF_LOG[a] + QR_GF_LOG[b]]);
  const rsRem = (data, deg) => {
    let poly = new Uint8Array([1]);
    for (let i = 0; i < deg; i++) {
      const next = new Uint8Array(poly.length + 1);
      const root = QR_GF_EXP[i];
      for (let j = 0; j < poly.length; j++) {
        next[j] ^= poly[j];
        next[j + 1] ^= gfMul(poly[j], root);
      }
      poly = next;
    }
    const rem = new Uint8Array(deg);
    for (let i = 0; i < data.length; i++) {
      const factor = data[i] ^ rem[0];
      rem.copyWithin(0, 1);
      rem[deg - 1] = 0;
      if (factor !== 0) {
        for (let j = 0; j < deg; j++) rem[j] ^= gfMul(poly[j + 1], factor);
      }
    }
    return rem;
  };

  const totalData = spec.group1Blocks * spec.group1DataCodewords + spec.group2Blocks * spec.group2DataCodewords;
  const bits = [];
  const pushBits = (val, len) => {
    for (let i = len - 1; i >= 0; i--) bits.push((val >>> i) & 1);
  };
  pushBits(4, 4);
  pushBits(bytes.length, spec.version >= 10 ? 16 : 8);
  for (let i = 0; i < bytes.length; i++) pushBits(bytes[i], 8);
  const termLen = Math.min(4, totalData * 8 - bits.length);
  for (let i = 0; i < termLen; i++) bits.push(0);
  while (bits.length % 8 !== 0) bits.push(0);
  const dataCw = new Uint8Array(totalData);
  let bi = 0;
  for (let i = 0; i < bits.length; i += 8) {
    let b = 0;
    for (let k = 0; k < 8; k++) b = (b << 1) | bits[i + k];
    dataCw[bi++] = b;
  }
  const pads = [0xec, 0x11];
  for (let p = 0; bi < totalData; p++) dataCw[bi++] = pads[p & 1];

  const dataBlocks = [];
  const ecBlocks = [];
  let off = 0;
  for (let i = 0; i < spec.group1Blocks; i++) {
    const sl = dataCw.subarray(off, off + spec.group1DataCodewords);
    off += spec.group1DataCodewords;
    dataBlocks.push(sl);
    ecBlocks.push(rsRem(sl, spec.ecCodewordsPerBlock));
  }
  for (let i = 0; i < spec.group2Blocks; i++) {
    const sl = dataCw.subarray(off, off + spec.group2DataCodewords);
    off += spec.group2DataCodewords;
    dataBlocks.push(sl);
    ecBlocks.push(rsRem(sl, spec.ecCodewordsPerBlock));
  }
  const fullCw = new Uint8Array(spec.totalCodewords);
  let oi = 0;
  const maxD = Math.max(spec.group1DataCodewords, spec.group2DataCodewords);
  for (let col = 0; col < maxD; col++) {
    for (const blk of dataBlocks) if (col < blk.length) fullCw[oi++] = blk[col];
  }
  for (let col = 0; col < spec.ecCodewordsPerBlock; col++) {
    for (const blk of ecBlocks) fullCw[oi++] = blk[col];
  }

  const size = 17 + spec.version * 4;
  const base = new Uint8Array(size * size);
  const fnMask = new Uint8Array(size * size);
  const setFn = (r, c, dark) => {
    if (r < 0 || r >= size || c < 0 || c >= size) return;
    base[r * size + c] = dark ? 1 : 0;
    fnMask[r * size + c] = 1;
  };
  const drawFinder = (tr, lc) => {
    for (let dr = -1; dr <= 7; dr++) {
      for (let dc = -1; dc <= 7; dc++) {
        const r = tr + dr, c = lc + dc;
        if (r < 0 || r >= size || c < 0 || c >= size) continue;
        const inO = dr >= 0 && dr <= 6 && dc >= 0 && dc <= 6;
        const onB = dr === 0 || dr === 6 || dc === 0 || dc === 6;
        const inI = dr >= 2 && dr <= 4 && dc >= 2 && dc <= 4;
        setFn(r, c, inO && (onB || inI));
      }
    }
  };
  drawFinder(0, 0);
  drawFinder(0, size - 7);
  drawFinder(size - 7, 0);

  const centers = spec.alignmentCenters;
  for (let i = 0; i < centers.length; i++) {
    for (let j = 0; j < centers.length; j++) {
      if ((i === 0 && j === 0) || (i === 0 && j === centers.length - 1) || (i === centers.length - 1 && j === 0)) continue;
      const cr = centers[i], cc = centers[j];
      for (let dr = -2; dr <= 2; dr++) {
        for (let dc = -2; dc <= 2; dc++) setFn(cr + dr, cc + dc, Math.max(Math.abs(dr), Math.abs(dc)) !== 1);
      }
    }
  }
  for (let i = 8; i < size - 8; i++) {
    if (!fnMask[6 * size + i]) setFn(6, i, i % 2 === 0);
    if (!fnMask[i * size + 6]) setFn(i, 6, i % 2 === 0);
  }
  setFn(size - 8, 8, true);
  for (let i = 0; i <= 8; i++) {
    if (!fnMask[8 * size + i]) setFn(8, i, false);
    if (!fnMask[i * size + 8]) setFn(i, 8, false);
  }
  for (let i = 0; i < 8; i++) setFn(8, size - 1 - i, false);
  for (let i = 0; i < 7; i++) setFn(size - 1 - i, 8, false);

  if (spec.version >= 7) {
    let rem = spec.version << 12;
    for (let b = 17; b >= 12; b--) if ((rem >>> b) & 1) rem ^= 0x1f25 << (b - 12);
    const vBits = (spec.version << 12) | rem;
    for (let i = 0; i < 18; i++) {
      const bit = ((vBits >>> i) & 1) === 1;
      const a = Math.floor(i / 3), b = (i % 3) + size - 11;
      setFn(b, a, bit);
      setFn(a, b, bit);
    }
  }

  let bitIdx = 0;
  const totalBits = fullCw.length * 8;
  let upward = true;
  for (let rc = size - 1; rc >= 1; rc -= 2) {
    if (rc === 6) rc = 5;
    for (let step = 0; step < size; step++) {
      const r = upward ? size - 1 - step : step;
      for (let dc = 0; dc < 2; dc++) {
        const c = rc - dc;
        if (fnMask[r * size + c]) continue;
        let dark = false;
        if (bitIdx < totalBits) {
          dark = ((fullCw[bitIdx >>> 3] >>> (7 - (bitIdx & 7))) & 1) === 1;
          bitIdx++;
        }
        base[r * size + c] = dark ? 1 : 0;
      }
    }
    upward = !upward;
  }

  // Mask 0 with Level L format bits
  const mask = 0;
  const grid = new Uint8Array(base);
  for (let r = 0; r < size; r++) {
    for (let c = 0; c < size; c++) {
      const idx = r * size + c;
      if (!fnMask[idx] && (r + c) % 2 === 0) grid[idx] ^= 1;
    }
  }
  const fData = (1 << 3) | mask;
  let fRem = fData << 10;
  for (let b = 14; b >= 10; b--) if ((fRem >>> b) & 1) fRem ^= 0x537 << (b - 10);
  const fBits = ((fData << 10) | fRem) ^ 0x5412;
  const fb = (i) => (fBits >>> i) & 1;
  const tl = [
    [8, 0, 14], [8, 1, 13], [8, 2, 12], [8, 3, 11], [8, 4, 10], [8, 5, 9], [8, 7, 8], [8, 8, 7],
    [7, 8, 6], [5, 8, 5], [4, 8, 4], [3, 8, 3], [2, 8, 2], [1, 8, 1], [0, 8, 0],
  ];
  for (const [r, c, b] of tl) grid[r * size + c] = fb(b);
  for (let i = 0; i < 7; i++) grid[(size - 1 - i) * size + 8] = fb(14 - i);
  for (let i = 0; i < 8; i++) grid[8 * size + (size - 8 + i)] = fb(7 - i);

  const margin = 4;
  const viewSize = size + margin * 2;
  const parts = [];
  for (let r = 0; r < size; r++) {
    let c = 0;
    while (c < size) {
      if (!grid[r * size + c]) {
        c++;
        continue;
      }
      let run = 1;
      while (c + run < size && grid[r * size + c + run]) run++;
      parts.push(`M${c + margin} ${r + margin}h${run}v1h-${run}z`);
      c += run;
    }
  }
  const svg =
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${viewSize} ${viewSize}" shape-rendering="crispEdges">` +
    `<rect width="${viewSize}" height="${viewSize}" fill="#ffffff" rx="1.5"/>` +
    `<path d="${parts.join("")}" fill="#111318"/>` +
    `</svg>`;
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
}

function playFailure(error) {
  const notice = error?.message || "B站播放暂不可用";
  return { ok: false, error: notice, notice, reason: notice };
}

const actions = {
  async listFeed(payload = {}) {
    const acct = account();
    const page = int(payload.page) || 1;
    const pageSize = Math.min(50, int(payload.pageSize)) || PAGE_SIZE;
    const tab = payload.tab || setting("defaultTab", "dynamic");
    const filter = String(payload.subFilter || "");
    const keyword = String(payload.keyword || "").trim();
    const response = {
      items: [], matchedUps: [], subFilters: [], activeSubFilter: "", hasMore: false, nextCursor: "", notice: "",
      loggedIn: acct.loggedIn,
    };
    let local = subscriptions();
    try {
      let data;
      if (keyword) {
        data = await keywordFeed(keyword, page, int(payload.pageSize), acct, true);
      } else if (tab === "subscriptions") {
        local = await allSubscriptions(acct, local);
        const selected = local.find(up => up.mid === filter);
        response.subFilters = [{ value: "", label: "全部订阅" }, ...local.map(up => ({ value: up.mid, label: up.name }))];
        response.activeSubFilter = selected?.mid || "";
        if (!local.length) {
          data = { items: [], notice: "暂无订阅，可在搜索框搜 UP 主或粘贴 UP 主主页链接添加订阅" };
        } else {
          data = selected ? await submissions(selected, page, acct) : await aggregate(local, page, pageSize, acct);
        }
      } else if (tab === "toview") {
        data = await toview(page, pageSize, acct);
      } else if (tab === "favorites") {
        data = await favorites(filter, page, acct);
      } else if (tab === "popular") {
        response.subFilters = POPULAR_FILTERS;
        response.activeSubFilter = POPULAR_FILTERS.find(item => item.value === filter)?.value || "";
        data = await popular(response.activeSubFilter, page, pageSize, acct);
      } else {
        try {
          data = await dynamic(page, pageSize, payload.cursor, acct, local);
        } catch (error) {
          if (!acct.loggedIn || (error.code !== -101 && error.code !== -111)) throw error;
          response.loggedIn = false;
          data = await dynamic(page, pageSize, "", { loggedIn: false, cookie: "" }, local);
          data.notice = "B站登录已失效；" + (local.length ? "当前展示本地订阅更新" : "当前展示热门视频");
        }
      }
      Object.assign(response, data);
    } catch (error) {
      response.notice = error?.message || "B站暂不可用，请稍后重试";
      if ([-101, -111].includes(error?.code)) {
        response.loggedIn = false;
        if (!keyword && ["dynamic", "toview", "favorites"].includes(tab)) response.notice = "B站登录已失效，请重新扫码登录";
      }
    }
    const subs = subMap(local);
    response.items = mergeProgress(response.items, subs);
    response.matchedUps = response.matchedUps.map(up => withAvatarThumbnail(subs.get(up.mid) || up));
    return response;
  },

  async searchVideos(payload = {}) {
    const keyword = String(payload.keyword || "").trim();
    if (!keyword) return { items: [], hasMore: false };
    try {
      const data = await keywordFeed(keyword, int(payload.page) || 1, Math.min(50, int(payload.pageSize)), account(), false);
      return { items: mergeProgress(data.items, subMap()), hasMore: Boolean(data.hasMore), ...(data.notice ? { notice: data.notice } : {}) };
    } catch (error) {
      return { items: [], hasMore: false, notice: error?.message || "B站搜索暂不可用" };
    }
  },

  async homeVideos(payload = {}) {
    if (setting("showHomeSection", true) === false) return { items: [] };
    const acct = account();
    const local = subscriptions();
    const limit = Math.min(50, int(payload.limit)) || 12;
    if (payload.kind === "toview") {
      try {
        return { items: mergeProgress((await toview(1, limit, acct)).items, subMap(local)) };
      } catch {
        return { items: [] };
      }
    }
    let items = [];
    if (acct.loggedIn) {
      try {
        items = (await dynamic(1, limit, "", acct, local)).items;
      } catch {
        // The homepage can still show public videos when a saved Cookie expires.
      }
    }
    if (!items.length && local.length) {
      try {
        items = (await aggregate(local, 1, limit, { cookie: "" })).items;
      } catch {
        // Continue with popular videos when creator submissions are unavailable.
      }
    }
    if (!items.length) {
      try {
        items = (await popular("", 1, limit, { cookie: "" })).items;
      } catch {
        return { items: [] };
      }
    }
    return { items: mergeProgress(items.slice(0, limit), subMap(local)) };
  },

  async inspectVideo(payload = {}) {
    try {
      const acct = account();
      const ref = videoRef(payload);
      const input = ref.bvid || ref.aid ? ref : await lookupInput(payload.input);
      const raw = await viewVideo(input || {}, acct);
      const { bvid, aid, title, desc, cover, duration, pubdate, owner, parts, collection } =
        describeVideo(raw, subMap(), kvGet("progress:v1", {}));
      const cid = parts.find(part => part.cid === int(payload.cid))?.cid ||
        parts.find(part => part.page === input.page)?.cid || parts[0]?.cid;
      let qualities = [];
      if (cid) {
        try {
          const options = playbackOptions(payload);
          qualities = playableQualities(await playurl({ bvid, aid, cid }, options, acct, options.mode !== "mp4"));
        } catch {
          // Video metadata remains available when playurl fails.
        }
      }
      return { ok: true, bvid, aid, cid, title, desc, cover, duration, pubdate, owner, parts, collection, qualities };
    } catch (error) {
      return playFailure(error);
    }
  },

  async preparePlay(payload = {}) {
    try {
      const acct = account();
      const options = playbackOptions(payload);
      const progress = kvGet("progress:v1", {});
      const detail = describeVideo(await viewVideo(videoRef(payload), acct), subMap(), progress);
      const collection = payload.includeCollection === false ? [] : detail.collection?.episodes || [];
      const requestedCid = int(payload.cid);
      const current = detail.parts.find(part => part.cid === requestedCid) ||
        collection.find(entry => entry.cid === requestedCid) || detail.parts[0];
      if (!current?.cid) throw new Error("B站视频没有可播放的分 P");

      let candidates;
      if (collection.length > 1) {
        candidates = collection.flatMap(entry => entry.bvid === detail.bvid ? detail.parts : [entry]);
      } else if (detail.parts.length > 1) {
        candidates = detail.parts;
      } else {
        candidates = (Array.isArray(payload.playlist) ? payload.playlist : []).slice(0, 100)
          .map(row => {
            const other = episode(row, {}, progress);
            return other.bvid === current.bvid && (!other.cid || other.cid === current.cid) ? current : other;
          });
      }
      const unique = new Map();
      for (const entry of candidates) if (entry.bvid && !unique.has(entry.id)) unique.set(entry.id, entry);
      unique.set(current.id, current);
      const queue = Array.from(unique.values());
      const selected = queue.findIndex(entry => entry.id === current.id);
      const first = Math.max(0, selected - 99);
      const session = await openSession({ ...videoRef(current), cid: current.cid }, options, acct);
      const sid = host.crypto.randomHex(12);
      saveSession(sid, session);
      const enableDanmaku = setting("enableDanmaku", true) !== false;
      const items = queue.slice(first, first + 100).map(entry => {
        const isCurrent = entry.id === current.id;
        const route = (isCurrent ? Boolean(session.dash) : options.mode !== "mp4") ? "master" : "stream";
        const resume = entry.progressSec >= 5 && !entry.completed &&
          (!entry.duration || (entry.progressSec < entry.duration * 0.95 && entry.duration - entry.progressSec > 15));
        return {
          id: entry.id, bvid: entry.bvid, aid: entry.aid, cid: entry.cid,
          title: cleanText(entry.part || entry.title) || detail.title,
          url: signed(route, isCurrent ? { sid } : { ...videoRef(entry), cid: entry.cid, ...options }),
          logo: mediaUrl(entry.cover) || mediaUrl(detail.cover), isLive: false, startTime: resume ? entry.progressSec : 0,
          duration: entry.duration,
          ...(enableDanmaku && entry.cid ? { danmaku: {
            url: signed("danmaku", { cid: entry.cid, ...(entry.duration ? { duration: entry.duration } : {}) }),
            format: "dandanplay",
          } } : {}),
        };
      });
      const mode = session.dash ? "hls" : "mp4";
      return { ok: true, items, startIndex: selected - first, mode, streamType: mode };
    } catch (error) {
      return playFailure(error);
    }
  },

  async reportProgress(payload = {}) {
    const match = /^bili:(BV[A-Za-z0-9]{10}):(\d+)$/.exec(String(payload.itemId || ""));
    const bvid = bvidString(payload.bvid) || match?.[1];
    const acct = account();
    let cid = int(payload.cid) || int(match?.[2]);
    let aid = int(payload.aid);
    if (!bvid) return { ok: false, notice: "缺少有效的 B站视频标识" };
    if (!cid) {
      try {
        const raw = await viewVideo({ bvid }, acct);
        cid = int(raw.cid);
        aid ||= int(raw.aid);
      } catch {
        return { ok: false, notice: "无法获取 B站视频分 P" };
      }
    }
    if (!cid) return { ok: false, notice: "缺少 B站视频分 P" };
    const key = itemId(bvid, cid);
    const progress = kvGet("progress:v1", {});
    const old = progress[key];
    const positionSec = int(payload.positionSec);
    const durationSec = int(payload.durationSec) || old?.durationSec || 0;
    const completed = durationSec > 0 && positionSec > 0 &&
      (positionSec >= durationSec * 0.95 || durationSec - positionSec <= 15);
    const progressSec = completed ? 0 : positionSec;
    const now = Date.now();
    const historyKey = "history:v1:" + cid;
    const lastSync = kvGet(historyKey, 0);
    const sync = acct.loggedIn && acct.csrf && setting("syncBiliHistory", true) !== false &&
      (now - lastSync >= 15000 || ["close", "episode-switch"].includes(payload.trigger));
    aid ||= old?.aid || 0;
    const record = { progressSec, completed, durationSec, aid, updatedAt: now };
    const entries = Object.entries(progress).filter(([id]) => id !== key).sort((a, b) => b[1].updatedAt - a[1].updatedAt);
    kvSet("progress:v1", Object.fromEntries([[key, record], ...entries.slice(0, 499)]));
    if (sync) {
      kvSet(historyKey, now, 60);
      try {
        if (!aid) aid = int((await viewVideo({ bvid }, acct)).aid);
        if (!aid) throw new Error("B站视频缺少 aid");
        await api("/x/v2/history/report", {}, acct, { aid, cid, progress: completed ? -1 : positionSec, csrf: acct.csrf });
      } catch {
        if (kvGet(historyKey, 0) === now) kvSet(historyKey, lastSync, 60);
        return { ok: true, progressSec, completed, synced: false };
      }
    }
    return { ok: true, progressSec, completed, synced: Boolean(sync) };
  },

  async toggleSubscription(payload = {}) {
    const mid = midString(payload.mid);
    if (!mid) return { ok: false, notice: "请输入有效的 UP 主 UID" };
    let items = subscriptions();
    const subscribed = !items.some(up => up.mid === mid);
    let entry;
    if (subscribed) {
      let info = {};
      if (!payload.name || !payload.face) {
        try {
          const data = await api("/x/web-interface/card", { mid }, account());
          info = { ...data.card, follower: data.follower };
        } catch {
          // A known UID can be subscribed to even when its profile is unavailable.
        }
      }
      entry = upCard({
        ...info, mid, name: payload.name || info.name, face: payload.face || info.face,
        sign: payload.sign ?? info.sign, fans: payload.fans ?? info.follower,
      }, "local", true);
      items = subscriptions();
    }
    items = items.filter(up => up.mid !== mid);
    if (entry) items.unshift(entry);
    kvSet("subs:v1", items);
    return { subscribed, count: items.length, items: items.map(withAvatarThumbnail) };
  },

  async listSubscriptions() {
    return { items: subscriptions().map(withAvatarThumbnail) };
  },

  async removeFromToview(payload = {}) {
    const acct = account();
    const aid = int(payload.aid);
    if (!acct.csrf || !aid) return { ok: false, notice: !acct.csrf ? "请先扫码登录 B站" : "缺少有效的 B站视频 aid" };
    try {
      await api("/x/v2/history/toview/del", {}, acct, { aid, csrf: acct.csrf });
      return { ok: true };
    } catch (error) {
      return playFailure(error);
    }
  },

  authStatus,

  async bilibiliQrGenerate() {
    const data = apiData(await responseJson(await qrRequest("/generate")));
    const key = String(data.qrcode_key || "");
    const url = String(data.url || "");
    if (!key || !url) throw new Error("B站二维码生成失败");
    const qrSvgDataUrl = renderQrSvgDataUrl(url);
    const expiresAt = Date.now() + 180000;
    kvSet("qr:" + key, { expiresAt }, 240);
    return { key, url, qrSvgDataUrl, expiresAt };
  },

  async bilibiliQrPoll(payload = {}) {
    const key = String(payload?.key || "").trim();
    const qrKey = "qr:" + key;
    const expired = { status: "expired", message: "二维码已过期，请刷新" };
    if (!key || !kvGet(qrKey, null)) return expired;

    const res = await qrRequest("/poll", { qrcode_key: key });
    const data = apiData(await responseJson(res));
    switch (Number(data.code)) {
      case 86101: return { status: "pending", message: "等待扫码" };
      case 86090: return { status: "scanned", message: "已扫码，请在手机上确认" };
      case 86038:
        host.kv.delete(qrKey);
        return expired;
      case 0: break;
      default: throw new Error("B站二维码状态暂不可用");
    }

    const acct = accountFromCookie(qrCookies(res, data.url), "qr");
    if (!acct.loggedIn) throw new Error("B站登录未返回有效凭证");
    const profile = await accountProfile(acct);
    if (!kvGet(qrKey, null)) return expired;
    const previous = account();
    const saved = { cookie: acct.cookie, mid: profile.mid, name: profile.name || "", face: profile.face || "", updatedAt: Date.now() };
    kvSet(AUTH_KEY, saved);
    host.kv.delete(qrKey);
    clearFollowingCaches(previous.mid, saved.mid);
    return { status: "success", message: "B站登录成功", auth: publicAuth({ ...acct, ...saved }) };
  },

  async logout() {
    const acct = account();
    host.kv.delete(AUTH_KEY);
    clearFollowingCaches(acct.mid);
    return authStatus();
  },
};

module.exports = { actions, serve };
