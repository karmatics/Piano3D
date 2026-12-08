/**
 * FallingNotes3D: Holographic 3D note ribbons & volumetric black-key bars flowing onto Piano3DAsset keys.
 * Supports seamless flow angles from 0° (Vertical Hologram) through 45° (Angled) to 90° (Horizontal Highway),
 * aligning white-key flat ribbons to the exact back of white keys and thick black-key bars to the exact back-top
 * of black keys, with smooth key penetration (~0.5") and adjustable height + timeScale.
 */
class FallingNotes3D {
  static BASE_SPEED_MPS = 0.38;

  static WHITE_COLORS = [
    '#ff0000', // C
    '#ff8800', // D
    '#ffff00', // E
    '#00ff00', // F
    '#0088ff', // G
    '#6600ff', // A
    '#ff00ff'  // B
  ];

  static WHITE_MOD_TO_IDX = { 0: 0, 2: 1, 4: 2, 5: 3, 7: 4, 9: 5, 11: 6 };
  static BLACK_MOD_TO_PAIR = {
    1: [0, 1],  // C#: C (red) | D (orange)
    3: [1, 2],  // D#: D (orange) | E (yellow)
    6: [3, 4],  // F#: F (green) | G (blue)
    8: [4, 5],  // G#: G (blue) | A (purple)
    10: [5, 6]  // A#: A (purple) | B (magenta)
  };

  static VERTEX_SHADER = `
    varying vec2 vUv;
    varying vec3 vLocalPos;
    varying vec3 vLocalNormal;
    void main() {
      vUv = uv;
      vLocalPos = position;
      vLocalNormal = normal;
      gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
    }
  `;

