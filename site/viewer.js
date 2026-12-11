"use strict";

const LIMIT = 10;
const VIDEO_ID = /^[\w-]{11}$/;
const YOUTUBE_HOSTS = new Set(["youtube.com", "www.youtube.com", "m.youtube.com", "music.youtube.com"]);
const EMBED_HOSTS = new Set(["youtube-nocookie.com", "www.youtube-nocookie.com"]);
const PLAYER_ERRORS = {
  2: "Invalid video",
  5: "Playback error",
  100: "Video unavailable",
  101: "Embedding unavailable",
  150: "Embedding unavailable",
  153: "YouTube could not verify this page"
};
const PLAYER_STATES = {
  0: "Ended",
  1: "Playing",
  2: "Paused",
  3: "Buffering",
  5: "Ready"
};

const form = document.querySelector("#link-form");
const input = document.querySelector("#links");
const count = document.querySelector("#link-count");
const formError = document.querySelector("#form-error");
const clearButton = document.querySelector("#clear-button");
const playButton = document.querySelector("#play-button");
const pauseButton = document.querySelector("#pause-button");
const popoutButton = document.querySelector("#popout-button");
const popoutNotice = document.querySelector("#popout-notice");
const wallCount = document.querySelector("#wall-count");
const notice = document.querySelector("#wall-notice");
const emptyWall = document.querySelector("#empty-wall");
const grid = document.querySelector("#players");
const template = document.querySelector("#player-template");
let players = [];
let apiRequest;

function parseTimestamp(value) {
  if (/^\d+s?$/.test(value)) {
    const seconds = Number.parseInt(value, 10);
    return Number.isSafeInteger(seconds) ? seconds : 0;
  }

  const time = /^(?:(\d+)h)?(?:(\d+)m)?(?:(\d+)s)?$/.exec(value);
  if (!time) return 0;

  const seconds = Number(time[1] || 0) * 3600 + Number(time[2] || 0) * 60 + Number(time[3] || 0);
  return Number.isSafeInteger(seconds) ? seconds : 0;
}

function parseVideoLink(value) {
  let url;
  try {
    url = new URL(value.includes("://") ? value : "https://" + value);
  } catch {
    return null;
  }
  if (!["http:", "https:"].includes(url.protocol) || url.username || url.password || url.port) {
    return null;
  }

  const [, route, pathId] = url.pathname.split("/");
  let id;
  if (url.hostname === "youtu.be" || url.hostname === "www.youtu.be") {
    id = route;
  } else if (YOUTUBE_HOSTS.has(url.hostname)) {
    if (route === "watch") id = url.searchParams.get("v");
    if (["shorts", "live", "embed", "v"].includes(route)) id = pathId;
  } else if (EMBED_HOSTS.has(url.hostname) && route === "embed") {
    id = pathId;
  }

  if (!id || !VIDEO_ID.test(id)) return null;
  const hashTime = new URLSearchParams(url.hash.slice(1)).get("t");
  const start = parseTimestamp(url.searchParams.get("t") || url.searchParams.get("start") || hashTime || "");
  return { id, start };
}

function watchUrl({ id, start }) {
  const url = new URL("https://www.youtube.com/watch");
  url.searchParams.set("v", id);
  if (start > 0) url.searchParams.set("t", start + "s");
  return url.href;
}

function linkLines() {
  return input.value.split(/\r?\n/).map((value, index) => ({
    value: value.trim(),
    line: index + 1
  })).filter(({ value }) => value);
}

function showFormError(message = "") {
  formError.textContent = message;
  formError.hidden = !message;
  input.setAttribute("aria-invalid", String(Boolean(message)));
}

function refreshInput() {
  const total = linkLines().length;
  count.textContent = total + " / " + LIMIT;
  count.setAttribute("aria-label", total + " of " + LIMIT + " links");
  count.dataset.exceeded = String(total > LIMIT);
  clearButton.disabled = !input.value && players.length === 0;
}

