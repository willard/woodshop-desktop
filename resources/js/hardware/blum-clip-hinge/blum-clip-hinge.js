// Blum CLIP 100° full-overlay concealed hinge — procedural Three.js model.
// Units: millimetres. No DOM, no lights, no renderer: the host scene supplies those.
// See HINGE_SPEC.md for the coordinate frame, mounting dimensions and known issues.
import * as THREE from 'three';

export const BLUM_CLIP_100 = {
  model: 'Blum CLIP 100° full overlay, model # BP71M25521180',
  // Four-bar pins in the xz plane (x across the cabinet, z depth; door back face at z = 0).
  B1: [3.1056, -8.4614],   // front arm pin
  B2: [12.8649, -19.4179], // rear arm pin
  A1: [-5.2274, 7.9207],   // cup pin, outer link
  A2: [0.2939, 1.7007],    // cup pin, inner link
  cupX: 6.5,        // cup centre, x (with door hinge edge at x = -16)
  cupR: 17.5,       // 35 mm cup
  cupDepth: 11.5,
  windowHalf: 9.8,  // half-height of the link window in the cup wall
  maxDeg: 100,
};

const V = (x, y, z) => new THREE.Vector3(x, y, z);

function defaultMaterials() {
  const metal = new THREE.MeshStandardMaterial({ color: 0xd4d7dc, metalness: 0.92, roughness: 0.24 });
  const cup = metal.clone(); cup.side = THREE.DoubleSide; // lathed cup is an open shell
  return {
    metal,
    cup,
    dark: new THREE.MeshStandardMaterial({ color: 0x9aa0a8, metalness: 0.9, roughness: 0.38 }),
    link: new THREE.MeshStandardMaterial({ color: 0xc4c9cf, metalness: 0.92, roughness: 0.22 }),
  };
}

// ---------- kinematics ----------
function circleCircle(p, r0, q, r1, s) {
  const dx = q[0] - p[0], dz = q[1] - p[1], d = Math.hypot(dx, dz);
  if (d > r0 + r1 || d < Math.abs(r0 - r1)) return null;
  const a = (r0 * r0 - r1 * r1 + d * d) / (2 * d), h = Math.sqrt(Math.max(0, r0 * r0 - a * a));
  return [p[0] + a * dx / d + s * h * dz / d, p[1] + a * dz / d - s * h * dx / d];
}

/** Precomputes the linkage poses. Returns { maxDeg, pose(deg) -> { a1, a2, th } }. */
export function solveLinkage(cfg = BLUM_CLIP_100) {
  const { B1, B2, A1, A2 } = cfg;
  const hyp = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);
  const L1 = hyp(A1, B1), L2 = hyp(A2, B2), C = hyp(A1, A2);
  const phi0 = Math.atan2(A1[1] - B1[1], A1[0] - B1[0]);
  const th0 = Math.atan2(A2[1] - A1[1], A2[0] - A1[0]);
  // Drive the outer link round whichever way opens the door (Woodshop: the original turned it
  // one way only, so a linkage that opens the other way stopped after a few degrees).
  const run = (dir) => {
  const tab = [{ deg: 0, a1: A1, a2: A2, th: 0 }];
  let prev = A2;
  for (let i = 1; i < 4000; i++) {
    const ph = phi0 + dir * i * 0.001;
    const a1 = [B1[0] + L1 * Math.cos(ph), B1[1] + L1 * Math.sin(ph)];
    let best = null;
    for (const s of [1, -1]) {
      const q = circleCircle(a1, C, B2, L2, s);
      if (q && (!best || hyp(q, prev) < hyp(best, prev))) best = q;
    }
    if (!best) break;
    prev = best;
    let th = Math.atan2(best[1] - a1[1], best[0] - a1[0]) - th0;
    th = Math.atan2(Math.sin(th), Math.cos(th));
    const deg = th * 180 / Math.PI;
    if (deg < tab[tab.length - 1].deg) break;
    tab.push({ deg, a1, a2: best, th });
    if (deg >= cfg.maxDeg + 0.5) break;
  }
  return tab;
  };
  const runs = [run(-1), run(1)];
  const tab = runs[0][runs[0].length - 1].deg >= runs[1][runs[1].length - 1].deg ? runs[0] : runs[1];
  const maxDeg = Math.min(cfg.maxDeg, tab[tab.length - 1].deg);
  function pose(deg) {
    deg = Math.max(0, Math.min(maxDeg, deg));
    let lo = 0, hi = tab.length - 1;
    while (hi - lo > 1) { const m = (lo + hi) >> 1; if (tab[m].deg < deg) lo = m; else hi = m; }
    const a = tab[lo], b = tab[hi], t = b.deg === a.deg ? 0 : (deg - a.deg) / (b.deg - a.deg);
    const L = (u, v) => [u[0] + (v[0] - u[0]) * t, u[1] + (v[1] - u[1]) * t];
    return { a1: L(a.a1, b.a1), a2: L(a.a2, b.a2), th: a.th + (b.th - a.th) * t };
  }
  return { maxDeg, pose, L1, L2 };
}

