// Renders small pictures of assets for the library and the piece list.

import * as THREE from 'three';

let ctx = null;

function setup(size) {
  const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, preserveDrawingBuffer: true });
  renderer.setSize(size, size);
  renderer.setPixelRatio(1);
  const scene = new THREE.Scene();
  scene.add(new THREE.HemisphereLight('#ffffff', '#555048', 1.6));
  const sun = new THREE.DirectionalLight('#ffffff', 2);
  sun.position.set(3, 5, 4);
  scene.add(sun);
  const camera = new THREE.PerspectiveCamera(30, 1, 0.01, 1000);
  return { renderer, scene, camera, size };
}

// Draw one object (built by the caller) and return a PNG data URL.
export function renderThumbnail(obj, size = 112) {
  if (!ctx || ctx.size !== size) ctx = setup(size);
  const { renderer, scene, camera } = ctx;
  const holder = new THREE.Group();
  holder.add(obj);
  holder.rotation.y = -0.5;
  scene.add(holder);
  holder.updateMatrixWorld(true);
  const box = new THREE.Box3().setFromObject(holder);
  const sphere = box.isEmpty() ? new THREE.Sphere(new THREE.Vector3(), 1) : box.getBoundingSphere(new THREE.Sphere());
  const dist = (sphere.radius / Math.sin((camera.fov * Math.PI) / 360)) * 0.8;
  const dir = new THREE.Vector3(0, 0.55, 1).normalize();
  camera.position.copy(sphere.center).addScaledVector(dir, dist);
  camera.near = Math.max(0.01, dist / 100);
  camera.far = dist * 10;
  camera.updateProjectionMatrix();
  camera.lookAt(sphere.center);
  renderer.render(scene, camera);
  const url = renderer.domElement.toDataURL('image/png');
  scene.remove(holder);
  return url;
}