function loadYouTubeAPI() {
  if (window.YT?.Player) return Promise.resolve(window.YT);
  if (apiRequest) return apiRequest;

  apiRequest = new Promise((resolve, reject) => {
    const script = document.createElement("script");
    const timeout = window.setTimeout(fail, 12000);
    function fail() {
      window.clearTimeout(timeout);
      script.remove();
      delete window.onYouTubeIframeAPIReady;
      reject(new Error("YouTube player controls did not load"));
    }

    window.onYouTubeIframeAPIReady = () => {
      window.clearTimeout(timeout);
      delete window.onYouTubeIframeAPIReady;
      resolve(window.YT);
    };
    script.src = "https://www.youtube.com/iframe_api";
    script.addEventListener("error", fail, { once: true });
    document.head.append(script);
  }).catch((error) => {
    apiRequest = undefined;
    throw error;
  });

  return apiRequest;
}

function refreshWall() {
  const ready = players.filter((item) => item.ready && !item.failed);
  const pending = players.some((item) => item.pending);
  const blocked = players.some((item) => item.blocked);
  const manual = players.some((item) => item.manual);
  const total = players.length;

  emptyWall.hidden = total > 0;
  grid.hidden = total === 0;
  wallCount.textContent = total + (total === 1 ? " video" : " videos");
  playButton.disabled = pending || ready.length === 0;
  pauseButton.disabled = ready.length === 0;
  popoutButton.disabled = total === 0;

  let message = "";
  if (pending) message = "Connecting to YouTube players…";
  else if (blocked) message = "Your browser blocked playback in some players. Press play on those videos.";
  else if (manual) message = "Use the individual player controls for videos marked Manual controls.";
  else if (ready.some((item) => !item.groupStarted)) {
    message = "Play all starts videos muted. Use a player’s volume control to turn on its sound.";
  }
  if (notice.textContent !== message) notice.textContent = message;
  notice.hidden = !message;
}

function setStatus(item, status) {
  item.status.textContent = status;
  refreshWall();
}

function showManualControls(item) {
  item.pending = false;
  item.manual = true;
  setStatus(item, "Manual controls");
}

function createCard(video, index) {
  const card = template.content.firstElementChild.cloneNode(true);
  const title = card.querySelector(".player-title");
  const status = card.querySelector(".player-state");
  const watchLink = card.querySelector(".youtube-link");
  const frame = document.createElement("iframe");
  const defaultTitle = "Video " + (index + 1);
  const embed = new URL("https://www.youtube.com/embed/" + video.id);

  embed.searchParams.set("enablejsapi", "1");
  embed.searchParams.set("playsinline", "1");
  if (location.origin !== "null") embed.searchParams.set("origin", location.origin);
  if (video.start) embed.searchParams.set("start", video.start);

  frame.title = "YouTube " + defaultTitle.toLowerCase();
  frame.allow = "accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share";
  frame.allowFullscreen = true;
  frame.referrerPolicy = "strict-origin-when-cross-origin";
  frame.src = embed.href;
  title.textContent = defaultTitle;
  watchLink.href = watchUrl(video);
  watchLink.setAttribute("aria-label", "Open " + defaultTitle.toLowerCase() + " on YouTube");
  status.textContent = "Connecting";
  card.querySelector(".player-frame").append(frame);
  return { card, frame, status, video, pending: true };
}

function connectPlayer(item, yt) {
  item.timeout = window.setTimeout(() => showManualControls(item), 12000);
  item.player = new yt.Player(item.frame, {
    events: {
      onReady() {
        if (!item.card.isConnected || item.failed) return;
        window.clearTimeout(item.timeout);
        item.ready = true;
        item.pending = false;
        item.manual = false;
        setStatus(item, "Ready");
      },
      onStateChange({ data }) {
        if (!item.card.isConnected || item.failed || !PLAYER_STATES[data]) return;
        if (data === 1) {
          item.blocked = false;
          item.groupStarted = true;
        }
        setStatus(item, PLAYER_STATES[data]);
      },
      onAutoplayBlocked() {
        if (!item.card.isConnected || item.failed) return;
        item.blocked = true;
        setStatus(item, "Press play");
      },
      onError({ data }) {
        if (!item.card.isConnected) return;
        window.clearTimeout(item.timeout);
        item.pending = false;
        item.failed = true;
        item.manual = false;
        item.blocked = false;
        setStatus(item, PLAYER_ERRORS[data] || "Playback unavailable");
      }
    }
  });
}

