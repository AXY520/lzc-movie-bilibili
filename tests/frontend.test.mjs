import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { test } from "node:test";

const source = await readFile(new URL("../frontend.mjs", import.meta.url), "utf8");
const css = await readFile(new URL("../style.css", import.meta.url), "utf8");

const vue = `
  let hooks;
  const watchers = new WeakMap();

  export function defineComponent(component) { return component; }
  export function computed(get) { return { get value() { return get(); } }; }
  export function h(type, props, children) {
    return { type, props: props || {}, children };
  }
  export function ref(initial) {
    let current = initial;
    return {
      get value() { return current; },
      set value(next) {
        if (Object.is(current, next)) return;
        current = next;
        watchers.get(this)?.();
      },
    };
  }
  export function watch(ref, fn) { watchers.set(ref, fn); }
  export function nextTick(fn) { return Promise.resolve().then(fn); }
  export const onMounted = (fn) => hooks.mounted.push(fn);
  export const onActivated = (fn) => hooks.activated.push(fn);
  export const onDeactivated = (fn) => hooks.deactivated.push(fn);
  export const onBeforeUnmount = (fn) => hooks.unmount.push(fn);

  export function setup(component, props = {}) {
    hooks = { mounted: [], activated: [], deactivated: [], unmount: [] };
    return { ...hooks, render: component.setup(props) };
  }
`;

function moduleUrl(contents) {
  return "data:text/javascript;base64," + Buffer.from(contents).toString("base64");
}

const vueUrl = moduleUrl(vue);
const { setup } = await import(vueUrl);
const { register } = await import(moduleUrl(source.replace('from "vue"', 'from "' + vueUrl + '"')));

function nodes(value) {
  if (typeof value === "function") return nodes(value());
  if (Array.isArray(value)) return value.flatMap(nodes);
  if (!value || typeof value !== "object") return [];
  return [value, ...nodes(value.children)];
}

function text(value) {
  if (typeof value === "function") return text(value());
  if (Array.isArray(value)) return value.map(text).join("");
  if (value && typeof value === "object") return text(value.children);
  return typeof value === "string" ? value : "";
}

function hasClass(node, className) {
  return [node.props.class].flat().includes(className);
}

function byClass(tree, className) {
  return nodes(tree).find((node) => hasClass(node, className));
}

function button(tree, label) {
  const target = nodes(tree).find((node) => node.type === "button" && text(node) === label);
  assert.ok(target, "Missing button " + label);
  return target;
}

function component(tree, name) {
  const target = nodes(tree).find((node) => node.type?.name === name);
  assert.ok(target, "Missing component " + name);
  return target;
}

const waitForRender = () => new Promise((resolve) => setImmediate(resolve));
const clickEvent = () => ({ stopPropagation() {}, preventDefault() {} });

const creator = { mid: "42", name: "星球相机", face: "//img.example/42", sign: "天文视频", fans: 123400 };
const video = (index) => ({
  id: "BVfakevideo" + index,
  bvid: "BVfakevideo" + index,
  aid: index,
  cid: index * 10,
  title: "视频 " + index,
  ownerMid: creator.mid,
  ownerName: creator.name,
  ownerFace: creator.face,
  cover: "//img.example/" + index,
  viewCount: 123400,
  duration: 755,
  pagesCount: 3,
});
const playlistEntry = ({ bvid, aid, cid, title, cover, duration }) => ({ bvid, aid, cid, title, cover, duration });
const filters = [
  { value: "", label: "综合热门" },
  { value: "weekly", label: "每周必看" },
  { value: "rank:0", label: "全站排行" },
  { value: "rank:1", label: "动画" },
  { value: "rank:3", label: "音乐", count: 12 },
];
const feed = (fields = {}) => ({
  items: [video(1)], matchedUps: [], subFilters: [], activeSubFilter: "",
  hasMore: false, nextCursor: "", notice: "", loggedIn: true, ...fields,
});
const signedOut = { loggedIn: false, source: "none", mid: "", name: "", face: "", updatedAt: 0 };
const qrAccount = { loggedIn: true, source: "qr", mid: "42", name: "星球相机", face: "//img.example/42", updatedAt: 1 };
const qrSvg = "data:image/svg+xml;charset=utf-8,%3Csvg%20xmlns%3D%22http%3A%2F%2Fwww.w3.org%2F2000%2Fsvg%22%2F%3E";
const qr = (key = "qr-1") => ({ key, qrSvgDataUrl: qrSvg, expiresAt: Date.now() + 180_000 });

function host(t, { settings = {}, lang = "zh", actions = {} } = {}) {
  const calls = [];
  const playback = [];
  const dialogs = [];
  const errors = [];
  const successes = [];
  const prefs = { refreshOnOpen: false, ...settings };
  let translations;
  let settingsReads = 0;
  const components = Object.fromEntries(
    ["Button", "EmptyState", "FormItem", "Loading", "Select", "TileCard"].map((name) => [name, { name }]),
  );
  const result = register({
    plugin: {
      async getSettings() {
        settingsReads++;
        return { settings: { ...prefs }, secretConfigured: {}, canManage: true };
      },
      async invoke(action, payload) {
        calls.push({ action, payload });
        if (action in actions) return actions[action](payload);
        const defaults = {
          listFeed: () => feed(),
          authStatus: () => signedOut,
          searchVideos: () => ({ items: [], hasMore: false }),
          homeVideos: () => ({ items: [] }),
          listSubscriptions: () => ({ items: [] }),
          toggleSubscription: () => ({ subscribed: true, count: 1, items: [creator] }),
          reportProgress: () => ({ ok: true }),
        };
        assert.ok(action in defaults, "Unexpected action " + action);
        return defaults[action]();
      },
    },
    player: { async playCustomStream(request) { playback.push(request); } },
    ui: {
      components,
      registerTranslations(bundles) {
        translations = bundles;
        return () => {};
      },
      t(key, params) {
        return String(translations[lang]?.[key] ?? key).replace(/\{\{(\w+)\}\}/g, (_, name) => params?.[name] ?? "");
      },
      toast: { error: (message) => errors.push(message), success: (message) => successes.push(message) },
      openDialog(options) {
        const entry = {
          ...options,
          closed: false,
          close() {
            if (entry.closed) return;
            entry.closed = true;
            entry.onUnmount?.();
          },
        };
        dialogs.push(entry);
        return { close: entry.close };
      },
    },
  });
  t.after(() => result.dispose());
  return {
    result, calls, playback, dialogs, errors, successes, prefs, translations,
    get settingsReads() { return settingsReads; },
    setLanguage(value) { lang = value; },
    requests(action) { return calls.filter((call) => call.action === action).map((call) => call.payload); },
  };
}

