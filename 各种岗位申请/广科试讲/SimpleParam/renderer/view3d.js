import * as THREE from "three";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";
import { Line2 } from "three/addons/lines/Line2.js";
import { LineGeometry } from "three/addons/lines/LineGeometry.js";
import { LineMaterial } from "three/addons/lines/LineMaterial.js";
import { CHECKER_CELLS, CHECKER_LIM } from "./core/tutte.js";

THREE.ColorManagement.enabled = false;

const BG = 0xe8e8e8;
const INITIAL_ELEV = 18.0;
const INITIAL_AZIM = -70.0;
const FIT_RATIO = 0.88;

/** 3D 三角网格边的屏幕空间粗细（像素）。 */
const EDGE_WIDTH = 0.6;

const VERTEX_SHADER = /* glsl */ `
  attribute vec3 barycentric;
  attribute vec3 smoothNormal;
  uniform float uSmooth;
  varying vec3 vNormal;
  varying vec2 vUv;
  varying vec3 vBary;
  void main() {
    vNormal = normalize(mix(normal, smoothNormal, uSmooth));
    vUv = uv;
    vBary = barycentric;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;

const FRAGMENT_SHADER = /* glsl */ `
  uniform float uUseUV;
  uniform float uSmooth;
  uniform float uCells;
  uniform float uLim;
  uniform vec3 uLight;
  uniform float uEdgeWidth;
  varying vec3 vNormal;
  varying vec2 vUv;
  varying vec3 vBary;
  void main() {
    float ndl = abs(dot(normalize(vNormal), normalize(uLight)));
    float shade = 0.64 + 0.36 * smoothstep(0.0, 1.0, ndl);
    float gray;
    if (uUseUV > 0.5) {
      // 低对比灰白棋盘：既能看出棋盘格，又保持参考图那种白/浅灰分面观感
      vec2 c = floor((vUv + uLim) / (2.0 * uLim) * uCells);
      float white = mod(c.x + c.y, 2.0) < 0.5 ? 1.0 : 0.0;
      gray = mix(0.72, 1.0, white) * shade;
    } else {
      gray = shade;
    }

    // 三角形重心坐标 → 到最近边的屏幕像素距离：
    // fwidth 给出每像素的重心坐标变化量，据此换算出恒定像素宽度的网格边，
    // 不会因三角形投影变小而把网格边撑粗。直接在面片着色阶段完成，
    // 因此不存在与面片之间的 z-fighting。
    vec3 d = max(fwidth(vBary), vec3(1e-6));
    vec3 px = vBary / d;
    float dist = min(min(px.x, px.y), px.z);
    float core = (1.0 - smoothstep(uEdgeWidth - 0.5, uEdgeWidth + 0.5, dist)) * (1.0 - uSmooth);

    gray = mix(gray, 0.16, core * 0.82);

    gl_FragColor = vec4(vec3(gray), 1.0);
  }
