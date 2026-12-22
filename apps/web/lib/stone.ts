/**
 * Ray traced emerald. The stone is a convex solid described by its facet
 * planes, so light can be refracted in, reflected inside and refracted out
 * without a 3D library. Decoration only: it knows nothing about a report.
 */
type Ring = [halfWidth: number, halfHeight: number, cut: number, z: number];
type Vec = [number, number, number];

// Emerald cut from the table down to the keel.
const RINGS: Ring[] = [
  [0.8, 0.5, 0.22, 0.34],
  [1.02, 0.72, 0.31, 0.24],
  [1.2, 0.9, 0.4, 0.06],
  [1.2, 0.9, 0.4, -0.02],
  [0.98, 0.68, 0.3, -0.34],
  [0.62, 0.34, 0.15, -0.62],
  [0.3, 0.06, 0.02, -0.74],
];

/** The same cut stretched to the page, so its broken, bright rim frames the content. */
function pageRings(aspect: number): Ring[] {
  const girdle = RINGS[2]!;
  const [width, height] = [girdle[1] * aspect, girdle[1]];
  const scale = Math.min(1, aspect);
  return RINGS.map(([w, h, cut, z]) => [width - (girdle[0] - w) * scale, height - (girdle[1] - h) * scale, cut * scale, z * scale]);
}

function corners([w, h, c, z]: Ring): Vec[] {
  return [[-w + c, h, z], [w - c, h, z], [w, h - c, z], [w, -h + c, z], [w - c, -h, z], [-w + c, -h, z], [-w, -h + c, z], [-w, h - c, z]];
}

function facetPlanes(rings: Ring[]): number[] {
  const planes = [0, 0, 1, rings[0]![3], 0, 0, -1, -rings.at(-1)![3]];
  for (let i = 0; i + 1 < rings.length; i++) {
    const [upper, lower] = [corners(rings[i]!), corners(rings[i + 1]!)];
    for (let k = 0; k < 8; k++) {
      const [a, b, c] = [upper[k]!, upper[(k + 1) % 8]!, lower[k]!];
      const u = [b[0] - a[0], b[1] - a[1], b[2] - a[2]] as Vec;
      const v = [c[0] - a[0], c[1] - a[1], c[2] - a[2]] as Vec;
      const n: Vec = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]];
      const distance = n[0] * a[0] + n[1] * a[1] + n[2] * a[2];
      const scale = Math.sign(distance) / Math.hypot(...n);
      planes.push(n[0] * scale, n[1] * scale, n[2] * scale, distance * scale);
    }
  }
  return planes;
}

