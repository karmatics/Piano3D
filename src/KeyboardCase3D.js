/**
 * KeyboardCase3D: Handcrafted satin-gloss walnut wood (and matte dark) 3D keyboard enclosure.
 * Uses a 3D object-space procedural walnut shader for true face grain, bevel/slanted scarf grain,
 * and cross-cut end grain with zero UV seams or wavy sine stripes.
 */
class KeyboardCase3D {
  static STYLES = ['wood', 'dark', 'none'];

  static DEFAULT_WOOD_PARAMS = {
    lightColor: '#5f2702',
    darkColor: '#3a1e0d',
    poreColor: '#3e1e0e',
    ringScale: 10.75,
    ringSharpness: 0.41,
    warp: 0.14,
    grainContrast: 0.70,
    poreAmount: 0.84,
    endDarken: 0.56,
    endRough: 0.95,
    baseRough: 0.26,
    clearcoat: 0.82,
    clearcoatRoughness: 0.28
  };

  static build(THREE, keybedBox, opts = {}) {
          const style = (opts.style || 'wood').toLowerCase();
          const group = new THREE.Group();
          group.name = 'KeyboardCase3D';
          if (style === 'none' || !keybedBox || keybedBox.isEmpty()) return group;

          const midiPanel = opts.midiPanel || 'none';
          const hasSlantedMidi = style !== 'flat' && midiPanel !== 'none' && Boolean(opts.panelBuilder);
          const dims = KeyboardCase3D._computeDims(keybedBox, style, { hasSlantedMidi });
          const matTheme = style === 'flat' ? (opts.theme === 'dark' ? 'dark' : 'wood') : style;
          const mats = KeyboardCase3D._createMaterials(THREE, matTheme, dims);

          if (style === 'flat') {
            group.add(KeyboardCase3D._buildFlatChassis(THREE, mats, dims));
            group.add(KeyboardCase3D._buildFlatEndCheeks(THREE, mats, dims));
          } else {
            const chassis = KeyboardCase3D._buildChassis(THREE, mats, dims);
            const cheeks = KeyboardCase3D._buildEndCheeks(THREE, mats, dims);
            const consoleDeck = hasSlantedMidi
              ? KeyboardCase3D._buildSlantedMidiConsole(THREE, mats, dims, opts)
              : KeyboardCase3D._buildModWheelDeck(THREE, mats, dims);

            const retractables = [];
            if (chassis.userData.retractGroup) retractables.push(chassis.userData.retractGroup);
            if (cheeks.userData.retractGroup) retractables.push(cheeks.userData.retractGroup);

            // Only show the 3 legacy rear knobs when NOT using the integrated MIDI console panel
            if (!hasSlantedMidi) {
              const knobs = KeyboardCase3D._buildKnobs(THREE, mats, dims);
              if (chassis.userData.retractGroup) {
                chassis.userData.retractGroup.add(knobs);
              } else {
                group.add(knobs);
              }
            }

            group.add(chassis, cheeks, consoleDeck);
            group.userData.retractables = retractables;
            group.userData.retractDropY = Math.max(0.01, dims.deckTopY - (dims.whiteTopY - dims.kbD * 0.015));
            group.userData.rearClearance = 0;
          }

          if (opts.showLegs) {
            group.add(KeyboardCase3D._buildLegs(THREE, mats, dims));
          }

          group.userData.caseDims = dims;
          group.userData.caseStyle = style;
          group.userData.midiPanel = midiPanel;

          if (opts.rearClearance) {
            KeyboardCase3D.setRearClearance(group, opts.rearClearance);
          }
          return group;
        }