  static FRAGMENT_SHADER = `
    uniform vec3 uColorL;
    uniform vec3 uColorR;
    uniform float uIsBlack;
    uniform vec2 uSize;
    uniform float uClipBot;
    uniform float uClipTop;
    uniform float uPenetrationLen;
    uniform float uStrikeFromVisBot;
    uniform float uPlaying;
    uniform float uOpacity;
    uniform float uYBotNorm;
    uniform float uYTopNorm;
    uniform float uTime;

    varying vec2 vUv;
    varying vec3 vLocalPos;
    varying vec3 vLocalNormal;

    float sdRoundedBox(vec2 p, vec2 b, float r) {
      vec2 q = abs(p) - b + vec2(r);
      return min(max(q.x, q.y), 0.0) + length(max(q, 0.0)) - r;
    }

    void main() {
      float visW = max(0.0001, uSize.x);
      float visH = max(0.0001, uSize.y);
      float fullH = visH + uClipBot + uClipTop;

      float xFrac = clamp(vLocalPos.x + 0.5, 0.0, 1.0);
      float yFrac = clamp(vLocalPos.y + 0.5, 0.0, 1.0);
      float zFrac = clamp(vLocalPos.z + 0.5, 0.0, 1.0);

      float xLocal = (xFrac - 0.5) * visW;
      float yFromVisBot = yFrac * visH;
      float yFromFullBot = yFromVisBot + uClipBot;
      float yLocal = yFromFullBot - fullH * 0.5;

      vec3 col;
      float alpha;
      float shapeAlpha = 1.0;

      if (uIsBlack > 0.5) {
        // Rectangular 3D bar for black keys (no rounded corners)
        float splitAA = max(fwidth(xFrac) * 1.2, 0.02);
        float tSplit = smoothstep(0.5 - splitAA, 0.5 + splitAA, xFrac);
        vec3 baseCol = mix(uColorL, uColorR, tSplit);

        // Face-aware shading so the 3D thickness reads clearly
        vec3 nAbs = abs(vLocalNormal);
        float faceShade = 1.0;
        if (nAbs.x > 0.5) faceShade = 0.78;
        else if (nAbs.y > 0.5) faceShade = 1.12;
        else if (vLocalNormal.z > 0.5) faceShade = 1.06;
        else faceShade = 0.84;

        // Crisp rectangular edge rim highlight
        float dx = (0.5 - abs(vLocalPos.x)) * visW;
        float dy = (0.5 - abs(vLocalPos.y)) * visH;
        float dz = (0.5 - abs(vLocalPos.z)) * (visW * 0.65);
        float edgeDist = min(dx, dy);
        if (nAbs.z < 0.5) edgeDist = min(edgeDist, dz);
        float borderW = visW * 0.11;
        float borderMask = 1.0 - smoothstep(0.0, borderW, edgeDist);

        vec3 blended = (uColorL + uColorR) * 0.42;
        vec3 borderCol = mix(blended, mix(baseCol, vec3(1.0), 0.55), 0.72);
        col = mix(baseCol * faceShade, borderCol, borderMask * 0.85);
        alpha = mix(uOpacity * 1.08, min(0.97, uOpacity * 1.22), borderMask);

        if (uPlaying > 0.5) {
          float distToStrike = abs(yFromVisBot - uStrikeFromVisBot);
          float strikeH = max(visW * 0.60, 0.28);
          float strikeBand = 1.0 - smoothstep(0.0, strikeH, distToStrike);
          col += mix(baseCol, vec3(1.0), 0.55) * strikeBand * 0.55;
          col = mix(col, mix(baseCol, vec3(1.0), 0.22), 0.20);
          alpha = min(0.98, alpha + 0.14 + strikeBand * 0.18);
        }
      } else {
        // Flat translucent rounded ribbon for white keys
        float radius = min(visW * 0.14, fullH * 0.36);
        vec2 halfExt = vec2(visW * 0.5, fullH * 0.5);
        float d = sdRoundedBox(vec2(xLocal, yLocal), halfExt, radius);

        float aa = max(fwidth(d) * 1.15, visW * 0.012);
        shapeAlpha = 1.0 - smoothstep(-aa, aa, d);
        if (shapeAlpha < 0.005) discard;

        vec3 baseCol = uColorL;
        float borderW = visW * 0.068;
        float borderMask = smoothstep(-borderW - aa, -borderW + aa, d);

        vec3 fillCol = baseCol;
        float fillAlpha = uOpacity * 0.76;

        float edgeGlow = smoothstep(-visW * 0.28, 0.0, d);
        fillCol = mix(fillCol, mix(baseCol, vec3(1.0), 0.32), edgeGlow * 0.35);

        vec3 borderCol = mix(baseCol, vec3(1.0), 0.58);
        col = mix(fillCol, borderCol, borderMask * 0.88);
        alpha = mix(fillAlpha, min(0.96, fillAlpha + 0.24), borderMask);

        float lipH = min(visW * 0.26, fullH * 0.28);
        float lipMask = 1.0 - smoothstep(lipH - aa * 2.0, lipH + aa * 2.0, yFromFullBot);
        vec3 lipCol = mix(baseCol, vec3(1.0), 0.28);
        col = mix(col, lipCol, lipMask * 0.85);
        alpha = max(alpha, lipMask * 0.94);

        if (uPlaying > 0.5) {
          float distToStrike = abs(yFromVisBot - uStrikeFromVisBot);
          float strikeH = max(visW * 0.55, 0.25);
          float strikeBand = 1.0 - smoothstep(0.0, strikeH, distToStrike);
          col += mix(baseCol, vec3(1.0), 0.55) * strikeBand * 0.55;
          col = mix(col, mix(baseCol, vec3(1.0), 0.22), 0.22);
          alpha = min(0.98, alpha + 0.14 + strikeBand * 0.18);
        }
      }

      float yNorm = mix(uYBotNorm, uYTopNorm, yFrac);
      float scan = 0.95 + 0.05 * sin(yNorm * 240.0 - uTime * 3.5);
      col *= scan;

      float topFade = 1.0 - smoothstep(0.82, 1.0, yNorm);
      float botFade = 1.0;
      if (uClipBot > 0.001) {
        float fadeZone = max(0.05, uPenetrationLen * 0.45);
        botFade = smoothstep(0.0, fadeZone, yFromVisBot);
      }

      float finalAlpha = clamp(alpha * shapeAlpha * topFade * botFade, 0.0, 0.98);
      if (finalAlpha < 0.005) discard;

      gl_FragColor = vec4(col, finalAlpha);
    }
  `;