const VERTEX = "attribute vec2 p; void main() { gl_Position = vec4(p, 0.0, 1.0); }";
const fragment = (count: number) => `
precision highp float;
uniform vec2 size;
uniform vec2 light;
uniform mat3 turn;
uniform float backdrop;
uniform vec4 planes[${count}];

// A dark studio with a few softboxes. Everything the stone shows comes from here.
vec3 studio(vec3 d) {
  vec3 c = mix(vec3(0.015, 0.05, 0.04), vec3(0.16, 0.3, 0.25), smoothstep(-0.5, 1.0, d.y));
  vec3 key = normalize(vec3(-0.5 + light.x, 0.75 + light.y, 0.75));
  c += vec3(3.4, 3.8, 3.5) * smoothstep(0.86, 0.97, dot(d, key));
  c += vec3(1.1, 1.6, 1.4) * smoothstep(0.78, 0.98, dot(d, normalize(vec3(0.95, 0.1 - light.y, 0.5))));
  c += vec3(0.7, 1.5, 1.1) * smoothstep(0.6, 0.98, dot(d, normalize(vec3(-0.3, -0.7, -0.75))));
  c += vec3(0.8, 1.2, 1.0) * smoothstep(0.05, 0.0, abs(d.y - 0.32)) * smoothstep(0.1, 0.7, d.z);
  return c;
}

bool enter(vec3 o, vec3 d, out float t, out vec3 n) {
  float near = -1e4, far = 1e4;
  for (int i = 0; i < ${count}; i++) {
    float slope = dot(planes[i].xyz, d);
    float gap = planes[i].w - dot(planes[i].xyz, o);
    if (abs(slope) < 1e-6) { if (gap < 0.0) return false; continue; }
    float hit = gap / slope;
    if (slope < 0.0) { if (hit > near) { near = hit; n = planes[i].xyz; } }
    else far = min(far, hit);
  }
  t = near;
  return near < far && near > 0.0;
}

float leave(vec3 o, vec3 d, out vec3 n) {
  float far = 1e4;
  for (int i = 0; i < ${count}; i++) {
    float slope = dot(planes[i].xyz, d);
    if (slope < 1e-5) continue;
    float hit = (planes[i].w - dot(planes[i].xyz, o)) / slope;
    if (hit < far) { far = hit; n = planes[i].xyz; }
  }
  return max(far, 0.0);
}

float fresnel(float c) { return 0.05 + 0.95 * pow(1.0 - clamp(c, 0.0, 1.0), 5.0); }

void main() {
  vec2 uv = (2.0 * gl_FragCoord.xy - size) / size.y;
  float aspect = size.x / size.y;
  vec3 o, d;
  if (backdrop > 0.5) {
    o = vec3(0.0, 0.0, 3.0);
    d = normalize(vec3(uv * 0.255, -1.0));
  } else {
    o = vec3(0.0, 0.0, 5.0);
    d = normalize(vec3(uv * 0.225, -1.0));
  }
  vec3 go = o * turn, gd = d * turn; // v * M is transpose(M) * v
  float t; vec3 n;
  if (!enter(go, gd, t, n)) {
    gl_FragColor = backdrop > 0.5 ? vec4(0.012, 0.075, 0.055, 1.0) : vec4(0.0);
    return;
  }
  float f = fresnel(-dot(gd, n));
  vec3 color = f * studio(turn * reflect(gd, n));
  vec3 p = go + gd * t;
  vec3 ray = refract(gd, n, 1.0 / 1.58);
  vec3 left = vec3(1.0 - f);
  for (int bounce = 0; bounce < 6; bounce++) {
    float along = leave(p, ray, n);
    left *= exp(-along * vec3(1.9, 0.2, 0.75));
    p += ray * along;
    vec3 outside = refract(ray, -n, 1.58);
    if (dot(outside, outside) > 0.0) {
      float inner = fresnel(dot(outside, n));
      color += left * (1.0 - inner) * studio(turn * outside);
      left *= inner;
    }
    ray = reflect(ray, n);
  }
  color += left * vec3(0.02, 0.16, 0.1);
  color = 1.0 - exp(-color * 1.25);
  color = pow(color, vec3(1.0 / 2.2));
  if (backdrop > 0.5) {
    // Bright along the rim, calm in the middle where the text is.
    vec2 inset = (size - abs(2.0 * gl_FragCoord.xy - size)) / min(size.x, size.y);
    // Phones have almost no margin beside the text.
    float calm = aspect < 1.0 ? smoothstep(0.0, 0.09, inset.x) : smoothstep(0.1, 0.42, min(inset.x, inset.y));
    vec3 quiet = color * vec3(0.3, 0.42, 0.37) / (0.75 + 0.6 * color);
    color = mix(color * 0.92, quiet, calm);
  }
  gl_FragColor = vec4(color, 1.0);
}`;

export type StoneOptions = {
  /** Fill the page behind the content instead of showing one stone. */
  backdrop: boolean;
  /** Draw one frame and stop. */
  still: boolean;
};