  static _computeDims(box, style = 'wood', opts = {}) {
        const isFlat = style === 'flat';
        const hasSlantedMidi = Boolean(opts.hasSlantedMidi) && !isFlat;
        const kbW = Math.max(0.1, box.max.x - box.min.x);
        const kbD = Math.max(0.05, box.max.z - box.min.z);
        const cheekW = kbD * (isFlat ? 0.11 : (hasSlantedMidi ? 0.095 : 0.15));
        const dividerW = hasSlantedMidi ? kbD * 0.048 : 0;

        const keyBottomY = box.min.y;
        const whiteTopY = Math.max(box.min.y + kbD * 0.08, 0);
        const keyTopY = box.max.y;

        const panH = kbD * (isFlat ? 0.12 : 0.14);
        const panBottomY = keyBottomY - panH;
        const panTopY = panBottomY + panH;
        const frontLipD = kbD * (isFlat ? 0.075 : 0.095);
        const frontZ = box.max.z + frontLipD;
        const rearDeckD = kbD * (isFlat ? 0.14 : 0.56);
        const backZ = box.min.z - rearDeckD;
        const totalD = frontZ - backZ;
        const deckTopY = isFlat ? (whiteTopY - kbD * 0.015) : (keyTopY + kbD * 0.13);

        // Point A: exact front edge of the rear deck above keys (flush height = deckTopY)
        const slantFrontY = Math.max(panTopY + kbD * 0.04, whiteTopY - kbD * 0.065);
        const slantRearY = deckTopY;
        const slantFrontZ = frontZ;
        const slantRearZ = box.min.z - kbD * 0.015;

        // Match left console width tightly to the slanted panel aspect ratio (1952 / 2143) so zero excess wood remains on the left
        let modDeckW = isFlat ? 0 : kbD * 0.48;
        if (hasSlantedMidi) {
          const slopeLen = Math.hypot(slantFrontZ - slantRearZ, slantRearY - slantFrontY);
          const panelWFit = slopeLen * (1952 / 2143) * 0.87;
          modDeckW = dividerW + panelWFit;
        }

        const leftKeyX = box.min.x;
        const rightKeyX = box.max.x;
        const innerLeftX = leftKeyX - modDeckW;
        const innerRightX = rightKeyX;
        const innerW = innerRightX - innerLeftX;
        const outerLeftX = innerLeftX - cheekW;
        const outerRightX = innerRightX + cheekW;
        const totalW = outerRightX - outerLeftX;
        const cx = (outerLeftX + outerRightX) * 0.5;
        const innerCx = (innerLeftX + innerRightX) * 0.5;

        return {
          kbW, kbD, cheekW, dividerW, modDeckW, hasSlantedMidi,
          leftKeyX, rightKeyX, innerLeftX, innerRightX, innerW,
          outerLeftX, outerRightX, totalW, cx, innerCx,
          keyBottomY, whiteTopY, keyTopY,
          panH, panBottomY,
          frontLipD, frontZ, rearDeckD, backZ, totalD, deckTopY,
          slantFrontY, slantRearY, slantFrontZ, slantRearZ,
          keyBackZ: box.min.z,
          keyFrontZ: box.max.z
        };
      }
  static makeProceduralWalnutMaterial(THREE, grainAxis = 'x', scaleRef = 6.0, boardSeed = [0, 0, 0], overrides = {}) {
    const p = Object.assign({}, KeyboardCase3D.DEFAULT_WOOD_PARAMS, overrides || {});
    const MatClass = THREE.MeshPhysicalMaterial || THREE.MeshStandardMaterial;
    const matOpts = {
      name: overrides.name || `Walnut3D_${grainAxis}`,
      color: 0xffffff,
      roughness: Number(p.baseRough),
      metalness: 0.02,
      envMapIntensity: 1.1,
      side: overrides.doubleSide ? THREE.DoubleSide : THREE.FrontSide
    };
    if (THREE.MeshPhysicalMaterial) {
      matOpts.clearcoat = Number(p.clearcoat);
      matOpts.clearcoatRoughness = Number(p.clearcoatRoughness);
    }
    const mat = new MatClass(matOpts);

    const axisVec = grainAxis === 'z'
      ? new THREE.Vector3(0, 0, 1)
      : (grainAxis === 'y' ? new THREE.Vector3(0, 1, 0) : new THREE.Vector3(1, 0, 0));

    const uniforms = {
      uWoodAxis: { value: axisVec },
      uWoodInvScale: { value: 1.0 / Math.max(0.02, scaleRef) },
      uWoodOffset: { value: new THREE.Vector3(boardSeed[0] || 0, boardSeed[1] || 0, boardSeed[2] || 0) },
      uWoodLight: { value: new THREE.Color(p.lightColor) },
      uWoodDark: { value: new THREE.Color(p.darkColor) },
      uWoodPoreColor: { value: new THREE.Color(p.poreColor) },
      uWoodRingScale: { value: Number(p.ringScale) },
      uWoodRingSharpness: { value: Number(p.ringSharpness) },
      uWoodWarp: { value: Number(p.warp) },
      uWoodContrast: { value: Number(p.grainContrast) },
      uWoodPoreAmount: { value: Number(p.poreAmount) },
      uWoodEndDarken: { value: Number(p.endDarken) },
      uWoodEndRough: { value: Number(p.endRough) },
      uWoodBaseRough: { value: Number(p.baseRough) }
    };

    mat.customProgramCacheKey = () => 'piano3d-walnut-3d-v1';
    mat.onBeforeCompile = (shader) => {
      Object.assign(shader.uniforms, uniforms);

      shader.vertexShader = shader.vertexShader
        .replace('#include <common>', `
          #include <common>
          varying vec3 vWoodPos;
          varying vec3 vWoodNormal;
        `)
        .replace('#include <begin_vertex>', `
          #include <begin_vertex>
          vWoodPos = position;
          vWoodNormal = normal;
        `);

      shader.fragmentShader = shader.fragmentShader
        .replace('#include <common>', `
          #include <common>
          varying vec3 vWoodPos;
          varying vec3 vWoodNormal;
          uniform vec3 uWoodAxis;
          uniform float uWoodInvScale;
          uniform vec3 uWoodOffset;
          uniform vec3 uWoodLight;
          uniform vec3 uWoodDark;
          uniform vec3 uWoodPoreColor;
          uniform float uWoodRingScale;
          uniform float uWoodRingSharpness;
          uniform float uWoodWarp;
          uniform float uWoodContrast;
          uniform float uWoodPoreAmount;
          uniform float uWoodEndDarken;
          uniform float uWoodEndRough;
          uniform float uWoodBaseRough;

          float woodHash31(vec3 p) {
            p = fract(p * 0.1031);
            p += dot(p, p.yzx + 33.33);
            return fract((p.x + p.y) * p.z);
          }

          float woodNoise3(vec3 p) {
            vec3 i = floor(p);
            vec3 f = fract(p);
            f = f * f * (3.0 - 2.0 * f);
            float n000 = woodHash31(i + vec3(0.0, 0.0, 0.0));
            float n100 = woodHash31(i + vec3(1.0, 0.0, 0.0));
            float n010 = woodHash31(i + vec3(0.0, 1.0, 0.0));
            float n110 = woodHash31(i + vec3(1.0, 1.0, 0.0));
            float n001 = woodHash31(i + vec3(0.0, 0.0, 1.0));
            float n101 = woodHash31(i + vec3(1.0, 0.0, 1.0));
            float n011 = woodHash31(i + vec3(0.0, 1.0, 1.0));
            float n111 = woodHash31(i + vec3(1.0, 1.0, 1.0));
            float nx00 = mix(n000, n100, f.x);
            float nx10 = mix(n010, n110, f.x);
            float nx01 = mix(n001, n101, f.x);
            float nx11 = mix(n011, n111, f.x);
            float nxy0 = mix(nx00, nx10, f.y);
            float nxy1 = mix(nx01, nx11, f.y);
            return mix(nxy0, nxy1, f.z);
          }

          float woodFbm(vec3 p) {
            float v = 0.0;
            float a = 0.5;
            for (int i = 0; i < 4; i++) {
              v += a * woodNoise3(p);
              p = p * 2.03 + vec3(13.7, 7.1, 19.3);
              a *= 0.5;
            }
            return v;
          }
        `)
        .replace('#include <color_fragment>', `
          #include <color_fragment>
          vec3 wn = normalize(vWoodNormal);
          float absDot = abs(dot(wn, normalize(uWoodAxis)));
          float woodEndFactor = smoothstep(0.38, 0.92, absDot);

          vec3 sp = vWoodPos * uWoodInvScale + uWoodOffset;
          vec3 lVec;
          if (uWoodAxis.z > 0.5) {
            lVec = vec3(sp.x, sp.y, sp.z);
          } else if (uWoodAxis.y > 0.5) {
            lVec = vec3(sp.x, sp.z, sp.y);
          } else {
            lVec = vec3(sp.z, sp.y, sp.x);
          }

          vec2 pithOffset = vec2(0.35, -0.45);
          vec2 crossPos = lVec.xy - pithOffset;
          float radialDist = length(crossPos);

          float warpField = (woodFbm(vec3(lVec.xy * 2.2, lVec.z * 0.42)) - 0.5) * uWoodWarp;
          float microIrreg = (woodNoise3(vec3(lVec.xy * 7.5, lVec.z * 1.4)) - 0.5) * 0.055;

          float ringPhase = fract((radialDist + warpField + microIrreg) * uWoodRingScale);
          float sharp = clamp(uWoodRingSharpness, 0.04, 0.75);
          float woodRing = smoothstep(0.0, 0.08, ringPhase) * (1.0 - smoothstep(0.08, 0.08 + sharp, ringPhase));
          float subRing = 0.25 * smoothstep(0.42, 0.55, ringPhase) * (1.0 - smoothstep(0.55, 0.74, ringPhase));
          float ringTone = clamp((woodRing + subRing) * uWoodContrast, 0.0, 1.0);

          float plankShade = 0.88 + 0.24 * woodFbm(vec3(lVec.xy * 1.4, lVec.z * 0.16));

          float facePoreNoise = woodNoise3(vec3(lVec.xy * 75.0, lVec.z * 5.2));
          float facePore = smoothstep(0.70, 0.90, facePoreNoise);
          float endPoreNoise = woodNoise3(vec3(lVec.xy * 95.0, lVec.z * 95.0));
          float endPore = smoothstep(0.64, 0.86, endPoreNoise);

          float rayAngle = atan(crossPos.y, crossPos.x);
          float rays = smoothstep(0.76, 0.95, woodNoise3(vec3(rayAngle * 36.0, radialDist * 6.0, lVec.z * 12.0))) * 0.22;

          float woodPore = mix(facePore, max(endPore, rays), woodEndFactor) * uWoodPoreAmount;

          vec3 woodCol = mix(uWoodLight, uWoodDark, ringTone) * plankShade;
          woodCol = mix(woodCol, uWoodPoreColor, clamp(woodPore, 0.0, 0.92));

          woodCol *= mix(1.0, 1.0 - uWoodEndDarken, woodEndFactor);
          diffuseColor.rgb = woodCol;
        `)
        .replace('#include <roughnessmap_fragment>', `
          #include <roughnessmap_fragment>
          roughnessFactor = clamp(mix(uWoodBaseRough, uWoodEndRough, woodEndFactor) + woodPore * 0.26 + woodRing * 0.05, 0.06, 0.95);
        `);
    };

    return mat;
  }