  constructor(pianoAsset, opts = {}) {
    this.piano = pianoAsset;
    this.THREE = pianoAsset.THREE || globalThis.THREE;
    this.enabled = opts.enabled !== false;
    this.heightMeters = opts.heightMeters !== undefined ? opts.heightMeters : 2.13; // ~7.0 ft
    this.timeScale = opts.timeScale !== undefined ? opts.timeScale : 0.5; // Half speed & half bar length by default
    this.lookaheadMs = this._computeLookaheadMs();
    this.flowAngleDeg = opts.flowAngleDeg !== undefined ? opts.flowAngleDeg : 0; // 0° = vertical, 90° = horizontal highway
    this.opacity = opts.opacity !== undefined ? opts.opacity : 0.76;
    this.poolSize = opts.poolSize || 240;
    this.maxPoolSize = opts.maxPoolSize || 512;
    this.blackStrikeAtBlackTop = opts.blackStrikeAtBlackTop !== false;

    this.group = new this.THREE.Group();
    this.group.name = 'FallingNotes3D';

    this.flowGroup = new this.THREE.Group();
    this.flowGroup.name = 'FallingNotesFlowPivot';
    this.group.add(this.flowGroup);

    this.notes = [];
    this.pool = [];
    this._keyInfoCache = new Map();
    this._planeGeo = null;
    this._boxGeo = null;
    this._strikeRail = null;
    this._strikeRailMat = null;
    this._worldScaleTmp = new this.THREE.Vector3(1, 1, 1);
    this._time = 0;
    this._keybedSpan = {
      minX: -10, maxX: 10,
      whiteTopY: 0, blackTopY: 0.52,
      whiteBackZ: -2.0, blackBackZ: -2.0
    };

    this._buildPool();
    this._buildStrikeRail();

    if (this.piano && this.piano.innerGroup) {
      this.piano.innerGroup.add(this.group);
    }
  }

  _computeLookaheadMs() {
    const speedMps = Math.max(0.02, FallingNotes3D.BASE_SPEED_MPS * this.timeScale);
    return (this.heightMeters / speedMps) * 1000;
  }

  _createNoteMaterial() {
    const THREE = this.THREE;
    return new THREE.ShaderMaterial({
      vertexShader: FallingNotes3D.VERTEX_SHADER,
      fragmentShader: FallingNotes3D.FRAGMENT_SHADER,
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
      uniforms: {
        uColorL: { value: new THREE.Color('#38bdf8') },
        uColorR: { value: new THREE.Color('#38bdf8') },
        uIsBlack: { value: 0.0 },
        uSize: { value: new THREE.Vector2(1, 1) },
        uClipBot: { value: 0.0 },
        uClipTop: { value: 0.0 },
        uPenetrationLen: { value: 0.5 },
        uStrikeFromVisBot: { value: 0.0 },
        uPlaying: { value: 0.0 },
        uOpacity: { value: this.opacity },
        uYBotNorm: { value: 0.0 },
        uYTopNorm: { value: 0.5 },
        uTime: { value: 0.0 }
      }
    });
  }

  _allocPoolMesh() {
    const mat = this._createNoteMaterial();
    const mesh = new this.THREE.Mesh(this._planeGeo, mat);
    mesh.visible = false;
    mesh.frustumCulled = false;
    this.flowGroup.add(mesh);
    this.pool.push(mesh);
    return mesh;
  }

