/**
 * GlbQueryTools: Generic GLB geometry splitting (connected islands, material slots, crease surfaces),
 * query expression evaluator, piano-part auto-classifier, mirror-symmetry deduplication,
 * standardized piano3d-case-v1 GLB export/reassembly, known-model presets, and procedural upright builder.
 */
class GlbQueryTools {
  static splitByIslands(THREE, srcMesh, opts = {}) {
    if (!srcMesh || !srcMesh.isMesh || !srcMesh.geometry) {
      return { split: false, reason: 'Invalid mesh' };
    }
    const geo = srcMesh.geometry;
    const pos = geo.attributes && geo.attributes.position;
    if (!pos || pos.count < 3) {
      return { split: false, reason: 'No position attribute' };
    }

    geo.computeBoundingBox();
    const bb = geo.boundingBox;
    const maxDim = bb
      ? Math.max(bb.max.x - bb.min.x, bb.max.y - bb.min.y, bb.max.z - bb.min.z, 0.001)
      : 1;
    const quant = 5000 / maxDim;

    const indexAttr = geo.index;
    const triCount = indexAttr ? Math.floor(indexAttr.count / 3) : Math.floor(pos.count / 3);
    if (triCount < 2) {
      return { split: false, reason: 'Single triangle' };
    }

    const parent = new Int32Array(triCount);
    for (let i = 0; i < triCount; i++) parent[i] = i;

    const find = (x) => {
      while (parent[x] !== x) {
        parent[x] = parent[parent[x]];
        x = parent[x];
      }
      return x;
    };
    const union = (a, b) => {
      const ra = find(a);
      const rb = find(b);
      if (ra !== rb) parent[rb] = ra;
    };

    const posKey = (vi) => {
      const x = Math.round(pos.getX(vi) * quant);
      const y = Math.round(pos.getY(vi) * quant);
      const z = Math.round(pos.getZ(vi) * quant);
      return `${x},${y},${z}`;
    };

    const firstTriForKey = new Map();
    for (let t = 0; t < triCount; t++) {
      const i0 = indexAttr ? indexAttr.getX(t * 3) : t * 3;
      const i1 = indexAttr ? indexAttr.getX(t * 3 + 1) : t * 3 + 1;
      const i2 = indexAttr ? indexAttr.getX(t * 3 + 2) : t * 3 + 2;

      for (const vi of [i0, i1, i2]) {
        const k = posKey(vi);
        const prev = firstTriForKey.get(k);
        if (prev === undefined) firstTriForKey.set(k, t);
        else union(t, prev);
      }
    }

    const rawIslands = new Map();
    for (let t = 0; t < triCount; t++) {
      const r = find(t);
      let list = rawIslands.get(r);
      if (!list) {
        list = [];
        rawIslands.set(r, list);
      }
      list.push(t);
    }

    if (rawIslands.size <= 1) {
      return { split: false, reason: 'Mesh is already a single connected shell.' };
    }

    const minIslandTris = opts.bundleSmallUnder !== undefined ? opts.bundleSmallUnder : 0;
    let finalGroups = rawIslands;
    if (minIslandTris > 0 && rawIslands.size > 12) {
      const bundled = new Map();
      const smallTris = [];
      rawIslands.forEach((tris, key) => {
        if (tris.length < minIslandTris) {
          for (const t of tris) smallTris.push(t);
        } else {
          bundled.set(key, tris);
        }
      });
      if (smallTris.length > 0 && bundled.size > 0) {
        bundled.set(-999, smallTris);
        finalGroups = bundled;
      }
    }

    if (finalGroups.size <= 1) {
      return { split: false, reason: 'Only 1 major shell (plus tiny details).' };
    }

    return GlbQueryTools._emitSplitMeshes(THREE, srcMesh, finalGroups, 'island');
  }