  static _createMaterials(THREE, style, dims) {
    const isWood = style === 'wood';
    if (isWood) {
      const kbD = dims?.kbD || 6.0;
      return {
        bodyX: KeyboardCase3D.makeProceduralWalnutMaterial(THREE, 'x', kbD, [0.4, 0.2, 0.7]),
        bodyZ: KeyboardCase3D.makeProceduralWalnutMaterial(THREE, 'z', kbD, [1.9, 0.6, 0.3]),
        cheekL: KeyboardCase3D.makeProceduralWalnutMaterial(THREE, 'z', kbD, [3.1, 0.9, 1.2]),
        cheekR: KeyboardCase3D.makeProceduralWalnutMaterial(THREE, 'z', kbD, [7.4, 1.7, 2.8]),
        legY: KeyboardCase3D.makeProceduralWalnutMaterial(THREE, 'y', kbD, [5.2, 0.4, 4.1]),
        recess: new THREE.MeshStandardMaterial({ color: 0x0e0f12, roughness: 0.72, metalness: 0.18 }),
        knob: new THREE.MeshStandardMaterial({ color: 0x16181d, roughness: 0.32, metalness: 0.45 }),
        knobCap: new THREE.MeshStandardMaterial({ color: 0x262932, roughness: 0.24, metalness: 0.68 }),
        tick: new THREE.MeshStandardMaterial({ color: 0xe2e8f0, roughness: 0.35 }),
        felt: new THREE.MeshStandardMaterial({ color: 0x5c141c, roughness: 0.94 }),
        leg: new THREE.MeshStandardMaterial({ color: 0x1a1c22, roughness: 0.35, metalness: 0.72 })
      };
    }

    const darkMat = new THREE.MeshStandardMaterial({ color: 0x151820, roughness: 0.40, metalness: 0.35 });
    return {
      bodyX: darkMat,
      bodyZ: darkMat,
      cheekL: new THREE.MeshStandardMaterial({ color: 0x1e222d, roughness: 0.35, metalness: 0.40 }),
      cheekR: new THREE.MeshStandardMaterial({ color: 0x1e222d, roughness: 0.35, metalness: 0.40 }),
      legY: darkMat,
      recess: new THREE.MeshStandardMaterial({ color: 0x0a0c10, roughness: 0.80, metalness: 0.1 }),
      knob: new THREE.MeshStandardMaterial({ color: 0x1e293b, roughness: 0.30, metalness: 0.55 }),
      knobCap: new THREE.MeshStandardMaterial({ color: 0x334155, roughness: 0.22, metalness: 0.72 }),
      tick: new THREE.MeshStandardMaterial({ color: 0x38bdf8, roughness: 0.35 }),
      felt: new THREE.MeshStandardMaterial({ color: 0x6b1620, roughness: 0.94 }),
      leg: new THREE.MeshStandardMaterial({ color: 0x181a20, roughness: 0.35, metalness: 0.75 })
    };
  }

