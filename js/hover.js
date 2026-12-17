import * as THREE from 'three';

const BORDER_OFFSETS = [
  [2.5, 0],
  [-2.5, 0],
  [0, 2.5],
  [0, -2.5],
];

/**
 * Create a unified 3D + label pointer picker with zero label-interception lag.
 * Checks exact 3D mesh hits first, then a 2.5px border grace around meshes,
 * then visible label rectangles (frontmost by camera distance).
 */
export function createPicker({ renderer, camera, scene, pickables, nodes, labelFor }) {
  const ray = new THREE.Raycaster();
  const ndc = new THREE.Vector2();

  const raycastAt = (x, y, rect) => {
    ndc.set(((x - rect.left) / rect.width) * 2 - 1, -((y - rect.top) / rect.height) * 2 + 1);
    ray.setFromCamera(ndc, camera);
    return ray.intersectObjects(pickables, false)[0] || null;
  };

  const labelAt = (x, y) => {
    let best = null;
    let bestDist = Infinity;
    for (const n of nodes) {
      const el = labelFor.get(n);
      if (!el || el.style.visibility === 'hidden') continue;
      const r = el.getBoundingClientRect();
      if (!r.width || !r.height) continue;
      if (x < r.left - 2 || x > r.right + 2 || y < r.top - 2 || y > r.bottom + 2) continue;
      const d = camera.position.distanceToSquared(n.pos);
      if (d < bestDist) {
        bestDist = d;
        best = n;
      }
    }
    return best;
  };

  return function pickNode(clientX, clientY) {
    const rect = renderer.domElement.getBoundingClientRect();
    if (!rect.width || !rect.height) return null;
    if (clientX < rect.left || clientX > rect.right || clientY < rect.top || clientY > rect.bottom) return null;

    camera.updateMatrixWorld();
    scene.updateMatrixWorld();

    const exact = raycastAt(clientX, clientY, rect);
    if (exact) return exact.object.userData.node;

    let closest = null;
    for (const [dx, dy] of BORDER_OFFSETS) {
      const hit = raycastAt(clientX + dx, clientY + dy, rect);
      if (hit && (!closest || hit.distance < closest.distance)) closest = hit;
    }
    if (closest) return closest.object.userData.node;

    return labelAt(clientX, clientY);
  };
}