  static splitByCreaseAngle(THREE, srcMesh, angleDeg = 32, minTris = 8) {
    if (!srcMesh || !srcMesh.isMesh || !srcMesh.geometry) {
      return { split: false, reason: 'Invalid mesh' };
    }
    const geo = srcMesh.geometry;
    const pos = geo.attributes && geo.attributes.position;
    if (!pos || pos.count < 6) {
      return { split: false, reason: 'Not enough triangles to split surfaces.' };
    }

    geo.computeBoundingBox();
    const bb = geo.boundingBox;
    const maxDim = bb
      ? Math.max(bb.max.x - bb.min.x, bb.max.y - bb.min.y, bb.max.z - bb.min.z, 0.001)
      : 1;
    const quant = 5000 / maxDim;

    const indexAttr = geo.index;
    const triCount = indexAttr ? Math.floor(indexAttr.count / 3) : Math.floor(pos.count / 3);
    if (triCount < 2) {
      return { split: false, reason: 'Single triangle' };
    }

    const cosThresh = Math.cos((angleDeg * Math.PI) / 180);
    const normals = new Float32Array(triCount * 3);
    const triKeys = new Array(triCount);

    const pKey = (vi) => {
      const x = Math.round(pos.getX(vi) * quant);
      const y = Math.round(pos.getY(vi) * quant);
      const z = Math.round(pos.getZ(vi) * quant);
      return `${x},${y},${z}`;
    };

    const v0 = new THREE.Vector3();
    const v1 = new THREE.Vector3();
    const v2 = new THREE.Vector3();
    const e1 = new THREE.Vector3();
    const e2 = new THREE.Vector3();
    const n = new THREE.Vector3();

    const edgeToTris = new Map();

    for (let t = 0; t < triCount; t++) {
      const i0 = indexAttr ? indexAttr.getX(t * 3) : t * 3;
      const i1 = indexAttr ? indexAttr.getX(t * 3 + 1) : t * 3 + 1;
      const i2 = indexAttr ? indexAttr.getX(t * 3 + 2) : t * 3 + 2;

      v0.fromBufferAttribute(pos, i0);
      v1.fromBufferAttribute(pos, i1);
      v2.fromBufferAttribute(pos, i2);
      e1.subVectors(v1, v0);
      e2.subVectors(v2, v0);
      n.crossVectors(e1, e2);
      const len = n.length();
      if (len > 1e-10) n.divideScalar(len);
      normals[t * 3] = n.x;
      normals[t * 3 + 1] = n.y;
      normals[t * 3 + 2] = n.z;

      const k0 = pKey(i0);
      const k1 = pKey(i1);
      const k2 = pKey(i2);
      triKeys[t] = [k0, k1, k2];

      const edges = [
        k0 < k1 ? `${k0}|${k1}` : `${k1}|${k0}`,
        k1 < k2 ? `${k1}|${k2}` : `${k2}|${k1}`,
        k2 < k0 ? `${k2}|${k0}` : `${k0}|${k2}`
      ];
      for (const ek of edges) {
        let arr = edgeToTris.get(ek);
        if (!arr) {
          arr = [];
          edgeToTris.set(ek, arr);
        }
        arr.push(t);
      }
    }

    const parent = new Int32Array(triCount);
    for (let i = 0; i < triCount; i++) parent[i] = i;
    const find = (x) => {
      while (parent[x] !== x) {
        parent[x] = parent[parent[x]];
        x = parent[x];
      }
      return x;
    };
    const union = (a, b) => {
      const ra = find(a);
      const rb = find(b);
      if (ra !== rb) parent[rb] = ra;
    };

    edgeToTris.forEach((tris) => {
      if (tris.length < 2) return;
      const t0 = tris[0];
      const n0x = normals[t0 * 3], n0y = normals[t0 * 3 + 1], n0z = normals[t0 * 3 + 2];
      for (let i = 1; i < tris.length; i++) {
        const ti = tris[i];
        const dot = n0x * normals[ti * 3] + n0y * normals[ti * 3 + 1] + n0z * normals[ti * 3 + 2];
        if (dot >= cosThresh) {
          union(t0, ti);
        }
      }
    });

    const regions = new Map();
    for (let t = 0; t < triCount; t++) {
      const r = find(t);
      let list = regions.get(r);
      if (!list) {
        list = [];
        regions.set(r, list);
      }
      list.push(t);
    }

    if (minTris > 1 && regions.size > 1) {
      const triToRegion = new Int32Array(triCount);
      regions.forEach((list, rId) => {
        for (const t of list) triToRegion[t] = rId;
      });

      const sortedIds = [...regions.keys()].sort((a, b) => regions.get(a).length - regions.get(b).length);
      for (const rId of sortedIds) {
        const list = regions.get(rId);
        if (!list || list.length >= minTris) continue;

        const neighborCounts = new Map();
        for (const t of list) {
          const [k0, k1, k2] = triKeys[t];
          const edges = [
            k0 < k1 ? `${k0}|${k1}` : `${k1}|${k0}`,
            k1 < k2 ? `${k1}|${k2}` : `${k2}|${k1}`,
            k2 < k0 ? `${k2}|${k0}` : `${k0}|${k2}`
          ];
          for (const ek of edges) {
            const adj = edgeToTris.get(ek);
            if (!adj) continue;
            for (const nt of adj) {
              const nr = triToRegion[nt];
              if (nr !== rId && regions.has(nr)) {
                neighborCounts.set(nr, (neighborCounts.get(nr) || 0) + 1);
              }
            }
          }
        }

        let bestNeighbor = -1;
        let bestScore = -1;
        neighborCounts.forEach((sharedEdges, nr) => {
          const score = sharedEdges * 10000 + (regions.get(nr)?.length || 0);
          if (score > bestScore) {
            bestScore = score;
            bestNeighbor = nr;
          }
        });

        if (bestNeighbor !== -1 && regions.has(bestNeighbor)) {
          const targetList = regions.get(bestNeighbor);
          for (const t of list) {
            triToRegion[t] = bestNeighbor;
            targetList.push(t);
          }
          regions.delete(rId);
        }
      }
    }

    if (regions.size <= 1) {
      return { split: false, reason: 'No distinct crease-separated surfaces found.' };
    }

    return GlbQueryTools._emitSplitMeshes(THREE, srcMesh, regions, 'surf');
  }

  static _emitSplitMeshes(THREE, srcMesh, groupsMap, suffixLabel) {
    const geo = srcMesh.geometry;
    const indexAttr = geo.index;
    const pos = geo.attributes.position;
    const triCount = indexAttr ? Math.floor(indexAttr.count / 3) : Math.floor(pos.count / 3);

    let triMatIdx = null;
    if (Array.isArray(srcMesh.material) && Array.isArray(geo.groups) && geo.groups.length > 0) {
      triMatIdx = new Int32Array(triCount);
      for (const g of geo.groups) {
        const startT = Math.floor(g.start / 3);
        const endT = Math.floor((g.start + g.count) / 3);
        for (let t = startT; t < endT && t < triCount; t++) {
          triMatIdx[t] = g.materialIndex || 0;
        }
      }
    }

    const attrNames = Object.keys(geo.attributes);
    const meshes = [];
    let partNum = 0;

    groupsMap.forEach((triList) => {
      partNum++;
      const subGeo = GlbQueryTools._buildSubGeometry(THREE, geo, attrNames, indexAttr, triList, triMatIdx);
      let mat = srcMesh.material;
      if (triMatIdx && Array.isArray(srcMesh.material) && subGeo.groups.length === 1) {
        mat = srcMesh.material[subGeo.groups[0].materialIndex] || srcMesh.material[0];
        subGeo.clearGroups();
      }
      const m = new THREE.Mesh(subGeo, mat);
      m.name = `${srcMesh.name || 'Part'}_${suffixLabel}_${String(partNum).padStart(2, '0')}`;
      m.castShadow = srcMesh.castShadow;
      m.receiveShadow = srcMesh.receiveShadow;
      m.visible = srcMesh.visible;
      if (srcMesh.userData?.pianoRole) {
        m.userData.pianoRole = srcMesh.userData.pianoRole;
      }
      meshes.push(m);
    });

    return { split: true, count: meshes.length, meshes };
  }

  static splitByMaterial(THREE, srcMesh) {
    if (!srcMesh || !srcMesh.isMesh || !srcMesh.geometry) {
      return { split: false, reason: 'Invalid mesh' };
    }
    const geo = srcMesh.geometry;
    if (!Array.isArray(srcMesh.material) || !Array.isArray(geo.groups) || geo.groups.length <= 1) {
      return { split: false, reason: 'Mesh does not have multiple material groups.' };
    }

    const indexAttr = geo.index;
    const byMat = new Map();
    for (const g of geo.groups) {
      const mIdx = g.materialIndex || 0;
      let list = byMat.get(mIdx);
      if (!list) {
        list = [];
        byMat.set(mIdx, list);
      }
      const startT = Math.floor(g.start / 3);
      const countT = Math.floor(g.count / 3);
      for (let t = 0; t < countT; t++) {
        list.push(startT + t);
      }
    }

    if (byMat.size <= 1) {
      return { split: false, reason: 'Only one distinct material slot used.' };
    }

    const attrNames = Object.keys(geo.attributes);
    const meshes = [];
    byMat.forEach((triList, mIdx) => {
      const subGeo = GlbQueryTools._buildSubGeometry(THREE, geo, attrNames, indexAttr, triList, null);
      const mat = srcMesh.material[mIdx] || srcMesh.material[0];
      const matLabel = (mat && mat.name) ? mat.name : `mat${mIdx}`;
      const m = new THREE.Mesh(subGeo, mat);
      m.name = `${srcMesh.name || 'Part'}_${matLabel}`;
      m.castShadow = srcMesh.castShadow;
      m.receiveShadow = srcMesh.receiveShadow;
      m.visible = srcMesh.visible;
      meshes.push(m);
    });

    return { split: true, count: meshes.length, meshes };
  }