  static _box(THREE, w, h, d, mat, x, y, z, name = '') {
    const geo = new THREE.BoxGeometry(w, h, d);
    const mesh = new THREE.Mesh(geo, mat);
    mesh.position.set(x, y, z);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    if (name) mesh.name = name;
    return mesh;
  }

  static _buildChassis(THREE, m, d) {
          const g = new THREE.Group();
          g.name = 'WoodChassis';

          const panZ = (d.frontZ + d.backZ) * 0.5;
          g.add(KeyboardCase3D._box(THREE, d.innerW, d.panH, d.totalD, m.bodyX, d.innerCx, d.panBottomY + d.panH * 0.5, panZ, 'BottomPan'));

          // Front keyslip & rear deck span the keybed section (or full inner width when no slanted left console)
          const keyBayLeft = d.hasSlantedMidi ? d.leftKeyX : d.innerLeftX;
          const keyBayW = d.innerRightX - keyBayLeft;
          const keyBayCx = (keyBayLeft + d.innerRightX) * 0.5;

          const lipH = Math.max(d.panH * 0.85, (d.whiteTopY - d.keyBottomY) * 0.60);
          const lipY = d.panBottomY + d.panH * 0.5 + lipH * 0.5;
          g.add(KeyboardCase3D._box(THREE, keyBayW, lipH, d.frontLipD, m.bodyX, keyBayCx, lipY, d.keyFrontZ + d.frontLipD * 0.5, 'FrontKeyslip'));

          const floorH = Math.max(d.kbD * 0.02, 0.004);
          g.add(KeyboardCase3D._box(THREE, d.kbW, floorH, d.kbD * 0.98, m.recess, (d.leftKeyX + d.rightKeyX) * 0.5, d.keyBottomY - floorH * 0.5, (d.keyBackZ + d.keyFrontZ) * 0.5, 'KeybedShadowFloor'));

          const deckFrontZ = d.keyBackZ - d.kbD * 0.015;
          const effRearD = Math.max(d.kbD * 0.25, deckFrontZ - d.backZ);
          const rearZ = d.backZ + effRearD * 0.5;
          const panTopY = d.panBottomY + d.panH;
          const flushTopY = d.whiteTopY - d.kbD * 0.015;

          const lowerH = Math.max(0.05, flushTopY - panTopY);
          g.add(KeyboardCase3D._box(THREE, keyBayW, lowerH, effRearD, m.bodyX, keyBayCx, panTopY + lowerH * 0.5, rearZ, 'RearLowerDeck'));

          const feltH = Math.max(d.kbD * 0.016, 0.003);
          const feltD = Math.max(d.kbD * 0.024, 0.004);
          g.add(KeyboardCase3D._box(THREE, d.kbW, feltH, feltD, m.felt, (d.leftKeyX + d.rightKeyX) * 0.5, d.whiteTopY - feltH * 0.45, d.keyBackZ - feltD * 0.35, 'FeltStrip'));

          const upperH = Math.max(0.05, d.deckTopY - flushTopY);
          const retractGroup = new THREE.Group();
          retractGroup.name = 'RearDeckRetractGroup';
          retractGroup.position.set(0, flushTopY, 0);
          retractGroup.userData.baseY = flushTopY;
          retractGroup.userData.extraDrop = d.kbD * 0.008;

          retractGroup.add(KeyboardCase3D._box(THREE, keyBayW, upperH, effRearD, m.bodyX, keyBayCx, upperH * 0.5, rearZ, 'RearWoodDeckUpper'));
          g.add(retractGroup);
          g.userData.retractGroup = retractGroup;

          return g;
        }

