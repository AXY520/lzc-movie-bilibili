import { computed, defineComponent, h, nextTick, onActivated, onBeforeUnmount, onDeactivated, onMounted, ref, watch } from "vue";

const TRANSLATIONS = {
  zh: {
    "manifest.name": "B站订阅",
    "manifest.description": "浏览 B站动态、UP 主投稿、稍后再看、收藏夹和热门视频，支持多 P 合集连播、断点续播和高画质原生播放",
    "settings.defaultTab.label": "默认频道",
    "settings.defaultTab.description": "首次进入 B站订阅时默认选中的频道",
    "settings.streamMode.label": "流模式",
    "settings.streamMode.description": "选择默认视频流模式",
    "settings.preferredQuality.label": "首选清晰度",
    "settings.preferredQuality.description": "实际清晰度取决于视频片源、流模式和 B站账号权限",
    "settings.preferredCodec.label": "首选编码",
    "settings.preferredCodec.description": "有多个可用编码时优先使用所选编码",
    "settings.enableDanmaku.label": "播放时加载 B站弹幕",
    "settings.enableDanmaku.description": "开启后播放 B站视频时自动加载视频弹幕，需懒猫影视支持自定义流弹幕透传",
    "settings.refreshOnOpen.label": "每次打开自动刷新",
    "settings.refreshOnOpen.description": "进入或切回 B站订阅时自动刷新当前列表",
    "settings.syncBiliHistory.label": "同步 B站播放历史",
    "settings.syncBiliHistory.description": "扫码登录 B站后同步播放进度",
    "settings.showHomeSection.label": "在影视首页展示 B站栏目",
    "settings.showHomeSection.description": "在懒猫影视首页显示「B站更新」与「稍后再看」",
    dynamic: "动态更新",
    subscriptions: "订阅UP",
    toview: "稍后再看",
    favorites: "我的收藏夹",
    popular: "热门视频",
    updates: "B站更新",
    searchSection: "B站视频",
    channel: "频道",
    upFilter: "UP 主",
    favoritesFilter: "收藏夹",
    popularFilter: "榜单",
    searchPlaceholder: "搜索视频、UP主、BV号或粘贴B站链接...",
    clearSearch: "清空搜索",
    refresh: "刷新",
    retry: "重试",
    loadMore: "加载更多",
    allLoaded: "已加载全部",
    loadFailed: "加载失败",
    emptyFeed: "当前频道没有视频",
    emptySearch: "没有找到匹配的视频",
    playFailed: "播放失败",
    progressFailed: "播放进度保存失败",
    detailsFailed: "视频详情加载失败",
    subscriptionFailed: "订阅操作失败",
    removeFailed: "移出稍后再看失败",
    subscribe: "订阅",
    subscribed: "已订阅",
    unsubscribe: "取消订阅",
    removeToview: "移出稍后再看",
    videoDetails: "视频详情",
    fans: "{{count}} 粉丝",
    completed: "已完成",
    watched: "已看 {{percent}}%",
    partsCount: "{{count}}P",
    parts: "多 P 选集",
    collection: "合集剧集",
    partTitle: "第 {{page}} 集",
    streamMode: "流模式",
    quality: "清晰度",
    useSetting: "使用插件设置",
    modeAuto: "自动",
    modeHls: "高画质 HLS",
    modeMp4: "MP4",
    loginRequired: "{{label}}（需登录）",
    biliAccount: "B站账号",
    qrLogin: "扫码登录",
    loginToSyncFeed: "登录 B站可同步动态",
    biliLoggedIn: "B站已登录",
    uid: "UID {{mid}}",
    sourceQr: "扫码登录",
    qrSwitchAccount: "重新扫码换号",
    qrBackToAccount: "返回账号",
    qrLogout: "退出登录",
    qrLogoutFailed: "退出登录失败，请重试",
    qrImage: "B站登录二维码",
    qrRefresh: "刷新二维码",
    qrLoading: "正在生成二维码…",
    qrPending: "等待扫码，请使用手机 B站 App",
    qrScanned: "已扫码，请在手机上确认",
    qrExpired: "二维码已过期，请刷新",
    qrSuccess: "B站登录成功",
    qrGenerateFailed: "二维码生成失败，请刷新重试",
    qrPollFailed: "暂时无法获取扫码状态，正在重试",
    creatorUploadsUnavailable: "已识别 UP 主，暂时无法获取投稿：{{reason}}",
    playEpisode: "从该集播放",
    playVideo: "播放视频",
    numberLocale: "zh-CN",
    "综合热门": "综合热门",
    "每周必看": "每周必看",
    "全站": "全站",
    "排行榜": "排行榜",
    "全部": "全部",
  },
  en: {
    "manifest.name": "Bilibili Subscriptions",
    "manifest.description": "Browse Bilibili updates, creators, Watch Later, favorites, and popular videos. Play multi-part videos and collections in high quality, and resume where you left off.",
    "settings.defaultTab.label": "Default channel",
    "settings.defaultTab.description": "The channel selected when first opening Bilibili Subscriptions",
    "settings.streamMode.label": "Stream mode",
    "settings.streamMode.description": "Choose the default video stream mode",
    "settings.preferredQuality.label": "Preferred quality",
    "settings.preferredQuality.description": "Available quality depends on the video, stream mode, and Bilibili account",
    "settings.preferredCodec.label": "Preferred codec",
    "settings.preferredCodec.description": "Prefer this codec when multiple codecs are available",
    "settings.enableDanmaku.label": "Load Bilibili danmaku during playback",
    "settings.enableDanmaku.description": "Automatically load comments from Bilibili videos. Requires LazyCat Movie support for danmaku on custom streams.",
    "settings.refreshOnOpen.label": "Refresh on open",
    "settings.refreshOnOpen.description": "Refresh the current list when opening or returning to Bilibili Subscriptions",
    "settings.syncBiliHistory.label": "Sync Bilibili watch history",
    "settings.syncBiliHistory.description": "Sync playback progress after signing in with Bilibili QR Login",
    "settings.showHomeSection.label": "Show Bilibili rows on Home",
    "settings.showHomeSection.description": "Display Bilibili Updates and Watch Later on the LazyCat Movie home screen",
    dynamic: "Updates",
    subscriptions: "Creators",
    toview: "Watch Later",
    favorites: "My Favorites",
    popular: "Popular",
    updates: "Bilibili Updates",
    searchSection: "Bilibili Videos",
    channel: "Channel",
    upFilter: "Creator",
    favoritesFilter: "Folder",
    popularFilter: "Ranking",
    searchPlaceholder: "Search videos, creators, or BV IDs, or paste a Bilibili link...",
    clearSearch: "Clear search",
    refresh: "Refresh",
    retry: "Retry",
    loadMore: "Load more",
    allLoaded: "All videos loaded",
    loadFailed: "Failed to load videos",
    emptyFeed: "There are no videos in this channel",
    emptySearch: "No matching videos",
    playFailed: "Playback failed",
    progressFailed: "Failed to save playback progress",
    detailsFailed: "Failed to load video details",
    subscriptionFailed: "Failed to update subscription",
    removeFailed: "Failed to remove from Watch Later",
    subscribe: "Subscribe",
    subscribed: "Subscribed",
    unsubscribe: "Unsubscribe",
    removeToview: "Remove from Watch Later",
    videoDetails: "Video details",
    fans: "{{count}} followers",
    completed: "Completed",
    watched: "{{percent}}% watched",
    partsCount: "{{count}} parts",
    parts: "Parts",
    collection: "Collection episodes",
    partTitle: "Part {{page}}",
    streamMode: "Stream mode",
    quality: "Quality",
    useSetting: "Use plugin setting",
    modeAuto: "Auto",
    modeHls: "High-quality HLS",
    modeMp4: "MP4",
    loginRequired: "{{label}} (sign-in required)",
    biliAccount: "Bilibili account",
    qrLogin: "QR Login",
    loginToSyncFeed: "Sign in to sync your Bilibili feed.",
    biliLoggedIn: "Signed in to Bilibili",
    uid: "UID {{mid}}",
    sourceQr: "QR Login",
    qrSwitchAccount: "Scan again to switch accounts",
    qrBackToAccount: "Back to account",
    qrLogout: "Sign out",
    qrLogoutFailed: "Could not sign out. Try again.",
    qrImage: "Bilibili sign-in QR code",
    qrRefresh: "Refresh QR code",
    qrLoading: "Generating QR code…",
    qrPending: "Waiting for you to scan with the Bilibili app",
    qrScanned: "Code scanned. Confirm on your phone.",
    qrExpired: "QR code expired. Refresh to try again.",
    qrSuccess: "Signed in to Bilibili",
    qrGenerateFailed: "Could not generate a QR code. Refresh to try again.",
    qrPollFailed: "Could not check the QR code status. Retrying…",
    creatorUploadsUnavailable: "Creator found. Uploads are temporarily unavailable. {{reason}}",
    playEpisode: "Play from this episode",
    playVideo: "Play video",
    numberLocale: "en",
    "综合热门": "Trending",
    "每周必看": "Weekly picks",
    "全站": "All categories",
    "排行榜": "Ranking",
    "全部": "All",
  },
};

