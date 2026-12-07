/**
 * Bookmarks graph data store: converts browser bookmark trees into renderable graphs,
 * persists user settings (appearance, time/weather, quotes, physics), and provides a
 * fallback bookmark preview tree when opened outside an extension context.
 */

import { getBookmarksTree, hasBookmarksApi, sanitizeUrl, storageGet, storageSet } from './ext-api.js';

const STORAGE_KEY = 'sprout_bookmarks_state_v2';

export const DEFAULT_QUOTES = [
  { text: 'Simplicity is about subtracting the obvious and adding the meaningful.', author: 'John Maeda' },
  { text: 'Perfection is achieved, not when there is nothing more to add, but when there is nothing left to take away.', author: 'Antoine de Saint-Exupéry' },
  { text: 'Good design is as little design as possible.', author: 'Dieter Rams' },
  { text: 'The details are not the details. They make the design.', author: 'Charles Eames' },
  { text: 'Order is the shape upon which beauty depends.', author: 'Pearl S. Buck' },
  { text: 'We shape our tools and thereafter our tools shape us.', author: 'Marshall McLuhan' },
  { text: 'A wealth of information creates a poverty of attention.', author: 'Herbert A. Simon' },
  { text: 'Make everything as simple as possible, but not simpler.', author: 'Albert Einstein' },
];

export const DEFAULT_SETTINGS = {
  theme: 'obsidian',           // 'obsidian' | 'bone'
  fontFamily: 'redhat',        // 'redhat' | 'serif' | 'mono' | 'system'
  customBg: '',                // hex override e.g. '#0b0b0a'
  customAccent: '',            // hex override
  folderColorEnabled: false,   // false = normal node color (larger radius); true = accent color
  folderStyleV4: true,
  achromatic: false,
  clickAction: 'open',         // 'open' | 'inspect'
  clock24h: false,
  clockSeconds: false,
  clockAmPm: true,
  showClock: true,
  showDate: true,
  showWeather: false,
  weatherCity: '',
  weatherUnit: 'c',            // 'c' | 'f'
  weatherCache: null,
  showQuotes: true,
  customQuotes: null,          // null = DEFAULT_QUOTES; array = user-managed list
  showOrphans: false,
  orphansOffV6: true,
  linkByDomain: true,
  arrows: false,
  textFade: 0.9,
  nodeSize: 1.0,
  linkThickness: 0.5,
  linkThickV5: true,
  centerForce: 0.24,
  repelForce: 0.58,
  linkForce: 0.48,
  linkDistance: 120,
  bookmarksShowFolders: true,
  bookmarksFolderId: 'all',
  bookmarksMaxNodes: 350,
};

const PREVIEW_BOOKMARK_TREE = [
  {
    id: '0',
    title: '',
    children: [
      {
        id: '1',
        title: 'Bookmarks Bar',
        children: [
          {
            id: '10',
            title: 'Engineering',
            children: [
              { id: '101', title: 'GitHub', url: 'https://github.com' },
              { id: '102', title: 'MDN Web Docs', url: 'https://developer.mozilla.org' },
              { id: '103', title: 'DevDocs', url: 'https://devdocs.io' },
              { id: '104', title: 'Can I Use', url: 'https://caniuse.com' },
              { id: '105', title: 'Regex101', url: 'https://regex101.com' },
            ],
          },
          {
            id: '20',
            title: 'Reading',
            children: [
              { id: '201', title: 'Hacker News', url: 'https://news.ycombinator.com' },
              { id: '202', title: 'Lobste.rs', url: 'https://lobste.rs' },
              { id: '203', title: 'arXiv CS', url: 'https://arxiv.org/list/cs/recent' },
              { id: '204', title: 'Wikipedia', url: 'https://en.wikipedia.org' },
              { id: '205', title: 'Internet Archive', url: 'https://archive.org' },
            ],
          },
          {
            id: '30',
            title: 'Design',
            children: [
              { id: '301', title: 'OKLCH Picker', url: 'https://oklch.com' },
              { id: '302', title: 'Excalidraw', url: 'https://excalidraw.com' },
              { id: '303', title: 'SVGOMG', url: 'https://jakearchibald.github.io/svgomg/' },
            ],
          },
          { id: '401', title: 'Calendar', url: 'https://calendar.google.com' },
          { id: '402', title: 'Fastmail', url: 'https://app.fastmail.com' },
        ],
      },
    ],
  },
];