  static _buildEndCheeks(THREE, m, d) {
          const g = new THREE.Group();
          g.name = 'SculptedEndCheeks';

          const r = d.kbD * 0.030;
          const baseTopY = d.whiteTopY + d.kbD * 0.032;
          const rearTopY = d.deckTopY + d.kbD * 0.012;
          const slopeTopZ = d.keyBackZ + d.kbD * 0.01;
          const slopeBotZ = d.keyBackZ + d.kbD * 0.14;
          const bev = Math.min(d.cheekW * 0.06, d.kbD * 0.008);
          const extDepth = Math.max(0.005, d.cheekW - bev * 2);

          const makeSlantedCheekMesh = (wDepth, topFrontY, topSlopeBackY, topFlatBackY, name, posX, mat) => {
            const rCheek = Math.min(r * 0.75, (topFrontY - d.panBottomY) * 0.32);
            const sh = new THREE.Shape();
            sh.moveTo(d.backZ + rCheek, d.panBottomY);
            sh.lineTo(d.frontZ - rCheek, d.panBottomY);
            sh.quadraticCurveTo(d.frontZ, d.panBottomY, d.frontZ, d.panBottomY + rCheek);
            sh.lineTo(d.frontZ, topFrontY);
            sh.lineTo(d.slantRearZ, topSlopeBackY);
            sh.lineTo(d.backZ + rCheek * 0.5, topFlatBackY);
            sh.quadraticCurveTo(d.backZ, topFlatBackY, d.backZ, topFlatBackY - rCheek * 0.5);
            sh.lineTo(d.backZ, d.panBottomY + rCheek);
            sh.quadraticCurveTo(d.backZ, d.panBottomY, d.backZ + rCheek, d.panBottomY);

            const eDepth = Math.max(0.004, wDepth - bev * 2);
            const geo = new THREE.ExtrudeGeometry(sh, {
              depth: eDepth,
              bevelEnabled: true,
              bevelThickness: bev,
              bevelSize: bev * 0.85,
              bevelSegments: 2
            });
            geo.rotateY(-Math.PI / 2);
            geo.translate(wDepth - bev, 0, 0);
            const mesh = new THREE.Mesh(geo, mat);
            mesh.position.x = posX;
            mesh.castShadow = mesh.receiveShadow = true;
            mesh.name = name;
            return mesh;
          };

          if (d.hasSlantedMidi) {
            const rim = d.kbD * 0.018;
            g.add(makeSlantedCheekMesh(d.cheekW, d.slantFrontY + rim, d.slantRearY + rim * 0.5, d.slantRearY + rim * 0.5, 'LeftWoodCheekSlanted', d.outerLeftX, m.cheekL));
            // Divider cheek stays flush at Point A (deckTopY) behind the keys so the flat top deck is continuous across the whole piano
            g.add(makeSlantedCheekMesh(d.dividerW, d.slantFrontY + rim * 0.8, d.slantRearY, d.slantRearY, 'ConsoleDividerCheek', d.leftKeyX - d.dividerW, m.bodyZ));
          } else {
            const baseShape = new THREE.Shape();
            baseShape.moveTo(d.backZ + r, d.panBottomY);
            baseShape.lineTo(d.frontZ - r, d.panBottomY);
            baseShape.quadraticCurveTo(d.frontZ, d.panBottomY, d.frontZ, d.panBottomY + r);
            baseShape.lineTo(d.frontZ, baseTopY - r);
            baseShape.quadraticCurveTo(d.frontZ, baseTopY, d.frontZ - r, baseTopY);
            baseShape.lineTo(d.backZ + r, baseTopY);
            baseShape.quadraticCurveTo(d.backZ, baseTopY, d.backZ, baseTopY - r);
            baseShape.lineTo(d.backZ, d.panBottomY + r);
            baseShape.quadraticCurveTo(d.backZ, d.panBottomY, d.backZ + r, d.panBottomY);

            const baseGeo = new THREE.ExtrudeGeometry(baseShape, {
              depth: extDepth,
              bevelEnabled: true,
              bevelThickness: bev,
              bevelSize: bev * 0.85,
              bevelSegments: 2
            });
            baseGeo.rotateY(-Math.PI / 2);
            baseGeo.translate(d.cheekW - bev, 0, 0);

            const leftBase = new THREE.Mesh(baseGeo, m.cheekL);
            leftBase.position.x = d.outerLeftX;
            leftBase.castShadow = leftBase.receiveShadow = true;
            leftBase.name = 'LeftWoodCheekBase';
            g.add(leftBase);
          }

          const rightBaseShape = new THREE.Shape();
          rightBaseShape.moveTo(d.backZ + r, d.panBottomY);
          rightBaseShape.lineTo(d.frontZ - r, d.panBottomY);
          rightBaseShape.quadraticCurveTo(d.frontZ, d.panBottomY, d.frontZ, d.panBottomY + r);
          rightBaseShape.lineTo(d.frontZ, baseTopY - r);
          rightBaseShape.quadraticCurveTo(d.frontZ, baseTopY, d.frontZ - r, baseTopY);
          rightBaseShape.lineTo(d.backZ + r, baseTopY);
          rightBaseShape.quadraticCurveTo(d.backZ, baseTopY, d.backZ, baseTopY - r);
          rightBaseShape.lineTo(d.backZ, d.panBottomY + r);
          rightBaseShape.quadraticCurveTo(d.backZ, d.panBottomY, d.backZ + r, d.panBottomY);

          const rightBaseGeo = new THREE.ExtrudeGeometry(rightBaseShape, {
            depth: extDepth,
            bevelEnabled: true,
            bevelThickness: bev,
            bevelSize: bev * 0.85,
            bevelSegments: 2
          });
          rightBaseGeo.rotateY(-Math.PI / 2);
          rightBaseGeo.translate(d.cheekW - bev, 0, 0);

          const rightBase = new THREE.Mesh(rightBaseGeo, m.cheekR);
          rightBase.position.x = d.innerRightX;
          rightBase.castShadow = rightBase.receiveShadow = true;
          rightBase.name = 'RightWoodCheekBase';
          g.add(rightBase);

          const capPivotY = baseTopY - d.kbD * 0.010;
          const capH = Math.max(0.05, rearTopY - capPivotY);
          const capR = Math.min(r * 0.85, capH * 0.35);
          const capShape = new THREE.Shape();
          capShape.moveTo(d.backZ + capR, 0);
          capShape.lineTo(slopeBotZ, 0);
          capShape.lineTo(slopeTopZ + capR * 0.5, capH - capR * 0.65);
          capShape.quadraticCurveTo(slopeTopZ, capH, slopeTopZ - capR, capH);
          capShape.lineTo(d.backZ + capR, capH);
          capShape.quadraticCurveTo(d.backZ, capH, d.backZ, capH - capR);
          capShape.lineTo(d.backZ, 0);

          const capGeo = new THREE.ExtrudeGeometry(capShape, {
            depth: Math.max(0.004, extDepth * 0.98),
            bevelEnabled: true,
            bevelThickness: bev * 0.85,
            bevelSize: bev * 0.72,
            bevelSegments: 2
          });
          capGeo.rotateY(-Math.PI / 2);
          capGeo.translate(d.cheekW - bev, 0, 0);

          const retractGroup = new THREE.Group();
          retractGroup.name = 'CheeksRearRetractGroup';
          retractGroup.position.set(0, capPivotY, 0);
          retractGroup.userData.baseY = capPivotY;
          retractGroup.userData.extraDrop = d.kbD * 0.006;

          if (!d.hasSlantedMidi) {
            const leftCap = new THREE.Mesh(capGeo, m.cheekL);
            leftCap.position.x = d.outerLeftX;
            leftCap.castShadow = leftCap.receiveShadow = true;
            leftCap.name = 'LeftWoodCheekCap';
            retractGroup.add(leftCap);
          }

          const rightCap = new THREE.Mesh(capGeo, m.cheekR);
          rightCap.position.x = d.innerRightX;
          rightCap.castShadow = rightCap.receiveShadow = true;
          rightCap.name = 'RightWoodCheekCap';
          retractGroup.add(rightCap);

          g.add(retractGroup);
          g.userData.retractGroup = retractGroup;

          return g;
        }
  static _buildModWheelDeck(THREE, m, d) {
    const g = new THREE.Group();
    g.name = 'ModWheelDeck';

    const deckCx = d.innerLeftX + d.modDeckW * 0.5;
    const deckTopY = d.whiteTopY + d.kbD * 0.022;
    const deckH = deckTopY - (d.panBottomY + d.panH);
    const deckZ = (d.keyBackZ + d.keyFrontZ) * 0.5;

    const platGeo = new THREE.BoxGeometry(d.modDeckW, deckH, d.kbD);
    const plat = new THREE.Mesh(platGeo, m.bodyZ);
    plat.position.set(deckCx, d.panBottomY + d.panH + deckH * 0.5, deckZ);
    plat.castShadow = plat.receiveShadow = true;
    plat.name = 'ModWoodPlatform';
    g.add(plat);

    const slotW = d.modDeckW * 0.25;
    const slotD = d.kbD * 0.42;
    const slotH = d.kbD * 0.022;
    g.add(KeyboardCase3D._box(THREE, slotW, slotH, slotD, m.recess, deckCx, deckTopY - slotH * 0.2, deckZ + d.kbD * 0.02, 'ModWheelSlot'));

    const wheelR = d.kbD * 0.165;
    const wheelW = slotW * 0.74;
    const wheelGroup = new THREE.Group();
    wheelGroup.name = 'ModWheel';
    wheelGroup.position.set(deckCx, deckTopY - wheelR * 0.50, deckZ + d.kbD * 0.02);

    const cylGeo = new THREE.CylinderGeometry(wheelR, wheelR, wheelW, 28);
    cylGeo.rotateZ(Math.PI / 2);
    const wheelBody = new THREE.Mesh(cylGeo, m.knob);
    wheelBody.castShadow = true;
    wheelGroup.add(wheelBody);

    const ribGeo = new THREE.BoxGeometry(wheelW * 1.01, d.kbD * 0.0055, d.kbD * 0.007);
    for (let i = 0; i < 28; i++) {
      const ang = (i / 28) * Math.PI * 2;
      const rib = new THREE.Mesh(ribGeo, m.knobCap);
      rib.position.set(0, Math.sin(ang) * wheelR, Math.cos(ang) * wheelR);
      rib.rotation.x = -ang;
      wheelGroup.add(rib);
    }

    g.add(wheelGroup);
    return g;
  }