const BACKEND_MESSAGES = {
  "全部订阅": "All subscriptions",
  "全站排行": "Overall ranking",
  "动画": "Animation",
  "音乐": "Music",
  "游戏": "Games",
  "知识": "Knowledge",
  "科技": "Technology",
  "纪录片": "Documentaries",
  "影视": "Film & TV",
  "8K 超高清": "8K Ultra HD",
  "杜比视界": "Dolby Vision",
  "HDR 真彩色": "HDR",
  "4K 超清": "4K Ultra HD",
  "1080P60 高帧率": "1080p60 High Frame Rate",
  "1080P+ 高码率": "1080p+ High Bitrate",
  "1080P 高清": "1080p HD",
  "720P60 高帧率": "720p60 High Frame Rate",
  "720P 高清": "720p HD",
  "480P 清晰": "480p",
  "360P 流畅": "360p",
  "暂无收藏夹": "There are no favorites folders",
  "暂无订阅，可在搜索框搜 UP 主或粘贴 UP 主主页链接添加订阅": "Search for a creator or paste a creator profile URL to start subscribing.",
  "登录 B站后可查看稍后再看": "Sign in to Bilibili to view Watch Later.",
  "登录 B站后可查看收藏夹": "Sign in to Bilibili to view favorites.",
  "登录 B站可同步动态，当前展示本地订阅更新": "Showing updates from your local subscriptions. Sign in to sync your Bilibili feed.",
  "登录 B站可同步动态，当前展示热门视频": "Showing popular videos. Sign in to sync your Bilibili feed.",
  "B站登录已失效；当前展示本地订阅更新": "Your Bilibili session has expired. Showing updates from your local subscriptions.",
  "B站登录已失效；当前展示热门视频": "Your Bilibili session has expired. Showing popular videos.",
  "B站登录已失效，请重新扫码登录": "Your Bilibili session has expired. Scan the QR code to sign in again.",
  "部分 UP 主投稿暂时无法获取，请稍后刷新": "Some creator uploads are unavailable. Refresh to try again.",
  "已识别 UP 主主页": "Creator profile found",
  "已识别视频，点击即可播放": "Video found. Select it to play.",
  "无法解析 B站短链接": "Could not resolve the Bilibili short link",
  "请输入有效的 BV 号、av 号或 B站视频链接": "Enter a valid BV ID, av ID, or Bilibili video link",
  "B站搜索暂不可用": "Bilibili search is unavailable",
  "视频搜索暂不可用，请稍后重试": "Video search is temporarily unavailable. Try again later.",
  "B站暂不可用，请稍后重试": "Bilibili is temporarily unavailable. Try again later.",
  "B站 WBI 签名暂不可用": "Bilibili request signing is temporarily unavailable",
  "缺少 B站视频分 P 信息": "Bilibili video part information is missing",
  "无可播放的 DASH 音视频轨": "No playable DASH tracks are available",
  "B站未返回可播放的单文件 MP4": "Bilibili did not provide a playable single-file MP4",
  "B站视频没有可播放的分 P": "This Bilibili video has no playable parts",
  "请输入有效的 UP 主 UID": "Enter a valid creator UID",
  "请先扫码登录 B站": "Sign in to Bilibili with QR Login first",
  "缺少有效的 B站视频 aid": "A valid Bilibili video aid is required",
};

Object.assign(TRANSLATIONS.zh, Object.fromEntries(Object.keys(BACKEND_MESSAGES).map((key) => [key, key])));
Object.assign(TRANSLATIONS.en, BACKEND_MESSAGES);

const CHANNELS = ["dynamic", "subscriptions", "toview", "favorites", "popular"];
const FILTER_LABELS = { subscriptions: "upFilter", favorites: "favoritesFilter", popular: "popularFilter" };
const QUALITY_LABELS = {
  127: "8K 超高清", 126: "杜比视界", 125: "HDR 真彩色", 120: "4K 超清", 116: "1080P60 高帧率",
  112: "1080P+ 高码率", 80: "1080P 高清", 74: "720P60 高帧率", 64: "720P 高清",
  48: "720P", 32: "480P 清晰", 16: "360P 流畅", 6: "240P",
};
const PAGE_SIZE = 24;
const QR_POLL_MS = 2000;
const PLAYLIST_LIMIT = 30;
const SCROLL_MARGIN = 320;
let cachedPageSnapshot = null;

function list(value) {
  return Array.isArray(value) ? value : [];
}

function videoKey(video) {
  return String(video.id ?? video.bvid ?? video.aid ?? "");
}

function mergeVideos(previous, incoming) {
  const seen = new Set(previous.map(videoKey));
  const items = previous.slice();
  for (const video of incoming) {
    if (!video) continue;
    const key = videoKey(video);
    if (!key || seen.has(key)) continue;
    seen.add(key);
    items.push(video);
  }
  return items;
}

function toAbsoluteHttpUrl(value) {
  const input = String(value ?? "").trim();
  if (!input) return "";
  try {
    const url = new URL(input, globalThis.window?.location?.origin ?? "http://localhost");
    return url.protocol === "http:" || url.protocol === "https:" ? url.href : "";
  } catch {
    return "";
  }
}

function videoIdentity(video) {
  return { bvid: video.bvid, aid: video.aid, cid: video.cid };
}

function videoOwner(video) {
  const owner = video.owner ?? video.up ?? {};
  return {
    mid: owner.mid ?? video.ownerMid ?? video.mid,
    name: owner.name ?? video.ownerName ?? video.author,
    face: owner.face ?? video.ownerFace,
    sign: owner.sign,
    fans: owner.fans,
    subscribed: owner.subscribed ?? video.subscribed,
  };
}

function formatDuration(value) {
  if (typeof value === "string" && /^\d+(?::\d{2}){1,2}$/.test(value)) return value;
  const duration = Math.floor(Number(value));
  if (!Number.isFinite(duration) || duration <= 0) return "";
  const hours = Math.floor(duration / 3600);
  const minutes = Math.floor(duration / 60) % 60;
  const seconds = String(duration % 60).padStart(2, "0");
  return hours ? `${hours}:${String(minutes).padStart(2, "0")}:${seconds}` : `${minutes}:${seconds}`;
}