function useDom(t) {
  const old = Object.fromEntries(["window", "document", "IntersectionObserver", "MutationObserver"].map((key) => [key, globalThis[key]]));
  const observers = [];
  const mutations = [];
  const listeners = new Map();
  const stack = {
    hiddenClass: false,
    ariaHidden: false,
    classList: { contains(name) { return name === "rs-page-hidden" && stack.hiddenClass; } },
    getAttribute(name) { return name === "aria-hidden" ? String(this.ariaHidden) : null; },
  };
  const body = {};
  const scroller = {
    parentElement: body,
    clientHeight: 500,
    scrollHeight: 2400,
    scrollTop: 0,
    overflowY: "auto",
    addEventListener(name, fn, options) { listeners.set(name, { fn, options }); },
    removeEventListener(name, fn) {
      if (listeners.get(name)?.fn === fn) listeners.delete(name);
    },
  };
  const pageElement = {
    parentElement: { parentElement: scroller, overflowY: "visible" },
    closest(selector) { return selector === ".rs-page" ? stack : null; },
  };
  const sentinelElement = { getBoundingClientRect: () => ({ top: 1200 }) };
  globalThis.window = {
    location: { origin: "https://movie.example" },
    getComputedStyle: (element) => ({ overflowY: element.overflowY }),
  };
  globalThis.document = { body, documentElement: {} };
  globalThis.IntersectionObserver = class {
    constructor(callback, options) {
      Object.assign(this, { callback, options });
      observers.push(this);
    }
    observe(target) { this.target = target; }
    disconnect() { this.target = null; }
  };
  globalThis.MutationObserver = class {
    constructor(callback) {
      this.callback = callback;
      mutations.push(this);
    }
    observe(target, options) { Object.assign(this, { target, options }); }
    disconnect() { this.target = null; }
  };
  t.after(() => {
    for (const [key, value] of Object.entries(old)) {
      if (value === undefined) delete globalThis[key];
      else globalThis[key] = value;
    }
  });
  return { observers, mutations, listeners, stack, scroller, pageElement, sentinelElement };
}

function mountPage(t, extension, dom, isMobile = false) {
  const instance = setup(extension.result.page.component, { isMobile });
  let disposed = false;
  function render() {
    const tree = instance.render();
    tree.props.ref.value = dom.pageElement;
    const footer = byClass(tree, "ylb-page-footer");
    if (footer?.props.ref) footer.props.ref.value = dom.sentinelElement;
    return tree;
  }
  render();
  const mounted = Promise.all(instance.mounted.map((hook) => hook())).then(waitForRender);
  function unmount() {
    if (disposed) return;
    disposed = true;
    instance.unmount.forEach((hook) => hook());
  }
  t.after(unmount);
  return { ...instance, render, mounted, unmount };
}

async function mountDialog(t, entry) {
  assert.equal(entry.component.name, "BiliQrDialog");
  const instance = setup(entry.component, entry.props);
  entry.onUnmount = () => instance.unmount.forEach((hook) => hook());
  t.after(entry.close);
  await Promise.all(instance.mounted.map((hook) => hook()));
  return instance.render;
}

function dialogButton(tree, label) {
  const node = nodes(tree).find((item) => item.type?.name === "Button" && text(item) === label);
  assert.ok(node, "Missing dialog button " + label);
  return node;
}

