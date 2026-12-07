/**
 * Obsidian-inspired force-directed physics simulation and HiDPI Canvas 2D renderer.
 * Supports pan/zoom, node dragging, hover neighbor isolation, local 1-hop focus,
 * connect-mode tether, directional arrows, and theme-aware OKLCH monochrome tokens.
 */

/** Mix a CSS hex or rgb() color toward white by `amount` (0..1) for subtle 1px borders. */
function lightenColor(color, amount) {
  const str = String(color || '').trim();
  let r, g, b;
  const hex = str.match(/^#([0-9a-f]{3}|[0-9a-f]{6})$/i);
  if (hex) {
    const h = hex[1].length === 3
      ? hex[1].split('').map((c) => c + c).join('')
      : hex[1];
    r = parseInt(h.slice(0, 2), 16);
    g = parseInt(h.slice(2, 4), 16);
    b = parseInt(h.slice(4, 6), 16);
  } else {
    const rgb = str.match(/^rgba?\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)/i);
    if (!rgb) return str;
    r = Number(rgb[1]);
    g = Number(rgb[2]);
    b = Number(rgb[3]);
  }
  const mix = (c) => Math.min(255, Math.round(c + (255 - c) * amount));
  return `rgb(${mix(r)}, ${mix(g)}, ${mix(b)})`;
}

export class GraphEngine {
  constructor(canvas, callbacks = {}) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d', { alpha: false });
    this.callbacks = callbacks;

    this.nodes = [];
    this.edges = [];
    this.nodeById = new Map();
    this.adjacency = new Map();

    this.settings = {};
    this.searchQuery = '';
    this.localFocusId = null;
    this.frozen = false;

    // Camera in world coordinates
    this.camX = 0;
    this.camY = 0;
    this.camZoom = 1.55;
    this.targetCam = null;

    // Physics state
    this.alpha = 1.0;
    this.alphaTarget = 0;
    this.alphaMin = 0.0018;
    this.alphaDecay = 0.01;

    // Interaction state
    this.hoveredId = null;
    this.selectedId = null;
    this.draggingId = null;
    this.panning = false;
    this.pointerMoved = false;
    this.pointerDownPos = { x: 0, y: 0 };
    this.lastPointerPos = { x: 0, y: 0 };
    this.pointerWorld = { x: 0, y: 0 };

    this.rafId = null;
    this.dpr = 1;
    this.width = 0;
    this.height = 0;
    this.palette = this.readPalette();

    this.reducedMotion = globalThis.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches ?? false;
    if (this.reducedMotion) {
      this.alphaDecay = 0.06;
    }

