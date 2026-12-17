/* 星海余烬 · WebGL 渲染层
   - 背景：手绘星云平面 + 星点 + 漂移云团 + 残骸光带 + 相机视差
   - 飞船：立绘 alpha → 距离场高度图 → BufferGeometry 顶点位移的浮雕网格
   - 后处理：自建四级 bloom（亮部提取 → 分离高斯 → 叠加），不用 addon，
     避免 EffectComposer/UnrealBloomPass 在 r169 下的色彩与混合问题
   - 帧率自保护：连续掉帧先关 bloom，再降像素比
   - 任何环节失败都退回纯 2D，不影响玩法 */
const gl3 = (() => {
  const T = window.THREE;
  if (!T) return null;
  let renderer;
  try {
    const cv = document.createElement('canvas');
    cv.id = 'gl';
    renderer = new T.WebGLRenderer({ canvas: cv, antialias: true, alpha: true, powerPreference: 'high-performance' });
  } catch (e) { return null; }
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  renderer.setClearColor(0x000000, 0);
  renderer.outputColorSpace = T.SRGBColorSpace;
  renderer.toneMapping = T.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.18;

  const scene = new T.Scene();
  const CAM_D = 880;
  const camera = new T.PerspectiveCamera(2 * Math.atan(380 / CAM_D) * 180 / Math.PI, 480 / 760, 1, 6000);
  camera.position.set(0, 0, CAM_D);
  camera.lookAt(0, 0, 0);

  // ---------- 光照：暖金主光 + 冰蓝轮廓光 ----------
  scene.add(new T.AmbientLight(0x4a6fa8, 0.62));
  const keyLight = new T.DirectionalLight(0xffd9a0, 2.5);
  keyLight.position.set(420, 620, 900);
  scene.add(keyLight);
  const rimLight = new T.DirectionalLight(0x6fd4ff, 1.9);
  rimLight.position.set(-560, -320, -260);
  scene.add(rimLight);
  const fillLight = new T.DirectionalLight(0x2a4a8a, 0.85);
  fillLight.position.set(-320, 420, 700);
  scene.add(fillLight);

  // ---------- 背景：星云 shader 球（手绘图加载前的兜底） ----------
  const skyUniforms = { uTime: { value: 0 } };
  const skyMesh = new T.Mesh(
    new T.SphereGeometry(3000, 32, 24),
    new T.ShaderMaterial({
      side: T.BackSide, depthWrite: false, depthTest: false, uniforms: skyUniforms,
      vertexShader: 'varying vec3 vP;void main(){vP=position;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.0);}',
      fragmentShader: [
        'varying vec3 vP;uniform float uTime;',
        'void main(){',
        ' vec3 d=normalize(vP);',
        ' float y=d.y*0.5+0.5;',
        ' vec3 col=mix(vec3(0.012,0.031,0.075),vec3(0.043,0.086,0.180),smoothstep(0.0,1.0,y));',
        ' float n=sin(d.x*3.1+uTime*0.06)*sin(d.y*2.3-uTime*0.045)*sin(d.z*2.0+uTime*0.035);',
        ' col+=vec3(0.05,0.11,0.20)*smoothstep(0.15,1.0,n);',
        ' col+=vec3(1.0,0.851,0.627)*0.055*smoothstep(0.42,0.0,abs(d.y-0.10));',
        ' col*=0.38;',
        ' gl_FragColor=vec4(col,1.0);',
        '}'
      ].join('\n')
    })
  );
  skyMesh.renderOrder = -30;
  scene.add(skyMesh);

  // ---------- 远景手绘星云（art-pack.orbit，纹理在 loadAll 挂上） ----------
  // 手绘星云只有底部亮带，改成叠加在程序化星空之上（黑的地方加不上去），整屏才有层次
  const backdropMat = new T.MeshBasicMaterial({ color: 0x0a1c33, transparent: true, blending: T.AdditiveBlending, depthWrite: false, depthTest: false });
  const backdrop = new T.Mesh(new T.PlaneGeometry(1500, 2360), backdropMat);
  backdrop.position.set(0, 0, -1800);
  backdrop.renderOrder = -20;
  scene.add(backdrop);
  // 压暗层：只压星空/手绘星云（renderOrder 更早，后面的云团/星点/飞船不受影响），按截图亮度调过
  const shadeMat = new T.MeshBasicMaterial({ color: 0x03081a, transparent: true, opacity: 0.52, depthWrite: false, depthTest: false });
  const shade = new T.Mesh(new T.PlaneGeometry(1500, 2360), shadeMat);
  shade.position.set(0, 0, -1790);
  shade.renderOrder = -19;
  scene.add(shade);

  // ---------- 远景星点 ----------
  const STAR_N = 900;
  const starPos = new Float32Array(STAR_N * 3);
  const starSize = new Float32Array(STAR_N);
  for (let i = 0; i < STAR_N; i++) {
    const r = 760 + Math.random() * 520;
    const t = Math.random() * Math.PI * 2;
    const p = Math.acos(2 * Math.random() - 1);
    starPos[i * 3] = r * Math.sin(p) * Math.cos(t);
    starPos[i * 3 + 1] = r * Math.cos(p);
    starPos[i * 3 + 2] = r * Math.sin(p) * Math.sin(t);
    starSize[i] = 0.6 + Math.random() * 1.6;
  }
  const starGeo = new T.BufferGeometry();
  starGeo.setAttribute('position', new T.BufferAttribute(starPos, 3));
  starGeo.setAttribute('aSize', new T.BufferAttribute(starSize, 1));
  const starMat = new T.ShaderMaterial({
    transparent: true, depthWrite: false, blending: T.AdditiveBlending,
    uniforms: { uTime: { value: 0 } },
    vertexShader: 'attribute float aSize;varying float vS;uniform float uTime;void main(){vS=aSize;vec4 mv=modelViewMatrix*vec4(position,1.0);gl_PointSize=aSize*(2400.0/-mv.z);gl_Position=projectionMatrix*mv;}',
    fragmentShader: 'varying float vS;void main(){vec2 c=gl_PointCoord-0.5;float d=length(c);if(d>0.5)discard;float a=smoothstep(0.5,0.0,d);gl_FragColor=vec4(0.85,0.93,1.0,a*0.85);}'
  });
  const stars = new T.Points(starGeo, starMat);
  scene.add(stars);

  // ---------- 中景光带（InstancedMesh，一次 draw call） ----------
  const BELT_N = 34;
  const belt = new T.InstancedMesh(
    new T.BoxGeometry(3.2, 3.2, 74),
    new T.MeshBasicMaterial({ color: 0x2f6ea8, transparent: true, opacity: 0.13, blending: T.AdditiveBlending, depthWrite: false }),
    BELT_N
  );
  belt.instanceMatrix.setUsage(T.DynamicDrawUsage);
  belt.frustumCulled = false;
  const beltData = [];
  for (let i = 0; i < BELT_N; i++) {
    beltData.push({ x: (Math.random() - 0.5) * 2400, y: (Math.random() - 0.5) * 2400, z: -700 - Math.random() * 450, sp: 14 + Math.random() * 30, rot: Math.random() * Math.PI });
  }
  scene.add(belt);

  // ---------- 星云云团：运行时生成软边贴图，做体积感与视差 ----------
  function cloudTexture() {
    const n = 128;
    const cv = document.createElement('canvas');
    cv.width = cv.height = n;
    const cx = cv.getContext('2d');
    const g = cx.createRadialGradient(n / 2, n / 2, 0, n / 2, n / 2, n / 2);
    g.addColorStop(0, 'rgba(255,255,255,0.85)');
    g.addColorStop(0.35, 'rgba(255,255,255,0.30)');
    g.addColorStop(0.7, 'rgba(255,255,255,0.07)');
    g.addColorStop(1, 'rgba(255,255,255,0)');
    cx.fillStyle = g;
    cx.fillRect(0, 0, n, n);
    const t = new T.CanvasTexture(cv);
    t.colorSpace = T.SRGBColorSpace;
    return t;
  }
  const cloudTex = cloudTexture();
  const CLOUDS = [
    { x: -760, y: 420, z: -900, r: 1150, c: 0x2a6fa8, a: 0.14, sx: 0.05 },
    { x: 620, y: -380, z: -1050, r: 1300, c: 0x1d3f78, a: 0.16, sx: -0.04 },
    { x: 90, y: 760, z: -1250, r: 950, c: 0x2b5c8f, a: 0.10, sx: 0.03 },
    { x: -1050, y: -700, z: -1150, r: 1250, c: 0x16305c, a: 0.13, sx: 0.02 },
    { x: 880, y: 260, z: -760, r: 820, c: 0x3a6f9c, a: 0.09, sx: -0.06 },
    { x: -380, y: -820, z: -820, r: 1450, c: 0xffcf8f, a: 0.13, sx: 0.02 },
    { x: 520, y: 880, z: -980, r: 1100, c: 0x9fe6ff, a: 0.08, sx: -0.03 }
  ];
  const cloudMeshes = CLOUDS.map(c => {
    const m = new T.Mesh(
      new T.PlaneGeometry(c.r, c.r * 0.78),
      new T.MeshBasicMaterial({ map: cloudTex, color: c.c, transparent: true, opacity: Math.min(0.4, c.a * 1.7), blending: T.AdditiveBlending, depthWrite: false, depthTest: false })
    );
    m.position.set(c.x, c.y, c.z);
    m.renderOrder = -10;
    scene.add(m);
    return { m, cfg: c };
  });

  // ---------- 飞船浮雕网格 ----------
  // segs 决定浮雕网格密度；敌机在屏幕上只有 48–71px，用不到满密度，否则同屏 8 架就是 20 万面
  const SHIP = {
    player: { h: 'assets/player-height.png', depth: 0.075, segs: 150 },
    flagship: { h: 'assets/flagship-height.png', depth: 0.090, segs: 96 },
    elite: { h: 'assets/elite-height.png', depth: 0.080, segs: 72 },
    interceptor: { h: 'assets/interceptor-height.png', depth: 0.065, segs: 56 }
  };
  // 每种船一份几何+材质（defs），网格按需从对象池（pools）取：同屏同类型敌机可以有多架
  const defs = {}, pools = {}, used = {};
  const ships = pools;
  let shipAssetsReady = false;

  function buildRelief(colorImg, heightImg, depth, segs) {
    const geo = new T.PlaneGeometry(1, 1, segs, segs);
    const pos = geo.attributes.position;
    const uv = geo.attributes.uv;
    const hc = document.createElement('canvas');
    hc.width = heightImg.width; hc.height = heightImg.height;
    const hx2 = hc.getContext('2d');
    hx2.drawImage(heightImg, 0, 0);
    const hd = hx2.getImageData(0, 0, hc.width, hc.height).data;
    const cc = document.createElement('canvas');
    cc.width = colorImg.width; cc.height = colorImg.height;
    const cx2 = cc.getContext('2d');
    cx2.drawImage(colorImg, 0, 0);
    const cd = cx2.getImageData(0, 0, cc.width, cc.height).data;
    const alpha = new Float32Array(pos.count);
    for (let i = 0; i < pos.count; i++) {
      const u = uv.getX(i), v = uv.getY(i);
      const hx = Math.min(hc.width - 1, Math.max(0, Math.round(u * (hc.width - 1))));
      const hy = Math.min(hc.height - 1, Math.max(0, Math.round((1 - v) * (hc.height - 1))));
      pos.setZ(i, (hd[(hy * hc.width + hx) * 4] / 255) * depth);
      const cx0 = Math.min(cc.width - 1, Math.max(0, Math.round(u * (cc.width - 1))));
      const cy0 = Math.min(cc.height - 1, Math.max(0, Math.round((1 - v) * (cc.height - 1))));
      alpha[i] = cd[(cy0 * cc.width + cx0) * 4 + 3] / 255;
    }
    geo.computeVertexNormals();
    geo.setAttribute('aAlpha', new T.BufferAttribute(alpha, 1));
    return geo;
  }

  function makeShip(key, colorTex, heightTex) {
    const cfg = SHIP[key];
    const geo = buildRelief(colorTex.image, heightTex.image, cfg.depth, cfg.segs);
    // metalness 拉高又没有环境贴图时，金属材质几乎没有漫反射，敌机在深空里会黑成看不见；
    // 这里改成低金属度 + emissiveMap 自发光，让立绘颜色稳定读得出来，高光仍由灯光给
    const mat = new T.MeshStandardMaterial({
      map: colorTex, transparent: true, alphaTest: 0.35,
      roughness: 0.55, metalness: 0.18,
      emissiveMap: colorTex, emissive: 0xffffff, emissiveIntensity: key === 'player' ? 0.36 : 0.62,
      side: T.DoubleSide
    });
    defs[key] = { geo, mat, verts: geo.attributes.position.count };
    pools[key] = [];
    used[key] = 0;
  }

  const W2D = 480, H2D = 760;
  const toGL = (x, y) => [x - W2D / 2, H2D / 2 - y];

  // 每帧按调用顺序取（或新建）池里的第 N 个网格；hideShips 统一归还
  function placeShip(key, x, y, size, tilt, zOff) {
    const def = defs[key];
    if (!def) return;
    const pool = pools[key];
    const i = used[key]++;
    let mesh = pool[i];
    if (!mesh) {
      mesh = new T.Mesh(def.geo, def.mat);
      mesh.frustumCulled = false;
      mesh.visible = false;
      scene.add(mesh);
      pool[i] = mesh;
    }
    const g = toGL(x, y);
    mesh.position.set(g[0], g[1], zOff || 0);
    mesh.rotation.set(0, 0, tilt);
    mesh.scale.set(size, size, size);
    mesh.visible = true;
  }
  function hideShips() {
    for (const k in pools) {
      used[k] = 0;
      for (const m of pools[k]) if (m.visible) m.visible = false;
    }
  }

  // ---------- 自建 bloom：亮部提取 → 分离高斯 → 叠加 ----------
  const Q_VS = 'varying vec2 vUv;void main(){vUv=uv;gl_Position=vec4(position.xy,0.0,1.0);}';
  const qGeo = new T.PlaneGeometry(2, 2);
  const quadScene = new T.Scene();
  const quadCam = new T.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  const quad = new T.Mesh(qGeo, null);
  quad.frustumCulled = false;
  quadScene.add(quad);

  const brightMat = new T.ShaderMaterial({
    uniforms: { tSrc: { value: null }, uTh: { value: 0.90 }, uTexel: { value: new T.Vector2(1 / 480, 1 / 760) } },
    vertexShader: Q_VS,
    fragmentShader: [
      'uniform sampler2D tSrc;uniform float uTh;uniform vec2 uTexel;varying vec2 vUv;',
      'float luma(vec3 c){return dot(c,vec3(0.2126,0.7152,0.0722));}',
      'void main(){',
      ' vec3 c=vec3(0.0);',
      ' for(int i=-1;i<=1;i++){for(int j=-1;j<=1;j++){c+=texture2D(tSrc,vUv+vec2(float(i),float(j))*uTexel*1.5).rgb;}}',
      ' c/=9.0;',
      ' float l=luma(c);',
      ' float k=max(0.0,l-uTh)/max(l,1e-4);',
      ' gl_FragColor=vec4(c*k,1.0);',
      '}'
    ].join('\n'),
    depthTest: false, depthWrite: false
  });

  const blurMat = new T.ShaderMaterial({
    uniforms: { tSrc: { value: null }, uDir: { value: new T.Vector2(1 / 240, 0) } },
    vertexShader: Q_VS,
    fragmentShader: [
      'uniform sampler2D tSrc;uniform vec2 uDir;varying vec2 vUv;',
      'void main(){',
      ' float w0=0.227,w1=0.194,w2=0.121,w3=0.054,w4=0.016;',
      ' vec3 s=texture2D(tSrc,vUv).rgb*w0;',
      ' s+=texture2D(tSrc,vUv+uDir).rgb*w1;  s+=texture2D(tSrc,vUv-uDir).rgb*w1;',
      ' s+=texture2D(tSrc,vUv+uDir*2.0).rgb*w2;s+=texture2D(tSrc,vUv-uDir*2.0).rgb*w2;',
      ' s+=texture2D(tSrc,vUv+uDir*3.0).rgb*w3;s+=texture2D(tSrc,vUv-uDir*3.0).rgb*w3;',
      ' s+=texture2D(tSrc,vUv+uDir*4.0).rgb*w4;s+=texture2D(tSrc,vUv-uDir*4.0).rgb*w4;',
      ' gl_FragColor=vec4(s,1.0);',
      '}'
    ].join('\n'),
    depthTest: false, depthWrite: false
  });

  const finalMat = new T.ShaderMaterial({
    uniforms: { tScene: { value: null }, tBloom: { value: null }, uStrength: { value: 0.62 }, uExposure: { value: 1.18 } },
    vertexShader: Q_VS,
    fragmentShader: [
      'uniform sampler2D tScene;uniform sampler2D tBloom;uniform float uStrength;uniform float uExposure;varying vec2 vUv;',
      'vec3 aces(vec3 x){return clamp((x*(2.51*x+0.03))/(x*(2.43*x+0.59)+0.14),0.0,1.0);}',
      'vec3 enc(vec3 c){return mix(c*12.92,1.055*pow(max(c,vec3(0.0)),vec3(0.41666))-0.055,step(vec3(0.0031308),c));}',
      'void main(){',
      ' vec3 c=texture2D(tScene,vUv).rgb+texture2D(tBloom,vUv).rgb*uStrength;',
      ' gl_FragColor=vec4(enc(aces(max(c,vec3(0.0))*uExposure)),1.0);',
      '}'
    ].join('\n'),
    depthTest: false, depthWrite: false
  });

  let rtScene = null, rtBright = null, rtBlurA = null, rtBlurB = null;
  let lastCalls = 0, lastTris = 0;
  let postEnabled = true, degraded = 0;

  function makeTargets(w, h) {
    const dpr = renderer.getPixelRatio();
    const bw = Math.max(1, Math.round(w * dpr)), bh = Math.max(1, Math.round(h * dpr));
    const qw = Math.max(1, Math.round(bw / 4)), qh = Math.max(1, Math.round(bh / 4));
    const opts = { type: T.HalfFloatType, depthBuffer: false, stencilBuffer: false };
    if (rtScene) { rtScene.dispose(); rtBright.dispose(); rtBlurA.dispose(); rtBlurB.dispose(); }
    rtScene = new T.WebGLRenderTarget(bw, bh, { type: T.HalfFloatType, depthBuffer: true, stencilBuffer: false });
    rtScene.texture.colorSpace = T.LinearSRGBColorSpace;
    rtBright = new T.WebGLRenderTarget(qw, qh, opts);
    rtBlurA = new T.WebGLRenderTarget(qw, qh, opts);
    rtBlurB = new T.WebGLRenderTarget(qw, qh, opts);
    brightMat.uniforms.uTexel.value.set(1 / bw, 1 / bh);
  }

  function drawQuad(mat, target) {
    quad.material = mat;
    renderer.setRenderTarget(target);
    renderer.clear();
    renderer.render(quadScene, quadCam);
  }

  function postRender() {
    renderer.setRenderTarget(rtScene);
    renderer.clear();
    renderer.render(scene, camera);
    lastCalls = renderer.info.render.calls;
    lastTris = renderer.info.render.triangles;
    brightMat.uniforms.tSrc.value = rtScene.texture;
    drawQuad(brightMat, rtBright);
    blurMat.uniforms.tSrc.value = rtBright.texture;
    blurMat.uniforms.uDir.value.set(1 / rtBlurA.width, 0);
    drawQuad(blurMat, rtBlurA);
    blurMat.uniforms.tSrc.value = rtBlurA.texture;
    blurMat.uniforms.uDir.value.set(0, 1 / rtBlurA.height);
    drawQuad(blurMat, rtBlurB);
    finalMat.uniforms.tScene.value = rtScene.texture;
    finalMat.uniforms.tBloom.value = rtBlurB.texture;
    quad.material = finalMat;
    renderer.setRenderTarget(null);
    renderer.clear();
    renderer.render(quadScene, quadCam);
  }

  // ---------- 尺寸同步 ----------
  function resize() {
    const main = document.querySelector('main');
    if (!main) return;
    const r = main.getBoundingClientRect();
    if (r.width < 2 || r.height < 2) return;
    renderer.setSize(r.width, r.height, false);
    makeTargets(r.width, r.height);
    const cv = renderer.domElement;
    cv.style.position = 'absolute'; cv.style.inset = '0';
    cv.style.width = '100%'; cv.style.height = '100%';
    cv.style.zIndex = '0';
    if (!cv.parentNode) main.insertBefore(cv, main.firstChild);
  }

  // ---------- 帧率自保护 ----------
  let slowFrames = 0;
  function watchPerf(dt) {
    const ms = dt * 1000;
    if (ms > 26) slowFrames++; else if (slowFrames > 0) slowFrames--;
    if (slowFrames < 90) return;
    slowFrames = 0;
    if (degraded === 0 && postEnabled) { postEnabled = false; degraded = 1; return; }
    if (degraded <= 1) { renderer.setPixelRatio(1); resize(); degraded = 2; }
  }

  // ---------- 每帧渲染 ----------
  const _m = new T.Matrix4(), _q = new T.Quaternion(), _e = new T.Euler(), _v = new T.Vector3(), _s = new T.Vector3();
  function render(dt, t) {
    if (!renderer) return;
    skyUniforms.uTime.value = t;
    starMat.uniforms.uTime.value = t;
    stars.rotation.y = t * 0.006;
    backdrop.position.x = Math.sin(t * 0.13) * 10;
    backdrop.position.y = Math.cos(t * 0.11) * 7;
    for (let i = 0; i < BELT_N; i++) {
      const b = beltData[i];
      b.y -= b.sp * dt;
      if (b.y < -1200) b.y = 1200;
      _e.set(0, 0, b.rot); _q.setFromEuler(_e);
      _v.set(b.x, b.y, b.z); _s.set(1, 1, 1);
      _m.compose(_v, _q, _s);
      belt.setMatrixAt(i, _m);
    }
    belt.instanceMatrix.needsUpdate = true;
    for (const o of cloudMeshes) {
      o.m.position.x = o.cfg.x + Math.sin(t * o.cfg.sx) * 120;
      o.m.position.y = o.cfg.y + Math.cos(t * o.cfg.sx * 0.7) * 60;
      o.m.rotation.z = t * o.cfg.sx * 0.25;
    }
    camera.position.x = Math.sin(t * 0.22) * 11;
    camera.position.y = Math.cos(t * 0.17) * 7;
    camera.lookAt(0, 0, 0);

    finalMat.uniforms.uExposure.value = renderer.toneMappingExposure;
    if (postEnabled && rtScene) postRender();
    else {
      renderer.setRenderTarget(null);
      renderer.render(scene, camera);
    }
    watchPerf(dt);
    hideShips();
  }

  // ---------- 资源加载 ----------
  function loadAll(colorArt) {
    const loader = new T.TextureLoader();
    try {
      const backTex = new T.Texture(colorArt.orbit);
      backTex.colorSpace = T.SRGBColorSpace;
      backTex.needsUpdate = true;
      backdropMat.map = backTex;
      backdropMat.color.set(0xffffff); // 叠加混合：贴图颜色原样加到程序化星空上
      backdropMat.needsUpdate = true;
      // 星云球保持可见（renderOrder -30 先画），不再被手绘图整屏盖住
    } catch (e) { }
    const jobs = [];
    for (const key of Object.keys(SHIP)) {
      jobs.push((async () => {
        const colorTex = await loader.loadAsync(colorArt[key].src);
        colorTex.colorSpace = T.SRGBColorSpace;
        colorTex.anisotropy = 4;
        const heightTex = await loader.loadAsync(SHIP[key].h);
        heightTex.colorSpace = T.NoColorSpace;
        makeShip(key, colorTex, heightTex);
      })());
    }
    return Promise.all(jobs).then(() => { shipAssetsReady = true; }).catch(() => { shipAssetsReady = false; });
  }

  return {
    renderer, scene, camera, render, resize, loadAll, placeShip, hideShips, ships,
    get ready() { return shipAssetsReady; }, toGL, SHIP,
    setPost(v) { postEnabled = !!v; },
    setBloom(strength, threshold) {
      if (typeof strength === 'number') finalMat.uniforms.uStrength.value = strength;
      if (typeof threshold === 'number') brightMat.uniforms.uTh.value = threshold;
    },
    stats() {
      return { calls: lastCalls, tris: lastTris, post: postEnabled, degraded };
    }
  };
})();