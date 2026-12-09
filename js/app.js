import { navigateToUrl, onBookmarksChanged, sanitizeUrl } from './ext-api.js';
import {
  DEFAULT_QUOTES,
  buildRenderableGraph,
  loadBookmarksAsGraph,
  loadPersistedState,
  savePersistedState,
} from './data-store.js';
import { describeWeatherCode, fetchWeatherByCoords, fetchWeatherForCity, getWeatherSvg } from './weather.js';
import { ColorPopover } from './color-popover.js';
import { GraphEngine } from './graph-engine.js';

const $ = (id) => document.getElementById(id);

const state = {
  settings: null,
  bookmarksData: { available: true, isPreview: false, folders: [], nodes: [], edges: [] },
  rendered: { nodes: [], edges: [] },
  selectedId: null,
  quoteIndex: 0,
};

const els = {
  canvas: $('graph-canvas'),
  localNotice: $('local-notice'),
  localNoticeText: $('local-notice-text'),
  btnExitLocal: $('btn-exit-local'),
  clockBlock: $('clock-block'),
  clockTime: $('clock-time'),
  clockDate: $('clock-date'),
  weatherChip: $('weather-chip'),
  weatherIcon: $('weather-icon'),
  weatherTemp: $('weather-temp'),
  quoteDock: $('quote-dock'),
  quoteText: $('quote-text'),
  quoteAuthor: $('quote-author'),
  btnNextQuote: $('btn-next-quote'),
  btnEditQuotes: $('btn-edit-quotes'),
  quoteSheet: $('quote-sheet'),
  btnCloseQuoteSheet: $('btn-close-quote-sheet'),
  btnResetQuotes: $('btn-reset-quotes'),
  fieldQuotes: $('field-quotes'),
  btnControls: $('btn-controls'),
  controlsRail: $('controls-rail'),
  // 01 Time & Weather
  optShowClock: $('opt-show-clock'),
  optClock24h: $('opt-clock-24h'),
  optClockSeconds: $('opt-clock-seconds'),
  optClockAmPm: $('opt-clock-ampm'),
  optShowDate: $('opt-show-date'),
  optShowWeather: $('opt-show-weather'),
  optWeatherCity: $('opt-weather-city'),
  btnWeatherSet: $('btn-weather-set'),
  btnWeatherGeo: $('btn-weather-geo'),
  optWeatherUnit: $('opt-weather-unit'),
  weatherStatus: $('weather-status'),
  // 02 Appearance
  optFont: $('opt-font'),
  optBgColor: $('opt-bg-color'),
  btnResetBg: $('btn-reset-bg'),
  optFolderColorEnabled: $('opt-folder-color-enabled'),
  optAccentColor: $('opt-accent-color'),
  btnResetAccent: $('btn-reset-accent'),
  optAchromatic: $('opt-achromatic'),
  optArrows: $('opt-arrows'),
  optTextFade: $('opt-text-fade'),
  valTextFade: $('val-text-fade'),
  optNodeSize: $('opt-node-size'),
  valNodeSize: $('val-node-size'),
  optLinkThick: $('opt-link-thick'),
  valLinkThick: $('val-link-thick'),
  // 03 Quotes
  optShowQuotes: $('opt-show-quotes'),
  quoteAddText: $('quote-add-text'),
  quoteAddAuthor: $('quote-add-author'),
  btnQuoteAdd: $('btn-quote-add'),
  quotesManageList: $('quotes-manage-list'),
  btnQuotesRestore: $('btn-quotes-restore'),
  // 04 Graph Filters
  searchInput: $('search-input'),
  optOrphans: $('opt-orphans'),
  optLinkDomain: $('opt-link-domain'),
  optBmFolders: $('opt-bm-folders'),
  optBmFolderId: $('opt-bm-folder-id'),
  optBmMax: $('opt-bm-max'),
  valBmMax: $('val-bm-max'),
  optClickAction: $('opt-click-action'),
  // 05 Forces
  optCenterForce: $('opt-center-force'),
  valCenterForce: $('val-center-force'),
  optRepelForce: $('opt-repel-force'),
  valRepelForce: $('val-repel-force'),
  optLinkForce: $('opt-link-force'),
  valLinkForce: $('val-link-force'),
  optLinkDist: $('opt-link-dist'),
  valLinkDist: $('val-link-dist'),
  btnReheat: $('btn-reheat'),
  btnFreeze: $('btn-freeze'),
  // Inspector & overlays
  inspector: $('inspector'),
  inspKicker: $('insp-kicker'),
  inspTitle: $('insp-title'),
  inspUrl: $('insp-url'),
  inspNote: $('insp-note'),
  inspTags: $('insp-tags'),
  inspNeighborsWrap: $('insp-neighbors-wrap'),
  inspNeighbors: $('insp-neighbors'),
  inspOpen: $('insp-open'),
  inspLocal: $('insp-local'),
  inspPin: $('insp-pin'),
  btnCloseInsp: $('btn-close-insp'),
  emptyState: $('empty-state'),
  emptyTitle: $('empty-title'),
  emptyDesc: $('empty-desc'),
  contextMenu: $('context-menu'),
  hoverTip: $('hover-tip'),
};

let engine = null;
let colorPopover = null;
let selectionScrim = null;
const customSelectUpdaters = new Map();

function syncPopupScrim() {
  const anySelectOpen = [...document.querySelectorAll('.cselect-menu')].some((m) => !m.hidden);
  const colorOpen = Boolean(colorPopover?.isOpen());
  const quoteOpen = Boolean(els.quoteSheet && !els.quoteSheet.hidden);
  document.body.classList.toggle('has-popup', anySelectOpen || colorOpen || quoteOpen);
}