`;

export class View3D {
  constructor(container) {
    this.container = container;
    this.radius = 1;
    this.center = new THREE.Vector3();
    this.mesh = null;
    this.geometry = null;
    this.tris = null;
    this.uv = null;
    this.boundaryLine = null;
    this.lineMaterial = null;

    this.renderer = new THREE.WebGLRenderer({ antialias: true });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    this.renderer.setClearColor(BG, 1);
    this.renderer.outputColorSpace = THREE.LinearSRGBColorSpace;
    container.appendChild(this.renderer.domElement);

    this.scene = new THREE.Scene();
    this.camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0.01, 100);
    this.camera.up.set(0, 0, 1);

    this.controls = new OrbitControls(this.camera, this.renderer.domElement);
    this.controls.enableDamping = true;
    this.controls.dampingFactor = 0.12;
    this.controls.enablePan = false;
    this.controls.rotateSpeed = 0.85;
    this.controls.zoomSpeed = 0.8;
    this.controls.minPolarAngle = 0.06;
    this.controls.maxPolarAngle = Math.PI - 0.06;
    this.controls.target.set(0, 0, 0);

    this.smooth = false;
    this.showBoundary = true;
    this.material = new THREE.ShaderMaterial({
      uniforms: {
        uUseUV: { value: 0 },
        uSmooth: { value: 0 },
        uCells: { value: CHECKER_CELLS },
        uLim: { value: CHECKER_LIM },
        uLight: { value: new THREE.Vector3(0, -1, 0) },
        uEdgeWidth: { value: EDGE_WIDTH },
      },
      vertexShader: VERTEX_SHADER,
      fragmentShader: FRAGMENT_SHADER,
      side: THREE.DoubleSide,
      polygonOffset: true,
      polygonOffsetFactor: 1,
      polygonOffsetUnits: 1,
    });

    this.resizeObserver = new ResizeObserver(() => this.onResize());
    this.resizeObserver.observe(container);
    this.onResize();
    this.resetView();

    this._tick = () => {
      this.controls.update();
      this.updateLight();
      this.renderer.render(this.scene, this.camera);
      this._raf = requestAnimationFrame(this._tick);
    };
    this._raf = requestAnimationFrame(this._tick);
  }

  initialDirection() {
    const el = THREE.MathUtils.degToRad(INITIAL_ELEV);
    const az = THREE.MathUtils.degToRad(INITIAL_AZIM);
    return new THREE.Vector3(
      Math.cos(el) * Math.cos(az),
      Math.cos(el) * Math.sin(az),
      Math.sin(el)
    ).normalize();
  }

  onResize() {
    const w = this.container.clientWidth;
    const h = this.container.clientHeight;
    if (w === 0 || h === 0) return;
    this.renderer.setSize(w, h);
    this.updateFrustum(w, h);
  }

  updateFrustum(w, h) {
    if (this.lineMaterial) this.lineMaterial.resolution.set(w, h);
    const aspect = w / h;
    const halfMin = this.radius / FIT_RATIO;
    let halfW;
    let halfH;
    if (aspect >= 1) {
      halfH = halfMin;
      halfW = halfMin * aspect;
    } else {
      halfW = halfMin;
      halfH = halfMin / aspect;
    }
    this.camera.left = -halfW;
    this.camera.right = halfW;
    this.camera.top = halfH;
    this.camera.bottom = -halfH;
    this.camera.updateProjectionMatrix();
  }

  resetView() {
    const dist = Math.max(this.radius, 1e-6) * 4;
    this.camera.position
      .copy(this.initialDirection())
      .multiplyScalar(dist);
    this.camera.up.set(0, 0, 1);
    this.camera.zoom = 1;
    this.camera.near = Math.max(this.radius, 1e-6) * 0.01;
    this.camera.far = Math.max(this.radius, 1e-6) * 20;
    this.camera.updateProjectionMatrix();
    this.controls.target.set(0, 0, 0);
    this.controls.update();
  }

  clear() {
    if (this.mesh) {
      this.scene.remove(this.mesh);
      this.mesh = null;
    }
    if (this.geometry) {
      this.geometry.dispose();
      this.geometry = null;
    }
    if (this.boundaryLine) {
      this.scene.remove(this.boundaryLine);
      this.boundaryLine.geometry.dispose();
      this.boundaryLine = null;
    }
    if (this.lineMaterial) {
      this.lineMaterial.dispose();
      this.lineMaterial = null;
    }
    this.tris = null;
    this.uv = null;
  }

  setMesh(verts, tris, boundary) {
    this.clear();

    const min = [Infinity, Infinity, Infinity];
    const max = [-Infinity, -Infinity, -Infinity];
    for (const v of verts) {
      for (let k = 0; k < 3; k++) {
        if (v[k] < min[k]) min[k] = v[k];
        if (v[k] > max[k]) max[k] = v[k];
      }
    }
    const center = [
      (min[0] + max[0]) / 2,
      (min[1] + max[1]) / 2,
      (min[2] + max[2]) / 2,
    ];
    let radius = 0;
    for (const v of verts) {
      const dx = v[0] - center[0];
      const dy = v[1] - center[1];
      const dz = v[2] - center[2];
      const r = Math.sqrt(dx * dx + dy * dy + dz * dz);
      if (r > radius) radius = r;
    }
    this.radius = Math.max(radius, 1e-12);
    this.center.set(center[0], center[1], center[2]);

    const n = tris.length;
    const positions = new Float32Array(n * 9);
    const normals = new Float32Array(n * 9);
    const uvs = new Float32Array(n * 6);
    // 重心坐标：用于在片元着色阶段画出等宽的三角网格边
    const barycentric = new Float32Array(n * 9);
    // 顶点法线累加（未归一化的叉积 = 面积加权），用于平滑着色
    const vnAcc = new Float64Array(verts.length * 3);
    for (let t = 0; t < n; t++) {
      const [a, b, c] = tris[t];
      const p0 = [
        verts[a][0] - center[0],
        verts[a][1] - center[1],
        verts[a][2] - center[2],
      ];
      const p1 = [
        verts[b][0] - center[0],
        verts[b][1] - center[1],
        verts[b][2] - center[2],
      ];
      const p2 = [
        verts[c][0] - center[0],
        verts[c][1] - center[1],
        verts[c][2] - center[2],
      ];
      const ux = p1[0] - p0[0];
      const uy = p1[1] - p0[1];
      const uz = p1[2] - p0[2];
      const vx = p2[0] - p0[0];
      const vy = p2[1] - p0[1];
      const vz = p2[2] - p0[2];
      let nx = uy * vz - uz * vy;
      let ny = uz * vx - ux * vz;
      let nz = ux * vy - uy * vx;
      const len = Math.hypot(nx, ny, nz);
      const fx = nx;
      const fy = ny;
      const fz = nz;
      for (const vi of [a, b, c]) {
        vnAcc[vi * 3] += fx;
        vnAcc[vi * 3 + 1] += fy;
        vnAcc[vi * 3 + 2] += fz;
      }
      if (len > 1e-12) {
        nx /= len;
        ny /= len;
        nz /= len;
      } else {
        nx = ny = nz = 0;
      }
      const base = t * 9;
      for (let k = 0; k < 3; k++) {
        const p = k === 0 ? p0 : k === 1 ? p1 : p2;
        positions[base + k * 3] = p[0];
        positions[base + k * 3 + 1] = p[1];
        positions[base + k * 3 + 2] = p[2];
        normals[base + k * 3] = nx;
        normals[base + k * 3 + 1] = ny;
        normals[base + k * 3 + 2] = nz;
        barycentric[base + k * 3] = k === 0 ? 1 : 0;
        barycentric[base + k * 3 + 1] = k === 1 ? 1 : 0;
        barycentric[base + k * 3 + 2] = k === 2 ? 1 : 0;
      }
    }

    // 每个顶点的平滑法线（归一化面积加权和），按三角形角点展开
    const smoothNormals = new Float32Array(n * 9);
    const vnUnit = new Float64Array(verts.length * 3);
    for (let vi = 0; vi < verts.length; vi++) {
      const x = vnAcc[vi * 3];
      const y = vnAcc[vi * 3 + 1];
      const z = vnAcc[vi * 3 + 2];
      const l = Math.hypot(x, y, z);
      if (l > 1e-12) {
        vnUnit[vi * 3] = x / l;
        vnUnit[vi * 3 + 1] = y / l;
        vnUnit[vi * 3 + 2] = z / l;
      }
    }
    for (let t = 0; t < n; t++) {
      const tri = tris[t];
      const base = t * 9;
      for (let k = 0; k < 3; k++) {
        const vi = tri[k];
        smoothNormals[base + k * 3] = vnUnit[vi * 3];
        smoothNormals[base + k * 3 + 1] = vnUnit[vi * 3 + 1];
        smoothNormals[base + k * 3 + 2] = vnUnit[vi * 3 + 2];
      }
    }

    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute("position", new THREE.BufferAttribute(positions, 3));
    geometry.setAttribute("normal", new THREE.BufferAttribute(normals, 3));
    geometry.setAttribute(
      "smoothNormal",
      new THREE.BufferAttribute(smoothNormals, 3)
    );
    geometry.setAttribute("barycentric", new THREE.BufferAttribute(barycentric, 3));
    this.uvAttribute = new THREE.BufferAttribute(uvs, 2);
    geometry.setAttribute("uv", this.uvAttribute);
    this.geometry = geometry;
    this.tris = tris;

    this.mesh = new THREE.Mesh(geometry, this.material);
    this.mesh.frustumCulled = false;
    this.scene.add(this.mesh);

    if (boundary && boundary.length > 0) {
      const loop = [];
      for (const idx of boundary) {
        const v = verts[idx];
        loop.push(v[0] - center[0], v[1] - center[1], v[2] - center[2]);
      }
      loop.push(
        verts[boundary[0]][0] - center[0],
        verts[boundary[0]][1] - center[1],
        verts[boundary[0]][2] - center[2]
      );
      const lineGeometry = new LineGeometry();
      lineGeometry.setPositions(loop);
      this.lineMaterial = new LineMaterial({
        color: 0xdc143c,
        linewidth: 1.8,
        depthTest: true,
      });
      this.boundaryLine = new Line2(lineGeometry, this.lineMaterial);
      this.boundaryLine.computeLineDistances();
      this.boundaryLine.frustumCulled = false;
      this.boundaryLine.renderOrder = 2;
      this.boundaryLine.visible = this.showBoundary;
      this.scene.add(this.boundaryLine);
    }

    const w = this.container.clientWidth;
    const h = this.container.clientHeight;
    if (w && h) this.updateFrustum(w, h);
    this.mesh.visible = true;
  }

  setSmooth(enabled) {
    this.smooth = !!enabled;
    this.material.uniforms.uSmooth.value = this.smooth ? 1 : 0;
  }

  setBoundaryVisible(enabled) {
    this.showBoundary = !!enabled;
    if (this.boundaryLine) this.boundaryLine.visible = this.showBoundary;
  }

  setUV(uv) {
    this.uv = uv;
    if (!this.geometry || !this.tris) return;
    if (!uv) {
      this.material.uniforms.uUseUV.value = 0;
      return;
    }
    const arr = this.uvAttribute.array;
    for (let t = 0; t < this.tris.length; t++) {
      const tri = this.tris[t];
      for (let k = 0; k < 3; k++) {
        const p = uv[tri[k]];
        arr[t * 6 + k * 2] = p[0];
        arr[t * 6 + k * 2 + 1] = p[1];
      }
    }
    this.uvAttribute.needsUpdate = true;
    this.material.uniforms.uUseUV.value = 1;
  }

  updateLight() {
    const d = this.camera.position.clone().normalize();
    const right = new THREE.Vector3(0, 0, 1).cross(d);
    if (right.lengthSq() < 1e-12) right.set(1, 0, 0);
    right.normalize();
    const up = d.clone().cross(right);
    const light = d
      .clone()
      .addScaledVector(right, 0.45)
      .addScaledVector(up, 0.4)
      .normalize();
    this.material.uniforms.uLight.value.copy(light);
  }
}
