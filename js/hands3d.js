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
    solver: 'anat', hK: 58, reach: [34, 54, 59, 56, 46], lift: 12, liftFree: 22, pitch: 0.1, roll: 0.12, discK: 8, smoothK: 0.15, homeK: 0.02, thSb: 0.4, thSo: 0.6, thSt: 0.8, thHyper: 120,
    gMin: 0.88, gMax: 0.88, thumbIdle: 'follow', thumbIdleW: 0.3, badgeK: 0.75, badgeAt: 1, sat: 0.82, illusAlpha: 0.94, exposure: 0.95, env: 0.15, sun: 1.9, hemi: 0.13, rim: 1.8, rimDir: [-700, 350, 400], sunDir: [-450, 1000, 120],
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

  // modules et modèles chargeables (pas en file://) ; la 3D demande en plus WebGL
  H3.canLoad = () => location.protocol !== 'file:';

  H3.init = function () {
    if (loading) return loading;
    loading = (async () => {
      T = await import(new URL('vendor/three/three-hands.min.js', document.baseURI).href);
      tmp.v = [0, 1, 2, 3, 4, 5, 6, 7].map(() => new T.Vector3());
      tmp.q = [0, 1, 2].map(() => new T.Quaternion());
      scene = new T.Scene();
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
      H3._dbg = () => ({ T, scene, renderer, camera, models, sun, initGL, solveThumb, applyThumb, LIM });
      H3.ready = true;
    })().catch((e) => {
      console.warn('Mains 3D indisponibles :', e);
      H3.failed = true;
    });
    return loading;
  };


  // Le moteur WebGL n'est créé que pour le rendu 3D (la main dessinée n'en a pas besoin).
  function initGL() {
    renderer = new T.WebGLRenderer({ antialias: true, alpha: true, premultipliedAlpha: true, powerPreference: 'low-power' });
    renderer.setClearColor(0x000000, 0);
    renderer.domElement.addEventListener('webglcontextlost', () => {
      H3.glFailed = true; // on repasse à la main dessinée
    });
    renderer.outputColorSpace = T.SRGBColorSpace;
    renderer.toneMapping = T.NeutralToneMapping;
    renderer.toneMappingExposure = 0.95;
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = T.PCFSoftShadowMap;
    const pm = new T.PMREMGenerator(renderer);
    scene.environment = pm.fromScene(new T.RoomEnvironment(), 0.04).texture;
    scene.environmentIntensity = 0.45;
    pm.dispose();
    H3.gl = true;
  }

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
    const anat = buildAnat(chains, b);
    // main gauche (modèle en miroir) : le pouce est du côté -t
    const side = Math.sign(t.dot(wp('thumb-phalanx-proximal').sub(mcpC))) || 1;
    const palm = palmOutline(mesh, b, t);
    return { side, palm, anat, tgt: [], on: [], corr: new T.Vector3(), th0: { b: -0.5, o: 0.15, th: 0.55 }, nailMat, armSkin, root: holder, inner: root, mesh, bones, rest, restPos, armQ, armQi: armQ.clone().invert(), armInv, basis, mcpC, chains, skin, sleeveMat, f, b, t, hd };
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


  // ---------- Anatomie ----------
  // Chaque doigt n'a que les mouvements d'une vraie main : à la jointure (MCP), flexion et un peu
  // d'écartement ; aux deux autres articulations, une simple charnière, la dernière (DIP) liée à
  // celle du milieu (PIP). Le pouce pivote à sa base (CMC) dans un cône limité, puis plie à deux
  // charnières. Aucune torsion : chaque os est tourné à partir de sa position de repos.
  // Angles en radians ; écartement positif = vers le pouce ; flexion positive = vers la paume.
  const LIM = {
    abd: [null, [-0.3, 0.38], [-0.22, 0.22], [-0.22, 0.18], [-0.52, 0.16]],
    mcp: [-0.3, 1.4], pip: [0, 1.8], dipK: 0.72, dipMax: 1.25,
    cmcB: [-0.95, 0.45], cmcO: [-0.25, 0.85], thT: [-0.25, 1.25], thMK: 0.55,
    thN: { b: -0.5, o: 0.15, th: 0.55 }, // pouce au repos, au-dessus des touches
  };
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  const smooth01 = (x) => (x <= 0 ? 0 : x >= 1 ? 1 : x * x * (3 - 2 * x));
  const qAxis = (axis, a, out) => (out || new T.Quaternion()).setFromAxisAngle(axis, a);

  function buildAnat(chains, b) {
    return chains.map((ch, i) => {
      const v = ch.pts.slice(1).map((p, k) => p.clone().sub(ch.pts[k]));
      const len = v.map((x) => x.length());
      if (i) {
        // axe du doigt dans le plan de la paume, et axe de flexion (latéral)
        const fd = v[0].clone().addScaledVector(b, -v[0].dot(b)).normalize();
        const s = new T.Vector3().crossVectors(b, fd).normalize();
        const ang = v.map((x) => Math.atan2(-x.dot(b), x.dot(fd)));
        return { v, len, fd, s, up: b, ang, P0: ch.pts[0].clone() };
      }
      const a1 = v[1].clone().normalize();
      const nT = ch.n.clone().addScaledVector(a1, -ch.n.dot(a1)).normalize(); // dos du pouce (ongle)
      const s = new T.Vector3().crossVectors(nT, a1).normalize();
      const ang = v.map((x) => Math.atan2(-x.dot(nT), x.dot(a1)));
      // table : pour chaque flexion du pouce, position du bout dans son plan (depuis la MCP)
      const tab = [];
      for (let k = 0; k <= 48; k++) {
        const th = LIM.thT[0] + ((LIM.thT[1] - LIM.thT[0]) * k) / 48, ph = [LIM.thMK * th, LIM.thMK * th + th];
        let x = 0, y = 0;
        for (let j = 1; j < 3; j++) {
          x += len[j] * Math.cos(ang[j] + ph[j - 1]);
          y += len[j] * Math.sin(ang[j] + ph[j - 1]);
        }
        tab.push({ th, x, y, r: Math.hypot(x, y) });
      }
      return { v, len, a1, nT, s, ang, tab, P0: ch.pts[0].clone() };
    });
  }

  // limites d'écartement dans le repère du modèle (inversées pour la main en miroir)
  const limA = (M, i) => (M.side > 0 ? LIM.abd[i] : [-LIM.abd[i][1], -LIM.abd[i][0]]);
  const fPhis = (p1, p2) => {
    const d = Math.min(LIM.dipMax, LIM.dipK * p2);
    return [p1, p1 + p2, p1 + p2 + d];
  };
  function fkPlanar(an, ph, out) {
    let x = 0, y = 0;
    for (let k = 0; k < 3; k++) {
      x += an.len[k] * Math.cos(an.ang[k] + ph[k]);
      y += an.len[k] * Math.sin(an.ang[k] + ph[k]);
    }
    out[0] = x;
    out[1] = y;
    return out;
  }
  // Doigt i (1..4) vers la cible (repère du modèle) : angles dans les limites.
  function solveFinger(M, i, tg) {
    const an = M.anat[i], b = M.b, w = tmp.w || (tmp.w = [0, 0]);
    const d = tg.clone().sub(an.P0);
    const L = an.len[0] + an.len[1] + an.len[2];
    const dl = d.clone().addScaledVector(b, -d.dot(b));
    // l'écartement n'a de sens que si la cible est devant la jointure (pas juste dessous)
    const wa = smooth01((dl.length() - 0.12 * L) / (0.3 * L));
    const lim = limA(M, i);
    const alpha = clamp(Math.atan2(dl.dot(an.s), dl.dot(an.fd)) * wa, lim[0], lim[1]);
    d.applyQuaternion(qAxis(b, -alpha, tmp.q[2]));
    const x = d.dot(an.fd), y = -d.dot(b), D = Math.hypot(x, y);
    const reach = (p2) => Math.hypot(...fkPlanar(an, fPhis(0, p2), w));
    let lo = 0, hi = LIM.pip[1], p2;
    if (D >= reach(lo)) p2 = lo;
    else if (D <= reach(hi)) p2 = hi;
    else {
      for (let k = 0; k < 20; k++) {
        const m = (lo + hi) / 2;
        if (reach(m) > D) lo = m;
        else hi = m;
      }
      p2 = (lo + hi) / 2;
    }
    fkPlanar(an, fPhis(0, p2), w);
    const p1 = clamp(Math.atan2(y, x) - Math.atan2(w[1], w[0]), LIM.mcp[0], LIM.mcp[1]);
    return { alpha, p1, p2 };
  }
  function placeBone(M, bone, p, q) {
    bone.position.copy(p).applyMatrix4(M.armInv);
    bone.quaternion.copy(M.armQi).multiply(q).multiply(M.armQ).multiply(M.rest[bone.name]);
  }
  function applyFinger(M, i, sol) {
    const an = M.anat[i], ch = M.chains[i], qa = qAxis(M.b, sol.alpha), ph = fPhis(sol.p1, sol.p2);
    let p = an.P0.clone();
    for (let k = 0; k < 3; k++) {
      const q = qa.clone().multiply(qAxis(an.s, ph[k]));
      placeBone(M, ch.bones[k], p, q);
      p = p.clone().add(an.v[k].clone().applyQuaternion(q));
      if (k === 2) placeBone(M, ch.bones[3], p, q);
    }
    return p;
  }
  // bout du doigt pour une solution, sans toucher aux os (pour la recherche de la pose de la main)
  function fingerTip(M, i, sol, out) {
    const an = M.anat[i], w = tmp.w2 || (tmp.w2 = [0, 0]);
    fkPlanar(an, fPhis(sol.p1, sol.p2), w);
    return out.copy(an.fd).multiplyScalar(w[0]).addScaledVector(M.b, -w[1]).applyQuaternion(qAxis(M.b, sol.alpha, tmp.q[1])).add(an.P0);
  }
  // inconfort d'un doigt : loin de l'arrondi naturel, ou écarté près de sa limite
  function fingerDisc(M, i, sol) {
    const lim = limA(M, i), a = sol.alpha / (sol.alpha >= 0 ? lim[1] : -lim[0]);
    return ((sol.p1 - 0.35) / 0.8) ** 2 + ((sol.p2 - 0.75) / 0.9) ** 2 + 2 * a * a;
  }
  // Pouce : recherche de l'orientation de sa base (CMC) dans le cône permis, la flexion des
  // deux charnières donnant la distance. Coût : écart à la cible, éloignement de la pose
  // naturelle et saut par rapport à l'image précédente (pour un mouvement continu).
  function solveThumb(M, tg, on, fast) {
    const an = M.anat[0], prev = M.th0, N = cfg.thN || LIM.thN;
    // pouce libre : il suit de loin sa touche, en restant proche de sa pose de repos
    if (!on && cfg.thumbIdle === 'rest') {
      const k = 0.25;
      return { bt: prev.b + (N.b - prev.b) * k, op: prev.o + (N.o - prev.o) * k, th: (prev.th ?? N.th) + (N.th - (prev.th ?? N.th)) * k, err: 0, disc: 0 };
    }
    const P1 = tmp.tP1 || (tmp.tP1 = new T.Vector3()), a1 = tmp.ta1 || (tmp.ta1 = new T.Vector3()), nT = tmp.tnT || (tmp.tnT = new T.Vector3());
    const q0 = tmp.tq0 || (tmp.tq0 = new T.Quaternion()), qo = tmp.tqo || (tmp.tqo = new T.Quaternion()), tip = tmp.ttip || (tmp.ttip = new T.Vector3());
    const wErr = on ? 1 : cfg.thumbIdleW;
    // inconfort : base écartée à plat (β) plus coûteuse que le pouce qui plonge vers les touches
    // (opposition) ; pouce tendu ou en hyperextension pénalisé
    const disc = (bt, op, th) => ((bt - N.b) / cfg.thSb) ** 2 + ((op - N.o) / cfg.thSo) ** 2 + ((th - N.th) / cfg.thSt) ** 2 + cfg.thHyper * Math.max(0, 0.1 - th) ** 2;
    const evalAt = (bt, op) => {
      q0.setFromAxisAngle(M.b, M.side * bt).multiply(qo.setFromAxisAngle(M.f, -M.side * op));
      P1.copy(an.v[0]).applyQuaternion(q0).add(an.P0);
      const D = P1.distanceTo(tg);
      // flexion dont la portée vaut D (table monotone par morceaux : on prend la plus proche)
      let best = an.tab[0], bd = 1e9;
      for (const e of an.tab) {
        const dd = Math.abs(e.r - D);
        if (dd < bd) {
          bd = dd;
          best = e;
        }
      }
      a1.copy(an.a1).applyQuaternion(q0);
      nT.copy(an.nT).applyQuaternion(q0);
      tip.copy(P1).addScaledVector(a1, best.x).addScaledVector(nT, -best.y);
      const err = tip.distanceTo(tg) * 1000; // mm
      const dc = disc(bt, op, best.th);
      const c = wErr * err * err + dc + 40 * ((bt - prev.b) ** 2 + (op - prev.o) ** 2);
      return { c, th: best.th, bt, op, err, disc: dc };
    };
    let best = null;
    const [b0, b1] = LIM.cmcB, [o0, o1] = LIM.cmcO;
    let st = (b1 - b0) / 16;
    if (fast) {
      // recherche locale autour de la pose précédente (pendant la recherche de la main)
      best = evalAt(clamp(prev.b, b0, b1), clamp(prev.o, o0, o1));
      st = 0.16;
    } else
      for (let i = 0; i <= 8; i++)
        for (let j = 0; j <= 8; j++) {
          const r = evalAt(b0 + ((b1 - b0) * i) / 8, o0 + ((o1 - o0) * j) / 8);
          if (!best || r.c < best.c) best = r;
        }
    const R = fast ? 1 : 2;
    for (let pass = 0; pass < (fast ? 3 : 2); pass++, st /= fast ? 2 : 3) {
      const c0 = best;
      for (let i = -R; i <= R; i++)
        for (let j = -R; j <= R; j++) {
          if (!i && !j) continue;
          const r = evalAt(clamp(c0.bt + i * st, b0, b1), clamp(c0.op + j * st, o0, o1));
          if (r.c < best.c) best = r;
        }
    }
    return best;
  }
  function applyThumb(M, sol) {
    const an = M.anat[0], ch = M.chains[0];
    const q0 = qAxis(M.b, M.side * sol.bt).multiply(qAxis(M.f, -M.side * sol.op));
    placeBone(M, ch.bones[0], an.P0, q0);
    let p = an.P0.clone().add(an.v[0].clone().applyQuaternion(q0));
    const ph = [LIM.thMK * sol.th, LIM.thMK * sol.th + sol.th];
    for (let k = 1; k < 3; k++) {
      const q = q0.clone().multiply(qAxis(an.s, ph[k - 1]));
      placeBone(M, ch.bones[k], p, q);
      p = p.clone().add(an.v[k].clone().applyQuaternion(q));
      if (k === 2) placeBone(M, ch.bones[3], p, q);
    }
    M.th0 = { b: sol.bt, o: sol.op, th: sol.th };
    return p;
  }

  // ---------- Mesure (contrôle des poses, pour les essais) ----------
  // Relit les rotations des os et compte ce qu'une vraie main ne peut pas faire.
  H3.measure = function () {
    const out = {};
    ['L', 'R'].forEach((hd) => {
      const M = models[hd];
      if (!M || !M.root.visible) return;
      const qOf = (bone) => M.armQ.clone().multiply(bone.quaternion).multiply(M.rest[bone.name].clone().invert()).multiply(M.armQi);
      const ang = (u, w, ax) => Math.atan2(new T.Vector3().crossVectors(u, w).dot(ax), u.dot(w));
      const v = [];
      const bad = (name, val) => v.push([name, +val.toFixed(2)]);
      const tips = [];
      M.anat.forEach((an, i) => {
        const ch = M.chains[i];
        const q = ch.bones.slice(0, 3).map(qOf);
        const u = an.v.map((x, k) => x.clone().applyQuaternion(q[k]).normalize());
        const ax = q.map((qq) => an.s.clone().applyQuaternion(qq));
        tips.push(ch.bones[3].getWorldPosition(new T.Vector3()));
        if (i) {
          const s0 = ax[0], tw = Math.asin(clamp(s0.dot(M.b), -1, 1));
          const al = M.side * Math.atan2(-s0.dot(an.fd), s0.dot(an.s));
          const fdA = new T.Vector3().crossVectors(s0, M.b).normalize();
          const p1 = ang(fdA, u[0], s0) - an.ang[0];
          const p2 = ang(u[0], u[1], ax[0]) - (an.ang[1] - an.ang[0]);
          const p3 = ang(u[1], u[2], ax[1]) - (an.ang[2] - an.ang[1]);
          const e1 = ax[1].angleTo(ax[0]), e2 = ax[2].angleTo(ax[1]);
          if (Math.abs(tw) > 0.3) bad(`d${i + 1}-torsion`, tw);
          if (al < (i === 4 ? -0.6 : -0.5) || al > 0.5) bad(`d${i + 1}-ecart`, al);
          if (p1 < -0.5 || p1 > 1.65) bad(`d${i + 1}-mcp`, p1);
          if (p2 < -0.1 || p2 > 2.0) bad(`d${i + 1}-pip`, p2);
          if (p3 < -0.25 || p3 > 1.5) bad(`d${i + 1}-dip`, p3);
          if (Math.max(e1, e2) > 0.25) bad(`d${i + 1}-charniere`, Math.max(e1, e2));
        } else {
          const cone = u[0].angleTo(an.v[0].clone().normalize());
          const pm = ang(u[0], u[1], ax[1]) - (an.ang[1] - an.ang[0]);
          const pi = ang(u[1], u[2], ax[2]) - (an.ang[2] - an.ang[1]);
          const e1 = ax[1].angleTo(ax[0]), e2 = ax[2].angleTo(ax[1]);
          // torsion de la base : ongle comparé à une simple bascule depuis le repos
          const sw = new T.Quaternion().setFromUnitVectors(an.v[0].clone().normalize(), u[0]);
          const twc = an.nT.clone().applyQuaternion(q[0]).angleTo(an.nT.clone().applyQuaternion(sw));
          if (cone > 1.1) bad('pouce-base', cone);
          if (twc > 0.8) bad('pouce-torsion', twc);
          if (pm < -0.3 || pm > 1.2) bad('pouce-mcp', pm);
          if (pi < -0.45 || pi > 1.5) bad('pouce-ip', pi);
          if (Math.max(e1, e2) > 0.25) bad('pouce-charniere', Math.max(e1, e2));
          // inconfort (pas impossible) : pouce qui joue tout droit ou en hyperextension
          if (M.on[0] && pi < 0.05) bad('pouce-tendu', pi);
        }
        // doigt qui joue (touche enfoncée) mais n'atteint pas sa touche (mm)
        if (M.on[i] && M.press[i] > 0.5 && M.tgtW && M.tgtW[i]) {
          const e = tips[i].distanceTo(M.tgtW[i]) / M.px;
          if (e > 5) bad(`d${i + 1}-touche`, e);
        }
      });
      // doigts voisins qui se rentrent dedans (bouts à moins de 11 mm)
      for (let i = 1; i < 4; i++) {
        const e = tips[i].distanceTo(tips[i + 1]) / M.px;
        if (e < 11) bad(`d${i + 1}${i + 2}-collision`, e);
      }
      out[hd] = v;
    });
    return out;
  };


  // ---------- Main dessinée ----------
  // Contour de la paume au repos : enveloppe des sommets portés par le poignet et les
  // métacarpiens (sans le pouce), vue de dos, à la hauteur du dos de la main.
  function palmOutline(mesh, b, t) {
    const geo = mesh.geometry, P = geo.attributes.position, SI = geo.attributes.skinIndex, SW = geo.attributes.skinWeight;
    const names = mesh.skeleton.bones.map((x) => x.name);
    const ok = (k) => names[k] === 'wrist' || (/metacarpal/.test(names[k]) && !/thumb/.test(names[k]));
    const f = new T.Vector3().crossVectors(t, b).normalize();
    const pts = [], bs = [];
    const v = new T.Vector3();
    for (let i = 0; i < P.count; i++) {
      let best = 0, bk = -1;
      for (let c = 0; c < 4; c++) {
        const w = SW.getComponent(i, c);
        if (w > best) {
          best = w;
          bk = SI.getComponent(i, c);
        }
      }
      if (!ok(bk) || best < 0.6) continue;
      v.fromBufferAttribute(P, i);
      pts.push([v.dot(t), v.dot(f), i]);
      bs.push(v.dot(b));
    }
    bs.sort((x, y) => x - y);
    const top = bs[Math.floor(bs.length * 0.85)];
    // enveloppe convexe (chaîne monotone)
    pts.sort((p, q) => p[0] - q[0] || p[1] - q[1]);
    const cr = (o, a, c) => (a[0] - o[0]) * (c[1] - o[1]) - (a[1] - o[1]) * (c[0] - o[0]);
    const lo = [], up = [];
    for (const p of pts) {
      while (lo.length >= 2 && cr(lo[lo.length - 2], lo[lo.length - 1], p) <= 0) lo.pop();
      lo.push(p);
    }
    for (let i = pts.length - 1; i >= 0; i--) {
      const p = pts[i];
      while (up.length >= 2 && cr(up[up.length - 2], up[up.length - 1], p) <= 0) up.pop();
      up.push(p);
    }
    const hull = lo.slice(0, -1).concat(up.slice(0, -1));
    return hull.map(([x, y]) => t.clone().multiplyScalar(x).addScaledVector(f, y).addScaledVector(b, top));
  }

  // rayons (mm) aux articulations : base, milieu, dernière, bout
  const RAD = [[12.5, 10.2, 9.2, 8.3], [9.2, 8.1, 7.3, 6.5], [9.4, 8.3, 7.5, 6.7], [9.0, 7.9, 7.1, 6.4], [8.1, 7.1, 6.4, 5.8]];

  // Chemin d'une suite de cercles reliés par leurs tangentes (doigt, avant-bras).
  function capsules(path, pts) {
    for (let k = 0; k < pts.length; k++) {
      const a = pts[k];
      path.moveTo(a.x + a.r, a.y);
      path.arc(a.x, a.y, a.r, 0, Math.PI * 2);
      if (!k) continue;
      const p = pts[k - 1], dx = a.x - p.x, dy = a.y - p.y, d = Math.hypot(dx, dy);
      if (d < Math.abs(a.r - p.r) + 0.01) continue;
      const ux = dx / d, uy = dy / d, c = (p.r - a.r) / d, sn = Math.sqrt(Math.max(0, 1 - c * c));
      const n1 = { x: ux * c - uy * sn, y: uy * c + ux * sn }, n2 = { x: ux * c + uy * sn, y: uy * c - ux * sn };
      const Q = [[p.x + n1.x * p.r, p.y + n1.y * p.r], [a.x + n1.x * a.r, a.y + n1.y * a.r], [a.x + n2.x * a.r, a.y + n2.y * a.r], [p.x + n2.x * p.r, p.y + n2.y * p.r]];
      // même sens de parcours que les cercles, sinon la règle de remplissage fait des trous
      let ar = 0;
      for (let q = 0; q < 4; q++) ar += Q[q][0] * Q[(q + 1) % 4][1] - Q[(q + 1) % 4][0] * Q[q][1];
      if (ar < 0) Q.reverse();
      path.moveTo(Q[0][0], Q[0][1]);
      for (let q = 1; q < 4; q++) path.lineTo(Q[q][0], Q[q][1]);
      path.closePath();
    }
    return path;
  }
  // Enveloppe convexe de points de l'écran.
  function hull2(P) {
    const pts = P.slice().sort((a, b) => a.x - b.x || a.y - b.y);
    const cr = (o, a, b) => (a.x - o.x) * (b.y - o.y) - (a.y - o.y) * (b.x - o.x);
    const lo = [], up = [];
    for (const p of pts) {
      while (lo.length >= 2 && cr(lo[lo.length - 2], lo[lo.length - 1], p) <= 0) lo.pop();
      lo.push(p);
    }
    for (let i = pts.length - 1; i >= 0; i--) {
      const p = pts[i];
      while (up.length >= 2 && cr(up[up.length - 2], up[up.length - 1], p) <= 0) up.pop();
      up.push(p);
    }
    return lo.slice(0, -1).concat(up.slice(0, -1));
  }
  // Contour fermé lissé passant par le milieu des côtés.
  function smoothLoop(pts) {
    const path = new Path2D(), n = pts.length;
    const mid = (a, b) => ({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 });
    let m = mid(pts[n - 1], pts[0]);
    path.moveTo(m.x, m.y);
    for (let i = 0; i < n; i++) {
      m = mid(pts[i], pts[(i + 1) % n]);
      path.quadraticCurveTo(pts[i].x, pts[i].y, m.x, m.y);
    }
    path.closePath();
    return path;
  }

  function mixHex(a, b, t) {
    const pa = parseInt(a.slice(1), 16), pb = parseInt(b.slice(1), 16);
    const ch = (sh) => Math.round(((pa >> sh) & 255) * (1 - t) + ((pb >> sh) & 255) * t);
    return '#' + ((1 << 24) | (ch(16) << 16) | (ch(8) << 8) | ch(0)).toString(16).slice(1);
  }

  let ill = null;
  H3.drawIllus = function (ctx, o) {
    const order = prepare(ctx, o);
    const st = o.state, s = o.s, top = o.top, hh = o.hh, dpr = o.dpr || 1;
    if (!ill) ill = document.createElement('canvas');
    const W = Math.round(o.w * dpr), Hh = Math.round(hh * dpr);
    if (ill.width !== W || ill.height !== Hh) {
      ill.width = W;
      ill.height = Hh;
    }
    const c = ill.getContext('2d');
    c.setTransform(1, 0, 0, 1, 0, 0);
    c.clearRect(0, 0, W, Hh);
    c.setTransform(dpr, 0, 0, dpr, 0, -top * dpr);
    const sk = (PA.hands.skinColors || {})[o.skin] || { light: '#f3c9a8', line: '#7e4f3a', base: '#e2ad88' };
    order.forEach((hd) => models[hd].root.visible && illusHand(c, models[hd], st[hd], o, sk, o.colors[hd]));
    ctx.save();
    ctx.beginPath();
    ctx.rect(0, top, o.w, o.h - top);
    ctx.clip();
    order.forEach((hd) => st[hd] && st[hd].tips && PA.hands.contacts(ctx, st[hd], o.colors[hd], s));
    ctx.shadowColor = 'rgba(0,0,0,0.35)';
    ctx.shadowBlur = 9 * o.px * dpr;
    ctx.shadowOffsetY = 4 * o.px * dpr;
    ctx.globalAlpha = cfg.illusAlpha;
    ctx.drawImage(ill, 0, top, o.w, hh);
    ctx.globalAlpha = 1;
    ctx.shadowColor = 'transparent';
    overlay(ctx, o, order);
    ctx.restore();
    if (H3.collect) H3.collect(H3.measure(), o);
  };

  function illusHand(c, M, hs, o, sk, col) {
    const R = PA.render, px = o.px, k = px * MODEL_K;
    const mw = M.root.matrixWorld;
    const W = (v) => tmp.v[5].copy(v).applyMatrix4(mw);
    const S = (v) => toScreen(v, o);
    const depth = (v) => v.y * o.g + v.z * o.ce; // vers la caméra
    const lw = Math.max(1.2, 0.9 * px);
    const line = R.shade(sk.line || '#7e4f3a', 0.05);
    const skinFill = sk.light || '#f3c9a8';
    // avant-bras : du poignet vers le coude
    const wr = M.bones.wrist.getWorldPosition(new T.Vector3());
    const back = M.f.clone().negate().applyQuaternion(M.root.quaternion);
    const el = wr.clone().addScaledVector(back, 260 * k);
    const arm = new Path2D();
    capsules(arm, [{ ...S(wr), r: 24 * k }, { ...S(wr.clone().addScaledVector(back, 120 * k)), r: 29 * k }, { ...S(el), r: 30 * k }]);
    // paume
    // la base du pouce (éminence thénar) fait partie de la paume
    const pp = M.palm.map((p) => S(W(p)));
    const tb = M.chains[0].bones.map((b) => b.getWorldPosition(new T.Vector3()));
    [[tb[0], 13], [tb[0].clone().lerp(tb[1], 0.55), 11.5]].forEach(([p, r]) => {
      const q = S(p);
      for (let a = 0; a < 12; a++) pp.push({ x: q.x + Math.cos((a * Math.PI) / 6) * r * k, y: q.y + Math.sin((a * Math.PI) / 6) * r * k });
    });
    const palm = smoothLoop(hull2(pp));
    const palmDepth = depth(M.bones['middle-finger-metacarpal'].getWorldPosition(new T.Vector3()));
    // doigts
    const parts = M.chains.map((ch, i) => {
      const J = ch.bones.map((b) => b.getWorldPosition(new T.Vector3()));
      // le bout de l'os est au bout du doigt : le dernier cercle est un peu en retrait
      const dir = J[3].clone().sub(J[2]).normalize();
      J[3].addScaledVector(dir, -RAD[i][3] * k * 0.85);
      let pts = J.map((p, j) => ({ ...S(p), r: RAD[i][j] * k }));
      // pouce : on part du milieu du métacarpien (le reste est dans la paume)
      if (!i) pts = [{ ...S(J[0].clone().lerp(J[1], 0.55)), r: 11.5 * k }, ...pts.slice(1)];
      const d = J.reduce((a, p) => a + depth(p), 0) / 4;
      // dos du doigt tourné vers nous ? (ongle, plis)
      const up = M.b.clone().applyQuaternion(ch.bones[2].getWorldQuaternion(tmp.q[1]).multiply(M.rest[ch.bones[2].name].clone().invert()));
      return { i, pts, d, J, facing: up.y * o.g + up.z * o.ce, on: hs.tips[i + 1].on, press: hs.tips[i + 1].press };
    });
    const drawPart = (path, fill, stroke, strokePath) => {
      c.lineJoin = 'round';
      c.lineWidth = lw * 2;
      c.strokeStyle = stroke;
      c.stroke(strokePath || path);
      c.fillStyle = fill;
      c.fill(path);
    };
    const fingerFill = (p) => (p.on ? mixHex(skinFill, col, 0.2 + 0.4 * p.press) : skinFill);
    const drawFinger = (p) => {
      const path = capsules(new Path2D(), p.pts);
      // pas de trait à la base (le doigt sort de la paume)
      const a = p.pts[0], b = p.pts[1];
      const m = { x: a.x + (b.x - a.x) * 0.55, y: a.y + (b.y - a.y) * 0.55, r: a.r + (b.r - a.r) * 0.55 };
      const sp = capsules(new Path2D(), [m, ...p.pts.slice(1)]);
      drawPart(path, fingerFill(p), p.on ? R.shade(col, -0.25) : line, sp);
      // ongle et pli de la phalange quand on voit bien le dos du doigt
      const t2 = p.pts[3], t1 = p.pts[2];
      const dx = t2.x - t1.x, dy = t2.y - t1.y, dl = Math.hypot(dx, dy) || 1;
      if (p.facing > 0.45 && dl > t2.r * 0.9) {
        const nl = Math.min(t2.r * 1.05, dl * 0.7);
        c.save();
        c.translate(t2.x - (dx / dl) * t2.r * 0.2, t2.y - (dy / dl) * t2.r * 0.2);
        c.rotate(Math.atan2(dy, dx));
        c.beginPath();
        c.ellipse(-nl * 0.3, 0, nl * 0.55, t2.r * 0.55, 0, 0, Math.PI * 2);
        c.fillStyle = 'rgba(255,255,255,0.4)';
        c.fill();
        c.lineWidth = lw * 0.6;
        c.strokeStyle = R.alpha(line, 0.4);
        c.stroke();
        c.restore();
      }
      const q = p.pts[1], n = p.pts[2], ux = n.x - q.x, uy = n.y - q.y, ul = Math.hypot(ux, uy) || 1;
      if (p.i && p.facing > 0.3 && ul > q.r * 0.8) {
        const vx = -uy / ul, vy = ux / ul, rr = q.r * 0.4;
        c.lineWidth = lw * 0.7;
        c.strokeStyle = R.alpha(line, 0.3);
        c.beginPath();
        c.moveTo(q.x - vx * rr, q.y - vy * rr);
        c.quadraticCurveTo(q.x - (ux / ul) * rr * 0.4, q.y - (uy / ul) * rr * 0.4, q.x + vx * rr, q.y + vy * rr);
        c.stroke();
      }
    };
    drawPart(arm, R.shade(skinFill, -0.06), line);
    const thumb = parts[0], fingers = parts.slice(1).sort((a, b) => a.d - b.d);
    const thumbUnder = thumb.d < palmDepth - 4 * k;
    if (thumbUnder) drawFinger(thumb);
    drawPart(palm, skinFill, line);
    // jointures : petits arcs sur le dos de la main
    c.lineWidth = lw * 0.8;
    c.strokeStyle = R.alpha(line, 0.28);
    parts.slice(1).forEach((p) => {
      const q = p.pts[0];
      c.beginPath();
      c.arc(q.x, q.y + q.r * 0.25, q.r * 0.55, Math.PI * 1.15, Math.PI * 1.85);
      c.stroke();
    });
    if (!thumbUnder) drawFinger(thumb);
    fingers.forEach(drawFinger);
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
    if (H3.collect) H3.collect(H3.measure(), o);
    const dt = performance.now() - t0;
    frames++;
    ema = frames < 10 ? dt : ema * 0.95 + dt * 0.05;
    if (frames > 120 && ema > 40 && cfg.guard !== false) {
      H3.glFailed = true;
      if (PA.app && PA.app.toast) PA.app.toast('Mains 3D trop lentes sur cet appareil : main dessinée activée');
    }
  };
  // Pose des deux mains (commun au rendu 3D et à la main dessinée).
  function prepare(ctx, o) {
    const order = PA.hands.update(ctx, o);
    const st = o.state, s = o.s;
    // regard presque de dessus, comme le pianiste qui regarde ses mains
    const g = Math.max(cfg.gMin, Math.min(cfg.gMax, o.kbH / (6.4 * s))), ce = Math.sqrt(1 - g * g);
    o.g = g;
    o.ce = ce;
    // les doigts levés dépassent un peu au-dessus du clavier : on garde une marge
    const top = Math.max(0, Math.floor(o.kbTop - 75 * (s / 23.5))), hh = Math.ceil(o.h - top);
    o.top = top;
    o.hh = hh;
    const px = (o.px = s / 23.5); // pixels par millimètre
    const scale = (s / KEY_M) * MODEL_K;
    ['L', 'R'].forEach((hd) => {
      const M = models[hd], hs = st[hd];
      M.root.visible = !!(hs && hs.tips);
      if (M.root.visible) poseHand(M, hs, o, px, scale, o.raised === hd);
    });
    return order;
  }

  function draw(ctx, o) {
    if (!renderer) initGL();
    const order = prepare(ctx, o);
    const st = o.state, s = o.s, top = o.top, hh = o.hh, px = o.px, g = o.g, ce = o.ce;
    const pr = Math.min(lightDevice() ? 1.5 : 2, o.dpr || 1);
    renderer.toneMappingExposure = cfg.exposure;
    scene.environmentIntensity = cfg.env;
    sun.intensity = cfg.sun;
    hemi.intensity = cfg.hemi;
    rim.intensity = cfg.rim;
    rim.position.set(cfg.rimDir[0], cfg.rimDir[1], cfg.rimDir[2]);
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
      const M = models[hd];
      if (!M.root.visible) return;
      M.skin.color.set(sk.base);
      // sous la lumière chaude de la scène, la teinte paraît plus saturée qu'en 2D : on compense
      M.skin.color.getHSL(tmp.hsl || (tmp.hsl = {}));
      M.skin.color.setHSL(tmp.hsl.h, tmp.hsl.s * cfg.sat, tmp.hsl.l);
      M.armSkin.color.copy(M.skin.color);
      M.nailMat.color.set(sk.nail).lerp(M.skin.color, 0.5);
      M.sleeveMat.color.set(o.colors[hd]).lerp(tmp.grey || (tmp.grey = new T.Color(0x2a2d36)), 0.55);
    });
    renderer.render(scene, camera);
    // halos sous les doigts qui jouent, puis l'image 3D, puis les numéros
    ctx.save();
    ctx.beginPath();
    ctx.rect(0, top, o.w, o.h - top);
    ctx.clip();
    order.forEach((hd) => st[hd] && st[hd].tips && PA.hands.contacts(ctx, st[hd], o.colors[hd], s));
    ctx.drawImage(renderer.domElement, 0, top, o.w, hh);
    overlay(ctx, o, order);
    ctx.restore();
  }


  // Numéros des doigts et libellé de chaque main, par-dessus le rendu.
  function overlay(ctx, o, order) {
    const st = o.state, s = o.s;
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
  }

  // Projection de la vue (orthographique inclinée) : x écran = x, y écran = z·sin e − hauteur·cos e.
  function toScreen(p, o) {
    return { x: p.x, y: p.z * o.g - p.y * o.ce };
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
    M.px = px;
    M.tgtW = targets;
    for (let i = 0; i < 5; i++) M.on[i] = hs.tips[i + 1].on;
    M.press = hs.tips.slice(1).map((t) => t.press);
    if (cfg.solver === 'old') {
      // cibles ramenées dans le repère du modèle
      const inv = new T.Matrix4().copy(M.root.matrixWorld).invert();
      for (let i = 0; i < 5; i++) poseFinger(M, i, targets[i].clone().applyMatrix4(inv));
      M.root.updateMatrixWorld(true);
      return;
    }
    // La main cherche sa place : décalage (3 axes), rotation autour de la verticale et inclinaison
    // sont choisis pour que les doigts qui jouent atteignent leurs touches dans une pose
    // confortable (doigts arrondis, pouce ni à plat ni en hyperextension), sans à-coups d'une
    // image à l'autre. Départ : la pose de l'image précédente ; recherche par motifs.
    const on = use.length > 0, R0 = cfg.roll || 0;
    const P = M.p || (M.p = [0, 0, 0, 0, R0]);
    const mmK = scale / px; // mètres du modèle -> mm
    const qq = new T.Quaternion(), qi = new T.Quaternion(), pos = new T.Vector3();
    const loc = targets.map(() => new T.Vector3()), tip = new T.Vector3();
    const Y = tmp.Y || (tmp.Y = new T.Vector3(0, 1, 0)), rs = M.hd === 'R' ? 1 : -1;
    const fwy = new T.Vector3(), bwy = new T.Vector3(), tWy = new T.Vector3(), mb = new T.Matrix4(), bT = new T.Matrix4().copy(M.basis).transpose();
    const orient = (yaw, roll) => {
      fwy.copy(fw).applyAxisAngle(Y, yaw);
      fwy.multiplyScalar(Math.cos(cfg.pitch)).add(tmp.v[7].set(0, Math.sin(cfg.pitch), 0)).normalize();
      bwy.copy(Y).addScaledVector(fwy, -Y.dot(fwy)).normalize().applyAxisAngle(fwy, rs * roll).normalize();
      tWy.crossVectors(bwy, fwy).normalize();
      qq.setFromRotationMatrix(mb.makeBasis(tWy, bwy, fwy).multiply(bT));
      return qq;
    };
    const place = (p) => {
      orient(p[3], p[4]);
      pos.set(K.x + p[0] * px, K.y + p[1] * px, K.z + p[2] * px).sub(tmp.v[6].copy(M.mcpC).applyQuaternion(qq).multiplyScalar(scale));
      qi.copy(qq).invert();
      for (let i = 0; i < 5; i++) loc[i].copy(targets[i]).sub(pos).applyQuaternion(qi).multiplyScalar(1 / scale);
    };
    const wt = (i) => 0.25 + 0.75 * hs.tips[i + 1].press;
    const SC = [1, 1, 1, 60, 60]; // une rotation de 0,1 rad compte comme 6 mm
    const evalP = (p) => {
      place(p);
      let c = 0;
      for (let i = 1; i < 5; i++) {
        if (!M.on[i]) continue;
        const sol = solveFinger(M, i, loc[i]);
        const e = fingerTip(M, i, sol, tip).distanceTo(loc[i]) * mmK;
        c += wt(i) * e * e + cfg.discK * fingerDisc(M, i, sol);
      }
      if (M.on[0]) {
        const th = solveThumb(M, loc[0], true, true);
        c += wt(0) * th.err * th.err + cfg.discK * th.disc;
      }
      for (let k = 0; k < 5; k++) {
        const r = k === 4 ? R0 : 0;
        c += cfg.smoothK * ((p[k] - P[k]) * SC[k]) ** 2 + cfg.homeK * ((p[k] - r) * SC[k]) ** 2;
      }
      return c;
    };
    if (!on) {
      // aucune note : la main revient doucement à sa place
      for (let k = 0; k < 5; k++) P[k] += ((k === 4 ? R0 : 0) - P[k]) * 0.1;
    } else {
      const lo = [-35, -16, -35, -0.45, -0.1], hi = [35, 14, 35, 0.45, 0.4];
      let cur = P.map((v, k) => clamp(v, lo[k], hi[k])), c = evalP(cur);
      const st = [6, 4, 6, 0.08, 0.06], cand = cur.slice();
      for (let round = 0, n = 0; round < 7 && n < 70; round++) {
        let better = false;
        for (let k = 0; k < 5; k++)
          for (const sg of [1, -1]) {
            cand.splice(0, 5, ...cur);
            cand[k] = clamp(cur[k] + sg * st[k], lo[k], hi[k]);
            if (cand[k] === cur[k]) continue;
            const cc = evalP(cand);
            n++;
            if (cc < c) {
              c = cc;
              cur = cand.slice();
              better = true;
              break;
            }
          }
        if (!better) for (let k = 0; k < 5; k++) st[k] *= 0.5;
      }
      for (let k = 0; k < 5; k++) P[k] = cur[k];
    }
    // pose retenue : on l'applique au modèle
    place(P);
    M.root.quaternion.copy(qq);
    M.root.position.copy(pos);
    M.root.updateMatrixWorld(true);
    const sols = [];
    for (let i = 1; i < 5; i++) {
      sols[i] = solveFinger(M, i, loc[i]);
      // doigt libre : écart adouci, plus proche de la main au repos
      if (!M.on[i]) sols[i].alpha *= 0.7;
    }
    spreadIdle(M, sols, loc);
    applyThumb(M, solveThumb(M, loc[0], M.on[0]));
    for (let i = 1; i < 5; i++) applyFinger(M, i, sols[i]);
    M.root.updateMatrixWorld(true);
  }

  // Doigts libres : pas collés ni croisés avec leurs voisins (écart minimal entre les bouts).
  function spreadIdle(M, sols, loc) {
    const lat = (i) => {
      const an = M.anat[i], L = an.len[0] + an.len[1] * 0.8;
      return M.side * (an.P0.dot(M.t) + Math.sin(sols[i].alpha) * L);
    };
    const L = (i) => M.anat[i].len[0] + M.anat[i].len[1] * 0.8;
    const gap = 0.016;
    for (let pass = 0; pass < 2; pass++)
      for (let i = 1; i < 4; i++) {
        // l'index est le plus du côté du pouce (t croissant)
        const d = lat(i) - lat(i + 1);
        if (d >= gap) continue;
        const need = gap - d;
        const fi = !M.on[i], fj = !M.on[i + 1];
        if (!fi && !fj) continue;
        const share = fi && fj ? 0.5 : 1;
        if (fi) sols[i].alpha = clamp(sols[i].alpha + (M.side * need * share) / L(i), ...limA(M, i));
        if (fj) sols[i + 1].alpha = clamp(sols[i + 1].alpha - (M.side * need * share) / L(i + 1), ...limA(M, i + 1));
      }
  }
})();