function closeAllCustomMenus() {
  document.querySelectorAll('.cselect-menu').forEach((m) => {
    m.hidden = true;
  });
  syncPopupScrim();
}

function upgradeSelect(selectEl, { fullWidth = false } = {}) {
  selectEl.hidden = true;

  const wrap = document.createElement('div');
  wrap.className = `cselect${fullWidth ? ' cselect--full' : ''}`;

  const trigger = document.createElement('button');
  trigger.type = 'button';
  trigger.className = 'cselect-trigger';
  trigger.setAttribute('aria-haspopup', 'listbox');
  trigger.setAttribute('aria-expanded', 'false');

  const labelSpan = document.createElement('span');
  labelSpan.className = 'cselect-label';
  const caret = document.createElement('span');
  caret.className = 'cselect-caret';
  caret.textContent = '▾';
  trigger.append(labelSpan, caret);

  const menu = document.createElement('div');
  menu.className = 'cselect-menu';
  menu.setAttribute('role', 'listbox');
  menu.hidden = true;
  document.body.appendChild(menu);

  const sync = () => {
    const selectedOpt = selectEl.options[selectEl.selectedIndex];
    labelSpan.textContent = selectedOpt ? selectedOpt.textContent : '';
    menu.innerHTML = '';
    for (const opt of selectEl.options) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'cselect-option';
      btn.setAttribute('role', 'option');
      btn.setAttribute('aria-selected', String(opt.value === selectEl.value));
      btn.textContent = opt.textContent;
      btn.addEventListener('click', () => {
        selectEl.value = opt.value;
        selectEl.dispatchEvent(new Event('change', { bubbles: true }));
        menu.hidden = true;
        trigger.setAttribute('aria-expanded', 'false');
        sync();
        syncPopupScrim();
      });
      menu.appendChild(btn);
    }
  };

  trigger.addEventListener('click', (e) => {
    e.stopPropagation();
    const wasHidden = menu.hidden;
    closeAllCustomMenus();
    colorPopover?.close();
    if (!wasHidden) {
      trigger.setAttribute('aria-expanded', 'false');
      return;
    }
    sync();
    menu.hidden = false;
    trigger.setAttribute('aria-expanded', 'true');
    syncPopupScrim();
    const rect = trigger.getBoundingClientRect();
    const menuRect = menu.getBoundingClientRect();
    const w = Math.max(rect.width, menuRect.width);
    // Anchor right edge to trigger right (or push leftward) so menu expands LEFT and stays visible
    const left = Math.max(12, rect.right - w);
    const spaceBelow = window.innerHeight - rect.bottom - 12;
    const top =
      spaceBelow >= menuRect.height || spaceBelow >= 140
        ? rect.bottom + 6
        : Math.max(12, rect.top - menuRect.height - 6);
    menu.style.minWidth = `${rect.width}px`;
    menu.style.left = `${left}px`;
    menu.style.top = `${top}px`;
  });

  wrap.appendChild(trigger);
  selectEl.parentNode.insertBefore(wrap, selectEl.nextSibling);
  customSelectUpdaters.set(selectEl, sync);
  sync();
}

function syncCustomSelect(selectEl) {
  customSelectUpdaters.get(selectEl)?.();
}

async function init() {
  const loaded = await loadPersistedState();
  state.settings = loaded.settings;

  selectionScrim = document.createElement('div');
  selectionScrim.className = 'selection-scrim';
  selectionScrim.setAttribute('aria-hidden', 'true');
  selectionScrim.addEventListener('pointerdown', (e) => {
    e.stopPropagation();
    colorPopover?.close();
    closeAllCustomMenus();
    closeQuoteSheet();
  });
  document.body.appendChild(selectionScrim);

  colorPopover = new ColorPopover({ onToggle: syncPopupScrim });

  upgradeSelect(els.optWeatherUnit);
  upgradeSelect(els.optFont);
  upgradeSelect(els.optBmFolderId, { fullWidth: true });
  upgradeSelect(els.optClickAction, { fullWidth: true });

  engine = new GraphEngine(els.canvas, {
    onHover: handleHover,
    onHoverMove: positionHoverTip,
    onNodeClick: handleNodeClick,
    onNodeDoubleClick: handleNodeDoubleClick,
    onNodeMiddleClick: (node) => node.url && navigateToUrl(node.url, true),
    onCanvasClick: () => {
      hideContextMenu();
      setRailOpen(false);
    },
    onContextMenu: handleContextMenu,
  });

  applyTheme();
  syncControlsToUI();
  setupAccordions();
  bindEvents();
  startClock();
  initQuotes();
  initWeather();

  engine.setSettings(state.settings);
  await reloadBookmarks({ fit: true, animateEntrance: true });

  onBookmarksChanged(() => {
    reloadBookmarks({ preservePositions: true });
  });
}