function removePlayers() {
  for (const item of players) window.clearTimeout(item.timeout);
  grid.replaceChildren();
  for (const item of players) item.player?.destroy();
  players = [];
  popoutNotice.hidden = true;
}

function pausePlayers() {
  for (const item of players) {
    if (item.ready && !item.failed) item.player.pauseVideo();
  }
}

function popoutLink({ video, player, ready, failed, groupStarted }) {
  if (!ready || failed || !groupStarted || player.getPlayerState() === 0) return watchUrl(video);

  const currentTime = Math.floor(player.getCurrentTime());
  const start = Number.isSafeInteger(currentTime) && currentTime >= 0 ? currentTime : video.start;
  return watchUrl({ id: video.id, start });
}

input.addEventListener("input", () => {
  refreshInput();
  showFormError(linkLines().length > LIMIT ? "Enter up to 10 YouTube links." : "");
});

form.addEventListener("submit", async (event) => {
  event.preventDefault();
  const lines = linkLines();
  let message = "";
  if (lines.length === 0) message = "Paste at least one YouTube video link.";
  if (lines.length > LIMIT) message = "Enter up to 10 YouTube links.";
  const entries = lines.map(({ value, line }) => ({ video: parseVideoLink(value), line }));
  const invalid = entries.filter(({ video }) => !video).map(({ line }) => line);
  if (!message && invalid.length) {
    message = invalid.length === 1
      ? "Line " + invalid[0] + " needs a YouTube video link."
      : "Check the YouTube video links on lines " + invalid.join(", ") + ".";
  }
  showFormError(message);
  if (message) {
    input.focus();
    return;
  }

  removePlayers();
  const batch = entries.map(({ video }, index) => createCard(video, index));
  players = batch;
  grid.append(...batch.map(({ card }) => card));
  refreshInput();
  refreshWall();

  let yt;
  try {
    yt = await loadYouTubeAPI();
  } catch {
    if (players === batch) batch.forEach(showManualControls);
    return;
  }
  if (players !== batch) return;
  for (const item of batch) {
    try {
      connectPlayer(item, yt);
    } catch {
      window.clearTimeout(item.timeout);
      showManualControls(item);
    }
  }
});

clearButton.addEventListener("click", () => {
  input.value = "";
  showFormError();
  removePlayers();
  refreshWall();
  refreshInput();
  input.focus();
});

playButton.addEventListener("click", () => {
  for (const item of players) {
    if (!item.ready || item.failed) continue;
    item.blocked = false;
    if (!item.groupStarted) item.player.mute();
    item.player.playVideo();
  }
  refreshWall();
});

pauseButton.addEventListener("click", pausePlayers);

popoutButton.addEventListener("click", () => {
  const url = new URL(location.href);
  url.hash = new URLSearchParams({ popout: players.map(popoutLink).join("\n") }).toString();
  const popup = window.open(url.href, "_blank", "popup,width=940,height=720");
  if (popup) {
    popup.opener = null;
    pausePlayers();
    popoutNotice.textContent = "Pop-out opened. Select Play all in that window.";
  } else {
    popoutNotice.textContent = "Your browser blocked the pop-out. Allow pop-ups for this site and try again.";
  }
  popoutNotice.hidden = false;
});

const popoutLinks = new URLSearchParams(location.hash.slice(1)).get("popout");
if (popoutLinks) {
  input.value = popoutLinks;
  refreshInput();

  const lines = linkLines();
  if (lines.length > 0 && lines.length <= LIMIT && lines.every(({ value }) => parseVideoLink(value))) {
    document.body.classList.add("popout-mode");
    document.title = "YouTube Multi-Viewer Pop-out";
    popoutButton.hidden = true;
    form.requestSubmit();
  }
}