  _buildPool() {
      const THREE = this.THREE;
      this._planeGeo = new THREE.PlaneGeometry(1, 1);
      const boxGeo = new THREE.BoxGeometry(1, 1, 1);
      const idx = boxGeo.index;
      const norm = boxGeo.attributes && boxGeo.attributes.normal;
      if (idx && norm) {
        const kept = [];
        for (let i = 0; i < idx.count; i += 3) {
          const a = idx.getX(i);
          // Omit -Z back/underside face so it never shows through from the front
          if (norm.getZ(a) < -0.5) continue;
          kept.push(a, idx.getX(i + 1), idx.getX(i + 2));
        }
        boxGeo.setIndex(kept);
        boxGeo.clearGroups();
      }
      this._boxGeo = boxGeo;
      for (let i = 0; i < this.poolSize; i++) {
        this._allocPoolMesh();
      }
    }
  _buildStrikeRail() {
    const THREE = this.THREE;
    const geo = new THREE.PlaneGeometry(1, 1);
    this._strikeRailMat = new THREE.MeshBasicMaterial({
      color: 0x7dd3fc,
      transparent: true,
      opacity: 0.30,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      side: THREE.DoubleSide
    });
    this._strikeRail = new THREE.Mesh(geo, this._strikeRailMat);
    this._strikeRail.name = 'FallingNotesStrikeRail';
    this._strikeRail.visible = false;
    this._strikeRail.renderOrder = 9;
    this.flowGroup.add(this._strikeRail);
  }

  setFlowAngleDeg(deg) {
    this.flowAngleDeg = Math.max(0, Math.min(90, Number(deg) || 0));
    this._applyFlowTransform();
    return this.flowAngleDeg;
  }

  setFlowMode(mode) {
    if (mode === 'horizontal') return this.setFlowAngleDeg(90);
    if (mode === 'angled') return this.setFlowAngleDeg(52);
    return this.setFlowAngleDeg(0);
  }

  _applyFlowTransform() {
    const sp = this._keybedSpan;
    const rad = (this.flowAngleDeg * Math.PI) / 180;
    this.flowGroup.position.set(0, sp.whiteTopY, sp.whiteBackZ);
    this.flowGroup.rotation.set(-rad, 0, 0);
  }

  setHeightMeters(meters) {
    this.heightMeters = Math.max(0.30, Math.min(4.5, Number(meters) || 2.13));
    this.lookaheadMs = this._computeLookaheadMs();
    return this.heightMeters;
  }

  setHeightFeet(feet) {
    return this.setHeightMeters((Number(feet) || 7.0) * 0.3048);
  }

  getHeightFeet() {
    return this.heightMeters / 0.3048;
  }

  setTimeScale(scale) {
    this.timeScale = Math.max(0.15, Math.min(3.0, Number(scale) || 0.5));
    this.lookaheadMs = this._computeLookaheadMs();
    return this.timeScale;
  }

  getTimeScale() {
    return this.timeScale;
  }

  setLookaheadMs(ms) {
    const targetSec = Math.max(0.8, Math.min(20.0, (Number(ms) || 3600) / 1000));
    const speedMps = this.heightMeters / targetSec;
    this.timeScale = Math.max(0.15, Math.min(3.0, speedMps / FallingNotes3D.BASE_SPEED_MPS));
    this.lookaheadMs = this._computeLookaheadMs();
    return this.lookaheadMs;
  }

  setOpacity(val) {
    this.opacity = Math.max(0.2, Math.min(1.0, Number(val) || 0.76));
    for (let i = 0; i < this.pool.length; i++) {
      this.pool[i].material.uniforms.uOpacity.value = this.opacity;
    }
  }

  _getWhiteColorHex(whiteIdx) {
    const visuals = this.piano && this.piano.visuals;
    const pm = visuals && visuals.pressMaterials && visuals.pressMaterials.white && visuals.pressMaterials.white[whiteIdx];
    if (pm && pm.color) return pm.color.getHex();
    return new this.THREE.Color(FallingNotes3D.WHITE_COLORS[whiteIdx % 7]).getHex();
  }