  static _buildKnobs(THREE, m, d) {
        const g = new THREE.Group();
        g.name = 'RotaryKnobs';

        const knobR = d.kbD * 0.064;
        const knobH = d.kbD * 0.090;
        const zPos = d.backZ + d.rearDeckD * 0.50;
        const startX = d.leftKeyX + d.kbD * 0.08;
        const spacing = d.kbD * 0.25;
        const flushTopY = d.whiteTopY - d.kbD * 0.015;
        const localDeckTopY = Math.max(0.05, d.deckTopY - flushTopY);

        const baseGeo = new THREE.CylinderGeometry(knobR * 0.90, knobR * 1.04, knobH, 20);
        const capGeo = new THREE.CylinderGeometry(knobR * 0.84, knobR * 0.88, knobH * 0.14, 20);
        const tickGeo = new THREE.BoxGeometry(knobR * 0.13, knobH * 0.12, knobR * 0.54);

        const angles = [-0.55, 0.20, 0.75];
        for (let i = 0; i < 3; i++) {
          const kGroup = new THREE.Group();
          kGroup.position.set(startX + i * spacing, localDeckTopY, zPos);
          kGroup.rotation.y = angles[i];

          const body = new THREE.Mesh(baseGeo, m.knob);
          body.position.y = knobH * 0.5;
          body.castShadow = true;

          const cap = new THREE.Mesh(capGeo, m.knobCap);
          cap.position.y = knobH + knobH * 0.05;

          const tick = new THREE.Mesh(tickGeo, m.tick);
          tick.position.set(0, knobH + knobH * 0.10, -knobR * 0.25);

          kGroup.add(body, cap, tick);
          g.add(kGroup);
        }

        return g;
      }
  static _buildLegs(THREE, m, d) {
    const g = new THREE.Group();
    g.name = 'FurnitureWoodStand';

    const legThick = d.kbD * 0.30;
    const legH = d.kbD * 4.25;
    const footH = legThick * 0.22;
    const woodLegH = legH - footH;
    const legCenterY = d.panBottomY - woodLegH * 0.5;
    const floorY = d.panBottomY - legH;

    const leftX = d.outerLeftX + d.cheekW * 0.65 + legThick * 0.5;
    const rightX = d.outerRightX - d.cheekW * 0.65 - legThick * 0.5;
    const frontZ = d.frontZ - d.kbD * 0.28;
    const backZ = d.backZ + d.kbD * 0.22;
    const spanX = Math.max(0.1, rightX - leftX);
    const spanZ = Math.max(0.1, frontZ - backZ);
    const midZ = (frontZ + backZ) * 0.5;

    const legGeo = KeyboardCase3D._roundedSquareLegGeo(THREE, legThick, woodLegH);
    const footGeo = KeyboardCase3D._roundedSquareLegGeo(THREE, legThick * 0.94, footH);

    const legPositions = [
      [leftX, backZ], [rightX, backZ],
      [leftX, frontZ], [rightX, frontZ]
    ];
    legPositions.forEach(([lx, lz]) => {
      const leg = new THREE.Mesh(legGeo, m.legY || m.cheekL);
      leg.position.set(lx, legCenterY, lz);
      leg.castShadow = leg.receiveShadow = true;
      g.add(leg);

      const foot = new THREE.Mesh(footGeo, m.leg);
      foot.position.set(lx, floorY + footH * 0.5, lz);
      foot.castShadow = true;
      g.add(foot);
    });

    const railW = legThick * 0.68;
    const topRailH = legThick * 1.15;
    const lowRailH = legThick * 0.85;
    const topRailY = d.panBottomY - topRailH * 0.5 - legThick * 0.08;
    const lowRailY = floorY + legH * 0.24;

    [leftX, rightX].forEach((sx) => {
      g.add(KeyboardCase3D._box(THREE, railW, topRailH, spanZ, m.bodyZ, sx, topRailY, midZ, 'SideUpperRail'));
      g.add(KeyboardCase3D._box(THREE, railW, lowRailH, spanZ, m.bodyZ, sx, lowRailY, midZ, 'SideLowerRail'));
    });

    const modestyH = legH * 0.36;
    const modestyThick = legThick * 0.42;
    const modestyY = d.panBottomY - modestyH * 0.5 - legThick * 0.14;
    g.add(KeyboardCase3D._box(THREE, spanX, modestyH, modestyThick, m.bodyX, d.cx, modestyY, backZ, 'RearModestyBoard'));

    const beamH = legThick * 0.82;
    const beamD = legThick * 0.58;
    g.add(KeyboardCase3D._box(THREE, spanX, beamH, beamD, m.bodyX, d.cx, lowRailY, backZ + spanZ * 0.26, 'LowerStretcherBeam'));

    return g;
  }

