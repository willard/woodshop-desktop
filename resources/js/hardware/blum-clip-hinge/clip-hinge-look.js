// Woodshop: the CLIP hinge drawn the way a common clip-on concealed hinge looks (the owner's
// reference photos), on the same frame and API as createBlumClipHinge.
//   - a cross-shaped mounting plate, four screws;
//   - a box-section arm with a front and a rear adjusting screw and a square window between;
//   - two curved links, the outer one in two plates, on a ribbed spring roller at the cup end;
//   - a cup flange beside the cup, screws top and bottom.
// Units: millimetres; see HINGE_SPEC.md for the frame.
//
// The door rides the true four-bar linkage of BLUM_CLIP_100 (HINGE_SPEC.md, "The linkage").
import * as THREE from 'three';
import { BLUM_CLIP_100, curvedLink, solveLinkage } from './blum-clip-hinge.js';

const V = (x, y, z) => new THREE.Vector3(x, y, z);

function defaultMaterials() {
  const metal = new THREE.MeshStandardMaterial({ color: 0xd9dce0, metalness: 0.9, roughness: 0.32 });
  return {
    metal,
    cup: new THREE.MeshStandardMaterial({ color: 0xc9ccd0, metalness: 0.9, roughness: 0.38, side: THREE.DoubleSide }),
    dark: new THREE.MeshStandardMaterial({ color: 0x55585c, metalness: 0.7, roughness: 0.5 }),
    link: metal,
  };
}