  refreshKeyCache() {
    this._keyInfoCache.clear();
    const THREE = this.THREE;
    const visuals = this.piano && this.piano.visuals;
    const inner = this.piano && this.piano.innerGroup;
    const dim = (this.piano && this.piano.dimensions) || {};
    if (!visuals || !visuals.keysByMidi || !inner) return;

    const savedRotX = [];
    visuals.keysByMidi.forEach((kd) => {
      if (kd.pivot) {
        savedRotX.push([kd.pivot, kd.pivot.rotation.x]);
        kd.pivot.rotation.x = 0;
      }
    });

    inner.updateMatrixWorld(true);
    const invInner = new THREE.Matrix4().copy(inner.matrixWorld).invert();
    const tmpMat = new THREE.Matrix4();
    const tmpBox = new THREE.Box3();
    const keyBox = new THREE.Box3();

    let minKeyX = Infinity;
    let maxKeyX = -Infinity;
    let whiteBackZ = Infinity;
    let whiteTopY = -Infinity;
    let blackBackZ = Infinity;
    let blackTopY = -Infinity;

    const rawEntries = [];

    visuals.keysByMidi.forEach((keyData, mc) => {
      const midi = Number(mc);
      const mod = ((midi % 12) + 12) % 12;
      const isWhite = Object.prototype.hasOwnProperty.call(FallingNotes3D.WHITE_MOD_TO_IDX, mod);

      keyBox.makeEmpty();
      const parts = keyData.parts || [];
      for (const p of parts) {
        const m = p && p.mesh;
        if (!m || !m.geometry) continue;
        if (!m.geometry.boundingBox) m.geometry.computeBoundingBox();
        if (!m.geometry.boundingBox) continue;
        tmpBox.copy(m.geometry.boundingBox);
        tmpMat.multiplyMatrices(invInner, m.matrixWorld);
        tmpBox.applyMatrix4(tmpMat);
        keyBox.union(tmpBox);
      }

      if (keyBox.isEmpty()) {
        const xFallback = keyData.pivot ? keyData.pivot.position.x : 0;
        const wFallback = isWhite ? (dim.whiteKeyWidth || 1.12) : (dim.baseWidth || 0.66);
        rawEntries.push({
          midi, mod, isWhite,
          cx: xFallback,
          width: wFallback,
          topY: isWhite ? 0 : (dim.height || 0.52)
        });
        return;
      }

      const cx = (keyBox.min.x + keyBox.max.x) * 0.5;
      const w = keyBox.max.x - keyBox.min.x;

      if (keyBox.min.x < minKeyX) minKeyX = keyBox.min.x;
      if (keyBox.max.x > maxKeyX) maxKeyX = keyBox.max.x;

      if (isWhite) {
        if (keyBox.min.z < whiteBackZ) whiteBackZ = keyBox.min.z;
        if (keyBox.max.y > whiteTopY) whiteTopY = keyBox.max.y;
      } else {
        if (keyBox.min.z < blackBackZ) blackBackZ = keyBox.min.z;
        if (keyBox.max.y > blackTopY) blackTopY = keyBox.max.y;
      }

      rawEntries.push({ midi, mod, isWhite, cx, width: w, topY: keyBox.max.y });
    });

    for (const [piv, rx] of savedRotX) {
      piv.rotation.x = rx;
    }
    if (savedRotX.length) inner.updateMatrixWorld(true);

    if (!Number.isFinite(whiteTopY)) whiteTopY = 0;
    if (!Number.isFinite(blackTopY)) blackTopY = whiteTopY + (dim.height || 0.52);
    if (!Number.isFinite(whiteBackZ)) whiteBackZ = -(dim.baseLength || 4.0) * 0.5;
    if (!Number.isFinite(blackBackZ)) blackBackZ = whiteBackZ;

    this._keybedSpan = {
      minX: Number.isFinite(minKeyX) ? minKeyX : -15,
      maxX: Number.isFinite(maxKeyX) ? maxKeyX : 15,
      whiteTopY,
      blackTopY,
      whiteBackZ,
      blackBackZ
    };

    this._applyFlowTransform();

    for (const e of rawEntries) {
      let colorL = 0x38bdf8;
      let colorR = 0x38bdf8;

      if (e.isWhite) {
        const wIdx = FallingNotes3D.WHITE_MOD_TO_IDX[e.mod] ?? 0;
        colorL = this._getWhiteColorHex(wIdx);
        colorR = colorL;
      } else {
        const pair = FallingNotes3D.BLACK_MOD_TO_PAIR[e.mod] || [0, 1];
        colorL = this._getWhiteColorHex(pair[0]);
        colorR = this._getWhiteColorHex(pair[1]);
      }

      this._keyInfoCache.set(e.midi, {
        x: e.cx,
        width: e.isWhite ? (e.width * 0.94) : (e.width * 0.96),
        colorL,
        colorR,
        isWhite: e.isWhite
      });
    }

    if (this._strikeRail) {
      const spanW = Math.max(1, this._keybedSpan.maxX - this._keybedSpan.minX);
      const midX = (this._keybedSpan.minX + this._keybedSpan.maxX) * 0.5;
      this._strikeRail.scale.set(spanW, 0.06, 1);
      this._strikeRail.position.set(midX, 0.03, 0.02);
    }
  }