test("zero-build ESM contribution and bilingual manifest settings", (t) => {
  const imports = [...source.matchAll(/^\s*import\s+.*?\s+from\s+["']([^"']+)["']/gm)].map((match) => match[1]);
  assert.deepEqual(imports, ["vue"]);
  assert.doesNotMatch(source, /\bimport\s*(?:\(|["'])/);
  const { result, translations } = host(t, { lang: "en" });
  assert.equal(result.page.label, "Bilibili Subscriptions");
  assert.equal(result.page.placement, undefined);
  assert.deepEqual(result.page.toolbarActions.value.map(({ label, dot }) => [label, dot]), [["QR Login", undefined]]);
  const morePage = result.homeSections.find(({ id }) => id === "bili-updates").morePage;
  assert.equal(morePage.toolbarActions, undefined);
  assert.deepEqual(Object.keys(translations.zh).sort(), Object.keys(translations.en).sort());
  const settingKeys = [
    "defaultTab", "streamMode", "preferredQuality",
    "preferredCodec", "enableDanmaku", "showHomeSection", "syncBiliHistory", "refreshOnOpen",
  ];
  for (const key of settingKeys) {
    for (const lang of ["zh", "en"]) {
      assert.ok(translations[lang][`settings.${key}.label`]);
      assert.ok(translations[lang][`settings.${key}.description`]);
    }
  }
});

test("video and creator cards defer offscreen rendering without containing focus outlines", () => {
  for (const card of ["ylb-video-card", "ylb-up-card"]) {
    const rule = css.match(new RegExp(`\\.${card}\\s*\\{([^}]+)\\}`))?.[1] ?? "";
    assert.match(rule, /content-visibility:\s*auto;/);
    assert.match(rule, /contain-intrinsic-size:\s*auto \d+px;/);
  }
  assert.match(css, /\.ylb-video-card:focus-within,\s*\.ylb-up-card:focus-within\s*\{\s*content-visibility:\s*visible;/);
});

test("compact view counts follow the current language after registration", async (t) => {
  const extension = host(t);
  const page = mountPage(t, extension, useDom(t));
  await page.mounted;
  const card = component(page.render(), "YlbVideoCard");
  const { render } = setup(card.type, card.props);
  const meta = () => component(render(), "TileCard").props.meta;
  assert.equal(meta(), "12:35 · 12.3万");
  extension.setLanguage("en");
  assert.equal(meta(), "12:35 · 123.4K");
  extension.setLanguage("zh");
  assert.equal(meta(), "12:35 · 12.3万");
});

test("the sole account action opens a QR code and success closes the dialog and reloads the current list", async (t) => {
  t.mock.timers.enable({ apis: ["setInterval"] });
  let account = signedOut;
  const states = ["pending", "scanned", "success"];
  const extension = host(t, { settings: { defaultTab: "toview" }, actions: {
    authStatus: () => account,
    listFeed: () => feed({ items: account.loggedIn ? [video(42)] : [], loggedIn: account.loggedIn }),
    bilibiliQrGenerate: () => qr(),
    bilibiliQrPoll: () => {
      const status = states.shift();
      if (status === "success") account = qrAccount;
      return { status, auth: account };
    },
  } });
  const page = mountPage(t, extension, useDom(t));
  await page.mounted;
  const actions = extension.result.page.toolbarActions;
  assert.equal(actions.value.length, 1);
  assert.equal(actions.value[0].label, "扫码登录");
  assert.ok(!Object.hasOwn(actions.value[0], "dot"));
  await actions.value[0].onClick();
  const entry = extension.dialogs[0];
  const render = await mountDialog(t, entry);
  const image = byClass(render(), "ylb-qr-image");
  assert.equal(image.props.src, qrSvg);
  assert.equal(image.props.alt, "B站登录二维码");
  assert.equal(image.props.decoding, "async");
  const nextPoll = async () => {
    t.mock.timers.tick(2000);
    await waitForRender();
  };
  await nextPoll();
  assert.match(text(render()), /等待扫码/);
  await nextPoll();
  assert.match(text(render()), /已扫码，请在手机上确认/);
  await nextPoll();
  assert.equal(entry.closed, true);
  assert.deepEqual(extension.successes, ["B站登录成功"]);
  assert.deepEqual(actions.value.map(({ label, dot }) => [label, dot]), [["星球相机", "success"]]);
  assert.deepEqual(extension.requests("listFeed").map(({ tab, page }) => [tab, page]), [["toview", 1], ["toview", 1]]);
  assert.equal(component(page.render(), "YlbVideoCard").props.item.aid, 42);
  t.mock.timers.tick(8000);
  assert.deepEqual(extension.requests("bilibiliQrPoll"), Array.from({ length: 3 }, () => ({ key: "qr-1" })));
});

test("a QR account can start a replacement, return to the account during a poll, and sign out", async (t) => {
  t.mock.timers.enable({ apis: ["setInterval"] });
  let account = qrAccount;
  let finishPoll;
  const extension = host(t, { settings: { defaultTab: "favorites" }, actions: {
    authStatus: () => account,
    listFeed: () => feed({ items: account.loggedIn ? [video(8)] : [], loggedIn: account.loggedIn }),
    bilibiliQrGenerate: () => qr(),
    bilibiliQrPoll: () => new Promise((resolve) => { finishPoll = resolve; }),
    logout: () => { account = signedOut; return account; },
  } });
  const page = mountPage(t, extension, useDom(t));
  await page.mounted;
  const actions = extension.result.page.toolbarActions;
  await actions.value[0].onClick();
  const entry = extension.dialogs[0];
  const render = await mountDialog(t, entry);
  assert.match(text(render()), /星球相机UID 42扫码登录/);
  assert.equal(nodes(render()).find((node) => node.type === "img").props.src, "https://img.example/42");
  assert.equal(extension.requests("bilibiliQrGenerate").length, 0);
  await dialogButton(render(), "重新扫码换号").props.onClick();
  assert.ok(byClass(render(), "ylb-qr-image"));
  t.mock.timers.tick(6000);
  assert.equal(extension.requests("bilibiliQrPoll").length, 1);
  dialogButton(render(), "返回账号").props.onClick();
  finishPoll({ status: "success", auth: { ...qrAccount, name: "过时响应" } });
  await waitForRender();
  t.mock.timers.tick(4000);
  assert.equal(extension.requests("bilibiliQrPoll").length, 1);
  assert.equal(actions.value[0].label, "星球相机");
  assert.equal(entry.closed, false);
  await dialogButton(render(), "退出登录").props.onClick();
  await waitForRender();
  assert.equal(entry.closed, true);
  assert.equal(extension.requests("logout").length, 1);
  assert.equal(actions.value[0].label, "扫码登录");
  assert.ok(!Object.hasOwn(actions.value[0], "dot"));
  assert.deepEqual(extension.requests("listFeed").map(({ tab }) => tab), ["favorites", "favorites"]);
  assert.ok(byClass(page.render(), "ylb-login-empty"));
});

test("QR account card falls back to UID when unnamed and allows refreshing an expired replacement QR", async (t) => {
  t.mock.timers.enable({ apis: ["setInterval"] });
  let generated = 0;
  const status = { ...qrAccount, name: "" };
  const extension = host(t, { lang: "en", actions: {
    authStatus: () => status,
    bilibiliQrGenerate: () => qr("qr-" + ++generated),
    bilibiliQrPoll: () => ({ status: "expired" }),
  } });
  const actions = extension.result.page.toolbarActions;
  await actions.value[0].onClick();
  assert.equal(actions.value[0].label, "UID 42");
  assert.equal(actions.value[0].dot, "success");
  const entry = extension.dialogs[0];
  const render = await mountDialog(t, entry);
  assert.match(text(render()), /QR Login/);
  assert.match(text(render()), /Sign out/);
  assert.equal(byClass(render(), "ylb-up-avatar").props.decoding, "async");
  await dialogButton(render(), "Scan again to switch accounts").props.onClick();
  t.mock.timers.tick(2000);
  await waitForRender();
  assert.match(text(render()), /QR code expired/);
  t.mock.timers.tick(6000);
  assert.deepEqual(extension.requests("bilibiliQrPoll"), [{ key: "qr-1" }]);
  await dialogButton(render(), "Refresh QR code").props.onClick();
  t.mock.timers.tick(2000);
  await waitForRender();
  assert.deepEqual(extension.requests("bilibiliQrPoll"), [{ key: "qr-1" }, { key: "qr-2" }]);
  assert.equal(extension.requests("logout").length, 0);
});

test("signed-out channels guide users to QR login without adding settings controls", async (t) => {
  t.mock.timers.enable({ apis: ["setInterval"] });
  const extension = host(t, { actions: {
    listFeed: ({ tab }) => tab === "dynamic"
      ? feed({ loggedIn: false, notice: "B站登录已失效；当前展示热门视频" })
      : feed({ loggedIn: false, items: [] }),
    bilibiliQrGenerate: () => qr(),
  } });
  const page = mountPage(t, extension, useDom(t), true);
  await page.mounted;
  for (const [index, channel] of ["动态更新", "稍后再看", "我的收藏夹"].entries()) {
    await button(page.render(), channel).props.onClick();
    const tree = page.render();
    const prompt = byClass(tree, index === 0 ? "ylb-notice" : "ylb-login-empty");
    if (index > 0) assert.equal(prompt.children[0].type.name, "EmptyState");
    await dialogButton(prompt, "扫码登录").props.onClick();
    const entry = extension.dialogs[index];
    const render = await mountDialog(t, entry);
    assert.ok(byClass(render(), "ylb-qr-image"));
    assert.deepEqual(nodes([tree, render()]).filter((node) => node.type === "input").map((node) => node.props.type), ["text"]);
    assert.equal(nodes([tree, render()]).some((node) => ["Select", "FormItem"].includes(node.type?.name)), false);
    entry.close();
    t.mock.timers.tick(6000);
  }
  assert.equal(extension.requests("bilibiliQrGenerate").length, 3);
  assert.equal(extension.requests("bilibiliQrPoll").length, 0);
});

test("home and search delegate to the host contracts and the more page carries the dynamic cursor", async (t) => {
  const extension = host(t, { actions: {
    homeVideos: ({ kind }) => ({ items: kind === "toview" ? [] : [video(1)] }),
    listFeed: ({ page }) => feed({ items: [video(page)], nextCursor: page === 1 ? "offset:2" : "", hasMore: page === 1 }),
    searchVideos: () => ({ items: [video(5)], hasMore: true }),
  } });
  const [watchLater, updates] = extension.result.homeSections;
  assert.deepEqual([watchLater.id, watchLater.layout, watchLater.defaultOrder], ["bili-toview", "tile-row", 22]);
  assert.deepEqual([updates.id, updates.layout, updates.defaultOrder], ["bili-updates", "tile-row", 24]);
  assert.deepEqual(await watchLater.load(), []);
  assert.deepEqual(await updates.load(), [video(1)]);
  assert.deepEqual(extension.requests("homeVideos"), [{ kind: "toview", limit: 12 }, { kind: "updates", limit: 12 }]);
  assert.equal((await updates.morePage.load({ page: 1, pageSize: 24 })).hasMore, true);
  await updates.morePage.load({ page: 2, pageSize: 24 });
  assert.equal(extension.requests("listFeed").at(-1).cursor, "offset:2");
  const [search] = extension.result.searchSections;
  assert.deepEqual([search.id, search.layout, search.order, search.showInAll], ["bili-search", "tile-grid", 55, true]);
  assert.deepEqual((await search.search({ keyword: "星球", page: 2, pageSize: 20 })).items, [video(5)]);
  assert.deepEqual(extension.requests("searchVideos"), [{ keyword: "星球", page: 2, pageSize: 20 }]);
});

test("toolbar keeps the refresh label and dimensions when busy, and filters reset the scroll position", async (t) => {
  const dom = useDom(t);
  let resolveFirst;
  const first = new Promise((resolve) => { resolveFirst = resolve; });
  const extension = host(t, {
    settings: { defaultTab: "popular" },
    actions: {
      listFeed: (query) => !resolveFirst ? feed({ subFilters: query.tab === "popular" ? filters : [], activeSubFilter: query.subFilter }) : first,
    },
  });
  const page = mountPage(t, extension, dom);
  await page.mounted;
  let tree = page.render();
  const row = byClass(tree, "ylb-filter-row");
  const right = byClass(row, "ylb-row-right");
  assert.ok(byClass(right, "ylb-search-pill"));
  assert.ok(byClass(right, "ylb-action-pills"));
  const refresh = byClass(right, "ylb-pill-action");
  assert.equal(text(refresh), "刷新");
  assert.equal(refresh.props.disabled, true);
  assert.ok(byClass(refresh, "ylb-spin"));
  assert.doesNotMatch(text(tree), /刷新中/);
  assert.equal(button(tree, "热门视频").props["aria-pressed"], true);
  assert.match(css, /\.ylb-pill-action:disabled\s*\{\s*opacity:\s*0\.45/);
  assert.match(css, /\.ylb-row-right\s*\{[^}]*margin-left:\s*auto/s);
  assert.match(css, /\.ylb-search-pill\s*\{[^}]*height:\s*32px;[^}]*border-radius:\s*8px;[^}]*background:\s*var\(--page-secondary\)/s);

  resolveFirst(feed({ subFilters: filters }));
  resolveFirst = null;
  await waitForRender();
  tree = page.render();
  assert.equal(byClass(tree, "ylb-pill-action").props.disabled, false);
  const subRow = byClass(tree, "ylb-subfilter-row");
  const wheelTarget = { scrollWidth: 400, clientWidth: 200, scrollLeft: 20 };
  let prevented = false;
  byClass(subRow, "ylb-pills-scroll").props.onWheel({
    currentTarget: wheelTarget, deltaY: 30, deltaX: 0, preventDefault: () => { prevented = true; },
  });
  assert.equal(wheelTarget.scrollLeft, 50);
  assert.equal(prevented, true);
  dom.scroller.scrollTop = 300;
  await button(tree, "每周必看").props.onClick();
  assert.equal(dom.scroller.scrollTop, 0);
  assert.equal(extension.requests("listFeed").at(-1).subFilter, "weekly");
  dom.scroller.scrollTop = 400;
  await button(page.render(), "我的收藏夹").props.onClick();
  assert.equal(dom.scroller.scrollTop, 0);
  assert.equal(extension.requests("listFeed").at(-1).tab, "favorites");
});

test("mobile keeps five channel pills and collapses five subfilters to the host Select", async (t) => {
  const dom = useDom(t);
  const extension = host(t, {
    settings: { defaultTab: "popular" },
    actions: { listFeed: ({ subFilter }) => feed({ subFilters: filters, activeSubFilter: subFilter }) },
  });
  const page = mountPage(t, extension, dom, true);
  await page.mounted;
  const tree = page.render();
  assert.equal(nodes(byClass(tree, "ylb-filter-left")).filter((node) => node.type === "button").length, 5);
  assert.equal(byClass(tree, "ylb-filter-label"), undefined);
  const select = component(byClass(tree, "ylb-subfilter-row"), "Select");
  assert.equal(select.props.options.at(-1).label, "音乐 (12)");
  dom.scroller.scrollTop = 120;
  await select.props["onUpdate:modelValue"]("rank:3");
  assert.equal(dom.scroller.scrollTop, 0);
  assert.equal(extension.requests("listFeed").at(-1).subFilter, "rank:3");
});

test("search debounces for 280ms, Enter submits at once, and matching creators can be subscribed or opened", async (t) => {
  const dom = useDom(t);
  const extension = host(t, { actions: {
    listFeed: ({ tab, subFilter, keyword }) => feed({
      activeSubFilter: subFilter,
      matchedUps: keyword === "星球" ? [creator] : [],
      subFilters: tab === "subscriptions" ? [{ value: creator.mid, label: creator.name }] : [],
    }),
  } });
  const page = mountPage(t, extension, dom);
  await page.mounted;
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const search = () => byClass(page.render(), "ylb-search-input");
  assert.equal(search().props.placeholder, "搜索视频、UP主、BV号或粘贴B站链接...");
  search().props.onInput({ target: { value: "星" } });
  search().props.onInput({ target: { value: "星球" } });
  t.mock.timers.tick(279);
  assert.equal(extension.requests("listFeed").length, 1);
  t.mock.timers.tick(1);
  await waitForRender();
  assert.equal(extension.requests("listFeed").at(-1).keyword, "星球");

  const ups = byClass(page.render(), "ylb-matched-ups");
  assert.match(text(ups), /星球相机.*12\.3万 粉丝.*天文视频/);
  const avatar = byClass(ups, "ylb-up-avatar");
  assert.equal(avatar.props.src, "https://img.example/42");
  assert.equal(avatar.props.decoding, "async");
  assert.equal(avatar.props.loading, "lazy");
  let stopped = false;
  await button(ups, "订阅").props.onClick({ stopPropagation: () => { stopped = true; } });
  assert.equal(stopped, true);
  assert.deepEqual(extension.requests("toggleSubscription"), [{
    mid: creator.mid, name: creator.name, face: creator.face, sign: creator.sign, fans: creator.fans,
  }]);
  assert.ok(button(byClass(page.render(), "ylb-matched-ups"), "已订阅"));

  await byClass(ups, "ylb-up-profile").props.onClick();
  assert.equal(search().props.value, "");
  assert.deepEqual(extension.requests("listFeed").at(-1), {
    tab: "subscriptions", subFilter: creator.mid, keyword: "", page: 1, cursor: "", pageSize: 24,
  });
  search().props.onInput({ target: { value: "BV42" } });
  await search().props.onKeydown({ key: "Enter", isComposing: false, preventDefault() {} });
  assert.equal(extension.requests("listFeed").at(-1).keyword, "BV42");
  const count = extension.requests("listFeed").length;
  t.mock.timers.tick(300);
  assert.equal(extension.requests("listFeed").length, count);
  await byClass(page.render(), "ylb-search-clear").props.onClick();
  assert.equal(extension.requests("listFeed").at(-1).keyword, "");
});

test("a search hit outside local subscriptions still opens and paginates the creator's uploads", async (t) => {
  const dom = useDom(t);
  const extension = host(t, { actions: {
    listFeed: ({ keyword, page }) => {
      if (keyword === "星球") return feed({ matchedUps: [creator] });
      if (keyword.startsWith("https://space.bilibili.com/")) return feed({ items: [video(page + 5)], hasMore: page === 1 });
      return feed();
    },
  } });
  const page = mountPage(t, extension, dom);
  await page.mounted;
  const input = byClass(page.render(), "ylb-search-input");
  input.props.onInput({ target: { value: "星球" } });
  await input.props.onKeydown({ key: "Enter", preventDefault() {} });
  await byClass(page.render(), "ylb-up-profile").props.onClick();
  assert.equal(extension.requests("listFeed").at(-1).keyword, "https://space.bilibili.com/42");
  const tree = page.render();
  assert.equal(byClass(tree, "ylb-search-input").props.value, "");
  assert.equal(button(tree, creator.name).props["aria-pressed"], true);
  assert.equal(byClass(tree, "ylb-matched-ups"), undefined);
  await component(byClass(tree, "ylb-page-footer"), "Button").props.onClick();
  assert.equal(extension.requests("listFeed").at(-1).page, 2);
  assert.deepEqual(nodes(page.render()).filter((node) => node.type?.name === "YlbVideoCard").map((node) => node.props.item.aid), [6, 7]);
});

test("Bilibili follows and local subscriptions use the local state for the subscription action", async (t) => {
  const dom = useDom(t);
  const extension = host(t, {
    settings: { defaultTab: "subscriptions" },
    actions: { listFeed: () => feed({ items: [{ ...video(1), subscribed: true }] }) },
  });
  const page = mountPage(t, extension, dom);
  await page.mounted;
  const card = component(page.render(), "YlbVideoCard");
  const { render } = setup(card.type, card.props);
  assert.equal(button(render(), "☆").props["aria-label"], "订阅");
  await button(render(), "☆").props.onClick(clickEvent());
  assert.equal(button(render(), "★").props["aria-label"], "取消订阅");
  assert.equal(extension.requests("listSubscriptions").length, 1);
});

test("intersection and passive scroll page through the actual scroller and deduplicate every batch", async (t) => {
  const dom = useDom(t);
  const extension = host(t, { actions: {
    listFeed: ({ page }) => feed(page === 1
      ? { items: [video(1), video(1)], hasMore: true, nextCursor: "first" }
      : page === 2
        ? { items: [video(1), video(2), video(2)], hasMore: true, nextCursor: "second" }
        : { items: [video(2), video(3)] }),
  } });
  const page = mountPage(t, extension, dom);
  await page.mounted;
  page.render();
  const observer = dom.observers.at(-1);
  assert.deepEqual(observer.options, { root: dom.scroller, rootMargin: "320px 0px" });
  assert.equal(observer.target, dom.sentinelElement);
  assert.deepEqual(dom.listeners.get("scroll").options, { passive: true });
  observer.callback([{ isIntersecting: true }]);
  await waitForRender();
  dom.scroller.scrollTop = 1800;
  dom.listeners.get("scroll").fn();
  await waitForRender();
  assert.deepEqual(extension.requests("listFeed").map(({ page, cursor }) => [page, cursor]), [
    [1, ""], [2, "first"], [3, "second"],
  ]);
  const ids = nodes(page.render()).filter((node) => node.type?.name === "YlbVideoCard").map((node) => node.props.item.id);
  assert.deepEqual(ids, [video(1).id, video(2).id, video(3).id]);
  page.unmount();
  assert.equal(dom.listeners.has("scroll"), false);
  assert.equal(observer.target, null);
});

test("underfilled viewports automatically load at most two extra pages", async (t) => {
  const dom = useDom(t);
  dom.scroller.scrollHeight = dom.scroller.clientHeight;
  const extension = host(t, { actions: { listFeed: ({ page }) => feed({ items: [video(page)], hasMore: true }) } });
  const page = mountPage(t, extension, dom);
  await page.mounted;
  page.render();
  dom.observers.at(-1).callback([{ isIntersecting: true }]);
  await waitForRender();
  assert.deepEqual(extension.requests("listFeed").map(({ page }) => page), [1, 2, 3]);
});

test("scroll coalesces layout reads by frame and cancels pending work when the page closes or hides", async (t) => {
  const dom = useDom(t);
  const frames = new Map();
  const cancellations = [];
  let nextFrame = 0;
  window.requestAnimationFrame = (callback) => {
    const id = nextFrame++;
    frames.set(id, callback);
    return id;
  };
  window.cancelAnimationFrame = (id) => {
    cancellations.push(id);
    frames.delete(id);
  };
  function flushFrame() {
    assert.equal(frames.size, 1);
    const [[id, callback]] = frames;
    frames.delete(id);
    callback();
  }

  let layoutReads = 0;
  const { scrollHeight } = dom.scroller;
  Object.defineProperty(dom.scroller, "scrollHeight", {
    get() { layoutReads++; return scrollHeight; },
  });
  const extension = host(t, { actions: {
    listFeed: ({ page }) => feed({ items: [video(page)], hasMore: true }),
  } });
  const page = mountPage(t, extension, dom);
  await page.mounted;
  const scroll = dom.listeners.get("scroll").fn;
  layoutReads = 0;
  scroll();
  scroll();
  scroll();
  assert.deepEqual([...frames.keys()], [0]);
  assert.equal(layoutReads, 0);
  flushFrame();
  assert.equal(layoutReads, 1);
  assert.equal(extension.requests("listFeed").length, 1);

  scroll();
  dom.scroller.scrollTop = 1800;
  scroll();
  flushFrame();
  await waitForRender();
  assert.deepEqual(extension.requests("listFeed").map(query => query.page), [1, 2]);

  scroll();
  page.deactivated[0]();
  scroll();
  assert.equal(frames.size, 0);
  await page.activated[0]();

  scroll();
  dom.stack.ariaHidden = true;
  dom.mutations[0].callback();
  scroll();
  assert.equal(frames.size, 0);
  dom.stack.ariaHidden = false;
  dom.mutations[0].callback();

  scroll();
  page.unmount();
  assert.equal(dom.listeners.has("scroll"), false);
  assert.equal(frames.size, 0);

  const reopened = mountPage(t, extension, dom);
  await reopened.mounted;
  const scrollAgain = dom.listeners.get("scroll").fn;
  scrollAgain();
  extension.result.dispose();
  scrollAgain();
  assert.deepEqual(cancellations, [2, 3, 4, 5]);
  assert.equal(frames.size, 0);
  assert.equal(extension.requests("listFeed").length, 2);
});

test("direct playback passes absolute stream and danmaku URLs, resumes, and updates progress", async (t) => {
  const dom = useDom(t);
  const main = { ...video(1), tag: "科技" };
  const extension = host(t, { actions: {
    listFeed: () => feed({ items: [main] }),
    preparePlay: () => ({ ok: true, items: [
      { id: "foreign", url: "file:///stream" },
      {
        ...main, id: "first", url: "/plugins/bili/stream?signed=1", logo: "//img.example/first",
        headers: { Referer: "test-only" }, startTime: 20,
        danmaku: { url: "/plugins/bili/danmaku/danmaku.json?cid=1&sig=abc", format: "dandanplay", headers: { Referer: "test-only" } },
      },
      {
        ...video(2), id: "second", url: "https://movie.example/plugins/bili/next", logo: "/assets/cover",
        startTime: 12, danmaku: { url: "https://movie.example/plugins/bili/danmaku/danmaku.json?cid=2&sig=def" },
      },
      { ...video(3), id: "third", url: "/plugins/bili/third", danmaku: { url: "file:///danmaku.json" } },
    ], startIndex: 2 }),
  } });
  const page = mountPage(t, extension, dom);
  await page.mounted;
  const card = component(page.render(), "YlbVideoCard");
  const { render } = setup(card.type, card.props);
  const tile = () => component(render(), "TileCard");
  assert.equal(tile().props.playable, true);
  assert.equal(tile().props.imageFit, "cover");
  assert.equal(tile().props.meta, "12:35 · 12.3万");
  assert.equal(tile().props.subtitle, creator.name);
  assert.equal(tile().props.badge, "3P · 科技");
  assert.doesNotMatch(css, /\.ylb-video-card\s*>\s*:first-child\s*>\s*:first-child\s*\{/);
  assert.match(css, /\.ylb-video-card-badged[^{}]+\{[^{}]*max-width:/);
  await tile().props.onClick();
  assert.deepEqual(extension.requests("preparePlay"), [{
    bvid: main.bvid, aid: main.aid, cid: main.cid, playlist: [playlistEntry(main)],
  }]);
  const [request] = extension.playback;
  assert.equal(request.startIndex, 1);
  assert.deepEqual(request.items, [
    {
      id: "first", title: main.title, url: "https://movie.example/plugins/bili/stream?signed=1", logo: "https://img.example/first",
      startTime: 20, duration: main.duration, isLive: false,
      danmaku: { url: "https://movie.example/plugins/bili/danmaku/danmaku.json?cid=1&sig=abc", format: "dandanplay" },
    },
    {
      id: "second", title: video(2).title, url: "https://movie.example/plugins/bili/next", logo: "https://movie.example/assets/cover",
      startTime: 12, duration: video(2).duration, isLive: false,
      danmaku: { url: "https://movie.example/plugins/bili/danmaku/danmaku.json?cid=2&sig=def", format: "dandanplay" },
    },
    { id: "third", title: video(3).title, url: "https://movie.example/plugins/bili/third", startTime: undefined, duration: video(3).duration, isLive: false },
  ]);
  await request.onProgress({ itemId: "first", positionSec: 45, durationSec: 100, trigger: "episode-switch" });
  assert.deepEqual(extension.requests("reportProgress"), [{
    itemId: "first", bvid: main.bvid, aid: main.aid, cid: main.cid,
    positionSec: 45, durationSec: 100, trigger: "episode-switch",
  }]);
  assert.equal(tile().props.badge, "已看 45% · 3P · 科技");
  await request.onProgress({ itemId: "first", positionSec: 100, durationSec: 100, trigger: "close" });
  assert.equal(tile().props.badge, "已完成 · 3P · 科技");
});

test("a single-part card sends the first 30 visible list entries in order", async (t) => {
  const dom = useDom(t);
  const items = Array.from({ length: 32 }, (_, index) => ({ ...video(index + 1), pagesCount: 1 }));
  const extension = host(t, {
    settings: { defaultTab: "favorites" },
    actions: {
      listFeed: ({ page }) => page === 1
        ? feed({ items: items.slice(0, 24), hasMore: true })
        : feed({ items: items.slice(24) }),
      preparePlay: () => ({ ok: true, items: [{ ...items[30], url: "/stream" }] }),
    },
  });
  const page = mountPage(t, extension, dom);
  await page.mounted;
  await component(byClass(page.render(), "ylb-page-footer"), "Button").props.onClick();
  const cards = nodes(page.render()).filter((node) => node.type?.name === "YlbVideoCard");
  const { render } = setup(cards[30].type, cards[30].props);
  await component(render(), "TileCard").props.onPlay();
  const selected = items[30];
  assert.deepEqual(extension.requests("preparePlay"), [{
    bvid: selected.bvid,
    aid: selected.aid,
    cid: selected.cid,
    playlist: items.slice(0, 30).map(playlistEntry),
  }]);
});

test("home rows and the expanded updates page each supply their own playlist", async (t) => {
  const watchLaterItems = [video(1), video(2)];
  const updateItems = [video(3), video(4)];
  const moreItems = [video(5), video(6)];
  const extension = host(t, { actions: {
    homeVideos: ({ kind }) => ({ items: kind === "toview" ? watchLaterItems : updateItems }),
    listFeed: ({ page }) => feed({ items: [moreItems[page - 1]], hasMore: page === 1 }),
    preparePlay: ({ bvid }) => ({ ok: true, items: [{ bvid, url: "https://movie.example/stream" }] }),
  } });
  const [watchLater, updates] = extension.result.homeSections;
  const { morePage } = updates;
  await watchLater.load();
  await updates.load();
  await morePage.load({ page: 1, pageSize: 24 });
  await morePage.load({ page: 2, pageSize: 24 });
  for (const [section, items] of [[watchLater, watchLaterItems], [updates, updateItems], [morePage, moreItems]]) {
    const { render: renderHostItem } = setup(section.itemComponent, { item: items[1] });
    const card = component(renderHostItem(), "YlbVideoCard");
    const { render } = setup(card.type, card.props);
    await component(render(), "TileCard").props.onClick();
    const request = extension.requests("preparePlay").at(-1);
    assert.equal(request.bvid, items[1].bvid);
    assert.deepEqual(request.playlist, items.map(playlistEntry));
  }
});

test("playback and details prefer error, then notice, then their localized fallback", async (t) => {
  const dom = useDom(t);
  let failure;
  const extension = host(t, { actions: {
    inspectVideo: () => failure,
    preparePlay: () => failure,
  } });
  const page = mountPage(t, extension, dom);
  await page.mounted;
  const card = component(page.render(), "YlbVideoCard");
  const { render } = setup(card.type, card.props);
  for (const [response, playMessage, detailMessage] of [
    [{ ok: false, error: "优先错误", notice: "备用提示" }, "优先错误", "优先错误"],
    [{ ok: false, notice: "备用提示" }, "备用提示", "备用提示"],
    [{ ok: false }, "播放失败", "视频详情加载失败"],
  ]) {
    failure = response;
    await component(render(), "TileCard").props.onClick();
    assert.equal(extension.errors.at(-1), playMessage);
    button(render(), "···").props.onClick(clickEvent());
    const { component: dialog, props } = extension.dialogs.at(-1);
    const instance = setup(dialog, props);
    await Promise.all(instance.mounted.map((hook) => hook()));
    assert.match(text(byClass(instance.render(), "ylb-error")), new RegExp(detailMessage));
  }
  assert.deepEqual(extension.playback, []);
});

test("the video details dialog shows and plays parts and collection episodes with temporary overrides", async (t) => {
  const dom = useDom(t);
  const main = video(1);
  const next = video(2);
  const extension = host(t, { actions: {
    inspectVideo: () => ({
      ...main, ok: true, desc: "望远镜拍摄记录", owner: creator,
      parts: [
        { cid: main.cid, page: 1, title: "第一集", duration: 45, progressSec: 10 },
        { cid: 11, page: 2, title: "第二集", duration: 100 },
      ],
      collection: { title: "星空教程", episodes: [{ ...next, title: "番外篇" }] },
      qualities: [{ qn: 64, label: "720P 高清", needsLogin: false }],
    }),
    preparePlay: (identity) => ({ ok: true, items: [{ ...identity, id: "episode", url: "/stream" }], startIndex: 0 }),
  } });
  const page = mountPage(t, extension, dom);
  await page.mounted;
  const card = component(page.render(), "YlbVideoCard");
  const { render: renderCard } = setup(card.type, card.props);
  button(renderCard(), "···").props.onClick(clickEvent());
  const [dialog] = extension.dialogs;
  assert.equal(dialog.title, "视频详情");
  const dialogInstance = setup(dialog.component, dialog.props);
  await Promise.all(dialogInstance.mounted.map((hook) => hook()));
  assert.deepEqual(extension.requests("inspectVideo"), [{ bvid: main.bvid, aid: main.aid, cid: main.cid }]);
  const tree = dialogInstance.render();
  assert.match(text(tree), /望远镜拍摄记录.*多 P 选集.*第一集.*第二集.*星空教程.*番外篇/);
  const thumbnail = byClass(tree, "ylb-video-thumb");
  assert.equal(thumbnail.props.src, "https://img.example/1");
  assert.equal(thumbnail.props.decoding, "async");
  await button(tree, "订阅").props.onClick(clickEvent());
  assert.equal(extension.requests("toggleSubscription").length, 1);
  const [mode, quality] = nodes(tree).filter((node) => node.type?.name === "Select");
  mode.props["onUpdate:modelValue"]("hls");
  quality.props["onUpdate:modelValue"]("64");
  const episodes = nodes(tree).filter((node) => hasClass(node, "ylb-episode"));
  episodes[1].props.onClick();
  assert.equal(nodes(dialogInstance.render()).filter((node) => hasClass(node, "ylb-episode"))[1].props["aria-pressed"], true);
  await component(byClass(tree, "ylb-dialog-actions"), "Button").props.onClick();
  assert.deepEqual(extension.requests("preparePlay").at(-1), {
    bvid: main.bvid, aid: main.aid, cid: 11, mode: "hls", qn: 64, includeCollection: undefined,
  });
  episodes[2].props.onClick();
  assert.equal(byClass(dialogInstance.render(), "ylb-episode-heading").children, "多 P 选集");
  await component(byClass(tree, "ylb-dialog-actions"), "Button").props.onClick();
  assert.deepEqual(extension.requests("preparePlay").at(-1), {
    bvid: next.bvid, aid: next.aid, cid: next.cid, mode: "hls", qn: 64, includeCollection: true,
  });
  assert.equal(dialog.closed, true);
});

test("Watch Later removal invokes the backend and reloads the list", async (t) => {
  const dom = useDom(t);
  let removed = false;
  const extension = host(t, {
    settings: { defaultTab: "toview" },
    actions: {
      listFeed: () => feed({ items: removed ? [] : [video(1)] }),
      removeFromToview: () => { removed = true; return { ok: true }; },
    },
  });
  const page = mountPage(t, extension, dom);
  await page.mounted;
  const card = component(page.render(), "YlbVideoCard");
  const { render } = setup(card.type, card.props);
  await button(render(), "×").props.onClick(clickEvent());
  assert.deepEqual(extension.requests("removeFromToview"), [{ aid: 1 }]);
  assert.equal(extension.requests("listFeed").length, 2);
  assert.equal(component(page.render(), "EmptyState").props.title, "当前频道没有视频");
});

test("returning via KeepAlive or router stack uses the latest refresh setting and restores an empty snapshot", async (t) => {
  const dom = useDom(t);
  const extension = host(t, { actions: { listFeed: () => feed({ items: [] }) } });
  const page = mountPage(t, extension, dom);
  await page.mounted;
  assert.equal(extension.requests("listFeed").length, 1);
  const mutation = dom.mutations[0];
  assert.equal(mutation.target, dom.stack);
  assert.deepEqual(mutation.options.attributeFilter, ["class", "aria-hidden"]);

  dom.stack.hiddenClass = true;
  mutation.callback();
  dom.stack.hiddenClass = false;
  mutation.callback();
  await waitForRender();
  assert.equal(extension.settingsReads, 2);
  assert.equal(extension.requests("listFeed").length, 1);

  extension.prefs.refreshOnOpen = true;
  dom.stack.ariaHidden = true;
  mutation.callback();
  dom.stack.ariaHidden = false;
  mutation.callback();
  await waitForRender();
  assert.equal(extension.settingsReads, 3);
  assert.equal(extension.requests("listFeed").length, 2);

  page.deactivated[0]();
  await page.activated[0]();
  await waitForRender();
  assert.equal(extension.requests("listFeed").length, 3);

  extension.prefs.refreshOnOpen = false;
  page.unmount();
  const restored = mountPage(t, extension, dom);
  await restored.mounted;
  assert.equal(extension.requests("listFeed").length, 3);
  assert.equal(component(restored.render(), "EmptyState").props.title, "当前频道没有视频");
});