  static _roundedSquareLegGeo(THREE, thick, height) {
    const h = thick * 0.5;
    const r = thick * 0.16;
    const sh = new THREE.Shape();
    sh.moveTo(-h + r, -h);
    sh.lineTo(h - r, -h);
    sh.quadraticCurveTo(h, -h, h, -h + r);
    sh.lineTo(h, h - r);
    sh.quadraticCurveTo(h, h, h - r, h);
    sh.lineTo(-h + r, h);
    sh.quadraticCurveTo(-h, h, -h, h - r);
    sh.lineTo(-h, -h + r);
    sh.quadraticCurveTo(-h, -h, -h + r, -h);

    const geo = new THREE.ExtrudeGeometry(sh, {
      depth: height,
      bevelEnabled: false,
      curveSegments: 4
    });
    geo.rotateX(-Math.PI / 2);
    geo.translate(0, -height * 0.5, 0);
    return geo;
  }

  static _buildFlatChassis(THREE, m, d) {
      const g = new THREE.Group();
      g.name = 'FlatStageChassis';

      const panZ = (d.frontZ + d.backZ) * 0.5;
      g.add(KeyboardCase3D._box(THREE, d.innerW, d.panH, d.totalD, m.bodyX, d.innerCx, d.panBottomY + d.panH * 0.5, panZ, 'BottomPan'));

      // Low front keyslip staying well below white key tops
      const lipH = Math.max(d.panH * 0.80, (d.whiteTopY - d.keyBottomY) * 0.52);
      const lipY = d.panBottomY + d.panH * 0.5 + lipH * 0.5;
      g.add(KeyboardCase3D._box(THREE, d.innerW, lipH, d.frontLipD, m.bodyX, d.innerCx, lipY, d.keyFrontZ + d.frontLipD * 0.5, 'FrontKeyslip'));

      // Shadow floor under keys
      const floorH = Math.max(d.kbD * 0.02, 0.004);
      g.add(KeyboardCase3D._box(THREE, d.kbW, floorH, d.kbD * 0.98, m.recess, (d.leftKeyX + d.rightKeyX) * 0.5, d.keyBottomY - floorH * 0.5, (d.keyBackZ + d.keyFrontZ) * 0.5, 'KeybedShadowFloor'));

      // Flush rear rail staying AT OR BELOW white key tops so horizontal note highway is 100% unobstructed
      const rearTop = d.whiteTopY - d.kbD * 0.015;
      const rearBot = d.panBottomY + d.panH;
      const rearH = Math.max(0.05, rearTop - rearBot);
      const rearZ = d.backZ + d.rearDeckD * 0.5;
      g.add(KeyboardCase3D._box(THREE, d.innerW, rearH, d.rearDeckD, m.bodyX, d.innerCx, rearBot + rearH * 0.5, rearZ, 'FlatRearRail'));

      // Subtle dark felt trim flush at back of white keys
      const feltH = Math.max(d.kbD * 0.014, 0.003);
      const feltD = Math.max(d.kbD * 0.022, 0.004);
      g.add(KeyboardCase3D._box(THREE, d.kbW, feltH, feltD, m.felt, (d.leftKeyX + d.rightKeyX) * 0.5, d.whiteTopY - feltH * 0.5, d.keyBackZ - feltD * 0.35, 'FeltStrip'));

      return g;
    }

