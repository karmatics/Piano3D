/**
 * PianoEffects3D: Optional Three.js key-strike visual effects for Piano3DAsset.
 * Renders pooled GLSL plasma energy plumes, neon strike shockwaves & contact bloom,
 * and a 480-particle twinkling starburst sparkle system synced to exact key positions & colors.
 * Modes: 'off' | 'neon' | 'plasma' | 'sparkles' | 'all'
 */
class PianoEffects3D {
  static MODES = ['off', 'neon', 'plasma', 'sparkles', 'all'];

  static PLASMA_VERT = `
    varying vec2 vUv;
    void main() {
      vUv = uv;
      gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
    }
  `;

  static PLASMA_FRAG = `
    uniform vec3 uColorA;
    uniform vec3 uColorB;
    uniform float uTime;
    uniform float uEnergy;
    uniform float uFlash;
    uniform float uModePlasma;
    uniform float uSeed;

    varying vec2 vUv;

    float hash21(vec2 p) {
      p = fract(p * vec2(123.34, 456.21));
      p += dot(p, p + 45.32);
      return fract(p.x * p.y);
    }

    float noise2(vec2 p) {
      vec2 i = floor(p);
      vec2 f = fract(p);
      f = f * f * (3.0 - 2.0 * f);
      float a = hash21(i);
      float b = hash21(i + vec2(1.0, 0.0));
      float c = hash21(i + vec2(0.0, 1.0));
      float d = hash21(i + vec2(1.0, 1.0));
      return mix(mix(a, b, f.x), mix(c, d, f.x), f.y);
    }

    float fbm(vec2 p) {
      float v = 0.0;
      float amp = 0.5;
      for (int i = 0; i < 4; i++) {
        v += amp * noise2(p);
        p = p * 2.05 + vec2(1.7, 9.2);
        amp *= 0.5;
      }
      return v;
    }

    void main() {
      vec2 uv = vUv;
      float cx = (uv.x - 0.5) * 2.0;
      float y = uv.y;

      vec3 baseCol = mix(uColorA, uColorB, smoothstep(0.35, 0.65, uv.x));

      // Soft bottom-anchored neon aura (always present in neon & plasma modes)
      float bottomMask = smoothstep(0.0, 0.09, y) * (1.0 - smoothstep(0.08, 0.92, y));
      float horizGlow = exp(-cx * cx * 3.4);
      float coreHot = exp(-(cx * cx * 7.5 + (y - 0.14) * (y - 0.14) * 14.0));

      float alpha = 0.0;
      vec3 col = baseCol;

      if (uModePlasma > 0.5) {
        // Rising turbulent electric plasma wisps
        vec2 p = vec2(cx * 2.1 + uSeed, y * 3.6 - uTime * 3.8);
        float q1 = fbm(p);
        float q2 = fbm(p * 1.6 + vec2(q1 * 1.8, -uTime * 2.2));
        float ridge = 1.0 - abs(q2 * 2.0 - 1.0);
        ridge = pow(clamp(ridge, 0.0, 1.0), 2.2);

        float taper = mix(1.0, 0.18, y);
        float plumeShape = exp(-pow(cx / max(0.22, taper), 2.0) * 2.6) * bottomMask;
        float plasma = plumeShape * (0.45 + 0.95 * ridge);

        // Hot white-tinted plasma filaments + electric strike surge
        vec3 hotCol = mix(baseCol, vec3(1.0), 0.72);
        col = mix(baseCol * 1.15, hotCol, clamp(ridge * 0.68 + coreHot * 0.75 + uFlash * 0.45, 0.0, 1.0));
        alpha = clamp((plasma * 0.88 + coreHot * (0.65 + uFlash * 0.55)) * uEnergy, 0.0, 0.98);
      } else {
        // Sleek pure neon bloom without plasma turbulence
        float neonShape = horizGlow * (1.0 - smoothstep(0.0, 0.65, y)) * smoothstep(0.0, 0.06, y);
        col = mix(baseCol * 1.2, vec3(1.0), clamp(coreHot * 0.65 + uFlash * 0.4, 0.0, 1.0));
        alpha = clamp((neonShape * 0.68 + coreHot * (0.72 + uFlash * 0.5)) * uEnergy, 0.0, 0.95);
      }

      if (alpha < 0.01) discard;
      gl_FragColor = vec4(col * (1.0 + uFlash * 0.55), alpha);
    }
  `;