  _getLocalMaxLength() {
    const inner = this.piano && this.piano.innerGroup;
    if (!inner) return 75;
    inner.getWorldScale(this._worldScaleTmp);
    const rad = (this.flowAngleDeg * Math.PI) / 180;
    const sy = Math.abs(this._worldScaleTmp.y);
    const sz = Math.abs(this._worldScaleTmp.z);
    const travelScale = Math.max(0.0005, Math.hypot(sy * Math.cos(rad), sz * Math.sin(rad)));
    return this.heightMeters / travelScale;
  }

  setVeq(veqData) {
      this.notes = [];
      this._lastArpSig = '';
      this.hideAll();
      if (!veqData || !Array.isArray(veqData.timedEvents)) return;

      const openByMidi = new Map();
      const parsed = [];

      for (const ev of veqData.timedEvents) {
        if (!ev || typeof ev.mc !== 'number') continue;
        const tMs = ev.time !== undefined ? ev.time : (ev.t !== undefined ? ev.t : (ev.startTime !== undefined ? ev.startTime : null));
        if (tMs === null) continue;

        if (ev.type === 'note') {
          const dur = ev.dur ?? ev.duration ?? ev.d ?? ev.len ?? null;
          if (dur && dur > 0) {
            parsed.push({
              mc: Number(ev.mc),
              baseStartMs: tMs,
              baseEndMs: tMs + dur,
              startMs: tMs,
              endMs: tMs + dur,
              evRef: ev
            });
          } else {
            const prev = openByMidi.get(ev.mc);
            if (prev) {
              prev.baseEndMs = Math.max(prev.baseStartMs + 80, tMs);
              prev.endMs = prev.baseEndMs;
              parsed.push(prev);
            }
            openByMidi.set(ev.mc, {
              mc: Number(ev.mc),
              baseStartMs: tMs,
              baseEndMs: tMs + 420,
              startMs: tMs,
              endMs: tMs + 420,
              evRef: ev
            });
          }
        } else if (ev.type === 'note_off') {
          const open = openByMidi.get(ev.mc);
          if (open) {
            open.baseEndMs = Math.max(open.baseStartMs + 80, tMs);
            open.endMs = open.baseEndMs;
            parsed.push(open);
            openByMidi.delete(ev.mc);
          }
        }
      }

      openByMidi.forEach(n => parsed.push(n));
      parsed.sort((a, b) => a.startMs - b.startMs);
      this.notes = parsed;
      this.refreshKeyCache();
    }
  setEnabled(on) {
    this.enabled = Boolean(on);
    this.group.visible = this.enabled;
    if (!this.enabled) this.hideAll();
  }