/* Color & Theme Helpers */
function parseHex(hex) {
  const clean = String(hex || '').trim().replace(/^#/, '');
  if (!/^[0-9a-f]{6}$/i.test(clean)) return null;
  return {
    r: parseInt(clean.slice(0, 2), 16),
    g: parseInt(clean.slice(2, 4), 16),
    b: parseInt(clean.slice(4, 6), 16),
  };
}

function isLightColor(hex) {
  const rgb = parseHex(hex);
  if (!rgb) return false;
  const lum = (0.2126 * rgb.r + 0.7152 * rgb.g + 0.0722 * rgb.b) / 255;
  return lum > 0.52;
}

const FONT_PRESETS = {
  redhat: {
    display: '"Red Hat Display", sans-serif',
    body: '"Red Hat Text", sans-serif',
  },
  serif: {
    display: '"STIX Two Text", Georgia, serif',
    body: '"STIX Two Text", Georgia, serif',
  },
  mono: {
    display: '"Source Code Pro", ui-monospace, monospace',
    body: '"Source Code Pro", ui-monospace, monospace',
  },
  system: {
    display: 'system-ui, -apple-system, sans-serif',
    body: 'system-ui, -apple-system, sans-serif',
  },
};

function applyTheme() {
  const root = document.documentElement;
  const s = state.settings;
  const effectiveTheme = s.customBg ? (isLightColor(s.customBg) ? 'bone' : 'obsidian') : s.theme;

  root.setAttribute('data-theme', effectiveTheme);
  root.setAttribute('data-achromatic', String(Boolean(s.achromatic)));

  const fontPreset = FONT_PRESETS[s.fontFamily] || FONT_PRESETS.redhat;
  root.style.setProperty('--font-display', fontPreset.display);
  root.style.setProperty('--font-body', fontPreset.body);

  // Custom Background override
  if (s.customBg && parseHex(s.customBg)) {
    const rgb = parseHex(s.customBg);
    root.style.setProperty('--bg-canvas', s.customBg);
    root.style.setProperty('--graph-bg', s.customBg);
    root.style.setProperty('--graph-label-bg', `rgba(${rgb.r}, ${rgb.g}, ${rgb.b}, 0.84)`);
  } else {
    root.style.removeProperty('--bg-canvas');
    root.style.removeProperty('--graph-bg');
    root.style.removeProperty('--graph-label-bg');
  }

  // Custom Accent Color override (folder color stays linked via --graph-folder: var(--graph-accent))
  if (!s.achromatic && s.customAccent && parseHex(s.customAccent)) {
    root.style.setProperty('--accent', s.customAccent);
    root.style.setProperty('--graph-accent', s.customAccent);
    root.style.setProperty('--accent-subtle', `color-mix(in srgb, ${s.customAccent} 18%, transparent)`);
    root.style.setProperty('--accent-ink', isLightColor(s.customAccent) ? '#141412' : '#f5f4ef');
  } else {
    root.style.removeProperty('--accent');
    root.style.removeProperty('--graph-accent');
    root.style.removeProperty('--accent-subtle');
    root.style.removeProperty('--accent-ink');
  }

  // Sync color input previews, contrasting icon colors & swatch highlights
  const activeBg = s.customBg || (effectiveTheme === 'obsidian' ? '#141513' : '#f1efe8');
  const activeAccent = s.achromatic
    ? (effectiveTheme === 'obsidian' ? '#f2f2f2' : '#181818')
    : (s.customAccent || '#e39056');

  const syncPickerContrast = (btnEl, hex) => {
    btnEl.style.background = hex;
    btnEl.dataset.color = hex;
    btnEl.style.color = isLightColor(hex) ? '#141412' : '#f2f1ec';
  };

  syncPickerContrast(els.optBgColor, activeBg);
  syncPickerContrast(els.optAccentColor, activeAccent);

  document.querySelectorAll('[data-bg-preset]').forEach((btn) => {
    btn.setAttribute('data-active', String(btn.dataset.bgPreset.toLowerCase() === activeBg.toLowerCase()));
  });

  engine?.refreshTheme();
}

/* Live Clock & Date */
function renderClock() {
  const s = state.settings;
  if (!s) return;

  const showClock = s.showClock !== false;
  const showDate = s.showDate !== false;

  els.clockTime.hidden = !showClock;
  els.clockDate.hidden = !showDate;
  els.clockBlock.hidden = !showClock && !showDate;

  const now = new Date();
  if (showClock) {
    const use24 = Boolean(s.clock24h);
    const showSec = Boolean(s.clockSeconds);
    const showAmPm = Boolean(s.clockAmPm);

    let formatted = now.toLocaleTimeString([], {
      hour: '2-digit',
      minute: '2-digit',
      second: showSec ? '2-digit' : undefined,
      hour12: !use24,
    });

    if (!use24 && !showAmPm) {
      formatted = formatted.replace(/\s?(AM|PM|am|pm)\b/g, '').trim();
    }
    els.clockTime.textContent = formatted;
  }

  if (showDate) {
    els.clockDate.textContent = now.toLocaleDateString([], {
      weekday: 'long',
      month: 'long',
      day: 'numeric',
    });
  }
}

function startClock() {
  renderClock();
  setInterval(renderClock, 1000);
}

/* Weather (Open-Meteo) */
function renderWeather() {
  const s = state.settings;
  if (!s.showWeather || !s.weatherCache) {
    els.weatherChip.hidden = true;
    return;
  }
  const w = s.weatherCache;
  const unitSym = w.unit === 'f' ? '°F' : '°C';
  els.weatherIcon.innerHTML = getWeatherSvg(w.code);
  els.weatherTemp.textContent = `${w.temp}${unitSym}`;
  els.weatherChip.title = `${describeWeatherCode(w.code)} · ${w.city}`;
  els.weatherChip.hidden = false;
}

async function initWeather() {
  renderWeather();
  const s = state.settings;
  if (!s.showWeather) return;

  const cacheAge = s.weatherCache?.fetchedAt ? Date.now() - s.weatherCache.fetchedAt : Infinity;
  const unitMismatch = s.weatherCache && s.weatherCache.unit !== s.weatherUnit;
  if (cacheAge < 30 * 60 * 1000 && !unitMismatch) return;

  if (s.weatherCity) {
    await refreshWeatherByCity(s.weatherCity, true);
  } else if (s.weatherCache?.lat && s.weatherCache?.lon) {
    try {
      s.weatherCache = await fetchWeatherByCoords(
        s.weatherCache.lat,
        s.weatherCache.lon,
        s.weatherCache.city,
        s.weatherUnit
      );
      await persist();
      renderWeather();
    } catch {
      // Keep stale cache quietly
    }
  }
}

async function refreshWeatherByCity(city, silent = false) {
  const query = String(city || '').trim();
  if (!query) {
    setWeatherStatus('Enter a city name first');
    return;
  }
  if (!silent) setWeatherStatus('Fetching weather…');
  try {
    const data = await fetchWeatherForCity(query, state.settings.weatherUnit);
    state.settings.weatherCity = data.city;
    state.settings.showWeather = true;
    state.settings.weatherCache = data;
    els.optWeatherCity.value = data.city;
    els.optShowWeather.checked = true;
    await persist();
    renderWeather();
    setWeatherStatus(`Updated for ${data.city}`);
  } catch (err) {
    if (!silent) setWeatherStatus(err.message || 'Could not load weather');
  }
}

function setWeatherStatus(msg) {
  if (!msg) {
    els.weatherStatus.hidden = true;
    return;
  }
  els.weatherStatus.textContent = msg;
  els.weatherStatus.hidden = false;
}

/* Quotes */
function getActiveQuotes() {
  return Array.isArray(state.settings.customQuotes) ? state.settings.customQuotes : DEFAULT_QUOTES;
}

function initQuotes() {
  const quotes = getActiveQuotes();
  const daySeed = Math.floor(Date.now() / 86400000);
  state.quoteIndex = quotes.length ? daySeed % quotes.length : 0;
  renderQuote();
  renderQuotesManageList();
}

function renderQuote() {
  const quotes = getActiveQuotes();
  if (!quotes.length) {
    els.quoteText.textContent = 'No quotes configured.';
    els.quoteAuthor.textContent = '';
    return;
  }
  const idx = ((state.quoteIndex % quotes.length) + quotes.length) % quotes.length;
  const q = quotes[idx];
  els.quoteText.textContent = `“${q.text}”`;
  els.quoteAuthor.textContent = q.author ? `— ${q.author}` : '';
}

function renderQuotesManageList() {
  const quotes = getActiveQuotes();
  els.quotesManageList.innerHTML = '';
  quotes.forEach((q, idx) => {
    const row = document.createElement('div');
    row.className = 'quote-manage-item';

    const copy = document.createElement('div');
    copy.className = 'quote-manage-copy';
    const strong = document.createElement('strong');
    strong.textContent = q.text;
    copy.appendChild(strong);
    if (q.author) {
      const auth = document.createElement('span');
      auth.textContent = `— ${q.author}`;
      copy.appendChild(auth);
    }

    const del = document.createElement('button');
    del.type = 'button';
    del.className = 'icon-pill';
    del.textContent = '×';
    del.title = 'Remove quote';
    del.addEventListener('click', () => removeQuoteAt(idx));

    row.append(copy, del);
    els.quotesManageList.appendChild(row);
  });
}

async function addSingleQuote() {
  const text = els.quoteAddText.value.trim().replace(/^[“"]|[”"]$/g, '');
  const author = els.quoteAddAuthor.value.trim();
  if (!text) return;

  const list = [...getActiveQuotes(), { text, author }];
  state.settings.customQuotes = list;
  state.quoteIndex = list.length - 1;
  els.quoteAddText.value = '';
  els.quoteAddAuthor.value = '';
  await persist();
  renderQuote();
  renderQuotesManageList();
}

async function removeQuoteAt(index) {
  const list = [...getActiveQuotes()];
  list.splice(index, 1);
  state.settings.customQuotes = list;
  state.quoteIndex = Math.max(0, Math.min(state.quoteIndex, list.length - 1));
  await persist();
  renderQuote();
  renderQuotesManageList();
}

function cycleQuote() {
  state.quoteIndex += 1;
  renderQuote();
}

function openQuoteSheet() {
  const quotes = getActiveQuotes();
  els.fieldQuotes.value = quotes
    .map((q) => (q.author ? `${q.text} — ${q.author}` : q.text))
    .join('\n');
  els.quoteSheet.hidden = false;
  syncPopupScrim();
  els.fieldQuotes.focus();
}

function closeQuoteSheet() {
  els.quoteSheet.hidden = true;
  syncPopupScrim();
}

async function saveQuoteSheet(e) {
  e.preventDefault();
  const lines = els.fieldQuotes.value
    .split('\n')
    .map((line) => line.trim())
    .filter(Boolean);

  const parsed = lines.map((line) => {
    const split = line.split(/\s+[—–-]{1,2}\s+/);
    if (split.length > 1) {
      const author = split.pop().trim();
      return { text: split.join(' — ').replace(/^[“"]|[”"]$/g, ''), author };
    }
    return { text: line.replace(/^[“"]|[”"]$/g, ''), author: '' };
  });

  state.settings.customQuotes = parsed;
  state.quoteIndex = 0;
  closeQuoteSheet();
  await persist();
  renderQuote();
  renderQuotesManageList();
}

/* Sync UI */
function syncControlsToUI() {
  const s = state.settings;

  els.quoteDock.hidden = s.showQuotes === false;

  els.optShowClock.checked = s.showClock !== false;
  els.optClock24h.checked = Boolean(s.clock24h);
  els.optClockSeconds.checked = Boolean(s.clockSeconds);
  els.optClockAmPm.checked = s.clockAmPm !== false;
  els.optShowDate.checked = s.showDate !== false;
  els.optShowWeather.checked = Boolean(s.showWeather);
  els.optWeatherCity.value = s.weatherCity || '';
  els.optWeatherUnit.value = s.weatherUnit || 'c';
  syncCustomSelect(els.optWeatherUnit);

  els.optFont.value = s.fontFamily || 'redhat';
  syncCustomSelect(els.optFont);
  els.optFolderColorEnabled.checked = Boolean(s.folderColorEnabled);
  els.optAchromatic.checked = Boolean(s.achromatic);
  els.optArrows.checked = Boolean(s.arrows);
  els.optTextFade.value = String(s.textFade);
  els.valTextFade.textContent = Number(s.textFade).toFixed(2);
  els.optNodeSize.value = String(s.nodeSize);
  els.valNodeSize.textContent = Number(s.nodeSize).toFixed(2);
  els.optLinkThick.value = String(s.linkThickness);
  els.valLinkThick.textContent = Number(s.linkThickness).toFixed(2);

  els.optShowQuotes.checked = s.showQuotes !== false;

  els.optOrphans.checked = Boolean(s.showOrphans);
  els.optLinkDomain.checked = s.linkByDomain;
  els.optBmFolders.checked = s.bookmarksShowFolders;
  els.optBmMax.value = String(s.bookmarksMaxNodes);
  els.valBmMax.textContent = String(s.bookmarksMaxNodes);
  els.optClickAction.value = s.clickAction;
  syncCustomSelect(els.optClickAction);

  els.optCenterForce.value = String(s.centerForce);
  els.valCenterForce.textContent = Number(s.centerForce).toFixed(2);
  els.optRepelForce.value = String(s.repelForce);
  els.valRepelForce.textContent = Number(s.repelForce).toFixed(2);
  els.optLinkForce.value = String(s.linkForce);
  els.valLinkForce.textContent = Number(s.linkForce).toFixed(2);
  els.optLinkDist.value = String(s.linkDistance);
  els.valLinkDist.textContent = String(s.linkDistance);
}

async function persist() {
  await savePersistedState({ settings: state.settings });
}

async function reloadBookmarks({ fit = false, preservePositions = true, animateEntrance = false } = {}) {
  state.bookmarksData = await loadBookmarksAsGraph(state.settings);
  populateFolderSelect();

  if (state.bookmarksData.nodes.length === 0) {
    els.emptyTitle.textContent = 'No Bookmarks Found';
    els.emptyDesc.textContent = 'No bookmarks exist in the selected folder scope.';
    els.emptyState.hidden = false;
  } else {
    els.emptyState.hidden = true;
  }

  state.rendered = buildRenderableGraph(
    state.bookmarksData.nodes,
    state.bookmarksData.edges,
    state.settings
  );
  engine.setData(state.rendered.nodes, state.rendered.edges, {
    preservePositions,
    fit,
    animateEntrance,
  });
  refreshInspector();
}

function populateFolderSelect() {
  const select = els.optBmFolderId;
  const current = state.settings.bookmarksFolderId || 'all';
  select.innerHTML = '<option value="all">All Bookmarks</option>';
  for (const folder of state.bookmarksData.folders) {
    const opt = document.createElement('option');
    opt.value = folder.id;
    const indent = folder.depth > 1 ? '· '.repeat(Math.min(4, folder.depth - 1)) : '';
    opt.textContent = `${indent}${folder.title}`;
    select.appendChild(opt);
  }
  select.value = [...select.options].some((o) => o.value === current) ? current : 'all';
  syncCustomSelect(select);
}

/* Hover Tooltip */
function handleHover(node, event) {
  if (!node) {
    els.hoverTip.hidden = true;
    return;
  }
  if (node.kind === 'folder') {
    els.hoverTip.textContent = node.title;
  } else {
    const domain = node.domain || 'Bookmark';
    const action = state.settings.clickAction === 'open' ? 'Click to open' : 'Click to inspect';
    els.hoverTip.textContent = `${domain} · ${action}`;
  }
  els.hoverTip.hidden = false;
  positionHoverTip(node, event);
}

function positionHoverTip(node, event) {
  if (!event || els.hoverTip.hidden) return;
  const pad = 14;
  const tipRect = els.hoverTip.getBoundingClientRect();
  let x = event.clientX + pad;
  let y = event.clientY + pad;
  if (x + tipRect.width > window.innerWidth - 12) x = event.clientX - tipRect.width - pad;
  if (y + tipRect.height > window.innerHeight - 12) y = event.clientY - tipRect.height - pad;
  els.hoverTip.style.left = `${x}px`;
  els.hoverTip.style.top = `${y}px`;
}

/* Node Selection & Inspector */
function handleNodeClick(node, event) {
  hideContextMenu();
  setRailOpen(false);
  if (node.kind === 'folder') {
    if (state.settings.clickAction === 'inspect') {
      selectNode(node.id);
    }
    return;
  }
  if (node.url && (event.ctrlKey || event.metaKey || event.shiftKey)) {
    navigateToUrl(node.url, true);
    return;
  }
  if (state.settings.clickAction === 'open' && node.url) {
    navigateToUrl(node.url, false);
    return;
  }
  selectNode(node.id);
}

function handleNodeDoubleClick(node) {
  if (node.url) {
    navigateToUrl(node.url, false);
  }
}

function selectNode(nodeId) {
  state.selectedId = nodeId;
  engine.setSelected(nodeId);
  refreshInspector();
}

function refreshInspector() {
  const node = state.selectedId ? engine.nodeById.get(state.selectedId) : null;
  if (!node) {
    els.inspector.hidden = true;
    return;
  }

  const neighbors = [...(engine.adjacency.get(node.id) || [])]
    .map((id) => engine.nodeById.get(id))
    .filter(Boolean);

  const kindLabel = node.kind === 'folder' ? 'Folder' : 'Bookmark';
  els.inspKicker.textContent = `${kindLabel} · ${neighbors.length} connections${node.pinned ? ' · Pinned' : ''}`;
  els.inspTitle.textContent = node.title;

  if (node.url) {
    els.inspUrl.textContent = node.url;
    els.inspUrl.href = sanitizeUrl(node.url);
    els.inspUrl.hidden = false;
  } else {
    els.inspUrl.hidden = true;
  }

  if (node.note) {
    els.inspNote.textContent = node.note;
    els.inspNote.hidden = false;
  } else {
    els.inspNote.hidden = true;
  }

  els.inspTags.innerHTML = '';
  if (node.tags && node.tags.length > 0) {
    for (const tag of node.tags) {
      const span = document.createElement('span');
      span.className = 'chip';
      span.textContent = `#${tag}`;
      els.inspTags.appendChild(span);
    }
    els.inspTags.hidden = false;
  } else {
    els.inspTags.hidden = true;
  }

  els.inspNeighbors.innerHTML = '';
  if (neighbors.length > 0) {
    for (const nb of neighbors.slice(0, 18)) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'chip chip--btn';
      btn.textContent = nb.title;
      btn.addEventListener('click', () => {
        selectNode(nb.id);
        engine.animateCameraTo(nb.x, nb.y, Math.max(engine.camZoom, 1.0));
      });
      els.inspNeighbors.appendChild(btn);
    }
    els.inspNeighborsWrap.hidden = false;
  } else {
    els.inspNeighborsWrap.hidden = true;
  }

  els.inspOpen.hidden = !node.url;
  els.inspLocal.hidden = node.kind === 'folder';
  els.inspLocal.textContent = engine.localFocusId === node.id ? 'Exit 1-Hop' : '1-Hop';
  els.inspPin.textContent = node.pinned ? 'Unpin' : 'Pin';
  els.inspector.hidden = false;
}