  static _buildSubGeometry(THREE, srcGeo, attrNames, indexAttr, triList, triMatIdx) {
    const remap = new Map();
    const oldVertIndices = [];
    const newIndices = [];

    const orderedTris = triMatIdx
      ? [...triList].sort((a, b) => triMatIdx[a] - triMatIdx[b])
      : triList;

    for (const t of orderedTris) {
      const base = t * 3;
      for (let k = 0; k < 3; k++) {
        const oldVi = indexAttr ? indexAttr.getX(base + k) : base + k;
        let newVi = remap.get(oldVi);
        if (newVi === undefined) {
          newVi = oldVertIndices.length;
          remap.set(oldVi, newVi);
          oldVertIndices.push(oldVi);
        }
        newIndices.push(newVi);
      }
    }

    const subGeo = new THREE.BufferGeometry();
    const vertCount = oldVertIndices.length;

    for (const name of attrNames) {
      const srcAttr = srcGeo.attributes[name];
      const itemSize = srcAttr.itemSize;
      const TypedArrayCtor = srcAttr.array.constructor;
      const dstArray = new TypedArrayCtor(vertCount * itemSize);
      const srcArray = srcAttr.array;
      for (let nv = 0; nv < vertCount; nv++) {
        const ov = oldVertIndices[nv];
        const sOff = ov * itemSize;
        const dOff = nv * itemSize;
        for (let c = 0; c < itemSize; c++) {
          dstArray[dOff + c] = srcArray[sOff + c];
        }
      }
      subGeo.setAttribute(name, new THREE.BufferAttribute(dstArray, itemSize, srcAttr.normalized));
    }

    subGeo.setIndex(newIndices);

    if (triMatIdx) {
      let curMat = triMatIdx[orderedTris[0]];
      let grpStart = 0;
      for (let i = 1; i < orderedTris.length; i++) {
        const m = triMatIdx[orderedTris[i]];
        if (m !== curMat) {
          subGeo.addGroup(grpStart * 3, (i - grpStart) * 3, curMat);
          curMat = m;
          grpStart = i;
        }
      }
      subGeo.addGroup(grpStart * 3, (orderedTris.length - grpStart) * 3, curMat);
    }

    subGeo.computeBoundingBox();
    subGeo.computeBoundingSphere();
    return subGeo;
  }

  static _parseMatcher(str) {
    const m = str.match(/^\/(.+)\/([a-z]*)$/i);
    if (m) {
      try {
        const re = new RegExp(m[1], m[2]);
        return (val) => re.test(String(val || ''));
      } catch (e) {}
    }
    const needle = str.toLowerCase();
    return (val) => String(val || '').toLowerCase().includes(needle);
  }