  hideAll() {
    for (let i = 0; i < this.pool.length; i++) {
      this.pool[i].visible = false;
    }
    if (this._strikeRail) this._strikeRail.visible = false;
  }

  update(nowMs, dt = 0.016) {
      if (!this.enabled || !this.notes.length || !Number.isFinite(nowMs)) {
        this.hideAll();
        return;
      }

      const arpOn = Boolean(globalThis.arpEnabled);
      const spread = Number(globalThis.arpGlobalSpread) || 0;
      const lenFactor = Number(globalThis.arpGlobalLenFactor) || 1.0;
      const anchor = globalThis.arpAnchor !== undefined ? Number(globalThis.arpAnchor) : 0.8;
      const pattern = Array.isArray(globalThis.arpPattern) ? globalThis.arpPattern : [0, 1, 2];
      const arpSig = `${arpOn}|${spread}|${lenFactor}|${anchor}|${pattern.join(',')}`;
      if (arpSig !== this._lastArpSig) {
        this._lastArpSig = arpSig;
        for (const n of this.notes) {
          const ev = n.evRef;
          const baseSt = n.baseStartMs !== undefined ? n.baseStartMs : n.startMs;
          const baseEnd = n.baseEndMs !== undefined ? n.baseEndMs : n.endMs;
          const baseDur = Math.max(40, baseEnd - baseSt);
          let st = baseSt;
          let dur = baseDur;
          if (ev && typeof ev.mc === 'number') n.mc = Number(ev.mc);
          if (arpOn && ev && ev.tr === 1 && ev.chordRank !== undefined && pattern.length > 0) {
            dur = Math.max(30, baseDur * lenFactor);
            let stepIdx = pattern.indexOf(ev.chordRank);
            if (stepIdx === -1) stepIdx = ev.chordRank % pattern.length;
            if (stepIdx !== -1) {
              const totalArpTime = (pattern.length - 1) * spread;
              const anchorShift = -(anchor * totalArpTime);
              st = st + stepIdx * spread + anchorShift;
            }
          }
          n.startMs = st;
          n.endMs = st + dur;
        }
        this.notes.sort((a, b) => a.startMs - b.startMs);
      }

      if (this._keyInfoCache.size === 0) this.refreshKeyCache();

      this._time += Math.min(0.1, Math.max(0, dt));

      const rad = (this.flowAngleDeg * Math.PI) / 180;
      const cosA = Math.cos(rad);
      const sinA = Math.sin(rad);

      const blackHeight = Math.max(0.15, this._keybedSpan.blackTopY - this._keybedSpan.whiteTopY);
      const deltaZ = this._keybedSpan.blackBackZ - this._keybedSpan.whiteBackZ;

      // White key bars stay flat right at the back of the white keys
      const whiteLayerZ = 0.016 * cosA + 0.008 * sinA;

      // Black key bars are 3D boxes (~1/4" thick) aligned to the black key's played (depressed) height
      const blackThickness = blackHeight * 0.44;
      const playBlackHeight = blackHeight * 0.56;
      const blackStrikeY = this.blackStrikeAtBlackTop ? (playBlackHeight * cosA - deltaZ * sinA) : 0;
      const blackAnchorLocalZ = this.blackStrikeAtBlackTop ? (playBlackHeight * sinA + deltaZ * cosA) : 0;
      const blackLayerZ = blackAnchorLocalZ + 0.5 * blackThickness * (cosA - sinA);

      // Penetrate through the keys when vertical/angled, and stop crisply right at the key when flat (90°)
      const penetrationLocal = cosA > 0.08 ? (blackHeight * 1.1 * cosA) : 0.0;

      this.lookaheadMs = this._computeLookaheadMs();
      const localMaxH = this._getLocalMaxLength();
      const winEnd = nowMs + this.lookaheadMs;
      const unitsPerMs = localMaxH / this.lookaheadMs;
      const penetrationMs = penetrationLocal / Math.max(0.00001, unitsPerMs);
      let used = 0;

      for (let i = 0; i < this.notes.length; i++) {
        const n = this.notes[i];
        if (n.startMs > winEnd) break;
        if (n.endMs <= nowMs - penetrationMs) continue;

        const info = this._keyInfoCache.get(n.mc);
        if (!info) continue;

        const strikeY = info.isWhite ? 0.0 : blackStrikeY;
        const cutoffY = strikeY - penetrationLocal;

        const rawBotY = strikeY + (n.startMs - nowMs) * unitsPerMs;
        const rawTopY = strikeY + (n.endMs - nowMs) * unitsPerMs;

        const visBotY = Math.max(cutoffY, rawBotY);
        const visTopY = Math.min(localMaxH, rawTopY);
        const barH = visTopY - visBotY;
        if (barH <= 0.02) continue;

        const clipBotUnits = penetrationLocal > 0.02 ? Math.max(0, cutoffY - rawBotY) : 0.0;
        const clipTopUnits = Math.max(0, rawTopY - localMaxH);
        const isPlayingNow = n.startMs <= nowMs && n.endMs > nowMs;

        if (used >= this.pool.length) {
          if (this.pool.length < this.maxPoolSize) {
            this._allocPoolMesh();
          } else {
            break;
          }
        }

        const mesh = this.pool[used++];
        const targetGeo = info.isWhite ? this._planeGeo : this._boxGeo;
        if (mesh.geometry !== targetGeo) {
          mesh.geometry = targetGeo;
        }
        const targetSide = info.isWhite ? this.THREE.DoubleSide : this.THREE.FrontSide;
        if (mesh.material.side !== targetSide) {
          mesh.material.side = targetSide;
        }

        const layerZ = info.isWhite ? whiteLayerZ : blackLayerZ;
        mesh.visible = true;
        mesh.scale.set(info.width, barH, info.isWhite ? 1 : blackThickness);
        mesh.position.set(info.x, visBotY + barH * 0.5, layerZ);
        mesh.renderOrder = info.isWhite ? 10 : 11;

        const u = mesh.material.uniforms;
        u.uColorL.value.setHex(info.colorL);
        u.uColorR.value.setHex(info.colorR);
        u.uIsBlack.value = info.isWhite ? 0.0 : 1.0;
        u.uSize.value.set(info.width, barH);
        u.uClipBot.value = clipBotUnits;
        u.uClipTop.value = clipTopUnits;
        u.uPenetrationLen.value = penetrationLocal;
        u.uStrikeFromVisBot.value = strikeY - visBotY;
        u.uPlaying.value = isPlayingNow ? 1.0 : 0.0;
        u.uOpacity.value = this.opacity;
        u.uYBotNorm.value = Math.max(0, Math.min(1, (visBotY - strikeY) / localMaxH));
        u.uYTopNorm.value = Math.max(0, Math.min(1, (visTopY - strikeY) / localMaxH));
        u.uTime.value = this._time;
      }

      for (let j = used; j < this.pool.length; j++) {
        this.pool[j].visible = false;
      }

      if (this._strikeRail) {
        this._strikeRail.visible = used > 0;
      }
    }
  dispose() {
    this.hideAll();
    if (this._planeGeo) {
      this._planeGeo.dispose();
      this._planeGeo = null;
    }
    if (this._boxGeo) {
      this._boxGeo.dispose();
      this._boxGeo = null;
    }
    this.pool.forEach(m => m.material?.dispose?.());
    this.pool = [];
    if (this._strikeRail) {
      this._strikeRail.geometry?.dispose?.();
      this._strikeRailMat?.dispose?.();
      this._strikeRail = null;
      this._strikeRailMat = null;
    }
    if (this.group.parent) this.group.parent.remove(this.group);
  }
}

globalThis.FallingNotes3D = FallingNotes3D;
if (typeof module !== 'undefined' && module.exports) module.exports = FallingNotes3D;