function toggleLocalFocus(nodeId) {
  if (engine.localFocusId === nodeId) {
    exitLocalFocus();
    return;
  }
  const node = engine.nodeById.get(nodeId);
  if (!node) return;
  engine.setLocalFocus(nodeId);
  els.localNoticeText.textContent = `Local Graph: ${node.title}`;
  els.localNotice.hidden = false;
  refreshInspector();
}

function exitLocalFocus() {
  engine.setLocalFocus(null);
  els.localNotice.hidden = true;
  refreshInspector();
}

function togglePinNode(nodeId) {
  const renderedNode = engine.nodeById.get(nodeId);
  if (!renderedNode) return;
  renderedNode.pinned = !renderedNode.pinned;
  refreshInspector();
  engine.requestRender();
}

/* Context Menu */
function handleContextMenu(node, _worldPos, event) {
  const menu = els.contextMenu;
  menu.innerHTML = '';

  const addItem = (label, onClick) => {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'context-item';
    btn.textContent = label;
    btn.addEventListener('click', () => {
      hideContextMenu();
      onClick();
    });
    menu.appendChild(btn);
  };

  const addSep = () => {
    const sep = document.createElement('div');
    sep.className = 'context-sep';
    menu.appendChild(sep);
  };

  if (node) {
    if (node.url) {
      addItem('Open Link', () => navigateToUrl(node.url, false));
      addItem('Open in New Tab', () => navigateToUrl(node.url, true));
      addSep();
    }
    addItem('Inspect Node', () => selectNode(node.id));
    if (node.kind !== 'folder') {
      addItem(engine.localFocusId === node.id ? 'Exit 1-Hop Local Graph' : 'Isolate 1-Hop Neighborhood', () =>
        toggleLocalFocus(node.id)
      );
    }
    addItem(node.pinned ? 'Unpin Position' : 'Pin Position', () => togglePinNode(node.id));
  } else {
    addItem('Fit Graph to View', () => engine.fitToView(true));
    addItem('Reheat Physics', () => engine.reheat(0.85));
  }

  menu.hidden = false;
  const rect = menu.getBoundingClientRect();
  const x = Math.min(event.clientX, window.innerWidth - rect.width - 8);
  const y = Math.min(event.clientY, window.innerHeight - rect.height - 8);
  menu.style.left = `${Math.max(8, x)}px`;
  menu.style.top = `${Math.max(8, y)}px`;
}

