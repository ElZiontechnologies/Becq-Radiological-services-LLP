/* The sign-in panel's moving backdrop, after the "GrainGradient" shader (corners shape) of @paper-design/shaders:
   soft glows of the BECQ blue and greens drift in from the panel's corners over a pale ground, with a fine animated
   grain on top. The middle stays pale, so the wordmark reads on it. Plain WebGL, no library. Without WebGL the panel
   keeps its CSS gradient; with reduced motion one still frame is drawn. */

const VERT = `attribute vec2 p; void main() { gl_Position = vec4(p, 0.0, 1.0); }`;

const FRAG = `precision mediump float;
uniform vec2 res;
uniform float t;
uniform vec3 c0, c1, c2, c3, ground;

float hash(vec2 q) { return fract(sin(dot(q, vec2(12.9898, 78.233))) * 43758.5453); }

// One glow: full at its centre, gone by r, with a long soft shoulder.
float glow(vec2 uv, vec2 at, float r) {
  float d = length(uv - at) / r;
  return exp(-d * d * 1.5);
}

void main() {
  vec2 uv = gl_FragCoord.xy / res;
  vec2 a = vec2(res.x / res.y, 1.0);
  vec2 q = uv * a;
  // The four glows circle slowly round the corners.
  vec2 g0 = vec2(0.02 + 0.10 * sin(t * 0.31), 0.98 + 0.08 * cos(t * 0.27)) * a;
  vec2 g1 = vec2(0.98 + 0.08 * cos(t * 0.23), 0.04 + 0.10 * sin(t * 0.35)) * a;
  vec2 g2 = vec2(0.02 + 0.09 * cos(t * 0.29), 0.06 + 0.10 * sin(t * 0.21)) * a;
  vec2 g3 = vec2(0.96 + 0.09 * sin(t * 0.25), 0.96 + 0.08 * cos(t * 0.33)) * a;
  float w0 = glow(q, g0, 0.60 + 0.06 * sin(t * 0.4));
  float w1 = glow(q, g1, 0.62 + 0.06 * cos(t * 0.37));
  float w2 = glow(q, g2, 0.50 + 0.05 * sin(t * 0.45));
  float w3 = glow(q, g3, 0.48 + 0.05 * cos(t * 0.41));
  vec3 col = ground;
  col = mix(col, c0, w0);
  col = mix(col, c1, w1);
  col = mix(col, c2, w2 * 0.9);
  col = mix(col, c3, w3 * 0.9);
  // A soft pale halo behind the name in the middle, so the wordmark and tagline stay crisp.
  col = mix(col, ground, glow(q, vec2(0.5, 0.5) * a, 0.42) * 0.55);
  // A light grain, moving every frame, a touch stronger where the colour is.
  float n = hash(gl_FragCoord.xy + fract(t * 7.0) * 113.0) - 0.5;
  float ink = max(max(w0, w1), max(w2, w3));
  col += n * (0.015 + 0.035 * ink);
  gl_FragColor = vec4(col, 1.0);
}`;

const rgb = (hex) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255);

const COLORS = { c0: '#0254b7', c1: '#1fa377', c2: '#46d9a3', c3: '#5b8fe0', ground: '#f6f7f5' };

/** Mounts the backdrop as the first child of the panel. Returns { resume }, or null without WebGL. */
export function mountGlow(panel) {
  const canvas = document.createElement('canvas');
  canvas.className = 'lg-glow';
  canvas.setAttribute('aria-hidden', 'true');
  const gl = canvas.getContext('webgl', { antialias: false, premultipliedAlpha: false, preserveDrawingBuffer: false });
  if (!gl) return null;

  const shader = (type, src) => {
    const s = gl.createShader(type);
    gl.shaderSource(s, src);
    gl.compileShader(s);
    return gl.getShaderParameter(s, gl.COMPILE_STATUS) ? s : null;
  };
  const vs = shader(gl.VERTEX_SHADER, VERT);
  const fs = shader(gl.FRAGMENT_SHADER, FRAG);
  if (!vs || !fs) return null;
  const prog = gl.createProgram();
  gl.attachShader(prog, vs);
  gl.attachShader(prog, fs);
  gl.linkProgram(prog);
  if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) return null;
  gl.useProgram(prog);

  gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
  const loc = gl.getAttribLocation(prog, 'p');
  gl.enableVertexAttribArray(loc);
  gl.vertexAttribPointer(loc, 2, gl.FLOAT, false, 0, 0);
  const u = (name) => gl.getUniformLocation(prog, name);
  Object.entries(COLORS).forEach(([name, hex]) => gl.uniform3fv(u(name), rgb(hex)));
  const uRes = u('res');
  const uT = u('t');

  panel.prepend(canvas);
  const still = matchMedia('(prefers-reduced-motion: reduce)');
  const start = performance.now() - 40000; // start mid-drift, not with every glow at its first position

  const fit = () => {
    const dpr = Math.min(devicePixelRatio || 1, 1.5);
    const w = Math.max(1, Math.round(canvas.clientWidth * dpr));
    const h = Math.max(1, Math.round(canvas.clientHeight * dpr));
    if (canvas.width !== w || canvas.height !== h) {
      canvas.width = w;
      canvas.height = h;
      gl.viewport(0, 0, w, h);
    }
    gl.uniform2f(uRes, w, h);
  };
  const draw = (now) => {
    fit();
    gl.uniform1f(uT, (now - start) / 1000);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
  };

  let frame = 0;
  const loop = (now) => {
    // Only while the sign-in page is on screen and the tab is visible.
    if (!canvas.isConnected || !canvas.offsetParent || document.hidden) { frame = 0; return; }
    draw(now);
    frame = still.matches ? 0 : requestAnimationFrame(loop);
  };
  const resume = () => { if (!frame) frame = requestAnimationFrame(loop); };
  new ResizeObserver(() => { if (!frame) draw(performance.now()); }).observe(canvas);
  document.addEventListener('visibilitychange', () => { if (!document.hidden) resume(); });
  resume();
  return { resume };
}