// ---------- geometry helpers ----------
const rrect = (s, x0, y0, x1, y1, r) => {
  s.moveTo(x0 + r, y0); s.lineTo(x1 - r, y0); s.quadraticCurveTo(x1, y0, x1, y0 + r);
  s.lineTo(x1, y1 - r); s.quadraticCurveTo(x1, y1, x1 - r, y1); s.lineTo(x0 + r, y1);
  s.quadraticCurveTo(x0, y1, x0, y1 - r); s.lineTo(x0, y0 + r); s.quadraticCurveTo(x0, y0, x0 + r, y0);
  return s;
};
const circ = (cx, cy, r) => { const p = new THREE.Path(); p.absarc(cx, cy, r, 0, Math.PI * 2, true); return p; };
const slot = (cx, cy, len, w) => {
  const p = new THREE.Path(), r = w / 2;
  p.absarc(cx, cy + len / 2 - r, r, 0, Math.PI, false);
  p.absarc(cx, cy - len / 2 + r, r, Math.PI, Math.PI * 2, false);
  p.closePath(); return p;
};
const ext = (s, d) => new THREE.ExtrudeGeometry(s, { depth: d, bevelEnabled: true, bevelThickness: 0.25, bevelSize: 0.25, bevelSegments: 2, curveSegments: 24 });
const box = (x0, x1, y0, y1, z0, z1, m) => {
  const o = new THREE.Mesh(new THREE.BoxGeometry(x1 - x0, y1 - y0, z1 - z0), m);
  o.position.set((x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2); return o;
};

function screw(M, pos, axis, r, h) {
  const g = new THREE.Group(); g.name = 'screw';
  const head = new THREE.Mesh(new THREE.SphereGeometry(r, 24, 12, 0, Math.PI * 2, 0, Math.PI / 2), M.metal);
  head.scale.y = h / r; g.add(head);
  g.add(box(-r * 0.75, r * 0.75, h * 0.55, h * 1.2, -r * 0.12, r * 0.12, M.dark));
  g.add(box(-r * 0.12, r * 0.12, h * 0.55, h * 1.2, -r * 0.75, r * 0.75, M.dark));
  g.position.copy(pos); g.quaternion.setFromUnitVectors(V(0, 1, 0), axis.clone().normalize());
  return g;
}
const pin = (M, x, z, y0, y1, r) => {
  const m = new THREE.Mesh(new THREE.CylinderGeometry(r, r, y1 - y0, 20), M.dark);
  m.position.set(x, (y0 + y1) / 2, z); return m;
};
function bar(M, L, w, y0, y1) {
  const r = w / 2, sh = new THREE.Shape();
  sh.absarc(0, 0, r, Math.PI / 2, Math.PI * 1.5, false);
  sh.absarc(L, 0, r, -Math.PI / 2, Math.PI / 2, false); sh.closePath();
  sh.holes.push(circ(0, 0, 1.55), circ(L, 0, 1.55));
  const g = new THREE.ExtrudeGeometry(sh, { depth: y1 - y0, bevelEnabled: true, bevelThickness: 0.2, bevelSize: 0.2, bevelSegments: 2, curveSegments: 20 });
  g.rotateX(-Math.PI / 2); g.translate(0, y0, 0);
  return new THREE.Mesh(g, M.link);
}

/**
 * Builds the hinge.
 * @returns {{ group: THREE.Group, doorMount: THREE.Group, setOpen(deg:number):void, maxDeg:number, parts: Record<string, THREE.Object3D> }}
 *   group     – add to the cabinet-side panel's frame (see HINGE_SPEC.md).
 *   doorMount – parent your door mesh here, in closed-pose coordinates; it moves with the cup.
 */
export function createBlumClipHinge(cfg = BLUM_CLIP_100, materials = defaultMaterials()) {
  const M = materials;
  const { B1, B2, A1, A2 } = cfg;
  const kin = solveLinkage(cfg);
  const group = new THREE.Group(); group.name = 'BlumClipHinge';

  // ---- fixed side: mounting plate + arm (on the cabinet side panel, inner face x = 0) ----
  const plate = new THREE.Group(); plate.name = 'mountingPlate'; group.add(plate);
  plate.add(box(0, 4.5, -8.5, 8.5, -74, -26, M.dark));
  {
    const s = rrect(new THREE.Shape(), -58, -21, -42, 21, 5);
    s.holes.push(slot(-50, 15, 8, 4.6), slot(-50, -15, 8, 4.6));
    const m = new THREE.Mesh(ext(s, 2.4), M.metal); m.rotation.y = -Math.PI / 2; m.position.x = 2.6; plate.add(m);
    plate.add(screw(M, V(2.6, 15, -50), V(1, 0, 0), 3.9, 1.8), screw(M, V(2.6, -15, -50), V(1, 0, 0), 3.9, 1.8));
  }

  const arm = new THREE.Group(); arm.name = 'arm'; group.add(arm);
  {
    const s = new THREE.Shape();
    s.moveTo(5, -76); s.lineTo(14.5, -76); s.lineTo(14.5, -18); s.lineTo(11, -10.5); s.lineTo(6.5, -4.8);
    s.quadraticCurveTo(0.4, -3.2, 0.6, -9); s.lineTo(1.2, -13); s.quadraticCurveTo(3, -18, 5, -20); s.lineTo(5, -76);
    for (const y of [9, -7.8]) { const m = new THREE.Mesh(ext(s, 1.2), M.metal); m.rotation.x = Math.PI / 2; m.position.y = y; arm.add(m); }
    const t = rrect(new THREE.Shape(), -76, -9, -18, 9, 6);
    const ov = new THREE.Path(); ov.absellipse(-38, 0, 5, 3.2, 0, Math.PI * 2, true);
    t.holes.push(circ(-25, 0, 2.6), ov, circ(-53, 0, 3.4));
    const top = new THREE.Mesh(ext(t, 1.4), M.metal); top.rotation.y = -Math.PI / 2; top.position.x = 14.6; arm.add(top);
    const strip = (p, q) => {
      const dx = q[0] - p[0], dz = q[1] - p[1], L = Math.hypot(dx, dz);
      const m = new THREE.Mesh(new THREE.BoxGeometry(L, 18, 1.4), M.metal);
      m.position.set((p[0] + q[0]) / 2, 0, (p[1] + q[1]) / 2); m.rotation.y = -Math.atan2(dz, dx); return m;
    };
    arm.add(strip([14.5, -18], [11, -10.5]), strip([11, -10.5], [6.5, -4.8]));
    arm.add(box(13, 15.8, -7, 7, -79, -74, M.metal)); // CLIP release lever
    const overlayScrew = screw(M, V(14.6, 0, -25), V(1, 0, 0), 3.4, 1.4); overlayScrew.name = 'overlayAdjustScrew';
    const depthScrew = screw(M, V(14.6, 0, -53), V(1, 0, 0), 4.6, 1.8); depthScrew.name = 'depthAdjustScrew';
    arm.add(overlayScrew, depthScrew);
    const cam = new THREE.Mesh(new THREE.CylinderGeometry(3.2, 3.2, 3, 24), M.dark);
    cam.rotation.z = Math.PI / 2; cam.position.set(12.4, 0, -38); arm.add(cam);
    arm.add(pin(M, B1[0], B1[1], -9.4, 9.4, 1.5), pin(M, B2[0], B2[1], -9.4, 9.4, 1.5));
    // torsion spring around the front arm pin
    const turns = 5, r = 2.5, y0 = -4.6, y1 = 4.6, pts = [];
    for (let i = 0; i <= turns * 24; i++) {
      const u = i / (turns * 24), a = u * turns * Math.PI * 2;
      pts.push(V(B1[0] + r * Math.cos(a), y0 + (y1 - y0) * u, B1[1] + r * Math.sin(a)));
    }
    const spring = new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), turns * 48, 0.42, 8, false), M.dark);
    spring.name = 'spring'; arm.add(spring);
  }

  // ---- moving side: cup + flange, carried by doorMount ----
  const doorPivot = new THREE.Group(); doorPivot.name = 'doorPivot'; group.add(doorPivot);
  const doorMount = new THREE.Group(); doorMount.name = 'doorMount'; doorPivot.add(doorMount);
  doorMount.position.set(-A1[0], 0, -A1[1]);
  const cupG = new THREE.Group(); cupG.name = 'cup'; doorMount.add(cupG);
  {
    const cx = cfg.cupX, cr = cfg.cupR, cd = cfg.cupDepth, wh = cfg.windowHalf, aw = Math.asin(wh / cr);
    const wall = [[cr, -0.2], [cr, cd - 1.3], [cr - 0.9, cd]].map(p => new THREE.Vector2(p[0], p[1]));
    const w = new THREE.Mesh(new THREE.LatheGeometry(wall, 64, 1.5 * Math.PI + aw, 2 * Math.PI - 2 * aw), M.cup);
    w.rotation.x = Math.PI / 2; w.position.set(cx, 0, 0); cupG.add(w);
    const b = new THREE.Mesh(new THREE.CircleGeometry(cr - 0.9, 48), M.cup); b.position.set(cx, 0, cd); cupG.add(b);
    for (const sg of [1, -1]) {
      const y = sg * wh, x = cx - Math.sqrt(cr * cr - wh * wh);
      cupG.add(box(x - 0.6, x + 0.6, y - 0.6, y + 0.6, -0.2, cd - 0.8, M.dark));
    }
    const s = new THREE.Shape(), Ro = 20.5, ri = cr + 0.1, aO = Math.asin(wh / Ro), aI = Math.asin(wh / ri), top = Math.atan2(Math.sqrt(Ro * Ro - 16), 4);
    s.moveTo(cx + 4, 28.5); s.lineTo(cx + 4, Math.sqrt(Ro * Ro - 16)); s.absarc(cx, 0, Ro, top, Math.PI - aO, false);
    s.lineTo(cx - ri * Math.cos(aI), wh); s.absarc(cx, 0, ri, Math.PI - aI, -Math.PI + aI, true); s.lineTo(cx - Ro * Math.cos(aO), -wh);
    s.absarc(cx, 0, Ro, Math.PI + aO, 2 * Math.PI - top, false);
    s.lineTo(cx + 4, -28.5); s.lineTo(cx + 17, -28.5); s.quadraticCurveTo(cx + 22, -28.5, cx + 22, -23.5);
    s.lineTo(cx + 22, 23.5); s.quadraticCurveTo(cx + 22, 28.5, cx + 17, 28.5); s.lineTo(cx + 4, 28.5);
    s.holes.push(circ(cx + 9.5, 22.5, 2.3), circ(cx + 9.5, -22.5, 2.3));
    const fl = new THREE.Mesh(ext(s, 1.3), M.metal); fl.position.z = -1.5; cupG.add(fl);
    cupG.add(screw(M, V(cx + 9.5, 22.5, -1.6), V(0, 0, -1), 3.8, 1.6), screw(M, V(cx + 9.5, -22.5, -1.6), V(0, 0, -1), 3.8, 1.6));
    cupG.add(pin(M, A1[0], A1[1], -9.4, 9.4, 1.5), pin(M, A2[0], A2[1], -9.4, 9.4, 1.5));
    cupG.add(box(-7, 3, -9.6, -8, -1, 10, M.dark), box(-7, 3, 8, 9.6, -1, 10, M.dark));
  }

  // ---- links ----
  const links = new THREE.Group(); links.name = 'links'; group.add(links);
  const outer = [bar(M, kin.L1, 4.6, 5.6, 7.1), bar(M, kin.L1, 4.6, -7.1, -5.6)];
  const inner = bar(M, kin.L2, 4.2, -4.2, 4.2);
  links.add(...outer, inner);
  const setLink = (m, p, q) => { m.position.set(p[0], 0, p[1]); m.rotation.y = -Math.atan2(q[1] - p[1], q[0] - p[0]); };

  let openDeg = 0;
  function setOpen(deg) {
    openDeg = Math.max(0, Math.min(kin.maxDeg, deg));
    const p = kin.pose(openDeg);
    doorPivot.position.set(p.a1[0], 0, p.a1[1]);
    doorPivot.rotation.y = -p.th;
    setLink(outer[0], B1, p.a1); setLink(outer[1], B1, p.a1); setLink(inner, B2, p.a2);
  }
  setOpen(0);

  return {
    group, doorMount, setOpen, get openDeg() { return openDeg; }, maxDeg: kin.maxDeg,
    parts: { mountingPlate: plate, arm, cup: cupG, links },
    dispose() { group.traverse(o => { if (o.geometry) o.geometry.dispose(); }); },
  };
}
