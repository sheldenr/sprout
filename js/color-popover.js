/**
 * Lightweight HSV + Hex color picker popover that expands to the left of the Settings sidebar
 * so it never clips off the right edge of the viewport.
 */

function clamp(v, min, max) {
  return Math.max(min, Math.min(max, v));
}

export function hexToRgb(hex) {
  const clean = String(hex || '').trim().replace(/^#/, '');
  if (!/^[0-9a-f]{6}$/i.test(clean)) return { r: 11, g: 11, b: 10 };
  return {
    r: parseInt(clean.slice(0, 2), 16),
    g: parseInt(clean.slice(2, 4), 16),
    b: parseInt(clean.slice(4, 6), 16),
  };
}

export function rgbToHex(r, g, b) {
  const toHex = (n) => clamp(Math.round(n), 0, 255).toString(16).padStart(2, '0');
  return `#${toHex(r)}${toHex(g)}${toHex(b)}`;
}

function rgbToHsv(r, g, b) {
  const rn = r / 255;
  const gn = g / 255;
  const bn = b / 255;
  const max = Math.max(rn, gn, bn);
  const min = Math.min(rn, gn, bn);
  const d = max - min;
  let h = 0;
  if (d !== 0) {
    if (max === rn) h = ((gn - bn) / d) % 6;
    else if (max === gn) h = (bn - rn) / d + 2;
    else h = (rn - gn) / d + 4;
    h *= 60;
    if (h < 0) h += 360;
  }
  const s = max === 0 ? 0 : d / max;
  const v = max;
  return { h, s, v };
}

function hsvToRgb(h, s, v) {
  const c = v * s;
  const x = c * (1 - Math.abs(((h / 60) % 2) - 1));
  const m = v - c;
  let rp = 0, gp = 0, bp = 0;
  if (h < 60) { rp = c; gp = x; }
  else if (h < 120) { rp = x; gp = c; }
  else if (h < 180) { gp = c; bp = x; }
  else if (h < 240) { gp = x; bp = c; }
  else if (h < 300) { rp = x; bp = c; }
  else { rp = c; bp = x; }
  return {
    r: Math.round((rp + m) * 255),
    g: Math.round((gp + m) * 255),
    b: Math.round((bp + m) * 255),
  };
}

export class ColorPopover {
  constructor({ onToggle } = {}) {
    this.onToggle = onToggle || null;
    this.el = document.createElement('div');
    this.el.className = 'color-popover';
    this.el.hidden = true;
    this.el.setAttribute('role', 'dialog');
    this.el.setAttribute('aria-label', 'Color Picker');

    this.svCanvas = document.createElement('canvas');
    this.svCanvas.className = 'cp-sv';
    this.svCanvas.width = 196;
    this.svCanvas.height = 136;

    this.hueCanvas = document.createElement('canvas');
    this.hueCanvas.className = 'cp-hue';
    this.hueCanvas.width = 196;
    this.hueCanvas.height = 14;

    const hexRow = document.createElement('div');
    hexRow.className = 'cp-hex-row';
    this.previewDot = document.createElement('span');
    this.previewDot.className = 'cp-dot';
    this.hexInput = document.createElement('input');
    this.hexInput.type = 'text';
    this.hexInput.className = 'input-field cp-hex-input';
    this.hexInput.maxLength = 7;
    this.hexInput.spellcheck = false;
    this.hexInput.placeholder = '#141513';
    hexRow.append(this.previewDot, this.hexInput);

    this.el.append(this.svCanvas, this.hueCanvas, hexRow);
    document.body.appendChild(this.el);

    this.h = 0;
    this.s = 0;
    this.v = 0.5;
    this.activeAnchor = null;
    this.onInput = null;
    this.onChange = null;

    this._drawHueStrip();
    this._bindEvents();
  }

  isOpen() {
    return !this.el.hidden;
  }

  open(anchorEl, initialHex, { onInput, onChange }) {
    if (this.isOpen() && this.activeAnchor === anchorEl) {
      this.close();
      return;
    }
    this.activeAnchor = anchorEl;
    this.onInput = onInput;
    this.onChange = onChange;

    const rgb = hexToRgb(initialHex);
    const hsv = rgbToHsv(rgb.r, rgb.g, rgb.b);
    this.h = hsv.h;
    this.s = hsv.s;
    this.v = hsv.v;
    this._syncDisplay(rgbToHex(rgb.r, rgb.g, rgb.b));

    this.el.hidden = false;
    this.onToggle?.(true);
    const rect = anchorEl.getBoundingClientRect();
    const popRect = this.el.getBoundingClientRect();
    // Expand cleanly to the LEFT of the trigger button so it stays inside the screen
    const left = Math.max(12, rect.left - popRect.width - 12);
    const top = clamp(rect.top - 16, 12, window.innerHeight - popRect.height - 12);
    this.el.style.left = `${left}px`;
    this.el.style.top = `${top}px`;
  }

  close() {
    if (this.el.hidden) return;
    this.el.hidden = true;
    this.activeAnchor = null;
    this.onToggle?.(false);
  }

  _syncDisplay(hex) {
    this.hexInput.value = hex.toLowerCase();
    this.previewDot.style.background = hex;
    this._drawSvBox();
    this._drawHueStrip();
  }

  _emit(final = false) {
    const { r, g, b } = hsvToRgb(this.h, this.s, this.v);
    const hex = rgbToHex(r, g, b);
    this._syncDisplay(hex);
    this.onInput?.(hex);
    if (final) this.onChange?.(hex);
  }

  _drawSvBox() {
    const ctx = this.svCanvas.getContext('2d');
    const w = this.svCanvas.width;
    const h = this.svCanvas.height;

    const hueRgb = hsvToRgb(this.h, 1, 1);
    ctx.fillStyle = `rgb(${hueRgb.r}, ${hueRgb.g}, ${hueRgb.b})`;
    ctx.fillRect(0, 0, w, h);

    const whiteGrad = ctx.createLinearGradient(0, 0, w, 0);
    whiteGrad.addColorStop(0, 'rgba(255,255,255,1)');
    whiteGrad.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = whiteGrad;
    ctx.fillRect(0, 0, w, h);

    const blackGrad = ctx.createLinearGradient(0, 0, 0, h);
    blackGrad.addColorStop(0, 'rgba(0,0,0,0)');
    blackGrad.addColorStop(1, 'rgba(0,0,0,1)');
    ctx.fillStyle = blackGrad;
    ctx.fillRect(0, 0, w, h);

    // Cursor indicator
    const cx = this.s * w;
    const cy = (1 - this.v) * h;
    ctx.beginPath();
    ctx.arc(cx, cy, 5.5, 0, Math.PI * 2);
    ctx.strokeStyle = this.v > 0.55 && this.s < 0.5 ? '#111' : '#fff';
    ctx.lineWidth = 1.6;
    ctx.stroke();
  }

  _drawHueStrip() {
    const ctx = this.hueCanvas.getContext('2d');
    const w = this.hueCanvas.width;
    const h = this.hueCanvas.height;
    const grad = ctx.createLinearGradient(0, 0, w, 0);
    for (let i = 0; i <= 6; i++) {
      grad.addColorStop(i / 6, `hsl(${i * 60}, 100%, 50%)`);
    }
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, w, h);

    const hx = clamp((this.h / 360) * w, 3, w - 3);
    ctx.fillStyle = '#fff';
    ctx.fillRect(hx - 2, 0, 4, h);
    ctx.strokeStyle = '#111';
    ctx.lineWidth = 1;
    ctx.strokeRect(hx - 2, 0.5, 4, h - 1);
  }

  _bindEvents() {
    const dragCanvas = (canvas, handler) => {
      let active = false;
      const update = (e, final) => {
        const rect = canvas.getBoundingClientRect();
        const x = clamp((e.clientX - rect.left) / rect.width, 0, 1);
        const y = clamp((e.clientY - rect.top) / rect.height, 0, 1);
        handler(x, y, final);
      };
      canvas.addEventListener('pointerdown', (e) => {
        active = true;
        canvas.setPointerCapture(e.pointerId);
        update(e, false);
      });
      canvas.addEventListener('pointermove', (e) => {
        if (active) update(e, false);
      });
      canvas.addEventListener('pointerup', (e) => {
        if (!active) return;
        active = false;
        update(e, true);
      });
    };

    dragCanvas(this.svCanvas, (x, y, final) => {
      this.s = x;
      this.v = 1 - y;
      this._emit(final);
    });

    dragCanvas(this.hueCanvas, (x, _y, final) => {
      this.h = x * 360;
      this._emit(final);
    });

    this.hexInput.addEventListener('input', () => {
      const val = this.hexInput.value.trim();
      const normalized = val.startsWith('#') ? val : `#${val}`;
      if (/^#[0-9a-f]{6}$/i.test(normalized)) {
        const rgb = hexToRgb(normalized);
        const hsv = rgbToHsv(rgb.r, rgb.g, rgb.b);
        this.h = hsv.h;
        this.s = hsv.s;
        this.v = hsv.v;
        this._drawSvBox();
        this._drawHueStrip();
        this.previewDot.style.background = normalized;
        this.onInput?.(normalized.toLowerCase());
      }
    });

    this.hexInput.addEventListener('change', () => {
      const val = this.hexInput.value.trim();
      const normalized = val.startsWith('#') ? val : `#${val}`;
      if (/^#[0-9a-f]{6}$/i.test(normalized)) {
        this.onChange?.(normalized.toLowerCase());
      }
    });
  }
}