  static _tokenizeQuery(q) {
    const tokens = [];
    const re = /[^\s"']+|"([^"]*)"|'([^']*)'/g;
    let m;
    while ((m = re.exec(q)) !== null) {
      tokens.push(m[1] ?? m[2] ?? m[0]);
    }
    const merged = [];
    for (let i = 0; i < tokens.length; i++) {
      if (i + 2 < tokens.length && /^(<=|>=|!=|==|<|>)$/.test(tokens[i + 1])) {
        merged.push(tokens[i] + tokens[i + 1] + tokens[i + 2]);
        i += 2;
      } else {
        merged.push(tokens[i]);
      }
    }
    return merged;
  }

  static filterRecords(records, materialRecords, queryStr) {
    const q = String(queryStr || '').trim();
    if (!q) return [...records];

    const clauses = GlbQueryTools._tokenizeQuery(q);
    return records.filter((rec) => {
      for (const rawClause of clauses) {
        const neg = rawClause.startsWith('!') && rawClause.length > 1;
        const clause = neg ? rawClause.slice(1) : rawClause;
        const ok = GlbQueryTools._matchClause(rec, materialRecords, clause);
        if (neg ? ok : !ok) return false;
      }
      return true;
    });
  }

  static _matchClause(rec, materialRecords, clause) {
    if (clause === 'tagged') return Boolean(rec.tag);
    if (clause === 'untagged') return !rec.tag;

    const cmp = clause.match(/^([a-z_.]+)(<=|>=|!=|==|<|>)(-?\d+(?:\.\d+)?)$/i);
    if (cmp) {
      const field = cmp[1].toLowerCase();
      const op = cmp[2];
      const rhs = Number(cmp[3]);
      const lhs = GlbQueryTools._readNumericField(rec, field);
      if (!Number.isFinite(lhs)) return false;
      if (op === '<') return lhs < rhs;
      if (op === '<=') return lhs <= rhs;
      if (op === '>') return lhs > rhs;
      if (op === '>=') return lhs >= rhs;
      if (op === '==') return Math.abs(lhs - rhs) < 1e-4;
      if (op === '!=') return Math.abs(lhs - rhs) >= 1e-4;
    }

    const kv = clause.match(/^([a-z_]+):(.*)$/i);
    if (kv) {
      const key = kv[1].toLowerCase();
      const val = kv[2];
      const match = GlbQueryTools._parseMatcher(val);
      if (key === 'name') return match(rec.name);
      if (key === 'id') return match(rec.id);
      if (key === 'path') return match(rec.path);
      if (key === 'tag') return val === '*' ? Boolean(rec.tag) : match(rec.tag || '');
      if (key === 'vis') return rec.visible === (val === 'true' || val === '1');
      if (key === 'mat') {
        const matNames = rec.matIndices.map(i => materialRecords[i]?.name || `#${i}`);
        return matNames.some(mn => match(mn));
      }
      if (key === 'groups') return rec.geoGroups > 0;
    }

    const matchAny = GlbQueryTools._parseMatcher(clause);
    const matNames = rec.matIndices.map(i => materialRecords[i]?.name || '');
    return (
      matchAny(rec.id) ||
      matchAny(rec.name) ||
      matchAny(rec.path) ||
      matchAny(rec.tag || '') ||
      matNames.some(mn => matchAny(mn))
    );
  }

  static _readNumericField(rec, field) {
    if (field === 'tris') return rec.tris;
    if (field === 'verts') return rec.verts;
    if (field === 'groups') return rec.geoGroups;
    const axisIdx = (a) => (a === 'x' ? 0 : a === 'y' ? 1 : a === 'z' ? 2 : -1);
    const m = field.match(/^(size|sz|center|c|min|max)\.([xyz])$/);
    if (!m) return NaN;
    const idx = axisIdx(m[2]);
    if (m[1] === 'size' || m[1] === 'sz') return rec.worldSize[idx];
    if (m[1] === 'center' || m[1] === 'c') return rec.worldCenter[idx];
    if (m[1] === 'min') return rec.worldMin[idx];
    if (m[1] === 'max') return rec.worldMax[idx];
    return NaN;
  }

  static autoClassify(records, materialRecords) {
    const suggestions = [];
    for (const r of records) {
      const txt = `${r.name} ${r.path}`.toLowerCase();
      const matTxt = r.matIndices.map(i => (materialRecords[i]?.name || '').toLowerCase()).join(' ');
      let tag = '';

      if (/chair|bench|stool|seat/.test(txt) || /chair/.test(matTxt)) {
        tag = 'chair_bench';
      } else if (/key_black|black_key|sharp|flat/.test(txt) || /key_black/.test(matTxt)) {
        tag = 'black_key';
      } else if (/key_white|white_key/.test(txt) || /key_white/.test(matTxt)) {
        tag = 'white_key';
      } else if (/keybedapron|keyslip/.test(txt)) {
        tag = 'keybed_apron';
      } else if (/pedal|paddle/.test(txt) || /pedal|paddle/.test(matTxt)) {
        tag = 'pedals';
      } else if (/leg|stand/.test(txt)) {
        tag = 'stand_legs';
      } else if (/lid|back|cover|fallboard/.test(txt)) {
        tag = 'back_lid';
      } else if (/text|logo|decal|classica/.test(txt)) {
        tag = 'decal_logo';
      } else if (/piano_main|body|case|cabinet|frame/.test(txt)) {
        tag = 'case_body';
      } else if (
        r.worldSize[1] < 0.02 &&
        Math.max(r.worldSize[0], r.worldSize[2]) > 0.05 &&
        Math.min(r.worldSize[0], r.worldSize[2]) < 0.025 &&
        r.tris < 120
      ) {
        tag = r.worldSize[1] < 0.009 ? 'black_key' : 'white_key';
      }

      if (tag) {
        suggestions.push({ id: r.id, tag });
      }
    }
    return suggestions;
  }

  static detectRecommendedRotationY(records, materialRecords) {
    const keyRecs = records.filter(r => {
      const t = `${r.name} ${r.path} ${r.tag || ''}`.toLowerCase();
      const mt = r.matIndices.map(i => (materialRecords[i]?.name || '').toLowerCase()).join(' ');
      return /key|white_key|black_key/.test(t) || /key_/.test(mt);
    });
    const bodyRecs = records.filter(r => !keyRecs.includes(r) && !/chair|bench|stool/.test(`${r.name} ${r.path}`.toLowerCase()));
    if (!keyRecs.length || !bodyRecs.length) return 0;

    const avgCenter = (list) => {
      let sx = 0, sz = 0, w = 0;
      for (const r of list) {
        const weight = Math.max(1, r.tris);
        sx += r.worldCenter[0] * weight;
        sz += r.worldCenter[2] * weight;
        w += weight;
      }
      return [sx / w, sz / w];
    };

    const [kx, kz] = avgCenter(keyRecs);
    const [bx, bz] = avgCenter(bodyRecs);
    const dx = kx - bx;
    const dz = kz - bz;

    if (Math.abs(dx) >= Math.abs(dz)) {
      return dx > 0 ? -90 : 90;
    }
    return dz > 0 ? 0 : 180;
  }

  static detectKeybedSlot(records, materialRecords) {
    const isTaggedKey = (r) => ['white_key', 'black_key', 'lowest_white_key', 'highest_white_key'].includes(r.tag);
    let keyRecs = records.filter(isTaggedKey);
    if (!keyRecs.length) {
      keyRecs = records.filter(r => {
        const txt = `${r.name} ${r.path}`.toLowerCase();
        const matTxt = r.matIndices.map(i => (materialRecords[i]?.name || '').toLowerCase()).join(' ');
        return /key_white|key_black|white_key|black_key|piano_key/.test(txt) || /key_white|key_black/.test(matTxt);
      });
    }
    if (!keyRecs.length) return null;

    const min = [Infinity, Infinity, Infinity];
    const max = [-Infinity, -Infinity, -Infinity];
    let whiteCount = 0;
    let blackCount = 0;

    for (const r of keyRecs) {
      for (let i = 0; i < 3; i++) {
        if (r.worldMin[i] < min[i]) min[i] = r.worldMin[i];
        if (r.worldMax[i] > max[i]) max[i] = r.worldMax[i];
      }
      const txt = `${r.name} ${r.path} ${r.tag || ''}`.toLowerCase();
      const matTxt = r.matIndices.map(i => (materialRecords[i]?.name || '').toLowerCase()).join(' ');
      if (/black/.test(txt) || /black/.test(matTxt)) blackCount++;
      else if (/white/.test(txt) || /white/.test(matTxt)) whiteCount++;
    }

    let suggestedRange = [21, 108];
    if (whiteCount >= 55 && whiteCount <= 58) {
      suggestedRange = [24, 119];
    } else if (whiteCount >= 50 && whiteCount <= 54) {
      suggestedRange = [21, 108];
    } else if (whiteCount >= 43 && whiteCount <= 47) {
      suggestedRange = [28, 103];
    } else if (whiteCount >= 34 && whiteCount <= 38) {
      suggestedRange = [36, 96];
    } else if (whiteCount >= 27 && whiteCount <= 31) {
      suggestedRange = [36, 84];
    }

    const chairRecs = records.filter(r =>
      r.tag === 'chair_bench' || /chair|bench|stool|seat/.test(`${r.name} ${r.path}`.toLowerCase())
    );
    const decalRecs = records.filter(r =>
      r.tag === 'decal_logo' || /piano_text|logo|decal|classica/.test(`${r.name} ${r.path}`.toLowerCase())
    );

    return {
      keyMeshIds: keyRecs.map(r => r.id),
      chairMeshIds: chairRecs.map(r => r.id),
      decalMeshIds: decalRecs.map(r => r.id),
      whiteCount,
      blackCount,
      suggestedRange,
      min,
      max,
      size: [max[0] - min[0], max[1] - min[1], max[2] - min[2]]
    };
  }

  static addKeybedApron3In(THREE, slot, targetParent, opts = {}) {
    if (!slot || !targetParent) return null;
    const existing = targetParent.getObjectByName('KeybedApronGroup');
    if (existing && existing.parent) {
      existing.parent.remove(existing);
    }

    const g = new THREE.Group();
    g.name = 'KeybedApronGroup';

    const slotW = slot.max[0] - slot.min[0];
    const apronW = opts.width || (slotW + 0.12);
    const apronH = opts.apronHeight || 0.076;
    const apronD = (slot.max[2] - slot.min[2]) + 0.036;
    const cx = (slot.min[0] + slot.max[0]) * 0.5;
    const cz = (slot.min[2] + slot.max[2]) * 0.5 + 0.004;

    const mat = new THREE.MeshPhysicalMaterial({
      name: 'Piano_Case_Accent',
      color: opts.color || 0x181b24,
      roughness: 0.16,
      metalness: 0.05,
      clearcoat: 0.95,
      clearcoatRoughness: 0.08,
      side: THREE.DoubleSide
    });

    const apron = new THREE.Mesh(new THREE.BoxGeometry(apronW, apronH, apronD), mat);
    apron.name = 'KeybedApron_3in';
    apron.position.set(cx, slot.min[1] - apronH * 0.5 + 0.002, cz);
    apron.castShadow = apron.receiveShadow = true;
    apron.userData.pianoRole = 'keybed_apron';
    apron.userData.colorGroup = 'apron';
    g.add(apron);

    const slipH = opts.slipHeight || 0.013;
    const slipD = 0.013;
    const slip = new THREE.Mesh(new THREE.BoxGeometry(apronW, slipH, slipD), mat);
    slip.name = 'KeybedFrontSlip';
    slip.position.set(cx, slot.min[1] + slipH * 0.5, cz + apronD * 0.5 - slipD * 0.5);
    slip.castShadow = slip.receiveShadow = true;
    slip.userData.pianoRole = 'keybed_apron';
    slip.userData.colorGroup = 'apron';
    g.add(slip);

    targetParent.add(g);
    return g;
  }

  static detectMirrorPairs(records, tol = 0.015) {
    const lefts = records.filter(r => r.visible && r.worldCenter[0] < -0.02);
    const rights = records.filter(r => r.visible && r.worldCenter[0] > 0.02);
    const usedRight = new Set();
    const pairs = [];

    for (const L of lefts) {
      const match = rights.find(R => {
        if (usedRight.has(R.id)) return false;
        if (Math.abs(L.tris - R.tris) > 2) return false;
        const dx = Math.abs(L.worldCenter[0] + R.worldCenter[0]);
        const dy = Math.abs(L.worldCenter[1] - R.worldCenter[1]);
        const dz = Math.abs(L.worldCenter[2] - R.worldCenter[2]);
        const sx = Math.abs(L.worldSize[0] - R.worldSize[0]);
        const sy = Math.abs(L.worldSize[1] - R.worldSize[1]);
        const sz = Math.abs(L.worldSize[2] - R.worldSize[2]);
        return dx < tol && dy < tol && dz < tol && sx < tol && sy < tol && sz < tol;
      });
      if (match) {
        usedRight.add(match.id);
        pairs.push({ keep: L, drop: match });
      }
    }
    return pairs;
  }

  static mergeGeometriesSimple(THREE, geos) {
    if (!geos || !geos.length) return null;
    if (geos.length === 1) return geos[0].clone();

    const nonIdx = geos.map(g => {
      const cg = g.index ? g.toNonIndexed() : g.clone();
      if (!cg.attributes.normal) cg.computeVertexNormals();
      return cg;
    });

    let totalVerts = 0;
    let allHaveUv = true;
    for (const g of nonIdx) {
      const p = g.attributes.position;
      if (!p) continue;
      totalVerts += p.count;
      if (!g.attributes.uv) allHaveUv = false;
    }
    if (totalVerts === 0) return null;

    const posArr = new Float32Array(totalVerts * 3);
    const normArr = new Float32Array(totalVerts * 3);
    const uvArr = allHaveUv ? new Float32Array(totalVerts * 2) : null;

    let vOffset = 0;
    for (const g of nonIdx) {
      const p = g.attributes.position;
      const n = g.attributes.normal;
      if (!p) continue;
      const count = p.count;
      for (let i = 0; i < count; i++) {
        const vi3 = (vOffset + i) * 3;
        posArr[vi3] = p.getX(i);
        posArr[vi3 + 1] = p.getY(i);
        posArr[vi3 + 2] = p.getZ(i);
        if (n) {
          normArr[vi3] = n.getX(i);
          normArr[vi3 + 1] = n.getY(i);
          normArr[vi3 + 2] = n.getZ(i);
        }
        if (uvArr && g.attributes.uv) {
          const u = g.attributes.uv;
          const vi2 = (vOffset + i) * 2;
          uvArr[vi2] = u.getX(i);
          uvArr[vi2 + 1] = u.getY(i);
        }
      }
      vOffset += count;
      g.dispose();
    }

    const merged = new THREE.BufferGeometry();
    merged.setAttribute('position', new THREE.BufferAttribute(posArr, 3));
    merged.setAttribute('normal', new THREE.BufferAttribute(normArr, 3));
    if (uvArr) merged.setAttribute('uv', new THREE.BufferAttribute(uvArr, 2));
    merged.computeBoundingBox();
    merged.computeBoundingSphere();
    return merged;
  }

  static classifyArchitecturalPart(rec, keySlot = null) {
    const role = rec.tag || 'part';
    const [cx, cy, cz] = rec.worldCenter;
    const [sx, sy, sz] = rec.worldSize;
    const shelfY = keySlot ? keySlot.min[1] : 0.61;
    const keyFrontZ = keySlot ? keySlot.max[2] : 0.28;

    if (role === 'stand_legs' || /leg/i.test(rec.name)) {
      return { partName: 'Stand_Leg', role: 'stand_legs', colorGroup: 'legs' };
    }
    if (role === 'keybed_apron' || /keybedapron|keyslip/i.test(rec.name)) {
      return { partName: 'Keybed_Apron_3in', role: 'keybed_apron', colorGroup: 'apron' };
    }
    if (role === 'pedals' || /pedal|paddle/i.test(rec.name)) {
      if (sy > 0.045 || sz < 0.015) {
        return { partName: 'Pedal_Plate', role: 'pedals', colorGroup: 'hardware' };
      }
      if (Math.abs(cx) < 0.025 && sx < 0.09) {
        return { partName: 'Pedal_Middle', role: 'pedals', colorGroup: 'hardware' };
      }
      return { partName: 'Pedal_Side', role: 'pedals', colorGroup: 'hardware' };
    }
    if (role === 'back_lid' || (cy > shelfY + 0.55 && sy < 0.06 && sz > 0.15)) {
      return { partName: 'Case_TopLid', role: 'back_lid', colorGroup: 'lid' };
    }
    if (cz < -0.22 && sy > 0.6) {
      return { partName: 'Case_BackPanel', role: 'back_lid', colorGroup: 'back' };
    }
    if (Math.abs(cx) > 0.58 && sx < 0.08 && cy > shelfY - 0.03 && cy < shelfY + 0.25) {
      return { partName: 'Case_KeyCheek', role: 'case_body', colorGroup: 'cheeks' };
    }
    if (Math.abs(cx) > 0.58 && sy > 0.5) {
      return { partName: 'Case_SideWall', role: 'case_body', colorGroup: 'sides' };
    }
    if (cy > shelfY + 0.2 && cz > -0.15 && cz < keyFrontZ - 0.05 && sx > 0.6) {
      return { partName: 'Case_UpperFront', role: 'case_body', colorGroup: 'front' };
    }
    if (cy < shelfY && cz > -0.15 && sx > 0.6 && sy > 0.2) {
      return { partName: 'Case_LowerFront', role: 'case_body', colorGroup: 'front' };
    }
    if (Math.abs(cy - shelfY) < 0.05 && sx > 0.6 && sz > 0.1) {
      return { partName: 'Case_KeybedShelf', role: 'case_body', colorGroup: 'apron' };
    }
    return { partName: 'Case_Cabinet', role: 'case_body', colorGroup: 'primary' };
  }

  static buildCleanExportScene(THREE, records, opts = {}) {
    const exportScene = new THREE.Scene();
    exportScene.name = 'LunoPianoCase';

    const skipTags = new Set(['white_key', 'black_key', 'lowest_white_key', 'highest_white_key', 'chair_bench', 'decal_logo', 'remove']);
    const mirrorPairs = opts.deduplicateMirrors !== false ? GlbQueryTools.detectMirrorPairs(records) : [];
    const dropMirrorIds = new Set(mirrorPairs.map(p => p.drop.id));
    const keepMirrorSet = new Set(mirrorPairs.map(p => p.keep.id));

    const consolidate = opts.consolidateParts !== false;
    const normalizeMats = opts.normalizeMaterials !== false;

    const buckets = new Map();
    for (const r of records) {
      if (!r.visible || !r.mesh) continue;
      if (skipTags.has(r.tag)) continue;
      if (dropMirrorIds.has(r.id)) continue;

      const isMirrored = keepMirrorSet.has(r.id);
      const info = consolidate
        ? GlbQueryTools.classifyArchitecturalPart(r, opts.keybedSlot)
        : { partName: r.tag || r.name || 'Part', role: r.tag || 'part', colorGroup: 'primary' };

      const sampleMat = Array.isArray(r.mesh.material) ? r.mesh.material[0] : r.mesh.material;
      const matKey = !normalizeMats && sampleMat ? sampleMat.uuid : 'norm';
      const key = consolidate
        ? `${info.partName}__${isMirrored ? 'M' : 'S'}__${matKey}`
        : `${info.partName}__${r.id}`;

      let bucket = buckets.get(key);
      if (!bucket) {
        bucket = {
          partName: isMirrored ? `${info.partName}_MirrorX` : info.partName,
          role: info.role,
          colorGroup: info.colorGroup,
          isMirrored,
          geos: [],
          sampleMat
        };
        buckets.set(key, bucket);
      }

      r.mesh.updateMatrixWorld(true);
      const g = r.mesh.geometry.clone();
      g.applyMatrix4(r.mesh.matrixWorld);
      bucket.geos.push(g);
    }

    const matPrimary = new THREE.MeshPhysicalMaterial({
      name: 'Piano_Case_Base',
      color: 0x161920,
      roughness: 0.16,
      metalness: 0.05,
      clearcoat: 0.9,
      clearcoatRoughness: 0.08,
      side: THREE.DoubleSide
    });
    const matAccent = new THREE.MeshPhysicalMaterial({
      name: 'Piano_Case_Accent',
      color: 0x222733,
      roughness: 0.18,
      metalness: 0.06,
      clearcoat: 0.85,
      clearcoatRoughness: 0.1,
      side: THREE.DoubleSide
    });
    const matHardware = new THREE.MeshStandardMaterial({
      name: 'Piano_Brass_Hardware',
      color: 0xf5c55a,
      roughness: 0.22,
      metalness: 0.88,
      side: THREE.DoubleSide
    });

    const pickMat = (bucket) => {
      if (!normalizeMats && bucket.sampleMat) {
        const cm = bucket.sampleMat.clone();
        cm.side = THREE.DoubleSide;
        return cm;
      }
      if (bucket.colorGroup === 'hardware') return matHardware;
      if (bucket.colorGroup === 'lid' || bucket.colorGroup === 'apron' || bucket.colorGroup === 'cheeks') {
        return matAccent;
      }
      return matPrimary;
    };

    const exportedMeshes = [];
    const exportedParts = [];
    const fullBox = new THREE.Box3();

    buckets.forEach((bucket) => {
      const mergedGeo = GlbQueryTools.mergeGeometriesSimple(THREE, bucket.geos);
      bucket.geos.forEach(g => g.dispose());
      if (!mergedGeo) return;

      const mat = pickMat(bucket);
      const mesh = new THREE.Mesh(mergedGeo, mat);
      mesh.name = bucket.partName;
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      mesh.userData.pianoRole = bucket.role;
      mesh.userData.colorGroup = bucket.colorGroup;
      mesh.userData.paintable = bucket.colorGroup !== 'hardware';
      if (bucket.isMirrored) {
        mesh.userData.mirrorX = true;
        mesh.userData.mirrorPivotX = 0;
      }

      const triCount = mergedGeo.index
        ? Math.round(mergedGeo.index.count / 3)
        : Math.round(mergedGeo.attributes.position.count / 3);

      exportedParts.push({
        name: mesh.name,
        role: bucket.role,
        colorGroup: bucket.colorGroup,
        mirrorX: bucket.isMirrored,
        tris: triCount
      });

      if (mergedGeo.boundingBox) {
        fullBox.union(mergedGeo.boundingBox);
        if (bucket.isMirrored) {
          fullBox.min.x = Math.min(fullBox.min.x, -mergedGeo.boundingBox.max.x);
          fullBox.max.x = Math.max(fullBox.max.x, -mergedGeo.boundingBox.min.x);
        }
      }
      exportedMeshes.push(mesh);
    });

    let shiftX = 0, shiftY = 0, shiftZ = 0;
    if (!fullBox.isEmpty()) {
      shiftX = -(fullBox.min.x + fullBox.max.x) * 0.5;
      shiftY = -fullBox.min.y;
      shiftZ = -(fullBox.min.z + fullBox.max.z) * 0.5;
      if (Math.abs(shiftX) < 1e-4) shiftX = 0;
      for (const m of exportedMeshes) {
        m.geometry.translate(shiftX, shiftY, shiftZ);
        m.geometry.computeBoundingBox();
        m.geometry.computeBoundingSphere();
        exportScene.add(m);
      }
      fullBox.min.x += shiftX; fullBox.max.x += shiftX;
      fullBox.min.y += shiftY; fullBox.max.y += shiftY;
      fullBox.min.z += shiftZ; fullBox.max.z += shiftZ;
    }

    let bakedSlot = null;
    let hologramMount = null;
    if (opts.keybedSlot) {
      bakedSlot = {
        ...opts.keybedSlot,
        min: [
          Math.round((opts.keybedSlot.min[0] + shiftX) * 10000) / 10000,
          Math.round((opts.keybedSlot.min[1] + shiftY) * 10000) / 10000,
          Math.round((opts.keybedSlot.min[2] + shiftZ) * 10000) / 10000
        ],
        max: [
          Math.round((opts.keybedSlot.max[0] + shiftX) * 10000) / 10000,
          Math.round((opts.keybedSlot.max[1] + shiftY) * 10000) / 10000,
          Math.round((opts.keybedSlot.max[2] + shiftZ) * 10000) / 10000
        ]
      };

      const slotW = bakedSlot.max[0] - bakedSlot.min[0];
      const slotCx = (bakedSlot.min[0] + bakedSlot.max[0]) * 0.5;
      const whiteTopY = bakedSlot.min[1] + (bakedSlot.travelClearance !== undefined ? bakedSlot.travelClearance : 0.022);
      hologramMount = {
        style: opts.hologramStyle || 'upright-rail',
        center: [
          Math.round(slotCx * 10000) / 10000,
          Math.round((whiteTopY + 0.002) * 10000) / 10000,
          Math.round((bakedSlot.min[2] + 0.004) * 10000) / 10000
        ],
        width: Math.round(slotW * 0.96 * 10000) / 10000,
        deployHeight: 0.028,
        beamHeight: opts.hologramStyle === 'steampunk-brass' ? 0.36 : 0.42
      };
    }

    const roundArr = (v) => [
      Math.round(v.x * 10000) / 10000,
      Math.round(v.y * 10000) / 10000,
      Math.round(v.z * 10000) / 10000
    ];

    const boundsMeta = !fullBox.isEmpty()
      ? {
          min: roundArr(fullBox.min),
          max: roundArr(fullBox.max),
          size: roundArr(fullBox.getSize(new THREE.Vector3()))
        }
      : null;

    exportScene.userData.lunoAssetType = 'piano-case';
    exportScene.userData.lunoModule = 'Piano3D';
    exportScene.userData.pianoCaseMeta = {
      schema: 'piano3d-case-v1',
      version: 1,
      id: opts.caseId || opts.name || 'piano-case',
      label: opts.label || opts.name || 'Piano Case',
      canonicalAxes: { forward: '+Z', up: '+Y', lowKeys: '-X', highKeys: '+X' },
      colorHints: {
        primary: 'Main cabinet panels',
        lid: 'Top lid / rim',
        front: 'Front upper & lower panels',
        sides: 'Left & right side walls',
        cheeks: 'Keybed end cheeks',
        apron: '3" keybed apron & front lip',
        legs: 'Front support legs',
        back: 'Rear service panel (openable)',
        hardware: 'Pedals & brass plate'
      },
      bounds: boundsMeta,
      exportedParts: exportedParts.length,
      mirrorPairsDeduplicated: mirrorPairs.length,
      parts: exportedParts,
      keybedSlot: bakedSlot,
      hologramMount,
      createdAt: new Date().toISOString()
    };

    return {
      group: exportScene,
      exportedCount: exportedParts.length,
      mirrorPairsCount: mirrorPairs.length
    };
  }

  static flipGeometryWinding(geo) {
    if (!geo) return geo;
    const idx = geo.index;
    if (idx) {
      const arr = idx.array;
      for (let i = 0; i < arr.length; i += 3) {
        const tmp = arr[i + 1];
        arr[i + 1] = arr[i + 2];
        arr[i + 2] = tmp;
      }
      idx.needsUpdate = true;
    } else if (geo.attributes?.position) {
      for (const name of Object.keys(geo.attributes)) {
        const attr = geo.attributes[name];
        const sz = attr.itemSize;
        const arr = attr.array;
        for (let i = 0; i < attr.count; i += 3) {
          for (let c = 0; c < sz; c++) {
            const p1 = (i + 1) * sz + c;
            const p2 = (i + 2) * sz + c;
            const tmp = arr[p1];
            arr[p1] = arr[p2];
            arr[p2] = tmp;
          }
        }
        attr.needsUpdate = true;
      }
    }
    geo.computeVertexNormals();
    return geo;
  }

  static reassembleMirrors(THREE, rootObj) {
    if (!rootObj) return 0;
    const toMirror = [];
    rootObj.traverse((node) => {
      if (node.isMesh) {
        node.geometry?.computeBoundingBox?.();
        const bb = node.geometry?.boundingBox;
        if (bb) {
          const sx = bb.max.x - bb.min.x;
          const sy = bb.max.y - bb.min.y;
          const sz = bb.max.z - bb.min.z;
          if (sx < 0.004 || sy < 0.004 || sz < 0.004) {
            const mats = Array.isArray(node.material) ? node.material : [node.material];
            mats.forEach(m => { if (m) m.side = THREE.DoubleSide; });
          }
        }
        if (node.userData?.mirrorX === true) {
          toMirror.push(node);
        }
      }
    });

    let added = 0;
    for (const src of toMirror) {
      const twinGeo = src.geometry.clone();
      const pos = twinGeo.attributes?.position;
      if (pos) {
        for (let i = 0; i < pos.count; i++) {
          pos.setX(i, -pos.getX(i));
        }
        pos.needsUpdate = true;
      }
      GlbQueryTools.flipGeometryWinding(twinGeo);
      twinGeo.computeBoundingBox();
      twinGeo.computeBoundingSphere();

      const twin = new THREE.Mesh(twinGeo, src.material);
      twin.name = src.name.replace('_MirrorX', '_MirroredTwin');
      twin.position.set(-src.position.x, src.position.y, src.position.z);
      twin.castShadow = src.castShadow;
      twin.receiveShadow = src.receiveShadow;
      twin.userData = { ...src.userData, mirrorX: false, isMirrorTwin: true };
      if (src.parent) src.parent.add(twin);
      added++;
    }
    return added;
  }

  static findPianoCaseMeta(rootObj) {
    if (!rootObj) return null;
    const isMatch = (ud) => Boolean(
      ud && (ud.lunoAssetType === 'piano-case' || ud.pianoCaseMeta?.schema === 'piano3d-case-v1')
    );
    if (isMatch(rootObj.userData)) {
      return { meta: rootObj.userData.pianoCaseMeta, holder: rootObj };
    }
    let found = null;
    rootObj.traverse((n) => {
      if (!found && isMatch(n.userData)) {
        found = { meta: n.userData.pianoCaseMeta, holder: n };
      }
    });
    return found;
  }

  static detectKnownSourceModel() {
      // Removed one-off source presets now that standard piano3d-case-v1 GLBs are exported.
      return null;
    }
  static buildProceduralUprightCase(THREE, bounds, opts = {}) {
    const min = bounds?.min || [-0.7, 0, -0.55];
    const max = bounds?.max || [0.7, 1.26, 0.06];
    const slot = opts.keybedSlot || { min: [-0.633, 0.616, -0.107], max: [0.634, 0.638, 0.049] };

    const W = max[0] - min[0];
    const H = max[1] - min[1];
    const backZ = min[2];
    const bodyFrontZ = slot.min[2] - 0.012;
    const bodyD = Math.max(0.24, bodyFrontZ - backZ);
    const bodyCz = (backZ + bodyFrontZ) * 0.5;
    const shelfY = slot.min[1];
    const shelfThick = 0.076;
    const keyFrontZ = slot.max[2] + 0.016;
    const cheekW = Math.max(0.035, (W - (slot.max[0] - slot.min[0])) * 0.5);

    const palette = opts.palette || [0xff3b6b, 0x38bdf8, 0xfbbf24, 0xa855f7, 0x34d399, 0xf97316, 0xe879f9];
    const mkMat = (hex, rough = 0.16, metal = 0.06) =>
      new THREE.MeshPhysicalMaterial({ color: hex, roughness, metalness: metal, clearcoat: 1.0, clearcoatRoughness: 0.08 });

    const root = new THREE.Group();
    root.name = 'ProceduralUprightCase';

    const addBox = (name, w, h, d, x, y, z, color, role) => {
      const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mkMat(color));
      m.name = name;
      m.position.set(x, y, z);
      m.castShadow = m.receiveShadow = true;
      m.userData.pianoRole = role || 'case_body';
      m.userData.paintable = true;
      root.add(m);
      return m;
    };

    const lowerH = Math.max(0.1, shelfY - shelfThick);
    addBox('LowerCabinet', W - cheekW * 0.5, lowerH, bodyD * 0.88, 0, lowerH * 0.5, bodyCz - bodyD * 0.06, palette[0], 'case_body');

    const upperH = Math.max(0.2, H - shelfY - 0.05);
    addBox('UpperFrontPanel', W - cheekW * 1.4, upperH, 0.04, 0, shelfY + upperH * 0.5, bodyFrontZ - 0.02, palette[1], 'case_body');
    addBox('UpperSideLeft', cheekW, upperH, bodyD, min[0] + cheekW * 0.5, shelfY + upperH * 0.5, bodyCz, palette[3], 'case_body');
    addBox('UpperSideRight', cheekW, upperH, bodyD, max[0] - cheekW * 0.5, shelfY + upperH * 0.5, bodyCz, palette[3], 'case_body');

    addBox('TopLid', W + 0.02, 0.038, bodyD + 0.04, 0, H - 0.019, bodyCz + 0.01, palette[2], 'back_lid');

    const shelfD = keyFrontZ - backZ;
    addBox('KeybedApron_3in', W, shelfThick, shelfD, 0, shelfY - shelfThick * 0.5, (backZ + keyFrontZ) * 0.5, palette[4], 'keybed_apron');
    addBox('KeybedFrontSlip', W, 0.016, 0.014, 0, shelfY + 0.008, keyFrontZ - 0.007, palette[4], 'keybed_apron');

    const cheekD = keyFrontZ - bodyFrontZ;
    const cheekH = 0.072;
    addBox('KeyCheekLeft', cheekW, cheekH, cheekD, min[0] + cheekW * 0.5, shelfY + cheekH * 0.5, (bodyFrontZ + keyFrontZ) * 0.5, palette[5], 'case_body');
    addBox('KeyCheekRight', cheekW, cheekH, cheekD, max[0] - cheekW * 0.5, shelfY + cheekH * 0.5, (bodyFrontZ + keyFrontZ) * 0.5, palette[5], 'case_body');

    const legH = Math.max(0.1, shelfY - shelfThick);
    const legGeo = new THREE.CylinderGeometry(0.022, 0.015, legH, 16);
    const legMat = mkMat(palette[6], 0.2, 0.12);
    [-1, 1].forEach((side) => {
      const leg = new THREE.Mesh(legGeo, legMat.clone());
      leg.name = side < 0 ? 'FrontLegLeft' : 'FrontLegRight';
      leg.position.set(side * (W * 0.5 - cheekW * 0.7), legH * 0.5, keyFrontZ - 0.035);
      leg.castShadow = leg.receiveShadow = true;
      leg.userData.pianoRole = 'stand_legs';
      leg.userData.paintable = true;
      root.add(leg);
    });

    const brassMat = mkMat(0xfbbf24, 0.22, 0.9);
    const plate = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.07, 0.015), brassMat);
    plate.name = 'PedalPlate';
    plate.position.set(0, 0.045, bodyFrontZ - 0.02);
    plate.userData.pianoRole = 'pedals';
    root.add(plate);
    [-0.075, 0, 0.075].forEach((px, idx) => {
      const p = new THREE.Mesh(new THREE.BoxGeometry(0.024, 0.014, 0.09), brassMat);
      p.name = `Pedal_${idx + 1}`;
      p.position.set(px, 0.035, bodyFrontZ + 0.025);
      p.userData.pianoRole = 'pedals';
      root.add(p);
    });

    const backPivot = new THREE.Group();
    backPivot.name = 'BackDoorPivot';
    backPivot.position.set(min[0] + cheekW * 0.5, shelfY, backZ + 0.015);
    const doorW = W - cheekW;
    const doorMesh = new THREE.Mesh(
      new THREE.BoxGeometry(doorW, upperH, 0.024),
      mkMat(0x0ea5e9, 0.22, 0.12)
    );
    doorMesh.name = 'HingedBackPanel';
    doorMesh.position.set(doorW * 0.5, upperH * 0.5, 0);
    doorMesh.castShadow = doorMesh.receiveShadow = true;
    doorMesh.userData.pianoRole = 'back_lid';
    doorMesh.userData.paintable = true;
    backPivot.add(doorMesh);
    root.add(backPivot);

    const holoGroup = new THREE.Group();
    holoGroup.name = 'HologramProjector';
    holoGroup.position.set(0, shelfY + upperH * 0.35, bodyCz);
    const baseCyl = new THREE.Mesh(
      new THREE.CylinderGeometry(0.09, 0.12, 0.05, 24),
      mkMat(0x334155, 0.25, 0.85)
    );
    const emitter = new THREE.Mesh(
      new THREE.SphereGeometry(0.045, 20, 16),
      new THREE.MeshBasicMaterial({ color: 0x38bdf8 })
    );
    emitter.position.y = 0.04;
    const beam = new THREE.Mesh(
      new THREE.ConeGeometry(0.18, 0.32, 24, 1, true),
      new THREE.MeshBasicMaterial({ color: 0x38bdf8, transparent: true, opacity: 0.22, side: THREE.DoubleSide })
    );
    beam.position.y = 0.20;
    beam.rotation.x = Math.PI;
    holoGroup.add(baseCyl, emitter, beam);
    root.add(holoGroup);

    root.userData.backDoorPivot = backPivot;
    root.userData.hologramProjector = holoGroup;
    return root;
  }
}

globalThis.GlbQueryTools = GlbQueryTools;
if (typeof module !== 'undefined' && module.exports) module.exports = GlbQueryTools;