  static RING_VERT = `
    varying vec2 vUv;
    void main() {
      vUv = uv;
      gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
    }
  `;

  static RING_FRAG = `
    uniform vec3 uColor;
    uniform float uProgress;
    uniform float uIntensity;
    varying vec2 vUv;
    void main() {
      vec2 p = (vUv - 0.5) * 2.0;
      float r = length(p);
      float targetR = mix(0.18, 0.94, uProgress);
      float width = mix(0.18, 0.06, uProgress);
      float ring = exp(-pow((r - targetR) / max(0.02, width), 2.0));
      float innerGlow = exp(-r * r * 7.0) * (1.0 - uProgress);
      float fade = (1.0 - uProgress) * (1.0 - uProgress);
      float alpha = clamp((ring * 0.85 + innerGlow * 0.55) * fade * uIntensity, 0.0, 0.95);
      if (alpha < 0.01) discard;
      vec3 col = mix(uColor, vec3(1.0), clamp(ring * 0.55 + innerGlow * 0.4, 0.0, 1.0));
      gl_FragColor = vec4(col, alpha);
    }
  `;

  static SPARK_VERT = `
    attribute vec3 aColor;
    attribute float aSize;
    attribute float aAlpha;
    attribute float aTwinkle;

    uniform float uPixelRatio;
    uniform float uScaleRef;

    varying vec3 vColor;
    varying float vAlpha;
    varying float vTwinkle;

    void main() {
      vColor = aColor;
      vAlpha = aAlpha;
      vTwinkle = aTwinkle;
      vec4 mvPos = modelViewMatrix * vec4(position, 1.0);
      gl_Position = projectionMatrix * mvPos;
      float dist = max(0.25, -mvPos.z);
      gl_PointSize = clamp(aSize * uScaleRef * uPixelRatio * (180.0 / dist), 0.0, 48.0);
    }
  `;

  static SPARK_FRAG = `
    varying vec3 vColor;
    varying float vAlpha;
    varying float vTwinkle;

    void main() {
      if (vAlpha <= 0.01) discard;
      vec2 p = (gl_PointCoord - 0.5) * 2.0;
      float d = length(p);
      if (d > 1.0) discard;

      // Crisp 4-point starburst sparkle + bright glowing core
      float core = exp(-d * d * 8.5);
      float spikeH = exp(-abs(p.y) * 9.0) * exp(-abs(p.x) * 2.6);
      float spikeV = exp(-abs(p.x) * 9.0) * exp(-abs(p.y) * 2.6);
      float star = clamp(core + (spikeH + spikeV) * 0.72, 0.0, 1.0);

      float alpha = star * vAlpha * vTwinkle;
      if (alpha < 0.01) discard;
      vec3 col = mix(vColor * 1.25, vec3(1.0), clamp(core * 0.85, 0.0, 1.0));
      gl_FragColor = vec4(col, alpha);
    }
  `;

  constructor(pianoAsset, opts = {}) {
    this.piano = pianoAsset;
    this.THREE = pianoAsset?.THREE || globalThis.THREE;
    this.mode = PianoEffects3D.MODES.includes(opts.mode) ? opts.mode : 'all';
    this.intensity = opts.intensity !== undefined ? Number(opts.intensity) : 1.0;

    this.group = new this.THREE.Group();
    this.group.name = 'PianoEffects3D';

    this._time = 0;
    this._activeKeys = new Map(); // midi -> { held, energy, flash, colorA, colorB, x, y, z, width, isWhite, seed, emitAccum }
    this._plumePool = [];
    this._ringPool = [];
    this._activeRings = [];
    this._tmpScale = new this.THREE.Vector3(1, 1, 1);

    // Sparkle particle pool (zero runtime allocations)
    this._maxSparks = opts.maxSparks || 480;
    this._sparkCursor = 0;
    this._sparks = [];
    this._sparkGeo = null;
    this._sparkMat = null;
    this._sparkPoints = null;

    this._plumeGeo = null;
    this._ringGeo = null;

    this._buildPools();
    if (this.piano && this.piano.innerGroup) {
      this.piano.innerGroup.add(this.group);
    }
    this.group.visible = this.mode !== 'off';
  }