    this._bindEvents();
    this.resize();
  }

  readPalette() {
    const styles = getComputedStyle(document.documentElement);
    const get = (name, fallback) => styles.getPropertyValue(name).trim() || fallback;
    const accent = get('--graph-accent', '#828e6f');
    const folder = get('--graph-folder', '#828e6f');
    return {
      bg: get('--graph-bg', '#0b0b0a'),
      node: get('--graph-node', '#e5e3db'),
      nodeBorder: get('--graph-node-border', 'rgba(255, 255, 255, 0.42)'),
      folder,
      folderBorder: lightenColor(folder, 0.22),
      nodeMuted: get('--graph-node-muted', 'rgba(228, 226, 218, 0.16)'),
      nodeMutedBorder: get('--graph-node-muted-border', 'rgba(229, 227, 219, 0.14)'),
      edge: get('--graph-edge', 'rgba(228, 226, 218, 0.24)'),
      edgeImplicit: get('--graph-edge-implicit', 'rgba(228, 226, 218, 0.15)'),
      edgeActive: get('--graph-edge-active', '#e4e2da'),
      edgeMuted: get('--graph-edge-muted', 'rgba(228, 226, 218, 0.05)'),
      label: get('--graph-label', '#e4e2da'),
      labelMuted: get('--graph-label-muted', 'rgba(238, 236, 229, 0.36)'),
      labelBg: get('--graph-label-bg', 'rgba(23, 24, 22, 0.84)'),
      accent,
      accentBorder: lightenColor(accent, 0.22),
      pin: get('--graph-pin', '#a0a19a'),
      fontBody: get('--font-body', '"Red Hat Text", sans-serif'),
    };
  }

  refreshTheme() {
    this.palette = this.readPalette();
    this.requestRender();
  }

  setSettings(settings) {
    this.settings = { ...settings };
    this.recomputeVisibility();
    this.reheat(0.45);
  }

  setData(nodes, edges, { preservePositions = true, fit = false, animateEntrance = false } = {}) {
    const prevPos = new Map();
    if (preservePositions) {
      for (const n of this.nodes) {
        prevPos.set(n.id, { x: n.x, y: n.y, vx: n.vx, vy: n.vy, pinned: n.pinned });
      }
    }

    this.nodes = nodes.map((n, idx) => {
      const prev = prevPos.get(n.id);
      if (prev) {
        return {
          ...n,
          x: n.pinned && Number.isFinite(n.x) ? n.x : prev.x,
          y: n.pinned && Number.isFinite(n.y) ? n.y : prev.y,
          vx: prev.vx * 0.5,
          vy: prev.vy * 0.5,
        };
      }
      if (animateEntrance && !this.reducedMotion && !n.pinned) {
        const angle = (idx / Math.max(1, nodes.length)) * Math.PI * 2;
        const baseX = Number.isFinite(n.x) ? n.x : Math.cos(angle) * 165;
        const baseY = Number.isFinite(n.y) ? n.y : Math.sin(angle) * 165;
        // Start slightly contracted and swirled toward center so reload blooms smoothly outward
        const swirl = 0.45;
        const cosS = Math.cos(swirl);
        const sinS = Math.sin(swirl);
        const sx = (baseX * cosS - baseY * sinS) * 0.42;
        const sy = (baseX * sinS + baseY * cosS) * 0.42;
        return {
          ...n,
          x: sx,
          y: sy,
          vx: (baseX - sx) * 0.11,
          vy: (baseY - sy) * 0.11,
          hoverScale: 0,
          labelAlpha: 0,
        };
      }
      return { ...n, hoverScale: 0, labelAlpha: 0 };
    });

    this.nodeById = new Map(this.nodes.map((n) => [n.id, n]));
    this.edges = edges
      .map((e) => ({
        ...e,
        sourceNode: this.nodeById.get(typeof e.source === 'object' ? e.source.id : e.source),
        targetNode: this.nodeById.get(typeof e.target === 'object' ? e.target.id : e.target),
      }))
      .filter((e) => e.sourceNode && e.targetNode);

    this.adjacency = new Map();
    for (const n of this.nodes) this.adjacency.set(n.id, new Set());
    for (const e of this.edges) {
      this.adjacency.get(e.sourceNode.id).add(e.targetNode.id);
      this.adjacency.get(e.targetNode.id).add(e.sourceNode.id);
    }

    if (this.selectedId && !this.nodeById.has(this.selectedId)) this.selectedId = null;
    if (this.hoveredId && !this.nodeById.has(this.hoveredId)) this.hoveredId = null;
    if (this.localFocusId && !this.nodeById.has(this.localFocusId)) this.localFocusId = null;

    this.recomputeVisibility();
    this.reheat(1.0);
    if (fit) {
      if (animateEntrance && !this.reducedMotion) {
        this.camX = 0;
        this.camY = 0;
        this.camZoom = 1.55;
        this.targetCam = null;
        this.wake();
      } else {
        for (let i = 0; i < 95; i++) this.stepPhysics();
        this.fitToView(false);
      }
    }
  }

  setSearchQuery(query) {
    this.searchQuery = (query || '').trim().toLowerCase();
    this.recomputeVisibility();
    this.wake();
  }

  setLocalFocus(nodeId) {
    this.localFocusId = nodeId || null;
    this.recomputeVisibility();
    if (nodeId && this.nodeById.has(nodeId)) {
      const node = this.nodeById.get(nodeId);
      this.animateCameraTo(node.x, node.y, Math.max(this.camZoom, 1.1));
    }
    this.wake();
  }

  setSelected(nodeId) {
    this.selectedId = nodeId || null;
    this.wake();
  }

  setFrozen(frozen) {
    this.frozen = Boolean(frozen);
    if (!this.frozen) {
      this.reheat(0.4);
    }
  }

  reheat(amount = 0.7) {
    this.alpha = Math.max(this.alpha, amount);
    this.wake();
  }

  recomputeVisibility() {
    const q = this.searchQuery;
    const showOrphans = Boolean(this.settings.showOrphans);
    const localSet = this.localFocusId ? new Set([this.localFocusId, ...(this.adjacency.get(this.localFocusId) || [])]) : null;

    for (const n of this.nodes) {
      const matchesQuery =
        !q ||
        n.title.toLowerCase().includes(q) ||
        (n.domain && n.domain.toLowerCase().includes(q)) ||
        (n.group && n.group.toLowerCase().includes(q)) ||
        (n.note && n.note.toLowerCase().includes(q)) ||
        n.tags.some((t) => t.toLowerCase().includes(q));

      n.matchesQuery = matchesQuery;
      const hiddenByOrphan = !showOrphans && n.degree === 0 && !q && n.id !== this.selectedId;
      const hiddenByLocal = localSet ? !localSet.has(n.id) : false;
      n.visible = !hiddenByOrphan && !hiddenByLocal;
    }
  }

  getSearchMatches() {
    if (!this.searchQuery) return [];
    return this.nodes
      .filter((n) => n.visible && n.matchesQuery)
      .sort((a, b) => {
        const aStarts = a.title.toLowerCase().startsWith(this.searchQuery) ? 1 : 0;
        const bStarts = b.title.toLowerCase().startsWith(this.searchQuery) ? 1 : 0;
        if (aStarts !== bStarts) return bStarts - aStarts;
        return b.degree - a.degree;
      });
  }

  getNodeRadius(node) {
    const scale = this.settings.nodeSize ?? 1.0;
    const isFolder = node.kind === 'folder' || node.kind === 'hub';
    const base = isFolder ? 8.4 : 4.2;
    const degBoost = isFolder
      ? Math.min(8.0, Math.sqrt(node.degree || 0) * 1.7)
      : Math.min(5.0, Math.sqrt(node.degree || 0) * 1.2);
    return (base + degBoost) * scale;
  }

  resize() {
    const rect = this.canvas.getBoundingClientRect();
    this.dpr = Math.min(window.devicePixelRatio || 1, 2.5);
    const nextW = Math.max(1, rect.width);
    const nextH = Math.max(1, rect.height);
    const targetPxW = Math.round(nextW * this.dpr);
    const targetPxH = Math.round(nextH * this.dpr);

    if (
      targetPxW === this.canvas.width &&
      targetPxH === this.canvas.height &&
      this.width === nextW &&
      this.height === nextH
    ) {
      return;
    }

    this.width = nextW;
    this.height = nextH;
    this.canvas.width = targetPxW;
    this.canvas.height = targetPxH;
    // Render synchronously so resizing canvas buffer never flashes black mid-transition
    this.render();
  }

  screenToWorld(sx, sy) {
    return {
      x: (sx - this.width / 2) / this.camZoom + this.camX,
      y: (sy - this.height / 2) / this.camZoom + this.camY,
    };
  }

  worldToScreen(wx, wy) {
    return {
      x: (wx - this.camX) * this.camZoom + this.width / 2,
      y: (wy - this.camY) * this.camZoom + this.height / 2,
    };
  }

  findNodeAtScreen(sx, sy) {
    const w = this.screenToWorld(sx, sy);
    const padWorld = 8 / this.camZoom;
    let best = null;
    let bestDist = Infinity;
    for (let i = this.nodes.length - 1; i >= 0; i--) {
      const n = this.nodes[i];
      if (!n.visible) continue;
      const r = this.getNodeRadius(n) + padWorld;
      const dx = w.x - n.x;
      const dy = w.y - n.y;
      const d2 = dx * dx + dy * dy;
      if (d2 <= r * r && d2 < bestDist) {
        best = n;
        bestDist = d2;
      }
    }
    return best;
  }

  animateCameraTo(x, y, zoom) {
    if (this.reducedMotion) {
      this.camX = x;
      this.camY = y;
      this.camZoom = zoom;
      this.targetCam = null;
      this.requestRender();
      return;
    }
    this.targetCam = { x, y, zoom };
    this.wake();
  }

  fitToView(animate = true) {
    const visible = this.nodes.filter((n) => n.visible);
    if (visible.length === 0) {
      if (animate) this.animateCameraTo(0, 0, 1);
      else {
        this.camX = 0;
        this.camY = 0;
        this.camZoom = 1;
        this.requestRender();
      }
      return;
    }

    let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
    for (const n of visible) {
      const r = this.getNodeRadius(n) + 28;
      if (n.x - r < minX) minX = n.x - r;
      if (n.x + r > maxX) maxX = n.x + r;
      if (n.y - r < minY) minY = n.y - r;
      if (n.y + r > maxY) maxY = n.y + r;
    }

    const spanX = Math.max(120, maxX - minX);
    const spanY = Math.max(120, maxY - minY);
    const padW = this.width * 0.86;
    const padH = this.height * 0.84;
    const zoom = Math.max(0.22, Math.min(2.2, Math.min(padW / spanX, padH / spanY)));
    const cx = (minX + maxX) / 2;
    const cy = (minY + maxY) / 2;

    if (animate) {
      this.animateCameraTo(cx, cy, zoom);
    } else {
      this.camX = cx;
      this.camY = cy;
      this.camZoom = zoom;
      this.targetCam = null;
      this.requestRender();
    }
  }

  stepPhysics() {
    if (this.frozen && this.alphaTarget === 0) return;

    const a = this.alpha;
    if (a <= this.alphaMin && this.alphaTarget === 0) return;

    const visibleNodes = this.nodes.filter((n) => n.visible);
    const nCount = visibleNodes.length;
    if (nCount === 0) return;

    const centerStrength = (this.settings.centerForce ?? 0.24) * 0.032 * a;
    const repelStrength = (this.settings.repelForce ?? 0.58) * 3400 * a;
    const linkStrength = (this.settings.linkForce ?? 0.48) * 0.12 * a;
    const linkDist = this.settings.linkDistance ?? 120;
    const maxRepelDist2 = nCount > 240 ? 380 * 380 : 950 * 950;

    // 1. Center force (stronger vertical pull than horizontal so graph breathes across widescreen)
    const centerX = centerStrength * 0.42;
    const centerY = centerStrength * 1.35;
    for (let i = 0; i < nCount; i++) {
      const n = visibleNodes[i];
      if (n.pinned || n.id === this.draggingId) continue;
      n.vx -= n.x * centerX;
      n.vy -= n.y * centerY;
    }

    // 2. Pairwise repulsion + soft collision
    for (let i = 0; i < nCount; i++) {
      const aNode = visibleNodes[i];
      const rA = this.getNodeRadius(aNode);
      for (let j = i + 1; j < nCount; j++) {
        const bNode = visibleNodes[j];
        let dx = bNode.x - aNode.x;
        let dy = bNode.y - aNode.y;
        let d2 = dx * dx + dy * dy;
        if (d2 > maxRepelDist2) continue;

        if (d2 < 0.01) {
          dx = (Math.random() - 0.5) * 0.5;
          dy = (Math.random() - 0.5) * 0.5;
          d2 = dx * dx + dy * dy + 0.1;
        }

        const dist = Math.sqrt(d2);
        const force = Math.min(8, repelStrength / (d2 + 85));
        const fx = (dx / dist) * force;
        const fy = (dy / dist) * force;

        if (!aNode.pinned && aNode.id !== this.draggingId) {
          aNode.vx -= fx;
          aNode.vy -= fy;
        }
        if (!bNode.pinned && bNode.id !== this.draggingId) {
          bNode.vx += fx;
          bNode.vy += fy;
        }

        // Collision separation
        const minSep = rA + this.getNodeRadius(bNode) + 28;
        if (dist < minSep) {
          const push = ((minSep - dist) / dist) * 0.25;
          if (!aNode.pinned && aNode.id !== this.draggingId) {
            aNode.vx -= dx * push;
            aNode.vy -= dy * push;
          }
          if (!bNode.pinned && bNode.id !== this.draggingId) {
            bNode.vx += dx * push;
            bNode.vy += dy * push;
          }
        }
      }
    }

    // 3. Spring link forces
    for (let i = 0; i < this.edges.length; i++) {
      const e = this.edges[i];
      const s = e.sourceNode;
      const t = e.targetNode;
      if (!s.visible || !t.visible) continue;

      const dx = t.x - s.x;
      const dy = t.y - s.y;
      const dist = Math.sqrt(dx * dx + dy * dy) || 0.001;
      const targetLen = e.kind === 'folder' ? linkDist * 0.88 : linkDist;
      const degWeight = 1 / Math.sqrt(Math.max(1, Math.min(s.degree, t.degree)));
      const displacement = (dist - targetLen) / dist;
      const k = linkStrength * (0.45 + 0.55 * degWeight);
      const fx = dx * displacement * k;
      const fy = dy * displacement * k;

      if (!s.pinned && s.id !== this.draggingId) {
        s.vx += fx;
        s.vy += fy;
      }
      if (!t.pinned && t.id !== this.draggingId) {
        t.vx -= fx;
        t.vy -= fy;
      }
    }

    // 4. Integrate & damp velocities
    const damping = 0.62;
    const maxSpeed = 28;
    for (let i = 0; i < nCount; i++) {
      const n = visibleNodes[i];
      if (n.pinned || n.id === this.draggingId) {
        n.vx = 0;
        n.vy = 0;
        continue;
      }
      n.vx *= damping;
      n.vy *= damping;
      const speed = Math.hypot(n.vx, n.vy);
      if (speed > maxSpeed) {
        n.vx = (n.vx / speed) * maxSpeed;
        n.vy = (n.vy / speed) * maxSpeed;
      }
      n.x += n.vx;
      n.y += n.vy;
    }

    // Cool alpha smoothly
    this.alpha += (this.alphaTarget - this.alpha) * this.alphaDecay;
    if (this.alpha < this.alphaMin && this.alphaTarget === 0) {
      this.alpha = 0;
    }
  }

  wake() {
    if (this.rafId !== null) return;
    const tick = () => {
      this.rafId = null;
      let keepRunning = false;

      if (!this.frozen && (this.alpha > this.alphaMin || this.alphaTarget > 0)) {
        this.stepPhysics();
        keepRunning = this.alpha > this.alphaMin || this.alphaTarget > 0;
      }

      if (this.targetCam) {
        const ease = 0.095;
        this.camX += (this.targetCam.x - this.camX) * ease;
        this.camY += (this.targetCam.y - this.camY) * ease;
        this.camZoom += (this.targetCam.zoom - this.camZoom) * ease;
        if (
          Math.abs(this.targetCam.x - this.camX) < 0.25 &&
          Math.abs(this.targetCam.y - this.camY) < 0.25 &&
          Math.abs(this.targetCam.zoom - this.camZoom) < 0.002
        ) {
          this.camX = this.targetCam.x;
          this.camY = this.targetCam.y;
          this.camZoom = this.targetCam.zoom;
          this.targetCam = null;
        } else {
          keepRunning = true;
        }
      }

      // Smooth flowing hover scale & label opacity interpolation on graph nodes
      const focusId = this.hoveredId || this.selectedId;
      const focusNeighbors = focusId ? this.adjacency.get(focusId) : null;
      const hasSearch = Boolean(this.searchQuery);
      const textFade = this.settings.textFade ?? 0.9;

      for (let i = 0; i < this.nodes.length; i++) {
        const n = this.nodes[i];
        const isPrimary = n.id === this.hoveredId || n.id === this.selectedId;
        const isNeighbor = focusNeighbors?.has(n.id);
        const targetHover = isPrimary ? 1 : isNeighbor ? 0.45 : 0;

        const cur = n.hoverScale || 0;
        if (Math.abs(targetHover - cur) > 0.008) {
          n.hoverScale = cur + (targetHover - cur) * (this.reducedMotion ? 1 : 0.10);
          keepRunning = true;
        } else {
          n.hoverScale = targetHover;
        }

        const isMatch = hasSearch && n.matchesQuery;
        const importance = Math.min(1, (n.degree || 0) / 6);
        const thresholdScore = this.camZoom * textFade + importance * 0.45;
        let targetAlpha = 0;
        if (isPrimary || isMatch) {
          targetAlpha = 1;
        } else if (focusId) {
          targetAlpha = isNeighbor ? 1 : 0;
        } else if (thresholdScore > 0.45) {
          targetAlpha = Math.min(1, (thresholdScore - 0.45) / 0.30) * 0.46;
        }

        const curAlpha = n.labelAlpha ?? 0;
        if (Math.abs(targetAlpha - curAlpha) > 0.008) {
          n.labelAlpha = curAlpha + (targetAlpha - curAlpha) * (this.reducedMotion ? 1 : 0.08);
          keepRunning = true;
        } else {
          n.labelAlpha = targetAlpha;
        }
      }

      this.render();

      if (keepRunning) {
        this.rafId = requestAnimationFrame(tick);
      }
    };
    this.rafId = requestAnimationFrame(tick);
  }

  requestRender() {
    this.wake();
  }

  render() {
    const ctx = this.ctx;
    const pal = this.palette;
    const w = this.width;
    const h = this.height;

    ctx.save();
    ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);

    // 1. Background fill
    ctx.fillStyle = pal.bg;
    ctx.fillRect(0, 0, w, h);

    // Camera transform
    ctx.translate(w / 2, h / 2);
    ctx.scale(this.camZoom, this.camZoom);
    ctx.translate(-this.camX, -this.camY);

    const focusId = this.hoveredId || this.selectedId;
    const focusNeighbors = focusId ? this.adjacency.get(focusId) : null;
    const hasSearch = Boolean(this.searchQuery);

    const isNodeFocused = (n) => {
      if (focusId) {
        return n.id === focusId || focusNeighbors?.has(n.id);
      }
      if (hasSearch) {
        return n.matchesQuery;
      }
      return true;
    };

    const linkThick = this.settings.linkThickness ?? 1.0;
    const showArrows = Boolean(this.settings.arrows);

    // 3. Edges
    for (let i = 0; i < this.edges.length; i++) {
      const e = this.edges[i];
      const s = e.sourceNode;
      const t = e.targetNode;
      if (!s.visible || !t.visible) continue;

      const active = focusId
        ? s.id === focusId || t.id === focusId
        : hasSearch
          ? s.matchesQuery && t.matchesQuery
          : false;

      const dimmed = (focusId && !active) || (hasSearch && !active && !s.matchesQuery && !t.matchesQuery);

      ctx.beginPath();
      if (e.kind === 'tag' || e.kind === 'domain') {
        ctx.setLineDash([4 / this.camZoom, 4 / this.camZoom]);
      } else {
        ctx.setLineDash([]);
      }

      if (active) {
        ctx.strokeStyle = pal.accent;
        ctx.lineWidth = (1.6 * linkThick) / Math.max(0.65, Math.sqrt(this.camZoom));
      } else if (dimmed) {
        ctx.strokeStyle = pal.edgeMuted;
        ctx.lineWidth = (0.8 * linkThick) / Math.max(0.65, Math.sqrt(this.camZoom));
      } else {
        ctx.strokeStyle = e.kind === 'tag' || e.kind === 'domain' ? pal.edgeImplicit : pal.edge;
        ctx.lineWidth = (1.0 * linkThick) / Math.max(0.65, Math.sqrt(this.camZoom));
      }

      ctx.moveTo(s.x, s.y);
      ctx.lineTo(t.x, t.y);
      ctx.stroke();

      if (showArrows && !dimmed) {
        const dx = t.x - s.x;
        const dy = t.y - s.y;
        const dist = Math.hypot(dx, dy);
        const rT = this.getNodeRadius(t);
        if (dist > rT + 10) {
          const ux = dx / dist;
          const uy = dy / dist;
          const tipX = t.x - ux * (rT + 2.5);
          const tipY = t.y - uy * (rT + 2.5);
          const headLen = Math.min(9, 6.5 / Math.sqrt(this.camZoom));
          const angle = Math.atan2(uy, ux);
          ctx.setLineDash([]);
          ctx.beginPath();
          ctx.moveTo(tipX, tipY);
          ctx.lineTo(tipX - headLen * Math.cos(angle - 0.42), tipY - headLen * Math.sin(angle - 0.42));
          ctx.lineTo(tipX - headLen * Math.cos(angle + 0.42), tipY - headLen * Math.sin(angle + 0.42));
          ctx.closePath();
          ctx.fillStyle = active ? pal.accent : pal.edge;
          ctx.fill();
        }
      }
    }
    ctx.setLineDash([]);

    // 4. Nodes (solid circles; folders are larger and use normal node color unless custom folder color is enabled)
    const fillFolders = Boolean(this.settings.folderColorEnabled);
    for (let i = 0; i < this.nodes.length; i++) {
      const n = this.nodes[i];
      if (!n.visible) continue;

      const hoverBoost = (n.hoverScale || 0) * 2.4;
      const r = this.getNodeRadius(n) + hoverBoost;
      const focused = isNodeFocused(n);
      const isPrimary = n.id === this.hoveredId || n.id === this.selectedId;
      const isMatch = hasSearch && n.matchesQuery;
      const isHighlighted = isPrimary || isMatch;
      const isFolder = n.kind === 'folder';

      if (n.pinned && focused) {
        const pr = r + 3.5;
        ctx.strokeStyle = pal.pin;
        ctx.lineWidth = 1 / Math.sqrt(this.camZoom);
        ctx.strokeRect(n.x - pr, n.y - pr, pr * 2, pr * 2);
      }

      // Mask out edges behind the node circle so lines never bleed through translucent fills
      ctx.beginPath();
      ctx.arc(n.x, n.y, r, 0, Math.PI * 2);
      ctx.fillStyle = pal.bg;
      ctx.fill();

      ctx.save();
      if (!focused || isFolder || isHighlighted) {
        ctx.globalAlpha = 1;
      } else {
        const hoverBoostAlpha = Math.min(1, (n.hoverScale || 0) * 1.6);
        ctx.globalAlpha = 0.72 + hoverBoostAlpha * 0.28;
      }

      const borderW = Math.min(r * 0.38, 1 / this.camZoom);
      ctx.beginPath();
      ctx.arc(n.x, n.y, r, 0, Math.PI * 2);
      if (isHighlighted) {
        ctx.fillStyle = pal.accent;
        ctx.strokeStyle = pal.accentBorder;
      } else if (!focused) {
        ctx.fillStyle = pal.nodeMuted;
        ctx.strokeStyle = pal.nodeMutedBorder;
      } else {
        const useFolder = isFolder && fillFolders;
        ctx.fillStyle = useFolder ? pal.folder : pal.node;
        ctx.strokeStyle = useFolder ? pal.folderBorder : pal.nodeBorder;
      }
      ctx.fill();

      ctx.beginPath();
      ctx.arc(n.x, n.y, Math.max(0.5, r - borderW * 0.5), 0, Math.PI * 2);
      ctx.lineWidth = borderW;
      ctx.stroke();
      ctx.restore();
    }

    // 6. Labels (drawn in a second pass with smooth faded alpha)
    const fontSize = Math.max(10.5, 11.5 / Math.pow(this.camZoom, 0.35));
    ctx.font = `400 ${fontSize}px ${pal.fontBody}`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'top';

    for (let i = 0; i < this.nodes.length; i++) {
      const n = this.nodes[i];
      if (!n.visible) continue;

      const focused = isNodeFocused(n);
      const isPrimary = n.id === this.hoveredId || n.id === this.selectedId;
      const isMatch = hasSearch && n.matchesQuery;
      const labelAlpha = n.labelAlpha ?? 0;

      if (labelAlpha <= 0.02) continue;

      const hoverBoost = (n.hoverScale || 0) * 2.4;
      const r = this.getNodeRadius(n) + hoverBoost;
      const hoverDrop = ((n.hoverScale || 0) * 4.5) / Math.sqrt(this.camZoom);
      const labelText = isPrimary || n.title.length <= 26 ? n.title : `${n.title.slice(0, 24)}…`;
      const ly = n.y + r + 5 / Math.sqrt(this.camZoom) + hoverDrop;

      ctx.save();
      ctx.globalAlpha = labelAlpha;

      const metrics = ctx.measureText(labelText);
      const padX = 4 / Math.sqrt(this.camZoom);
      const padY = 1.5 / Math.sqrt(this.camZoom);
      ctx.fillStyle = pal.labelBg;
      ctx.fillRect(
        n.x - metrics.width / 2 - padX,
        ly - padY,
        metrics.width + padX * 2,
        fontSize + padY * 2
      );

      ctx.fillStyle = isPrimary || isMatch ? pal.accent : focused ? pal.label : pal.labelMuted;
      ctx.fillText(labelText, n.x, ly);
      ctx.restore();
    }

    ctx.restore();
  }

  _bindEvents() {
    const getLocalPos = (e) => {
      const rect = this.canvas.getBoundingClientRect();
      return { x: e.clientX - rect.left, y: e.clientY - rect.top };
    };

    this.canvas.addEventListener('pointerdown', (e) => {
      if (e.button === 2) return; // handled by contextmenu
      const pos = getLocalPos(e);
      this.pointerDownPos = pos;
      this.lastPointerPos = pos;
      this.pointerMoved = false;
      this.targetCam = null;

      const hit = this.findNodeAtScreen(pos.x, pos.y);
      if (hit && e.button === 0) {
        this.draggingId = hit.id;
        this.alphaTarget = 0.24;
        this.wake();
        this.canvas.style.cursor = 'grabbing';
        this.canvas.setPointerCapture(e.pointerId);
      } else if (e.button === 0 || e.button === 1) {
        this.panning = true;
        this.canvas.style.cursor = 'grabbing';
        this.canvas.setPointerCapture(e.pointerId);
      }
    });

    this.canvas.addEventListener('pointermove', (e) => {
      const pos = getLocalPos(e);
      this.pointerWorld = this.screenToWorld(pos.x, pos.y);

      const dx = pos.x - this.lastPointerPos.x;
      const dy = pos.y - this.lastPointerPos.y;
      if (Math.hypot(pos.x - this.pointerDownPos.x, pos.y - this.pointerDownPos.y) > 4) {
        this.pointerMoved = true;
      }

      if (this.draggingId && this.nodeById.has(this.draggingId)) {
        const node = this.nodeById.get(this.draggingId);
        node.x = this.pointerWorld.x;
        node.y = this.pointerWorld.y;
        node.vx = 0;
        node.vy = 0;
        this.reheat(0.35);
      } else if (this.panning) {
        this.camX -= dx / this.camZoom;
        this.camY -= dy / this.camZoom;
        this.requestRender();
      } else {
        const hit = this.findNodeAtScreen(pos.x, pos.y);
        const nextHover = hit ? hit.id : null;
        if (nextHover !== this.hoveredId) {
          this.hoveredId = nextHover;
          this.canvas.style.cursor = hit ? 'pointer' : 'grab';
          this.callbacks.onHover?.(hit || null, e);
          this.wake();
        } else if (hit) {
          this.callbacks.onHoverMove?.(hit, e);
        }
      }

      this.lastPointerPos = pos;
    });

    const finishPointer = (e) => {
      const pos = getLocalPos(e);
      if (this.draggingId) {
        const dragged = this.nodeById.get(this.draggingId);
        if (this.pointerMoved && dragged) {
          this.callbacks.onNodeMoved?.(dragged);
        }
        this.draggingId = null;
        this.alphaTarget = 0;
      }
      if (this.panning) {
        this.panning = false;
      }
      this.canvas.style.cursor = this.hoveredId ? 'pointer' : 'grab';

      if (!this.pointerMoved && e.type === 'pointerup') {
        const hit = this.findNodeAtScreen(pos.x, pos.y);
        if (e.button === 1 && hit) {
          this.callbacks.onNodeMiddleClick?.(hit);
        } else if (e.button === 0) {
          if (hit) {
            this.callbacks.onNodeClick?.(hit, e);
          } else {
            this.callbacks.onCanvasClick?.(this.screenToWorld(pos.x, pos.y), e);
          }
        }
      }
    };

    this.canvas.addEventListener('pointerup', finishPointer);
    this.canvas.addEventListener('pointercancel', finishPointer);

    this.canvas.addEventListener('dblclick', (e) => {
      const pos = getLocalPos(e);
      const hit = this.findNodeAtScreen(pos.x, pos.y);
      if (!hit) {
        this.callbacks.onCanvasDoubleClick?.(this.screenToWorld(pos.x, pos.y), e);
      } else {
        this.callbacks.onNodeDoubleClick?.(hit, e);
      }
    });

    this.canvas.addEventListener('contextmenu', (e) => {
      e.preventDefault();
      const pos = getLocalPos(e);
      const hit = this.findNodeAtScreen(pos.x, pos.y);
      this.callbacks.onContextMenu?.(hit || null, this.screenToWorld(pos.x, pos.y), e);
    });

    this.canvas.addEventListener(
      'wheel',
      (e) => {
        e.preventDefault();
        this.targetCam = null;
        const pos = getLocalPos(e);
        const before = this.screenToWorld(pos.x, pos.y);
        const factor = Math.exp(-e.deltaY * 0.0014);
        const nextZoom = Math.max(0.16, Math.min(4.0, this.camZoom * factor));
        this.camZoom = nextZoom;
        const after = this.screenToWorld(pos.x, pos.y);
        this.camX += before.x - after.x;
        this.camY += before.y - after.y;
        this.wake();
      },
      { passive: false }
    );

    window.addEventListener('resize', () => this.resize());
    if (typeof ResizeObserver !== 'undefined') {
      this._resizeObserver = new ResizeObserver(() => this.resize());
      this._resizeObserver.observe(this.canvas);
    }
  }
}