export function extractDomain(url) {
  const clean = sanitizeUrl(url);
  if (!clean) return '';
  try {
    const parsed = new URL(clean);
    return parsed.hostname.replace(/^www\./, '');
  } catch {
    return '';
  }
}

export async function loadPersistedState() {
  const data = await storageGet([STORAGE_KEY]);
  const saved = data?.[STORAGE_KEY];
  if (!saved || typeof saved !== 'object') {
    return { settings: { ...DEFAULT_SETTINGS } };
  }
  const merged = { ...DEFAULT_SETTINGS, ...(saved.settings || {}) };
  if (!saved.settings?.folderStyleV4) {
    merged.folderColorEnabled = false;
    merged.folderStyleV4 = true;
  }
  if (!saved.settings?.linkThickV5) {
    merged.linkThickness = 0.5;
    merged.linkThickV5 = true;
  }
  if (!saved.settings?.orphansOffV6) {
    merged.showOrphans = false;
    merged.orphansOffV6 = true;
  }
  return { settings: merged };
}

export async function savePersistedState({ settings }) {
  await storageSet({
    [STORAGE_KEY]: { settings },
  });
}

/**
 * Derive implicit shared-domain edges on top of folder hierarchy edges.
 */
export function buildRenderableGraph(baseNodes, baseEdges, settings) {
  const nodeMap = new Map();
  const nodes = baseNodes.map((n, index) => {
    const angle = (index / Math.max(1, baseNodes.length)) * Math.PI * 2;
    const clone = {
      ...n,
      tags: Array.isArray(n.tags) ? [...n.tags] : [],
      domain: n.domain ?? extractDomain(n.url),
      kind: n.kind || (n.url ? 'link' : 'folder'),
      x: Number.isFinite(n.x) ? n.x : Math.cos(angle) * (130 + (index % 5) * 40),
      y: Number.isFinite(n.y) ? n.y : Math.sin(angle) * (130 + (index % 5) * 40),
      vx: 0,
      vy: 0,
    };
    nodeMap.set(clone.id, clone);
    return clone;
  });

  const edgeKeys = new Set();
  const edges = [];

  const addEdge = (srcId, tgtId, kind, id) => {
    if (srcId === tgtId || !nodeMap.has(srcId) || !nodeMap.has(tgtId)) return;
    const pairKey = srcId < tgtId ? `${srcId}::${tgtId}` : `${tgtId}::${srcId}`;
    if (edgeKeys.has(pairKey)) return;
    edgeKeys.add(pairKey);
    edges.push({
      id: id || `edge-${pairKey}-${kind}`,
      source: srcId,
      target: tgtId,
      kind,
    });
  };

  for (const e of baseEdges) {
    const srcId = typeof e.source === 'object' ? e.source.id : e.source;
    const tgtId = typeof e.target === 'object' ? e.target.id : e.target;
    addEdge(srcId, tgtId, e.kind || 'folder', e.id);
  }

  if (settings.linkByDomain) {
    const domainBuckets = new Map();
    for (const node of nodes) {
      if (!node.domain || node.kind === 'folder') continue;
      if (!domainBuckets.has(node.domain)) domainBuckets.set(node.domain, []);
      domainBuckets.get(node.domain).push(node.id);
    }
    for (const [, ids] of domainBuckets) {
      if (ids.length < 2) continue;
      for (let i = 1; i < ids.length; i++) {
        addEdge(ids[0], ids[i], 'domain');
      }
    }
  }

  const degrees = new Map();
  for (const e of edges) {
    degrees.set(e.source, (degrees.get(e.source) || 0) + 1);
    degrees.set(e.target, (degrees.get(e.target) || 0) + 1);
  }
  for (const n of nodes) {
    n.degree = degrees.get(n.id) || 0;
  }

  return { nodes, edges };
}