  static _buildFlatEndCheeks(THREE, m, d) {
      const g = new THREE.Group();
      g.name = 'FlatEndCheeks';

      // Sleek low-profile cheeks flush with the white key top surface (no rear rise!)
      const topY = d.whiteTopY + d.kbD * 0.012;
      const shape = new THREE.Shape();
      const r = d.kbD * 0.026;

      shape.moveTo(d.backZ + r, d.panBottomY);
      shape.lineTo(d.frontZ - r, d.panBottomY);
      shape.quadraticCurveTo(d.frontZ, d.panBottomY, d.frontZ, d.panBottomY + r);
      shape.lineTo(d.frontZ, topY - r);
      shape.quadraticCurveTo(d.frontZ, topY, d.frontZ - r, topY);
      shape.lineTo(d.backZ + r, topY);
      shape.quadraticCurveTo(d.backZ, topY, d.backZ, topY - r);
      shape.lineTo(d.backZ, d.panBottomY + r);
      shape.quadraticCurveTo(d.backZ, d.panBottomY, d.backZ + r, d.panBottomY);

      const bev = Math.min(d.cheekW * 0.07, d.kbD * 0.008);
      const geo = new THREE.ExtrudeGeometry(shape, {
        depth: Math.max(0.005, d.cheekW - bev * 2),
        bevelEnabled: true,
        bevelThickness: bev,
        bevelSize: bev * 0.85,
        bevelSegments: 2
      });
      geo.rotateY(-Math.PI / 2);
      geo.translate(d.cheekW - bev, 0, 0);

      const leftCheek = new THREE.Mesh(geo, m.cheekL);
      leftCheek.position.x = d.outerLeftX;
      leftCheek.castShadow = leftCheek.receiveShadow = true;
      leftCheek.name = 'LeftFlatCheek';

      const rightCheek = new THREE.Mesh(geo, m.cheekR);
      rightCheek.position.x = d.innerRightX;
      rightCheek.castShadow = rightCheek.receiveShadow = true;
      rightCheek.name = 'RightFlatCheek';

      g.add(leftCheek, rightCheek);
      return g;
    }

  static setRearClearance(caseGroup, clearance = 0) {
        if (!caseGroup || !caseGroup.userData) return 0;
        const t = Math.max(0, Math.min(1, Number(clearance) || 0));
        caseGroup.userData.rearClearance = t;
        const retractables = caseGroup.userData.retractables;
        if (!Array.isArray(retractables) || !retractables.length) return t;

        // Smooth cubic ease for luxury motorized retraction
        const ease = t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
        const dropY = caseGroup.userData.retractDropY || 1.0;

        for (const grp of retractables) {
          if (!grp) continue;
          const baseY = grp.userData.baseY || 0;
          const extraDrop = grp.userData.extraDrop || 0;
          const scaleY = Math.max(0.001, 1.0 - ease * 0.995);
          grp.scale.set(1, scaleY, 1);
          grp.position.y = baseY - ease * extraDrop;
          grp.visible = ease < 0.985;
        }
        void dropY;
        return t;
      }

  static _buildSlantedMidiConsole(THREE, m, d, opts = {}) {
        const g = new THREE.Group();
        g.name = 'SlantedMidiConsoleDeck';

        const panTopY = d.panBottomY + d.panH;
        const consoleLeftX = d.innerLeftX;
        const consoleRightX = d.leftKeyX - d.dividerW;
        const consoleW = Math.max(0.2, consoleRightX - consoleLeftX);
        const consoleCx = (consoleLeftX + consoleRightX) * 0.5;

        // Flush top flat surface matching RearWoodDeckUpper up to Point A (slantRearZ), then angled down to frontZ
        const wedge = new THREE.Shape();
        wedge.moveTo(d.backZ, panTopY);
        wedge.lineTo(d.frontZ, panTopY);
        wedge.lineTo(d.frontZ, d.slantFrontY);
        wedge.lineTo(d.slantRearZ, d.slantRearY);
        wedge.lineTo(d.backZ, d.slantRearY);
        wedge.closePath();

        const wedgeGeo = new THREE.ExtrudeGeometry(wedge, {
          depth: consoleW,
          bevelEnabled: false
        });
        wedgeGeo.rotateY(-Math.PI / 2);
        wedgeGeo.translate(consoleRightX, 0, 0);

        const wedgeMesh = new THREE.Mesh(wedgeGeo, m.bodyX);
        wedgeMesh.name = 'SlantedWalnutConsoleBlock';
        wedgeMesh.castShadow = true;
        wedgeMesh.receiveShadow = true;
        g.add(wedgeMesh);

        const builder = opts.panelBuilder;
        if (builder) {
          const midiStyle = opts.midiPanel || 'walnut-clean';
          const isClassic = midiStyle === 'classic';
          const builderOpts = {
            skipPropRegister: true,
            omitChassis: !isClassic,
            silkscreenMode: midiStyle === 'walnut-labels' ? 'minimal' : (isClassic ? 'full' : 'none'),
            surfaceTheme: isClassic ? 'dark' : 'walnut',
            buttonTheme: midiStyle === 'walnut-dark' ? 'dark' : (isClassic ? 'light' : 'ivory')
          };

          const panelRoot = builder.build(THREE, null, builderOpts);
          const pDims = builder.getLocalDimensions();

          const dz = d.frontZ - d.slantRearZ;
          const dy = d.slantRearY - d.slantFrontY;
          const slopeLen = Math.hypot(dz, dy);
          const tiltRad = Math.atan2(dy, dz);

          // Fill nearly 100% of the slanted face (ControlPanelModel already has ~6% outer padding around controls)
          const availW = consoleW * 1.04;
          const availSlope = Math.max(0.1, slopeLen - d.kbD * 0.015);
          const panelScale = Math.min(availW / pDims.width, availSlope / pDims.depth);

          const slopeFracCenter = 0.51;
          const centerZ = d.slantRearZ + dz * slopeFracCenter;
          const centerY = d.slantRearY - dy * slopeFracCenter;
          const normalLift = isClassic ? d.kbD * 0.002 : d.kbD * 0.0035;

          panelRoot.position.set(
            consoleCx,
            centerY + Math.cos(tiltRad) * normalLift,
            centerZ + Math.sin(tiltRad) * normalLift
          );
          panelRoot.rotation.x = tiltRad;
          panelRoot.scale.setScalar(panelScale);
          panelRoot.name = 'EmbeddedMidiPanel3D';

          g.add(panelRoot);
        }

        return g;
      }
}

globalThis.KeyboardCase3D = KeyboardCase3D;
if (typeof module !== 'undefined' && module.exports) module.exports = KeyboardCase3D;