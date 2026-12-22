// Woodshop: the Blum CLIP 100° INSET hinge (71M2750, Home Depot model # BP71M27521180), for a door
// that sits inside the opening of a frameless cabinet. Same frame, API and materials as
// createClipHinge; see HINGE_SPEC.md ("The inset hinge").
//
// Unlike the overlay hinge its motion is not faked: the door rides a true four-bar linkage. Blum
// doesn't publish its pins, so these were searched for: over the whole swing the door clears the
// side and the arm, and both links stay inside the cup's bore and under the arm's top.
import * as THREE from 'three';
import { V, defaultMaterials, rrect, circ, ext, box, onSide, screw, pin, bar } from './clip-hinge-look.js';

export const BLUM_CLIP_100_INSET = {
  model: 'Blum CLIP 100° inset, model # BP71M27521180',
  gap: 1.5, // door edge to the side's inner face
  door: 19.05, // the thickest door it is made for
  // Four-bar pins in the xz plane: B in the arm, A in the cup (closed pose).
  B1: [35.9545, -7.8404], // outer link, the arm's nose
  B2: [35.9087, -15.8433], // inner link, behind it
  A1: [16.6244, 5.2661],
  A2: [15.8838, 1.2],
  cupX: 24, // the cup's centre: 1.5 gap + 5 to the bore + 17.5
  cupR: 17.5,
  cupDepth: 10.5,
  flange: [23.5, 43.5], // the flange plate across the door, 20 wide
  flangeHalf: 28.5, // and 57 long
  flangeHeight: 3.2,
  rim: 20.2, // radius of the rim that joins the flange round the cup
  notch: 9.6, // half the gap in that rim, on the door-edge side, where the links come out
  mouth: 34.6, // the flange's opening is the bore, cut off straight here
  plateScrew: -38.5, // the mounting plate's screws: 37 mm + door + 1.5 mm back from the front edge
  maxDeg: 100,
  // The arm from the side, (x, z): its closed top from the tail over the crank to the nose, then
  // back along its open underside.
  top: [[14.5, -72], [14.5, -30], [32.5, -21.5], [37.2, -18.5], [38, -17], [38, -9.5], [37.2, -5.4], [35, -3.9]],
  under: [[31, -3.9], [28, -8], [20, -19], [9, -24.5], [4, -29], [3.6, -72]],
};