/** Returns a stop function, or null when there is no hardware WebGL. */
export function drawStone(canvas: HTMLCanvasElement, { backdrop, still }: StoneOptions, speed: () => number): (() => void) | null {
  const planes = facetPlanes(RINGS);
  const gl = canvas.getContext("webgl", { alpha: !backdrop, antialias: false, failIfMajorPerformanceCaveat: true, powerPreference: "low-power" });
  if (!gl) return null;
  const program = gl.createProgram();
  for (const [type, source] of [[gl.VERTEX_SHADER, VERTEX], [gl.FRAGMENT_SHADER, fragment(planes.length / 4)]] as const) {
    const shader = gl.createShader(type)!;
    gl.shaderSource(shader, source);
    gl.compileShader(shader);
    gl.attachShader(program, shader);
  }
  gl.linkProgram(program);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) return null;
  gl.useProgram(program);
  gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
  gl.enableVertexAttribArray(0);
  gl.bindAttribLocation(program, 0, "p");
  gl.vertexAttribPointer(gl.getAttribLocation(program, "p"), 2, gl.FLOAT, false, 0, 0);
  const at = (name: string) => gl.getUniformLocation(program, name);
  const [size, light, turn] = [at("size"), at("light"), at("turn")];
  gl.uniform1f(at("backdrop"), backdrop ? 1 : 0);
  const facets = at("planes");
  gl.uniform4fv(facets, planes);

  // A software renderer would keep the processor busy for a decoration. Reading
  // a pixel back waits for the draw, so the second small frame shows real speed.
  [canvas.width, canvas.height] = [256, 160];
  gl.viewport(0, 0, 256, 160);
  gl.uniform2f(size, 256, 160);
  gl.uniformMatrix3fv(turn, false, [1, 0, 0, 0, 1, 0, 0, 0, 1]);
  let cost = 0;
  for (let i = 0; i < 2; i++) {
    const start = performance.now();
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array(4));
    cost = performance.now() - start;
  }
  const renderer = String(gl.getParameter(gl.getExtension("WEBGL_debug_renderer_info")?.UNMASKED_RENDERER_WEBGL ?? gl.RENDERER));
  if (cost > 15 || /swiftshader|llvmpipe|software|basic render/i.test(renderer)) return null;

  const pointer = { x: 0, y: 0 };
  const eased = { x: 0, y: 0, scroll: scrollY };
  let clock = 0;
  let last = 0;
  let frame = 0;
  let quality = 1;
  let slow = 0;

  function resize() {
    const density = (backdrop ? Math.min(devicePixelRatio, 1.25) : Math.max(devicePixelRatio, 2)) * quality;
    const [w, h] = [Math.round(canvas.clientWidth * density), Math.round(canvas.clientHeight * density)];
    if (canvas.width !== w || canvas.height !== h) {
      [canvas.width, canvas.height] = [w, h];
      if (backdrop && h) gl!.uniform4fv(facets, facetPlanes(pageRings(w / h)));
    }
  }
  function draw() {
    resize();
    if (!canvas.width || !canvas.height) return; // hidden on narrow phones
    const reach = backdrop ? 0.07 : 0.4;
    const a = eased.x * reach + Math.sin(clock * 0.31) * (backdrop ? 0.04 : 0.24);
    const b = eased.y * reach + Math.cos(clock * 0.23) * (backdrop ? 0.03 : 0.14) + (backdrop ? Math.sin(eased.scroll * 0.002) * 0.05 : 0);
    const [ca, sa, cb, sb] = [Math.cos(a), Math.sin(a), Math.cos(b), Math.sin(b)];
    gl!.viewport(0, 0, canvas.width, canvas.height);
    gl!.uniform2f(size, canvas.width, canvas.height);
    gl!.uniform2f(light, eased.x * 0.5 + Math.sin(clock * 0.4) * 0.15, -eased.y * 0.35);
    // Columns of rotateX(b) * rotateY(a).
    gl!.uniformMatrix3fv(turn, false, [ca, sb * sa, -cb * sa, 0, cb, sb, sa, -sb * ca, cb * ca]);
    gl!.drawArrays(gl!.TRIANGLES, 0, 3);
  }
  function loop(now: number) {
    frame = requestAnimationFrame(loop);
    const passed = now - last;
    // Thirty frames a second is enough for slow light and spares the battery.
    if (passed < 30) return;
    last = now;
    if (passed < 500) {
      slow = passed > 55 ? slow + 1 : Math.max(0, slow - 1);
      if (slow > 12) {
        // Keep the last frame when even a low resolution is too slow.
        if (quality < 0.4) return cancelAnimationFrame(frame);
        [quality, slow] = [quality * 0.75, 0];
      }
    }
    clock += (Math.min(passed, 100) / 1000) * speed();
    eased.x += (pointer.x - eased.x) * 0.06;
    eased.y += (pointer.y - eased.y) * 0.06;
    eased.scroll += (scrollY - eased.scroll) * 0.1;
    draw();
  }
  const move = (event: PointerEvent) => {
    pointer.x = (event.clientX / innerWidth) * 2 - 1;
    pointer.y = (event.clientY / innerHeight) * 2 - 1;
  };
  const visibility = () => {
    cancelAnimationFrame(frame);
    if (!document.hidden) frame = requestAnimationFrame(loop);
  };
  draw();
  if (still) {
    addEventListener("resize", draw);
    return () => removeEventListener("resize", draw);
  }
  addEventListener("pointermove", move, { passive: true });
  document.addEventListener("visibilitychange", visibility);
  visibility();
  return () => {
    cancelAnimationFrame(frame);
    removeEventListener("pointermove", move);
    document.removeEventListener("visibilitychange", visibility);
  };
}