  _buildPools() {
    const THREE = this.THREE;
    if (!THREE) return;

    // Crossed upright + angled plane geometry for volumetric-looking plasma plumes from any orbit angle
    this._plumeGeo = new THREE.PlaneGeometry(1, 1);
    this._plumeGeo.translate(0, 0.5, 0);

    const plumePoolSize = 36;
    for (let i = 0; i < plumePoolSize; i++) {
      const mat = new THREE.ShaderMaterial({
        vertexShader: PianoEffects3D.PLASMA_VERT,
        fragmentShader: PianoEffects3D.PLASMA_FRAG,
        transparent: true,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
        side: THREE.DoubleSide,
        uniforms: {
          uColorA: { value: new THREE.Color('#38bdf8') },
          uColorB: { value: new THREE.Color('#38bdf8') },
          uTime: { value: 0 },
          uEnergy: { value: 0 },
          uFlash: { value: 0 },
          uModePlasma: { value: 1.0 },
          uSeed: { value: i * 1.37 }
        }
      });

      const holder = new THREE.Group();
      holder.visible = false;

      const frontPlane = new THREE.Mesh(this._plumeGeo, mat);
      frontPlane.renderOrder = 14;
      frontPlane.frustumCulled = false;

      const crossPlane = new THREE.Mesh(this._plumeGeo, mat);
      crossPlane.rotation.y = Math.PI * 0.5;
      crossPlane.scale.set(0.65, 0.92, 1);
      crossPlane.renderOrder = 14;
      crossPlane.frustumCulled = false;

      holder.add(frontPlane, crossPlane);
      this.group.add(holder);
      this._plumePool.push({ holder, mat });
    }

    // Expanding neon shockwave rings on the keybed plane
    this._ringGeo = new THREE.PlaneGeometry(1, 1);
    this._ringGeo.rotateX(-Math.PI / 2);

    const ringPoolSize = 28;
    for (let i = 0; i < ringPoolSize; i++) {
      const mat = new THREE.ShaderMaterial({
        vertexShader: PianoEffects3D.RING_VERT,
        fragmentShader: PianoEffects3D.RING_FRAG,
        transparent: true,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
        side: THREE.DoubleSide,
        uniforms: {
          uColor: { value: new THREE.Color('#38bdf8') },
          uProgress: { value: 1.0 },
          uIntensity: { value: 1.0 }
        }
      });
      const mesh = new THREE.Mesh(this._ringGeo, mat);
      mesh.visible = false;
      mesh.renderOrder = 13;
      mesh.frustumCulled = false;
      this.group.add(mesh);
      this._ringPool.push({ mesh, mat, active: false, age: 0, dur: 0.48, baseSize: 1.8 });
    }

    // Sparkle particle buffers
    const N = this._maxSparks;
    const pos = new Float32Array(N * 3);
    const col = new Float32Array(N * 3);
    const size = new Float32Array(N);
    const alpha = new Float32Array(N);
    const twinkle = new Float32Array(N);

    for (let i = 0; i < N; i++) {
      this._sparks.push({
        alive: false,
        age: 0,
        life: 1,
        x: 0, y: 0, z: 0,
        vx: 0, vy: 0, vz: 0,
        r: 1, g: 1, b: 1,
        baseSize: 0.14,
        phase: Math.random() * Math.PI * 2,
        freq: 7 + Math.random() * 9
      });
    }

    this._sparkGeo = new THREE.BufferGeometry();
    this._sparkGeo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    this._sparkGeo.setAttribute('aColor', new THREE.BufferAttribute(col, 3));
    this._sparkGeo.setAttribute('aSize', new THREE.BufferAttribute(size, 1));
    this._sparkGeo.setAttribute('aAlpha', new THREE.BufferAttribute(alpha, 1));
    this._sparkGeo.setAttribute('aTwinkle', new THREE.BufferAttribute(twinkle, 1));

    this._sparkMat = new THREE.ShaderMaterial({
      vertexShader: PianoEffects3D.SPARK_VERT,
      fragmentShader: PianoEffects3D.SPARK_FRAG,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      uniforms: {
        uPixelRatio: { value: Math.min(window.devicePixelRatio || 1, 2) },
        uScaleRef: { value: 0.02 }
      }
    });

    this._sparkPoints = new THREE.Points(this._sparkGeo, this._sparkMat);
    this._sparkPoints.name = 'PianoSparklesPoints';
    this._sparkPoints.frustumCulled = false;
    this._sparkPoints.renderOrder = 15;
    this.group.add(this._sparkPoints);
  }

