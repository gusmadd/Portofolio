(() => {
  'use strict';

  const sceneLayer = document.getElementById('scene-layer');
  const bgCanvas = document.getElementById('bg-canvas');
  if (!sceneLayer || !bgCanvas || !window.THREE) return;

  const THREE = window.THREE;
  const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  // ---------------------------------------------------------------------------
  // Math & deterministic noise utilities
  // ---------------------------------------------------------------------------
  const clamp = (v, min, max) => Math.max(min, Math.min(max, v));
  const lerp = (a, b, t) => a + (b - a) * t;
  const smoothstep = (t) => {
    const c = clamp(t, 0, 1);
    return c * c * (3 - 2 * c);
  };
  const easeOutCubic = (t) => 1 - Math.pow(1 - clamp(t, 0, 1), 3);
  const easeInOutSine = (t) => -(Math.cos(Math.PI * clamp(t, 0, 1)) - 1) / 2;
  const wrapAngle = (a) => {
    let r = a;
    while (r > Math.PI) r -= Math.PI * 2;
    while (r < -Math.PI) r += Math.PI * 2;
    return r;
  };
  const lerpAngle = (a, b, t) => a + wrapAngle(b - a) * t;

  function mulberry32(seed) {
    let s = seed >>> 0;
    return () => {
      s += 0x6d2b79f5;
      let t = Math.imul(s ^ (s >>> 15), 1 | s);
      t ^= t + Math.imul(t ^ (t >>> 7), 61 | t);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  function jitterColor(hex, rand, amount = 0.04, hueShift = 0.0) {
    const c = new THREE.Color(hex);
    const hsl = { h: 0, s: 0, l: 0 };
    c.getHSL(hsl);
    hsl.h = (hsl.h + (rand() - 0.5) * hueShift + 1) % 1;
    hsl.s = clamp(hsl.s + (rand() - 0.5) * amount * 1.4, 0, 1);
    hsl.l = clamp(hsl.l + (rand() - 0.5) * amount, 0.04, 0.94);
    c.setHSL(hsl.h, hsl.s, hsl.l);
    // Crucial in Three.js r128 with sRGBEncoding: convert sRGB hex colors to linear!
    c.convertSRGBToLinear();
    return c;
  }

  function linearColor(hex) {
    return new THREE.Color(hex).convertSRGBToLinear();
  }

  function createFacetedGeometry(geometry, colorFn, seed = 1) {
    const geo = geometry.index ? geometry.toNonIndexed() : geometry.clone();
    geo.computeVertexNormals();
    const pos = geo.attributes.position;
    const norm = geo.attributes.normal;
    const count = pos.count;
    const colors = new Float32Array(count * 3);
    const rand = mulberry32(seed);
    const centroid = new THREE.Vector3();
    const faceNormal = new THREE.Vector3();

    for (let i = 0; i < count; i += 3) {
      centroid.set(
        (pos.getX(i) + pos.getX(i + 1) + pos.getX(i + 2)) / 3,
        (pos.getY(i) + pos.getY(i + 1) + pos.getY(i + 2)) / 3,
        (pos.getZ(i) + pos.getZ(i + 1) + pos.getZ(i + 2)) / 3
      );
      faceNormal.set(
        (norm.getX(i) + norm.getX(i + 1) + norm.getX(i + 2)) / 3,
        (norm.getY(i) + norm.getY(i + 1) + norm.getY(i + 2)) / 3,
        (norm.getZ(i) + norm.getZ(i + 1) + norm.getZ(i + 2)) / 3
      ).normalize();

      const col = colorFn(centroid, faceNormal, rand, i / 3);
      for (let k = 0; k < 3; k += 1) {
        colors[(i + k) * 3] = col.r;
        colors[(i + k) * 3 + 1] = col.g;
        colors[(i + k) * 3 + 2] = col.b;
      }
    }
    geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    return geo;
  }

  function makeTriangleMesh(triangles, colorFn, materialOpts = {}, seed = 1) {
    const count = triangles.length * 3;
    const positions = new Float32Array(count * 3);
    const colors = new Float32Array(count * 3);
    const rand = mulberry32(seed);
    const e1 = new THREE.Vector3();
    const e2 = new THREE.Vector3();
    const n = new THREE.Vector3();
    const c = new THREE.Vector3();

    triangles.forEach((tri, idx) => {
      const [a, b, d] = tri;
      e1.subVectors(b, a);
      e2.subVectors(d, a);
      n.crossVectors(e1, e2).normalize();
      c.set(
        (a.x + b.x + d.x) / 3,
        (a.y + b.y + d.y) / 3,
        (a.z + b.z + d.z) / 3
      );
      const col = colorFn(c, n, rand, idx);
      const base = idx * 9;
      positions[base] = a.x; positions[base + 1] = a.y; positions[base + 2] = a.z;
      positions[base + 3] = b.x; positions[base + 4] = b.y; positions[base + 5] = b.z;
      positions[base + 6] = d.x; positions[base + 7] = d.y; positions[base + 8] = d.z;
      for (let k = 0; k < 3; k += 1) {
        colors[base + k * 3] = col.r;
        colors[base + k * 3 + 1] = col.g;
        colors[base + k * 3 + 2] = col.b;
      }
    });

    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    geo.computeVertexNormals();

    const mat = new THREE.MeshStandardMaterial({
      vertexColors: true,
      flatShading: true,
      roughness: 0.92,
      metalness: 0.02,
      side: THREE.FrontSide,
      ...materialOpts
    });
    const mesh = new THREE.Mesh(geo, mat);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    return mesh;
  }

  function createShadowTexture() {
    const size = 128;
    const canvas = document.createElement('canvas');
    canvas.width = size;
    canvas.height = size;
    const ctx = canvas.getContext('2d');
    const grad = ctx.createRadialGradient(size / 2, size / 2, size * 0.08, size / 2, size / 2, size * 0.5);
    grad.addColorStop(0, 'rgba(42, 30, 20, 0.42)');
    grad.addColorStop(0.55, 'rgba(42, 30, 20, 0.16)');
    grad.addColorStop(1, 'rgba(42, 30, 20, 0.0)');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, size, size);
    const tex = new THREE.CanvasTexture(canvas);
    return tex;
  }

  const shadowTex = createShadowTexture();

  function addContactShadow(parent, x, y, z, radiusX, radiusZ = radiusX, opacity = 0.55) {
    const geo = new THREE.PlaneGeometry(radiusX * 2, radiusZ * 2);
    geo.rotateX(-Math.PI / 2);
    const mat = new THREE.MeshBasicMaterial({
      map: shadowTex,
      transparent: true,
      opacity,
      depthWrite: false
    });
    const disc = new THREE.Mesh(geo, mat);
    disc.position.set(x, y + 0.008, z);
    parent.add(disc);
    return disc;
  }

  // ---------------------------------------------------------------------------
  // Renderer, Scene, Camera, Lighting (tuned to warm tactile diorama look)
  // ---------------------------------------------------------------------------
  const renderer = new THREE.WebGLRenderer({
    canvas: bgCanvas,
    alpha: true,
    antialias: true,
    powerPreference: 'high-performance'
  });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  renderer.setClearColor(0x000000, 0);
  renderer.outputEncoding = THREE.sRGBEncoding;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.02;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;

  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(34, 1, 0.1, 100);

  // Warm sky / earthy bounce hemisphere light makes faceted undersides glow naturally
  const hemiLight = new THREE.HemisphereLight(0xfffaf0, 0x8a6d54, 0.52);
  scene.add(hemiLight);

  // Primary warm sunlight from upper-front-left for crisp tactile facet contrast
  const keyLight = new THREE.DirectionalLight(0xfff2dc, 1.42);
  keyLight.castShadow = true;
  keyLight.shadow.mapSize.set(2048, 2048);
  keyLight.shadow.camera.left = -4.2;
  keyLight.shadow.camera.right = 4.2;
  keyLight.shadow.camera.top = 5.2;
  keyLight.shadow.camera.bottom = -5.2;
  keyLight.shadow.camera.near = 2;
  keyLight.shadow.camera.far = 26;
  keyLight.shadow.bias = -0.00045;
  keyLight.shadow.normalBias = 0.025;
  keyLight.shadow.radius = 2.4;
  scene.add(keyLight);
  scene.add(keyLight.target);

  // Cool sage rim light from back-right for silhouette separation
  const rimLight = new THREE.DirectionalLight(0xc9dfd2, 0.34);
  rimLight.position.set(5.5, 3.0, -5.0);
  scene.add(rimLight);

  // Gentle soft front-right bounce fill so front rock facets stay readable
  const fillLight = new THREE.DirectionalLight(0xf6ead8, 0.18);
  fillLight.position.set(4.5, -1.5, 6.0);
  scene.add(fillLight);

  const world = new THREE.Group();
  scene.add(world);

  // ---------------------------------------------------------------------------
  // Stylized Sculpted Prop Builders
  // ---------------------------------------------------------------------------
  function buildSculptedBoulder(radius, heightScale, seed, palette) {
    const rand = mulberry32(seed);
    const base = new THREE.IcosahedronGeometry(radius, 1);
    const pos = base.attributes.position;
    const p1 = rand() * Math.PI * 2;
    const p2 = rand() * Math.PI * 2;
    const squashX = 0.88 + rand() * 0.34;
    const squashZ = 0.86 + rand() * 0.36;

    for (let i = 0; i < pos.count; i += 1) {
      let x = pos.getX(i) * squashX;
      let y = pos.getY(i) * heightScale;
      let z = pos.getZ(i) * squashZ;
      const noise =
        1 +
        0.16 * Math.sin(x * 7.5 + p1) +
        0.12 * Math.cos(z * 6.8 + p2) +
        0.09 * Math.sin(y * 8.2 + p1);
      x *= noise;
      z *= noise;
      if (y < -radius * heightScale * 0.28) {
        y = -radius * heightScale * 0.28; // flat grounded base
      }
      pos.setXYZ(i, x, y, z);
    }
    base.computeVertexNormals();

    const geo = createFacetedGeometry(base, (c, n, r) => {
      const topMix = clamp(n.y * 0.5 + 0.5, 0, 1);
      const baseHex = topMix > 0.68 ? palette.top : topMix > 0.35 ? palette.mid : palette.low;
      return jitterColor(baseHex, r, 0.055, 0.015);
    }, seed + 17);

    const mesh = new THREE.Mesh(geo, new THREE.MeshStandardMaterial({
      vertexColors: true,
      flatShading: true,
      roughness: 0.94,
      metalness: 0.02
    }));
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    return mesh;
  }

  function buildGrassTuft(seed, scale = 1, palette = null) {
    const rand = mulberry32(seed);
    const group = new THREE.Group();
    const bladeCount = 5 + Math.floor(rand() * 4);
    const baseColors = palette || [0x6f854d, 0x829958, 0x93ab65, 0x5f7643];
    const tris = [];

    for (let i = 0; i < bladeCount; i += 1) {
      const angle = (i / bladeCount) * Math.PI * 2 + (rand() - 0.5) * 0.55;
      const dist = 0.01 + rand() * 0.032;
      const bx = Math.cos(angle) * dist;
      const bz = Math.sin(angle) * dist;
      const height = (0.11 + rand() * 0.13) * scale;
      const width = (0.022 + rand() * 0.016) * scale;
      const lean = (0.045 + rand() * 0.085) * scale;

      const sideX = -Math.sin(angle) * width;
      const sideZ = Math.cos(angle) * width;
      const tipX = bx + Math.cos(angle) * lean;
      const tipZ = bz + Math.sin(angle) * lean;

      const a = new THREE.Vector3(bx - sideX, -0.01, bz - sideZ);
      const b = new THREE.Vector3(bx + sideX, -0.01, bz + sideZ);
      const tip = new THREE.Vector3(tipX, height, tipZ);
      // Slight bend mid-segment makes blades look organic and lush
      const midL = new THREE.Vector3(
        lerp(a.x, tip.x, 0.52) - sideX * 0.25,
        height * 0.58,
        lerp(a.z, tip.z, 0.52) - sideZ * 0.25
      );
      const midR = new THREE.Vector3(
        lerp(b.x, tip.x, 0.52) + sideX * 0.25,
        height * 0.58,
        lerp(b.z, tip.z, 0.52) + sideZ * 0.25
      );
      tris.push([a, b, midR], [a, midR, midL], [midL, midR, tip]);
    }

    const mesh = makeTriangleMesh(tris, (c, n, r) => {
      const hMix = clamp(c.y / (0.22 * scale), 0, 1);
      const hex = baseColors[Math.min(baseColors.length - 1, Math.floor(hMix * baseColors.length))];
      return jitterColor(hex, r, 0.06, 0.02);
    }, { side: THREE.DoubleSide, roughness: 0.88 }, seed + 3);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    group.add(mesh);
    return group;
  }

  function buildFoliagePuff(radius, squashY, seed, palette) {
    const rand = mulberry32(seed);
    const base = new THREE.IcosahedronGeometry(radius, 1);
    const pos = base.attributes.position;
    const p = rand() * 10;
    for (let i = 0; i < pos.count; i += 1) {
      let x = pos.getX(i);
      let y = pos.getY(i) * squashY;
      let z = pos.getZ(i);
      const bump = 1 + 0.14 * Math.sin(x * 8 + p) + 0.12 * Math.cos(z * 7.5 - p) + 0.08 * Math.sin(y * 9 + p);
      pos.setXYZ(i, x * bump, y * bump, z * bump);
    }
    base.computeVertexNormals();
    const geo = createFacetedGeometry(base, (c, n, r) => {
      const sun = clamp(n.y * 0.55 + n.x * -0.18 + 0.42, 0, 1);
      const hex = sun > 0.66 ? palette.light : sun > 0.34 ? palette.mid : palette.dark;
      return jitterColor(hex, r, 0.055, 0.02);
    }, seed + 9);
    const mesh = new THREE.Mesh(geo, new THREE.MeshStandardMaterial({
      vertexColors: true,
      flatShading: true,
      roughness: 0.9,
      metalness: 0.0
    }));
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    return mesh;
  }

  function buildLushTree(seed, scale = 1, variant = 0, customLeafPalette = null, customBarkColors = null) {
    const rand = mulberry32(seed);
    const tree = new THREE.Group();
    const barkLight = customBarkColors ? customBarkColors.light : 0x866143;
    const barkDark = customBarkColors ? customBarkColors.dark : 0x694a33;
    const woodPalette = (c, n, r) => {
      const hex = n.x < 0 ? barkLight : barkDark;
      return jitterColor(hex, r, 0.05, 0.01);
    };

    const trunkH = (variant === 0 ? 0.66 : 0.46) * scale;
    const baseR = (variant === 0 ? 0.095 : 0.068) * scale;
    const topR = (variant === 0 ? 0.042 : 0.032) * scale;

    // Tapered subtly curved trunk
    const curve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(0, -0.05, 0),
      new THREE.Vector3((rand() - 0.5) * 0.06 * scale, trunkH * 0.35, (rand() - 0.5) * 0.05 * scale),
      new THREE.Vector3((rand() - 0.5) * 0.09 * scale, trunkH * 0.72, (rand() - 0.5) * 0.06 * scale),
      new THREE.Vector3((rand() - 0.5) * 0.05 * scale, trunkH, (rand() - 0.5) * 0.04 * scale)
    ]);
    const tubeSegs = 6;
    const radialSegs = 7;
    const frames = curve.computeFrenetFrames(tubeSegs, false);
    const trunkTris = [];
    const ringVerts = [];
    for (let i = 0; i <= tubeSegs; i += 1) {
      const t = i / tubeSegs;
      const center = curve.getPointAt(t);
      // Root flare near t = 0
      const flare = t < 0.2 ? 1 + (0.2 - t) * 2.2 : 1;
      const r = lerp(baseR, topR, t) * flare;
      const ring = [];
      for (let j = 0; j < radialSegs; j += 1) {
        const a = (j / radialSegs) * Math.PI * 2;
        const nrm = frames.normals[i];
        const bin = frames.binormals[i];
        const v = center.clone()
          .addScaledVector(nrm, Math.cos(a) * r)
          .addScaledVector(bin, Math.sin(a) * r);
        ring.push(v);
      }
      ringVerts.push(ring);
    }
    for (let i = 0; i < tubeSegs; i += 1) {
      for (let j = 0; j < radialSegs; j += 1) {
        const jn = (j + 1) % radialSegs;
        trunkTris.push(
          [ringVerts[i][j], ringVerts[i + 1][j], ringVerts[i][jn]],
          [ringVerts[i][jn], ringVerts[i + 1][j], ringVerts[i + 1][jn]]
        );
      }
    }
    tree.add(makeTriangleMesh(trunkTris, woodPalette, { roughness: 0.96 }, seed + 1));

    // Exposed low-poly roots gripping the ground
    for (let rIdx = 0; rIdx < 3; rIdx += 1) {
      const ra = (rIdx / 3) * Math.PI * 2 + rand() * 0.8;
      const rootGeo = createFacetedGeometry(
        new THREE.ConeGeometry(baseR * 0.45, baseR * 2.0, 5),
        woodPalette,
        seed + 20 + rIdx
      );
      const root = new THREE.Mesh(rootGeo, new THREE.MeshStandardMaterial({
        vertexColors: true,
        flatShading: true,
        roughness: 0.96
      }));
      root.position.set(Math.cos(ra) * baseR * 0.8, 0.03 * scale, Math.sin(ra) * baseR * 0.8);
      root.rotation.order = 'YXZ';
      root.rotation.y = -ra + Math.PI / 2;
      root.rotation.x = 1.15;
      root.castShadow = true;
      root.receiveShadow = true;
      tree.add(root);
    }

    // Small branches
    const topPoint = curve.getPointAt(0.88);
    const branchCount = variant === 0 ? 2 : 1;
    const branchTips = [curve.getPointAt(1)];
    for (let b = 0; b < branchCount; b += 1) {
      const ba = rand() * Math.PI * 2;
      const len = (0.24 + rand() * 0.1) * scale;
      const bStart = curve.getPointAt(0.62 + b * 0.14);
      const bDir = new THREE.Vector3(Math.cos(ba) * 0.72, 0.72, Math.sin(ba) * 0.72).normalize();
      const bEnd = bStart.clone().addScaledVector(bDir, len);
      branchTips.push(bEnd);

      const bGeo = createFacetedGeometry(
        new THREE.CylinderGeometry(topR * 0.55, topR * 0.9, len, 5),
        woodPalette,
        seed + 30 + b
      );
      const branch = new THREE.Mesh(bGeo, new THREE.MeshStandardMaterial({
        vertexColors: true,
        flatShading: true,
        roughness: 0.96
      }));
      branch.position.copy(bStart).add(bEnd).multiplyScalar(0.5);
      branch.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), bDir);
      branch.castShadow = true;
      branch.receiveShadow = true;
      tree.add(branch);
    }

    // Canopy group for subtle breeze sway
    const canopy = new THREE.Group();
    canopy.position.copy(topPoint);
    const leafPalette = customLeafPalette || (variant === 0
      ? { light: 0x7a9a54, mid: 0x577845, dark: 0x3f5b35 }
      : { light: 0x88a85c, mid: 0x628549, dark: 0x456338 });

    const mainRadius = (variant === 0 ? 0.27 : 0.21) * scale;
    const puffSpecs = variant === 0
      ? [
          { off: new THREE.Vector3(0, 0.22 * scale, 0), r: mainRadius * 1.08, sy: 0.78 },
          { off: new THREE.Vector3(-0.19 * scale, 0.08 * scale, 0.08 * scale), r: mainRadius * 0.78, sy: 0.8 },
          { off: new THREE.Vector3(0.20 * scale, 0.11 * scale, -0.05 * scale), r: mainRadius * 0.82, sy: 0.76 },
          { off: new THREE.Vector3(0.04 * scale, 0.05 * scale, -0.18 * scale), r: mainRadius * 0.72, sy: 0.78 },
          { off: new THREE.Vector3(-0.06 * scale, 0.31 * scale, -0.04 * scale), r: mainRadius * 0.66, sy: 0.76 }
        ]
      : [
          { off: new THREE.Vector3(0, 0.17 * scale, 0), r: mainRadius * 1.02, sy: 0.82 },
          { off: new THREE.Vector3(0.14 * scale, 0.07 * scale, 0.06 * scale), r: mainRadius * 0.74, sy: 0.78 },
          { off: new THREE.Vector3(-0.12 * scale, 0.09 * scale, -0.07 * scale), r: mainRadius * 0.68, sy: 0.78 }
        ];

    puffSpecs.forEach((p, idx) => {
      const puff = buildFoliagePuff(p.r, p.sy, seed + 50 + idx * 13, leafPalette);
      puff.position.copy(p.off);
      canopy.add(puff);
    });

    // Ensure branch tips nest inside foliage visually
    if (branchTips.length > 1) {
      const tipRel = branchTips[1].clone().sub(topPoint);
      const sidePuff = buildFoliagePuff(mainRadius * 0.62, 0.78, seed + 120, leafPalette);
      sidePuff.position.copy(tipRel).add(new THREE.Vector3(0, 0.04 * scale, 0));
      canopy.add(sidePuff);
    }

    tree.add(canopy);
    return { tree, canopy };
  }

  function buildBush(seed, scale = 1, customPalette = null) {
    const bush = new THREE.Group();
    const palette = customPalette || { light: 0x799654, mid: 0x587644, dark: 0x415935 };
    const puffs = [
      [0, 0.08, 0, 0.13, 0.74],
      [0.095, 0.06, 0.04, 0.095, 0.72],
      [-0.085, 0.055, -0.03, 0.09, 0.7]
    ];
    puffs.forEach(([x, y, z, r, sy], i) => {
      const p = buildFoliagePuff(r * scale, sy, seed + i * 17, palette);
      p.position.set(x * scale, y * scale, z * scale);
      bush.add(p);
    });
    return bush;
  }

  function buildSnowPineTree(seed, scale = 1) {
    const rand = mulberry32(seed);
    const tree = new THREE.Group();
    const barkMat = new THREE.MeshStandardMaterial({
      color: linearColor(0x5d4637),
      roughness: 0.95,
      flatShading: true
    });
    const trunk = new THREE.Mesh(new THREE.CylinderGeometry(0.038 * scale, 0.068 * scale, 0.34 * scale, 6), barkMat);
    trunk.position.y = 0.14 * scale;
    trunk.castShadow = true;
    trunk.receiveShadow = true;
    tree.add(trunk);

    const canopy = new THREE.Group();
    canopy.position.y = 0.24 * scale;
    const tiers = [
      { y: 0.04, r: 0.28, h: 0.32 },
      { y: 0.22, r: 0.22, h: 0.28 },
      { y: 0.38, r: 0.15, h: 0.24 },
      { y: 0.52, r: 0.09, h: 0.19 }
    ];
    tiers.forEach((tier, i) => {
      const base = new THREE.ConeGeometry(tier.r * scale, tier.h * scale, 7);
      const geo = createFacetedGeometry(base, (c, n, r) => {
        // Upper-facing sloped needles catch creamy snow dust; underside stays deep alpine spruce!
        if (n.y > 0.38 && r() > 0.18) {
          return jitterColor(r() > 0.4 ? 0xedf2f6 : 0xd5e0ec, r, 0.03, 0.01);
        }
        return jitterColor(r() > 0.5 ? 0x3b5d52 : 0x2a453e, r, 0.05, 0.015);
      }, seed + 40 + i * 17);
      const cone = new THREE.Mesh(geo, new THREE.MeshStandardMaterial({
        vertexColors: true,
        flatShading: true,
        roughness: 0.9
      }));
      cone.position.y = tier.y * scale;
      cone.rotation.y = rand() * Math.PI;
      cone.castShadow = true;
      cone.receiveShadow = true;
      canopy.add(cone);
    });
    tree.add(canopy);
    return { tree, canopy };
  }

  function buildIceCrystal(seed, scale = 1) {
    const rand = mulberry32(seed);
    const group = new THREE.Group();
    const mat = new THREE.MeshStandardMaterial({
      color: linearColor(0x9fd0e8),
      roughness: 0.28,
      metalness: 0.12,
      flatShading: true,
      transparent: true,
      opacity: 0.88
    });
    const specs = [
      { x: 0, z: 0, r: 0.052, h: 0.21, rx: 0.08, rz: -0.1 },
      { x: 0.055, z: 0.03, r: 0.038, h: 0.14, rx: -0.18, rz: 0.24 },
      { x: -0.048, z: -0.02, r: 0.032, h: 0.11, rx: 0.22, rz: -0.28 }
    ];
    specs.forEach((sp) => {
      const m = new THREE.Mesh(new THREE.ConeGeometry(sp.r * scale, sp.h * scale, 5), mat);
      m.position.set(sp.x * scale, sp.h * scale * 0.42, sp.z * scale);
      m.rotation.set(sp.rx, rand() * Math.PI, sp.rz);
      m.castShadow = true;
      m.receiveShadow = true;
      group.add(m);
    });
    return group;
  }

  function buildFlowerCluster(seed, colors = [0xfff5de, 0xf2c85b], scale = 1) {
    const rand = mulberry32(seed);
    const group = new THREE.Group();
    const stemMat = new THREE.MeshStandardMaterial({ color: linearColor(0x637d47), roughness: 0.9, flatShading: true });
    const count = 2 + Math.floor(rand() * 3);
    for (let i = 0; i < count; i += 1) {
      const a = rand() * Math.PI * 2;
      const d = rand() * 0.06 * scale;
      const h = (0.07 + rand() * 0.05) * scale;
      const stem = new THREE.Mesh(new THREE.CylinderGeometry(0.008 * scale, 0.01 * scale, h, 4), stemMat);
      stem.position.set(Math.cos(a) * d, h * 0.5, Math.sin(a) * d);
      stem.rotation.set((rand() - 0.5) * 0.25, 0, (rand() - 0.5) * 0.25);
      group.add(stem);

      const bloom = new THREE.Mesh(
        new THREE.DodecahedronGeometry(0.026 * scale, 0),
        new THREE.MeshStandardMaterial({
          color: linearColor(colors[i % colors.length]),
          roughness: 0.82,
          flatShading: true
        })
      );
      bloom.position.set(Math.cos(a) * d, h + 0.012 * scale, Math.sin(a) * d);
      group.add(bloom);
    }
    return group;
  }

  function buildScatteredPetals(seed, colors, count = 16, getTopY, getRimRadius, isClear) {
    const rand = mulberry32(seed);
    const group = new THREE.Group();
    const geo = new THREE.CircleGeometry(0.032, 5);
    geo.rotateX(-Math.PI / 2);
    for (let i = 0; i < count; i += 1) {
      const ang = rand() * Math.PI * 2;
      const r = getRimRadius(ang) * lerp(0.28, 0.9, rand());
      const lx = Math.cos(ang) * r;
      const lz = Math.sin(ang) * r;
      if (!isClear(lx, lz, 0.02)) continue;
      const m = new THREE.Mesh(
        geo,
        new THREE.MeshBasicMaterial({
          color: linearColor(colors[Math.floor(rand() * colors.length)]),
          side: THREE.DoubleSide
        })
      );
      m.position.set(lx, getTopY(lx, lz) + 0.012, lz);
      m.scale.setScalar(0.75 + rand() * 0.65);
      m.rotation.y = rand() * Math.PI * 2;
      group.add(m);
    }
    return group;
  }

  function buildStoneLantern(scale = 1) {
    const group = new THREE.Group();
    const stone = new THREE.MeshStandardMaterial({ color: linearColor(0x9a958d), roughness: 0.94, flatShading: true });
    const glow = new THREE.MeshStandardMaterial({
      color: linearColor(0xffdfa3),
      emissive: linearColor(0xf2a94b),
      emissiveIntensity: 0.55,
      roughness: 0.4
    });
    const base = new THREE.Mesh(new THREE.CylinderGeometry(0.065 * scale, 0.08 * scale, 0.045 * scale, 6), stone);
    base.position.y = 0.022 * scale;
    const post = new THREE.Mesh(new THREE.CylinderGeometry(0.032 * scale, 0.038 * scale, 0.13 * scale, 6), stone);
    post.position.y = 0.105 * scale;
    const box = new THREE.Mesh(new THREE.BoxGeometry(0.082 * scale, 0.075 * scale, 0.082 * scale), glow);
    box.position.y = 0.20 * scale;
    const roof = new THREE.Mesh(new THREE.ConeGeometry(0.115 * scale, 0.065 * scale, 4), stone);
    roof.position.y = 0.265 * scale;
    roof.rotation.y = Math.PI / 4;
    [base, post, roof].forEach((m) => { m.castShadow = true; m.receiveShadow = true; });
    group.add(base, post, box, roof);
    return group;
  }

  function buildAridOutcrop(seed, scale = 1) {
    const rand = mulberry32(seed);
    const group = new THREE.Group();
    const sandstonePalette = { top: 0xb7997a, mid: 0x91745c, low: 0x675040 };
    const slatePalette = { top: 0x9e958a, mid: 0x80776e, low: 0x5f5750 };

    // Tall slanted sandstone spire rock
    const spire = buildSculptedBoulder(0.24 * scale, 1.55, seed + 5, sandstonePalette);
    spire.position.set(0, 0.16 * scale, 0);
    spire.rotation.set(0.14, rand() * Math.PI * 2, -0.18);
    group.add(spire);

    // Shoulder boulder leaning against it
    const shoulder = buildSculptedBoulder(0.19 * scale, 0.88, seed + 19, slatePalette);
    shoulder.position.set(0.18 * scale, 0.07 * scale, 0.08 * scale);
    shoulder.rotation.set(-0.08, rand() * Math.PI * 2, 0.22);
    group.add(shoulder);

    // Flat tilted slab stone on the opposite side
    const slab = buildSculptedBoulder(0.17 * scale, 0.56, seed + 37, sandstonePalette);
    slab.position.set(-0.16 * scale, 0.04 * scale, -0.06 * scale);
    slab.rotation.set(0.12, rand() * Math.PI * 2, 0.14);
    group.add(slab);

    return group;
  }

  // ---------------------------------------------------------------------------
  // Procedural Floating Island Builder (6 Distinct Seasonal Biomes!)
  //   'spring' | 'arid' | 'autumn' | 'winter' | 'sakura' | 'summer'
  // ---------------------------------------------------------------------------
  function buildIsland(spec, index, clearZonesWorld = []) {
    const rand = mulberry32(1001 + index * 7919);
    const biome = spec.type;
    const isArid = biome === 'arid';
    const isWinter = biome === 'winter';
    const isAutumn = biome === 'autumn';
    const isSakura = biome === 'sakura';
    const isSummer = biome === 'summer';
    const hasThickCap = !isArid;
    const group = new THREE.Group();
    group.position.set(spec.pos.x, spec.pos.y, spec.pos.z);
    group.scale.setScalar(spec.scale);

    const segments = 14;
    const baseRadius = 1.05;
    const p1 = rand() * Math.PI * 2;
    const p2 = rand() * Math.PI * 2;
    const p3 = rand() * Math.PI * 2;
    const a1 = 0.07 + rand() * 0.05;
    const a2 = 0.04 + rand() * 0.04;
    const a3 = 0.025 + rand() * 0.025;
    const tipOffsetX = (rand() - 0.5) * 0.22;
    const tipOffsetZ = (rand() - 0.5) * 0.22;
    const rockDepth = (isArid ? 1.50 : 1.42) + rand() * 0.18;

    // Exact silhouette radius in LOCAL island space at angle theta
    const getRimRadius = (angle) => (
      baseRadius * (1 + a1 * Math.sin(2 * angle + p1) + a2 * Math.cos(3 * angle + p2) + a3 * Math.sin(5 * angle + p3))
    );

    // Exact top surface height in LOCAL island space
    const getTopY = (lx, lz) => {
      const r = Math.hypot(lx, lz);
      const ang = Math.atan2(lz, lx);
      const rimR = getRimRadius(ang);
      const normR = clamp(r / Math.max(0.1, rimR), 0, 1.2);
      const dome = (1 - smoothstep(clamp((normR - 0.15) / 0.85, 0, 1))) * (hasThickCap ? 0.065 : 0.055);
      const wave =
        Math.sin(lx * 3.1 + p1) * Math.cos(lz * 2.9 + p2) * (hasThickCap ? 0.022 : 0.032) +
        Math.sin(lx * 6.2 - lz * 5.1 + p3) * 0.008;
      const flatMask = smoothstep(clamp(normR / 0.55, 0, 1));
      return (hasThickCap ? 0.13 : 0.12) + dome + wave * flatMask;
    };

    // Build rim ring points
    const rimAngles = Array.from({ length: segments }, (_, i) => (i / segments) * Math.PI * 2);

    // ---- 1. Sculpted Faceted Rock Underside ----
    const tiers = [
      { y: 0.015, rMul: 0.99, jitter: 0.02 },
      { y: -0.22 * rockDepth * 0.7, rMul: 0.92, jitter: 0.065 },
      { y: -0.46 * rockDepth * 0.7, rMul: 0.76, jitter: 0.095 },
      { y: -0.74 * rockDepth * 0.7, rMul: 0.54, jitter: 0.11 },
      { y: -1.04 * rockDepth * 0.7, rMul: 0.29, jitter: 0.09 }
    ];

    const rockRings = tiers.map((tier, tIdx) => {
      const twist = (tIdx % 2) * (Math.PI / segments) * 0.85;
      const shift = smoothstep(tIdx / tiers.length);
      return rimAngles.map((baseAngle, i) => {
        const ang = baseAngle + twist;
        const rr = getRimRadius(ang) * tier.rMul;
        const crag = 1 + (Math.sin(i * 2.7 + tIdx * 1.9 + p2) * 0.5 + (rand() - 0.5)) * tier.jitter;
        const yJit = Math.cos(i * 2.1 + tIdx * 2.4 + p1) * 0.055 * (tIdx === 0 ? 0.35 : 1);
        return new THREE.Vector3(
          Math.cos(ang) * rr * crag + tipOffsetX * shift,
          tier.y + yJit,
          Math.sin(ang) * rr * crag + tipOffsetZ * shift
        );
      });
    });

    const rockTris = [];
    for (let t = 0; t < rockRings.length - 1; t += 1) {
      const upper = rockRings[t];
      const lower = rockRings[t + 1];
      for (let i = 0; i < segments; i += 1) {
        const next = (i + 1) % segments;
        // Outward CCW winding verified for downward strip
        rockTris.push([upper[i], upper[next], lower[i]]);
        rockTris.push([upper[next], lower[next], lower[i]]);
      }
    }
    const tip = new THREE.Vector3(tipOffsetX, -rockDepth, tipOffsetZ);
    const lastRing = rockRings[rockRings.length - 1];
    for (let i = 0; i < segments; i += 1) {
      const next = (i + 1) % segments;
      rockTris.push([lastRing[i], lastRing[next], tip]);
    }

    const rockMesh = makeTriangleMesh(rockTris, (c, n, r) => {
      const h = clamp((c.y + rockDepth) / (rockDepth + 0.02), 0, 1);
      const sunFace = clamp(n.x * -0.45 + n.z * 0.55 + n.y * 0.35, -1, 1);
      let hex;
      if (isWinter) {
        // Cool slate-blue alpine cliff rock
        if (h > 0.72) hex = sunFace > 0.15 ? 0x9aa6b5 : 0x768394;
        else if (h > 0.45) hex = sunFace > 0.15 ? 0x7d8a9b : 0x5d6878;
        else if (h > 0.22) hex = sunFace > 0.1 ? 0x626e7e : 0x485260;
        else hex = 0x3a4350;
      } else if (isAutumn) {
        // Rich warm russet/sienna/cinnamon cliff rock
        if (h > 0.72) hex = sunFace > 0.15 ? 0xb37f57 : 0x8e6041;
        else if (h > 0.45) hex = sunFace > 0.15 ? 0x966745 : 0x704b33;
        else if (h > 0.22) hex = sunFace > 0.1 ? 0x754f37 : 0x573a2a;
        else hex = 0x462f23;
      } else if (isSakura) {
        // Soft warm taupe-stone rock harmonizing with blossom pink
        if (h > 0.72) hex = sunFace > 0.15 ? 0xb09d93 : 0x8e7c74;
        else if (h > 0.45) hex = sunFace > 0.15 ? 0x948279 : 0x71615a;
        else if (h > 0.22) hex = sunFace > 0.1 ? 0x766760 : 0x574b46;
        else hex = 0x473d39;
      } else if (isSummer) {
        // Warm sunlit golden limestone/coastal sandstone
        if (h > 0.72) hex = sunFace > 0.15 ? 0xc7a377 : 0xa5835c;
        else if (h > 0.45) hex = sunFace > 0.15 ? 0xad8a60 : 0x886a49;
        else if (h > 0.22) hex = sunFace > 0.1 ? 0x8a6d4c : 0x695138;
        else hex = 0x54402d;
      } else if (!isArid) {
        // Spring lush: warm ochre/terracotta/umber rock matching reference image
        if (h > 0.72) hex = sunFace > 0.15 ? 0xb48c6a : 0x936e50;
        else if (h > 0.45) hex = sunFace > 0.15 ? 0x9a7353 : 0x76553d;
        else if (h > 0.22) hex = sunFace > 0.1 ? 0x7b5a42 : 0x5c4232;
        else hex = 0x4c382c;
      } else {
        // Arid sandstone / ochre clay / muted taupe-slate bands
        const band = Math.sin(c.y * 9.5 + p3) > 0.35;
        if (band && h > 0.28) hex = sunFace > 0.15 ? 0xbe9a78 : 0x99795d;
        else if (h > 0.65) hex = sunFace > 0.15 ? 0xb18c6b : 0x8d6c51;
        else if (h > 0.38) hex = sunFace > 0.1 ? 0x947358 : 0x715845;
        else hex = 0x564336;
      }
      return jitterColor(hex, r, 0.055, 0.015);
    }, { roughness: 0.94, metalness: 0.01 }, 200 + index * 31);
    group.add(rockMesh);

    // ---- 2. Thick Overhanging Top Cap Slab (Biome-specific bevel & scallop!) ----
    const capOverhang = hasThickCap ? 1.055 : 1.032;
    const capTopOuter = rimAngles.map((ang) => {
      const r = getRimRadius(ang) * capOverhang;
      const lx = Math.cos(ang) * r;
      const lz = Math.sin(ang) * r;
      return new THREE.Vector3(lx, getTopY(lx, lz) - 0.008, lz);
    });
    const capMidLip = rimAngles.map((ang, i) => {
      const r = getRimRadius(ang) * (capOverhang + (hasThickCap ? 0.032 : 0.015));
      const drop = hasThickCap ? 0.072 + (i % 2) * 0.022 : 0.055 + (i % 2) * 0.014;
      const lx = Math.cos(ang) * r;
      const lz = Math.sin(ang) * r;
      return new THREE.Vector3(lx, getTopY(lx, lz) - drop, lz);
    });
    const capBotEdge = rimAngles.map((ang, i) => {
      const r = getRimRadius(ang) * (hasThickCap ? 1.005 : 0.995);
      const scallop = hasThickCap ? 0.125 + Math.abs(Math.sin(i * 1.9 + p1)) * 0.095 : 0.105 + Math.abs(Math.cos(i * 2.1 + p2)) * 0.045;
      const lx = Math.cos(ang) * r;
      const lz = Math.sin(ang) * r;
      return new THREE.Vector3(lx, getTopY(lx, lz) - scallop, lz);
    });

    const capTris = [];
    for (let i = 0; i < segments; i += 1) {
      const next = (i + 1) % segments;
      capTris.push([capTopOuter[i], capTopOuter[next], capMidLip[i]]);
      capTris.push([capTopOuter[next], capMidLip[next], capMidLip[i]]);
      capTris.push([capMidLip[i], capMidLip[next], capBotEdge[i]]);
      capTris.push([capMidLip[next], capBotEdge[next], capBotEdge[i]]);
      capTris.push([capBotEdge[i], capBotEdge[next], rockRings[0][i]]);
      capTris.push([capBotEdge[next], rockRings[0][next], rockRings[0][i]]);
    }

    const capMesh = makeTriangleMesh(capTris, (c, n, r) => {
      if (isWinter) {
        if (n.y < -0.25) return jitterColor(0x6d7d90, r, 0.04, 0.01); // shaded frost edge
        if (n.y > 0.35) return jitterColor(0xf0f4f8, r, 0.025, 0.005); // sunlit snow bevel
        return jitterColor(0xcad7e6, r, 0.035, 0.01); // thick snowy lip
      }
      if (isAutumn) {
        if (n.y < -0.25) return jitterColor(0x5a3c28, r, 0.04, 0.01);
        if (n.y > 0.35) return jitterColor(0xb8964c, r, 0.055, 0.02);
        return jitterColor(0x9a783d, r, 0.055, 0.02);
      }
      if (isSakura) {
        if (n.y < -0.25) return jitterColor(0x5e4d43, r, 0.04, 0.01);
        if (n.y > 0.35) return jitterColor(0x88a16b, r, 0.05, 0.02);
        return jitterColor(0x6e8655, r, 0.05, 0.02);
      }
      if (isSummer) {
        if (n.y < -0.25) return jitterColor(0x7c5e3f, r, 0.04, 0.01);
        if (n.y > 0.35) return jitterColor(0xdcc291, r, 0.045, 0.015);
        return jitterColor(0xc4a673, r, 0.045, 0.015);
      }
      if (!isArid) {
        if (n.y < -0.25) return jitterColor(0x5b4432, r, 0.04, 0.01);
        if (n.y > 0.35) return jitterColor(0x889e5d, r, 0.055, 0.02);
        return jitterColor(0x6d844c, r, 0.055, 0.02);
      }
      if (n.y < -0.25) return jitterColor(0x68503d, r, 0.04, 0.01);
      return jitterColor(n.y > 0.35 ? 0xb49573 : 0x917257, r, 0.055, 0.015);
    }, { roughness: isWinter ? 0.84 : 0.92 }, 300 + index * 47);
    group.add(capMesh);

    // ---- 3. Multi-Ring Undulating Top Terrain (Dirt-to-Grass OR Arid Sandstone) ----
    const innerRingA = rimAngles.map((ang) => {
      const r = getRimRadius(ang) * 0.66;
      const lx = Math.cos(ang) * r;
      const lz = Math.sin(ang) * r;
      return new THREE.Vector3(lx, getTopY(lx, lz), lz);
    });
    const innerRingB = rimAngles.map((ang) => {
      const r = getRimRadius(ang) * 0.31;
      const lx = Math.cos(ang) * r;
      const lz = Math.sin(ang) * r;
      return new THREE.Vector3(lx, getTopY(lx, lz), lz);
    });
    const centerPt = new THREE.Vector3(0, getTopY(0, 0), 0);

    const topTris = [];
    for (let i = 0; i < segments; i += 1) {
      const next = (i + 1) % segments;
      // Verified upward (+Y) CCW winding: [inner, outerNext, outer]
      topTris.push([innerRingA[i], capTopOuter[next], capTopOuter[i]]);
      topTris.push([innerRingA[i], innerRingA[next], capTopOuter[next]]);
      topTris.push([innerRingB[i], innerRingA[next], innerRingA[i]]);
      topTris.push([innerRingB[i], innerRingB[next], innerRingA[next]]);
      topTris.push([centerPt, innerRingB[next], innerRingB[i]]);
    }

    const topMesh = makeTriangleMesh(topTris, (c, n, r) => {
      const distNorm = Math.hypot(c.x, c.z) / baseRadius;
      const patch = Math.sin(c.x * 3.8 + p1) * 0.14 + Math.cos(c.z * 3.5 + p2) * 0.12;
      if (isWinter) {
        // Creamy snow top with subtle pale ice-blue hollow near edges
        if (distNorm + patch < 0.42) return jitterColor(r() > 0.4 ? 0xf5f8fb : 0xe6edf4, r, 0.02, 0.005);
        return jitterColor(r() > 0.5 ? 0xecf1f7 : 0xd9e3ee, r, 0.028, 0.008);
      }
      if (isAutumn) {
        if (distNorm + patch < 0.40) return jitterColor(r() > 0.5 ? 0xb58d68 : 0xa37c59, r, 0.045, 0.012);
        if (distNorm + patch < 0.55) return jitterColor(r() > 0.5 ? 0xb59553 : 0xa68949, r, 0.045, 0.018);
        return jitterColor(r() > 0.6 ? 0xc29e50 : r() > 0.25 ? 0xa98d46 : 0x8e793e, r, 0.05, 0.02);
      }
      if (isSakura) {
        // Calm warm gravel path center surrounded by soft sage-moss turf
        if (distNorm + patch < 0.40) return jitterColor(r() > 0.5 ? 0xcabfb2 : 0xb8aca0, r, 0.04, 0.008);
        return jitterColor(r() > 0.6 ? 0x95ad74 : r() > 0.3 ? 0x829b64 : 0x718957, r, 0.045, 0.018);
      }
      if (isSummer) {
        // Warm golden sand clearing blending into bright coastal grass patch
        if (distNorm + patch < 0.58) return jitterColor(r() > 0.5 ? 0xe5cca0 : 0xd8bc8c, r, 0.04, 0.012);
        return jitterColor(r() > 0.5 ? 0x89ab5a : 0x77994c, r, 0.05, 0.02);
      }
      if (!isArid) {
        if (distNorm + patch < 0.42) return jitterColor(r() > 0.45 ? 0xbda181 : 0xad9070, r, 0.045, 0.012);
        if (distNorm + patch < 0.56) return jitterColor(r() > 0.5 ? 0xa3a56f : 0x959d65, r, 0.045, 0.018);
        const grassHex = r() > 0.65 ? 0x96ac68 : r() > 0.3 ? 0x82995b : 0x70874e;
        return jitterColor(grassHex, r, 0.05, 0.02);
      }
      // Arid island: dusty ochre, dry clay, sand, and pale gravel patches
      if (distNorm + patch < 0.38) return jitterColor(r() > 0.5 ? 0xc4a98a : 0xb59879, r, 0.05, 0.012);
      const aridHex = r() > 0.6 ? 0xad8f70 : r() > 0.25 ? 0x9a7d61 : 0x876c53;
      return jitterColor(aridHex, r, 0.055, 0.015);
    }, { roughness: isWinter ? 0.85 : 0.94 }, 400 + index * 53);
    group.add(topMesh);

    // ---- 4. Floating Rock Crumbs / Debris (subtle life around every island!) ----
    const crumbTargets = [];
    const crumbCount = 3 + Math.floor(rand() * 2);
    const crumbPalette = isWinter
      ? { top: 0xe6edf4, mid: 0x8d9bab, low: 0x566272 }
      : isAutumn
        ? { top: 0xb58258, mid: 0x8d5f3e, low: 0x5b3b27 }
        : isSakura
          ? { top: 0xb6a49a, mid: 0x8c7b73, low: 0x5b4e48 }
          : isSummer
            ? { top: 0xcaa678, mid: 0xa1805a, low: 0x6a5338 }
            : !isArid
              ? { top: 0xb18c6b, mid: 0x896649, low: 0x5c4230 }
              : { top: 0xb79674, mid: 0x917357, low: 0x67503d };
    for (let k = 0; k < crumbCount; k += 1) {
      const ca = (k / crumbCount) * Math.PI * 2 + rand() * 0.9;
      const cd = getRimRadius(ca) * (1.16 + rand() * 0.16);
      const cy = -0.35 - rand() * 1.0;
      const crumbRadius = 0.065 + rand() * 0.068;
      const crumb = buildSculptedBoulder(crumbRadius, 0.95 + rand() * 0.35, 900 + index * 73 + k * 19, crumbPalette);
      crumb.position.set(Math.cos(ca) * cd, cy, Math.sin(ca) * cd);
      crumb.rotation.set(rand() * 2, rand() * 3, rand() * 2);
      group.add(crumb);
      crumbTargets.push({
        mesh: crumb,
        baseY: cy,
        baseRotX: crumb.rotation.x,
        baseRotY: crumb.rotation.y,
        phase: rand() * Math.PI * 2,
        amp: 0.045 + rand() * 0.045,
        speed: 0.9 + rand() * 0.5
      });
    }

    const swayTargets = [];
    const isClear = (lx, lz, pad = 0.26) => {
      // Keep the character's standing spot clear
      if (Math.hypot(lx, lz) < 0.28 + pad * 0.35) return false;
      const wx = spec.pos.x + lx * spec.scale;
      const wz = spec.pos.z + lz * spec.scale;
      for (let i = 0; i < clearZonesWorld.length; i += 1) {
        const z = clearZonesWorld[i];
        if (Math.hypot(wx - z.x, wz - z.z) < z.r + pad * spec.scale) return false;
      }
      return true;
    };

    const placeOnSurface = (obj, lx, lz, sink = 0.02, shadowR = 0) => {
      const y = getTopY(lx, lz) - sink;
      obj.position.set(lx, y, lz);
      group.add(obj);
      if (shadowR > 0) {
        addContactShadow(group, lx, getTopY(lx, lz), lz, shadowR, shadowR * 0.92, 0.45);
      }
    };

    const stonePalette = isWinter
      ? { top: 0xebf0f5, mid: 0x8894a3, low: 0x566170 }
      : isAutumn
        ? { top: 0x9f9688, mid: 0x7d7468, low: 0x595249 }
        : isSakura
          ? { top: 0xaba7a0, mid: 0x86827b, low: 0x625f59 }
          : isSummer
            ? { top: 0xc2b7a5, mid: 0x9e9382, low: 0x73695c }
            : !isArid
              ? { top: 0xa8a59c, mid: 0x89867f, low: 0x676560 }
              : { top: 0xb69c82, mid: 0x917963, low: 0x6a5747 };

    const tryPickSpot = (minRFactor, maxRFactor, pad, preferredAngle = null) => {
      for (let attempt = 0; attempt < 28; attempt += 1) {
        const ang = preferredAngle !== null && attempt < 12
          ? preferredAngle + (rand() - 0.5) * 1.15
          : rand() * Math.PI * 2;
        const rf = lerp(minRFactor, maxRFactor, rand());
        const r = getRimRadius(ang) * rf;
        const lx = Math.cos(ang) * r;
        const lz = Math.sin(ang) * r;
        if (isClear(lx, lz, pad)) return { lx, lz, ang };
      }
      return null;
    };

    const placedProps = [];
    const farEnough = (lx, lz, minDist) => (
      placedProps.every((p) => Math.hypot(p.lx - lx, p.lz - lz) >= minDist)
    );

    if (biome === 'spring') {
      // ---- Spring Lush Island: emerald trees, bushes, boulders, grass tufts, wildflowers ----
      const treeSpot = tryPickSpot(0.46, 0.68, 0.24, -Math.PI * 0.48);
      if (treeSpot) {
        const { tree, canopy } = buildLushTree(1200 + index * 97, 0.92 + rand() * 0.16, 0);
        placeOnSurface(tree, treeSpot.lx, treeSpot.lz, 0.025, 0.28);
        swayTargets.push({ mesh: canopy, phase: rand() * Math.PI * 2, amp: 0.032 });
        placedProps.push({ lx: treeSpot.lx, lz: treeSpot.lz, r: 0.34 });
        for (let g = 0; g < 3; g += 1) {
          const ga = rand() * Math.PI * 2;
          const gx = treeSpot.lx + Math.cos(ga) * (0.14 + rand() * 0.1);
          const gz = treeSpot.lz + Math.sin(ga) * (0.14 + rand() * 0.1);
          if (Math.hypot(gx, gz) < getRimRadius(Math.atan2(gz, gx)) * 0.94 && isClear(gx, gz, 0.06)) {
            placeOnSurface(buildGrassTuft(1700 + index * 41 + g * 13, 0.9 + rand() * 0.35), gx, gz, 0.008, 0);
          }
        }
      }
      const tree2Spot = tryPickSpot(0.48, 0.72, 0.2, -Math.PI * 0.85);
      if (tree2Spot && farEnough(tree2Spot.lx, tree2Spot.lz, 0.56)) {
        const { tree, canopy } = buildLushTree(1400 + index * 83, 0.74 + rand() * 0.16, 1);
        placeOnSurface(tree, tree2Spot.lx, tree2Spot.lz, 0.025, 0.22);
        swayTargets.push({ mesh: canopy, phase: rand() * Math.PI * 2, amp: 0.04 });
        placedProps.push({ lx: tree2Spot.lx, lz: tree2Spot.lz, r: 0.28 });
      }
      for (let b = 0; b < 3; b += 1) {
        const spot = tryPickSpot(0.50, 0.78, 0.16);
        if (!spot || !farEnough(spot.lx, spot.lz, 0.34)) continue;
        const br = 0.11 + rand() * 0.095;
        const boulder = buildSculptedBoulder(br, 0.78 + rand() * 0.28, 2100 + index * 61 + b * 23, stonePalette);
        boulder.rotation.set((rand() - 0.5) * 0.2, rand() * Math.PI * 2, (rand() - 0.5) * 0.2);
        placeOnSurface(boulder, spot.lx, spot.lz, br * 0.22, br * 1.15);
        placedProps.push({ lx: spot.lx, lz: spot.lz, r: br + 0.12 });
      }
      for (let sh = 0; sh < 2; sh += 1) {
        const spot = tryPickSpot(0.55, 0.8, 0.12);
        if (!spot || !farEnough(spot.lx, spot.lz, 0.28)) continue;
        const bush = buildBush(2900 + index * 43 + sh * 19, 0.8 + rand() * 0.32);
        bush.rotation.y = rand() * Math.PI * 2;
        placeOnSurface(bush, spot.lx, spot.lz, 0.02, 0.16);
        swayTargets.push({ mesh: bush, phase: rand() * Math.PI * 2, amp: 0.028 });
        placedProps.push({ lx: spot.lx, lz: spot.lz, r: 0.2 });
      }
      for (let g = 0; g < 11; g += 1) {
        const spot = tryPickSpot(0.52, 0.91, 0.06);
        if (!spot) continue;
        const tuft = buildGrassTuft(3200 + index * 71 + g * 19, 0.72 + rand() * 0.45);
        tuft.rotation.y = rand() * Math.PI * 2;
        placeOnSurface(tuft, spot.lx, spot.lz, 0.008, 0);
        swayTargets.push({ mesh: tuft, phase: rand() * Math.PI * 2, amp: 0.085 });
      }
      for (let f = 0; f < 4; f += 1) {
        const spot = tryPickSpot(0.46, 0.84, 0.08);
        if (!spot) continue;
        placeOnSurface(buildFlowerCluster(3500 + f * 29, [0xfff6e0, 0xf4cf64], 0.9 + rand() * 0.25), spot.lx, spot.lz, 0.005, 0);
      }
    } else if (biome === 'autumn') {
      // ---- Autumn Island: burnt-orange/amber/gold trees, golden tufts, fallen leaves ----
      const autumnLeafA = { light: 0xef9f48, mid: 0xd06a30, dark: 0x8f3f22 };
      const autumnLeafB = { light: 0xf4ca58, mid: 0xd99235, dark: 0x995823 };
      const autumnGrass = [0x9e8238, 0xb59543, 0xc7a34d, 0x876c30];
      const treeSpot = tryPickSpot(0.46, 0.68, 0.24, -Math.PI * 0.48);
      if (treeSpot) {
        const { tree, canopy } = buildLushTree(1250 + index * 97, 0.95, 0, autumnLeafA, { light: 0x765038, dark: 0x523626 });
        placeOnSurface(tree, treeSpot.lx, treeSpot.lz, 0.025, 0.28);
        swayTargets.push({ mesh: canopy, phase: rand() * Math.PI * 2, amp: 0.036 });
        placedProps.push({ lx: treeSpot.lx, lz: treeSpot.lz, r: 0.34 });
      }
      const tree2Spot = tryPickSpot(0.48, 0.72, 0.2, -Math.PI * 0.88);
      if (tree2Spot && farEnough(tree2Spot.lx, tree2Spot.lz, 0.56)) {
        const { tree, canopy } = buildLushTree(1450 + index * 83, 0.76, 1, autumnLeafB, { light: 0x765038, dark: 0x523626 });
        placeOnSurface(tree, tree2Spot.lx, tree2Spot.lz, 0.025, 0.22);
        swayTargets.push({ mesh: canopy, phase: rand() * Math.PI * 2, amp: 0.042 });
        placedProps.push({ lx: tree2Spot.lx, lz: tree2Spot.lz, r: 0.28 });
      }
      for (let b = 0; b < 3; b += 1) {
        const spot = tryPickSpot(0.50, 0.78, 0.16);
        if (!spot || !farEnough(spot.lx, spot.lz, 0.32)) continue;
        const br = 0.10 + rand() * 0.09;
        const boulder = buildSculptedBoulder(br, 0.78, 2200 + b * 23, stonePalette);
        placeOnSurface(boulder, spot.lx, spot.lz, br * 0.22, br * 1.15);
        placedProps.push({ lx: spot.lx, lz: spot.lz, r: br + 0.12 });
      }
      for (let sh = 0; sh < 2; sh += 1) {
        const spot = tryPickSpot(0.55, 0.8, 0.12);
        if (!spot || !farEnough(spot.lx, spot.lz, 0.26)) continue;
        placeOnSurface(buildBush(2950 + sh * 19, 0.85, sh === 0 ? autumnLeafA : autumnLeafB), spot.lx, spot.lz, 0.02, 0.16);
        placedProps.push({ lx: spot.lx, lz: spot.lz, r: 0.2 });
      }
      for (let g = 0; g < 10; g += 1) {
        const spot = tryPickSpot(0.50, 0.90, 0.06);
        if (!spot) continue;
        const tuft = buildGrassTuft(3300 + g * 19, 0.72 + rand() * 0.4, autumnGrass);
        placeOnSurface(tuft, spot.lx, spot.lz, 0.008, 0);
        swayTargets.push({ mesh: tuft, phase: rand() * Math.PI * 2, amp: 0.095 });
      }
      group.add(buildScatteredPetals(3450, [0xe07434, 0xf2b544, 0xc4492d, 0xd88836], 18, getTopY, getRimRadius, isClear));
    } else if (biome === 'winter') {
      // ---- Winter Island: snow-dusted pines, frosted boulders, snowdrifts, ice crystals ----
      const pineSpot = tryPickSpot(0.46, 0.68, 0.24, -Math.PI * 0.46);
      if (pineSpot) {
        const { tree, canopy } = buildSnowPineTree(1600 + index * 31, 1.05);
        placeOnSurface(tree, pineSpot.lx, pineSpot.lz, 0.025, 0.26);
        swayTargets.push({ mesh: canopy, phase: rand() * Math.PI * 2, amp: 0.018 });
        placedProps.push({ lx: pineSpot.lx, lz: pineSpot.lz, r: 0.32 });
      }
      const pine2Spot = tryPickSpot(0.48, 0.74, 0.2, -Math.PI * 0.86);
      if (pine2Spot && farEnough(pine2Spot.lx, pine2Spot.lz, 0.50)) {
        const { tree, canopy } = buildSnowPineTree(1680 + index * 19, 0.78);
        placeOnSurface(tree, pine2Spot.lx, pine2Spot.lz, 0.025, 0.2);
        swayTargets.push({ mesh: canopy, phase: rand() * Math.PI * 2, amp: 0.022 });
        placedProps.push({ lx: pine2Spot.lx, lz: pine2Spot.lz, r: 0.26 });
      }
      // Ice crystal clusters
      for (let ic = 0; ic < 2; ic += 1) {
        const spot = tryPickSpot(0.48, 0.78, 0.14);
        if (!spot || !farEnough(spot.lx, spot.lz, 0.28)) continue;
        placeOnSurface(buildIceCrystal(2400 + ic * 37, 0.9 + rand() * 0.3), spot.lx, spot.lz, 0.012, 0.12);
        placedProps.push({ lx: spot.lx, lz: spot.lz, r: 0.18 });
      }
      // Frosted grey boulders & smooth snowdrift mounds
      for (let b = 0; b < 3; b += 1) {
        const spot = tryPickSpot(0.48, 0.8, 0.15);
        if (!spot || !farEnough(spot.lx, spot.lz, 0.28)) continue;
        const br = 0.11 + rand() * 0.08;
        placeOnSurface(buildSculptedBoulder(br, 0.72, 2500 + b * 23, stonePalette), spot.lx, spot.lz, br * 0.25, br * 1.1);
        placedProps.push({ lx: spot.lx, lz: spot.lz, r: br + 0.1 });
      }
      for (let d = 0; d < 3; d += 1) {
        const spot = tryPickSpot(0.46, 0.84, 0.1);
        if (!spot) continue;
        const drift = buildSculptedBoulder(0.13 + rand() * 0.05, 0.34, 2600 + d * 17, { top: 0xf4f8fb, mid: 0xdee8f2, low: 0xc2d0df });
        placeOnSurface(drift, spot.lx, spot.lz, 0.025, 0);
      }
    } else if (biome === 'sakura') {
      // ---- Sakura Island: blush-pink blossom trees, stone lantern, mossy rocks, fallen petals ----
      const sakuraLeafA = { light: 0xf8c8d6, mid: 0xe698b0, dark: 0xb96883 };
      const sakuraLeafB = { light: 0xfbe0e8, mid: 0xebb0c2, dark: 0xc47b94 };
      const sakuraBark = { light: 0x5c463d, dark: 0x3e2f29 };
      const treeSpot = tryPickSpot(0.46, 0.68, 0.24, -Math.PI * 0.45);
      if (treeSpot) {
        const { tree, canopy } = buildLushTree(1300 + index * 97, 0.96, 0, sakuraLeafA, sakuraBark);
        placeOnSurface(tree, treeSpot.lx, treeSpot.lz, 0.025, 0.28);
        swayTargets.push({ mesh: canopy, phase: rand() * Math.PI * 2, amp: 0.04 });
        placedProps.push({ lx: treeSpot.lx, lz: treeSpot.lz, r: 0.34 });
      }
      const tree2Spot = tryPickSpot(0.50, 0.74, 0.2, -Math.PI * 0.88);
      if (tree2Spot && farEnough(tree2Spot.lx, tree2Spot.lz, 0.52)) {
        const { tree, canopy } = buildLushTree(1520 + index * 61, 0.72, 1, sakuraLeafB, sakuraBark);
        placeOnSurface(tree, tree2Spot.lx, tree2Spot.lz, 0.025, 0.22);
        swayTargets.push({ mesh: canopy, phase: rand() * Math.PI * 2, amp: 0.045 });
        placedProps.push({ lx: tree2Spot.lx, lz: tree2Spot.lz, r: 0.26 });
      }
      // Miniature glowing stone lantern (tōrō)
      const lanternSpot = tryPickSpot(0.44, 0.72, 0.16, Math.PI * 0.25);
      if (lanternSpot && farEnough(lanternSpot.lx, lanternSpot.lz, 0.26)) {
        placeOnSurface(buildStoneLantern(0.95), lanternSpot.lx, lanternSpot.lz, 0.015, 0.14);
        placedProps.push({ lx: lanternSpot.lx, lz: lanternSpot.lz, r: 0.18 });
      }
      for (let b = 0; b < 3; b += 1) {
        const spot = tryPickSpot(0.50, 0.8, 0.15);
        if (!spot || !farEnough(spot.lx, spot.lz, 0.28)) continue;
        const br = 0.095 + rand() * 0.08;
        placeOnSurface(buildSculptedBoulder(br, 0.74, 2700 + b * 23, stonePalette), spot.lx, spot.lz, br * 0.22, br * 1.1);
        placedProps.push({ lx: spot.lx, lz: spot.lz, r: br + 0.1 });
      }
      for (let g = 0; g < 9; g += 1) {
        const spot = tryPickSpot(0.52, 0.90, 0.06);
        if (!spot) continue;
        const tuft = buildGrassTuft(3400 + g * 19, 0.7 + rand() * 0.35, [0x6f8b52, 0x84a062, 0x97b374, 0x5d7746]);
        placeOnSurface(tuft, spot.lx, spot.lz, 0.008, 0);
        swayTargets.push({ mesh: tuft, phase: rand() * Math.PI * 2, amp: 0.075 });
      }
      group.add(buildScatteredPetals(3650, [0xf8c6d5, 0xfce0e8, 0xe89ab3], 22, getTopY, getRimRadius, isClear));
    } else if (biome === 'summer') {
      // ---- Summer / Oasis Island: warm sand, mini turquoise pond, bright green tree & flowers ----
      const summerLeaf = { light: 0x79b858, mid: 0x4f9144, dark: 0x356934 };
      const treeSpot = tryPickSpot(0.46, 0.68, 0.24, -Math.PI * 0.48);
      if (treeSpot) {
        const { tree, canopy } = buildLushTree(1380 + index * 97, 0.96, 0, summerLeaf, { light: 0x9b7752, dark: 0x735436 });
        placeOnSurface(tree, treeSpot.lx, treeSpot.lz, 0.025, 0.28);
        swayTargets.push({ mesh: canopy, phase: rand() * Math.PI * 2, amp: 0.038 });
        placedProps.push({ lx: treeSpot.lx, lz: treeSpot.lz, r: 0.34 });
      }
      // Mini turquoise oasis pond on one flank
      const pondSpot = tryPickSpot(0.48, 0.66, 0.28, -Math.PI * 0.88);
      if (pondSpot && farEnough(pondSpot.lx, pondSpot.lz, 0.42)) {
        const pondGeo = new THREE.CircleGeometry(0.24, 10);
        pondGeo.rotateX(-Math.PI / 2);
        const pondMat = new THREE.MeshStandardMaterial({
          color: linearColor(0x4db5b8),
          roughness: 0.22,
          metalness: 0.08,
          transparent: true,
          opacity: 0.88
        });
        const pond = new THREE.Mesh(pondGeo, pondMat);
        pond.scale.set(1.15, 1, 0.88);
        placeOnSurface(pond, pondSpot.lx, pondSpot.lz, -0.008, 0);
        // Subtle animated water shimmer ripple rings
        for (let rr = 0; rr < 2; rr += 1) {
          const ringGeo = new THREE.RingGeometry(0.055, 0.072, 16);
          ringGeo.rotateX(-Math.PI / 2);
          const ringMat = new THREE.MeshBasicMaterial({
            color: linearColor(0xe6fafa),
            transparent: true,
            opacity: 0.48,
            depthWrite: false
          });
          const ring = new THREE.Mesh(ringGeo, ringMat);
          ring.position.set(pondSpot.lx + (rr === 0 ? -0.04 : 0.05), getTopY(pondSpot.lx, pondSpot.lz) + 0.014, pondSpot.lz + (rr === 0 ? 0.02 : -0.03));
          group.add(ring);
          swayTargets.push({ mesh: ring, ripple: true, phase: rr * Math.PI });
        }
        placedProps.push({ lx: pondSpot.lx, lz: pondSpot.lz, r: 0.28 });
        // Smooth pebbles around pond rim
        for (let rp = 0; rp < 5; rp += 1) {
          const ra = (rp / 5) * Math.PI * 2 + 0.2;
          const px = pondSpot.lx + Math.cos(ra) * 0.25;
          const pz = pondSpot.lz + Math.sin(ra) * 0.20;
          if (Math.hypot(px, pz) < getRimRadius(Math.atan2(pz, px)) * 0.94 && isClear(px, pz, 0.04)) {
            placeOnSurface(buildSculptedBoulder(0.048 + rand() * 0.025, 0.55, 2800 + rp * 13, stonePalette), px, pz, 0.014, 0);
          }
        }
      }
      for (let g = 0; g < 8; g += 1) {
        const spot = tryPickSpot(0.56, 0.90, 0.06);
        if (!spot || !farEnough(spot.lx, spot.lz, 0.14)) continue;
        placeOnSurface(buildGrassTuft(3750 + g * 17, 0.72 + rand() * 0.35, [0x619947, 0x7cb357, 0x93c469, 0x4c7c39]), spot.lx, spot.lz, 0.008, 0);
      }
      for (let f = 0; f < 4; f += 1) {
        const spot = tryPickSpot(0.48, 0.82, 0.08);
        if (!spot || !farEnough(spot.lx, spot.lz, 0.16)) continue;
        placeOnSurface(buildFlowerCluster(3850 + f * 31, [0xf27d52, 0xf7cf52, 0xfff5de], 0.92), spot.lx, spot.lz, 0.005, 0);
      }
    } else {
      // ---- Arid Island Props: ONLY dry earth, layered rock outcrops, boulders, pebbles ----
      // Hero dry sandstone rock outcrop on rear side
      const outcropSpot = tryPickSpot(0.45, 0.68, 0.22, -Math.PI * 0.5);
      if (outcropSpot) {
        const outcrop = buildAridOutcrop(4100 + index * 89, 0.9 + rand() * 0.22);
        outcrop.rotation.y = rand() * Math.PI * 2;
        placeOnSurface(outcrop, outcropSpot.lx, outcropSpot.lz, 0.03, 0.32);
        placedProps.push({ lx: outcropSpot.lx, lz: outcropSpot.lz, r: 0.36 });
      }

      // Medium sandstone & slate boulders scattered around
      for (let b = 0; b < 5; b += 1) {
        const spot = tryPickSpot(0.44, 0.82, 0.14);
        if (!spot || !farEnough(spot.lx, spot.lz, 0.26)) continue;
        const br = 0.095 + rand() * 0.10;
        const pal = b % 2 === 0
          ? stonePalette
          : { top: 0x9e958a, mid: 0x80776e, low: 0x5d564f };
        const boulder = buildSculptedBoulder(br, 0.62 + rand() * 0.48, 4500 + index * 67 + b * 23, pal);
        boulder.rotation.set((rand() - 0.5) * 0.3, rand() * Math.PI * 2, (rand() - 0.5) * 0.3);
        placeOnSurface(boulder, spot.lx, spot.lz, br * 0.25, br * 1.18);
        placedProps.push({ lx: spot.lx, lz: spot.lz, r: br + 0.1 });
      }

      // Small dry gravel / scree stone clusters
      for (let p = 0; p < 9; p += 1) {
        const spot = tryPickSpot(0.38, 0.89, 0.05);
        if (!spot) continue;
        const pr = 0.038 + rand() * 0.042;
        const pebble = buildSculptedBoulder(pr, 0.52 + rand() * 0.35, 4900 + index * 59 + p * 17, stonePalette);
        pebble.rotation.set(rand() * 0.6, rand() * Math.PI * 2, rand() * 0.6);
        placeOnSurface(pebble, spot.lx, spot.lz, pr * 0.26, 0);
      }

      // Flat dry stone stepping slabs in the arid dust path
      for (let s = 0; s < 2; s += 1) {
        const sx = (rand() - 0.5) * 0.32;
        const sz = (rand() - 0.5) * 0.28;
        const slab = buildSculptedBoulder(0.11 + rand() * 0.04, 0.22, 5200 + index * 31 + s * 13, {
          top: 0xb0a395, mid: 0x8f8276, low: 0x6c6259
        });
        slab.rotation.y = rand() * Math.PI * 2;
        placeOnSurface(slab, sx, sz, 0.025, 0);
      }
    }

    world.add(group);

    // ---- Per-island realistic ambient weather & wind particles ----
    const weather = { particles: [], windStreaks: [] };
    const weatherGroup = new THREE.Group();
    group.add(weatherGroup);

    const makeSoftDiscTexture = (rgbaInner, rgbaMid) => {
      const c = document.createElement('canvas');
      c.width = 64;
      c.height = 64;
      const ctx = c.getContext('2d');
      const g = ctx.createRadialGradient(32, 32, 2, 32, 32, 30);
      g.addColorStop(0, rgbaInner);
      g.addColorStop(0.55, rgbaMid);
      g.addColorStop(1, 'rgba(255,255,255,0)');
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, 64, 64);
      return new THREE.CanvasTexture(c);
    };

    const addWindStreak = (colorHex, maxOpacity, speedMin, speedMax, yMin, yMax) => {
      const len = 0.52 + rand() * 0.42;
      const curvePts = [
        new THREE.Vector3(-len * 0.5, 0, 0),
        new THREE.Vector3(-len * 0.16, 0.055 * (rand() > 0.5 ? 1 : -1), 0.04),
        new THREE.Vector3(len * 0.18, -0.035 * (rand() > 0.5 ? 1 : -1), -0.03),
        new THREE.Vector3(len * 0.5, 0.015, 0)
      ];
      const curve = new THREE.CatmullRomCurve3(curvePts);
      const geo = new THREE.TubeGeometry(curve, 10, 0.0085, 4, false);
      const mat = new THREE.MeshBasicMaterial({
        color: linearColor(colorHex),
        transparent: true,
        opacity: 0,
        depthWrite: false
      });
      const mesh = new THREE.Mesh(geo, mat);
      const startY = lerp(yMin, yMax, rand());
      mesh.position.set(lerp(-1.4, 1.4, rand()), startY, lerp(-0.6, 0.85, rand()));
      weatherGroup.add(mesh);
      weather.windStreaks.push({
        mesh,
        mat,
        maxOpacity,
        speed: lerp(speedMin, speedMax, rand()),
        baseY: startY,
        phase: rand() * Math.PI * 2,
        ampY: 0.04 + rand() * 0.04,
        span: 1.55
      });
    };

    if (biome === 'winter') {
      // Crisp falling snowflakes around & directly over the character
      const snowTex = makeSoftDiscTexture('rgba(255,255,255,0.98)', 'rgba(226,238,250,0.68)');
      const flakeCount = 46;
      for (let i = 0; i < flakeCount; i += 1) {
        const s = 0.045 + rand() * 0.055;
        const mat = new THREE.SpriteMaterial({
          map: snowTex,
          transparent: true,
          opacity: 0.65 + rand() * 0.3,
          depthWrite: false
        });
        const sp = new THREE.Sprite(mat);
        sp.scale.set(s, s, 1);
        const startX = (rand() - 0.5) * 2.5;
        const startY = 0.1 + rand() * 2.15;
        const startZ = (rand() - 0.5) * 2.1;
        sp.position.set(startX, startY, startZ);
        weatherGroup.add(sp);
        weather.particles.push({
          mesh: sp,
          kind: 'snow',
          baseX: startX,
          yMin: 0.08,
          yMax: 2.35,
          fallSpeed: 0.34 + rand() * 0.32,
          driftX: 0.08 + rand() * 0.14,
          swayAmp: 0.08 + rand() * 0.12,
          swayFreq: 1.1 + rand() * 1.2,
          phase: rand() * Math.PI * 2
        });
      }
      for (let w = 0; w < 3; w += 1) {
        addWindStreak(0xeaf2fa, 0.24, 0.65, 1.05, 0.45, 1.45);
      }
    } else if (biome === 'spring') {
      // Gentle lush breeze ribbons + floating pollen / tiny fresh leaf specks
      const leafColors = [0x8eb864, 0xa8cf72, 0xeef5d8, 0x76a251];
      const leafGeo = new THREE.PlaneGeometry(0.052, 0.032);
      for (let i = 0; i < 18; i += 1) {
        const mat = new THREE.MeshBasicMaterial({
          color: linearColor(leafColors[i % leafColors.length]),
          side: THREE.DoubleSide,
          transparent: true,
          opacity: 0.85,
          depthWrite: false
        });
        const m = new THREE.Mesh(leafGeo, mat);
        m.position.set((rand() - 0.5) * 2.4, 0.25 + rand() * 1.6, (rand() - 0.5) * 1.9);
        weatherGroup.add(m);
        weather.particles.push({
          mesh: m,
          kind: 'breeze',
          yMin: 0.15,
          yMax: 1.9,
          driftX: 0.52 + rand() * 0.46,
          fallSpeed: 0.04 + rand() * 0.09,
          swayAmp: 0.12 + rand() * 0.1,
          swayFreq: 1.6 + rand() * 1.3,
          spinSpeed: 1.8 + rand() * 2.6,
          phase: rand() * Math.PI * 2,
          xSpan: 1.45
        });
      }
      for (let w = 0; w < 5; w += 1) {
        addWindStreak(0xdce8cc, 0.34, 0.92, 1.55, 0.36, 1.42);
      }
    } else if (biome === 'autumn') {
      // Tumbling orange/amber/red autumn leaves + brisk gust streaks
      const leafColors = [0xe47434, 0xf2b544, 0xc74b2c, 0xd88c38];
      const leafGeo = new THREE.PlaneGeometry(0.064, 0.042);
      for (let i = 0; i < 24; i += 1) {
        const mat = new THREE.MeshBasicMaterial({
          color: linearColor(leafColors[i % leafColors.length]),
          side: THREE.DoubleSide,
          transparent: true,
          opacity: 0.92,
          depthWrite: false
        });
        const m = new THREE.Mesh(leafGeo, mat);
        m.position.set((rand() - 0.5) * 2.5, 0.16 + rand() * 2.0, (rand() - 0.5) * 2.0);
        weatherGroup.add(m);
        weather.particles.push({
          mesh: m,
          kind: 'leaf',
          yMin: 0.12,
          yMax: 2.15,
          fallSpeed: 0.28 + rand() * 0.24,
          driftX: 0.32 + rand() * 0.34,
          swayAmp: 0.18 + rand() * 0.14,
          swayFreq: 1.5 + rand() * 1.2,
          spinSpeed: 2.2 + rand() * 3.0,
          phase: rand() * Math.PI * 2,
          xSpan: 1.4
        });
      }
      for (let w = 0; w < 4; w += 1) {
        addWindStreak(0xf0d2a8, 0.32, 0.95, 1.5, 0.35, 1.4);
      }
    } else if (biome === 'sakura') {
      // Drifting blush-pink sakura petals
      const petalColors = [0xf8c6d5, 0xfce0e8, 0xe89ab3, 0xf5b3c6];
      const petalGeo = new THREE.CircleGeometry(0.028, 5);
      for (let i = 0; i < 28; i += 1) {
        const mat = new THREE.MeshBasicMaterial({
          color: linearColor(petalColors[i % petalColors.length]),
          side: THREE.DoubleSide,
          transparent: true,
          opacity: 0.9,
          depthWrite: false
        });
        const m = new THREE.Mesh(petalGeo, mat);
        m.scale.set(1.25, 0.85, 1);
        m.position.set((rand() - 0.5) * 2.5, 0.14 + rand() * 2.1, (rand() - 0.5) * 2.0);
        weatherGroup.add(m);
        weather.particles.push({
          mesh: m,
          kind: 'leaf',
          yMin: 0.1,
          yMax: 2.2,
          fallSpeed: 0.22 + rand() * 0.19,
          driftX: 0.28 + rand() * 0.26,
          swayAmp: 0.2 + rand() * 0.14,
          swayFreq: 1.4 + rand() * 1.0,
          spinSpeed: 2.0 + rand() * 2.6,
          phase: rand() * Math.PI * 2,
          xSpan: 1.4
        });
      }
      for (let w = 0; w < 3; w += 1) {
        addWindStreak(0xf9dce6, 0.28, 0.72, 1.18, 0.38, 1.38);
      }
    } else if (biome === 'arid') {
      // Warm drifting sandstone dust motes & dry desert wind wisps
      const dustTex = makeSoftDiscTexture('rgba(222,190,148,0.72)', 'rgba(196,158,118,0.34)');
      for (let i = 0; i < 20; i += 1) {
        const s = 0.055 + rand() * 0.065;
        const mat = new THREE.SpriteMaterial({
          map: dustTex,
          transparent: true,
          opacity: 0.32 + rand() * 0.26,
          depthWrite: false
        });
        const sp = new THREE.Sprite(mat);
        sp.scale.set(s * 1.3, s, 1);
        sp.position.set((rand() - 0.5) * 2.5, 0.18 + rand() * 1.35, (rand() - 0.5) * 2.0);
        weatherGroup.add(sp);
        weather.particles.push({
          mesh: sp,
          kind: 'breeze',
          yMin: 0.15,
          yMax: 1.55,
          driftX: 0.44 + rand() * 0.38,
          fallSpeed: -0.02 + rand() * 0.05,
          swayAmp: 0.08 + rand() * 0.08,
          swayFreq: 1.2 + rand() * 1.0,
          spinSpeed: 0,
          phase: rand() * Math.PI * 2,
          xSpan: 1.45
        });
      }
      for (let w = 0; w < 3; w += 1) {
        addWindStreak(0xdfbe96, 0.28, 0.85, 1.35, 0.28, 1.1);
      }
    } else if (biome === 'summer') {
      // Warm sunlit golden motes drifting lazily over sand & turquoise oasis
      const moteTex = makeSoftDiscTexture('rgba(255,244,196,0.95)', 'rgba(247,208,112,0.42)');
      for (let i = 0; i < 16; i += 1) {
        const s = 0.045 + rand() * 0.042;
        const mat = new THREE.SpriteMaterial({
          map: moteTex,
          transparent: true,
          opacity: 0.5 + rand() * 0.3,
          depthWrite: false
        });
        const sp = new THREE.Sprite(mat);
        sp.scale.set(s, s, 1);
        sp.position.set((rand() - 0.5) * 2.2, 0.22 + rand() * 1.45, (rand() - 0.5) * 1.8);
        weatherGroup.add(sp);
        weather.particles.push({
          mesh: sp,
          kind: 'float',
          baseY: sp.position.y,
          baseX: sp.position.x,
          ampY: 0.12 + rand() * 0.12,
          ampX: 0.08 + rand() * 0.1,
          freq: 0.9 + rand() * 0.9,
          phase: rand() * Math.PI * 2
        });
      }
      for (let w = 0; w < 2; w += 1) {
        addWindStreak(0xfff1cc, 0.24, 0.55, 0.88, 0.38, 1.2);
      }
    }

    return {
      group,
      type: spec.type,
      scale: spec.scale,
      pos: new THREE.Vector3(spec.pos.x, spec.pos.y, spec.pos.z),
      capOverhang,
      getRimRadius,
      getTopY,
      getWorldTopY: (wx, wz) => {
        const lx = (wx - spec.pos.x) / spec.scale;
        const lz = (wz - spec.pos.z) / spec.scale;
        return spec.pos.y + getTopY(lx, lz) * spec.scale;
      },
      getWorldOuterRimRadius: (angle) => getRimRadius(angle) * capOverhang * spec.scale,
      swayTargets,
      crumbTargets,
      weather
    };
  }

  // ---------------------------------------------------------------------------
  // Island Layout: gentle cascading 3D staircase (upper island slightly behind
  // lower island in Z) so EVERY ladder is 3/4 front-facing with 100% horizontal
  // wooden rungs, steep ~72° lean, and zero clipping!
  // ---------------------------------------------------------------------------
  const islandSpecs = [
    { id: 'home',       type: 'spring', scale: 1.05, pos: { x:  0.68, y:  6.60, z:  0.00 } },
    { id: 'about',      type: 'arid',   scale: 0.98, pos: { x: -0.82, y:  3.95, z:  1.96 } },
    { id: 'what-i-do',  type: 'autumn', scale: 1.02, pos: { x:  0.74, y:  1.30, z:  3.92 } },
    { id: 'projects',   type: 'winter', scale: 1.03, pos: { x: -0.78, y: -1.35, z:  5.88 } },
    { id: 'background', type: 'sakura', scale: 0.97, pos: { x:  0.72, y: -4.00, z:  7.84 } },
    { id: 'contact',    type: 'summer', scale: 1.00, pos: { x: -0.76, y: -6.65, z:  9.80 } }
  ];

  // Pre-compute approximate rim clearance zones so no trees/boulders spawn where ladders land
  const preClearZones = islandSpecs.map(() => []);
  for (let i = 0; i < islandSpecs.length - 1; i += 1) {
    const up = islandSpecs[i];
    const lo = islandSpecs[i + 1];
    const dx = up.pos.x - lo.pos.x;
    const dz = up.pos.z - lo.pos.z;
    const len = Math.hypot(dx, dz);
    const ux = dx / len;
    const uz = dz / len;
    // Clear lower island ladder landing zone (inside rim facing upper island)
    preClearZones[i + 1].push({
      x: lo.pos.x + ux * (0.64 * lo.scale),
      z: lo.pos.z + uz * (0.64 * lo.scale),
      r: 0.48 * lo.scale
    });
    // Clear upper island exit zone (inside rim facing lower island)
    preClearZones[i].push({
      x: up.pos.x - ux * (0.76 * up.scale),
      z: up.pos.z - uz * (0.76 * up.scale),
      r: 0.44 * up.scale
    });
    // Also clear path corridor midpoint
    preClearZones[i + 1].push({
      x: lo.pos.x + ux * (0.32 * lo.scale),
      z: lo.pos.z + uz * (0.32 * lo.scale),
      r: 0.28 * lo.scale
    });
    preClearZones[i].push({
      x: up.pos.x - ux * (0.38 * up.scale),
      z: up.pos.z - uz * (0.38 * up.scale),
      r: 0.26 * up.scale
    });
  }

  const islands = islandSpecs.map((spec, idx) => buildIsland(spec, idx, preClearZones[idx]));
  const pageSections = islandSpecs.map(({ id }) => document.getElementById(id)).filter(Boolean);

  // ---------------------------------------------------------------------------
  // Real Carpenter-Built Wooden Ladder Builder (zero island clipping!)
  // ---------------------------------------------------------------------------
  function buildLadderBetween(upperIsland, lowerIsland, ladderIndex) {
    const rand = mulberry32(7000 + ladderIndex * 313);
    const dx = upperIsland.pos.x - lowerIsland.pos.x;
    const dz = upperIsland.pos.z - lowerIsland.pos.z;
    const angleLowToHigh = Math.atan2(dz, dx);
    const angleHighToLow = Math.atan2(-dz, -dx);
    const uXZ = new THREE.Vector3(Math.cos(angleLowToHigh), 0, Math.sin(angleLowToHigh));

    // Exact outer rim radii from the actual procedural geometry formulas
    const lowRimR = lowerIsland.getWorldOuterRimRadius(angleLowToHigh);
    const highRimR = upperIsland.getWorldOuterRimRadius(angleHighToLow);

    const railWidth = 0.052;
    const railDepth = 0.088;
    const railSpan = 0.36; // center-to-center distance between left & right rails
    const halfSpan = railSpan / 2;

    // Bottom feet rest squarely ON TOP of the lower island surface inside the rim!
    const baseDist = lowRimR * 0.64;
    const baseX = lowerIsland.pos.x + uXZ.x * baseDist;
    const baseZ = lowerIsland.pos.z + uXZ.z * baseDist;
    const baseY = lowerIsland.getWorldTopY(baseX, baseZ) + 0.012;
    const basePoint = new THREE.Vector3(baseX, baseY, baseZ);

    // Top lean contact sits cleanly OUTSIDE the upper island outer lip so the back face
    // touches the beveled turf/rock edge WITHOUT ever passing through the island!
    const leanDist = highRimR + railDepth * 0.5 + 0.045;
    const leanX = upperIsland.pos.x - uXZ.x * leanDist;
    const leanZ = upperIsland.pos.z - uXZ.z * leanDist;
    const rimSampleX = upperIsland.pos.x - uXZ.x * (highRimR * 0.96);
    const rimSampleZ = upperIsland.pos.z - uXZ.z * (highRimR * 0.96);
    const upperTopY = upperIsland.getWorldTopY(rimSampleX, rimSampleZ);
    const leanY = upperTopY - 0.025;
    const leanPoint = new THREE.Vector3(leanX, leanY, leanZ);

    // Pure orthonormal ladder basis aligned to the exact slope:
    //   rightAxis is STRICTLY HORIZONTAL (y = 0) -> 100% level wooden rungs!
    //   Because upperIsland sits behind lowerIsland in Z, faceNormal naturally faces
    //   ~40° toward the camera (+Z), showing BOTH rails AND every rung in crisp 3/4 view!
    const rightAxis = new THREE.Vector3().crossVectors(new THREE.Vector3(0, 1, 0), uXZ).normalize();
    if (rightAxis.x < 0) rightAxis.negate();

    // Per-rail clearance safeguard against the upper island's actual outer rim silhouette
    const minRailClearance = railDepth * 0.5 + 0.025;
    for (let iter = 0; iter < 6; iter += 1) {
      let worstOverlap = 0;
      [-halfSpan, halfSpan].forEach((sideOffset) => {
        const rx = leanPoint.x + rightAxis.x * sideOffset;
        const rz = leanPoint.z + rightAxis.z * sideOffset;
        const dxU = rx - upperIsland.pos.x;
        const dzU = rz - upperIsland.pos.z;
        const distU = Math.hypot(dxU, dzU);
        const rimU = upperIsland.getWorldOuterRimRadius(Math.atan2(dzU, dxU)) + minRailClearance;
        if (distU < rimU) worstOverlap = Math.max(worstOverlap, rimU - distU);
      });
      if (worstOverlap <= 0.002) break;
      leanPoint.x -= uXZ.x * (worstOverlap + 0.01);
      leanPoint.z -= uXZ.z * (worstOverlap + 0.01);
    }

    const upAxis = new THREE.Vector3().subVectors(leanPoint, basePoint);
    const spanLength = upAxis.length();
    upAxis.normalize();
    const faceNormal = new THREE.Vector3().crossVectors(rightAxis, upAxis).normalize();
    if (faceNormal.z < 0) {
      faceNormal.negate();
      rightAxis.negate();
    }

    // Overhang rails slightly above the upper island lip like a real wooden ladder
    const topOverhang = 0.28;
    const totalRailLen = spanLength + topOverhang;

    const ladderGroup = new THREE.Group();
    const woodBase = { light: 0xa8794f, mid: 0x8a5f3b, dark: 0x624127 };
    const ironMat = new THREE.MeshStandardMaterial({
      color: linearColor(0x3a322c),
      roughness: 0.72,
      metalness: 0.42,
      flatShading: true
    });
    const ropeMat = new THREE.MeshStandardMaterial({
      color: linearColor(0xb89668),
      roughness: 0.94,
      flatShading: true
    });

    const basisMat = new THREE.Matrix4().makeBasis(rightAxis, upAxis, faceNormal);
    const ladderQuat = new THREE.Quaternion().setFromRotationMatrix(basisMat);

    // Build two rectangular planed wooden rails
    const railGeo = createFacetedGeometry(
      new THREE.BoxGeometry(railWidth, totalRailLen, railDepth, 1, 6, 1),
      (c, n, r) => {
        const hex = n.z > 0.3 || n.y > 0.3 ? woodBase.light : n.z < -0.3 ? woodBase.dark : woodBase.mid;
        return jitterColor(hex, r, 0.045, 0.012);
      },
      7100 + ladderIndex * 29
    );
    const railMat = new THREE.MeshStandardMaterial({
      vertexColors: true,
      flatShading: true,
      roughness: 0.88,
      metalness: 0.02
    });

    const railMidCenter = basePoint.clone().addScaledVector(upAxis, totalRailLen * 0.5);
    [-halfSpan, halfSpan].forEach((sideOffset) => {
      const rail = new THREE.Mesh(railGeo, railMat);
      rail.position.copy(railMidCenter).addScaledVector(rightAxis, sideOffset);
      rail.quaternion.copy(ladderQuat);
      rail.castShadow = true;
      rail.receiveShadow = true;
      ladderGroup.add(rail);

      // Top end bevel cap so the rail top looks finished
      const cap = new THREE.Mesh(
        new THREE.BoxGeometry(railWidth * 1.04, 0.026, railDepth * 1.04),
        new THREE.MeshStandardMaterial({ color: linearColor(woodBase.dark), roughness: 0.9, flatShading: true })
      );
      cap.position.copy(basePoint)
        .addScaledVector(upAxis, totalRailLen - 0.008)
        .addScaledVector(rightAxis, sideOffset);
      cap.quaternion.copy(ladderQuat);
      cap.castShadow = true;
      ladderGroup.add(cap);

      // Horizontal flat foot shoe seated flush on the lower island surface!
      const footCenter = basePoint.clone().addScaledVector(rightAxis, sideOffset);
      const footGeo = new THREE.BoxGeometry(railWidth * 1.38, 0.036, 0.145);
      const foot = new THREE.Mesh(footGeo, ironMat);
      foot.position.set(footCenter.x, lowerIsland.getWorldTopY(footCenter.x, footCenter.z) + 0.014, footCenter.z);
      // Orient flat horizontally aligned with ladder XZ yaw
      const yaw = Math.atan2(faceNormal.x, faceNormal.z);
      foot.rotation.y = yaw;
      foot.castShadow = true;
      foot.receiveShadow = true;
      ladderGroup.add(foot);

      // Contact shadow right underneath each ladder foot!
      addContactShadow(
        ladderGroup,
        foot.position.x,
        lowerIsland.getWorldTopY(foot.position.x, foot.position.z),
        foot.position.z,
        0.11,
        0.13,
        0.58
      );

      // Rope lashing wraps near the upper island contact edge so ladder looks anchored
      const ropeCenter = leanPoint.clone().addScaledVector(rightAxis, sideOffset);
      const rope = new THREE.Mesh(
        new THREE.BoxGeometry(railWidth * 1.32, 0.055, railDepth * 1.24),
        ropeMat
      );
      rope.position.copy(ropeCenter).addScaledVector(upAxis, -0.04);
      rope.quaternion.copy(ladderQuat);
      rope.castShadow = true;
      ladderGroup.add(rope);
    });

    // Subtle timber anchor chock resting flush on upper island rim lip behind the rails
    const chockX = upperIsland.pos.x - uXZ.x * (highRimR * 0.90);
    const chockZ = upperIsland.pos.z - uXZ.z * (highRimR * 0.90);
    const chockY = upperIsland.getWorldTopY(chockX, chockZ);
    const chockYaw = Math.atan2(faceNormal.x, faceNormal.z);
    const stepSlab = new THREE.Mesh(
      createFacetedGeometry(new THREE.BoxGeometry(railSpan + 0.14, 0.04, 0.22), (c, n, r) => (
        jitterColor(n.y > 0.3 ? woodBase.light : woodBase.mid, r, 0.04, 0.01)
      ), 7500 + ladderIndex * 19),
      railMat
    );
    stepSlab.position.set(chockX, chockY + 0.008, chockZ);
    stepSlab.rotation.y = chockYaw;
    stepSlab.castShadow = true;
    stepSlab.receiveShadow = true;
    ladderGroup.add(stepSlab);
    addContactShadow(ladderGroup, chockX, chockY, chockZ, 0.26, 0.16, 0.42);

    // Evenly spaced real wooden rungs mortised across the rails (with tiny tenon ends & nails!)
    const rungSpacing = 0.235;
    const usableStart = 0.16;
    const usableEnd = spanLength - 0.06;
    const rungCount = Math.max(8, Math.round((usableEnd - usableStart) / rungSpacing));
    const rungPositions = [];

    for (let rIdx = 0; rIdx <= rungCount; rIdx += 1) {
      const s = lerp(usableStart, usableEnd, rIdx / rungCount);
      const center = basePoint.clone().addScaledVector(upAxis, s);
      // Slight natural forward offset of rung centerline so rungs sit inside front half of rails
      rungPositions.push({ s, center: center.clone().addScaledVector(faceNormal, 0.008) });

      const rungGeo = createFacetedGeometry(
        new THREE.BoxGeometry(railSpan + railWidth * 1.18, 0.036, 0.046),
        (c, n, r) => {
          const hex = n.y > 0.35 ? 0xb48a62 : n.z > 0.3 ? 0x9b724d : 0x765336;
          return jitterColor(hex, r, 0.045, 0.012);
        },
        7700 + ladderIndex * 101 + rIdx * 7
      );
      const rung = new THREE.Mesh(rungGeo, railMat);
      rung.position.copy(center).addScaledVector(faceNormal, 0.008);
      rung.quaternion.copy(ladderQuat);
      // Subtle organic micro-twist so it feels hand-built, never sterile CGI
      rung.rotateZ((rand() - 0.5) * 0.016);
      rung.castShadow = true;
      rung.receiveShadow = true;
      ladderGroup.add(rung);

      // Tiny dark iron bolt/peg heads on the outside of both rails
      [-1, 1].forEach((sideSign) => {
        const peg = new THREE.Mesh(new THREE.BoxGeometry(0.014, 0.02, 0.02), ironMat);
        peg.position.copy(center)
          .addScaledVector(rightAxis, sideSign * (halfSpan + railWidth * 0.58))
          .addScaledVector(faceNormal, 0.008);
        peg.quaternion.copy(ladderQuat);
        ladderGroup.add(peg);
      });
    }

    // Small worn landing pad on the lower island where the character mounts the ladder
    const mountApproachDist = baseDist - 0.24;
    const mountWorld = new THREE.Vector3(
      lowerIsland.pos.x + uXZ.x * mountApproachDist,
      0,
      lowerIsland.pos.z + uXZ.z * mountApproachDist
    );
    mountWorld.y = lowerIsland.getWorldTopY(mountWorld.x, mountWorld.z);

    // Exact exit landing point on the upper island surface just past the top lip
    const exitWorld = new THREE.Vector3(
      upperIsland.pos.x - uXZ.x * (highRimR * 0.72),
      0,
      upperIsland.pos.z - uXZ.z * (highRimR * 0.72)
    );
    exitWorld.y = upperIsland.getWorldTopY(exitWorld.x, exitWorld.z);

    // Also add subtle foot-anchor bridge bar under the bottom rail ends so tilted rail bottoms never leave a gap!
    const footTieGeo = createFacetedGeometry(
      new THREE.BoxGeometry(railSpan + railWidth * 1.6, 0.032, 0.095),
      (c, n, r) => jitterColor(n.y > 0.3 ? woodBase.mid : woodBase.dark, r, 0.04, 0.01),
      7600 + ladderIndex * 23
    );
    const footTie = new THREE.Mesh(footTieGeo, railMat);
    const footTieY = lowerIsland.getWorldTopY(basePoint.x, basePoint.z) + 0.014;
    footTie.position.set(basePoint.x, footTieY, basePoint.z);
    footTie.rotation.y = Math.atan2(faceNormal.x, faceNormal.z);
    footTie.castShadow = true;
    footTie.receiveShadow = true;
    ladderGroup.add(footTie);

    world.add(ladderGroup);

    return {
      group: ladderGroup,
      upperIsland,
      lowerIsland,
      basePoint,
      leanPoint,
      mountWorld,
      exitWorld,
      upAxis,
      rightAxis,
      faceNormal,
      ladderQuat,
      uXZ,
      spanLength,
      rungPositions,
      rungSpacing: (usableEnd - usableStart) / rungCount,
      railSpan
    };
  }

  const ladders = [];
  for (let i = 0; i < islands.length - 1; i += 1) {
    ladders.push(buildLadderBetween(islands[i], islands[i + 1], i));
  }

  // Exact standing point near center of each island
  const standPoints = islands.map((isl) => new THREE.Vector3(
    isl.pos.x,
    isl.getWorldTopY(isl.pos.x, isl.pos.z),
    isl.pos.z
  ));

  // ---------------------------------------------------------------------------
  // Articulated Stylized Character Rig (with proper elbows, knees, ankles, face)
  // Local frame: +Y up, +Z forward (face & toes), +X character's LEFT side
  // ---------------------------------------------------------------------------
  const L_THIGH = 0.145;
  const L_SHIN = 0.145;
  const L_FOOT_SOLE = 0.036;
  const HIP_STAND_Y = 0.312;

  const L_UPPER_ARM = 0.142;
  const L_FOREARM = 0.135;

  function buildCharacter() {
    const root = new THREE.Group();

    const makeMat = (hex, roughness = 0.88) => new THREE.MeshStandardMaterial({
      color: linearColor(hex),
      roughness,
      metalness: 0.02,
      flatShading: true
    });

    const skinMat = makeMat(0xdca888, 0.86);
    const hairMat = makeMat(0x523929, 0.94);
    const shirtMat = makeMat(0xeee8dd, 0.92);
    const pantsMat = makeMat(0x586f7b, 0.92);
    const bootMat = makeMat(0x4a3628, 0.90);
    const soleMat = makeMat(0x2e231c, 0.95);
    const packMat = makeMat(0x5c754d, 0.92);
    const leatherMat = makeMat(0x88623f, 0.88);
    const eyeMat = makeMat(0x241d19, 0.45);
    const beltMat = makeMat(0x4a3628, 0.85);
    const buckleMat = new THREE.MeshStandardMaterial({ color: linearColor(0xc9a864), roughness: 0.42, metalness: 0.65, flatShading: true });

    const shadowDisc = addContactShadow(root, 0, 0.004, 0, 0.24, 0.22, 0.55);

    const hips = new THREE.Group();
    hips.position.set(0, HIP_STAND_Y, 0);
    root.add(hips);

    // Pelvis / Shorts block
    const pelvis = new THREE.Mesh(new THREE.CylinderGeometry(0.118, 0.112, 0.105, 8), pantsMat);
    pelvis.position.y = 0.015;
    pelvis.scale.set(1.06, 1, 0.86);
    hips.add(pelvis);

    const belt = new THREE.Mesh(new THREE.CylinderGeometry(0.123, 0.123, 0.032, 8), beltMat);
    belt.position.y = 0.056;
    belt.scale.set(1.06, 1, 0.88);
    hips.add(belt);

    const buckle = new THREE.Mesh(new THREE.BoxGeometry(0.042, 0.034, 0.022), buckleMat);
    buckle.position.set(0, 0.056, 0.106);
    hips.add(buckle);

    // Spine / Chest
    const spine = new THREE.Group();
    spine.position.set(0, 0.065, 0);
    hips.add(spine);

    const torso = new THREE.Mesh(new THREE.CylinderGeometry(0.128, 0.112, 0.23, 8), shirtMat);
    torso.position.y = 0.11;
    torso.scale.set(1.08, 1, 0.84);
    spine.add(torso);

    // Subtle collar detail
    const collar = new THREE.Mesh(new THREE.CylinderGeometry(0.072, 0.095, 0.04, 7), shirtMat);
    collar.position.y = 0.225;
    spine.add(collar);

    // Shoulder backpack straps
    [-0.072, 0.072].forEach((sx) => {
      const strap = new THREE.Mesh(new THREE.BoxGeometry(0.028, 0.21, 0.19), leatherMat);
      strap.position.set(sx, 0.13, 0.0);
      spine.add(strap);
    });

    // Stylized Explorer Backpack on the back (-Z)
    const backpack = new THREE.Group();
    backpack.position.set(0, 0.115, -0.142);
    const packBody = new THREE.Mesh(new THREE.BoxGeometry(0.185, 0.20, 0.105), packMat);
    backpack.add(packBody);
    const packFlap = new THREE.Mesh(new THREE.BoxGeometry(0.192, 0.058, 0.114), leatherMat);
    packFlap.position.set(0, 0.088, 0.002);
    backpack.add(packFlap);
    const bedroll = new THREE.Mesh(new THREE.CylinderGeometry(0.038, 0.038, 0.195, 7), makeMat(0xb99a74, 0.94));
    bedroll.rotation.z = Math.PI / 2;
    bedroll.position.set(0, 0.135, -0.008);
    backpack.add(bedroll);
    const packPocket = new THREE.Mesh(new THREE.BoxGeometry(0.13, 0.075, 0.03), leatherMat);
    packPocket.position.set(0, -0.035, -0.055);
    backpack.add(packPocket);
    spine.add(backpack);

    // Neck & Head
    const neck = new THREE.Mesh(new THREE.CylinderGeometry(0.046, 0.052, 0.065, 6), skinMat);
    neck.position.y = 0.245;
    spine.add(neck);

    // Flowing Explorer Scarf (makes breeze/gusts unmistakably visible on character!)
    const scarfMat = makeMat(0xc85d40, 0.88);
    const scarfCollar = new THREE.Mesh(new THREE.CylinderGeometry(0.088, 0.098, 0.048, 8), scarfMat);
    scarfCollar.position.set(0, 0.228, 0.0);
    scarfCollar.scale.set(1.06, 1, 0.96);
    spine.add(scarfCollar);

    // Multi-segment hinged scarf tail trailing from right-rear collar (+X/back-right so visible in 3/4 view!)
    const scarfSegments = [];
    const scarfAnchor = new THREE.Group();
    scarfAnchor.position.set(0.065, 0.222, -0.045);
    scarfAnchor.rotation.set(0.18, 0.25, 0.55);
    spine.add(scarfAnchor);
    let scarfParent = scarfAnchor;
    const segLen = 0.072;
    for (let s = 0; s < 4; s += 1) {
      const segGroup = new THREE.Group();
      if (s > 0) segGroup.position.set(segLen * 0.96, 0, 0);
      const segWidth = 0.052 - s * 0.004;
      const segGeo = new THREE.BoxGeometry(segLen, 0.016, segWidth);
      const segMesh = new THREE.Mesh(segGeo, scarfMat);
      segMesh.position.set(segLen * 0.5, 0, 0);
      segMesh.castShadow = true;
      segGroup.add(segMesh);
      scarfParent.add(segGroup);
      scarfSegments.push(segGroup);
      scarfParent = segGroup;
    }

    const head = new THREE.Group();
    head.position.set(0, 0.345, 0.01);
    spine.add(head);

    const cranium = new THREE.Mesh(new THREE.IcosahedronGeometry(0.125, 1), skinMat);
    cranium.scale.set(0.98, 1.04, 0.96);
    head.add(cranium);

    // Sculpted layered low-poly hair (cute miniature explorer hair like reference!)
    const hairCap = new THREE.Mesh(new THREE.IcosahedronGeometry(0.132, 1), hairMat);
    hairCap.scale.set(1.03, 0.72, 1.05);
    hairCap.position.set(0, 0.052, -0.018);
    head.add(hairCap);

    const hairBack = new THREE.Mesh(new THREE.BoxGeometry(0.21, 0.11, 0.11), hairMat);
    hairBack.position.set(0, 0.008, -0.075);
    hairBack.rotation.x = 0.16;
    head.add(hairBack);

    // Root-pivoted hair tufts / bangs (sway visibly from the scalp in wind!)
    const hairTufts = [];
    [
      { pos: [-0.048, 0.098, 0.068], rx: 1.05, rz: 0.25, r: 0.042, h: 0.11 },
      { pos: [ 0.015, 0.106, 0.078], rx: 1.02, rz: -0.18, r: 0.044, h: 0.12 },
      { pos: [ 0.068, 0.088, 0.064], rx: 0.98, rz: -0.42, r: 0.040, h: 0.105 },
      { pos: [-0.102, 0.065, 0.01],  rx: 0.15, rz: 0.85,  r: 0.036, h: 0.115 },
      { pos: [ 0.102, 0.065, 0.01],  rx: 0.15, rz: -0.85, r: 0.036, h: 0.115 },
      { pos: [ 0.00,  0.126, -0.02], rx: -0.55, rz: 0.12, r: 0.042, h: 0.12 }
    ].forEach((spec, idx) => {
      const pivot = new THREE.Group();
      pivot.position.set(spec.pos[0], spec.pos[1], spec.pos[2]);
      pivot.rotation.set(spec.rx, 0, spec.rz);
      const cone = new THREE.Mesh(new THREE.ConeGeometry(spec.r, spec.h, 5), hairMat);
      cone.position.y = spec.h * 0.45; // pivot from root!
      pivot.add(cone);
      head.add(pivot);
      hairTufts.push({ mesh: pivot, baseRX: spec.rx, baseRZ: spec.rz, phase: idx * 0.85 });
    });

    // Crisp visible snow accumulation caps seated CLEANLY ON TOP of hair, shoulders & bedroll!
    const snowMat = new THREE.MeshStandardMaterial({
      color: linearColor(0xffffff),
      emissive: linearColor(0xcbdcef),
      emissiveIntensity: 0.28,
      roughness: 0.78,
      metalness: 0.0,
      transparent: true,
      opacity: 0,
      flatShading: true
    });
    const headSnow = new THREE.Mesh(new THREE.IcosahedronGeometry(0.124, 1), snowMat);
    headSnow.scale.set(1.06, 0.44, 1.04);
    headSnow.position.set(0, 0.136, -0.016);
    head.add(headSnow);

    [-0.145, 0.145].forEach((sx) => {
      const shSnow = new THREE.Mesh(new THREE.SphereGeometry(0.056, 7, 5), snowMat);
      shSnow.scale.set(1.08, 0.46, 0.96);
      shSnow.position.set(sx, 0.236, 0.0);
      spine.add(shSnow);
    });

    // Snow cap perched cleanly on top of the rolled bedroll on the backpack
    const packSnow = new THREE.Mesh(new THREE.CylinderGeometry(0.036, 0.042, 0.19, 7), snowMat);
    packSnow.rotation.z = Math.PI / 2;
    packSnow.scale.set(0.65, 1, 1.05);
    packSnow.position.set(0, 0.172, -0.008);
    backpack.add(packSnow);

    // Subtle snow dusting on scarf collar too!
    const scarfSnow = new THREE.Mesh(new THREE.TorusGeometry(0.072, 0.016, 5, 10), snowMat);
    scarfSnow.rotation.x = Math.PI / 2;
    scarfSnow.position.set(0, 0.248, -0.005);
    spine.add(scarfSnow);

    // Visible cold breath puff sprite in front of character mouth (winter only)
    const breathCanvas = document.createElement('canvas');
    breathCanvas.width = 64;
    breathCanvas.height = 64;
    const bctx = breathCanvas.getContext('2d');
    const bg = bctx.createRadialGradient(32, 32, 2, 32, 32, 28);
    bg.addColorStop(0, 'rgba(255,255,255,0.92)');
    bg.addColorStop(0.45, 'rgba(225,240,255,0.55)');
    bg.addColorStop(1, 'rgba(255,255,255,0)');
    bctx.fillStyle = bg;
    bctx.fillRect(0, 0, 64, 64);
    const breathMat = new THREE.SpriteMaterial({
      map: new THREE.CanvasTexture(breathCanvas),
      transparent: true,
      opacity: 0,
      depthWrite: false
    });
    const breathSprite = new THREE.Sprite(breathMat);
    breathSprite.position.set(0, -0.03, 0.175);
    breathSprite.scale.set(0.11, 0.11, 1);
    head.add(breathSprite);

    // Tiny impact burst pool on character body when snow/leaf/dust hits!
    const impactPuffs = [];
    const puffTex = new THREE.CanvasTexture(breathCanvas);
    for (let ip = 0; ip < 6; ip += 1) {
      const pMat = new THREE.SpriteMaterial({
        map: puffTex,
        color: linearColor(0xffffff),
        transparent: true,
        opacity: 0,
        depthWrite: false
      });
      const pSp = new THREE.Sprite(pMat);
      pSp.visible = false;
      world.add(pSp);
      impactPuffs.push({ mesh: pSp, mat: pMat, life: 0, maxLife: 0.45, vel: new THREE.Vector3() });
    }

    // Ears
    [-0.12, 0.12].forEach((ex) => {
      const ear = new THREE.Mesh(new THREE.SphereGeometry(0.032, 6, 5), skinMat);
      ear.position.set(ex, -0.005, 0.0);
      head.add(ear);
    });

    // Nose & Friendly Eyes (readable when waving toward viewer!)
    const nose = new THREE.Mesh(new THREE.BoxGeometry(0.026, 0.026, 0.03), skinMat);
    nose.position.set(0, -0.008, 0.118);
    head.add(nose);

    [-0.044, 0.044].forEach((ex) => {
      const eye = new THREE.Mesh(new THREE.SphereGeometry(0.016, 6, 5), eyeMat);
      eye.position.set(ex, 0.014, 0.11);
      head.add(eye);
      const brow = new THREE.Mesh(new THREE.BoxGeometry(0.034, 0.01, 0.012), hairMat);
      brow.position.set(ex, 0.042, 0.108);
      brow.rotation.z = ex > 0 ? -0.1 : 0.1;
      head.add(brow);
    });

    // Helper to build articulated Arm (left = +1, right = -1)
    const buildArm = (sideSign) => {
      const shoulder = new THREE.Group();
      shoulder.position.set(sideSign * 0.145, 0.19, 0.0);
      spine.add(shoulder);

      const shoulderCap = new THREE.Mesh(new THREE.SphereGeometry(0.044, 6, 5), shirtMat);
      shoulder.add(shoulderCap);

      const upperArm = new THREE.Mesh(new THREE.CylinderGeometry(0.038, 0.034, L_UPPER_ARM, 6), shirtMat);
      upperArm.position.y = -L_UPPER_ARM * 0.5;
      shoulder.add(upperArm);

      // Rolled sleeve cuff
      const cuff = new THREE.Mesh(new THREE.CylinderGeometry(0.042, 0.042, 0.028, 6), shirtMat);
      cuff.position.y = -L_UPPER_ARM * 0.72;
      shoulder.add(cuff);

      const elbow = new THREE.Group();
      elbow.position.y = -L_UPPER_ARM;
      shoulder.add(elbow);

      const elbowBall = new THREE.Mesh(new THREE.SphereGeometry(0.034, 6, 5), skinMat);
      elbow.add(elbowBall);

      const forearm = new THREE.Mesh(new THREE.CylinderGeometry(0.032, 0.028, L_FOREARM, 6), skinMat);
      forearm.position.y = -L_FOREARM * 0.5;
      elbow.add(forearm);

      const wrist = new THREE.Group();
      wrist.position.y = -L_FOREARM;
      elbow.add(wrist);

      // Sculpted mitten hand with thumb
      const palm = new THREE.Mesh(new THREE.BoxGeometry(0.048, 0.052, 0.03), skinMat);
      palm.position.y = -0.022;
      wrist.add(palm);

      const thumb = new THREE.Mesh(new THREE.BoxGeometry(0.018, 0.03, 0.018), skinMat);
      thumb.position.set(-sideSign * 0.026, -0.014, 0.012);
      thumb.rotation.z = sideSign * 0.35;
      wrist.add(thumb);

      return { shoulder, elbow, wrist, sideSign };
    };

    // Helper to build articulated Leg (left = +1, right = -1)
    const buildLeg = (sideSign) => {
      const hip = new THREE.Group();
      hip.position.set(sideSign * 0.068, 0.0, 0.0);
      hips.add(hip);

      const hipBall = new THREE.Mesh(new THREE.SphereGeometry(0.048, 6, 5), pantsMat);
      hip.add(hipBall);

      const thigh = new THREE.Mesh(new THREE.CylinderGeometry(0.046, 0.04, L_THIGH, 7), pantsMat);
      thigh.position.y = -L_THIGH * 0.5;
      hip.add(thigh);

      const knee = new THREE.Group();
      knee.position.y = -L_THIGH;
      hip.add(knee);

      const kneeBall = new THREE.Mesh(new THREE.SphereGeometry(0.04, 6, 5), pantsMat);
      knee.add(kneeBall);

      const shin = new THREE.Mesh(new THREE.CylinderGeometry(0.039, 0.034, L_SHIN, 7), pantsMat);
      shin.position.y = -L_SHIN * 0.5;
      knee.add(shin);

      const ankle = new THREE.Group();
      ankle.position.y = -L_SHIN;
      knee.add(ankle);

      // Detailed low-poly lace-up boot with dark sole
      const bootUpper = new THREE.Mesh(new THREE.BoxGeometry(0.078, 0.056, 0.132), bootMat);
      bootUpper.position.set(0, -0.008, 0.028);
      ankle.add(bootUpper);

      const bootCuff = new THREE.Mesh(new THREE.CylinderGeometry(0.044, 0.046, 0.028, 6), leatherMat);
      bootCuff.position.set(0, 0.014, 0.0);
      ankle.add(bootCuff);

      const sole = new THREE.Mesh(new THREE.BoxGeometry(0.084, 0.018, 0.142), soleMat);
      sole.position.set(0, -L_FOOT_SOLE + 0.009, 0.03);
      ankle.add(sole);

      return { hip, knee, ankle, sideSign };
    };

    const leftArm = buildArm(1);   // +X
    const rightArm = buildArm(-1); // -X
    const leftLeg = buildLeg(1);   // +X
    const rightLeg = buildLeg(-1); // -X

    root.traverse((obj) => {
      if (obj.isMesh && obj !== shadowDisc) {
        obj.castShadow = true;
        obj.receiveShadow = true;
      }
    });

    root.scale.setScalar(0.94);
    world.add(root);

    return {
      root,
      shadowDisc,
      hips,
      spine,
      head,
      backpack,
      leftArm,
      rightArm,
      leftLeg,
      rightLeg,
      hairTufts,
      scarfAnchor,
      scarfSegments,
      snowMat,
      breathSprite,
      breathMat,
      impactPuffs
    };
  }

  const char = buildCharacter();

  // ---------------------------------------------------------------------------
  // True Analytical 2-Bone IK Solver (guarantees hands & feet lock onto rungs!)
  // ---------------------------------------------------------------------------
  const _ikToTarget = new THREE.Vector3();
  const _ikDir = new THREE.Vector3();
  const _ikPole = new THREE.Vector3();
  const _ikMid = new THREE.Vector3();
  const _ikParentQuat = new THREE.Quaternion();
  const _ikParentInv = new THREE.Quaternion();
  const _ikBoneDir = new THREE.Vector3();
  const _ikTargetQuat = new THREE.Quaternion();
  const _downVec = new THREE.Vector3(0, -1, 0);
  const _tmpStartW = new THREE.Vector3();

  function solveLimbWorldIK(upperJoint, midJoint, endJoint, targetWorld, L1, L2, poleDirWorld) {
    upperJoint.parent.updateWorldMatrix(true, false);
    upperJoint.getWorldPosition(_tmpStartW);

    _ikToTarget.subVectors(targetWorld, _tmpStartW);
    let dist = _ikToTarget.length();
    const minDist = Math.max(0.05, Math.abs(L1 - L2) + 0.012);
    const maxDist = (L1 + L2) * 0.985;
    dist = clamp(dist, minDist, maxDist);

    _ikDir.copy(_ikToTarget).normalize();
    _ikPole.copy(poleDirWorld).addScaledVector(_ikDir, -poleDirWorld.dot(_ikDir));
    if (_ikPole.lengthSq() < 1e-6) {
      _ikPole.set(0, 0, 1).addScaledVector(_ikDir, -_ikDir.z);
    }
    _ikPole.normalize();

    const cosA = clamp((L1 * L1 + dist * dist - L2 * L2) / (2 * L1 * dist), -1, 1);
    const along = L1 * cosA;
    const perp = L1 * Math.sqrt(Math.max(0, 1 - cosA * cosA));
    _ikMid.copy(_tmpStartW).addScaledVector(_ikDir, along).addScaledVector(_ikPole, perp);

    // Orient upper bone toward midJoint
    upperJoint.parent.getWorldQuaternion(_ikParentQuat);
    _ikParentInv.copy(_ikParentQuat).invert();
    _ikBoneDir.subVectors(_ikMid, _tmpStartW).normalize().applyQuaternion(_ikParentInv);
    upperJoint.quaternion.setFromUnitVectors(_downVec, _ikBoneDir);
    upperJoint.updateWorldMatrix(false, false);

    // Orient lower bone toward targetWorld
    upperJoint.getWorldQuaternion(_ikParentQuat);
    _ikParentInv.copy(_ikParentQuat).invert();
    _ikBoneDir.subVectors(targetWorld, _ikMid).normalize().applyQuaternion(_ikParentInv);
    midJoint.quaternion.setFromUnitVectors(_downVec, _ikBoneDir);
    midJoint.updateWorldMatrix(false, false);

    // Keep ankle / wrist clean
    if (endJoint) {
      _ikTargetQuat.identity();
      endJoint.quaternion.slerp(_ikTargetQuat, 0.35);
    }
  }

  // ---------------------------------------------------------------------------
  // Continuous Journey Path (Island Stand → Mount → Ladder Climb → Exit → Stand)
  // ---------------------------------------------------------------------------
  // Build a smooth segment table indexed continuously by page progress [0 .. islands.length - 1]
  // Note: page 0 is TOP island (highest Y), page 5 is BOTTOM island (lowest Y).
  // So increasing journeyPosition climbs DOWN from island i to island i+1.
  // Decreasing journeyPosition climbs UP from island i+1 to island i!
  const transitions = ladders.map((ladder, i) => {
    const startStand = standPoints[i];
    const endStand = standPoints[i + 1];
    // Relative weights matching natural physical duration of each phase
    const segments = [
      { kind: 'walkOut',  weight: 0.14 }, // upper island center -> exit lip
      { kind: 'dismount', weight: 0.11 }, // upper exit lip <-> top of ladder
      { kind: 'climb',    weight: 0.52 }, // true rung-by-rung climb!
      { kind: 'mount',    weight: 0.09 }, // bottom of ladder <-> lower approach
      { kind: 'walkIn',   weight: 0.14 }  // lower approach -> lower island center
    ];
    let acc = 0;
    segments.forEach((s) => { s.start = acc; acc += s.weight; s.end = acc; });
    return {
      index: i,
      ladder,
      startStand,
      endStand,
      segments
    };
  });

  // Helper: evaluate a limb position along the ladder's exact rungs during climbing!
  // climbU ∈ [0, 1] where 0 = bottom of ladder, 1 = top of ladder
  function getRungWorldPoint(ladder, rungFloat, sideX, normalOffset = 0) {
    const maxR = ladder.rungPositions.length - 1;
    const clampedR = clamp(rungFloat, 0, maxR);
    const i0 = Math.floor(clampedR);
    const i1 = Math.min(maxR, i0 + 1);
    const frac = clampedR - i0;
    const c = new THREE.Vector3().lerpVectors(
      ladder.rungPositions[i0].center,
      ladder.rungPositions[i1].center,
      frac
    );
    return c
      .addScaledVector(ladder.rightAxis, sideX)
      .addScaledVector(ladder.faceNormal, normalOffset);
  }

  // Evaluate natural 4-beat ladder climbing pose with 3 points of contact at all times!
  function applyClimbingPose(ladder, climbU, climbingUp, bodyScale = 1, blendFactor = 1) {
    const maxR = ladder.rungPositions.length - 1;
    // Foot baseline moves smoothly from rung 0.3 up to maxR - 2.2
    const minFootRung = 0.2;
    const maxFootRung = Math.max(2.6, maxR - 2.4);
    const continuousRung = lerp(minFootRung, maxFootRung, climbU);

    // 1 cycle advances exactly 2 rungs (each foot steps +2 rungs, each hand grabs +2 rungs!)
    const cycleIndex = Math.floor(continuousRung / 2);
    const phase = (continuousRung / 2) - cycleIndex; // [0, 1)
    const baseRung = cycleIndex * 2;

    // Staggered 4-phase stepping windows (always 3 limbs firmly planted on wooden rungs!)
    const swing = (pStart, pEnd) => smoothstep((phase - pStart) / (pEnd - pStart));
    const liftArc = (pStart, pEnd, amp) => {
      if (phase <= pStart || phase >= pEnd) return 0;
      const t = (phase - pStart) / (pEnd - pStart);
      return Math.sin(t * Math.PI) * amp;
    };

    const lfT = swing(0.00, 0.24);
    const rhT = swing(0.25, 0.49);
    const rfT = swing(0.50, 0.74);
    const lhT = swing(0.75, 0.99);

    // Exact rung targets (left/right X match shoulder/hip width comfortably!)
    const footX = 0.088;
    const handX = 0.145;

    const lfRung = clamp(baseRung + lfT * 2, 0, maxR);
    const rfRung = clamp(baseRung + 1 + rfT * 2, 0, maxR);
    const rhRung = clamp(baseRung + 2.5 + rhT * 2, 0, maxR);
    const lhRung = clamp(baseRung + 3.5 + lhT * 2, 0, maxR);

    const lfLift = liftArc(0.00, 0.24, 0.105);
    const rhLift = liftArc(0.25, 0.49, 0.095);
    const rfLift = liftArc(0.50, 0.74, 0.105);
    const lhLift = liftArc(0.75, 0.99, 0.095);

    const lfWorld = getRungWorldPoint(ladder, lfRung, -footX, 0.042 + lfLift);
    const rfWorld = getRungWorldPoint(ladder, rfRung,  footX, 0.042 + rfLift);
    const lhWorld = getRungWorldPoint(ladder, lhRung, -handX, 0.036 + lhLift);
    const rhWorld = getRungWorldPoint(ladder, rhRung,  handX, 0.036 + rhLift);

    // Note: Check left/right orientation relative to character facing the ladder!
    // Character faces INTO the ladder (-faceNormal). So character's LOCAL +X (LEFT) points along -ladder.rightAxis!
    const charLeftWorld = ladder.rightAxis.clone().negate();
    const charForwardWorld = ladder.faceNormal.clone().negate();

    // Average foot height defines pelvis center cleanly with gentle human weight shift!
    const avgFootRung = (lfRung + rfRung) * 0.5;
    const weightShift = ((rfRung - lfRung) * -0.016) + Math.sin(phase * Math.PI * 2) * 0.016;
    const breathPulse = Math.sin(phase * Math.PI * 4) * 0.012;

    const pelvisTarget = getRungWorldPoint(
      ladder,
      avgFootRung + 0.08,
      weightShift,
      0.245 + breathPulse
    ).addScaledVector(new THREE.Vector3(0, 1, 0), 0.285 * bodyScale);

    // Compute exact character root placement so hips sit at pelvisTarget!
    const rootPos = pelvisTarget.clone().add(new THREE.Vector3(0, -HIP_STAND_Y * char.root.scale.y, 0));

    // Character faces INTO ladder (forward = -faceNormal, aligned with ladder slope slightly!)
    const yawFacingLadder = Math.atan2(charForwardWorld.x, charForwardWorld.z);

    if (blendFactor >= 0.999) {
      char.root.position.copy(rootPos);
      char.root.rotation.set(0, yawFacingLadder, 0);
    } else {
      char.root.position.lerp(rootPos, blendFactor);
      char.root.rotation.y = lerpAngle(char.root.rotation.y, yawFacingLadder, blendFactor);
    }

    // Natural climber posture: torso leaned gently into the ladder, subtle twist toward reaching arm
    const ladderLeanAngle = Math.atan2(ladder.faceNormal.y, Math.hypot(ladder.faceNormal.x, ladder.faceNormal.z));
    const twist = (lhLift - rhLift) * 0.95;
    char.hips.position.set(0, HIP_STAND_Y, 0);
    char.hips.rotation.set(
      lerp(char.hips.rotation.x, 0.14 - ladderLeanAngle * 0.28, blendFactor),
      lerp(char.hips.rotation.y, twist * 0.5, blendFactor),
      lerp(char.hips.rotation.z, weightShift * 1.4, blendFactor)
    );
    char.spine.rotation.set(
      lerp(char.spine.rotation.x, 0.14, blendFactor),
      lerp(char.spine.rotation.y, twist, blendFactor),
      lerp(char.spine.rotation.z, (rhLift - lhLift) * 0.45, blendFactor)
    );
    // Look UP when climbing up, glance slightly DOWN at footholds when climbing down!
    char.head.rotation.set(
      lerp(char.head.rotation.x, climbingUp ? -0.34 : 0.30, blendFactor),
      lerp(char.head.rotation.y, -twist * 0.6 + (lfLift - rfLift) * 0.4, blendFactor),
      lerp(char.head.rotation.z, 0, blendFactor)
    );
    char.backpack.rotation.x = Math.sin(phase * Math.PI * 4) * 0.04;

    // Fade ground contact shadow while suspended on the ladder
    char.shadowDisc.material.opacity = lerp(char.shadowDisc.material.opacity, 0.06, blendFactor);

    // Solve true 2-bone IK in world space!
    char.root.updateMatrixWorld(true);

    // Knees bend naturally FORWARD toward the ladder & slightly outward!
    const kneePoleL = charForwardWorld.clone().addScaledVector(charLeftWorld, 0.24).normalize();
    const kneePoleR = charForwardWorld.clone().addScaledVector(charLeftWorld, -0.24).normalize();
    // Elbows flare naturally OUTWARD & slightly backward toward viewer
    const elbowPoleL = ladder.faceNormal.clone().multiplyScalar(0.55).addScaledVector(charLeftWorld, 0.85).normalize();
    const elbowPoleR = ladder.faceNormal.clone().multiplyScalar(0.55).addScaledVector(charLeftWorld, -0.85).normalize();

    const sScale = char.root.scale.x;
    solveLimbWorldIK(char.leftLeg.hip,  char.leftLeg.knee,  char.leftLeg.ankle,  lfWorld, L_THIGH * sScale, L_SHIN * sScale, kneePoleL);
    solveLimbWorldIK(char.rightLeg.hip, char.rightLeg.knee, char.rightLeg.ankle, rfWorld, L_THIGH * sScale, L_SHIN * sScale, kneePoleR);
    solveLimbWorldIK(char.leftArm.shoulder,  char.leftArm.elbow,  char.leftArm.wrist,  lhWorld, L_UPPER_ARM * sScale, L_FOREARM * sScale, elbowPoleL);
    solveLimbWorldIK(char.rightArm.shoulder, char.rightArm.elbow, char.rightArm.wrist, rhWorld, L_UPPER_ARM * sScale, L_FOREARM * sScale, elbowPoleR);
  }

  // Forward-kinematic natural walking animation on flat island top
  function applyWalkPose(phase, speedFactor = 1) {
    const s = Math.sin(phase);
    const c = Math.cos(phase);
    const bob = Math.abs(s) * 0.028 * speedFactor;

    char.hips.position.set(0, HIP_STAND_Y + bob - 0.012, 0);
    char.hips.rotation.set(0.05 * speedFactor, s * 0.14 * speedFactor, c * 0.05 * speedFactor);
    char.spine.rotation.set(0.08 * speedFactor, -s * 0.18 * speedFactor, -c * 0.04 * speedFactor);
    char.head.rotation.set(-0.04 * speedFactor, s * 0.08 * speedFactor, 0);
    char.backpack.rotation.x = Math.abs(c) * 0.06 * speedFactor;

    // Proper X-axis forward/back leg swing (negative X rotates straight-down leg FORWARD toward +Z!)
    char.leftLeg.hip.rotation.set(-s * 0.56 * speedFactor, 0, 0.03);
    char.rightLeg.hip.rotation.set(s * 0.56 * speedFactor, 0, -0.03);
    // Knees bend BACKWARD (positive X rotation bends shin backward toward -Z!)
    char.leftLeg.knee.rotation.set(Math.max(0.06, -c * 0.72 + 0.18) * speedFactor, 0, 0);
    char.rightLeg.knee.rotation.set(Math.max(0.06, c * 0.72 + 0.18) * speedFactor, 0, 0);
    char.leftLeg.ankle.rotation.set(s * 0.18 * speedFactor, 0, 0);
    char.rightLeg.ankle.rotation.set(-s * 0.18 * speedFactor, 0, 0);

    // Opposite natural arm swing with relaxed bent elbows!
    char.leftArm.shoulder.rotation.set(s * 0.48 * speedFactor, 0, 0.14);
    char.rightArm.shoulder.rotation.set(-s * 0.48 * speedFactor, 0, -0.14);
    char.leftArm.elbow.rotation.set(-0.34 - Math.max(0, -s) * 0.35 * speedFactor, 0, 0);
    char.rightArm.elbow.rotation.set(-0.34 - Math.max(0, s) * 0.35 * speedFactor, 0, 0);
    char.leftArm.wrist.rotation.set(0, 0, 0);
    char.rightArm.wrist.rotation.set(0, 0, 0);
    char.shadowDisc.material.opacity = 0.55;
  }

  // Natural relaxed breathing idle + expressive friendly wave animation!
  function applyIdleAndWavePose(timeSec, waveTimer, waveDuration, targetLookYaw) {
    const breath = Math.sin(timeSec * 2.1);
    const sway = Math.sin(timeSec * 1.15);

    // Default wave envelope (0 when idle, smooth 0 -> 1 -> 0 during wave)
    let waveEnvelope = 0;
    let waveSweep = 0;
    let wristLag = 0;
    if (waveTimer > 0) {
      const p = 1 - waveTimer / waveDuration; // 0 .. 1
      if (p < 0.18) {
        waveEnvelope = easeOutCubic(p / 0.18);
      } else if (p > 0.80) {
        waveEnvelope = easeInOutSine((1 - p) / 0.20);
      } else {
        waveEnvelope = 1;
      }
      // 3 smooth friendly waves centered around the middle plateau
      const wp = clamp((p - 0.14) / 0.68, 0, 1);
      waveSweep = Math.sin(wp * Math.PI * 6) * waveEnvelope;
      wristLag = Math.sin(wp * Math.PI * 6 - 0.55) * waveEnvelope;
    }

    // Gentle weight shift onto left leg while waving right arm
    char.hips.position.set(
      lerp(sway * 0.012, 0.02, waveEnvelope),
      HIP_STAND_Y + breath * 0.008 + Math.abs(waveSweep) * 0.01 * waveEnvelope,
      0
    );
    char.hips.rotation.set(0, sway * 0.03, lerp(-sway * 0.02, -0.05, waveEnvelope));
    char.spine.rotation.set(
      breath * 0.02 - waveEnvelope * 0.05,
      sway * 0.04 + waveEnvelope * 0.12,
      lerp(sway * 0.02, 0.06, waveEnvelope)
    );
    // Friendly head tilt & glance toward the camera during wave!
    const headLook = clamp(targetLookYaw * 1.4, -0.28, 0.28);
    char.head.rotation.set(
      -0.03 - breath * 0.025 - waveEnvelope * 0.07,
      lerp(headLook, headLook * 0.4 + 0.06, waveEnvelope),
      lerp(sway * 0.02, -0.16 + waveSweep * 0.06, waveEnvelope)
    );
    char.backpack.rotation.x = breath * 0.015;

    // Grounded natural standing legs (subtle knee softness)
    char.leftLeg.hip.rotation.set(-0.04, 0.06, 0.04 + waveEnvelope * 0.02);
    char.rightLeg.hip.rotation.set(0.03, -0.06, -0.04 - waveEnvelope * 0.04);
    char.leftLeg.knee.rotation.set(0.07, 0, 0);
    char.rightLeg.knee.rotation.set(0.06, 0, 0);
    char.leftLeg.ankle.rotation.set(-0.03, 0, 0);
    char.rightLeg.ankle.rotation.set(-0.05, 0, 0);

    // Left arm rests naturally slightly outward
    char.leftArm.shoulder.rotation.set(
      0.04 + breath * 0.025 - waveEnvelope * 0.12,
      0,
      0.10 + breath * 0.02 + waveEnvelope * 0.16
    );
    char.leftArm.elbow.rotation.set(-0.22 - waveEnvelope * 0.24, 0, 0);
    char.leftArm.wrist.rotation.set(0, 0, 0);

    // Right arm (-X side): smooth lift -> bent elbow -> crisp expressive side-to-side wave!
    const raise = waveEnvelope;
    char.rightArm.shoulder.rotation.set(
      lerp(0.04 + breath * 0.025, -0.34, raise),
      lerp(0, -0.18, raise),
      lerp(-0.10 - breath * 0.02, -1.92 + waveSweep * 0.10, raise)
    );
    char.rightArm.elbow.rotation.set(
      lerp(-0.22, -0.18, raise),
      0,
      lerp(0, -0.82 + waveSweep * 0.48, raise)
    );
    char.rightArm.wrist.rotation.set(0, 0, wristLag * 0.24);
    char.shadowDisc.material.opacity = 0.56;
  }

  // ---------------------------------------------------------------------------
  // State, Scroll Tracking, Resize & Animation Loop
  // ---------------------------------------------------------------------------
  let activePageIndex = 0;
  let journeyPosition = 0;
  let cameraCenterY = islands[0].pos.y - 0.85;
  let cameraCenterZ = islands[0].pos.z + 0.7;
  let targetCamOffsetX = 0;
  let currentCamOffsetX = 0;
  let idleSeconds = 0;
  let firstWaveDone = false;
  let waveRemaining = 0;
  const WAVE_DURATION = 2.75;
  let walkPhase = 0;
  let animationId = null;
  let lastFrameTime = 0;
  let currentFacingYaw = -0.22;

  const getCameraDistZ = () => (window.innerWidth < 700 ? 11.4 : 9.4);

  const updateCameraLayout = () => {
    const rect = sceneLayer.getBoundingClientRect();
    if (!rect.width || !rect.height) return;
    renderer.setSize(rect.width, rect.height, false);
    camera.aspect = rect.width / rect.height;
    world.scale.x = window.innerWidth < 700 ? 0.82 : 1.0;
    camera.position.set(currentCamOffsetX, cameraCenterY + 2.45, cameraCenterZ + getCameraDistZ());
    camera.lookAt(0, cameraCenterY, cameraCenterZ);
    camera.updateProjectionMatrix();
  };

  const updateActivePage = () => {
    if (!pageSections.length) return;
    const marker = window.innerHeight * 0.42;
    let closestIndex = 0;
    let closestDistance = Infinity;
    pageSections.forEach((section, index) => {
      const rect = section.getBoundingClientRect();
      const distance = marker < rect.top
        ? rect.top - marker
        : marker > rect.bottom
          ? marker - rect.bottom
          : 0;
      if (distance < closestDistance) {
        closestDistance = distance;
        closestIndex = index;
      }
    });
    activePageIndex = closestIndex;

    if (reducedMotion) {
      journeyPosition = activePageIndex;
      const p = standPoints[activePageIndex];
      char.root.position.copy(p);
      char.root.rotation.set(0, -0.2, 0);
      applyIdleAndWavePose(0, 0, WAVE_DURATION, 0);
      cameraCenterY = p.y - 0.85;
      cameraCenterZ = p.z + 0.7;
      camera.position.set(currentCamOffsetX, cameraCenterY + 2.45, cameraCenterZ + getCameraDistZ());
      camera.lookAt(0, cameraCenterY, cameraCenterZ);
      keyLight.position.set(-4.6, cameraCenterY + 6.5, cameraCenterZ + 6.2);
      keyLight.target.position.set(0, cameraCenterY, cameraCenterZ);
      keyLight.target.updateMatrixWorld();
      rimLight.position.set(5.5, cameraCenterY + 3.0, cameraCenterZ - 5.0);
      fillLight.position.set(4.5, cameraCenterY - 1.5, cameraCenterZ + 6.0);
      renderer.render(scene, camera);
    }
  };

  const evaluateJourney = (pos, movingDir, timeSec) => {
    // At exact island stop
    const maxPos = islands.length - 1;
    const clampedPos = clamp(pos, 0, maxPos);
    const transIndex = Math.min(transitions.length - 1, Math.floor(clampedPos));
    const localT = clampedPos - transIndex;
    const isStoppedAtIsland = Math.abs(activePageIndex - pos) <= 0.008 && (localT < 0.008 || localT > 0.992);

    if (isStoppedAtIsland) {
      const islIdx = localT > 0.5 ? transIndex + 1 : transIndex;
      const stand = standPoints[islIdx];
      char.root.position.copy(stand);
      const targetYaw = clamp(targetCamOffsetX * 0.45 - 0.14, -0.5, 0.5);
      currentFacingYaw = lerpAngle(currentFacingYaw, targetYaw, 0.12);
      char.root.rotation.set(0, currentFacingYaw, 0);
      applyIdleAndWavePose(timeSec, waveRemaining, WAVE_DURATION, targetCamOffsetX * 0.18);
      return { y: stand.y, z: stand.z };
    }

    const tr = transitions[transIndex];
    const lad = tr.ladder;
    const segs = tr.segments;
    const climbingUp = movingDir < 0;

    if (localT < segs[0].end) {
      // Walk from upper island center to ladder top exit edge
      const u = clamp((localT - segs[0].start) / segs[0].weight, 0, 1);
      const p = new THREE.Vector3().lerpVectors(tr.startStand, lad.exitWorld, u);
      p.y = lad.upperIsland.getWorldTopY(p.x, p.z);
      char.root.position.copy(p);
      const moveDir = new THREE.Vector3().subVectors(
        climbingUp ? tr.startStand : lad.exitWorld,
        climbingUp ? lad.exitWorld : tr.startStand
      );
      if (moveDir.lengthSq() > 1e-5) {
        currentFacingYaw = lerpAngle(currentFacingYaw, Math.atan2(moveDir.x, moveDir.z), 0.25);
      }
      char.root.rotation.set(0, currentFacingYaw, 0);
      applyWalkPose(walkPhase, 1);
      return { y: p.y, z: p.z };
    }

    if (localT < segs[1].end) {
      // Smoothly step OVER the upper island rim lip onto/off the top of the ladder!
      const u = clamp((localT - segs[1].start) / segs[1].weight, 0, 1);
      const arcTop = new THREE.Vector3().lerpVectors(lad.exitWorld, getRungWorldPoint(lad, lad.rungPositions.length - 2.3, 0, 0.25), u);
      const clearanceLift = Math.sin(u * Math.PI) * 0.26;
      const topPos = new THREE.Vector3(arcTop.x, arcTop.y + clearanceLift, arcTop.z);
      if (u < 0.35) {
        char.root.position.copy(topPos);
        const targetYaw = Math.atan2(-lad.faceNormal.x, -lad.faceNormal.z);
        currentFacingYaw = lerpAngle(currentFacingYaw, targetYaw, 0.25);
        char.root.rotation.set(0, currentFacingYaw, 0);
        applyWalkPose(walkPhase, 0.75);
      } else {
        const b = smoothstep((u - 0.35) / 0.65);
        applyClimbingPose(lad, 1.0, climbingUp, char.root.scale.x, b);
        char.root.position.y += clearanceLift * (1 - b) * 0.4;
      }
      return { y: topPos.y, z: topPos.z };
    }

    if (localT < segs[2].end) {
      // Full realistic rung-by-rung 2-bone IK climbing!
      const u = clamp((localT - segs[2].start) / segs[2].weight, 0, 1);
      const climbU = 1 - u;
      applyClimbingPose(lad, climbU, climbingUp, char.root.scale.x, 1.0);
      currentFacingYaw = char.root.rotation.y;
      return { y: char.root.position.y + HIP_STAND_Y * char.root.scale.y, z: char.root.position.z };
    }

    if (localT < segs[3].end) {
      // Smooth mount/dismount step between lower island approach pad and bottom ladder rung
      const u = clamp((localT - segs[3].start) / segs[3].weight, 0, 1);
      if (u < 0.65) {
        const b = smoothstep(1 - u / 0.65);
        applyClimbingPose(lad, 0.0, climbingUp, char.root.scale.x, Math.max(0.2, b));
        currentFacingYaw = char.root.rotation.y;
      } else {
        const w = (u - 0.65) / 0.35;
        const p = new THREE.Vector3().lerpVectors(lad.basePoint, lad.mountWorld, w);
        p.y = lad.lowerIsland.getWorldTopY(p.x, p.z);
        char.root.position.copy(p);
        const faceDir = climbingUp ? new THREE.Vector3(-lad.faceNormal.x, 0, -lad.faceNormal.z) : new THREE.Vector3(lad.faceNormal.x, 0, lad.faceNormal.z);
        currentFacingYaw = lerpAngle(currentFacingYaw, Math.atan2(faceDir.x, faceDir.z), 0.28);
        char.root.rotation.set(0, currentFacingYaw, 0);
        applyWalkPose(walkPhase, 0.7);
      }
      return { y: char.root.position.y, z: char.root.position.z };
    }

    // Walk between lower island approach pad and lower island standing center
    const u = clamp((localT - segs[4].start) / segs[4].weight, 0, 1);
    const p = new THREE.Vector3().lerpVectors(lad.mountWorld, tr.endStand, u);
    p.y = lad.lowerIsland.getWorldTopY(p.x, p.z);
    char.root.position.copy(p);
    const moveDir = new THREE.Vector3().subVectors(
      climbingUp ? lad.mountWorld : tr.endStand,
      climbingUp ? tr.endStand : lad.mountWorld
    );
    if (moveDir.lengthSq() > 1e-5) {
      currentFacingYaw = lerpAngle(currentFacingYaw, Math.atan2(moveDir.x, moveDir.z), 0.25);
    }
    char.root.rotation.set(0, currentFacingYaw, 0);
    applyWalkPose(walkPhase, 1);
    return { y: p.y, z: p.z };
  };

  window.addEventListener('pointermove', (event) => {
    targetCamOffsetX = (event.clientX / Math.max(1, window.innerWidth) - 0.5) * 1.15;
    if (reducedMotion) {
      currentCamOffsetX = targetCamOffsetX;
      camera.position.x = currentCamOffsetX;
      camera.lookAt(0, cameraCenterY, cameraCenterZ);
      renderer.render(scene, camera);
    }
  }, { passive: true });
  window.addEventListener('scroll', updateActivePage, { passive: true });
  window.addEventListener('resize', updateCameraLayout);

  const tick = (timeMs) => {
    animationId = requestAnimationFrame(tick);
    const delta = lastFrameTime ? Math.min((timeMs - lastFrameTime) / 1000, 0.05) : 0.016;
    lastFrameTime = timeMs;
    const tSec = timeMs * 0.001;

    // Gentle parallax drift on mouse move (camera-based so Z-staircase never swings!)
    currentCamOffsetX += (targetCamOffsetX - currentCamOffsetX) * Math.min(1, delta * 4.2);

    // Subtle organic life: swaying tree canopies/grass, pond ripples, bobbing rock crumbs & seasonal weather!
    const activeIsland = islands[activePageIndex] || islands[0];
    const activeBiome = activeIsland ? activeIsland.type : 'spring';
    const windByBiome = { spring: 1.45, autumn: 1.65, sakura: 1.25, arid: 1.15, summer: 0.78, winter: 0.95 };
    const activeWind = windByBiome[activeBiome] || 1.0;

    // Character head & torso center in world space for real particle collisions!
    const charHeadWorld = new THREE.Vector3();
    char.head.getWorldPosition(charHeadWorld);
    const charLocalInActive = activeIsland
      ? activeIsland.group.worldToLocal(charHeadWorld.clone())
      : new THREE.Vector3();

    const spawnImpactPuff = (worldPos, colorHex = 0xffffff, size = 0.11, life = 0.42) => {
      const puff = char.impactPuffs.find((p) => p.life <= 0);
      if (!puff) return;
      puff.mesh.position.copy(world.worldToLocal(worldPos.clone()));
      puff.mesh.scale.set(size, size, 1);
      puff.mat.color.copy(linearColor(colorHex));
      puff.mat.opacity = 0.85;
      puff.mesh.visible = true;
      puff.life = life;
      puff.maxLife = life;
      puff.vel.set((Math.random() - 0.5) * 0.28, 0.22 + Math.random() * 0.18, (Math.random() - 0.5) * 0.18);
    };

    // Advance active impact puff particles
    char.impactPuffs.forEach((p) => {
      if (p.life <= 0) return;
      p.life -= delta;
      if (p.life <= 0) {
        p.mesh.visible = false;
        p.mat.opacity = 0;
        return;
      }
      const k = p.life / p.maxLife;
      p.mesh.position.addScaledVector(p.vel, delta);
      p.vel.y -= 0.45 * delta;
      const sc = 0.08 + (1 - k) * 0.12;
      p.mesh.scale.set(sc, sc, 1);
      p.mat.opacity = k * 0.78;
    });

    islands.forEach((isl) => {
      const islWind = windByBiome[isl.type] || 1;
      const gust = 0.78 + 0.42 * Math.sin(tSec * 0.95 + isl.pos.y * 0.5) + 0.2 * Math.sin(tSec * 2.4);
      const isCurrentIsl = isl === activeIsland;
      isl.swayTargets.forEach((sw) => {
        if (sw.ripple) {
          const rp = ((tSec * 0.48 + sw.phase) % 1);
          sw.mesh.scale.setScalar(0.55 + rp * 2.15);
          sw.mesh.material.opacity = (1 - rp) * 0.45;
          return;
        }
        sw.mesh.rotation.z = Math.sin(tSec * (1.25 + islWind * 0.45) + sw.phase) * sw.amp * islWind * gust;
        sw.mesh.rotation.x = Math.cos(tSec * 0.95 + sw.phase * 1.3) * sw.amp * 0.6 * islWind;
      });
      isl.crumbTargets.forEach((cr) => {
        cr.mesh.position.y = cr.baseY + Math.sin(tSec * cr.speed + cr.phase) * cr.amp;
        cr.mesh.rotation.y = cr.baseRotY + Math.sin(tSec * 0.4 + cr.phase) * 0.08;
      });
      // Update per-island weather particles & real collisions with the character!
      if (isl.weather) {
        isl.weather.particles.forEach((pt) => {
          if (pt.kind === 'snow') {
            pt.mesh.position.y -= pt.fallSpeed * delta;
            pt.mesh.position.x = pt.baseX + Math.sin(tSec * pt.swayFreq + pt.phase) * pt.swayAmp + Math.sin(tSec * 0.45) * 0.08;
            // Real snowflake hit against character head/shoulders!
            if (isCurrentIsl && Math.abs(activePageIndex - journeyPosition) < 0.28) {
              const dx = pt.mesh.position.x - charLocalInActive.x;
              const dy = pt.mesh.position.y - charLocalInActive.y;
              const dz = pt.mesh.position.z - charLocalInActive.z;
              if (Math.abs(dx) < 0.22 && Math.abs(dz) < 0.22 && dy > -0.14 && dy < 0.14) {
                const hitWorld = isl.group.localToWorld(pt.mesh.position.clone());
                spawnImpactPuff(hitWorld, 0xffffff, 0.09, 0.36);
                pt.mesh.position.y = pt.yMax;
                pt.baseX = (Math.random() - 0.5) * 1.8;
              }
            }
            if (pt.mesh.position.y < pt.yMin) {
              pt.mesh.position.y = pt.yMax;
            }
          } else if (pt.kind === 'leaf') {
            pt.mesh.position.y -= pt.fallSpeed * delta;
            pt.mesh.position.x += pt.driftX * delta * (0.7 + 0.4 * Math.sin(tSec * 0.8 + pt.phase));
            pt.mesh.position.z += Math.sin(tSec * pt.swayFreq + pt.phase) * pt.swayAmp * delta * 2.2;
            pt.mesh.rotation.x += pt.spinSpeed * delta;
            pt.mesh.rotation.z += pt.spinSpeed * 0.72 * delta;
            // Leaf / sakura petal brushes & deflects off the character!
            if (isCurrentIsl && Math.abs(activePageIndex - journeyPosition) < 0.28) {
              const dx = pt.mesh.position.x - charLocalInActive.x;
              const dy = pt.mesh.position.y - charLocalInActive.y;
              const dz = pt.mesh.position.z - charLocalInActive.z;
              if (Math.abs(dx) < 0.24 && Math.abs(dz) < 0.24 && dy > -0.28 && dy < 0.16) {
                pt.mesh.position.x += (dx >= 0 ? 1 : -1) * 0.12;
                pt.mesh.position.z += 0.10;
                pt.mesh.rotation.z += 0.8;
                const hitWorld = isl.group.localToWorld(pt.mesh.position.clone());
                spawnImpactPuff(hitWorld, isl.type === 'sakura' ? 0xfce0e8 : 0xf4c45c, 0.065, 0.26);
              }
            }
            if (pt.mesh.position.y < pt.yMin || pt.mesh.position.x > pt.xSpan) {
              pt.mesh.position.y = pt.yMax;
              pt.mesh.position.x = -pt.xSpan * (0.45 + 0.55 * Math.sin(pt.phase * 3.1) * 0.5 + 0.25);
            }
          } else if (pt.kind === 'breeze') {
            pt.mesh.position.x += pt.driftX * delta * (0.85 + 0.35 * gust);
            pt.mesh.position.y += Math.sin(tSec * pt.swayFreq + pt.phase) * pt.swayAmp * delta - pt.fallSpeed * delta;
            if (pt.spinSpeed) {
              pt.mesh.rotation.z += pt.spinSpeed * delta;
              pt.mesh.rotation.y += pt.spinSpeed * 0.6 * delta;
            }
            if (pt.mesh.position.x > pt.xSpan) {
              pt.mesh.position.x = -pt.xSpan;
              pt.mesh.position.y = lerp(pt.yMin, pt.yMax, (Math.sin(pt.phase + tSec) * 0.5 + 0.5));
            }
          } else if (pt.kind === 'float') {
            pt.mesh.position.y = pt.baseY + Math.sin(tSec * pt.freq + pt.phase) * pt.ampY;
            pt.mesh.position.x = pt.baseX + Math.cos(tSec * pt.freq * 0.7 + pt.phase) * pt.ampX;
          }
        });
        isl.weather.windStreaks.forEach((ws) => {
          ws.mesh.position.x += ws.speed * delta * (0.8 + 0.35 * gust);
          ws.mesh.position.y = ws.baseY + Math.sin(tSec * 1.4 + ws.phase) * ws.ampY;
          if (ws.mesh.position.x > ws.span) {
            ws.mesh.position.x = -ws.span;
          }
          const edgeFade = 1 - Math.pow(Math.min(1, Math.abs(ws.mesh.position.x) / ws.span), 2.2);
          ws.mat.opacity = ws.maxOpacity * edgeFade * (0.65 + 0.35 * Math.sin(tSec * 1.9 + ws.phase));
        });
      }
    });

    // Character wind hair flutter (root-pivoted bangs visibly sweep with wind gusts!)
    const charGust = 0.75 + 0.52 * Math.sin(tSec * 1.55) + 0.28 * Math.sin(tSec * 3.4);
    char.hairTufts.forEach((ht) => {
      const flutter = Math.sin(tSec * (4.8 + activeWind * 2.5) + ht.phase) * 0.16 * activeWind * charGust;
      const sway = Math.cos(tSec * (3.0 + activeWind * 1.6) + ht.phase * 1.2) * 0.11 * activeWind;
      ht.mesh.rotation.z = ht.baseRZ + flutter + 0.08 * activeWind * charGust;
      ht.mesh.rotation.x = ht.baseRX + sway;
    });

    // Multi-segment explorer scarf ripples continuously in the wind direction (+X)!
    char.scarfAnchor.rotation.z = 0.36 - activeWind * 0.22 * charGust;
    char.scarfSegments.forEach((seg, idx) => {
      const wavePhase = tSec * (4.2 + activeWind * 2.6) - idx * 0.85;
      const amp = (0.14 + idx * 0.08) * activeWind * charGust;
      seg.rotation.y = Math.sin(wavePhase) * amp;
      seg.rotation.z = Math.cos(wavePhase * 0.85 + 0.4) * amp * 0.55;
    });

    // Subtle snow dusting & cold breath on winter island (faster, unmistakable accumulation!)
    const nearWinter = Math.abs(journeyPosition - 3) < 0.72; // index 3 is 'projects' (winter)
    const targetSnow = nearWinter ? 0.96 : 0;
    const snowRate = nearWinter ? 1.35 : 0.75;
    char.snowMat.opacity = lerp(char.snowMat.opacity, targetSnow, Math.min(1, delta * snowRate));
    char.snowMat.visible = char.snowMat.opacity > 0.02;

    if (nearWinter && Math.abs(activePageIndex - journeyPosition) < 0.2) {
      const bp = (tSec % 2.8) / 1.15;
      if (bp < 1) {
        char.breathSprite.position.set(0.02 * Math.sin(bp * 4), -0.02 + bp * 0.095, 0.17 + bp * 0.16);
        const bs = 0.075 + bp * 0.145;
        char.breathSprite.scale.set(bs, bs, 1);
        char.breathMat.opacity = Math.sin(bp * Math.PI) * 0.72;
      } else {
        char.breathMat.opacity = 0;
      }
    } else {
      char.breathMat.opacity = 0;
    }

    // Advance journey position smoothly toward active scrolled section
    const distToPage = activePageIndex - journeyPosition;
    const moving = Math.abs(distToPage) > 0.008;
    const moveDir = moving ? Math.sign(distToPage) : 0;

    if (moving) {
      const speed = Math.max(0.58, Math.min(1.65, Math.abs(distToPage) * 1.05));
      journeyPosition += moveDir * Math.min(Math.abs(distToPage), delta * speed);
      walkPhase += delta * 10.5;
      idleSeconds = 0;
      waveRemaining = 0;
    } else {
      journeyPosition = activePageIndex;
      if (waveRemaining > 0) {
        waveRemaining = Math.max(0, waveRemaining - delta);
      } else {
        idleSeconds += delta;
        const waitTime = firstWaveDone ? 8.5 : 2.0;
        if (idleSeconds >= waitTime) {
          idleSeconds = 0;
          firstWaveDone = true;
          waveRemaining = WAVE_DURATION;
        }
      }
    }

    const focus = evaluateJourney(journeyPosition, moveDir, tSec);

    // Frame active island, wooden ladder, AND next island below beautifully!
    const desiredCamY = moving ? focus.y + 0.05 : focus.y - 0.85;
    const desiredCamZ = moving ? focus.z : focus.z + 0.7;
    cameraCenterY += (desiredCamY - cameraCenterY) * Math.min(1, delta * 3.8);
    cameraCenterZ += (desiredCamZ - cameraCenterZ) * Math.min(1, delta * 3.8);
    camera.position.set(currentCamOffsetX, cameraCenterY + 2.45, cameraCenterZ + getCameraDistZ());
    camera.lookAt(0, cameraCenterY, cameraCenterZ);

    // Track directional lights & shadow frustum with the camera down the staircase
    keyLight.position.set(-4.6, cameraCenterY + 6.5, cameraCenterZ + 6.2);
    keyLight.target.position.set(0, cameraCenterY, cameraCenterZ);
    keyLight.target.updateMatrixWorld();
    rimLight.position.set(5.5, cameraCenterY + 3.0, cameraCenterZ - 5.0);
    fillLight.position.set(4.5, cameraCenterY - 1.5, cameraCenterZ + 6.0);

    renderer.render(scene, camera);
  };

  window.__PORTFOLIO_SCENE__ = {
    setPage: (idx) => {
      activePageIndex = clamp(idx, 0, islands.length - 1);
      journeyPosition = activePageIndex;
      cameraCenterY = standPoints[activePageIndex].y - 0.85;
      cameraCenterZ = standPoints[activePageIndex].z + 0.7;
    },
    setJourney: (pos) => {
      journeyPosition = clamp(pos, 0, islands.length - 1);
      activePageIndex = Math.round(journeyPosition);
      const f = evaluateJourney(journeyPosition, -1, performance.now() * 0.001);
      cameraCenterY = f.y + 0.05;
      cameraCenterZ = f.z;
    },
    triggerWave: () => {
      waveRemaining = WAVE_DURATION;
      idleSeconds = 0;
    },
    getInfo: () => ({
      activePageIndex,
      journeyPosition,
      islandTypes: islands.map((i) => i.type),
      ladderCount: ladders.length,
      ladderAnglesDeg: ladders.map((l) => {
        const horiz = Math.hypot(l.upAxis.x, l.upAxis.z);
        return Number((Math.atan2(l.upAxis.y, horiz) * 180 / Math.PI).toFixed(1));
      }),
      ladderFrontZ: ladders.map((l) => Number(l.faceNormal.z.toFixed(2)))
    })
  };

  updateCameraLayout();
  updateActivePage();
  evaluateJourney(journeyPosition, 0, 0);
  renderer.render(scene, camera);

  if (!reducedMotion && !document.hidden) {
    animationId = requestAnimationFrame(tick);
  }

  document.addEventListener('visibilitychange', () => {
    if (document.hidden) {
      cancelAnimationFrame(animationId);
      animationId = null;
      lastFrameTime = 0;
    } else if (!reducedMotion && animationId === null) {
      animationId = requestAnimationFrame(tick);
    }
  });
})();
