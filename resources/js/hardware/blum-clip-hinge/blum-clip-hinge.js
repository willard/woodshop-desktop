// Blum CLIP 100° full-overlay concealed hinge — procedural Three.js model.
// Units: millimetres. No DOM, no lights, no renderer: the host scene supplies those.
// See HINGE_SPEC.md for the coordinate frame, mounting dimensions and known issues.
import * as THREE from 'three';

export const BLUM_CLIP_100 = {
  model: 'Blum CLIP 100° full overlay, model # BP71M25521180',
  // Four-bar pins in the xz plane (x across the cabinet, z depth; door back face at z = 0).
  // Woodshop: Blum doesn't publish them, so the pins, the links' curves and the arm's nose were
  // searched for together (HINGE_SPEC.md, "The linkage").
  B1: [12.999, -6.677],  // front arm pin, outer link
  B2: [11.043, -13.74],  // rear arm pin, inner link
  A1: [-6.217, 6.528],   // cup pin, outer link
  A2: [-8.227, 2.263],   // cup pin, inner link
  // Each link is a cubic curve from its arm pin to its cup pin. Its two handles, [along, off,
  // along, off]: along the line of the pins as a part of its length, and off it in mm.
  outer: [0.001, 12.325, 0.868, -18.747],
  inner: [0.043, 7.745, 0.91, -13.578],
  linkHalf: 1.2,    // half a link's width
  // The arm's side walls round the front pin, (x, z), from its top to its underside.
  nose: [[14.5, -16], [15.2, -7.2], [14.9, -5.6], [13.9, -4.7], [12.6, -4.5], [11.4, -5.2], [10.9, -6.2], [4, -20]],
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
/** The linkage: `pose(deg)` gives both cup pins with the door turned `deg` from closed. */
export function solveLinkage(cfg = BLUM_CLIP_100) {
  const { B1, B2, A1, A2 } = cfg;
  const hyp = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);
  const L1 = hyp(A1, B1), L2 = hyp(A2, B2);
  const c = [A2[0] - A1[0], A2[1] - A1[1]];
  // The cup turned by `deg` leaves its first pin where two circles cross: L1 round the arm's
  // first pin, and L2 round its second shifted back by the turned cup. `side` picks the crossing.
  const at = (deg, side) => {
    const f = deg * Math.PI / 180, cs = Math.cos(f), sn = Math.sin(f);
    const u = [c[0] * cs - c[1] * sn, c[0] * sn + c[1] * cs];
    const dx = B2[0] - u[0] - B1[0], dz = B2[1] - u[1] - B1[1], d = Math.hypot(dx, dz);
    const a = (L1 * L1 - L2 * L2 + d * d) / (2 * d), h = side * Math.sqrt(Math.max(0, L1 * L1 - a * a));
    const a1 = [B1[0] + (a * dx - h * dz) / d, B1[1] + (a * dz + h * dx) / d];
    return { a1, a2: [a1[0] + u[0], a1[1] + u[1]], th: f };
  };
  const side = hyp(at(0, 1).a1, A1) < hyp(at(0, -1).a1, A1) ? 1 : -1;
  return { maxDeg: cfg.maxDeg, L1, L2, pose: (deg) => at(Math.max(0, Math.min(cfg.maxDeg, deg)), side) };
}