  setMode(mode) {
    const next = PianoEffects3D.MODES.includes(mode) ? mode : 'all';
    this.mode = next;
    this.group.visible = next !== 'off';
    if (next === 'off') {
      this.clear();
    }
    return this.mode;
  }

  cycleMode() {
    const idx = (PianoEffects3D.MODES.indexOf(this.mode) + 1) % PianoEffects3D.MODES.length;
    return this.setMode(PianoEffects3D.MODES[idx]);
  }

  setIntensity(val) {
    this.intensity = Math.max(0.2, Math.min(2.0, Number(val) || 1.0));
    return this.intensity;
  }

  _getKeyStrikeInfo(midiCode) {
    const fn = this.piano?.fallingNotes;
    if (fn) {
      if (fn._keyInfoCache.size === 0) fn.refreshKeyCache();
      const info = fn._keyInfoCache.get(Number(midiCode));
      const sp = fn._keybedSpan;
      if (info && sp) {
        const y = info.isWhite ? sp.whiteTopY + 0.04 : sp.blackTopY + 0.04;
        const z = (info.isWhite ? sp.whiteBackZ : sp.blackBackZ) + 0.25;
        return {
          x: info.x,
          y,
          z,
          width: info.width,
          isWhite: info.isWhite,
          colorA: info.colorL,
          colorB: info.colorR
        };
      }
    }
    return null;
  }

  onNoteToggle(midiCode, turnOn) {
    if (this.mode === 'off') return;
    const mc = Number(midiCode);
    if (!Number.isFinite(mc)) return;

    if (turnOn) {
      const info = this._getKeyStrikeInfo(mc);
      if (!info) return;

      let state = this._activeKeys.get(mc);
      const wasHeld = Boolean(state && state.held);
      if (!state) {
        state = {
          held: true,
          energy: 0.9,
          flash: 1.0,
          seed: (mc * 1.618) % 17.0,
          emitAccum: 0,
          ...info
        };
        this._activeKeys.set(mc, state);
      } else {
        Object.assign(state, info);
        state.held = true;
        state.energy = 1.0;
        if (!wasHeld) state.flash = 1.0;
      }

      if (!wasHeld) {
        this._triggerStrikeBurst(state);
      }
    } else {
      const state = this._activeKeys.get(mc);
      if (state) {
        state.held = false;
      }
    }
  }

  _triggerStrikeBurst(st) {
    const wantsRing = this.mode === 'neon' || this.mode === 'plasma' || this.mode === 'all';
    const wantsSparks = this.mode === 'sparkles' || this.mode === 'all';

    if (wantsRing) {
      const slot = this._ringPool.find(r => !r.active) || this._ringPool[0];
      if (slot) {
        slot.active = true;
        slot.age = 0;
        slot.dur = 0.42;
        slot.baseSize = st.width * 2.5;
        slot.mesh.position.set(st.x, st.y + 0.02, st.z + 0.15);
        slot.mesh.scale.setScalar(slot.baseSize);
        slot.mesh.visible = true;
        slot.mat.uniforms.uColor.value.setHex(st.colorA);
        slot.mat.uniforms.uProgress.value = 0;
        slot.mat.uniforms.uIntensity.value = Math.min(1.8, this.intensity);
      }
    }

    if (wantsSparks) {
      const count = Math.round(14 * Math.min(1.6, this.intensity));
      this._spawnSparks(st, count, 1.0);
    }
  }

