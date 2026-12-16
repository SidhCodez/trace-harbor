/* Trace Harbor — ambient WebGL gradient
   Vanilla adaptation of the AnimatedGradient shader, tuned to the site palette. */

(() => {
  "use strict";

  const canvas = document.getElementById("ambient-canvas");
  const container = canvas ? canvas.parentElement : null;
  if (!canvas || !container) return;

  const CONFIG = {
    color1: "#040a15",
    color2: "#22a9a4",
    color3: "#ff9d74",
    rotation: -28,
    proportion: 42,
    scale: 0.55,
    speed: 14,
    distortion: 9,
    swirl: 62,
    swirlIterations: 7,
    softness: 80,
    offset: -180,
    shape: "Edge",
    shapeSize: 50,
  };

  const SHAPES = { Checks: 0, Stripes: 1, Edge: 2 };
  const reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;

  const gl = canvas.getContext("webgl2", {
    premultipliedAlpha: true,
    alpha: true,
    antialias: true,
  });

  // The CSS fallback behind the canvas keeps the page usable without WebGL2.
  if (!gl) {
    container.classList.add("gradient-fallback");
    return;
  }

  const vertexShaderSource = `#version 300 es
  in vec4 a_position;
  void main() {
    gl_Position = a_position;
  }`;

  const fragmentShaderSource = `#version 300 es
  precision highp float;

  uniform float u_time;
  uniform float u_pixelRatio;
  uniform vec2 u_resolution;

  uniform float u_scale;
  uniform float u_rotation;
  uniform vec4 u_color1;
  uniform vec4 u_color2;
  uniform vec4 u_color3;
  uniform float u_proportion;
  uniform float u_softness;
  uniform float u_shape;
  uniform float u_shapeScale;
  uniform float u_distortion;
  uniform float u_swirl;
  uniform float u_swirlIterations;

  out vec4 fragColor;

  #define TWO_PI 6.28318530718
  #define PI 3.14159265358979323846

  vec2 rotate(vec2 uv, float th) {
    return mat2(cos(th), sin(th), -sin(th), cos(th)) * uv;
  }

  float random(vec2 st) {
    return fract(sin(dot(st.xy, vec2(12.9898, 78.233))) * 43758.5453123);
  }

  float noise(vec2 st) {
    vec2 i = floor(st);
    vec2 f = fract(st);
    float a = random(i);
    float b = random(i + vec2(1.0, 0.0));
    float c = random(i + vec2(0.0, 1.0));
    float d = random(i + vec2(1.0, 1.0));

    vec2 u = f * f * (3.0 - 2.0 * f);

    float x1 = mix(a, b, u.x);
    float x2 = mix(c, d, u.x);
    return mix(x1, x2, u.y);
  }

  vec4 blend_colors(vec4 c1, vec4 c2, vec4 c3, float mixer, float edgesWidth, float edge_blur) {
    vec3 color1 = c1.rgb * c1.a;
    vec3 color2 = c2.rgb * c2.a;
    vec3 color3 = c3.rgb * c3.a;

    float r1 = smoothstep(.0 + .35 * edgesWidth, .7 - .35 * edgesWidth + .5 * edge_blur, mixer);
    float r2 = smoothstep(.3 + .35 * edgesWidth, 1. - .35 * edgesWidth + edge_blur, mixer);

    vec3 blended_color_2 = mix(color1, color2, r1);
    float blended_opacity_2 = mix(c1.a, c2.a, r1);

    vec3 c = mix(blended_color_2, color3, r2);
    float o = mix(blended_opacity_2, c3.a, r2);
    return vec4(c, o);
  }

  void main() {
    vec2 uv = gl_FragCoord.xy / u_resolution.xy;

    float t = .5 * u_time;

    float noise_scale = .0005 + .006 * u_scale;

    uv -= .5;
    uv *= (noise_scale * u_resolution);
    uv = rotate(uv, u_rotation * .5 * PI);
    uv /= u_pixelRatio;
    uv += .5;

    float n1 = noise(uv * 1. + t);
    float n2 = noise(uv * 2. - t);
    float angle = n1 * TWO_PI;
    uv.x += 4. * u_distortion * n2 * cos(angle);
    uv.y += 4. * u_distortion * n2 * sin(angle);

    float iterations_number = ceil(clamp(u_swirlIterations, 1., 30.));
    for (float i = 1.; i <= iterations_number; i++) {
      uv.x += clamp(u_swirl, 0., 2.) / i * cos(t + i * 1.5 * uv.y);
      uv.y += clamp(u_swirl, 0., 2.) / i * cos(t + i * 1. * uv.x);
    }

    float proportion = clamp(u_proportion, 0., 1.);

    float shape = 0.;
    float mixer = 0.;
    if (u_shape < .5) {
      vec2 checks_shape_uv = uv * (.5 + 3.5 * u_shapeScale);
      shape = .5 + .5 * sin(checks_shape_uv.x) * cos(checks_shape_uv.y);
      mixer = shape + .48 * sign(proportion - .5) * pow(abs(proportion - .5), .5);
    } else if (u_shape < 1.5) {
      vec2 stripes_shape_uv = uv * (.25 + 3. * u_shapeScale);
      float f = fract(stripes_shape_uv.y);
      shape = smoothstep(.0, .55, f) * smoothstep(1., .45, f);
      mixer = shape + .48 * sign(proportion - .5) * pow(abs(proportion - .5), .5);
    } else {
      float sh = 1. - uv.y;
      sh -= .5;
      sh /= (noise_scale * u_resolution.y);
      sh += .5;
      float shape_scaling = .2 * (1. - u_shapeScale);
      shape = smoothstep(.45 - shape_scaling, .55 + shape_scaling, sh + .3 * (proportion - .5));
      mixer = shape;
    }

    vec4 color_mix = blend_colors(u_color1, u_color2, u_color3, mixer, 1. - clamp(u_softness, 0., 1.), .01 + .01 * u_scale);

    fragColor = vec4(color_mix.rgb, color_mix.a);
  }`;

  function createShader(type, source) {
    const shader = gl.createShader(type);
    if (!shader) return null;
    gl.shaderSource(shader, source);
    gl.compileShader(shader);
    if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
      gl.deleteShader(shader);
      return null;
    }
    return shader;
  }

  const vertexShader = createShader(gl.VERTEX_SHADER, vertexShaderSource);
  const fragmentShader = createShader(gl.FRAGMENT_SHADER, fragmentShaderSource);
  if (!vertexShader || !fragmentShader) {
    container.classList.add("gradient-fallback");
    return;
  }

  const program = gl.createProgram();
  if (!program) {
    container.classList.add("gradient-fallback");
    return;
  }

  gl.attachShader(program, vertexShader);
  gl.attachShader(program, fragmentShader);
  gl.linkProgram(program);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
    container.classList.add("gradient-fallback");
    return;
  }
  gl.useProgram(program);

  const positionBuffer = gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER, positionBuffer);
  gl.bufferData(
    gl.ARRAY_BUFFER,
    new Float32Array([-1, -1, 1, -1, -1, 1, -1, 1, 1, -1, 1, 1]),
    gl.STATIC_DRAW
  );

  const positionLocation = gl.getAttribLocation(program, "a_position");
  gl.enableVertexAttribArray(positionLocation);
  gl.vertexAttribPointer(positionLocation, 2, gl.FLOAT, false, 0, 0);

  const uniforms = {
    u_time: gl.getUniformLocation(program, "u_time"),
    u_resolution: gl.getUniformLocation(program, "u_resolution"),
    u_pixelRatio: gl.getUniformLocation(program, "u_pixelRatio"),
    u_scale: gl.getUniformLocation(program, "u_scale"),
    u_rotation: gl.getUniformLocation(program, "u_rotation"),
    u_color1: gl.getUniformLocation(program, "u_color1"),
    u_color2: gl.getUniformLocation(program, "u_color2"),
    u_color3: gl.getUniformLocation(program, "u_color3"),
    u_proportion: gl.getUniformLocation(program, "u_proportion"),
    u_softness: gl.getUniformLocation(program, "u_softness"),
    u_shape: gl.getUniformLocation(program, "u_shape"),
    u_shapeScale: gl.getUniformLocation(program, "u_shapeScale"),
    u_distortion: gl.getUniformLocation(program, "u_distortion"),
    u_swirl: gl.getUniformLocation(program, "u_swirl"),
    u_swirlIterations: gl.getUniformLocation(program, "u_swirlIterations"),
  };

  const color1 = hexToRgba(CONFIG.color1);
  const color2 = hexToRgba(CONFIG.color2);
  const color3 = hexToRgba(CONFIG.color3);
  const speed = (CONFIG.speed / 100) * 5;

  let frameId;
  let startTime = 0;
  let running = false;
  let width = 0;
  let height = 0;

  function resize() {
    const nextWidth = container.clientWidth;
    const nextHeight = container.clientHeight;
    if (!nextWidth || !nextHeight) return;

    width = nextWidth;
    height = nextHeight;
    const pixelRatio = Math.min(window.devicePixelRatio || 1, 2);

    canvas.width = Math.round(width * pixelRatio);
    canvas.height = Math.round(height * pixelRatio);
    canvas.style.width = `${width}px`;
    canvas.style.height = `${height}px`;
    gl.viewport(0, 0, canvas.width, canvas.height);

    if (reduceMotion) render(0);
  }

  function render(time) {
    const elapsed = (time - startTime) / 1000;

    gl.uniform1f(uniforms.u_time, elapsed * speed + CONFIG.offset * 0.01);
    gl.uniform2f(uniforms.u_resolution, canvas.width, canvas.height);
    gl.uniform1f(uniforms.u_pixelRatio, Math.min(window.devicePixelRatio || 1, 2));
    gl.uniform1f(uniforms.u_scale, CONFIG.scale);
    gl.uniform1f(uniforms.u_rotation, (CONFIG.rotation * Math.PI) / 180);

    gl.uniform4f(uniforms.u_color1, color1[0], color1[1], color1[2], color1[3]);
    gl.uniform4f(uniforms.u_color2, color2[0], color2[1], color2[2], color2[3]);
    gl.uniform4f(uniforms.u_color3, color3[0], color3[1], color3[2], color3[3]);

    gl.uniform1f(uniforms.u_proportion, CONFIG.proportion / 100);
    gl.uniform1f(uniforms.u_softness, CONFIG.softness / 100);
    gl.uniform1f(uniforms.u_shape, SHAPES[CONFIG.shape] ?? 0);
    gl.uniform1f(uniforms.u_shapeScale, CONFIG.shapeSize / 100);
    gl.uniform1f(uniforms.u_distortion, CONFIG.distortion / 50);
    gl.uniform1f(uniforms.u_swirl, CONFIG.swirl / 100);
    gl.uniform1f(
      uniforms.u_swirlIterations,
      CONFIG.swirl === 0 ? 0 : CONFIG.swirlIterations
    );

    gl.drawArrays(gl.TRIANGLES, 0, 6);
  }

  function loop(time) {
    render(time);
    frameId = window.requestAnimationFrame(loop);
  }

  function start() {
    if (running || reduceMotion) return;
    running = true;
    startTime = performance.now();
    frameId = window.requestAnimationFrame(loop);
  }

  function stop() {
    running = false;
    if (frameId !== undefined) {
      window.cancelAnimationFrame(frameId);
      frameId = undefined;
    }
  }

  resize();
  const resizeObserver = new ResizeObserver(resize);
  resizeObserver.observe(container);

  if (reduceMotion) {
    startTime = 0;
    render(0);
  } else {
    start();
    document.addEventListener("visibilitychange", () => {
      if (document.hidden) stop();
      else start();
    });
  }

  function hexToRgba(hex) {
    let r = 0;
    let g = 0;
    let b = 0;
    let a = 1;

    if (hex.startsWith("rgba(")) {
      const parts = hex.slice(5, -1).split(",");
      r = parseInt(parts[0], 10) / 255;
      g = parseInt(parts[1], 10) / 255;
      b = parseInt(parts[2], 10) / 255;
      a = parseFloat(parts[3]);
    } else if (hex.startsWith("rgb(")) {
      const parts = hex.slice(4, -1).split(",");
      r = parseInt(parts[0], 10) / 255;
      g = parseInt(parts[1], 10) / 255;
      b = parseInt(parts[2], 10) / 255;
    } else if (hex.startsWith("hsla(") || hex.startsWith("hsl(")) {
      const isHsla = hex.startsWith("hsla(");
      const parts = hex.slice(isHsla ? 5 : 4, -1).split(",");
      const h = parseFloat(parts[0]) / 360;
      const s = parseFloat(parts[1]) / 100;
      const l = parseFloat(parts[2]) / 100;
      a = isHsla ? parseFloat(parts[3]) : 1;
      [r, g, b] = hslToRgb(h, s, l);
    } else if (hex.startsWith("#")) {
      const c = hex.slice(1);
      if (c.length === 3) {
        r = parseInt(c[0] + c[0], 16) / 255;
        g = parseInt(c[1] + c[1], 16) / 255;
        b = parseInt(c[2] + c[2], 16) / 255;
      } else if (c.length >= 6) {
        r = parseInt(c.slice(0, 2), 16) / 255;
        g = parseInt(c.slice(2, 4), 16) / 255;
        b = parseInt(c.slice(4, 6), 16) / 255;
        if (c.length === 8) {
          a = parseInt(c.slice(6, 8), 16) / 255;
        }
      }
    }

    return [r, g, b, a];
  }

  function hslToRgb(h, s, l) {
    let r;
    let g;
    let b;

    if (s === 0) {
      r = g = b = l;
    } else {
      const hue2rgb = (p, q, t) => {
        if (t < 0) t += 1;
        if (t > 1) t -= 1;
        if (t < 1 / 6) return p + (q - p) * 6 * t;
        if (t < 1 / 2) return q;
        if (t < 2 / 3) return p + (q - p) * (2 / 3 - t) * 6;
        return p;
      };

      const q = l < 0.5 ? l * (1 + s) : l + s - l * s;
      const p = 2 * l - q;
      r = hue2rgb(p, q, h + 1 / 3);
      g = hue2rgb(p, q, h);
      b = hue2rgb(p, q, h - 1 / 3);
    }

    return [r, g, b];
  }
})();