/** A link's centre line as `n` + 1 points in its own frame: arm pin at (0, 0), cup pin at (L, 0). */
export function linkPath(L, [u1, o1, u2, o2], n = 48) {
  return Array.from({ length: n + 1 }, (_, i) => {
    const t = i / n, w = 1 - t, p = 3 * w * w * t, q = 3 * w * t * t;
    return [L * (p * u1 + q * u2 + t * t * t), p * o1 + q * o2];
  });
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
/** A curved link plate between heights y0..y1, with an eye round each pin. */
export function curvedLink(M, L, curve, half, y0, y1) {
  const path = linkPath(L, curve), b = 0.15, w = half - b, left = [], right = [];
  path.forEach(([x, z], i) => {
    const p = path[Math.max(0, i - 1)], q = path[Math.min(path.length - 1, i + 1)];
    const d = Math.hypot(q[0] - p[0], q[1] - p[1]), nx = -(q[1] - p[1]) / d, nz = (q[0] - p[0]) / d;
    left.push(new THREE.Vector2(x + nx * w, -(z + nz * w)));
    right.push(new THREE.Vector2(x - nx * w, -(z - nz * w)));
  });
  const g = new THREE.ExtrudeGeometry(new THREE.Shape([...left, ...right.reverse()]), { depth: y1 - y0 - 2 * b, bevelEnabled: true, bevelThickness: b, bevelSize: b, bevelSegments: 2 });
  g.rotateX(-Math.PI / 2); g.translate(0, y0 + b, 0);
  const link = new THREE.Group(); link.add(new THREE.Mesh(g, M.link));
  for (const x of [0, L]) {
    const eye = new THREE.Mesh(new THREE.CylinderGeometry(1.8, 1.8, y1 - y0, 24), M.link);
    eye.position.set(x, (y0 + y1) / 2, 0); link.add(eye);
  }
  return link;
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
    s.moveTo(5, -76); s.lineTo(14.5, -76); for (const [x, z] of cfg.nose) s.lineTo(x, z); s.lineTo(5, -26); s.closePath();
    for (const y of [9, -7.8]) { const m = new THREE.Mesh(ext(s, 1.2), M.metal); m.rotation.x = Math.PI / 2; m.position.y = y; arm.add(m); }
    const t = rrect(new THREE.Shape(), -76, -9, -18, 9, 6);
    const ov = new THREE.Path(); ov.absellipse(-38, 0, 5, 3.2, 0, Math.PI * 2, true);
    t.holes.push(circ(-25, 0, 2.6), ov, circ(-53, 0, 3.4));
    const top = new THREE.Mesh(ext(t, 1.4), M.metal); top.rotation.y = -Math.PI / 2; top.position.x = 14.6; arm.add(top);
    arm.add(box(13, 15.8, -7, 7, -79, -74, M.metal)); // CLIP release lever
    const overlayScrew = screw(M, V(14.6, 0, -25), V(1, 0, 0), 3.4, 1.4); overlayScrew.name = 'overlayAdjustScrew';
    const depthScrew = screw(M, V(14.6, 0, -53), V(1, 0, 0), 4.6, 1.8); depthScrew.name = 'depthAdjustScrew';
    arm.add(overlayScrew, depthScrew);
    const cam = new THREE.Mesh(new THREE.CylinderGeometry(3.2, 3.2, 3, 24), M.dark);
    cam.rotation.z = Math.PI / 2; cam.position.set(12.4, 0, -38); arm.add(cam);
    arm.add(pin(M, B1[0], B1[1], -9.4, 9.4, 1.1), pin(M, B2[0], B2[1], -9.4, 9.4, 1.1));
    // torsion spring around the front arm pin
    const turns = 5, r = 1.15, y0 = -4.6, y1 = 4.6, pts = [];
    for (let i = 0; i <= turns * 24; i++) {
      const u = i / (turns * 24), a = u * turns * Math.PI * 2;
      pts.push(V(B1[0] + r * Math.cos(a), y0 + (y1 - y0) * u, B1[1] + r * Math.sin(a)));
    }
    const spring = new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), turns * 48, 0.3, 8, false), M.dark);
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
    cupG.add(pin(M, A1[0], A1[1], -9.4, 9.4, 1.1), pin(M, A2[0], A2[1], -5.2, 5.2, 1.1));
    cupG.add(box(-7, 3, -9.6, -8, -1, 10, M.dark), box(-7, 3, 8, 9.6, -1, 10, M.dark));
  }

  // ---- links ----
  const links = new THREE.Group(); links.name = 'links'; group.add(links);
  const outer = [5.6, -7.1].map((y) => curvedLink(M, kin.L1, cfg.outer, cfg.linkHalf, y, y + 1.5));
  const inner = curvedLink(M, kin.L2, cfg.inner, cfg.linkHalf, -4.2, 4.2);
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