  _spawnSparks(st, count, speedMul = 1.0) {
    const THREE = this.THREE;
    const cA = new THREE.Color(st.colorA);
    const cB = new THREE.Color(st.colorB);
    const rad = ((this.piano?.fallingNotes?.flowAngleDeg || 0) * Math.PI) / 180;
    const dirY = Math.cos(rad);
    const dirZ = -Math.sin(rad);

    for (let i = 0; i < count; i++) {
      const p = this._sparks[this._sparkCursor];
      this._sparkCursor = (this._sparkCursor + 1) % this._maxSparks;

      const mixT = Math.random();
      p.alive = true;
      p.age = 0;
      p.life = 0.48 + Math.random() * 0.72;
      p.x = st.x + (Math.random() - 0.5) * st.width * 0.95;
      p.y = st.y + Math.random() * 0.18;
      p.z = st.z + (Math.random() - 0.5) * 0.45;

      const burstSpeed = (4.2 + Math.random() * 6.8) * speedMul;
      p.vx = (Math.random() - 0.5) * 3.2;
      p.vy = (dirY * 0.85 + 0.25) * burstSpeed + Math.random() * 2.4;
      p.vz = dirZ * burstSpeed * 0.85 + (Math.random() - 0.5) * 2.2;

      p.r = cA.r + (cB.r - cA.r) * mixT;
      p.g = cA.g + (cB.g - cA.g) * mixT;
      p.b = cA.b + (cB.b - cA.b) * mixT;
      p.baseSize = (0.12 + Math.random() * 0.18) * Math.min(1.5, 0.75 + this.intensity * 0.35);
      p.phase = Math.random() * Math.PI * 2;
      p.freq = 8 + Math.random() * 10;
    }
  }

  clear() {
    this._activeKeys.clear();
    for (const p of this._plumePool) p.holder.visible = false;
    for (const r of this._ringPool) {
      r.active = false;
      r.mesh.visible = false;
    }
    const alphaAttr = this._sparkGeo?.attributes?.aAlpha;
    for (let i = 0; i < this._sparks.length; i++) {
      this._sparks[i].alive = false;
      if (alphaAttr) alphaAttr.setX(i, 0);
    }
    if (alphaAttr) alphaAttr.needsUpdate = true;
  }