/** The linkage: `pose(deg)` gives both cup pins with the door turned `deg` from closed. */
export function solveInsetLinkage(cfg = BLUM_CLIP_100_INSET) {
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

/** Builds the hinge; the same contract as createBlumClipHinge. */
export function createClipInsetHinge(cfg = BLUM_CLIP_100_INSET, materials = defaultMaterials()) {
  const M = materials;
  const { B1, B2, A1, A2 } = cfg;
  const kin = solveInsetLinkage(cfg);
  const group = new THREE.Group(); group.name = 'BlumClipHinge';

  // ---- mounting plate: a wing each side of the arm, each with one screw in a height slot ----
  const plate = new THREE.Group(); plate.name = 'mountingPlate'; group.add(plate);
  {
    const u = -cfg.plateScrew;
    const s = rrect(new THREE.Shape(), u - 9.5, -25, u + 9.5, 25, 4);
    for (const v of [16.5, -16.5]) {
      const slot = new THREE.Path();
      slot.absarc(u, v + 2, 2.4, 0, Math.PI, false); slot.absarc(u, v - 2, 2.4, Math.PI, 2 * Math.PI, false);
      slot.closePath(); s.holes.push(slot);
      plate.add(screw(M, V(2.2, v, -u), V(1, 0, 0), 3.7, 1.6));
    }
    plate.add(onSide(s, 0.25, 1.7, M.metal));
    plate.add(box(2, 3.8, -7.5, 7.5, -68, -28, M.dark)); // the raised rail the arm clips onto
  }

  // ---- arm: a box channel cranked 18 mm, its nose holding both links' pins ----
  const arm = new THREE.Group(); arm.name = 'arm'; group.add(arm);
  {
    const outline = [...cfg.top, ...cfg.under];
    const s = new THREE.Shape();
    s.moveTo(outline[0][0], outline[0][1]); for (const [x, z] of outline.slice(1)) s.lineTo(x, z); s.closePath();
    for (const y of [9, -7.8]) {
      const m = new THREE.Mesh(new THREE.ExtrudeGeometry(s, { depth: 1.2, bevelEnabled: false }), M.metal);
      m.rotation.x = Math.PI / 2; m.position.y = y; arm.add(m);
    }
    // The flat of the top: front screw, oval window, spiral depth screw in its recess.
    const t = rrect(new THREE.Shape(), 30, -9, 72, 9, 0.6);
    const oval = (cx, rx, ry) => { const p = new THREE.Path(); p.absellipse(cx, 0, rx, ry, 0, Math.PI * 2, true); return p; };
    t.holes.push(circ(35, 0, 2.6), oval(44.5, 3.8, 3), oval(57, 5.6, 4.6));
    const flat = onSide(t, 13.3, 0.95, M.metal); arm.add(flat);
    arm.add(box(9, 11, -5, 5, -66, -37, M.dark)); // the dark seen through the openings
    // Over the crank to the nose, where it stops short of the links' knuckles and leaves them showing.
    const over = [...cfg.top.slice(1, 5), [cfg.top[4][0], B1[1] - 2.6]];
    for (let i = 0; i + 1 < over.length; i++) {
      const [p, q] = [over[i], over[i + 1]];
      const dx = q[0] - p[0], dz = q[1] - p[1], L = Math.hypot(dx, dz);
      // Laid inside the outline: the way in from the top is to its right, going to the nose.
      const m = new THREE.Mesh(new THREE.BoxGeometry(L, 18, 0.8), M.metal);
      m.position.set((p[0] + q[0]) / 2 - 0.4 * dz / L, 0, (p[1] + q[1]) / 2 + 0.4 * dx / L);
      m.rotation.y = -Math.atan2(dz, dx); arm.add(m);
    }
    arm.add(box(3.6, 14.5, -9, 9, -73, -72, M.metal)); // end cap
    const overlayScrew = screw(M, V(13.2, 0, -35), V(1, 0, 0), 3.4, 1.7); overlayScrew.name = 'overlayAdjustScrew';
    const depthScrew = screw(M, V(12.6, 0, -57), V(1, 0, 0), 3.6, 1.8, 4.2); depthScrew.name = 'depthAdjustScrew';
    arm.add(overlayScrew, depthScrew);
    arm.add(pin(M, B1[0], B1[1], -9.5, 9.5, 1.3), pin(M, B2[0], B2[1], -9.5, 9.5, 1.3));
  }

  // ---- moving side: cup + flange, carried by doorMount ----
  const doorPivot = new THREE.Group(); doorPivot.name = 'doorPivot'; group.add(doorPivot);
  const doorMount = new THREE.Group(); doorMount.name = 'doorMount'; doorPivot.add(doorMount);
  doorMount.position.set(-A1[0], 0, -A1[1]);
  const cupG = new THREE.Group(); cupG.name = 'cup'; doorMount.add(cupG);
  {
    const cx = cfg.cupX, cr = cfg.cupR, cd = cfg.cupDepth;
    const wall = [[cr, 0], [cr, cd - 1.3], [cr - 0.9, cd]].map((p) => new THREE.Vector2(p[0], p[1]));
    const w = new THREE.Mesh(new THREE.LatheGeometry(wall, 64), M.cup);
    w.rotation.x = Math.PI / 2; w.position.x = cx; cupG.add(w);
    const b = new THREE.Mesh(new THREE.CircleGeometry(cr - 0.9, 48), M.cup); b.position.set(cx, 0, cd); cupG.add(b);
    // One stamping: a plate across the door with a rim round the cup, open over the bore as far as
    // the plate's straight edge, and notched where the links come out.
    const [x0, x1] = cfg.flange, H = cfg.flangeHalf, r = 4, R = cfg.rim, a = Math.acos((x0 - cx) / R);
    const o = Math.acos((cfg.mouth - cx) / cr), nR = Math.asin(cfg.notch / R), nr = Math.asin(cfg.notch / cr);
    const s = new THREE.Shape();
    s.moveTo(x0 + r, H); s.lineTo(x1 - r, H); s.quadraticCurveTo(x1, H, x1, H - r); s.lineTo(x1, -H + r);
    s.quadraticCurveTo(x1, -H, x1 - r, -H); s.lineTo(x0 + r, -H); s.quadraticCurveTo(x0, -H, x0, -H + r);
    s.lineTo(x0, -R * Math.sin(a)); s.absarc(cx, 0, R, -a, -Math.PI + nR, true);
    s.absarc(cx, 0, cr, -Math.PI + nr, -o, false); s.absarc(cx, 0, cr, o, Math.PI - nr, false);
    s.absarc(cx, 0, R, Math.PI - nR, a, true); s.lineTo(x0, H - r);
    s.quadraticCurveTo(x0, H, x0 + r, H);
    s.holes.push(circ(cx + 9.5, 22.5, 2.3), circ(cx + 9.5, -22.5, 2.3));
    const fl = new THREE.Mesh(new THREE.ExtrudeGeometry(s, { depth: 1.5, bevelEnabled: false, curveSegments: 40 }), M.metal);
    fl.position.z = -1.5; cupG.add(fl);
    // The plate is stamped up along the opening's straight edge, to the flange's full height.
    const h = cfg.flangeHeight, ridge = rrect(new THREE.Shape(), cfg.mouth, -14.5, x1 - 1.5, 14.5, 3);
    ridge.holes.push(rrect(new THREE.Path(), cfg.mouth + 1.6, -12.9, x1 - 3.1, 12.9, 1.6));
    const rm = new THREE.Mesh(new THREE.ExtrudeGeometry(ridge, { depth: h - 1.5, bevelEnabled: false }), M.metal);
    rm.position.z = -h; cupG.add(rm);
    for (const y of [22.5, -22.5]) cupG.add(screw(M, V(cx + 9.5, y, -1.5), V(0, 0, -1), 3.6, 1.5));
    cupG.add(pin(M, A1[0], A1[1], -8.6, 8.6, 1.2), pin(M, A2[0], A2[1], -8.6, 8.6, 1.2));
  }

  // ---- links: the outer's two plates, joined where the inner never crosses, and the inner ----
  const links = new THREE.Group(); links.name = 'links'; group.add(links);
  const outer = new THREE.Group(); outer.name = 'outerLink';
  outer.add(bar(M, kin.L1, 3, 5.6, 7.1), bar(M, kin.L1, 3, -7.1, -5.6));
  const web = box(1.6, kin.L1 * 0.4, -7.1, 7.1, -0.5, 0.5, M.link);
  web.position.z = -1.3; outer.add(web);
  const inner = bar(M, kin.L2, 3, -4.2, 4.2); inner.name = 'innerLink';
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