const rrect = (s, x0, y0, x1, y1, r) => {
  s.moveTo(x0 + r, y0); s.lineTo(x1 - r, y0); s.quadraticCurveTo(x1, y0, x1, y0 + r);
  s.lineTo(x1, y1 - r); s.quadraticCurveTo(x1, y1, x1 - r, y1); s.lineTo(x0 + r, y1);
  s.quadraticCurveTo(x0, y1, x0, y1 - r); s.lineTo(x0, y0 + r); s.quadraticCurveTo(x0, y0, x0 + r, y0);
  return s;
};
const circ = (cx, cy, r) => { const p = new THREE.Path(); p.absarc(cx, cy, r, 0, Math.PI * 2, true); return p; };
/** A closed polygon as a hole (wound clockwise). */
const polyHole = (pts) => {
  const p = new THREE.Path(); const q = [...pts].reverse();
  p.moveTo(q[0][0], q[0][1]); for (const [x, y] of q.slice(1)) p.lineTo(x, y); p.closePath(); return p;
};
const octagon = (x0, y0, x1, y1, c) => [
  [x0 + c, y0], [x1 - c, y0], [x1, y0 + c], [x1, y1 - c], [x1 - c, y1], [x0 + c, y1], [x0, y1 - c], [x0, y0 + c],
];
const ext = (s, d) => new THREE.ExtrudeGeometry(s, { depth: d, bevelEnabled: true, bevelThickness: 0.25, bevelSize: 0.25, bevelSegments: 2, curveSegments: 24 });
const box = (x0, x1, y0, y1, z0, z1, m) => {
  const o = new THREE.Mesh(new THREE.BoxGeometry(x1 - x0, y1 - y0, z1 - z0), m);
  o.position.set((x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2); return o;
};
/** A flat shape drawn in (depth back = -z, y) laid on the plane x = x0, `d` thick toward +x. */
function onSide(shape, x0, d, m) {
  const mesh = new THREE.Mesh(ext(shape, d), m);
  mesh.rotation.y = Math.PI / 2; mesh.position.x = x0; return mesh;
}

/** A pan-head Phillips screw, optionally on a washer. */
function screw(M, pos, axis, r, h, washer = 0) {
  const g = new THREE.Group(); g.name = 'screw';
  const head = new THREE.Mesh(new THREE.SphereGeometry(r, 24, 12, 0, Math.PI * 2, 0, Math.PI / 2), M.metal);
  head.scale.y = h / r; g.add(head);
  g.add(box(-r * 0.7, r * 0.7, h * 0.55, h * 1.15, -r * 0.12, r * 0.12, M.dark));
  g.add(box(-r * 0.12, r * 0.12, h * 0.55, h * 1.15, -r * 0.7, r * 0.7, M.dark));
  if (washer > 0) {
    const w = new THREE.Mesh(new THREE.CylinderGeometry(washer, washer, 0.6, 28), M.metal);
    w.position.y = 0.1; g.add(w); head.position.y = 0.4;
  }
  g.position.copy(pos); g.quaternion.setFromUnitVectors(V(0, 1, 0), axis.clone().normalize());
  return g;
}
const pin = (M, x, z, y0, y1, r) => {
  const m = new THREE.Mesh(new THREE.CylinderGeometry(r, r, y1 - y0, 20), M.dark);
  m.position.set(x, (y0 + y1) / 2, z); return m;
};
/** A link plate from (0,0) to (L,0) along local x, between heights y0..y1. */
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
 * Builds the hinge. Same contract as createBlumClipHinge: add `group` in the side panel's frame,
 * parent the door to `doorMount` in closed-pose coordinates, open it with `setOpen(deg)`.
 */
export function createClipHinge(cfg = BLUM_CLIP_100, materials = defaultMaterials()) {
  const M = materials;
  const { B1, B2, A1, A2 } = cfg;
  const kin = solveLinkage(cfg);
  const group = new THREE.Group(); group.name = 'BlumClipHinge';

  // ---- mounting plate: a cross, two screws in each wing ----
  const plate = new THREE.Group(); plate.name = 'mountingPlate'; group.add(plate);
  {
    const s = new THREE.Shape();
    const c = [[24, -10], [36, -10], [36, -22], [64, -22], [64, -10], [76, -10], [76, 10], [64, 10], [64, 22], [36, 22], [36, 10], [24, 10]];
    s.moveTo(c[0][0], c[0][1]); for (const [u, v] of c.slice(1)) s.lineTo(u, v); s.closePath();
    for (const u of [43, 57]) for (const v of [16.5, -16.5]) s.holes.push(circ(u, v, 2.3));
    plate.add(onSide(s, 0.25, 1.4, M.metal));
    for (const u of [43, 57]) for (const v of [16.5, -16.5]) plate.add(screw(M, V(1.9, v, -u), V(1, 0, 0), 3.3, 1.4));
    plate.add(box(1.9, 3.6, -9, 9, -75, -27, M.metal)); // the raised rail the arm clips onto
  }

  // ---- arm: a box channel, two adjusting screws, a square window ----
  const arm = new THREE.Group(); arm.name = 'arm'; group.add(arm);
  {
    // Side walls, running from the back of the plate round the nose and the links' pins.
    const s = new THREE.Shape();
    s.moveTo(3.6, -80); s.lineTo(14.5, -80); for (const [x, z] of cfg.nose) s.lineTo(x, z); s.lineTo(3.6, -23); s.closePath();
    for (const y of [9, -7.8]) { const m = new THREE.Mesh(ext(s, 1.2), M.metal); m.rotation.x = Math.PI / 2; m.position.y = y; arm.add(m); }
    // The top: front screw, square window, rear screw, and grip ribs at the back.
    const t = rrect(new THREE.Shape(), 18, -9, 80, 9, 2.2);
    t.holes.push(circ(26, 0, 2.4), polyHole([[34, -2.6], [39.5, -2.6], [39.5, 2.6], [34, 2.6]]), circ(49, 0, 2.8));
    arm.add(onSide(t, 13.4, 1.2, M.metal));
    arm.add(box(10.5, 13.3, -2.6, 2.6, -39.5, -34, M.dark)); // the dark seen through the window
    for (const u of [70, 72.5, 75]) arm.add(box(14.6, 14.95, -6.5, 6.5, -u - 0.4, -u + 0.4, M.metal));
    arm.add(box(4, 14.6, -9, 9, -81.2, -80, M.metal)); // end cap
    const overlayScrew = screw(M, V(14.7, 0, -26), V(1, 0, 0), 3.3, 1.5, 4.4); overlayScrew.name = 'overlayAdjustScrew';
    const depthScrew = screw(M, V(14.7, 0, -49), V(1, 0, 0), 3.8, 1.7, 5.0); depthScrew.name = 'depthAdjustScrew';
    arm.add(overlayScrew, depthScrew);
    arm.add(pin(M, B1[0], B1[1], -9.4, 9.4, 1.1), pin(M, B2[0], B2[1], -9.4, 9.4, 1.1));
  }

  // ---- moving side: cup + flange, carried by doorMount ----
  const doorPivot = new THREE.Group(); doorPivot.name = 'doorPivot'; group.add(doorPivot);
  const doorMount = new THREE.Group(); doorMount.name = 'doorMount'; doorPivot.add(doorMount);
  doorMount.position.set(-A1[0], 0, -A1[1]);
  const cupG = new THREE.Group(); cupG.name = 'cup'; doorMount.add(cupG);
  {
    const cx = cfg.cupX, cr = cfg.cupR, cd = cfg.cupDepth, wh = cfg.windowHalf, aw = Math.asin(wh / cr);
    const wall = [[cr, -0.2], [cr, cd - 1.3], [cr - 0.9, cd]].map((p) => new THREE.Vector2(p[0], p[1]));
    const w = new THREE.Mesh(new THREE.LatheGeometry(wall, 64, 1.5 * Math.PI + aw, 2 * Math.PI - 2 * aw), M.cup);
    w.rotation.x = Math.PI / 2; w.position.set(cx, 0, 0); cupG.add(w);
    const b = new THREE.Mesh(new THREE.CircleGeometry(cr - 0.9, 48), M.cup); b.position.set(cx, 0, cd); cupG.add(b);
    // The cup's rim on the door face, open where the links come out.
    const ra = Math.asin(wh / (cr + 2.2));
    const rim = new THREE.Mesh(new THREE.RingGeometry(cr, cr + 2.2, 56, 1, Math.PI + ra, 2 * Math.PI - 2 * ra), M.cup);
    rim.rotation.x = Math.PI; rim.position.set(cx, 0, -0.35); cupG.add(rim);
    // The flange: a plate beside the cup, away from the door's edge so the link clears it, with
    // screws top and bottom and a raised octagonal boss round the cup's far side.
    const x0 = cx + 3.5, x1 = cx + 15.5;
    const f = rrect(new THREE.Shape(), x0, -30, x1, 30, 3.5);
    f.holes.push(circ(cx + 9.5, 22.5, 2.3), circ(cx + 9.5, -22.5, 2.3));
    const fl = new THREE.Mesh(ext(f, 1.3), M.metal); fl.position.z = -1.55; cupG.add(fl);
    const lip = new THREE.Shape(); const o = octagon(x0 + 1.2, -14.2, x1 - 1.6, 14.2, 4.6);
    lip.moveTo(o[0][0], o[0][1]); for (const [x, y] of o.slice(1)) lip.lineTo(x, y); lip.closePath();
    lip.holes.push(polyHole(octagon(x0 + 2.4, -13, x1 - 2.8, 13, 4)));
    const lm = new THREE.Mesh(ext(lip, 0.8), M.metal); lm.position.z = -2.6; cupG.add(lm);
    cupG.add(screw(M, V(cx + 9.5, 22.5, -1.8), V(0, 0, -1), 3.6, 1.5), screw(M, V(cx + 9.5, -22.5, -1.8), V(0, 0, -1), 3.6, 1.5));
    cupG.add(pin(M, A1[0], A1[1], -9.4, 9.4, 1.1), pin(M, A2[0], A2[1], -5.2, 5.2, 1.1));
    cupG.add(box(-7, 3, -9.6, -8, -1, 10, M.dark), box(-7, 3, 8, 9.6, -1, 10, M.dark));
  }

  // ---- links: the outer's two plates with the spring roller between them, and the inner ----
  const links = new THREE.Group(); links.name = 'links'; group.add(links);
  const outer = new THREE.Group(); outer.name = 'outerLink';
  for (const y of [5.6, -7.1]) outer.add(curvedLink(M, kin.L1, cfg.outer, cfg.linkHalf, y, y + 1.5));
  for (let i = 0; i < 11; i++) {
    const r = i % 2 === 0 ? 1.45 : 1.2; // small enough for the inner link to pass
    const c = new THREE.Mesh(new THREE.CylinderGeometry(r, r, 1, 20), M.metal);
    c.position.set(kin.L1, -5 + i, 0); outer.add(c);
  }
  const inner = curvedLink(M, kin.L2, cfg.inner, cfg.linkHalf, -4.2, 4.2); inner.name = 'innerLink';
  links.add(outer, inner);
  const aim = (m, p, q) => { m.position.set(p[0], 0, p[1]); m.rotation.y = -Math.atan2(q[1] - p[1], q[0] - p[0]); };

  let openDeg = 0;
  function setOpen(deg) {
    openDeg = Math.max(0, Math.min(kin.maxDeg, deg));
    const p = kin.pose(openDeg);
    doorPivot.position.set(p.a1[0], 0, p.a1[1]);
    doorPivot.rotation.y = -p.th; // the door's free end swings toward +z
    aim(outer, B1, p.a1); aim(inner, B2, p.a2);
  }
  setOpen(0);

  return {
    group, doorMount, setOpen, get openDeg() { return openDeg; }, maxDeg: kin.maxDeg,
    parts: { mountingPlate: plate, arm, cup: cupG, links },
    dispose() { group.traverse((o) => { if (o.geometry) o.geometry.dispose(); }); },
  };
}

// The shapes the inset hinge (clip-inset-hinge.js) is drawn with too.
export { V, defaultMaterials, rrect, circ, ext, box, onSide, screw, pin, bar };
