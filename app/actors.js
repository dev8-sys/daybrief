/* Daybrief prehistoric valley, anime cel style.
   Every creature is a rig of jointed parts animated procedurally each frame (gait cycles, follow-through,
   squash & stretch, eased turns), drawn with bold ink outlines + hard two-tone shading + big expressive eyes.
   The cards (".card[data-k]") are solid objects the creatures walk on, perch on, hide behind and graze over. */
(() => {
  const W = () => innerWidth, H = () => innerHeight;
  const rnd = (a, b) => a + Math.random() * (b - a), pick = a => a[Math.floor(Math.random() * a.length)];
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v)), dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
  const sm = (cur, tgt, rate, dt) => cur + (tgt - cur) * (1 - Math.exp(-rate * dt));      // frame-rate independent easing
  const isNight = () => document.documentElement.dataset.mode === "night";
  const calm = () => document.body.classList.contains("calm");
  const mouse = {x: -999, y: -999};
  addEventListener("mousemove", e => { mouse.x = e.clientX; mouse.y = e.clientY; });
  const groundY = () => H() - 24;
  const INK = "#1b130e";

  /* ---------- the world: cards are solid objects ---------- */
  let cards = [];
  function scanCards() {
    cards = [...document.querySelectorAll(".card[data-k]")].map(el => {
      const r = el.getBoundingClientRect();
      return {k: el.dataset.k, l: r.left, t: r.top, r: r.right, b: r.bottom, w: r.width, h: r.height};
    }).filter(c => c.w > 160 && c.t > 70 && c.t < H() - 160);
  }
  const card = k => cards.find(c => c.k === k);
  setInterval(scanCards, 300);
  document.addEventListener("scroll", scanCards, true);
  addEventListener("resize", scanCards);

  function el(html, cls, z, w, h) {
    const d = document.createElement("div");
    d.className = "actor " + cls; d.innerHTML = html; d.style.zIndex = z;
    if (w) { d.style.width = w + "px"; d.style.height = h + "px"; d.style.transformOrigin = `${w / 2}px ${h / 2}px`; }
    document.body.appendChild(d); return d;
  }
  const place = (e, x, y, flip = 1, extra = "") => { e.style.transform = `translate3d(${x.toFixed(1)}px,${y.toFixed(1)}px,0)${flip < 0 ? " scaleX(-1)" : ""}${extra}`; };

  /* ---------- rig helpers: <g data-n="name" data-p="pivotX pivotY"> ---------- */
  function rig(root) {
    const P = {};
    root.querySelectorAll("[data-n]").forEach(g => { const [x, y] = (g.dataset.p || "0 0").split(" ").map(Number); P[g.dataset.n] = {g, x, y, k: ""}; });
    return P;
  }
  function pose(p, a = 0, tx = 0, ty = 0, sx = 1, sy = 1) {
    if (!p) return;
    const k = `${a.toFixed(1)}|${tx.toFixed(1)}|${ty.toFixed(1)}|${sx.toFixed(3)}|${sy.toFixed(3)}`;
    if (k === p.k) return; p.k = k;
    let t = "";
    if (tx || ty) t += `translate(${tx.toFixed(2)} ${ty.toFixed(2)}) `;
    if (a) t += `rotate(${a.toFixed(2)} ${p.x} ${p.y}) `;
    if (sx !== 1 || sy !== 1) t += `translate(${p.x} ${p.y}) scale(${sx.toFixed(3)} ${sy.toFixed(3)}) translate(${-p.x} ${-p.y})`;
    p.g.setAttribute("transform", t);
  }
  const show = (root, sel, on) => root.querySelectorAll(sel).forEach(n => n.style.display = on ? "" : "none");

  const css = document.createElement("style");
  css.textContent = `
  .actor{position:fixed;left:0;top:0;will-change:transform;pointer-events:none;contain:layout style}
  .actor svg{display:block;overflow:visible}
  .actor .ink{stroke:${INK};stroke-linejoin:round;stroke-linecap:round}
  .rex{filter:drop-shadow(0 16px 10px rgba(10,20,10,.28))}
  .brachio{filter:drop-shadow(0 18px 14px rgba(10,20,10,.18))}
  .ptera{pointer-events:auto;cursor:pointer;filter:drop-shadow(0 14px 8px rgba(20,25,20,.22))}
  .pip{pointer-events:auto;cursor:pointer;filter:drop-shadow(0 6px 4px rgba(20,30,20,.25))}
  .banner{filter:drop-shadow(0 5px 6px rgba(0,0,0,.22))}
  .banner .cloth{animation:wave 1.1s ease-in-out infinite alternate;transform-origin:right center}
  @keyframes wave{to{transform:skewY(-2deg)}}
  .dfly .wg{transform-box:fill-box;transform-origin:center;animation:dwing .045s linear infinite alternate}
  .dfly.rest .wg{animation:none}
  @keyframes dwing{to{transform:scaleY(.3)}}
  .emote{position:fixed;left:0;top:0;z-index:9;pointer-events:none;animation:emote 1.6s cubic-bezier(.2,1.6,.4,1) forwards}
  @keyframes emote{0%{transform:var(--at) scale(0) rotate(-20deg);opacity:0}14%{transform:var(--at) scale(1.15) rotate(4deg);opacity:1}24%{transform:var(--at) scale(1) rotate(0)}80%{opacity:1}100%{transform:var(--at) translateY(-14px) scale(.9);opacity:0}}
  .focus{position:fixed;inset:0;z-index:8;pointer-events:none;animation:focus .95s ease-out forwards}
  @keyframes focus{0%{opacity:0}12%{opacity:.85}100%{opacity:0}}
  .sfx{position:fixed;left:0;top:0;z-index:9;pointer-events:none;font:italic 900 46px/1 "Segoe UI Black","Arial Black",system-ui;color:#ffe14d;
       -webkit-text-stroke:3px ${INK};paint-order:stroke fill;letter-spacing:.02em;text-shadow:4px 4px 0 ${INK};animation:sfx 1.15s ease-out forwards}
  @keyframes sfx{0%{transform:var(--at) scale(.2) rotate(-14deg);opacity:0}12%{transform:var(--at) scale(1.25) rotate(-8deg);opacity:1}
       20%,40%,60%{transform:var(--at) scale(1.05) rotate(-6deg) translate(3px,-2px)}30%,50%,70%{transform:var(--at) scale(1.05) rotate(-9deg) translate(-3px,2px)}100%{transform:var(--at) scale(1.1) rotate(-8deg) translateY(-20px);opacity:0}}
  .dust{position:fixed;left:0;top:0;z-index:8;border-radius:50%;background:rgba(170,150,120,.5);border:2px solid rgba(27,19,14,.35);pointer-events:none;animation:dust 1s ease-out forwards}
  @keyframes dust{to{transform:var(--p) scale(2.6);opacity:0}}
  .spark{position:fixed;left:0;top:0;z-index:0;width:7px;height:7px;border-radius:50%;background:#ffd166;box-shadow:0 0 10px #ff7a1a,0 0 2px #fff;pointer-events:none;animation:spark 1.8s cubic-bezier(.2,.6,.4,1) forwards}
  @keyframes spark{to{transform:var(--p);opacity:0}}
  .quake .stage,.quake .hero{animation:quake .7s cubic-bezier(.36,.07,.19,.97)}
  @keyframes quake{10%,50%,90%{transform:translate3d(-4px,1px,0)}30%,70%{transform:translate3d(4px,-2px,0)}}`;
  document.head.appendChild(css);

  /* ---------- manga effects ---------- */
  const EMO = {
    "!": `<svg width="44" height="50" viewBox="-22 -26 44 50"><path class="ink" stroke-width="2.5" fill="#ffe14d" d="M0 -24 L6 -12 L18 -16 L11 -4 L21 4 L8 6 L9 20 L0 10 L-9 20 L-8 6 L-21 4 L-11 -4 L-18 -16 L-6 -12Z"/><path d="M-2.5 -11 h5 l-1 13 h-3Z M0 6 a2.6 2.6 0 1 0 .01 0" fill="${INK}"/></svg>`,
    "?": `<svg width="34" height="42" viewBox="-17 -21 34 42"><text x="0" y="12" text-anchor="middle" font-family="Arial Black" font-weight="900" font-size="34" fill="#fff" stroke="${INK}" stroke-width="3" paint-order="stroke">?</text></svg>`,
    "heart": `<svg width="36" height="34" viewBox="-18 -17 36 34"><path class="ink" stroke-width="2.5" fill="#ff5d8f" d="M0 14 C-18 2 -16 -14 -6 -14 C-2 -14 0 -10 0 -8 C0 -10 2 -14 6 -14 C16 -14 18 2 0 14Z"/><path d="M-9 -8 q2 -3 5 -2" stroke="#fff" stroke-width="2.5" fill="none" stroke-linecap="round"/></svg>`,
    "sweat": `<svg width="22" height="30" viewBox="-11 -15 22 30"><path class="ink" stroke-width="2" fill="#9fdcff" d="M0 -13 C6 -2 9 3 9 7 A9 9 0 0 1 -9 7 C-9 3 -6 -2 0 -13Z"/><path d="M-4 5 q0 4 4 5" stroke="#fff" stroke-width="2" fill="none" stroke-linecap="round"/></svg>`,
    "sparkle": `<svg width="40" height="40" viewBox="-20 -20 40 40"><path class="ink" stroke-width="2" fill="#fff6a8" d="M0 -18 C2 -6 6 -2 18 0 C6 2 2 6 0 18 C-2 6 -6 2 -18 0 C-6 -2 -2 -6 0 -18Z"/></svg>`,
    "note": `<svg width="30" height="34" viewBox="-15 -17 30 34"><path class="ink" stroke-width="2" fill="${INK}" d="M-6 10 a5 4 -20 1 1 -.1 0Z M-1.5 9 V-13 L11 -9 V-4 L0 -7.5 V9Z"/></svg>`,
  };
  function emote(type, x, y) {
    const d = document.createElement("div"); d.className = "emote"; d.innerHTML = EMO[type] || EMO["!"];
    d.style.setProperty("--at", `translate(${x}px,${y}px)`); document.body.appendChild(d); setTimeout(() => d.remove(), 1700);
  }
  function focusLines(cx, cy) {         // anime speed/focus lines rushing toward a point
    const w = W(), h = H(), R = Math.hypot(w, h);
    let p = "";
    for (let i = 0; i < 90; i++) {
      const a = i / 90 * Math.PI * 2 + rnd(-.02, .02), wd = rnd(.004, .012), r0 = R * rnd(.28, .42);
      const x1 = cx + Math.cos(a - wd) * R, y1 = cy + Math.sin(a - wd) * R, x2 = cx + Math.cos(a + wd) * R, y2 = cy + Math.sin(a + wd) * R;
      p += `M${x1.toFixed(0)} ${y1.toFixed(0)} L${(cx + Math.cos(a) * r0).toFixed(0)} ${(cy + Math.sin(a) * r0).toFixed(0)} L${x2.toFixed(0)} ${y2.toFixed(0)}Z`;
    }
    const d = document.createElement("div"); d.className = "focus";
    d.innerHTML = `<svg width="${w}" height="${h}"><path d="${p}" fill="${INK}" opacity=".55"/></svg>`;
    document.body.appendChild(d); setTimeout(() => d.remove(), 1000);
  }
  function sfx(text, x, y) {
    const d = document.createElement("div"); d.className = "sfx"; d.textContent = text;
    d.style.setProperty("--at", `translate(${x}px,${y}px)`); document.body.appendChild(d); setTimeout(() => d.remove(), 1200);
  }
  function dust(x, y, n = 3) {
    for (let i = 0; i < n; i++) { const p = document.createElement("div"), s = rnd(7, 13); p.className = "dust"; p.style.width = p.style.height = s + "px";
      p.style.transform = `translate(${x}px,${y - 5}px)`; p.style.setProperty("--p", `translate(${x + rnd(-34, 34)}px,${y - rnd(10, 34)}px)`);
      document.body.appendChild(p); setTimeout(() => p.remove(), 1100); }
  }

  /* =====================================================================================
     T. REX: the big cocky boss. viewBox -10 0 330 230, faces right, feet on y=222
     ===================================================================================== */
  const RG = {b: "#5e9a4c", s: "#3f7436", d: "#2f5a2a", belly: "#f1e2b0", bs: "#d4bf83"};
  const leg = (dx, near) => {       // digitigrade leg: drumstick thigh -> backward shin -> forward foot
    const c = near ? RG.b : RG.s, cs = near ? RG.s : RG.d, X = n => n + dx;
    return `<g data-n="${near ? "thN" : "thF"}" data-p="${X(150)} 112">
      <g data-n="${near ? "shN" : "shF"}" data-p="${X(162)} 154">
        <path class="ink" stroke-width="3.2" fill="${c}" d="M${X(150)} 148 C${X(146)} 162 ${X(140)} 176 ${X(137)} 190 C${X(141)} 196 ${X(150)} 197 ${X(154)} 193 C${X(160)} 180 ${X(168)} 168 ${X(174)} 156Z"/>
        <path fill="${cs}" d="M${X(140)} 186 C${X(144)} 174 ${X(150)} 162 ${X(156)} 152 L${X(160)} 154 C${X(154)} 166 ${X(148)} 180 ${X(146)} 192Z" opacity=".8"/>
        <g data-n="${near ? "ftN" : "ftF"}" data-p="${X(145)} 192">
          <path class="ink" stroke-width="3.2" fill="${cs}" d="M${X(136)} 188 C${X(134)} 198 ${X(135)} 207 ${X(139)} 214 C${X(152)} 219 ${X(176)} 220 ${X(188)} 216 C${X(188)} 208 ${X(176)} 204 ${X(162)} 204 C${X(158)} 198 ${X(156)} 192 ${X(153)} 188Z"/>
          <path class="ink" stroke-width="2" fill="#fff8e6" d="M${X(186)} 213 l8 4 l-9 3Z M${X(175)} 216 l7 4 l-9 2Z"/></g></g>
      <path class="ink" stroke-width="3.2" fill="${c}" d="M${X(124)} 100 C${X(114)} 124 ${X(122)} 152 ${X(146)} 162 C${X(162)} 168 ${X(178)} 158 ${X(180)} 138 C${X(182)} 118 ${X(172)} 102 ${X(160)} 96Z"/>
      <path fill="${cs}" d="M${X(122)} 134 C${X(128)} 152 ${X(146)} 162 ${X(162)} 160 C${X(172)} 158 ${X(178)} 150 ${X(180)} 140 C${X(176)} 156 ${X(160)} 166 ${X(144)} 162 C${X(132)} 156 ${X(124)} 146 ${X(122)} 134Z"/>
      ${near ? `<path d="M${X(136)} 112 C${X(146)} 104 ${X(160)} 104 ${X(168)} 110" stroke="#fff" stroke-width="4" opacity=".3" fill="none" stroke-linecap="round"/>` : ""}</g>`;
  };
  const REX = `<svg width="300" height="209" viewBox="-10 0 330 230">
    <g data-n="root" data-p="150 120">
      ${leg(-6, false)}
      <g data-n="t1" data-p="122 100">
        <path class="ink" stroke-width="3.2" fill="${RG.b}" d="M128 82 C104 80 88 82 74 86 L76 110 C92 110 108 112 130 118Z"/>
        <path fill="${RG.s}" d="M76 102 C92 104 110 108 128 114 L130 118 C108 112 92 110 76 110Z"/>
        <path d="M110 84 l-4 -7 M94 85 l-4 -6" class="ink" stroke-width="3"/>
        <g data-n="t2" data-p="78 98">
          <path class="ink" stroke-width="3.2" fill="${RG.b}" d="M80 86 C62 88 48 90 36 93 L36 105 C50 105 64 107 80 110Z"/>
          <path fill="${RG.s}" d="M38 101 C52 102 66 104 79 106 L80 110 C64 107 50 105 36 105Z"/>
          <g data-n="t3" data-p="38 99">
            <path class="ink" stroke-width="3.2" fill="${RG.b}" d="M40 93 C24 95 10 97 -8 100 C8 103 24 105 40 105Z"/>
          </g></g></g>
      <path class="ink" stroke-width="3.4" fill="${RG.b}" d="M112 84 C140 56 198 52 226 72 C242 88 238 124 210 136 C182 148 136 142 118 124 C104 110 102 94 112 84Z"/>
      <path fill="${RG.s}" d="M116 116 C136 138 190 142 216 124 C206 140 172 146 140 140 C128 136 120 128 116 116Z"/>
      <path class="ink" stroke-width="2.6" fill="${RG.belly}" d="M152 128 C174 140 204 136 216 118 C210 136 182 146 154 139Z"/>
      <path d="M140 68 C160 60 190 60 206 68" stroke="#fff" stroke-width="5" opacity=".35" fill="none" stroke-linecap="round"/>
      <path d="M146 66 l-3 -10 M164 61 l-2 -11 M182 60 l0 -11 M200 64 l2 -10" class="ink" stroke-width="3.6"/>
      <path fill="${RG.d}" opacity=".85" d="M140 66 L152 63 L146 86Z M160 60 L172 59 L166 84Z M180 59 L192 60 L186 82Z M200 63 L210 67 L204 82Z M120 82 L130 76 L128 96Z"/>
      <g data-n="armF" data-p="214 110"><path class="ink" stroke-width="2.6" fill="${RG.s}" d="M210 106 C222 110 228 118 226 126 L220 126 C220 120 216 116 208 114Z"/></g>
      <g data-n="head" data-p="216 84">
        <path class="ink" stroke-width="3.2" fill="${RG.b}" d="M202 70 C212 54 228 48 244 52 L252 94 C238 100 224 102 210 104Z"/>
        <path fill="${RG.s}" d="M212 100 C226 98 240 96 251 90 L252 94 C238 100 224 102 210 104Z"/>
        <path fill="#7a1f1f" class="ink" stroke-width="2" d="M252 64 L302 62 L298 72 L258 76Z"/>
        <path fill="#e86a6a" d="M262 72 C272 68 284 68 292 70 L288 74 L262 75Z"/>
        <path class="ink" stroke-width="3.4" fill="${RG.b}" d="M232 40 C244 22 292 20 308 36 C316 44 314 58 304 63 L254 66 C238 66 228 56 232 40Z"/>
        <path fill="${RG.s}" d="M236 54 C246 62 280 62 306 58 L304 63 L254 66 C244 66 238 60 236 54Z"/>
        <path d="M246 32 C262 24 286 24 300 30" stroke="#fff" stroke-width="4" opacity=".35" fill="none" stroke-linecap="round"/>
        <path fill="#fffaf0" stroke="${INK}" stroke-width="1.4" stroke-linejoin="round" d="M258 64 l3 7 3 -7 3 7 3 -7 3 7 3 -7 3 7 3 -7 3 7 3 -7 3 7 3 -7 3 7 3 -7Z"/>
        <g data-n="jaw" data-p="252 66">
          <path class="ink" stroke-width="3.2" fill="${RG.b}" d="M250 65 L304 63 C306 74 292 82 272 82 C258 82 250 76 250 65Z"/>
          <path fill="${RG.belly}" d="M256 74 C266 80 286 80 300 72 C296 80 282 84 270 83 C262 82 258 79 256 74Z"/>
          <path fill="#fffaf0" stroke="${INK}" stroke-width="1.4" stroke-linejoin="round" d="M262 66 l3 -6 3 6 3 -6 3 6 3 -6 3 6 3 -6 3 6 3 -6 3 6Z"/></g>
        <g data-n="eye" data-p="273 40">
          <path class="ink" stroke-width="2.4" fill="#fff" d="M260 40 C266 32 280 32 286 39 C281 47 266 48 260 40Z"/>
          <g data-n="iris" data-p="273 40"><circle cx="274" cy="40" r="5.2" fill="#ffc43d" class="ink" stroke-width="1.6"/><ellipse cx="274.5" cy="40" rx="1.6" ry="4.4" fill="${INK}"/><circle cx="276.6" cy="37.6" r="1.6" fill="#fff"/></g></g>
        <path data-n="brow" data-p="272 32" class="ink" stroke-width="5" fill="none" d="M256 30 L288 37"/>
        <path d="M296 34 l4 0" class="ink" stroke-width="2.6"/>
        <path d="M240 46 l6 -4 M242 52 l7 -3" stroke="#c94a3a" stroke-width="2.2" stroke-linecap="round"/>
      </g>
      ${leg(8, true)}
      <g data-n="armN" data-p="222 112"><path class="ink" stroke-width="2.6" fill="${RG.b}" d="M218 108 C232 112 238 122 236 130 L229 130 C229 123 225 118 216 116Z"/><path class="ink" stroke-width="1.6" fill="#fff8e6" d="M236 130 l3 4 l-5 0Z M231 130 l1 4 l-4 -1Z"/></g>
    </g></svg>`;
  const RS = 300 / 330, RGND = 222 * RS;
  const rex = {el: el(REX, "rex", 7, 300, 209), x: -340, dir: 1, v: 0, ph: 0, state: "away", t: rnd(12, 25), roared: false, roarAt: 0, roarT: 0,
    head: 0, jaw: 0, tail: 0, look: 0, blinkT: 2, stepSide: 0};
  rex.P = rig(rex.el.firstElementChild);
  const rexHead = () => { const lx = (280 + 10) * RS; return {x: rex.dir > 0 ? rex.x + lx : rex.x + 300 - lx, y: groundY() - RGND + 46 * RS}; };
  function rexRoar() {
    rex.state = "roar"; rex.roarT = 2.2;
    setTimeout(() => {
      if (rex.state !== "roar") return;
      const h = rexHead();
      document.body.classList.add("quake"); setTimeout(() => document.body.classList.remove("quake"), 750);
      focusLines(h.x, h.y); sfx(pick(["GRAAWR!!", "ROOAAR!!", "GRRAAH!!"]), clamp(h.x - (rex.dir > 0 ? 20 : 220), 10, W() - 280), h.y - 110);
      scatterAll(h, 9999);
    }, 380);
  }
  function stepRex(dt) {
    const P = rex.P;
    if (rex.state === "away") {
      rex.el.style.display = "none"; rex.t -= dt;
      if (rex.t <= 0) { rex.dir = Math.random() < .5 ? 1 : -1; rex.x = rex.dir > 0 ? -320 : W() + 20; rex.state = "walk"; rex.v = 0; rex.roarAt = rnd(W() * .25, W() * .7); rex.roared = false; }
      return;
    }
    rex.el.style.display = "block";
    let target = 70;
    if (rex.state === "roar") {
      target = 0; rex.roarT -= dt;
      if (rex.roarT <= 0) rex.state = "walk";
    } else if (!rex.roared && Math.abs(rex.x + 150 - rex.roarAt) < 120) target = 25;   // slows down before roaring
    if (rex.state === "walk" && !rex.roared && Math.abs(rex.x + 150 - rex.roarAt) < 14) { rex.roared = true; if (Math.random() < .75) rexRoar(); }
    rex.v = sm(rex.v, target, rex.state === "roar" ? 6 : 1.6, dt);
    rex.x += rex.dir * rex.v * dt;
    if (rex.x > W() + 40 || rex.x < -360) { rex.state = "away"; rex.t = isNight() ? rnd(200, 400) : rnd(70, 160); return; }
    // gait: phase follows distance travelled, so feet never slide
    const stride = 120, prev = rex.ph;
    rex.ph += rex.v * dt / stride * Math.PI * 2;
    const g = Math.min(1, rex.v / 40);                     // gait amplitude fades in/out with speed
    if (Math.floor(prev / Math.PI) !== Math.floor(rex.ph / Math.PI) && g > .3) {
      rex.stepSide ^= 1; const fx = rex.dir > 0 ? rex.x + 165 * RS : rex.x + 300 - 165 * RS; dust(fx, groundY(), 3);
      if (rex.v > 40) document.querySelector(".stage")?.animate([{transform: "translateY(0)"}, {transform: "translateY(1.5px)"}, {transform: "translateY(0)"}], {duration: 160});
    }
    const p = rex.ph, legs = (side, ph) => {
      const th = -24 * Math.sin(ph) * g, kn = 30 * Math.max(0, Math.cos(ph)) * g, ft = -(th + kn) + 8 * Math.max(0, -Math.cos(ph)) * g;
      pose(P["th" + side], th); pose(P["sh" + side], kn); pose(P["ft" + side], ft);
    };
    legs("N", p); legs("F", p + Math.PI);
    const roaring = rex.state === "roar" && rex.roarT < 1.85;
    rex.head = sm(rex.head, roaring ? -20 : rex.state === "roar" ? 8 : 0, roaring ? 9 : 4, dt);   // wind-up dip, then rear back
    rex.jaw = sm(rex.jaw, roaring ? 34 + Math.sin(performance.now() / 40) * 3 : 0, roaring ? 14 : 6, dt);
    rex.tail = sm(rex.tail, roaring ? -12 : 0, 3, dt);
    const tnow = performance.now() / 1000, breathe = Math.sin(tnow * 2.2);
    const bob = -3 * Math.abs(Math.sin(p)) * g + breathe * .8 * (1 - g);
    pose(P.root, 1.4 * Math.sin(2 * p) * g + (roaring ? -3 : 0), 0, bob);
    pose(P.head, rex.head - 1.6 * Math.sin(2 * p) * g + breathe * .8, 0, 0);
    pose(P.jaw, rex.jaw);
    const sw = tnow * (1.6 + g), tg = g * 5 + 3;
    pose(P.t1, rex.tail + tg * Math.sin(sw) + 2 * Math.sin(2 * p) * g);
    pose(P.t2, tg * 1.3 * Math.sin(sw - .7) + rex.tail * .5);
    pose(P.t3, tg * 1.8 * Math.sin(sw - 1.4));
    pose(P.armN, (roaring ? -30 + Math.sin(tnow * 30) * 10 : 10 * Math.sin(p)) , 0, 0);
    pose(P.armF, (roaring ? -24 + Math.sin(tnow * 30 + 1) * 10 : 10 * Math.sin(p + 1)), 0, 0);
    pose(P.brow, roaring ? 8 : 0);
    rex.blinkT -= dt; const bl = rex.blinkT < .12 ? .12 : 1; if (rex.blinkT < 0) rex.blinkT = rnd(2.5, 6);
    pose(P.eye, 0, 0, 0, 1, roaring ? 1.15 : bl);
    pose(P.iris, 0, roaring ? 0 : 1.2, 0, roaring ? .8 : 1, roaring ? .8 : 1);
    place(rex.el, rex.x, groundY() - RGND, rex.dir);
  }

  /* =====================================================================================
     BRACHIOSAURUS: gentle giant behind the cards. viewBox 0 0 380 480, feet y=456
     ===================================================================================== */
  const BC = {b: "#86b2a8", s: "#638f86", d: "#4e7770", belly: "#d9ead9"};
  const bleg = (n, x, y, near) => `<g data-n="${n}" data-p="${x + 14} ${y}"><path class="ink" stroke-width="3.6" fill="${near ? BC.b : BC.s}" d="M${x - 2} ${y - 8} C${x - 8} ${y + 30} ${x - 2} ${y + 62} ${x - 4} ${y + 92} C${x - 6} ${y + 102} ${x + 4} ${y + 104} ${x + 14} ${y + 104} C${x + 26} ${y + 104} ${x + 34} ${y + 102} ${x + 30} ${y + 92} C${x + 28} ${y + 62} ${x + 36} ${y + 30} ${x + 32} ${y - 4}Z"/>
      <path fill="${near ? BC.s : BC.d}" d="M${x + 20} ${y + 6} C${x + 26} ${y + 36} ${x + 20} ${y + 66} ${x + 22} ${y + 100} C${x + 28} ${y + 100} ${x + 33} ${y + 98} ${x + 30} ${y + 90} C${x + 28} ${y + 62} ${x + 35} ${y + 32} ${x + 31} ${y}Z"/>
      <path d="M${x} ${y + 100} l3 -6 M${x + 9} ${y + 102} l2 -6 M${x + 18} ${y + 102} l1 -6" class="ink" stroke-width="2.2"/></g>`;
  const BRA = `<svg viewBox="0 0 380 480" width="380" height="480">
    <g data-n="root" data-p="200 340">
      ${bleg("l1", 98, 352, false)}${bleg("l3", 222, 340, false)}
      <g data-n="tl1" data-p="96 334"><path class="ink" stroke-width="3.6" fill="${BC.b}" d="M102 318 C78 322 58 330 42 340 L48 356 C66 350 84 346 102 344Z"/>
        <g data-n="tl2" data-p="46 348"><path class="ink" stroke-width="3.6" fill="${BC.b}" d="M46 340 C30 348 16 358 2 374 C18 368 34 362 50 356Z"/></g></g>
      <path class="ink" stroke-width="3.8" fill="${BC.b}" d="M88 330 C98 268 182 250 264 268 C308 278 316 334 286 364 C246 396 130 398 98 374 C84 364 82 346 88 330Z"/>
      <path fill="${BC.s}" d="M96 362 C140 392 240 390 282 360 C270 384 222 396 160 394 C124 392 104 380 96 362Z"/>
      <path class="ink" stroke-width="3" fill="${BC.belly}" d="M130 380 C170 394 236 390 270 366 C252 388 210 398 166 396 C150 395 138 390 130 380Z"/>
      <path d="M130 282 C170 266 220 266 252 276" stroke="#fff" stroke-width="7" opacity=".3" fill="none" stroke-linecap="round"/>
      <path d="M150 300 q14 8 6 22 M190 294 q14 8 6 22 M228 300 q10 8 4 18" stroke="${BC.d}" stroke-width="4.5" fill="none" stroke-linecap="round" opacity=".7"/>
      ${bleg("l2", 136, 358, true)}${bleg("l4", 248, 346, true)}
      <g data-n="n1" data-p="262 292">
        <path class="ink" stroke-width="3.6" fill="${BC.b}" d="M244 300 C248 262 254 232 262 194 L286 198 C282 236 280 266 282 304Z"/>
        <path fill="${BC.s}" d="M276 200 L286 198 C282 236 280 266 282 302 L272 300 C272 266 272 236 276 200Z"/>
        <g data-n="n2" data-p="273 202">
          <path class="ink" stroke-width="3.6" fill="${BC.b}" d="M262 206 C266 170 270 140 274 104 L296 108 C294 144 290 176 286 210Z"/>
          <path fill="${BC.s}" d="M287 110 L296 108 C294 144 290 176 286 208 L278 207 C281 176 284 144 287 110Z"/>
          <g data-n="n3" data-p="285 110">
            <path class="ink" stroke-width="3.6" fill="${BC.b}" d="M274 112 C276 90 280 70 284 48 L304 50 C302 72 300 94 296 114Z"/>
            <g data-n="head" data-p="293 50">
              <path class="ink" stroke-width="3.6" fill="${BC.b}" d="M278 46 C276 22 312 12 336 22 C350 28 350 44 336 50 L300 56 C286 56 278 54 278 46Z"/>
              <path class="ink" stroke-width="3" fill="${BC.b}" d="M288 24 C290 8 306 6 312 20Z"/>
              <path fill="${BC.s}" d="M282 48 C296 54 320 52 344 44 C340 50 330 52 318 53 L300 56 C290 56 284 53 282 48Z"/>
              <g data-n="jaw" data-p="310 52"><path class="ink" stroke-width="3" fill="${BC.s}" d="M302 51 L338 48 C338 57 322 62 306 59Z"/></g>
              <path d="M326 47 q6 2 12 -2" class="ink" stroke-width="2.2" fill="none"/>
              <ellipse cx="318" cy="42" rx="6" ry="3.4" fill="#ff8fa3" opacity=".55"/>
              <g class="eyeOpen" data-n="eye" data-p="305 33">
                <path class="ink" stroke-width="2.4" fill="#fff" d="M296 33 C298 25 312 24 314 32 C312 41 298 41 296 33Z"/>
                <g data-n="iris" data-p="305 33"><circle cx="305.5" cy="33" r="5" fill="#2c4a66"/><circle cx="305.5" cy="33" r="2.6" fill="${INK}"/><circle cx="307.6" cy="30.8" r="1.9" fill="#fff"/><circle cx="303.6" cy="35.4" r=".9" fill="#fff"/></g>
                <path d="M296 30 l-4 -3 M298 27 l-3 -4" class="ink" stroke-width="2"/></g>
              <path class="eyeHappy ink" style="display:none" stroke-width="3" fill="none" d="M297 35 Q305 25 313 35"/>
            </g></g></g></g>
    </g></svg>`;
  const bra = {el: el(BRA, "brachio", 1, 380, 480), x: -400, dir: 1, v: 0, ph: 0, state: "away", t: rnd(5, 12), reach: 0, reachT: 0, eatT: 0, blinkT: 3};
  bra.P = rig(bra.el.firstElementChild);
  const rotAround = (pt, pv, deg) => { const a = deg * Math.PI / 180, dx = pt.x - pv.x, dy = pt.y - pv.y; return {x: pv.x + dx * Math.cos(a) - dy * Math.sin(a), y: pv.y + dx * Math.sin(a) + dy * Math.cos(a)}; };
  function braHead(reach) {                      // forward kinematics of the 3-segment neck
    const a = reach / 3; let mouth = {x: 322, y: 52}, j3 = {x: 285, y: 110}, j2 = {x: 273, y: 202};
    mouth = rotAround(mouth, j3, a); mouth = rotAround(mouth, j2, a); j3 = rotAround(j3, j2, a);
    mouth = rotAround(mouth, {x: 262, y: 292}, a);
    return mouth;
  }
  function stepBra(dt) {
    const s = Math.min(1.5, (H() * .9) / 480), w = 380 * s, svg = bra.el.firstElementChild, P = bra.P;
    if (svg._s !== s) { svg._s = s; svg.setAttribute("width", w); svg.setAttribute("height", 480 * s); bra.el.style.width = w + "px"; bra.el.style.height = 480 * s + "px"; bra.el.style.transformOrigin = `${w / 2}px 0`; }
    if (bra.state === "away") {
      bra.el.style.display = "none"; bra.t -= dt;
      if (bra.t <= 0) { bra.dir = Math.random() < .5 ? 1 : -1; bra.x = bra.dir > 0 ? -w : W(); bra.state = "walk"; }
      return;
    }
    bra.el.style.display = "block";
    const top = groundY() + 4 - 456 * s;
    const toScreen = pt => ({x: bra.x + (bra.dir > 0 ? pt.x : 380 - pt.x) * s, y: top + pt.y * s});
    let tv = 0;
    if (bra.state === "walk") {
      tv = 16;
      const h = toScreen(braHead(0)), c = cards.find(c => h.x > c.l + 40 && h.x < c.r - 40 && h.y < c.t + 30);
      if (c && Math.random() < .3 * dt) {
        let best = 0, bd = 1e9;
        for (let a = 0; a <= 60; a += 1.5) { const m = toScreen(braHead(a)); const d = Math.abs(m.y - (c.t - 4)); if (d < bd) { bd = d; best = a; } }
        bra.reachT = best; bra.state = "eat"; bra.eatT = rnd(6, 11);
      }
      if (bra.x > W() + 40 || bra.x < -w - 40) { bra.state = "away"; bra.t = rnd(50, 120); return; }
    } else if (bra.state === "eat") {
      bra.eatT -= dt; if (bra.eatT <= 0) { bra.reachT = 0; bra.state = "walk"; }
    }
    bra.v = sm(bra.v, tv, 1.2, dt);
    bra.x += bra.dir * bra.v * dt;
    bra.ph += bra.v * dt / 90 * Math.PI * 2;
    bra.reach = sm(bra.reach, bra.reachT, 1.6, dt);
    const g = Math.min(1, bra.v / 10), p = bra.ph, tn = performance.now() / 1000;
    pose(P.l1, 9 * Math.sin(p) * g); pose(P.l4, 9 * Math.sin(p) * g);
    pose(P.l2, 9 * Math.sin(p + Math.PI) * g); pose(P.l3, 9 * Math.sin(p + Math.PI) * g);
    pose(P.root, .6 * Math.sin(2 * p) * g, 0, -2 * Math.abs(Math.sin(p)) * g + Math.sin(tn * 1.4) * .8);
    const r3 = bra.reach / 3, sway = Math.sin(tn * .9) * 1.6 * (1 - Math.min(1, bra.reach / 10));
    pose(P.n1, r3 + sway); pose(P.n2, r3 + sway * .6); pose(P.n3, r3 + sway * .4);
    const eating = bra.state === "eat" && Math.abs(bra.reach - bra.reachT) < 3;
    pose(P.head, eating ? Math.sin(tn * 7) * 2 : 0);
    pose(P.jaw, eating ? 7 + 7 * Math.sin(tn * 9) : 0);
    pose(P.tl1, 4 * Math.sin(tn * 1.1)); pose(P.tl2, 7 * Math.sin(tn * 1.1 - .8));
    show(bra.el, ".eyeOpen", !eating); show(bra.el, ".eyeHappy", eating);
    bra.blinkT -= dt; if (bra.blinkT < 0) bra.blinkT = rnd(3, 7);
    pose(P.eye, 0, 0, 0, 1, bra.blinkT < .14 ? .1 : 1);
    place(bra.el, bra.x, top, bra.dir);
  }

  /* =====================================================================================
     PTEROSAUR: circles cards (in front, then behind), carries banners. viewBox -100 -60 200 120
     ===================================================================================== */
  const PC = {b: "#c77b55", s: "#9a5338", m: "#e8a27a", ms: "#c47a55", crest: "#ff7043"};
  const wing = (n, far) => `<g data-n="sh${n}" data-p="2 -4">
      <path class="ink" stroke-width="2.6" fill="${far ? PC.ms : PC.m}" d="M4 -4 C-6 -22 -20 -32 -34 -38 L-30 -20 C-20 -12 -8 -2 4 2Z"/>
      <g data-n="wr${n}" data-p="-33 -37">
        <path class="ink" stroke-width="2.6" fill="${far ? PC.ms : PC.m}" d="M-34 -39 C-56 -46 -80 -46 -98 -42 C-78 -32 -52 -24 -30 -20Z"/>
        <path fill="${far ? PC.s : PC.ms}" d="M-30 -20 C-52 -26 -74 -34 -96 -41 C-78 -30 -56 -24 -40 -21Z" opacity=".8"/>
        <path d="M-34 -39 C-56 -46 -80 -46 -98 -42" stroke="${INK}" stroke-width="4" fill="none" stroke-linecap="round"/></g>
      <path d="M4 -4 C-6 -22 -20 -32 -34 -38" stroke="${INK}" stroke-width="4.2" fill="none" stroke-linecap="round"/></g>`;
  const PT = `<svg width="200" height="120" viewBox="-100 -60 200 120">
    <g data-n="root" data-p="0 0">
      ${wing("F", true)}
      <path d="M-14 6 l-7 13 M-6 7 l-3 14" class="ink" stroke-width="3"/>
      <path class="ink" stroke-width="2.8" fill="${PC.b}" d="M-28 2 C-18 -9 12 -9 24 -2 C16 8 -12 10 -28 2Z"/>
      <path fill="${PC.s}" d="M-24 4 C-10 9 10 7 22 0 C14 8 -10 10 -24 4Z"/>
      <path d="M-30 1 L-44 3 L-30 5Z" class="ink" stroke-width="2.2" fill="${PC.b}"/>
      <g data-n="head" data-p="20 -2">
        <path class="ink" stroke-width="2.6" fill="${PC.crest}" d="M16 -6 L-10 -24 L24 -3Z"/>
        <path class="ink" stroke-width="2.6" fill="${PC.b}" d="M14 -7 C22 -10 30 -8 34 -5 L66 0 L34 4 C26 6 18 4 14 0Z"/>
        <path d="M34 1 L64 0" stroke="${INK}" stroke-width="1.6"/>
        <ellipse cx="26" cy="-3.5" rx="3.6" ry="3.2" fill="#fff" class="ink" stroke-width="1.6"/><circle cx="27" cy="-3.5" r="1.8" fill="${INK}"/><circle cx="27.8" cy="-4.4" r=".7" fill="#fff"/>
      </g>
      ${wing("N", false)}
    </g></svg>`;
  const pt = {el: el(PT, "ptera", 1, 200, 120), x: -300, y: 140, vx: 1, vy: 0, path: [], wait: 3, front: true, banner: null, bannerEl: null, fl: 0, flip: 1, pitch: 0, glide: 0};
  pt.P = rig(pt.el.firstElementChild);
  pt.el.addEventListener("click", () => doLoop());
  function ptEnter() { const left = Math.random() < .5; pt.x = left ? -200 : W() + 200; pt.y = rnd(90, H() * .45); pt.vx = left ? 1 : -1; pt.vy = 0; pt.flip = left ? 1 : -1; }
  function tourAround(c) {
    const o = 90, side = Math.random() < .5, L = c.l - o, R = c.r + o, hi = c.t + c.h * .3, lo = c.t + c.h * .78;
    const lap = side ? [{x: L, y: hi, f: true}, {x: R, y: hi, f: false}, {x: R + 30, y: lo}, {x: L, y: lo, f: true}, {x: L - 30, y: hi}]
                     : [{x: R, y: hi, f: true}, {x: L, y: hi, f: false}, {x: L - 30, y: lo}, {x: R, y: lo, f: true}, {x: R + 30, y: hi}];
    return Math.random() < .5 ? lap : lap.concat(lap);
  }
  function ptMission() {
    if (pt.banner) return;
    const t = cards.filter(c => c.w > 220), exit = Math.random() < .5 ? {x: -320, y: rnd(60, H() * .5), f: true} : {x: W() + 320, y: rnd(60, H() * .5), f: true};
    if (!t.length) { pt.path = [{x: W() / 2, y: rnd(80, 200), f: true}, exit]; return; }
    const c1 = pick(t), c2 = Math.random() < .35 ? pick(t) : null;
    pt.path = [...tourAround(c1), ...(c2 && c2 !== c1 ? tourAround(c2) : []), {x: rnd(200, W() - 200), y: rnd(70, 140), f: true}, exit];
  }
  function doLoop() {
    const cx = pt.x, cy = pt.y - 70, d = pt.vx >= 0 ? 1 : -1, pts = [];
    for (let i = 1; i <= 12; i++) { const a = Math.PI / 2 + d * i * Math.PI / 6; pts.push({x: cx + Math.cos(a) * 70 * d, y: cy + Math.sin(a) * 70, f: true}); }
    pt.path = pts.concat(pt.path);
  }
  function bannerFlight(text) {
    pt.banner = text;
    if (!pt.bannerEl) pt.bannerEl = el("", "banner", 6);
    const w = Math.min(540, 46 + text.length * 8.8);
    pt.bannerEl.innerHTML = `<svg width="${w + 46}" height="70"><path d="M${w + 44} 4 L${w + 4} 28 M${w + 38} 4 L${w + 4} 44" stroke="${INK}" stroke-width="1.8"/>
      <g class="cloth"><path d="M2 20 L${w} 20 L${w} 56 L2 56 L12 38Z" fill="#fff4d6" stroke="${INK}" stroke-width="2.6" stroke-linejoin="round"/>
      <path d="M14 50 L${w - 4} 50" stroke="#f0d9a6" stroke-width="5"/>
      <text x="${w / 2 + 6}" y="43" text-anchor="middle" font-family="Segoe UI Variable Display,Segoe UI" font-size="15.5" font-weight="800" fill="#7a2e12">${text.replace(/[&<>]/g, "")}</text></g></svg>`;
    pt.bannerW = w + 46; pt.bannerEl.style.display = "block";
    const lowest = Math.max(0, ...cards.map(c => c.b));
    const y = lowest && H() - lowest > 170 ? lowest + 40 : 40;
    pt.x = -pt.bannerW - 160; pt.y = y; pt.vx = 1; pt.vy = 0; pt.wait = 0; pt.front = true; pt.flip = 1;
    pt.path = [{x: W() * .5, y: y + 6, f: true}, {x: W() + pt.bannerW + 260, y, f: true}];
  }
  function stepPt(dt) {
    if (pt.wait > 0) { pt.wait -= dt; pt.el.style.display = "none"; if (pt.wait <= 0) { ptEnter(); ptMission(); } return; }
    pt.el.style.display = "block";
    const tgt = pt.path[0];
    if (!tgt) { pt.wait = pt.banner ? rnd(6, 14) : rnd(16, 40); if (pt.banner) { pt.banner = null; pt.bannerEl.style.display = "none"; } return; }
    const sp = pt.banner ? 180 : 220, dx = tgt.x - pt.x, dy = tgt.y - pt.y, d = Math.hypot(dx, dy) || 1, k = Math.min(1, dt * (pt.banner ? 1.1 : 1.9));
    pt.vx += (dx / d * sp - pt.vx) * k; pt.vy += (dy / d * sp - pt.vy) * k;
    pt.x += pt.vx * dt; pt.y += pt.vy * dt;
    if (d < 44) { const p = pt.path.shift(); if (p.f !== undefined) pt.front = p.f; }
    // flapping: fast powerful downstroke, slower upstroke; glides when diving
    pt.glide = sm(pt.glide, pt.vy > 50 && !pt.banner ? 1 : 0, 3, dt);
    pt.fl += dt * (pt.banner ? 7.5 : 8.5) * (1 - pt.glide * .85);
    const f = Math.sin(pt.fl + .45 * Math.sin(pt.fl)), amp = 1 - pt.glide * .8, rest = pt.glide * 12;
    pose(pt.P.shN, 34 * f * amp + rest); pose(pt.P.wrN, 22 * Math.sin(pt.fl - .9) * amp);
    pose(pt.P.shF, 30 * f * amp + rest + 6); pose(pt.P.wrF, 20 * Math.sin(pt.fl - 1) * amp);
    pose(pt.P.root, 0, 0, -3 * f * amp);
    pose(pt.P.head, clamp(-pt.vy / 30, -10, 10));
    pt.flip = sm(pt.flip, pt.vx < 0 ? -1 : 1, 5, dt);                              // smooth turn instead of a snap
    pt.pitch = sm(pt.pitch, clamp(Math.atan2(pt.vy, Math.abs(pt.vx)), -.55, .55), 4, dt);
    pt.el.style.zIndex = pt.front ? 6 : 1;
    pt.el.style.transform = `translate3d(${(pt.x - 100).toFixed(1)}px,${(pt.y - 60).toFixed(1)}px,0) scale(${Math.abs(pt.flip) < .15 ? .15 * Math.sign(pt.flip || 1) : pt.flip},1) rotate(${pt.pitch}rad)`;
    if (pt.banner && pt.bannerEl) pt.bannerEl.style.transform = `translate3d(${pt.x - 4 - pt.bannerW}px,${pt.y + 4}px,0)`;
  }

  /* =====================================================================================
     PIP: the baby triceratops companion. viewBox 0 0 130 110, feet y=104
     ===================================================================================== */
  const PG = {b: "#8fd16f", s: "#69b04f", belly: "#fbefc0", frill: "#ffa040", fs: "#e8792a", spot: "#ffd27e"};
  const pleg = (n, x, near) => `<g data-n="${n}" data-p="${x + 6} 86"><path class="ink" stroke-width="2.6" fill="${near ? PG.b : PG.s}" d="M${x} 84 L${x} 99 C${x} 105 ${x + 12} 105 ${x + 12} 99 L${x + 12} 84Z"/><path d="M${x + 3} 102 v-3 M${x + 7} 102 v-3" class="ink" stroke-width="1.4"/></g>`;
  const PIP = `<svg width="120" height="102" viewBox="0 0 130 110">
    <g data-n="root" data-p="62 104">
      <ellipse cx="62" cy="105" rx="34" ry="4" fill="rgba(0,0,0,.18)"/>
      <g data-n="body" data-p="62 104">
        ${pleg("lgA", 36, false)}${pleg("lgB", 70, false)}
        <g data-n="tail" data-p="32 80"><path class="ink" stroke-width="2.6" fill="${PG.b}" d="M36 72 C22 70 10 74 3 83 C14 85 24 83 36 86Z"/></g>
        <path class="ink" stroke-width="2.8" fill="${PG.b}" d="M28 78 C28 62 44 56 60 56 C78 56 92 64 92 78 C92 92 78 98 60 98 C42 98 28 92 28 78Z"/>
        <path fill="${PG.s}" d="M30 84 C36 94 50 98 62 98 C76 98 88 92 91 84 C86 94 74 99 60 99 C46 99 34 94 30 84Z"/>
        <path class="ink" stroke-width="2.2" fill="${PG.belly}" d="M46 92 C54 97 70 97 80 91 C76 97 66 99 60 99 C54 99 50 97 46 92Z"/>
        <path d="M40 64 q6 -4 12 0 M54 60 q6 -4 12 0 M68 62 q5 -3 10 0" stroke="${PG.s}" stroke-width="3" fill="none" stroke-linecap="round"/>
        <path d="M44 63 C52 58 64 58 72 60" stroke="#fff" stroke-width="3" opacity=".45" fill="none" stroke-linecap="round"/>
        ${pleg("lgC", 46, true)}${pleg("lgD", 78, true)}
        <g data-n="head" data-p="84 70">
          <path class="ink" stroke-width="2.8" fill="${PG.frill}" d="M70 54 C64 24 100 6 121 24 C128 34 124 50 112 57Z"/>
          <path fill="${PG.fs}" d="M72 50 C76 56 100 58 112 55 C118 52 122 46 123 38 C122 50 116 56 110 58 L72 54Z"/>
          <circle cx="86" cy="26" r="3" fill="${PG.spot}"/><circle cx="100" cy="20" r="3" fill="${PG.spot}"/><circle cx="113" cy="26" r="3" fill="${PG.spot}"/><circle cx="118" cy="38" r="2.6" fill="${PG.spot}"/>
          <path class="ink" stroke-width="2.8" fill="${PG.b}" d="M77 64 C75 46 96 38 112 44 C125 50 127 66 117 75 C107 83 86 83 80 75Z"/>
          <path fill="${PG.s}" d="M79 70 C84 80 104 82 116 74 C110 82 96 84 86 80 C82 78 80 74 79 70Z"/>
          <path class="ink" stroke-width="2" fill="#fff6e0" d="M94 45 L97 30 L101 45Z M105 47 L112 33 L112 49Z"/>
          <path class="ink" stroke-width="2" fill="#fff6e0" d="M119 58 L128 51 L124 63Z"/>
          <ellipse cx="96" cy="70" rx="5" ry="3" fill="#ff8fa3" opacity=".6"/>
          <path d="M93 69 l2 -2 M97 69 l2 -2" stroke="#e86a7a" stroke-width="1" />
          <g class="f-normal f-love">
            <g data-n="eye" data-p="104 58">
              <ellipse cx="104" cy="58" rx="7.4" ry="9" fill="#fff" class="ink" stroke-width="2.2"/>
              <g data-n="iris" data-p="104 58">
                <ellipse class="f-normal" cx="105" cy="59" rx="5.4" ry="7" fill="#3b2a1a"/>
                <ellipse class="f-normal" cx="105" cy="61" rx="4.2" ry="4.4" fill="#6b4a2c"/>
                <circle class="f-normal" cx="107.4" cy="55.4" r="2.6" fill="#fff"/><circle class="f-normal" cx="102.8" cy="62.6" r="1.2" fill="#fff"/>
                <path class="f-love ink" stroke-width="1.4" fill="#ff5d8f" d="M105 65 C96 59 97 52 101.5 52 C103.5 52 105 54 105 55 C105 54 106.5 52 108.5 52 C113 52 114 59 105 65Z"/>
              </g></g>
            <path d="M97 49 q7 -4 14 0" class="ink" stroke-width="2.2" fill="none"/></g>
          <g class="f-happy"><path class="ink" stroke-width="2.8" fill="none" d="M97 60 Q104 50 111 60"/><path d="M96 48 q7 -3 14 1" class="ink" stroke-width="2" fill="none"/></g>
          <g class="f-sleep"><path class="ink" stroke-width="2.6" fill="none" d="M97 59 Q104 64 111 59"/><path d="M98 61 l-2 3 M102 62.5 l-1 3.4 M106 62.5 l1 3.4" class="ink" stroke-width="1.6"/>
            <circle data-n="bubble" data-p="125 64" cx="125" cy="64" r="5" fill="rgba(200,235,255,.7)" stroke="#7ab8d9" stroke-width="1.4"/></g>
          <g class="f-shock"><ellipse cx="104" cy="57" rx="9" ry="10.5" fill="#fff" class="ink" stroke-width="2.4"/><circle cx="104" cy="58" r="2" fill="${INK}"/>
            <path d="M84 48 v8 M89 46 v9 M94 46 v8" stroke="#5b8fd9" stroke-width="2" stroke-linecap="round"/>
            <path d="M95 44 q9 -6 18 0" class="ink" stroke-width="2.2" fill="none"/></g>
          <g class="m-smile"><path class="ink" stroke-width="2.2" fill="none" d="M114 71 q-5 4 -10 1"/></g>
          <g class="m-open"><path class="ink" stroke-width="2.2" fill="#8a2430" d="M103 70 C105 79 115 79 117 70Z"/><path fill="#ff7b8a" d="M106 75 C108 78 113 78 115 75 C113 73 108 73 106 75Z"/></g>
          <g class="m-o"><ellipse cx="110" cy="74" rx="3.6" ry="5" fill="#8a2430" class="ink" stroke-width="2"/></g>
        </g>
      </g>
    </g></svg>`;
  const PW = 120, PH = 102, PS = 120 / 130, PG_Y = 104 * PS;
  const pip = {el: el(PIP, "pip", 7, PW, PH), x: W() * .08, y: groundY(), on: "ground", state: "sit", t: 4, flip: 1, fdir: 1, tx: 0, jump: null, cheer: 0,
    v: 0, ph: 0, face: "", mouth: "", blinkT: 3, squash: 0, sqV: 0, lookX: 0, lookY: 0, headA: 0, scaredT: 0, emoT: 0};
  pip.P = rig(pip.el.firstElementChild);
  pip.el.addEventListener("click", e => { window.Actors?.onCatClick?.(e); pipFace("love", 2); emote("heart", pip.x + PW * .7, pip.y - PH - 20); pip.sqV -= 3; });
  const surfY = on => on === "ground" ? groundY() : (card(on) ? card(on).t + 2 : null);
  const surfX = on => { const c = on !== "ground" && card(on); return c ? [c.l + 6, c.r - PW - 6] : [16, W() - PW - 16]; };
  let faceHold = 0, faceHeld = "";
  function pipFace(f, hold = 0) { if (hold) { faceHold = hold; faceHeld = f; } }
  function setFace(f, m) {
    if (f === pip.face && m === pip.mouth) return; pip.face = f; pip.mouth = m;
    const r = pip.el;
    ["normal", "love", "happy", "sleep", "shock"].forEach(k => show(r, ".f-" + k, false));
    show(r, ".f-" + f, true);
    if (f === "normal" || f === "love") { show(r, ".f-normal.f-love", true); show(r, ".f-normal:not(.f-love)", f === "normal"); show(r, ".f-love:not(.f-normal)", f === "love"); }
    ["smile", "open", "o"].forEach(k => show(r, ".m-" + k, k === m));
  }
  function pipSet(s) { pip.state = s; }
  function pipJumpTo(to) {
    const [a, b] = surfX(to), y1 = surfY(to); if (y1 == null) return false;
    const x1 = clamp(pip.x + rnd(-240, 240), a, b);
    pip.jump = {x0: pip.x, y0: pip.y, x1, y1, on: to, t: -0.16, d: .7 + Math.abs(y1 - pip.y) / 1400, h: 60 + Math.max(0, pip.y - y1) * .35};
    pip.fdir = x1 < pip.x ? -1 : 1; pipSet("jump"); return true;
  }
  function pipDecide() {
    if ((window.S?.idle_seconds ?? 0) > 300) { pipSet("sleep"); pip.t = 5; return; }
    const r = Math.random();
    if (r < .3 && cards.length) {
      const opts = cards.filter(c => c.k !== pip.on && c.w > PW + 30);
      const to = pip.on !== "ground" && Math.random() < .4 ? "ground" : (opts.length ? pick(opts).k : "ground");
      if (pipJumpTo(to)) return;
    }
    if (r < .72) { const [a, b] = surfX(pip.on); pip.tx = clamp(pip.x + rnd(-280, 280), a, b); pip.fdir = pip.tx < pip.x ? -1 : 1; pipSet("walk"); return; }
    pipSet("sit"); pip.t = rnd(5, 12);
    if (Math.random() < .3) emote(pick(["note", "sparkle", "?"]), pip.x + PW * .75, pip.y - PH - 12);
  }
  function stepPip(dt) {
    const P = pip.P, wasSleep = pip.state === "sleep", tn = performance.now() / 1000;
    if (pip.cheer > 0) pip.cheer -= dt;
    if (faceHold > 0) faceHold -= dt;
    let landed = false;
    if (pip.state === "jump" && pip.jump) {
      const j = pip.jump; j.t += dt / j.d;
      if (j.t < 0) { pip.squash = sm(pip.squash, -.22, 18, dt); }                 // anticipation crouch
      else {
        const t = Math.min(1, j.t), e = t;                                           // linear x, ballistic y
        pip.x = j.x0 + (j.x1 - j.x0) * e; pip.y = j.y0 + (j.y1 - j.y0) * t - 4 * j.h * t * (1 - t);
        pip.squash = sm(pip.squash, t < .5 ? .16 : -.04, 10, dt);                    // stretch on the way up
        if (t >= 1) { pip.on = j.on; pip.jump = null; pipSet("sit"); pip.t = rnd(3, 8); pip.squash = -.26; pip.sqV = 0; landed = true; dust(pip.x + PW / 2, pip.y, 2); }
      }
    } else {
      const sy = surfY(pip.on);
      if (sy == null) { pip.jump = {x0: pip.x, y0: pip.y, x1: pip.x, y1: groundY(), on: "ground", t: 0, d: .6, h: 30}; pipSet("jump"); }
      else pip.y = sy;
      const [a, b] = surfX(pip.on); pip.x = clamp(pip.x, a, Math.max(a, b));
      if (rex.state !== "away" && pip.on === "ground" && Math.abs(rex.x + 150 - pip.x) < 380 && pip.state !== "sleep" && pip.state !== "jump") {
        const safe = cards.filter(c => c.w > PW + 30);           // the T. rex is coming: shriek, then hop onto a card
        if (safe.length && pipJumpTo(pick(safe).k)) { pip.scaredT = 3; emote("!", pip.x + PW * .7, pip.y - PH - 18); setTimeout(() => emote("sweat", pip.x + PW * .55, pip.y - PH + 6), 300); }
      }
      if (pip.state !== "sleep" && pip.state !== "jump" && pt.front && pt.el.style.display !== "none" && dist(pt, {x: pip.x + PW / 2, y: pip.y - PH / 2}) < 240) {
        if (pip.state !== "watch") { pipSet("watch"); pip.t = 1.6; if (pip.emoT <= 0) { emote("sparkle", pip.x + PW * .7, pip.y - PH - 14); pip.emoT = 8; } }
        pip.fdir = pt.x < pip.x + PW / 2 ? -1 : 1;
      }
      const fly = dflies.find(f => f.rest && f.on === pip.on && Math.abs(f.x - pip.x) < 260);
      if (fly && pip.state === "sit") { pip.tx = clamp(fly.x - PW / 2, a, b); pip.fdir = pip.tx < pip.x ? -1 : 1; pipSet("walk"); }
      if (pip.state === "walk") {
        const dx = pip.tx - pip.x, want = Math.min(pip.scaredT > 0 ? 130 : 60, Math.abs(dx) * 2.4);
        pip.v = sm(pip.v, want, 6, dt);
        const step = pip.v * dt * Math.sign(dx);
        if (Math.abs(dx) <= Math.max(1, Math.abs(step))) { pip.x = pip.tx; pipSet("sit"); pip.t = rnd(4, 10); } else pip.x += step;
      } else { pip.v = sm(pip.v, 0, 8, dt); if (pip.state !== "jump") { pip.t -= dt; if (pip.t <= 0) pipDecide(); } }
    }
    if (pip.scaredT > 0) pip.scaredT -= dt; if (pip.emoT > 0) pip.emoT -= dt;
    if (wasSleep && (window.S?.idle_seconds ?? 0) < 60) { pipSet("sit"); pip.t = 3; window.Actors?.onWake?.(); pip.sqV -= 4; emote("!", pip.x + PW * .7, pip.y - PH - 16); }
    // squash & stretch spring (overshoots a little, like hand-drawn animation)
    pip.sqV += (-pip.squash * 180 - pip.sqV * 14) * dt; if (pip.state !== "jump" || pip.jump?.t >= 1) pip.squash += pip.sqV * dt;
    const sleeping = pip.state === "sleep";
    // gait
    pip.ph += pip.v * dt / 34 * Math.PI * 2;
    const g = Math.min(1, pip.v / 30), p = pip.ph;
    pose(P.lgA, 22 * Math.sin(p) * g); pose(P.lgD, 22 * Math.sin(p) * g);
    pose(P.lgB, 22 * Math.sin(p + Math.PI) * g); pose(P.lgC, 22 * Math.sin(p + Math.PI) * g);
    const cheerHop = pip.cheer > 0 ? Math.abs(Math.sin(pip.cheer * 8)) : 0;
    const hop = -5 * Math.abs(Math.sin(p)) * g - cheerHop * 34;
    const breathe = Math.sin(tn * (sleeping ? 1.6 : 2.6)) * (sleeping ? .05 : .025);
    const sq = pip.squash + (pip.cheer > 0 && cheerHop < .15 ? -.15 : 0);
    pose(P.body, 0, 0, sleeping ? 8 : 0, 1 - sq * .6 + breathe * .3, 1 + sq + breathe);
    pose(P.root, pip.state === "jump" && pip.jump?.t > 0 ? -8 : 0, 0, hop);
    pose(P.tail, Math.sin(tn * (pip.cheer > 0 || pip.scaredT > 0 ? 18 : 4 + g * 6)) * (sleeping ? 2 : 14));
    // head: looks at whatever is interesting, bobs with the gait, droops asleep
    let look = null;
    if (pt.el.style.display !== "none" && pt.front) look = pt; else if (dist(mouse, {x: pip.x + PW / 2, y: pip.y - PH / 2}) < 420) look = mouse;
    const ex = pip.x + PW * (pip.fdir > 0 ? .8 : .2), ey = pip.y - PH * .45;
    const lx = look ? clamp((look.x - ex) / 120, -1, 1) * pip.fdir : 0, ly = look ? clamp((look.y - ey) / 120, -1, 1) : 0;
    pip.lookX = sm(pip.lookX, lx, 8, dt); pip.lookY = sm(pip.lookY, ly, 8, dt);
    pip.headA = sm(pip.headA, sleeping ? 14 : pip.cheer > 0 ? -10 * Math.sin(tn * 12) : ly * 9 + 3 * Math.sin(p * 2) * g, 7, dt);
    pose(P.head, pip.headA);
    pose(P.iris, 0, pip.lookX * 2.2, pip.lookY * 2.6);
    pip.blinkT -= dt; if (pip.blinkT < 0) pip.blinkT = rnd(2, 5);
    pose(P.eye, 0, 0, 0, 1, pip.blinkT < .13 ? .1 : 1);
    pose(P.bubble, 0, 0, 0, .5 + .7 * (.5 + .5 * Math.sin(tn * 1.6)), .5 + .7 * (.5 + .5 * Math.sin(tn * 1.6)));
    // expression
    let f = "normal", m = "smile";
    if (sleeping) { f = "sleep"; m = "o"; }
    else if (pip.scaredT > 0) { f = "shock"; m = "open"; }
    else if (pip.cheer > 0 || landed) { f = "happy"; m = "open"; }
    else if (pip.state === "watch") { m = "o"; }
    if (faceHold > 0) { f = faceHeld; m = faceHeld === "love" ? "open" : m; }
    setFace(f, m);
    pip.flip = sm(pip.flip, pip.fdir, 12, dt);
    const fx = Math.abs(pip.flip) < .2 ? .2 * Math.sign(pip.flip || 1) : pip.flip;
    pip.el.style.transform = `translate3d(${pip.x.toFixed(1)}px,${(pip.y - PG_Y).toFixed(1)}px,0) scaleX(${fx.toFixed(3)})`;
    const bub = document.getElementById("bubble");
    if (bub) { bub.style.left = clamp(pip.x + 60, 10, W() - 320) + "px"; bub.style.top = Math.max(64, pip.y - PH - 8 + hop) + "px"; }
  }

  /* =====================================================================================
     small perching pterosaurs (a flock of 3) - they flap with jointed wings, hop, and scatter
     ===================================================================================== */
  const SP = `<svg width="46" height="46" viewBox="-23 -23 46 46">
    <g class="perched"><path class="ink" stroke-width="2" fill="#a86244" d="M-4 18 C-10 10 -10 -2 -1 -8 C7 -4 8 8 4 18Z"/>
      <path d="M-6 0 C-11 6 -10 13 -6 17" stroke="${INK}" stroke-width="3.4" fill="none" stroke-linecap="round"/>
      <g data-n="head" data-p="-1 -8"><path class="ink" stroke-width="1.8" fill="#ff7043" d="M-1 -8 L-11 -17 L1 -10Z"/><path class="ink" stroke-width="1.8" fill="#a86244" d="M-2 -10 C2 -12 6 -11 8 -9 L20 -7 L8 -5 C4 -4 0 -6 -2 -7Z"/><circle cx="3" cy="-8.6" r="1.4" fill="${INK}"/><circle cx="3.4" cy="-9.1" r=".5" fill="#fff"/></g>
      <path d="M-4 18 v4 M1 18 v4" class="ink" stroke-width="1.6"/></g>
    <g class="flying">
      <g data-n="wl" data-p="0 0"><path class="ink" stroke-width="1.8" fill="#e8a27a" d="M0 0 C-6 -10 -14 -14 -22 -14 C-16 -6 -8 0 0 3Z"/></g>
      <path class="ink" stroke-width="1.8" fill="#a86244" d="M-8 2 C-2 -3 6 -3 9 1 C5 5 -4 5 -8 2Z"/><path class="ink" stroke-width="1.6" fill="#a86244" d="M8 0 L20 1 L8 3Z"/><path class="ink" stroke-width="1.6" fill="#ff7043" d="M6 -1 L-1 -7 L8 0Z"/>
      <g data-n="wr" data-p="0 0"><path class="ink" stroke-width="1.8" fill="#f2b48e" d="M0 0 C6 -10 14 -14 22 -14 C16 -6 8 0 0 3Z"/></g></g></svg>`;
  const flock = [0, 1, 2].map(i => {
    const b = {el: el(SP, "sptera", 6, 46, 46), i, x: -100, y: -100, vx: 0, vy: 0, state: "away", t: rnd(3, 12) + i * .7, on: null, ox: 0, flip: 1, hopT: rnd(2, 6), hopY: 0, fl: rnd(0, 6), fly: true};
    b.P = rig(b.el.firstElementChild); return b;
  });
  const spFly = (b, on) => { if (b.fly === on) return; b.fly = on; show(b.el, ".flying", on); show(b.el, ".perched", !on); };
  flock.forEach(b => { b.fly = null; spFly(b, true); });
  function spLand(b) {
    const spots = cards.filter(c => c.w > 200); if (!spots.length) { b.t = 8; return; }
    const other = flock.find(o => o !== b && o.on && card(o.on));
    const c = other ? card(other.on) : pick(spots);
    b.on = c.k; b.ox = clamp((flock.find(o => o !== b && o.on === c.k)?.ox ?? rnd(30, c.w - 60)) + rnd(-50, 50), 14, c.w - 44);
    const left = Math.random() < .5; b.x = left ? -60 : W() + 60; b.y = rnd(40, 200); b.state = "fly"; spFly(b, true);
  }
  function scatterAll(from, radius) {
    flock.forEach(o => { if (o.state === "perch" && dist({x: o.x, y: o.y}, from) < radius) { o.state = "flee"; spFly(o, true); o.vy = -190; o.vx = (o.x < W() / 2 ? -1 : 1) * 150; } });
    dflies.forEach(f => { if (f.rest) dfTarget(f, true); });
  }
  function stepSp(b, dt) {
    if (isNight()) { b.el.style.display = "none"; return; }
    b.el.style.display = "block";
    if (b.state === "away") { b.t -= dt; if (b.t <= 0) spLand(b); b.el.style.transform = "translate3d(-200px,-200px,0)"; return; }
    const c = b.on && card(b.on);
    if (b.state === "fly") {
      if (!c) b.state = "flee";
      else {
        const tx = c.l + b.ox, ty = c.t - 40, dx = tx - b.x, dy = ty - b.y, d = Math.hypot(dx, dy), sp = Math.min(210, 30 + d * 1.5);
        b.vx += (dx / (d || 1) * sp - b.vx) * Math.min(1, dt * 3); b.vy += (dy / (d || 1) * sp - b.vy) * Math.min(1, dt * 3);
        b.x += b.vx * dt; b.y += b.vy * dt;
        if (d < 5) { b.state = "perch"; spFly(b, false); b.t = rnd(20, 50); }
      }
    } else if (b.state === "perch") {
      if (!c) b.state = "flee";
      else {
        b.x = c.l + b.ox; b.y = c.t - 40;
        b.hopT -= dt; if (b.hopT <= 0) { b.hopT = rnd(2, 7); b.hopY = 1; if (Math.random() < .5) b.vx = -b.vx || (Math.random() < .5 ? -1 : 1); b.ox = clamp(b.ox + rnd(-14, 14), 10, c.w - 44); }
        if (b.hopY > 0) b.hopY -= dt * 4;
        b.t -= dt;
        const tn = performance.now() / 1000;
        pose(b.P.head, (tn * 1000 + b.i * 2300) % 7000 < 400 ? 24 * Math.sin(((tn * 1000 + b.i * 2300) % 7000) / 400 * Math.PI) : 0);
        const me = {x: b.x + 23, y: b.y + 23};
        if (dist(me, mouse) < 85 || (pt.front && pt.el.style.display !== "none" && dist(me, pt) < 190) ||
            (pip.on === b.on && Math.abs(pip.x + PW / 2 - me.x) < 100 && pip.state !== "sleep") || b.t <= 0) scatterAll(me, 400);
      }
    }
    if (b.state === "flee") {
      spFly(b, true); b.vy -= 170 * dt; b.x += b.vx * dt; b.y += b.vy * dt;
      if (b.y < -60 || b.x < -80 || b.x > W() + 80) { b.state = "away"; b.on = null; b.t = rnd(25, 70); }
    }
    if (b.fly) { b.fl += dt * 16; const f = Math.sin(b.fl + .5 * Math.sin(b.fl)); pose(b.P.wl, -40 * f); pose(b.P.wr, 40 * f); }
    if (Math.abs(b.vx) > 8) b.flip = sm(b.flip, b.vx < 0 ? -1 : 1, 10, dt);
    const hop = b.hopY > 0 ? -Math.sin(b.hopY * Math.PI) * 7 : 0;
    const fx = Math.abs(b.flip) < .2 ? .2 * Math.sign(b.flip || 1) : b.flip;
    b.el.style.transform = `translate3d(${b.x.toFixed(1)}px,${(b.y + hop).toFixed(1)}px,0) scaleX(${fx.toFixed(3)})`;
  }

  /* =====================================================================================
     giant dragonflies
     ===================================================================================== */
  const DF = c => `<svg width="60" height="38" viewBox="-30 -19 60 38">
    <ellipse class="wg" cx="-2" cy="-9" rx="16" ry="4.2" fill="rgba(215,240,255,.6)" stroke="${INK}" stroke-width="1" transform="rotate(-12)"/>
    <ellipse class="wg" cx="-2" cy="9" rx="16" ry="4.2" fill="rgba(215,240,255,.6)" stroke="${INK}" stroke-width="1" transform="rotate(12)"/>
    <ellipse class="wg" cx="6" cy="-8" rx="14" ry="3.8" fill="rgba(215,240,255,.55)" stroke="${INK}" stroke-width="1" transform="rotate(14)"/>
    <ellipse class="wg" cx="6" cy="8" rx="14" ry="3.8" fill="rgba(215,240,255,.55)" stroke="${INK}" stroke-width="1" transform="rotate(-14)"/>
    <rect x="-28" y="-2" width="34" height="4" rx="2" fill="${c}" stroke="${INK}" stroke-width="1.4"/><ellipse cx="9" cy="0" rx="5.5" ry="3.8" fill="${c}" stroke="${INK}" stroke-width="1.4"/>
    <circle cx="16" cy="0" r="3.8" fill="#2b4a5a" stroke="${INK}" stroke-width="1.4"/><circle cx="17.2" cy="-1.2" r="1" fill="#fff"/></svg>`;
  const dflies = ["#2fb5c4", "#4f8ff0"].map(c => ({el: el(DF(c), "dfly", 6), x: rnd(100, W() - 100), y: H() - rnd(120, 260), tx: 0, ty: 0, t: rnd(1, 5), rest: false, on: null, ang: 0, pause: 0, vx: 0, vy: 0}));
  function dfTarget(f, flee) {
    f.rest = false; f.el.classList.remove("rest");
    if (!flee && Math.random() < .55 && cards.length) { const c = pick(cards); f.on = c.k; f.tx = rnd(c.l + 20, c.r - 20); f.ty = c.t - 6; f.land = true; }
    else { f.on = null; f.tx = rnd(40, W() - 40); f.ty = flee ? rnd(60, 200) : rnd(H() * .3, H() - 120); f.land = false; }
  }
  function stepDf(f, dt) {
    if (isNight()) { f.el.style.display = "none"; return; }
    f.el.style.display = "block";
    if (f.rest) {
      const c = f.on && card(f.on); if (f.on && !c) dfTarget(f); else if (c) f.ty = c.t - 6;
      f.x = f.tx; f.y = f.ty; f.t -= dt; f.vx = f.vy = 0;
      if (f.t <= 0 || dist(f, mouse) < 60 || (pip.on === f.on && Math.abs(pip.x + PW / 2 - f.x) < 70)) dfTarget(f, pip.on === f.on);
    } else if (f.pause > 0) { f.pause -= dt; f.vx *= .85; f.vy *= .85; f.x += f.vx * dt; f.y += f.vy * dt + Math.sin(performance.now() / 90) * .3; }
    else {
      const dx = f.tx - f.x, dy = f.ty - f.y, d = Math.hypot(dx, dy), sp = Math.min(440, 60 + d * 3);
      f.vx = sm(f.vx, dx / (d || 1) * sp, 9, dt); f.vy = sm(f.vy, dy / (d || 1) * sp, 9, dt);
      f.x += f.vx * dt; f.y += f.vy * dt;
      f.ang = sm(f.ang, Math.atan2(f.vy, f.vx), 10, dt);
      if (Math.random() < .015) f.pause = rnd(.3, .9);
      if (d < 6) { if (f.land) { f.rest = true; f.el.classList.add("rest"); f.t = rnd(4, 9); } else dfTarget(f); }
    }
    if (f.rest) f.ang = sm(f.ang, 0, 6, dt);
    f.el.style.transform = `translate3d(${(f.x - 30).toFixed(1)}px,${(f.y - 19).toFixed(1)}px,0) rotate(${f.ang.toFixed(3)}rad)`;
  }

  /* ============ volcano eruption (celebrations) ============ */
  function erupt() {
    const c = document.getElementById("crater"); if (!c) return;
    const r = c.getBoundingClientRect(), x = r.left + r.width / 2, y = r.top + r.height / 2;
    const sc = document.getElementById("scene"); sc?.classList.add("erupting"); setTimeout(() => sc?.classList.remove("erupting"), 3000);
    for (let i = 0; i < 46; i++) {
      const s = document.createElement("div"); s.className = "spark"; s.style.transform = `translate(${x}px,${y}px)`;
      s.style.setProperty("--p", `translate(${x + rnd(-150, 150)}px,${y - rnd(60, 260)}px)`); s.style.animationDelay = rnd(0, .8) + "s";
      document.body.appendChild(s); setTimeout(() => s.remove(), 2800);
    }
  }

  /* ---------- main loop ---------- */
  let last = performance.now(), hidden = false;
  const movers = () => [pt.el, pt.bannerEl, rex.el, bra.el, ...flock.map(b => b.el), ...dflies.map(f => f.el)];
  function frame(now) {
    const dt = Math.min(.04, (now - last) / 1000); last = now;
    const off = calm() || document.visibilityState !== "visible";
    if (off !== hidden) { hidden = off; movers().forEach(e => e && (e.style.visibility = off ? "hidden" : "visible")); }
    if (!off) { stepBra(dt); stepRex(dt); stepPt(dt); flock.forEach(b => stepSp(b, dt)); dflies.forEach(f => stepDf(f, dt)); }
    stepPip(off ? 0 : dt);
    requestAnimationFrame(frame);
  }
  scanCards(); dflies.forEach(f => dfTarget(f)); pt.wait = 2.5; setFace("normal", "smile");
  requestAnimationFrame(frame);

  window.Actors = {
    banner: text => bannerFlight(text),
    cheer: () => { pip.cheer = 2.4; emote("sparkle", pip.x + PW * .7, pip.y - PH - 16); },
    celebrate: () => { erupt(); if (rex.state === "away") { rex.t = 0; } else if (rex.state !== "roar") rexRoar(); },
    alert: () => { emote("!", pip.x + PW * .7, pip.y - PH - 18); pip.sqV -= 5; pip.state = pip.state === "sleep" ? "sit" : pip.state; pip.t = 4; },
    catRect: () => ({x: pip.x, y: pip.y - PH, w: PW, h: PH}),
    onCatClick: null, onWake: null,
    _debug: {rex, pip, pt, bra, rexRoar},
  };
})();