/**
 * Convert Browser Bookmarks tree (or preview tree outside extension) into folders + graph.
 */
export async function loadBookmarksAsGraph(settings) {
  const nativeAvailable = hasBookmarksApi();
  const tree = nativeAvailable ? await getBookmarksTree() : PREVIEW_BOOKMARK_TREE;

  if (!Array.isArray(tree) || tree.length === 0) {
    return { available: nativeAvailable, isPreview: !nativeAvailable, folders: [], nodes: [], edges: [] };
  }

  const folders = [];
  const folderLookup = new Map();

  function indexFolders(node, depth = 0) {
    if (!node || node.url) return;
    const title = node.title?.trim() || (depth === 0 ? 'Root' : 'Untitled Folder');
    if (depth > 0) {
      folders.push({ id: String(node.id), title, depth });
    }
    folderLookup.set(String(node.id), node);
    if (Array.isArray(node.children)) {
      for (const child of node.children) {
        indexFolders(child, depth + 1);
      }
    }
  }
  for (const root of tree) indexFolders(root, 0);

  const scopeRoot =
    settings.bookmarksFolderId && settings.bookmarksFolderId !== 'all'
      ? folderLookup.get(String(settings.bookmarksFolderId)) || tree[0]
      : tree[0];

  const nodes = [];
  const edges = [];
  const maxNodes = Math.max(25, Number(settings.bookmarksMaxNodes) || 350);
  const queue = [{ item: scopeRoot, parentFolderId: null, folderName: scopeRoot?.title || 'Bookmarks' }];
  let truncated = false;

  while (queue.length > 0) {
    if (nodes.length >= maxNodes) {
      truncated = true;
      break;
    }
    const { item, parentFolderId, folderName } = queue.shift();
    if (!item) continue;

    if (item.url) {
      const nodeId = `bm-${item.id}`;
      nodes.push({
        id: nodeId,
        title: item.title?.trim() || extractDomain(item.url) || item.url,
        url: item.url,
        group: folderName || 'bookmarks',
        tags: folderName ? [folderName.toLowerCase().replace(/\s+/g, '-')] : [],
        note: `In ${folderName}`,
        kind: 'link',
        pinned: false,
      });
      if (parentFolderId && settings.bookmarksShowFolders) {
        edges.push({
          id: `bme-${parentFolderId}-${nodeId}`,
          source: parentFolderId,
          target: nodeId,
          kind: 'folder',
        });
      }
    } else if (Array.isArray(item.children)) {
      const isVirtualRoot = item.id === '0' || item.id === 'root________' || !item.title;
      let currentFolderNodeId = parentFolderId;
      const nextFolderName = item.title?.trim() || folderName;

      if (!isVirtualRoot && settings.bookmarksShowFolders) {
        currentFolderNodeId = `bmf-${item.id}`;
        nodes.push({
          id: currentFolderNodeId,
          title: item.title.trim(),
          url: '',
          group: 'folder',
          tags: [],
          note: `Folder (${item.children.length} items)`,
          kind: 'folder',
          pinned: false,
        });
        if (parentFolderId) {
          edges.push({
            id: `bme-${parentFolderId}-${currentFolderNodeId}`,
            source: parentFolderId,
            target: currentFolderNodeId,
            kind: 'folder',
          });
        }
      }

      for (const child of item.children) {
        queue.push({
          item: child,
          parentFolderId: currentFolderNodeId,
          folderName: nextFolderName,
        });
      }
    }
  }

  return {
    available: nativeAvailable,
    isPreview: !nativeAvailable,
    folders,
    nodes,
    edges,
    truncated,
  };
}
