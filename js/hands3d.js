// Mains en 3D : une vraie main articulée (25 articulations), éclairée, posée sur les touches
// par cinématique inverse. Rendu avec three.js dans un canvas WebGL hors écran, recopié sur le
// canvas des notes. La pose (où va chaque doigt, quelle main passe dessus) vient de hands.js ;
// si la 3D n'est pas disponible, c'est le dessin 2D de hands.js qui est utilisé.
//
// Repère du monde : x = x de l'écran (px), z = profondeur du clavier, y = hauteur au-dessus des
// touches blanches. Caméra orthographique inclinée comme le regard du pianiste : le plan des
// touches reste aligné sur le clavier dessiné en 2D (y écran = z·sin e − hauteur·cos e).
(function () {
  const PA = (window.PA = window.PA || {});
  const H3 = (PA.hands3d = { ready: false, failed: false });
  const FINGERS = ['thumb', 'index-finger', 'middle-finger', 'ring-finger', 'pinky-finger'];
  const KEY_M = 0.0235; // largeur d'une touche blanche, en mètres
  const MODEL_K = 1.06; // le modèle est un peu petit : on le grossit légèrement
  let T, renderer, scene, camera, sun, hemi, rim, catcher, loading = null;
  // réglages du rendu et de la pose (modifiables pour les essais)
  const cfg = (H3.cfg = {
    hK: 58, reach: [34, 54, 59, 56, 46], lift: 12, liftFree: 22, pitch: 0.1, roll: 0.12,
    gMin: 0.88, gMax: 0.88, badgeK: 0.75, badgeAt: 1, sat: 0.82, exposure: 0.95, env: 0.15, sun: 1.9, hemi: 0.13, rim: 1.8, rimDir: [-700, 350, 400], sunDir: [-450, 1000, 120],
  });
  const models = {};
  const tmp = {};

  // tablettes et petites configurations : maillage plus léger, ombres et résolution réduites
  const lightDevice = () => (navigator.deviceMemory && navigator.deviceMemory < 8) || (window.matchMedia && matchMedia('(pointer: coarse)').matches);
  let sup = null;
  H3.supported = function () {
    if (sup !== null) return sup;
    if (location.protocol === 'file:') return (sup = false); // modules et modèles non chargeables en file://
    try {
      const c = document.createElement('canvas');
      return (sup = !!(window.WebGLRenderingContext && (c.getContext('webgl2') || c.getContext('webgl'))));
    } catch (e) {
      return (sup = false);
    }
  };

  H3.init = function () {
    if (loading) return loading;
    loading = (async () => {
      T = await import(new URL('vendor/three/three-hands.min.js', document.baseURI).href);
      tmp.v = [0, 1, 2, 3, 4, 5].map(() => new T.Vector3());
      tmp.q = [0, 1, 2].map(() => new T.Quaternion());
      renderer = new T.WebGLRenderer({ antialias: true, alpha: true, premultipliedAlpha: true, powerPreference: 'low-power' });
      renderer.setClearColor(0x000000, 0);
      renderer.domElement.addEventListener('webglcontextlost', () => {
        H3.ready = false;
        H3.failed = true; // on repasse au dessin 2D
      });
      renderer.outputColorSpace = T.SRGBColorSpace;
      renderer.toneMapping = T.NeutralToneMapping;
      renderer.toneMappingExposure = 0.95;
      renderer.shadowMap.enabled = true;
      renderer.shadowMap.type = T.PCFSoftShadowMap;
      scene = new T.Scene();
      const pm = new T.PMREMGenerator(renderer);
      scene.environment = pm.fromScene(new T.RoomEnvironment(), 0.04).texture;
      scene.environmentIntensity = 0.45;
      pm.dispose();
      camera = new T.OrthographicCamera(0, 1, 0, -1, 100, 6000);
      camera.position.set(0, 3000, 0);
      camera.up.set(0, 0, -1);
      camera.lookAt(0, 0, 0);
      // lumière principale, venant du haut et de l'arrière-gauche du clavier, avec ombres douces
      sun = new T.DirectionalLight(0xfff4ea, 2.4);
      sun.castShadow = true;
      sun.shadow.mapSize.set(lightDevice() ? 1024 : 2048, lightDevice() ? 512 : 1024);
      sun.shadow.bias = -0.0004;
      sun.shadow.normalBias = 0.6;
      sun.shadow.radius = 4;
      scene.add(sun, sun.target);
      hemi = new T.HemisphereLight(0xfff1e6, 0x2a2230, 0.35);
      scene.add(hemi);
      // contre-jour léger qui dessine le contour des doigts
      rim = new T.DirectionalLight(0xffe2d0, 0.7);
      rim.position.set(600, 400, -900);
      scene.add(rim);
      // plan invisible qui ne reçoit que l'ombre des mains, posé sur les touches
      catcher = new T.Mesh(new T.PlaneGeometry(1, 1), new T.ShadowMaterial({ opacity: 0.34, color: 0x1a0d05 }));
      catcher.rotation.x = -Math.PI / 2;
      catcher.receiveShadow = true;
      scene.add(catcher);
      const loader = new T.GLTFLoader();
      for (const hd of ['L', 'R']) {
        const g = await loader.loadAsync(new URL(`vendor/hands/${hd === 'L' ? 'left' : 'right'}.glb`, document.baseURI).href);
        models[hd] = setupModel(g.scene, hd);
        scene.add(models[hd].root);
      }
      H3._dbg = () => ({ T, scene, renderer, camera, models, sun });
      H3.ready = true;
    })().catch((e) => {
      console.warn('Mains 3D indisponibles :', e);
      H3.failed = true;
    });
    return loading;
  };

  // ---------- Préparation du modèle ----------
  function setupModel(root, hd) {
    root.updateMatrixWorld(true);
    let mesh = null;
    const bones = {};
    root.traverse((o) => {
      if (o.isSkinnedMesh) mesh = o;
      if (o.isBone) bones[o.name] = o;
    });
    const wp = (name) => bones[name].getWorldPosition(new T.Vector3());
    // les os sont tous enfants directs de l'armature : on place chacun (position + rotation)
    const rest = {}, restPos = {};
    Object.values(bones).forEach((b) => {
      rest[b.name] = b.quaternion.clone();
      restPos[b.name] = b.position.clone();
    });
    const armature = bones.wrist.parent;
    const armQ = armature.getWorldQuaternion(new T.Quaternion());
    const armInv = new T.Matrix4().copy(armature.matrixWorld).invert();
    // repère de la main au repos : f vers les doigts, b dos de la main, t vers le pouce
    const wrist = wp('wrist');
    const mcp = FINGERS.slice(1).map((f) => wp(f + '-phalanx-proximal'));
    const mcpC = mcp.reduce((a, v) => a.add(v), new T.Vector3()).multiplyScalar(1 / 4);
    const f = mcpC.clone().sub(wrist).normalize();
    const across = mcp[0].clone().sub(mcp[3]);
    let b = new T.Vector3().crossVectors(f, across).normalize();
    // le bout du pouce est du côté de la paume : le dos est de l'autre côté
    if (b.dot(wp('thumb-tip').sub(mcpC)) > 0) b.negate();
    const t = new T.Vector3().crossVectors(b, f).normalize();
    b = new T.Vector3().crossVectors(f, t).normalize();
    const basis = new T.Matrix4().makeBasis(t, b, f);
    // chaînes des doigts : positions et longueurs au repos (unités du modèle)
    const chains = FINGERS.map((name, i) => {
      const names = i === 0 ? ['thumb-metacarpal', 'thumb-phalanx-proximal', 'thumb-phalanx-distal', 'thumb-tip'] : [name + '-phalanx-proximal', name + '-phalanx-intermediate', name + '-phalanx-distal', name + '-tip'];
      const pts = names.map(wp);
      const ch = { bones: names.map((n) => bones[n]), pts, len: pts.slice(1).map((p, k) => p.distanceTo(pts[k])) };
      if (i === 0) {
        // plan de flexion du pouce : côté bombé de la chaîne au repos
        const c = pts[3].clone().sub(pts[1]).normalize();
        const m = pts[2].clone().sub(pts[1].clone().add(pts[3]).multiplyScalar(0.5));
        m.sub(c.clone().multiplyScalar(m.dot(c)));
        ch.n = m.length() > 1e-4 ? m.normalize() : b.clone();
      }
      return ch;
    });
    // matière : peau
    const skin = new T.MeshPhysicalMaterial({ color: 0xe2ad88, roughness: 0.5, metalness: 0, sheen: 0.25, sheenRoughness: 0.5, sheenColor: new T.Color(0xffb8a0), specularIntensity: 0.6 });
    mesh.material = skin;
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    mesh.frustumCulled = false;
    // le modèle est assez grossier : subdivision de Loop pour des formes lisses
    mesh.geometry = subdivide(mesh.geometry, lightDevice() ? 1 : 2, (P, W) => sculpt(P, wp, b, wrist, mcpC));
    skin.vertexColors = true;
    addCreases(mesh.geometry, wp, b);
    skinShader(skin, true);
    const nailMat = new T.MeshPhysicalMaterial({ color: 0xf0d3c6, roughness: 0.3, clearcoat: 0.6, clearcoatRoughness: 0.25, sheen: 0 });
    addNails(mesh, bones, b, nailMat);
    // avant-bras et manche, accrochés au poignet
    const arm = new T.Group();
    // repère de l'avant-bras : axe des cylindres (y) vers le coude, z vers le dos de la main
    const armBasis = new T.Matrix4().makeBasis(t.clone().negate(), f.clone().negate(), b);
    const toArm = new T.Quaternion().setFromRotationMatrix(armBasis);
    // l'avant-bras n'a pas de couleurs par sommet : sa propre matière de peau
    const armSkin = new T.MeshPhysicalMaterial({ color: 0xe2ad88, roughness: 0.6, sheen: 0.25, sheenRoughness: 0.5, sheenColor: new T.Color(0xffb8a0), specularIntensity: 0.6 });
    skinShader(armSkin);
    // profil de l'avant-bras : part de l'intérieur du poignet (même section), s'élargit vers le coude
    const prof = [[0.0238, -0.004], [0.0246, 0.012], [0.0262, 0.05], [0.0292, 0.11], [0.0305, 0.17], [0.029, 0.24]].map(([r, y]) => new T.Vector2(r, y));
    const fore = new T.Mesh(new T.LatheGeometry(prof, 40), armSkin);
    fore.position.copy(f.clone().multiplyScalar(-0.002));
    fore.quaternion.copy(toArm);
    fore.scale.set(1.06, 1, 0.74); // avant-bras plus large qu'épais
    fore.castShadow = true;
    const sleeveMat = new T.MeshStandardMaterial({ color: 0x4fb4ff, roughness: 0.95 });
    const sleeve = new T.Mesh(new T.CylinderGeometry(0.033, 0.037, 0.22, 32, 1, false), sleeveMat);
    sleeve.position.copy(f.clone().multiplyScalar(-0.2 - 0.11));
    sleeve.quaternion.copy(toArm);
    sleeve.scale.set(1.08, 1, 0.8);
    sleeve.castShadow = true;
    arm.add(fore, sleeve);
    arm.position.copy(wrist);
    const holder = new T.Group();
    holder.add(root);
    root.add(arm);
    return { nailMat, armSkin, root: holder, inner: root, mesh, bones, rest, restPos, armQ, armQi: armQ.clone().invert(), armInv, basis, mcpC, chains, skin, sleeveMat, f, b, t, hd };
  }

  // ---------- Subdivision de Loop (positions lissées, poids de peau interpolés) ----------
  function subdivide(geo, levels, prep) {
    const pa = geo.attributes.position, si = geo.attributes.skinIndex, sw = geo.attributes.skinWeight;
    // soudure des sommets dupliqués (coutures d'UV) pour avoir une vraie topologie
    const map = new Map(), remap = [];
    let P = [], W = [];
    for (let i = 0; i < pa.count; i++) {
      const k = pa.getX(i).toFixed(5) + ',' + pa.getY(i).toFixed(5) + ',' + pa.getZ(i).toFixed(5);
      let j = map.get(k);
      if (j === undefined) {
        j = P.length / 3;
        map.set(k, j);
        P.push(pa.getX(i), pa.getY(i), pa.getZ(i));
        const w = new Map();
        for (let c = 0; c < 4; c++) {
          const wt = sw.getComponent(i, c);
          if (wt > 0) w.set(si.getComponent(i, c), wt);
        }
        W.push(w);
      }
      remap.push(j);
    }
    // retouches du modèle (jointures, tendons) et teinte de la peau, avant le lissage
    let C = prep ? prep(P, W) : P.map(() => 1);
    const idx = geo.index.array;
    let F = [];
    for (let i = 0; i < idx.length; i++) F.push(remap[idx[i]]);
    const mix = (list) => {
      const out = new Map();
      list.forEach(([w, f]) => w.forEach((v, b) => out.set(b, (out.get(b) || 0) + v * f)));
      return out;
    };
    for (let lv = 0; lv < levels; lv++) {
      const n = P.length / 3;
      const edges = new Map(), nb = Array.from({ length: n }, () => new Set());
      const ek = (a, b) => (a < b ? a * 1e6 + b : b * 1e6 + a);
      for (let f = 0; f < F.length; f += 3) {
        for (let e = 0; e < 3; e++) {
          const a = F[f + e], b = F[f + ((e + 1) % 3)], c = F[f + ((e + 2) % 3)];
          const k = ek(a, b);
          let E = edges.get(k);
          if (!E) edges.set(k, (E = { a, b, opp: [] }));
          E.opp.push(c);
          nb[a].add(b);
          nb[b].add(a);
        }
      }
      const NP = [], NW = [], NC = [];
      const bnd = new Array(n).fill(null);
      edges.forEach((E) => {
        if (E.opp.length === 1) {
          (bnd[E.a] = bnd[E.a] || []).push(E.b);
          (bnd[E.b] = bnd[E.b] || []).push(E.a);
        }
      });
      // sommets d'origine, repositionnés
      for (let v = 0; v < n; v++) {
        let x = P[v * 3], y = P[v * 3 + 1], z = P[v * 3 + 2];
        if (bnd[v] && bnd[v].length >= 2) {
          const [p, q] = bnd[v];
          x = 0.75 * x + 0.125 * (P[p * 3] + P[q * 3]);
          y = 0.75 * y + 0.125 * (P[p * 3 + 1] + P[q * 3 + 1]);
          z = 0.75 * z + 0.125 * (P[p * 3 + 2] + P[q * 3 + 2]);
        } else if (!bnd[v]) {
          const k = nb[v].size, be = k === 3 ? 3 / 16 : 3 / (8 * k);
          let sx = 0, sy = 0, sz = 0;
          nb[v].forEach((u) => {
            sx += P[u * 3];
            sy += P[u * 3 + 1];
            sz += P[u * 3 + 2];
          });
          x = (1 - k * be) * x + be * sx;
          y = (1 - k * be) * y + be * sy;
          z = (1 - k * be) * z + be * sz;
        }
        NP.push(x, y, z);
        NW.push(W[v]);
        NC.push(C[v * 3], C[v * 3 + 1], C[v * 3 + 2]);
      }
      // sommets au milieu des arêtes
      edges.forEach((E) => {
        const { a, b, opp } = E;
        E.i = NP.length / 3;
        for (let c = 0; c < 3; c++) {
          let val = 0.5 * (P[a * 3 + c] + P[b * 3 + c]);
          if (opp.length === 2) val = 0.375 * (P[a * 3 + c] + P[b * 3 + c]) + 0.125 * (P[opp[0] * 3 + c] + P[opp[1] * 3 + c]);
          NP.push(val);
        }
        NW.push(mix([[W[a], 0.5], [W[b], 0.5]]));
        for (let c = 0; c < 3; c++) NC.push(0.5 * (C[a * 3 + c] + C[b * 3 + c]));
      });
      const NF = [];
      for (let f = 0; f < F.length; f += 3) {
        const a = F[f], b = F[f + 1], c = F[f + 2];
        const ab = edges.get(ek(a, b)).i, bc = edges.get(ek(b, c)).i, ca = edges.get(ek(c, a)).i;
        NF.push(a, ab, ca, ab, b, bc, ca, bc, c, ab, bc, ca);
      }
      P = NP;
      W = NW;
      C = NC;
      F = NF;
    }
    const n = P.length / 3;
    const SI = new Uint16Array(n * 4), SW = new Float32Array(n * 4);
    W.forEach((w, v) => {
      const top = [...w.entries()].sort((p, q) => q[1] - p[1]).slice(0, 4);
      const sum = top.reduce((a, x) => a + x[1], 0) || 1;
      top.forEach(([b, wt], c) => {
        SI[v * 4 + c] = b;
        SW[v * 4 + c] = wt / sum;
      });
    });
    const out = new T.BufferGeometry();
    out.setAttribute('position', new T.Float32BufferAttribute(P, 3));
    out.setAttribute('skinIndex', new T.Uint16BufferAttribute(SI, 4));
    out.setAttribute('skinWeight', new T.Float32BufferAttribute(SW, 4));
    out.setIndex(F);
    out.computeVertexNormals();
    // occlusion approchée : les creux (entre les doigts, autour des ongles, plis) sont plus sombres
    const N = out.attributes.normal.array, nbs = Array.from({ length: n }, () => []);
    for (let f = 0; f < F.length; f += 3)
      for (let e = 0; e < 3; e++) {
        const a = F[f + e], b = F[f + ((e + 1) % 3)];
        nbs[a].push(b);
        nbs[b].push(a);
      }
    let ao = new Float32Array(n);
    for (let v = 0; v < n; v++) {
      let c = 0;
      nbs[v].forEach((u) => {
        const dx = P[u * 3] - P[v * 3], dy = P[u * 3 + 1] - P[v * 3 + 1], dz = P[u * 3 + 2] - P[v * 3 + 2];
        const l = Math.hypot(dx, dy, dz) || 1;
        c += (dx * N[v * 3] + dy * N[v * 3 + 1] + dz * N[v * 3 + 2]) / l;
      });
      ao[v] = c / (nbs[v].length || 1);
    }
    for (let pass = 0; pass < 3; pass++) {
      const a2 = new Float32Array(n);
      for (let v = 0; v < n; v++) {
        let sum = ao[v];
        nbs[v].forEach((u) => (sum += ao[u]));
        a2[v] = sum / (nbs[v].length + 1);
      }
      ao = a2;
    }
    const col = new Float32Array(n * 3);
    for (let v = 0; v < n; v++) {
      const k = Math.max(0.55, Math.min(1, 1 - Math.max(0, ao[v]) * 2.2 * (1 << levels) * 0.5));
      for (let c = 0; c < 3; c++) col[v * 3 + c] = C[v * 3 + c] * k;
    }
    out.setAttribute('color', new T.Float32BufferAttribute(col, 3));
    return out;
  }

  // Retouches anatomiques sur le maillage au repos (en mètres) et teinte de la peau par zone.
  function sculpt(P, wp, back, wrist, mcpC) {
    const n = P.length / 3, C = new Array(n * 3).fill(1);
    const V = new T.Vector3(), D = new T.Vector3();
    const joints = FINGERS.map((f, i) => (i === 0 ? ['thumb-phalanx-proximal', 'thumb-phalanx-distal', 'thumb-tip'] : [f + '-phalanx-proximal', f + '-phalanx-intermediate', f + '-phalanx-distal', f + '-tip']).map(wp));
    const g = (d, r) => Math.exp(-((d / r) ** 2));
    for (let v = 0; v < n; v++) {
      V.set(P[v * 3], P[v * 3 + 1], P[v * 3 + 2]);
      let push = 0, red = 0, pink = 0;
      joints.forEach((J, i) => {
        const thumb = i === 0;
        // bosses des jointures (côté dos) : métacarpe, puis articulations des phalanges
        const bumps = thumb ? [[0, 0.0013, 0.007], [1, 0.0008, 0.005]] : [[0, 0.0028, 0.0085], [1, 0.0013, 0.0058], [2, 0.0006, 0.0045]];
        bumps.forEach(([k, amt, rad]) => {
          D.copy(V).sub(J[k]);
          const up = D.dot(back);
          if (up <= 0) return;
          const d = D.length();
          push += amt * g(d, rad) * Math.min(1, up / 0.004);
          red += g(d, rad * 1.5) * (k === 0 ? 0.6 : 1);
        });
        // tendons sur le dos de la main, des jointures vers le poignet
        if (!thumb) {
          const A = J[0], B = wrist.clone().add(J[0].clone().sub(mcpC).multiplyScalar(0.3));
          const AB = B.clone().sub(A), L = AB.length();
          AB.normalize();
          D.copy(V).sub(A);
          const u = D.dot(AB);
          if (u > 0.004 && u < L * 0.8 && D.dot(back) > 0) {
            const perp = D.clone().sub(AB.clone().multiplyScalar(u));
            const side = perp.clone().sub(back.clone().multiplyScalar(perp.dot(back))).length();
            push += 0.001 * g(side, 0.0022) * Math.sin(Math.PI * Math.min(1, u / (L * 0.8)));
          }
        }
        // bouts des doigts plus roses
        pink += g(V.distanceTo(J[J.length - 1]), 0.011);
      });
      // creux entre les jointures, sur le dos de la main
      for (let k = 1; k < 4; k++) {
        const A = joints[k][0], B = joints[k + 1][0];
          const mid = A.clone().add(B).multiplyScalar(0.5);
        D.copy(V).sub(mid);
        if (D.dot(back) > 0) push -= 0.0012 * g(D.length(), 0.006);
      }
      if (push) {
        P[v * 3] += back.x * push;
        P[v * 3 + 1] += back.y * push;
        P[v * 3 + 2] += back.z * push;
      }
      // teinte (multiplicateurs, espace linéaire)
      const r = Math.min(1, red * 0.5), pk = Math.min(1, pink);
      C[v * 3] = 1;
      C[v * 3 + 1] = 1 - 0.16 * r - 0.1 * pk;
      C[v * 3 + 2] = 1 - 0.14 * r - 0.08 * pk;
      // paume (côté intérieur) plus claire et plus jaune
      D.copy(V).sub(mcpC);
      if (D.dot(back) < -0.004) {
        C[v * 3] *= 1.08;
        C[v * 3 + 1] *= 1.04;
        C[v * 3 + 2] *= 0.96;
      }
    }
    return C;
  }

  // Plis de la peau sur le dos des articulations des doigts : pour chaque sommet, distance (mm)
  // à l'articulation le long du doigt et poids (côté dos, près de l'articulation).
  function addCreases(geo, wp, back) {
    const P = geo.attributes.position, n = P.count, out = new Float32Array(n * 2);
    const V = new T.Vector3(), D = new T.Vector3(), L = new T.Vector3();
    const J = [];
    FINGERS.forEach((f, i) => {
      const names = i === 0 ? ['thumb-phalanx-proximal', 'thumb-phalanx-distal', 'thumb-tip'] : [f + '-phalanx-proximal', f + '-phalanx-intermediate', f + '-phalanx-distal', f + '-tip'];
      const pts = names.map(wp);
      for (let k = 1; k < pts.length - 1; k++) J.push({ p: pts[k], ax: pts[k + 1].clone().sub(pts[k - 1]).normalize(), amp: k === 1 ? 1 : 0.6, r: i === 0 ? 0.0045 : 0.0036 });
      // jointure (MCP) : plis plus larges et plus doux
      if (i) J.push({ p: pts[0], ax: pts[1].clone().sub(pts[0]).normalize(), amp: 0.45, r: 0.005 });
    });
    for (let v = 0; v < n; v++) {
      V.fromBufferAttribute(P, v);
      let best = 0, bu = 0;
      J.forEach((j) => {
        D.copy(V).sub(j.p);
        const u = D.dot(j.ax);
        L.copy(D).addScaledVector(j.ax, -u);
        const lat = L.length();
        if (lat > 0.013) return;
        const dorsal = L.dot(back) / (lat || 1); // 1 = plein dos du doigt
        if (dorsal <= 0.2) return;
        const w = j.amp * Math.exp(-((u / j.r) ** 2)) * Math.min(1, (dorsal - 0.2) / 0.5);
        if (w > best) {
          best = w;
          bu = u * 1000;
        }
      });
      out[v * 2] = bu;
      out[v * 2 + 1] = best;
    }
    geo.setAttribute('crease', new T.Float32BufferAttribute(out, 2));
  }

  // Peau : petites irrégularités (relief et pores) et translucidité rougeâtre sur les bords.
  function skinShader(mat, creases) {
    mat.defines = mat.defines || {};
    if (creases) mat.defines.SKIN_CREASE = '';
    mat.onBeforeCompile = (sh) => {
      sh.vertexShader = sh.vertexShader
        .replace('#include <common>', '#include <common>\nvarying vec3 vBindPos;\n#ifdef SKIN_CREASE\nattribute vec2 crease;\nvarying vec2 vCrease;\n#endif')
        .replace('#include <begin_vertex>', '#include <begin_vertex>\nvBindPos = position;\n#ifdef SKIN_CREASE\nvCrease = crease;\n#endif');
      sh.fragmentShader = sh.fragmentShader
        .replace(
          '#include <common>',
          `#include <common>
varying vec3 vBindPos;
#ifdef SKIN_CREASE
varying vec2 vCrease;
#endif
float hh(vec3 p) { return fract(sin(dot(p, vec3(127.1, 311.7, 74.7))) * 43758.5453); }
float vn(vec3 p) { vec3 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(mix(hh(i), hh(i + vec3(1,0,0)), f.x), mix(hh(i + vec3(0,1,0)), hh(i + vec3(1,1,0)), f.x), f.y),
             mix(mix(hh(i + vec3(0,0,1)), hh(i + vec3(1,0,1)), f.x), mix(hh(i + vec3(0,1,1)), hh(i + vec3(1,1,1)), f.x), f.y), f.z); }
vec3 vgrad(vec3 p) { float e = 0.35, c = vn(p); return vec3(vn(p + vec3(e,0,0)) - c, vn(p + vec3(0,e,0)) - c, vn(p + vec3(0,0,e)) - c) / e; }`
        )
        .replace(
          '#include <color_fragment>',
          `#include <color_fragment>
#ifdef SKIN_CREASE
{ float wob = vn(vBindPos * 900.0) * 0.5;
  float ln = pow(0.5 + 0.5 * cos((vCrease.x + wob) * 6.2832 / 1.25), 6.0);
  diffuseColor.rgb *= 1.0 - 0.32 * vCrease.y * ln - 0.06 * vCrease.y; }
#endif`
        )
        .replace(
          '#include <normal_fragment_maps>',
          `#include <normal_fragment_maps>
{ vec3 g1 = vgrad(vBindPos * 650.0), g2 = vgrad(vBindPos * 2600.0);
  normal = normalize(normal + g1 * 0.045 + g2 * 0.022); }`
        )
        .replace(
          '#include <opaque_fragment>',
          `{ vec3 vd = isOrthographic ? vec3(0.0, 0.0, 1.0) : normalize(vViewPosition);
  float fr = pow(1.0 - clamp(dot(normal, vd), 0.0, 1.0), 2.5);
  outgoingLight += diffuseColor.rgb * vec3(0.9, 0.28, 0.18) * fr * 0.22;
  // diffusion sous la peau : les zones peu éclairées tirent vers le rouge au lieu de griser
  float irr = dot(outgoingLight, vec3(0.3, 0.59, 0.11)) / max(1e-3, dot(diffuseColor.rgb, vec3(0.3, 0.59, 0.11)));
  outgoingLight = mix(outgoingLight, outgoingLight * vec3(1.22, 0.8, 0.7), smoothstep(0.9, 0.15, irr) * 0.55);
  outgoingLight *= mix(0.96, 1.04, vn(vBindPos * 300.0)); }
#include <opaque_fragment>`
        );
    };
  }

  // Ongles : petites coques brillantes sur la dernière phalange, du côté du dos de la main.
  function addNails(mesh, bones, back, mat) {
    const pos = mesh.geometry.attributes.position;
    const v = new T.Vector3();
    const geo = new T.SphereGeometry(1, 20, 10);
    FINGERS.forEach((name) => {
      const db = bones[name + '-phalanx-distal'], tb = bones[name + '-tip'];
      const D = db.getWorldPosition(new T.Vector3()), E = tb.getWorldPosition(new T.Vector3());
      const axis = E.clone().sub(D);
      const len = axis.length();
      axis.normalize();
      // épaisseur du doigt à cet endroit, mesurée sur le maillage
      let top = 0;
      for (let i = 0; i < pos.count; i++) {
        v.fromBufferAttribute(pos, i).applyMatrix4(mesh.matrixWorld);
        const rel = v.clone().sub(D);
        const u = rel.dot(axis) / len;
        if (u < 0.35 || u > 0.95) continue;
        const lat = rel.clone().sub(axis.clone().multiplyScalar(rel.dot(axis)));
        if (lat.length() > 0.014) continue;
        top = Math.max(top, lat.dot(back));
      }
      if (!top) top = 0.006;
      const side = new T.Vector3().crossVectors(back, axis).normalize();
      const up = new T.Vector3().crossVectors(axis, side).normalize();
      const thumb = name === 'thumb';
      const w = thumb ? 0.006 : 0.0052, l = len * 0.58 + 0.002;
      const m = new T.Matrix4().makeBasis(side, up, axis);
      m.scale(new T.Vector3(w, 0.0016, l * 0.5));
      m.setPosition(D.clone().add(axis.clone().multiplyScalar(len * 0.6)).add(up.clone().multiplyScalar(top - 0.0011)));
      const nail = new T.Mesh(geo, mat);
      nail.matrixAutoUpdate = false;
      nail.matrix.copy(new T.Matrix4().copy(db.matrixWorld).invert().multiply(m));
      db.add(nail);
    });
  }

  // ---------- Cinématique inverse ----------
  // Chaîne plane : longueurs ls, flexions couplées (rel), cible (tx le long, ty vers le bas).
  function solveChain(ls, rel, tx, ty, maxBend) {
    const D = Math.hypot(tx, ty);
    const reach = (th) => {
      let x = 0, y = 0, a = 0;
      for (let i = 0; i < ls.length; i++) {
        a += rel[i] * th;
        x += ls[i] * Math.cos(a);
        y += ls[i] * Math.sin(a);
      }
      return [x, y];
    };
    let lo = 0.05, hi = maxBend;
    const r = (th) => Math.hypot(...reach(th));
    let th;
    if (D >= r(lo)) th = lo;
    else if (D <= r(hi)) th = hi;
    else {
      for (let k = 0; k < 18; k++) {
        const m = (lo + hi) / 2;
        if (r(m) > D) lo = m;
        else hi = m;
      }
      th = (lo + hi) / 2;
    }
    const [rx, ry] = reach(th);
    const a0 = Math.atan2(ty, tx) - Math.atan2(ry, rx); // flexion à la base
    return { th, a0 };
  }

  // Place un os (repère du modèle) : à la position p, orienté de sa direction de repos vers dir.
  function setBone(M, bone, p, restDir, dir) {
    bone.position.copy(p).applyMatrix4(M.armInv);
    const q = tmp.q[0].setFromUnitVectors(restDir, dir);
    // rotation exprimée dans le repère de l'armature
    bone.quaternion.copy(M.armQi).multiply(q).multiply(M.armQ).multiply(M.rest[bone.name]);
  }

  // Doigt i vers la cible (en repère du modèle) ; n = « haut » du plan de flexion.
  function poseFinger(M, i, target) {
    const ch = M.chains[i], R = ch.pts, thumb = i === 0;
    const dirs = R.slice(1).map((p, k) => p.clone().sub(R[k]).normalize());
    let P0 = R[0].clone(), n = thumb ? ch.n : M.b;
    let k0 = 0;
    if (thumb) {
      // le métacarpe du pouce suit un peu la cible (pouce qui passe sous la main, écart)
      const want = R[1].clone().add(target.clone().sub(R[3]).multiplyScalar(0.22));
      const d0 = want.sub(R[0]).normalize();
      setBone(M, ch.bones[0], R[0], dirs[0], d0);
      P0 = R[0].clone().add(d0.clone().multiplyScalar(ch.len[0]));
      // le plan de flexion du pouce tourne avec son métacarpe
      n = n.clone().applyQuaternion(tmp.q[1].setFromUnitVectors(dirs[0], d0));
      k0 = 1;
    }
    const ls = ch.len.slice(k0);
    const rel = thumb ? [0, 1] : [0, 1, 0.72];
    const d = target.clone().sub(P0);
    const along = d.clone().sub(n.clone().multiplyScalar(d.dot(n)));
    const a = along.length() > 1e-6 ? along.normalize() : M.f.clone();
    const sol = solveChain(ls, rel, d.dot(a), -d.dot(n), thumb ? 1.1 : 1.75);
    const a0 = Math.max(-0.35, sol.a0);
    let ang = a0, p = P0.clone();
    for (let k = 0; k < ls.length; k++) {
      if (k) ang += rel[k] * sol.th;
      const dir = a.clone().multiplyScalar(Math.cos(ang)).add(n.clone().multiplyScalar(-Math.sin(ang)));
      setBone(M, ch.bones[k0 + k], p, dirs[k0 + k], dir);
      p = p.clone().add(dir.multiplyScalar(ls[k]));
      // le bout suit la dernière phalange
      if (k === ls.length - 1) setBone(M, ch.bones[k0 + k + 1], p, dirs[k0 + k], dir.normalize());
    }
  }

  // ---------- Rendu ----------
  // Garde-fou : si l'appareil peine (images trop longues), on repasse au dessin 2D.
  let ema = 0, frames = 0;
  H3.draw = function (ctx, o) {
    const t0 = performance.now();
    draw(ctx, o);
    const dt = performance.now() - t0;
    frames++;
    ema = frames < 10 ? dt : ema * 0.95 + dt * 0.05;
    if (frames > 120 && ema > 40) {
      H3.failed = true;
      H3.ready = false;
      if (PA.app && PA.app.toast) PA.app.toast('Mains 3D trop lentes sur cet appareil : dessin simple activé');
    }
  };
  function draw(ctx, o) {
    const order = PA.hands.update(ctx, o);
    const st = o.state, s = o.s;
    // regard incliné comme assis au piano ; si le clavier est dessiné très écrasé, on regarde
    // un peu plus de biais pour que les touches gardent leur longueur réelle (15 cm)
    const g = Math.max(cfg.gMin, Math.min(cfg.gMax, o.kbH / (6.4 * s))), ce = Math.sqrt(1 - g * g);
    o.g = g;
    o.ce = ce;
    // les doigts levés dépassent un peu au-dessus du clavier : on garde une marge
    const top = Math.max(0, Math.floor(o.kbTop - 75 * (s / 23.5))), hh = Math.ceil(o.h - top);
    const pr = Math.min(lightDevice() ? 1.5 : 2, o.dpr || 1);
    const px = s / 23.5; // pixels par millimètre
    renderer.toneMappingExposure = cfg.exposure;
    scene.environmentIntensity = cfg.env;
    sun.intensity = cfg.sun;
    hemi.intensity = cfg.hemi;
    rim.intensity = cfg.rim;
    rim.position.set(cfg.rimDir[0], cfg.rimDir[1], cfg.rimDir[2]);
    const scale = (s / KEY_M) * MODEL_K;
    if (renderer.getPixelRatio() !== pr) renderer.setPixelRatio(pr);
    const sz = renderer.getSize(tmp.size || (tmp.size = new T.Vector2()));
    if (sz.x !== o.w || sz.y !== hh) renderer.setSize(o.w, hh, false);
    camera.position.set(0, 3000 * g, 3000 * ce);
    camera.up.set(0, ce, -g);
    camera.lookAt(0, 0, 0);
    camera.left = 0;
    camera.right = o.w;
    camera.top = -top;
    camera.bottom = -(top + hh);
    camera.updateProjectionMatrix();
    camera.updateMatrixWorld();
    o.top = top;
    o.hh = hh;
    // ombre : plan sur les touches, soleil au-dessus du centre de la zone
    const cz = (top + hh / 2) / g;
    catcher.scale.set(o.w * 1.4, (hh / g) * 2, 1);
    catcher.position.set(o.w / 2, 0, cz);
    sun.target.position.set(o.w / 2, 0, cz);
    sun.position.set(o.w / 2 + cfg.sunDir[0] * px, cfg.sunDir[1] * px, cz + cfg.sunDir[2] * px);
    const sc = sun.shadow.camera, ext = Math.max(o.w, hh / g) * 0.75;
    if (sc.right !== ext) {
      sc.left = -ext;
      sc.right = ext;
      sc.top = ext * 0.6;
      sc.bottom = -ext * 0.6;
      sc.near = 10;
      sc.far = 3000 * px + 2000;
      sc.updateProjectionMatrix();
    }
    const sk = (PA.hands.skinColors || {})[o.skin] || { base: '#e2ad88', nail: '#f0d3c6' };
    ['L', 'R'].forEach((hd) => {
      const M = models[hd], hs = st[hd];
      M.root.visible = !!(hs && hs.tips);
      if (!M.root.visible) return;
      M.skin.color.set(sk.base);
      // sous la lumière chaude de la scène, la teinte paraît plus saturée qu'en 2D : on compense
      M.skin.color.getHSL(tmp.hsl || (tmp.hsl = {}));
      M.skin.color.setHSL(tmp.hsl.h, tmp.hsl.s * cfg.sat, tmp.hsl.l);
      M.armSkin.color.copy(M.skin.color);
      M.nailMat.color.set(sk.nail).lerp(M.skin.color, 0.5);
      M.sleeveMat.color.set(o.colors[hd]).lerp(tmp.grey || (tmp.grey = new T.Color(0x2a2d36)), 0.55);
      poseHand(M, hs, o, px, scale, o.raised === hd);
    });
    renderer.render(scene, camera);
    // halos sous les doigts qui jouent, puis l'image 3D, puis les numéros
    ctx.save();
    ctx.beginPath();
    ctx.rect(0, top, o.w, o.h - top);
    ctx.clip();
    order.forEach((hd) => st[hd] && st[hd].tips && PA.hands.contacts(ctx, st[hd], o.colors[hd], s));
    ctx.drawImage(renderer.domElement, 0, top, o.w, hh);
    order.forEach((hd) => {
      const M = models[hd], hs = st[hd];
      if (!M.root.visible) return;
      const v = tmp.v[3];
      // main du dessous pendant un croisement : seulement les doigts qui jouent (les autres sont cachés)
      const under = o.raised && o.raised !== hd;
      if (o.numbers)
        FINGERS.forEach((name, i) => {
          if (under && !hs.tips[i + 1].on) return;
          // pastille sur la phalange du milieu : le bout du doigt et l'ongle restent visibles
          const b = M.bones[name + (i === 0 ? '-phalanx-proximal' : '-phalanx-proximal')];
          const nx = M.bones[name + (i === 0 ? '-phalanx-distal' : '-phalanx-intermediate')];
          b.getWorldPosition(v);
          const w2 = nx.getWorldPosition(tmp.v[4]);
          const on = hs.tips[i + 1].on;
          PA.hands.badge(ctx, toScreen(v.lerp(w2, cfg.badgeAt), o), i + 1, hs.tips[i + 1], o.colors[hd], s, on ? cfg.badgeK : cfg.badgeK * 0.85);
        });
      // libellé sur le dos de la main
      M.bones.wrist.getWorldPosition(v);
      const mc = M.bones['middle-finger-phalanx-proximal'].getWorldPosition(tmp.v[4]);
      const lp = toScreen(v.lerp(mc, 0.45), o);
      H3.box = H3.box || {};
      H3.box[hd] = { x: lp.x, y: lp.y, s };
      const ly = Math.min(lp.y, o.h - 12);
      if (ly > o.kbTop + o.kbH + 8) label(ctx, lp.x, ly, hd, o.colors[hd], s);
    });
    ctx.restore();
  }

  function toScreen(p, o) {
    const v = tmp.v[5].copy(p).project(camera);
    return { x: ((v.x + 1) / 2) * o.w, y: o.top + ((1 - v.y) / 2) * o.hh };
  }

  function label(ctx, x, y, hd, col, s) {
    const R = PA.render;
    const txt = s > 19 ? (hd === 'R' ? 'Main droite' : 'Main gauche') : hd === 'R' ? 'MD' : 'MG';
    ctx.font = `600 ${Math.round(Math.max(9, Math.min(12, s * 0.42)))}px system-ui, sans-serif`;
    const tw = ctx.measureText(txt).width + 12, th = Math.round(Math.max(15, Math.min(19, s * 0.62)));
    ctx.fillStyle = R.alpha(R.shade(col, -0.35), 0.82);
    R.roundRect(ctx, x - tw / 2, y - th / 2, tw, th, th / 2);
    ctx.fill();
    ctx.fillStyle = '#fff';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(txt, x, y + 0.5);
    ctx.textBaseline = 'alphabetic';
  }

  // distance horizontale bout du doigt -> jointure, main arrondie (mm)
  function poseHand(M, hs, o, px, scale, raised) {
    const g = o.g, ce = o.ce;
    const zOf = (Y, y) => (Y + y * ce) / g; // profondeur d'un point vu en Y à la hauteur y
    // orientation : doigts vers le fond du clavier, tournés de th ; dos de la main vers le haut
    const fw = new T.Vector3(Math.sin(hs.th), 0, (-Math.cos(hs.th) * (o.fy || 1)) / g).normalize();
    M.fw = fw;
    const fwP = fw.clone().multiplyScalar(Math.cos(cfg.pitch)).add(new T.Vector3(0, Math.sin(cfg.pitch), 0)).normalize();
    const up = new T.Vector3(0, 1, 0);
    const bw = up.clone().sub(fwP.clone().multiplyScalar(up.dot(fwP))).normalize();
    // la main penche un peu côté auriculaire
    if (cfg.roll) bw.applyAxisAngle(fwP, (M.hd === 'R' ? 1 : -1) * cfg.roll).normalize();
    const tW = new T.Vector3().crossVectors(bw, fwP).normalize();
    const world = new T.Matrix4().makeBasis(tW, bw, fwP);
    const rot = world.multiply(new T.Matrix4().copy(M.basis).transpose());
    const q = new T.Quaternion().setFromRotationMatrix(rot);
    // cibles des bouts des doigts
    const targets = [];
    for (let i = 0; i < 5; i++) {
      const t = hs.tips[i + 1];
      const surf = t.on && t.black ? 12 * px : 0;
      const lift = t.on ? cfg.lift : cfg.liftFree;
      const y = surf + 6.5 * px + (1 - t.press) * lift * px - t.press * 1.5 * px + (raised ? 10 * px : 0);
      targets.push(new T.Vector3(t.x, y, zOf(t.y, surf)));
    }
    // jointures : derrière les doigts qui jouent, à ~5 cm au-dessus des touches
    const use = [0, 1, 2, 3, 4].filter((i) => hs.tips[i + 1].on);
    const fs = use.length ? use : [1, 2, 3, 4];
    let kz = 0;
    fs.forEach((i) => (kz += targets[i].z - fw.z * cfg.reach[i] * px));
    kz /= fs.length;
    const hK = (cfg.hK + (raised ? 22 : 0)) * px;
    const K = new T.Vector3(hs.K.x, hK, kz);
    Object.entries(M.rest).forEach(([n, rq]) => {
      M.bones[n].quaternion.copy(rq);
      M.bones[n].position.copy(M.restPos[n]);
    });
    M.root.scale.setScalar(scale);
    M.root.quaternion.copy(q);
    M.root.position.copy(K).sub(M.mcpC.clone().applyQuaternion(q).multiplyScalar(scale));
    M.root.updateMatrixWorld(true);
    // cibles ramenées dans le repère du modèle
    const inv = new T.Matrix4().copy(M.root.matrixWorld).invert();
    for (let i = 0; i < 5; i++) poseFinger(M, i, targets[i].clone().applyMatrix4(inv));
    M.root.updateMatrixWorld(true);
  }
})();