function hideContextMenu() {
  els.contextMenu.hidden = true;
}

function setRailOpen(open) {
  els.controlsRail.setAttribute('aria-hidden', String(!open));
  els.btnControls.setAttribute('aria-expanded', String(open));
  els.btnControls.classList.toggle('btn--active', open);
  document.body.classList.toggle('rail-open', open);
  if (!open) {
    colorPopover?.close();
    closeAllCustomMenus();
  }
}

/* Accordions */
function setupAccordions() {
  document.querySelectorAll('.accordion-trigger').forEach((trigger) => {
    trigger.addEventListener('click', () => {
      const section = trigger.closest('.accordion');
      const open = section.getAttribute('data-open') === 'true';
      section.setAttribute('data-open', String(!open));
      trigger.setAttribute('aria-expanded', String(!open));
    });
  });
}

/* Event Bindings */
function bindEvents() {
  els.btnExitLocal.addEventListener('click', exitLocalFocus);

  els.btnControls.addEventListener('click', (e) => {
    e.stopPropagation();
    const isHidden = els.controlsRail.getAttribute('aria-hidden') === 'true';
    setRailOpen(isHidden);
  });

  // Weather Controls
  els.btnWeatherSet.addEventListener('click', () => refreshWeatherByCity(els.optWeatherCity.value));
  els.optWeatherCity.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      refreshWeatherByCity(els.optWeatherCity.value);
    }
  });
  els.btnWeatherGeo.addEventListener('click', () => {
    if (!navigator.geolocation) {
      setWeatherStatus('Geolocation unavailable');
      return;
    }
    setWeatherStatus('Locating…');
    navigator.geolocation.getCurrentPosition(
      async (pos) => {
        try {
          const data = await fetchWeatherByCoords(
            pos.coords.latitude,
            pos.coords.longitude,
            'Local',
            state.settings.weatherUnit
          );
          state.settings.weatherCity = '';
          state.settings.showWeather = true;
          state.settings.weatherCache = data;
          els.optShowWeather.checked = true;
          await persist();
          renderWeather();
          setWeatherStatus('Updated from location');
        } catch (err) {
          setWeatherStatus(err.message || 'Weather fetch failed');
        }
      },
      () => setWeatherStatus('Location permission denied')
    );
  });

  els.optWeatherUnit.addEventListener('change', async () => {
    state.settings.weatherUnit = els.optWeatherUnit.value;
    await persist();
    if (state.settings.showWeather) {
      if (state.settings.weatherCity) {
        await refreshWeatherByCity(state.settings.weatherCity, false);
      } else if (state.settings.weatherCache?.lat && state.settings.weatherCache?.lon) {
        try {
          state.settings.weatherCache = await fetchWeatherByCoords(
            state.settings.weatherCache.lat,
            state.settings.weatherCache.lon,
            state.settings.weatherCache.city,
            state.settings.weatherUnit
          );
          await persist();
          renderWeather();
        } catch {
          // ignore
        }
      }
    }
  });

  // Appearance Pickers & Presets
  document.querySelectorAll('[data-bg-preset]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      state.settings.customBg = btn.dataset.bgPreset;
      applyTheme();
      await persist();
    });
  });

  els.optBgColor.addEventListener('click', (e) => {
    e.stopPropagation();
    closeAllCustomMenus();
    colorPopover.open(els.optBgColor, els.optBgColor.dataset.color || '#141513', {
      onInput: (hex) => {
        state.settings.customBg = hex;
        applyTheme();
      },
      onChange: () => persist(),
    });
  });
  els.btnResetBg.addEventListener('click', async () => {
    colorPopover.close();
    state.settings.customBg = '';
    applyTheme();
    await persist();
  });

  els.optFont.addEventListener('change', async () => {
    state.settings.fontFamily = els.optFont.value;
    applyTheme();
    await persist();
  });

  els.optFolderColorEnabled.addEventListener('change', async () => {
    state.settings.folderColorEnabled = els.optFolderColorEnabled.checked;
    engine.setSettings(state.settings);
    engine.requestRender();
    await persist();
  });

  els.optAccentColor.addEventListener('click', (e) => {
    e.stopPropagation();
    closeAllCustomMenus();
    colorPopover.open(els.optAccentColor, els.optAccentColor.dataset.color || '#e39056', {
      onInput: (hex) => {
        state.settings.customAccent = hex;
        state.settings.achromatic = false;
        els.optAchromatic.checked = false;
        applyTheme();
      },
      onChange: () => persist(),
    });
  });
  els.btnResetAccent.addEventListener('click', async () => {
    colorPopover.close();
    state.settings.customAccent = '';
    applyTheme();
    await persist();
  });

  // Quotes
  els.btnNextQuote.addEventListener('click', cycleQuote);
  els.btnEditQuotes.addEventListener('click', openQuoteSheet);
  els.btnCloseQuoteSheet.addEventListener('click', closeQuoteSheet);
  els.quoteSheet.addEventListener('submit', saveQuoteSheet);
  els.btnResetQuotes.addEventListener('click', async () => {
    state.settings.customQuotes = null;
    state.quoteIndex = 0;
    closeQuoteSheet();
    await persist();
    renderQuote();
    renderQuotesManageList();
  });

  els.btnQuoteAdd.addEventListener('click', addSingleQuote);
  els.quoteAddText.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      addSingleQuote();
    }
  });
  els.btnQuotesRestore.addEventListener('click', async () => {
    state.settings.customQuotes = null;
    state.quoteIndex = 0;
    await persist();
    renderQuote();
    renderQuotesManageList();
  });

  // Graph Filter inside Settings
  els.searchInput.addEventListener('input', () => {
    engine.setSearchQuery(els.searchInput.value.trim());
  });
  els.searchInput.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') {
      els.searchInput.value = '';
      engine.setSearchQuery('');
      els.searchInput.blur();
    }
  });

  // Inspector actions
  els.btnCloseInsp.addEventListener('click', () => selectNode(null));
  els.inspOpen.addEventListener('click', () => {
    const n = engine.nodeById.get(state.selectedId);
    if (n?.url) navigateToUrl(n.url, false);
  });
  els.inspLocal.addEventListener('click', () => state.selectedId && toggleLocalFocus(state.selectedId));
  els.inspPin.addEventListener('click', () => state.selectedId && togglePinNode(state.selectedId));

  // Settings Toggles & Sliders
  const bindToggle = (el, key, { rebuild = false, reloadSource = false, syncUi = false, onToggle } = {}) => {
    el.addEventListener('change', async () => {
      state.settings[key] = el.checked;
      await persist();
      if (syncUi) syncControlsToUI();
      if (onToggle) onToggle(el.checked);
      engine.setSettings(state.settings);
      if (reloadSource) {
        await reloadBookmarks({ fit: true, preservePositions: false });
      } else if (rebuild) {
        await reloadBookmarks({ preservePositions: true });
      }
    });
  };

  bindToggle(els.optShowClock, 'showClock', { onToggle: renderClock });
  bindToggle(els.optClock24h, 'clock24h', { onToggle: renderClock });
  bindToggle(els.optClockSeconds, 'clockSeconds', { onToggle: renderClock });
  bindToggle(els.optClockAmPm, 'clockAmPm', { onToggle: renderClock });
  bindToggle(els.optShowDate, 'showDate', { onToggle: renderClock });
  bindToggle(els.optShowWeather, 'showWeather', {
    onToggle: (on) => {
      renderWeather();
      if (on && state.settings.weatherCity && !state.settings.weatherCache) {
        refreshWeatherByCity(state.settings.weatherCity);
      }
    },
  });

  bindToggle(els.optShowQuotes, 'showQuotes', { syncUi: true });
  bindToggle(els.optOrphans, 'showOrphans');
  bindToggle(els.optLinkDomain, 'linkByDomain', { rebuild: true });
  bindToggle(els.optBmFolders, 'bookmarksShowFolders', { reloadSource: true });
  bindToggle(els.optArrows, 'arrows');

  els.optAchromatic.addEventListener('change', async () => {
    state.settings.achromatic = els.optAchromatic.checked;
    applyTheme();
    await persist();
  });

  els.optClickAction.addEventListener('change', async () => {
    state.settings.clickAction = els.optClickAction.value;
    await persist();
  });

  els.optBmFolderId.addEventListener('change', async () => {
    state.settings.bookmarksFolderId = els.optBmFolderId.value;
    await persist();
    await reloadBookmarks({ fit: true, preservePositions: false });
  });

  const bindSlider = (input, valEl, key, decimals = 2, { reloadSource = false } = {}) => {
    input.addEventListener('input', () => {
      const num = Number(input.value);
      state.settings[key] = num;
      valEl.textContent = decimals === 0 ? String(num) : num.toFixed(decimals);
      engine.setSettings(state.settings);
    });
    input.addEventListener('change', async () => {
      await persist();
      if (reloadSource) {
        await reloadBookmarks({ fit: true, preservePositions: false });
      }
    });
  };

  bindSlider(els.optBmMax, els.valBmMax, 'bookmarksMaxNodes', 0, { reloadSource: true });
  bindSlider(els.optTextFade, els.valTextFade, 'textFade', 2);
  bindSlider(els.optNodeSize, els.valNodeSize, 'nodeSize', 2);
  bindSlider(els.optLinkThick, els.valLinkThick, 'linkThickness', 2);
  bindSlider(els.optCenterForce, els.valCenterForce, 'centerForce', 2);
  bindSlider(els.optRepelForce, els.valRepelForce, 'repelForce', 2);
  bindSlider(els.optLinkForce, els.valLinkForce, 'linkForce', 2);
  bindSlider(els.optLinkDist, els.valLinkDist, 'linkDistance', 0);

  els.btnReheat.addEventListener('click', () => {
    engine.setFrozen(false);
    els.btnFreeze.textContent = 'Freeze';
    engine.reheat(0.95);
  });

  els.btnFreeze.addEventListener('click', () => {
    const next = !engine.frozen;
    engine.setFrozen(next);
    els.btnFreeze.textContent = next ? 'Unfreeze' : 'Freeze';
  });

  // Global Keyboard Shortcuts
  window.addEventListener('keydown', (e) => {
    const activeTag = document.activeElement?.tagName;
    const typing = activeTag === 'INPUT' || activeTag === 'TEXTAREA' || activeTag === 'SELECT';

    if (e.key === 'Escape') {
      hideContextMenu();
      closeAllCustomMenus();
      if (colorPopover?.isOpen()) colorPopover.close();
      else if (!els.quoteSheet.hidden) closeQuoteSheet();
      else if (els.controlsRail.getAttribute('aria-hidden') === 'false') setRailOpen(false);
      else if (engine.localFocusId) exitLocalFocus();
      else if (state.selectedId) selectNode(null);
      return;
    }

    if (typing) return;

    if (e.key === '/') {
      e.preventDefault();
      setRailOpen(true);
      els.searchInput.focus();
    } else if (e.key === 'f' || e.key === 'F') {
      e.preventDefault();
      engine.fitToView(true);
    } else if (e.code === 'Space') {
      e.preventDefault();
      engine.reheat(0.85);
    }
  });

  document.addEventListener('pointerdown', (e) => {
    if (!els.contextMenu.hidden && !els.contextMenu.contains(e.target)) {
      hideContextMenu();
    }
    if (colorPopover?.isOpen() && !colorPopover.el.contains(e.target) && !e.target.closest('.color-picker-wrap')) {
      colorPopover.close();
    }
    if (!e.target.closest('.cselect') && !e.target.closest('.cselect-menu')) {
      closeAllCustomMenus();
    }
    if (
      els.controlsRail.getAttribute('aria-hidden') === 'false' &&
      !els.controlsRail.contains(e.target) &&
      !els.btnControls.contains(e.target) &&
      !colorPopover?.el.contains(e.target) &&
      !e.target.closest('.cselect-menu')
    ) {
      setRailOpen(false);
    }
  });
}

init();