  update(dt = 0.016) {
    if (this.mode === 'off') return;
    const safeDt = Math.min(0.06, Math.max(0.001, dt));
    this._time += safeDt;

    const showPlumes = this.mode === 'neon' || this.mode === 'plasma' || this.mode === 'all';
    const isPlasma = this.mode === 'plasma' || this.mode === 'all';
    const wantsSparks = this.mode === 'sparkles' || this.mode === 'all';

    // Sync world scale so sparkle point sizes look identical in standalone & Workshop
    if (this.piano?.innerGroup && this._sparkMat) {
      this.piano.innerGroup.getWorldScale(this._tmpScale);
      const s = Math.max(0.002, (Math.abs(this._tmpScale.x) + Math.abs(this._tmpScale.y)) * 0.5);
      this._sparkMat.uniforms.uScaleRef.value = s * 1.45;
    }

    const flowRad = ((this.piano?.fallingNotes?.flowAngleDeg || 0) * Math.PI) / 180;
    // Slightly tilt plasma plumes along the note flow direction (subtle tilt so they look anchored to keys)
    const plumeTiltX = -flowRad * 0.55;

    let plumeIdx = 0;
    const toDelete = [];

    this._activeKeys.forEach((st, mc) => {
      if (st.held) {
        st.energy = Math.min(1.0, st.energy + safeDt * 8.0);
        st.flash = Math.max(0, st.flash - safeDt * 4.5);
        if (wantsSparks) {
          st.emitAccum += safeDt * (9.0 * this.intensity);
          if (st.emitAccum >= 1.0) {
            const n = Math.floor(st.emitAccum);
            st.emitAccum -= n;
            this._spawnSparks(st, Math.min(3, n), 0.72);
          }
        }
      } else {
        st.energy = Math.max(0, st.energy - safeDt * 4.8);
        st.flash = Math.max(0, st.flash - safeDt * 6.0);
        if (st.energy <= 0.01) {
          toDelete.push(mc);
          return;
        }
      }

      if (showPlumes && plumeIdx < this._plumePool.length) {
        const slot = this._plumePool[plumeIdx++];
        const plumeW = st.width * (isPlasma ? 2.1 : 1.75);
        const plumeH = st.width * (isPlasma ? 3.8 : 2.2) * (0.75 + 0.35 * this.intensity);
        slot.holder.visible = true;
        slot.holder.position.set(st.x, st.y - 0.08, st.z + 0.08);
        slot.holder.rotation.set(plumeTiltX, 0, 0);
        slot.holder.scale.set(plumeW, plumeH, plumeW);

        const u = slot.mat.uniforms;
        u.uColorA.value.setHex(st.colorA);
        u.uColorB.value.setHex(st.colorB);
        u.uTime.value = this._time;
        u.uEnergy.value = st.energy * Math.min(1.45, this.intensity);
        u.uFlash.value = st.flash;
        u.uModePlasma.value = isPlasma ? 1.0 : 0.0;
        u.uSeed.value = st.seed;
      }
    });

    for (const mc of toDelete) this._activeKeys.delete(mc);
    for (let i = plumeIdx; i < this._plumePool.length; i++) {
      this._plumePool[i].holder.visible = false;
    }

    // Update expanding neon strike rings
    for (const r of this._ringPool) {
      if (!r.active) continue;
      r.age += safeDt;
      const p = r.age / r.dur;
      if (p >= 1.0) {
        r.active = false;
        r.mesh.visible = false;
      } else {
        r.mat.uniforms.uProgress.value = p;
        const grow = 1.0 + p * 0.85;
        r.mesh.scale.setScalar(r.baseSize * grow);
      }
    }

    // Update sparkle particle buffers
    if (this._sparkGeo) {
      const posAttr = this._sparkGeo.attributes.position;
      const colAttr = this._sparkGeo.attributes.aColor;
      const sizeAttr = this._sparkGeo.attributes.aSize;
      const alphaAttr = this._sparkGeo.attributes.aAlpha;
      const twkAttr = this._sparkGeo.attributes.aTwinkle;

      let anyAlive = false;
      for (let i = 0; i < this._sparks.length; i++) {
        const s = this._sparks[i];
        if (!s.alive) {
          if (alphaAttr.getX(i) !== 0) alphaAttr.setX(i, 0);
          continue;
        }
        s.age += safeDt;
        if (s.age >= s.life) {
          s.alive = false;
          alphaAttr.setX(i, 0);
          continue;
        }
        anyAlive = true;

        // Gentle upward float + air drag + subtle organic swirl
        const swirl = Math.sin(this._time * 5.0 + s.phase) * 1.4;
        s.vx = s.vx * (1 - safeDt * 1.8) + swirl * safeDt;
        s.vy = s.vy * (1 - safeDt * 1.2) - 1.6 * safeDt;
        s.vz = s.vz * (1 - safeDt * 1.6);

        s.x += s.vx * safeDt;
        s.y += s.vy * safeDt;
        s.z += s.vz * safeDt;

        const normAge = s.age / s.life;
        const fade = normAge < 0.12 ? (normAge / 0.12) : Math.pow(1.0 - normAge, 1.4);
        const twk = 0.55 + 0.45 * Math.sin(this._time * s.freq + s.phase);

        posAttr.setXYZ(i, s.x, s.y, s.z);
        colAttr.setXYZ(i, s.r, s.g, s.b);
        sizeAttr.setX(i, s.baseSize * (1.0 - normAge * 0.45));
        alphaAttr.setX(i, fade * Math.min(1.4, this.intensity));
        twkAttr.setX(i, twk);
      }

      if (anyAlive || this._hadAliveSparks) {
        posAttr.needsUpdate = true;
        colAttr.needsUpdate = true;
        sizeAttr.needsUpdate = true;
        alphaAttr.needsUpdate = true;
        twkAttr.needsUpdate = true;
      }
      this._hadAliveSparks = anyAlive;
    }
  }

  dispose() {
    this.clear();
    if (this._plumeGeo) { this._plumeGeo.dispose(); this._plumeGeo = null; }
    if (this._ringGeo) { this._ringGeo.dispose(); this._ringGeo = null; }
    this._plumePool.forEach(p => p.mat?.dispose?.());
    this._plumePool = [];
    this._ringPool.forEach(r => r.mat?.dispose?.());
    this._ringPool = [];
    if (this._sparkGeo) { this._sparkGeo.dispose(); this._sparkGeo = null; }
    if (this._sparkMat) { this._sparkMat.dispose(); this._sparkMat = null; }
    if (this.group.parent) this.group.parent.remove(this.group);
  }
}

globalThis.PianoEffects3D = PianoEffects3D;
if (typeof module !== 'undefined' && module.exports) module.exports = PianoEffects3D;