function findScrollParent(element) {
  for (let parent = element?.parentElement; parent && parent !== document.body && parent !== document.documentElement; parent = parent.parentElement) {
    if (["auto", "scroll", "overlay"].includes(window.getComputedStyle(parent).overflowY)) return parent;
  }
  return null;
}

function scrollPills(event) {
  const element = event.currentTarget;
  const max = element.scrollWidth - element.clientWidth;
  const delta = event.deltaY;
  if (max <= 0 || !delta || Math.abs(event.deltaX) >= Math.abs(delta)) return;
  if ((delta < 0 && element.scrollLeft <= 0) || (delta > 0 && element.scrollLeft >= max - 1)) return;
  event.preventDefault();
  const step = event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? element.clientWidth : 1;
  element.scrollLeft += delta * step;
}

function toolbarIcon(kind, spinning = false) {
  const refresh = kind === "refresh";
  return h("svg", {
    class: [refresh ? "ylb-refresh-icon" : "ylb-search-icon", spinning && "ylb-spin"],
    viewBox: "0 0 16 16",
    fill: "none",
    stroke: "currentColor",
    "stroke-width": "1.5",
    "stroke-linecap": "round",
    "stroke-linejoin": "round",
    "aria-hidden": "true",
  }, refresh
    ? [h("path", { d: "M13.2 8a5.2 5.2 0 1 1-1.35-3.5M13.2 3v2.6h-2.6" })]
    : [h("circle", { cx: 7, cy: 7, r: 4.75 }), h("path", { d: "m10.7 10.7 3.3 3.3" })]);
}

export function register(ctx) {
  const disposeTranslations = ctx.ui.registerTranslations(TRANSLATIONS);
  const t = (key, params) => ctx.ui.t(key, params);
  const { Button, EmptyState, FormItem, Loading, Select, TileCard } = ctx.ui.components;
  const subscriptions = ref(new Map());
  const localSubscriptions = ref(null);
  const pendingSubscriptions = ref(new Set());
  const videoProgress = ref(new Map());
  const removedFromToview = ref(new Set());
  const auth = ref(null);
  const authRevision = ref(0);
  const homeLists = { toview: [], updates: [], more: [] };
  const countFormatters = new Map();
  const scrollFrameCleanups = new Set();
  let settings = {};
  let updatesCursors = new Map();
  let subscriptionsRequest;
  let authRequest;
  let qrDialog;
  let disposed = false;

  function accountLabel(status) {
    return status.name || (status.mid ? t("uid", { mid: status.mid }) : t("biliLoggedIn"));
  }

  function refreshAuth() {
    if (authRequest) return authRequest;
    const revision = authRevision.value;
    authRequest = ctx.plugin.invoke("authStatus").then((status) => {
      if (revision === authRevision.value) auth.value = status;
    }).catch(() => {
      // The feed and QR login remain available if the account check fails.
    }).finally(() => { authRequest = undefined; });
    return authRequest;
  }

  const BiliQrDialog = defineComponent({
    name: "BiliQrDialog",
    props: {
      account: Object,
      startWithQr: Boolean,
      onAuth: Function,
      onDismiss: Function,
    },
    setup(props) {
      const showQr = ref(props.startWithQr);
      const code = ref(null);
      const phase = ref("qrLoading");
      const signingOut = ref(false);
      let generation = 0;
      let interval;

      function stopPolling() {
        generation++;
        clearInterval(interval);
        interval = undefined;
      }

      async function generateQr() {
        stopPolling();
        const current = generation;
        showQr.value = true;
        code.value = null;
        phase.value = "qrLoading";
        try {
          const qr = await ctx.plugin.invoke("bilibiliQrGenerate");
          if (current !== generation) return;
          code.value = qr;
          phase.value = "qrPending";
          let polling = false;
          interval = setInterval(async () => {
            if (current !== generation || polling) return;
            if (Date.now() >= qr.expiresAt) {
              phase.value = "qrExpired";
              stopPolling();
              return;
            }
            polling = true;
            try {
              const result = await ctx.plugin.invoke("bilibiliQrPoll", { key: qr.key });
              if (current !== generation) return;
              switch (result.status) {
                case "pending": phase.value = "qrPending"; break;
                case "scanned": phase.value = "qrScanned"; break;
                case "expired":
                  phase.value = "qrExpired";
                  stopPolling();
                  break;
                case "success":
                  phase.value = "qrSuccess";
                  stopPolling();
                  ctx.ui.toast.success(t("qrSuccess"));
                  props.onAuth(result.auth);
                  break;
              }
            } catch {
              if (current === generation) phase.value = "qrPollFailed";
            } finally {
              polling = false;
            }
          }, QR_POLL_MS);
        } catch {
          if (current === generation) phase.value = "qrGenerateFailed";
        }
      }

      function returnToAccount() {
        stopPolling();
        showQr.value = false;
      }

      async function logout() {
        if (signingOut.value) return;
        signingOut.value = true;
        try {
          props.onAuth(await ctx.plugin.invoke("logout"));
        } catch {
          ctx.ui.toast.error(t("qrLogoutFailed"));
        } finally {
          signingOut.value = false;
        }
      }

      onMounted(() => { if (showQr.value) return generateQr(); });
      onBeforeUnmount(() => {
        stopPolling();
        props.onDismiss();
      });

      return () => {
        const status = props.account;
        if (showQr.value) {
          return h("div", { class: "ylb-qr-dialog" }, [
            h("div", { class: "ylb-qr-frame" }, code.value
              ? h("img", { class: "ylb-qr-image", src: code.value.qrSvgDataUrl, decoding: "async", alt: t("qrImage") })
              : phase.value === "qrLoading" ? h(Loading) : null),
            h("div", { class: "ylb-qr-status", role: "status" }, t(phase.value)),
            h("div", { class: "ylb-qr-actions" }, [
              h(Button, { size: "small", disabled: phase.value === "qrLoading", onClick: generateQr }, () => t("qrRefresh")),
              status?.loggedIn
                ? h(Button, { size: "small", variant: "text", onClick: returnToAccount }, () => t("qrBackToAccount"))
                : null,
            ]),
          ]);
        }

        const name = accountLabel(status);
        const uid = status.mid ? t("uid", { mid: status.mid }) : "";
        const face = toAbsoluteHttpUrl(status.face);
        return h("div", { class: "ylb-qr-dialog" }, [
          h("div", { class: "ylb-qr-account" }, [
            face
              ? h("img", { class: "ylb-up-avatar", src: face, decoding: "async", referrerpolicy: "no-referrer", alt: "" })
              : h("span", { class: "ylb-up-avatar", "aria-hidden": "true" }, Array.from(name)[0]),
            h("div", { class: "ylb-up-info" }, [
              h("strong", { class: "ylb-up-name" }, name),
              uid && uid !== name ? h("span", { class: "ylb-up-meta" }, uid) : null,
              h("span", { class: "ylb-up-meta" }, t("sourceQr")),
            ]),
          ]),
          h("div", { class: "ylb-qr-actions" }, [
            h(Button, { size: "small", disabled: signingOut.value, onClick: generateQr }, () => t("qrSwitchAccount")),
            h(Button, { size: "small", variant: "text", disabled: signingOut.value, loading: signingOut.value, onClick: logout },
              () => t("qrLogout")),
          ]),
        ]);
      };
    },
  });

  async function openQrDialog(forceQr = false) {
    if (!forceQr && !auth.value) await refreshAuth();
    if (qrDialog || disposed) return;
    const handle = ctx.ui.openDialog({
      title: t("biliAccount"),
      component: BiliQrDialog,
      props: {
        account: auth.value,
        startWithQr: forceQr || !auth.value?.loggedIn,
        onDismiss() {
          if (qrDialog === handle) qrDialog = undefined;
        },
        onAuth(status) {
          handle.close();
          auth.value = status;
          cachedPageSnapshot = null;
          removedFromToview.value = new Set();
          authRevision.value++;
        },
      },
    });
    qrDialog = handle;
  }

  const pageToolbarActions = computed(() => [{
    label: auth.value?.loggedIn ? accountLabel(auth.value) : t("qrLogin"),
    ...(auth.value?.loggedIn ? { dot: "success" } : {}),
    onClick: () => openQrDialog(),
  }]);

  function translateNotice(notice) {
    const prefix = "已识别 UP 主，暂时无法获取投稿：";
    return notice.startsWith(prefix)
      ? t("creatorUploadsUnavailable", { reason: t(notice.slice(prefix.length)) })
      : t(notice);
  }

  function formatCount(value) {
    const count = Number(value);
    if (value == null || value === "" || !Number.isFinite(count) || count < 0) return "";
    const locale = t("numberLocale") === "en" ? "en" : "zh-CN";
    if (!countFormatters.has(locale)) {
      countFormatters.set(locale, new Intl.NumberFormat(locale, { notation: "compact", maximumFractionDigits: 1 }));
    }
    return countFormatters.get(locale).format(count);
  }

  function progressText(position, duration, completed) {
    if (completed || (duration > 0 && position >= duration)) return t("completed");
    if (!(position > 0) || !(duration > 0)) return "";
    return t("watched", { percent: Math.max(1, Math.floor(100 * position / duration)) });
  }

  function updateProgress(item, event) {
    const duration = event.durationSec > 0 ? event.durationSec : Number(item.duration);
    const progress = {
      position: event.positionSec,
      duration,
      completed: event.positionSec > 0 && duration > 0 &&
        (event.positionSec >= duration * 0.95 || duration - event.positionSec <= 15),
    };
    const next = new Map(videoProgress.value);
    if (item.bvid) next.set(`bv:${item.bvid}`, progress);
    if (item.aid) next.set(`av:${item.aid}`, progress);
    if (item.cid) next.set(`cid:${item.cid}`, progress);
    videoProgress.value = next;
  }

  function currentProgress(video) {
    return videoProgress.value.get(`bv:${video.bvid}`) ?? videoProgress.value.get(`av:${video.aid}`);
  }

  async function playVideo(video, overrides = {}) {
    const result = await ctx.plugin.invoke("preparePlay", { ...videoIdentity(video), ...overrides });
    if (!result?.ok) throw new Error(result?.error || result?.notice || t("playFailed"));
    const sources = list(result.items);
    const requestedIndex = Math.max(0, Math.min(sources.length - 1, Math.trunc(Number(result.startIndex)) || 0));
    const items = [];
    const identities = new Map();
    let startIndex = 0;
    for (const [index, source] of sources.entries()) {
      const url = toAbsoluteHttpUrl(source.url);
      if (!url) continue;
      const id = String(source.id ?? source.cid ?? index);
      const logo = toAbsoluteHttpUrl(source.logo);
      const danmakuUrl = toAbsoluteHttpUrl(source.danmaku?.url);
      if (index <= requestedIndex) startIndex = items.length;
      items.push({
        id,
        title: String(source.title || video.title || id),
        url,
        ...(logo ? { logo } : {}),
        isLive: false,
        startTime: source.startTime,
        duration: source.duration,
        ...(danmakuUrl ? { danmaku: { url: danmakuUrl, format: source.danmaku.format || "dandanplay" } } : {}),
      });
      identities.set(id, { ...videoIdentity(source), duration: source.duration });
    }
    if (!items.length) throw new Error(t("playFailed"));

    let reportedFailure = false;
    await ctx.player.playCustomStream({
      items,
      startIndex,
      async onProgress({ itemId, positionSec, durationSec, trigger }) {
        const item = identities.get(String(itemId));
        if (!item) return;
        updateProgress(item, { positionSec, durationSec });
        try {
          const response = await ctx.plugin.invoke("reportProgress", {
            itemId,
            ...videoIdentity(item),
            positionSec,
            durationSec,
            trigger,
          });
          if (response?.ok === false) throw new Error();
        } catch {
          if (!reportedFailure) ctx.ui.toast.error(t("progressFailed"));
          reportedFailure = true;
        }
      },
    });
  }

  function isSubscribed(up) {
    const mid = String(up.mid);
    return subscriptions.value.get(mid) ?? localSubscriptions.value?.has(mid) ?? Boolean(up.subscribed);
  }

  function readLocalSubscriptions() {
    if (subscriptionsRequest) return;
    subscriptionsRequest = ctx.plugin.invoke("listSubscriptions").then((result) => {
      if (Array.isArray(result?.items)) {
        localSubscriptions.value = new Set(result.items.map((up) => String(up.mid)));
      }
    }).catch(() => { subscriptionsRequest = undefined; });
  }

  function qualityOption(item, loggedIn) {
    const label = t(QUALITY_LABELS[item.qn] || item.label || String(item.qn));
    return {
      value: String(item.qn),
      label: item.needsLogin && !loggedIn ? t("loginRequired", { label }) : label,
      disabled: item.needsLogin && loggedIn === false,
    };
  }

  async function toggleSubscription(up, onChanged) {
    const mid = String(up.mid);
    if (pendingSubscriptions.value.has(mid)) return;
    pendingSubscriptions.value = new Set(pendingSubscriptions.value).add(mid);
    try {
      const { name, face, sign, fans } = up;
      const result = await ctx.plugin.invoke("toggleSubscription", { mid: up.mid, name, face, sign, fans });
      if (result?.ok === false) throw new Error(result.notice);
      const next = new Map(subscriptions.value);
      next.set(mid, Boolean(result.subscribed));
      subscriptions.value = next;
      onChanged?.();
    } catch (err) {
      ctx.ui.toast.error(t(err?.message || "subscriptionFailed"));
    } finally {
      const next = new Set(pendingSubscriptions.value);
      next.delete(mid);
      pendingSubscriptions.value = next;
    }
  }

  function subscriptionButton(up, { icon = false, onChanged } = {}) {
    if (!up.mid) return null;
    const active = isSubscribed(up);
    const label = t(active ? "unsubscribe" : "subscribe");
    return h("button", {
      class: icon ? ["ylb-icon-btn", active && "ylb-icon-active"] : ["ylb-subscribe-pill", active && "ylb-subscribe-active"],
      type: "button",
      disabled: pendingSubscriptions.value.has(String(up.mid)),
      title: label,
      "aria-label": label,
      "aria-pressed": active,
      onClick(event) {
        event.stopPropagation();
        return toggleSubscription(up, onChanged);
      },
    }, icon ? (active ? "★" : "☆") : t(active ? "subscribed" : "subscribe"));
  }

  const VideoDetailDialog = defineComponent({
    name: "YlbVideoDetailDialog",
    props: {
      video: { type: Object, required: true },
      loggedIn: { type: Boolean, default: undefined },
      onClose: Function,
      onSubscriptionChanged: Function,
    },
    setup(props) {
      const info = ref(null);
      const loading = ref(true);
      const error = ref("");
      const playing = ref(false);
      const selection = ref(null);
      const mode = ref("");
      const quality = ref("");

      async function inspect() {
        loading.value = true;
        error.value = "";
        try {
          const result = await ctx.plugin.invoke("inspectVideo", videoIdentity(props.video));
          if (!result?.ok) throw new Error(result?.error || result?.notice || t("detailsFailed"));
          info.value = result;
          const parts = list(result.parts);
          const part = parts.find((entry) => String(entry.cid) === String(props.video.cid ?? result.cid)) || parts[0];
          if (part) selection.value = { kind: "part", index: parts.indexOf(part) };
        } catch (err) {
          error.value = t(err?.message || "detailsFailed");
        } finally {
          loading.value = false;
        }
      }

      onMounted(inspect);

      async function playSelection() {
        if (playing.value || !info.value) return;
        const current = info.value;
        const selected = selection.value;
        const inCollection = selected?.kind === "episode";
        const entry = inCollection ? current.collection.episodes[selected.index] : current.parts?.[selected?.index];
        const video = { ...videoIdentity(props.video), ...videoIdentity(current) };
        if (inCollection && entry.bvid && entry.bvid !== video.bvid) {
          video.bvid = entry.bvid;
          video.aid = entry.aid;
        }
        video.cid = entry?.cid ?? current.cid ?? props.video.cid;
        playing.value = true;
        try {
          await playVideo(video, {
            mode: mode.value || undefined,
            qn: quality.value ? Number(quality.value) : undefined,
            includeCollection: inCollection || undefined,
          });
          props.onClose?.();
        } catch (err) {
          ctx.ui.toast.error(t(err?.message || "playFailed"));
        } finally {
          playing.value = false;
        }
      }

      function renderEntries(label, entries, kind) {
        if (!entries.length) return null;
        return h("section", { class: "ylb-episode-section" }, [
          h("h3", { class: "ylb-episode-heading" }, label),
          h("ul", { class: "ylb-episodes" }, entries.map((entry, index) => {
            const selected = selection.value?.kind === kind && selection.value.index === index;
            const progress = videoProgress.value.get(`cid:${entry.cid}`);
            const details = [
              formatDuration(entry.duration),
              progressText(progress?.position ?? entry.progressSec, progress?.duration ?? entry.duration, progress?.completed ?? entry.completed),
            ].filter(Boolean).join(" · ");
            return h("li", { key: `${entry.bvid ?? ""}:${entry.cid ?? index}` }, [
              h("button", {
                class: ["ylb-episode", selected && "ylb-episode-active"],
                type: "button",
                "aria-pressed": selected,
                onClick: () => { selection.value = { kind, index }; },
              }, [
                h("span", { class: "ylb-episode-title" }, entry.title || t("partTitle", { page: entry.page ?? index + 1 })),
                details ? h("span", { class: "ylb-episode-meta" }, details) : null,
              ]),
            ]);
          })),
        ]);
      }

      return () => {
        const current = info.value ?? props.video;
        const owner = videoOwner(current);
        const cover = toAbsoluteHttpUrl(current.cover);
        const qualities = list(info.value?.qualities);
        const collection = info.value?.collection;
        return h("div", { class: "ylb-dialog" }, [
          h("div", { class: "ylb-video-banner" }, [
            cover ? h("img", { class: "ylb-video-thumb", src: cover, decoding: "async", referrerpolicy: "no-referrer", alt: "" }) : null,
            h("div", { class: "ylb-video-info" }, [
              h("div", { class: "ylb-video-title" }, current.title),
              h("div", { class: "ylb-video-owner" }, [
                owner.name ? h("span", null, owner.name) : null,
                subscriptionButton(owner, { onChanged: props.onSubscriptionChanged }),
              ]),
            ]),
          ]),
          loading.value ? h("div", { class: "ylb-page-center" }, [h(Loading)]) : null,
          error.value ? h("div", { class: "ylb-error", role: "alert" }, [
            h("span", null, error.value),
            h(Button, { size: "small", onClick: inspect }, () => t("retry")),
          ]) : null,
          info.value ? [
            current.desc ? h("p", { class: "ylb-description" }, current.desc) : null,
            renderEntries(t("parts"), list(current.parts), "part"),
            renderEntries(collection?.title || t("collection"), list(collection?.episodes), "episode"),
            h("div", { class: "ylb-play-options" }, [
              h(FormItem, { label: t("streamMode") }, () => h(Select, {
                modelValue: mode.value,
                options: [
                  { value: "", label: t("useSetting") },
                  { value: "auto", label: t("modeAuto") },
                  { value: "hls", label: t("modeHls") },
                  { value: "mp4", label: t("modeMp4") },
                ],
                "aria-label": t("streamMode"),
                "onUpdate:modelValue": (value) => { mode.value = value; },
              })),
              qualities.length ? h(FormItem, { label: t("quality") }, () => h(Select, {
                modelValue: quality.value,
                options: [{ value: "", label: t("useSetting") }, ...qualities.map((item) => qualityOption(item, props.loggedIn))],
                "aria-label": t("quality"),
                "onUpdate:modelValue": (value) => { quality.value = value; },
              })) : null,
            ]),
            h("div", { class: "ylb-dialog-actions" }, [
              h(Button, { variant: "primary", disabled: playing.value, loading: playing.value, onClick: playSelection },
                () => t(selection.value ? "playEpisode" : "playVideo")),
            ]),
          ] : null,
        ]);
      };
    },
  });

  function openVideoDetails(video, loggedIn, onSubscriptionChanged) {
    const handle = ctx.ui.openDialog({
      title: t("videoDetails"),
      component: VideoDetailDialog,
      props: { video, loggedIn, onSubscriptionChanged, onClose: () => handle.close() },
    });
  }

  const VideoCard = defineComponent({
    name: "YlbVideoCard",
    props: {
      item: { type: Object, required: true },
      getPlaylistItems: Function,
      isMobile: Boolean,
      canRemove: Boolean,
      loggedIn: { type: Boolean, default: undefined },
      refresh: Function,
      onSubscriptionChanged: Function,
    },
    setup(props) {
      const playing = ref(false);
      const removing = ref(false);

      async function play() {
        if (playing.value) return;
        playing.value = true;
        try {
          const items = props.getPlaylistItems?.();
          const playlist = items?.slice(0, PLAYLIST_LIMIT).map((item) => ({
            ...videoIdentity(item),
            title: item.title,
            cover: item.cover,
            duration: item.duration,
          }));
          await playVideo(props.item, playlist?.length ? { playlist } : undefined);
        } catch (err) {
          ctx.ui.toast.error(t(err?.message || "playFailed"));
        } finally {
          playing.value = false;
        }
      }

      async function remove(event) {
        event.stopPropagation();
        if (removing.value) return;
        const aid = props.item.aid;
        removing.value = true;
        try {
          const result = await ctx.plugin.invoke("removeFromToview", { aid });
          if (!result?.ok) throw new Error(result?.notice || result?.error);
          removedFromToview.value = new Set(removedFromToview.value).add(String(aid));
          await props.refresh?.(aid);
        } catch (err) {
          ctx.ui.toast.error(t(err?.message || "removeFailed"));
        } finally {
          const next = new Set(removedFromToview.value);
          next.delete(String(aid));
          removedFromToview.value = next;
          removing.value = false;
        }
      }

      return () => {
        const video = props.item;
        if (props.canRemove && removedFromToview.value.has(String(video.aid))) return null;
        const owner = videoOwner(video);
        const progress = currentProgress(video);
        const partCount = Number(video.pagesCount ?? video.partsCount ?? video.partCount);
        const badge = [
          progressText(progress?.position ?? video.progressSec, progress?.duration ?? video.duration, progress?.completed ?? video.completed),
          partCount > 1 ? t("partsCount", { count: partCount }) : "",
          video.tag,
        ].filter(Boolean).join(" · ");
        const meta = [formatDuration(video.duration), formatCount(video.viewCount ?? video.playCount ?? video.stat?.view)]
          .filter(Boolean).join(" · ");
        return h("div", { class: [
          "ylb-video-card",
          badge && "ylb-video-card-badged",
          props.canRemove && video.aid && "ylb-video-card-watch-later",
        ] }, [
          h(TileCard, {
            title: String(video.title || video.bvid || video.aid),
            subtitle: owner.name,
            imageUrl: toAbsoluteHttpUrl(video.cover),
            imageFit: "cover",
            playable: true,
            badge,
            meta,
            onClick: play,
            onPlay: play,
          }),
          h("div", { class: ["ylb-card-actions", (props.isMobile || isSubscribed(owner)) && "ylb-card-actions-visible"] }, [
            subscriptionButton(owner, { icon: true, onChanged: props.onSubscriptionChanged }),
            props.canRemove && video.aid ? h("button", {
              class: "ylb-icon-btn",
              type: "button",
              title: t("removeToview"),
              "aria-label": t("removeToview"),
              disabled: removing.value,
              onClick: remove,
            }, "×") : null,
            h("button", {
              class: "ylb-icon-btn",
              type: "button",
              title: t("videoDetails"),
              "aria-label": t("videoDetails"),
              onClick(event) {
                event.stopPropagation();
                openVideoDetails(video, props.loggedIn, props.onSubscriptionChanged);
              },
            }, "···"),
          ]),
        ]);
      };
    },
  });

  function visibleWatchLaterItems(items) {
    return items.filter((item) => !removedFromToview.value.has(String(item.aid)));
  }

  function createHomeVideoCard(name, kind) {
    const canRemove = kind === "toview";
    return defineComponent({
      name,
      props: { item: Object, isMobile: Boolean, refresh: Function },
      setup(props) {
        const getPlaylistItems = () => canRemove ? visibleWatchLaterItems(homeLists[kind]) : homeLists[kind];
        return () => h(VideoCard, {
          ...props,
          canRemove,
          getPlaylistItems,
          refresh(aid) {
            homeLists[kind] = homeLists[kind].filter((item) => String(item.aid) !== String(aid));
            return props.refresh?.();
          },
        });
      },
    });
  }

  function pills(options, selected, label, onSelect) {
    return h("div", { class: "ylb-pills-scroll", onWheel: scrollPills }, [
      h("div", { class: "ylb-pills", role: "group", "aria-label": label }, options.map((option) => {
        const active = option.value === selected;
        return h("button", {
          key: option.value,
          type: "button",
          class: ["ylb-pill", active && "ylb-pill-active"],
          "aria-pressed": active,
          onClick: () => onSelect(option.value),
        }, [
          h("span", null, option.label),
          typeof option.count === "number" ? h("span", { class: "ylb-pill-count" }, String(option.count)) : null,
        ]);
      })),
    ]);
  }

  function renderMatchedUp(up, open) {
    const avatar = toAbsoluteHttpUrl(up.face);
    const fans = formatCount(up.fans);
    return h("div", { class: "ylb-up-card", key: up.mid }, [
      h("button", { type: "button", class: "ylb-up-profile", onClick: () => open(up) }, [
        avatar
          ? h("img", { class: "ylb-up-avatar", src: avatar, decoding: "async", loading: "lazy", referrerpolicy: "no-referrer", alt: "" })
          : h("span", { class: "ylb-up-avatar", "aria-hidden": "true" }, up.name?.slice(0, 1)),
        h("span", { class: "ylb-up-info" }, [
          h("span", { class: "ylb-up-name" }, up.name),
          h("span", { class: "ylb-up-meta" }, [fans ? t("fans", { count: fans }) : "", up.sign].filter(Boolean).join(" · ")),
        ]),
      ]),
      subscriptionButton(up),
    ]);
  }

  const BilibiliPage = defineComponent({
    name: "YlbBilibiliPage",
    props: { isMobile: Boolean },
    setup(props) {
      const root = ref(null);
      const sentinel = ref(null);
      const feed = ref(cachedPageSnapshot);
      const filters = ref(feed.value?.subFilters ?? []);
      const tab = ref(feed.value?.tab ?? "dynamic");
      const subFilter = ref(feed.value?.subFilter ?? "");
      const keyword = ref(feed.value?.keyword ?? "");
      const previewUp = ref(feed.value?.previewUp ?? null);
      const busy = ref(feed.value ? "" : "replace");
      const error = ref("");
      const appendError = ref("");

      let requestSeq = 0;
      let debounceTimer;
      let scrollParent;
      let scrollTarget;
      let scrollFrame;
      let scrollObserver;
      let pageObserver;
      let stackPage;
      let wasHidden = false;
      let mounted = false;
      let active = true;
      let opening;
      let autoTopUps = 0;
      let emptyAppends = 0;
      let loadedAuthRevision = authRevision.value;

      const hidden = () => Boolean(stackPage && (
        stackPage.classList.contains("rs-page-hidden") || stackPage.getAttribute("aria-hidden") === "true"
      ));
      const canUsePage = () => mounted && active && !disposed && !hidden();

      function scrollToTop() {
        if (scrollParent) scrollParent.scrollTop = 0;
        else globalThis.window?.scrollTo?.(0, 0);
      }

      function viewportIsUnderfilled() {
        const scroller = scrollParent ?? globalThis.document?.scrollingElement;
        return scroller && scroller.clientHeight > 0 && scroller.scrollHeight <= scroller.clientHeight;
      }

      function nearBottom() {
        if (scrollParent) {
          return scrollParent.scrollHeight - scrollParent.clientHeight - scrollParent.scrollTop <= SCROLL_MARGIN;
        }
        const top = sentinel.value?.getBoundingClientRect?.().top;
        return top <= (globalThis.window?.innerHeight ?? 0) + SCROLL_MARGIN;
      }

      function maybeLoadMore(shortOnly = false) {
        if (!canUsePage() || busy.value || appendError.value || debounceTimer != null || !feed.value?.hasMore) return;
        if (viewportIsUnderfilled()) {
          if (autoTopUps >= 2) return;
          autoTopUps += 1;
        } else if (shortOnly) {
          return;
        }
        void loadFeed(true);
      }

      function checkScrollPosition() {
        scrollFrame = undefined;
        if (canUsePage() && nearBottom()) maybeLoadMore();
      }

      function onScroll() {
        if (scrollFrame != null || !canUsePage()) return;
        if (typeof window.requestAnimationFrame === "function") {
          scrollFrame = window.requestAnimationFrame(checkScrollPosition);
        } else {
          checkScrollPosition();
        }
      }

      function cancelScrollFrame() {
        if (scrollFrame == null) return;
        globalThis.window?.cancelAnimationFrame?.(scrollFrame);
        scrollFrame = undefined;
      }

      async function loadFeed(append = false, clear = false) {
        if (append && (busy.value || !feed.value?.hasMore || debounceTimer != null)) return;
        const previous = feed.value;
        const seq = ++requestSeq;
        const query = {
          tab: tab.value,
          subFilter: subFilter.value,
          keyword: keyword.value.trim(),
          page: append ? previous.nextPage : 1,
          cursor: append ? previous.nextCursor : "",
          pageSize: PAGE_SIZE,
        };
        const creator = query.tab === "subscriptions" && !query.keyword && String(previewUp.value?.mid) === query.subFilter
          ? previewUp.value : null;
        if (query.tab === "subscriptions") readLocalSubscriptions();
        busy.value = append ? "append" : "replace";
        appendError.value = "";
        if (!append) {
          error.value = "";
          autoTopUps = 0;
          emptyAppends = 0;
          if (clear) feed.value = null;
        }

        let retryEmptyAppend = false;
        try {
          const creatorQuery = creator && { ...query, keyword: `https://space.bilibili.com/${creator.mid}` };
          let isCreatorPreview = Boolean(creatorQuery && append && previous.isCreatorPreview);
          let result = await ctx.plugin.invoke("listFeed", isCreatorPreview ? creatorQuery : query);
          if (seq !== requestSeq) return;
          if (creatorQuery && !isCreatorPreview && String(result.activeSubFilter ?? query.subFilter) !== query.subFilter) {
            const options = list(result.subFilters);
            result = await ctx.plugin.invoke("listFeed", creatorQuery);
            if (seq !== requestSeq) return;
            result = { ...result, subFilters: [...options, { value: query.subFilter, label: creator.name }] };
            isCreatorPreview = true;
          }
          const items = mergeVideos(append ? previous.items : [], list(result.items));
          const activeSubFilter = isCreatorPreview ? query.subFilter : result.activeSubFilter ?? query.subFilter;
          feed.value = {
            tab: query.tab,
            subFilter: String(activeSubFilter),
            keyword: query.keyword,
            items,
            previewUp: creator,
            isCreatorPreview,
            matchedUps: isCreatorPreview ? [] : append && !result.matchedUps?.length ? previous.matchedUps : list(result.matchedUps),
            subFilters: append && !result.subFilters?.length ? previous.subFilters : list(result.subFilters),
            notice: result.notice ?? (append ? previous.notice : ""),
            loggedIn: result.loggedIn ?? (append ? previous.loggedIn : undefined),
            hasMore: Boolean(result.hasMore),
            nextCursor: result.nextCursor ?? "",
            nextPage: query.page + 1,
          };
          subFilter.value = feed.value.subFilter;
          filters.value = feed.value.subFilters;
          cachedPageSnapshot = feed.value;
          emptyAppends = append && items.length === previous.items.length ? emptyAppends + 1 : 0;
          retryEmptyAppend = emptyAppends > 0 && emptyAppends <= 2;
        } catch (err) {
          if (seq !== requestSeq) return;
          const message = t(err?.message || "loadFailed");
          if (append) appendError.value = message;
          else if (feed.value) ctx.ui.toast.error(message);
          else error.value = message;
        } finally {
          if (seq === requestSeq) busy.value = "";
        }
        await nextTick();
        if (seq !== requestSeq) return;
        if (retryEmptyAppend && nearBottom()) maybeLoadMore();
        else maybeLoadMore(true);
      }

      function stopDebounce() {
        clearTimeout(debounceTimer);
        debounceTimer = undefined;
      }

      function reload({ clear = false, toTop = false } = {}) {
        stopDebounce();
        if (toTop) scrollToTop();
        return loadFeed(false, clear);
      }

      function reloadAfterAuthChange() {
        if (loadedAuthRevision === authRevision.value) return false;
        loadedAuthRevision = authRevision.value;
        filters.value = [];
        void reload({ clear: true, toTop: true });
        return true;
      }

      function selectChannel(value) {
        if (value === tab.value) return;
        tab.value = value;
        subFilter.value = "";
        previewUp.value = null;
        filters.value = [];
        return reload({ clear: true, toTop: true });
      }

      function selectSubFilter(value) {
        if (value === subFilter.value) return;
        subFilter.value = value;
        return reload({ clear: true, toTop: true });
      }

      function openUp(up) {
        tab.value = "subscriptions";
        subFilter.value = String(up.mid);
        previewUp.value = up;
        keyword.value = "";
        filters.value = [];
        return reload({ clear: true, toTop: true });
      }

      function submitSearch() {
        return reload({ clear: true, toTop: true });
      }

      function changeKeyword(event) {
        keyword.value = event.target.value;
        stopDebounce();
        if (!event.isComposing) debounceTimer = setTimeout(submitSearch, 280);
      }

      function clearSearch() {
        keyword.value = "";
        return submitSearch();
      }

      function subscriptionChanged() {
        if (tab.value === "subscriptions" && !keyword.value.trim()) void reload();
      }

      function refreshWatchLater(aid) {
        if (tab.value !== "toview") return;
        if (feed.value) {
          feed.value = { ...feed.value, items: feed.value.items.filter((item) => String(item.aid) !== String(aid)) };
          cachedPageSnapshot = feed.value;
        }
        return reload();
      }

      function setupScrollObserver() {
        scrollObserver?.disconnect();
        scrollObserver = undefined;
        if (typeof IntersectionObserver === "undefined" || !sentinel.value) return;
        scrollObserver = new IntersectionObserver((entries) => {
          if (entries.some((entry) => entry.isIntersecting)) maybeLoadMore();
        }, { root: scrollParent ?? null, rootMargin: "320px 0px" });
        scrollObserver.observe(sentinel.value);
      }

      function checkOnOpen() {
        if (!canUsePage() || opening) return opening;
        void refreshAuth();
        opening = (async () => {
          try {
            settings = (await ctx.plugin.getSettings())?.settings ?? settings;
          } catch {
            // Keep the last readable settings if the host is temporarily unavailable.
          }
          if (!canUsePage()) return;
          if (!feed.value && requestSeq === 0 && CHANNELS.includes(settings.defaultTab)) {
            tab.value = settings.defaultTab;
          }
          if (!reloadAfterAuthChange() && (settings.refreshOnOpen !== false || !feed.value)) void reload();
        })().finally(() => { opening = undefined; });
        return opening;
      }

      watch(sentinel, setupScrollObserver, { flush: "post" });
      watch(authRevision, () => {
        if (canUsePage()) reloadAfterAuthChange();
        else requestSeq++;
      });
      onMounted(() => {
        mounted = true;
        if (root.value && typeof window !== "undefined") {
          scrollParent = findScrollParent(root.value);
          scrollTarget = scrollParent ?? window;
          scrollTarget.addEventListener("scroll", onScroll, { passive: true });
          scrollFrameCleanups.add(cancelScrollFrame);
          setupScrollObserver();
          stackPage = root.value.closest(".rs-page");
          if (stackPage && typeof MutationObserver !== "undefined") {
            wasHidden = hidden();
            pageObserver = new MutationObserver(() => {
              const nowHidden = hidden();
              const returning = wasHidden && !nowHidden;
              wasHidden = nowHidden;
              if (nowHidden) cancelScrollFrame();
              if (returning) void checkOnOpen();
            });
            pageObserver.observe(stackPage, { attributes: true, attributeFilter: ["class", "aria-hidden"] });
          }
        }
        return checkOnOpen();
      });
      onActivated(() => {
        active = true;
        return checkOnOpen();
      });
      onDeactivated(() => {
        active = false;
        cancelScrollFrame();
      });
      onBeforeUnmount(() => {
        mounted = false;
        requestSeq += 1;
        stopDebounce();
        cancelScrollFrame();
        scrollFrameCleanups.delete(cancelScrollFrame);
        scrollTarget?.removeEventListener("scroll", onScroll);
        scrollObserver?.disconnect();
        pageObserver?.disconnect();
      });

      function renderSearch() {
        return h("div", { class: "ylb-search-pill" }, [
          toolbarIcon("search"),
          h("input", {
            class: "ylb-search-input",
            type: "text",
            inputmode: "search",
            value: keyword.value,
            placeholder: t("searchPlaceholder"),
            "aria-label": t("searchPlaceholder"),
            onInput: changeKeyword,
            onCompositionend: changeKeyword,
            onKeydown(event) {
              if (event.key === "Enter" && !event.isComposing && event.keyCode !== 229) {
                event.preventDefault();
                return submitSearch();
              }
            },
          }),
          keyword.value ? h("button", {
            class: "ylb-search-clear",
            type: "button",
            title: t("clearSearch"),
            "aria-label": t("clearSearch"),
            onClick: clearSearch,
          }, "×") : null,
        ]);
      }

      function renderRefresh() {
        const refreshing = busy.value === "replace";
        return h("div", { class: ["ylb-pills", "ylb-action-pills"] }, [
          h("button", {
            class: ["ylb-pill", "ylb-pill-action", refreshing && "ylb-pill-busy"],
            type: "button",
            disabled: refreshing,
            "aria-busy": refreshing,
            onClick: () => reload(),
          }, [toolbarIcon("refresh", refreshing), h("span", null, t("refresh"))]),
        ]);
      }

      function renderSubFilters(options) {
        if (!options.length) return null;
        const label = t(FILTER_LABELS[tab.value] || "channel");
        const filters = options.map((option) => ({
          ...option,
          value: String(option.value),
          label: tab.value === "popular" || option.value === "" ? t(option.label) : option.label,
        }));
        return h("div", { class: ["ylb-filter-row", "ylb-subfilter-row"] }, [
          !props.isMobile ? h("span", { class: "ylb-filter-label" }, label) : null,
          props.isMobile && filters.length >= 5
            ? h("div", { class: "ylb-filter-select" }, [h(Select, {
                modelValue: subFilter.value,
                options: filters.map((option) => ({
                  value: option.value,
                  label: typeof option.count === "number" ? `${option.label} (${option.count})` : option.label,
                })),
                "aria-label": label,
                "onUpdate:modelValue": selectSubFilter,
              })])
            : pills(filters, subFilter.value, label, selectSubFilter),
        ]);
      }

      function qrLoginButton(variant) {
        return h(Button, { size: "small", variant, onClick: () => openQrDialog(true) }, () => t("qrLogin"));
      }

      function renderFeed(items, needsLogin) {
        if (!items.length && busy.value === "replace") {
          return h("div", { class: "ylb-page-center" }, [h(Loading)]);
        }
        if (error.value) {
          return h("div", { class: "ylb-error", role: "alert" }, [
            h("span", null, error.value),
            h(Button, { size: "small", onClick: () => reload() }, () => t("retry")),
          ]);
        }
        if (!items.length) {
          const empty = h(EmptyState, { title: t(keyword.value.trim() ? "emptySearch" : "emptyFeed") });
          return needsLogin && ["toview", "favorites"].includes(tab.value)
            ? h("div", { class: "ylb-login-empty" }, [empty, qrLoginButton("primary")])
            : empty;
        }
        const getPlaylistItems = () => items;
        return h("div", { class: "ylb-tile-grid" }, items.map((item) => h(VideoCard, {
          key: videoKey(item),
          item,
          getPlaylistItems,
          isMobile: props.isMobile,
          loggedIn: feed.value?.loggedIn,
          canRemove: tab.value === "toview",
          refresh: refreshWatchLater,
          onSubscriptionChanged: subscriptionChanged,
        })));
      }

      function renderFooter(items) {
        if (feed.value?.hasMore) {
          return h("div", { ref: sentinel, class: "ylb-page-footer" }, [
            appendError.value ? h("span", { role: "alert" }, appendError.value) : null,
            busy.value === "append"
              ? h(Loading)
              : h(Button, { size: "small", variant: "text", disabled: Boolean(busy.value), onClick: () => loadFeed(true) },
                  () => t(appendError.value ? "retry" : "loadMore")),
          ]);
        }
        return items.length && !busy.value ? h("div", { class: "ylb-page-footer" }, t("allLoaded")) : null;
      }

      return () => {
        const options = CHANNELS.map((value) => ({ value, label: t(value) }));
        const items = feed.value?.items ?? [];
        const visibleItems = tab.value === "toview" ? visibleWatchLaterItems(items) : items;
        const matchedUps = feed.value?.matchedUps ?? [];
        const needsLogin = !keyword.value.trim() && feed.value?.loggedIn === false;
        const showNoticeLogin = needsLogin && tab.value === "dynamic";
        const notice = feed.value?.notice || (showNoticeLogin ? "loginToSyncFeed" : "");
        return h("div", { ref: root, class: ["ylb-page-root", props.isMobile && "ylb-page-mobile"] }, [
          h("div", { class: "ylb-toolbar" }, [
            h("div", { class: "ylb-filter-row" }, [
              h("div", { class: "ylb-filter-left" }, [
                !props.isMobile ? h("span", { class: "ylb-filter-label" }, t("channel")) : null,
                pills(options, tab.value, t("channel"), selectChannel),
              ]),
              h("div", { class: "ylb-row-right" }, [renderSearch(), renderRefresh()]),
            ]),
            renderSubFilters(filters.value),
          ]),
          notice ? h("div", { class: "ylb-notice" }, [
            h("span", { role: "status" }, translateNotice(notice)),
            showNoticeLogin ? qrLoginButton("text") : null,
          ]) : null,
          matchedUps.length ? h("div", { class: "ylb-matched-ups", onWheel: scrollPills },
            matchedUps.map((up) => renderMatchedUp(up, openUp))) : null,
          renderFeed(visibleItems, needsLogin),
          renderFooter(visibleItems),
        ]);
      };
    },
  });

  async function loadHome(kind, signal) {
    const result = await ctx.plugin.invoke("homeVideos", { kind, limit: 12 });
    const items = mergeVideos([], list(result?.items));
    if (!signal?.aborted) homeLists[kind] = items;
    return items;
  }

  return {
    page: {
      label: t("manifest.name"),
      title: t("manifest.name"),
      icon: "tv",
      toolbarActions: pageToolbarActions,
      component: BilibiliPage,
    },
    homeSections: [
      {
        id: "bili-toview",
        label: t("toview"),
        layout: "tile-row",
        defaultOrder: 22,
        itemKey: videoKey,
        itemComponent: createHomeVideoCard("YlbWatchLaterCard", "toview"),
        load: ({ signal } = {}) => loadHome("toview", signal),
      },
      {
        id: "bili-updates",
        label: t("updates"),
        layout: "tile-row",
        defaultOrder: 24,
        itemKey: videoKey,
        itemComponent: createHomeVideoCard("YlbHomeUpdatesCard", "updates"),
        load: ({ signal } = {}) => loadHome("updates", signal),
        morePage: {
          title: t("updates"),
          layout: "tile-grid",
          pageSize: PAGE_SIZE,
          itemKey: videoKey,
          itemComponent: createHomeVideoCard("YlbMoreUpdatesCard", "more"),
          emptyText: t("emptyFeed"),
          async load({ page, pageSize, signal }) {
            if (page === 1) updatesCursors = new Map();
            const cursors = updatesCursors;
            const result = await ctx.plugin.invoke("listFeed", {
              tab: "dynamic", subFilter: "", keyword: "", page, cursor: cursors.get(page) ?? "", pageSize,
            });
            const items = mergeVideos([], list(result?.items));
            if (!signal?.aborted && cursors === updatesCursors) {
              if (result?.nextCursor) cursors.set(page + 1, result.nextCursor);
              homeLists.more = page === 1 ? items : mergeVideos(homeLists.more, items);
            }
            return {
              items,
              hasMore: Boolean(result?.hasMore),
              notice: result?.notice ? translateNotice(result.notice) : undefined,
            };
          },
        },
      },
    ],
    searchSections: [
      {
        id: "bili-search",
        label: t("searchSection"),
        layout: "tile-grid",
        order: 55,
        showInAll: true,
        pageSize: 20,
        itemKey: videoKey,
        itemComponent: VideoCard,
        emptyText: t("emptySearch"),
        async search({ keyword, page, pageSize }) {
          const result = await ctx.plugin.invoke("searchVideos", { keyword, page, pageSize });
          return {
            items: mergeVideos([], list(result?.items)),
            hasMore: Boolean(result?.hasMore),
            notice: result?.notice ? translateNotice(result.notice) : undefined,
          };
        },
      },
    ],
    dispose() {
      disposed = true;
      for (const cancel of scrollFrameCleanups) cancel();
      scrollFrameCleanups.clear();
      qrDialog?.close();
      cachedPageSnapshot = null;
      disposeTranslations();
    },
  };
}

export default register;
