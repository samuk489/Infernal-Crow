// ─── Fullscreen ──────────────────────────────────────────────────────────────
const fsBtn = document.getElementById('btn-fullscreen');
const fsIcon = document.getElementById('fs-icon');

const ICON_ENTER = `<polyline points="15 3 21 3 21 9"/><polyline points="9 21 3 21 3 15"/>
    <line x1="21" y1="3" x2="14" y2="10"/><line x1="3" y1="21" x2="10" y2="14"/>`;
const ICON_EXIT = `<polyline points="4 14 4 20 10 20"/><polyline points="20 10 20 4 14 4"/>
    <line x1="14" y1="20" x2="20" y2="14"/><line x1="4" y1="10" x2="10" y2="4"/>`;

function isFullscreen() {
    return !!(document.fullscreenElement || document.webkitFullscreenElement);
}
function updateFsIcon() {
    fsIcon.innerHTML = isFullscreen() ? ICON_EXIT : ICON_ENTER;
}
fsBtn.addEventListener('click', () => {
    if (!isFullscreen()) {
        (document.documentElement.requestFullscreen || document.documentElement.webkitRequestFullscreen)
            .call(document.documentElement);
    } else {
        (document.exitFullscreen || document.webkitExitFullscreen).call(document);
    }
});
document.addEventListener('fullscreenchange', updateFsIcon);
document.addEventListener('webkitfullscreenchange', updateFsIcon);

// ─── Prevent scroll / context menu ──────────────────────────────────────────
document.addEventListener('touchmove', e => e.preventDefault(), { passive: false });
document.addEventListener('contextmenu', e => e.preventDefault());

// ─── Game ────────────────────────────────────────────────────────────────────
const canvas = document.getElementById("c");
const ctx = canvas.getContext("2d");
const W = canvas.width, H = canvas.height;

const STATE = { START: 0, PLAYING: 1, GAMEOVER: 2 };
let state = STATE.START;

const GROUND_Y = H - 70;
const PIPE_W = 48;

// Base values
const BASE_SPEED    = 2.8;
const BASE_GAP      = 136;
const BASE_INTERVAL = 95;   // frames between pipe spawns

// Dynamic difficulty (recalculated each frame from score)
function pipeSpeed()    { return Math.min(6.5,  BASE_SPEED    + Math.floor(score / 5) * 0.22); }
function pipeGap()      { return Math.max(86,   BASE_GAP      - Math.floor(score / 5) * 3);    }
function spawnInterval(){ return Math.max(52,   BASE_INTERVAL - Math.floor(score / 5) * 4);    }
function speedTier()    { return Math.floor(score / 5); }

let score = 0, bestScore = 0, frame = 0;
let pipes = [], particles = [], embers = [], shakeTime = 0, shakeAmt = 0;
let lastTier = 0, tierFlashTimer = 0;

let bird = { x: 60, y: 220, w: 34, h: 24, vel: 0, rot: 0, wingPhase: 0, alive: true };
let flashAlpha = 0;

// ─── Pre-render textures ───────────────────────────────────────────────────

function makeRockySprite(w, h, flip) {
    const oc = document.createElement('canvas');
    oc.width = w; oc.height = h;
    const ox = oc.getContext('2d');

    const grd = ox.createLinearGradient(0, 0, w, 0);
    grd.addColorStop(0,   '#1a0800');
    grd.addColorStop(0.2, '#3d1200');
    grd.addColorStop(0.5, '#5c1e00');
    grd.addColorStop(0.8, '#3a0e00');
    grd.addColorStop(1,   '#150500');
    ox.fillStyle = grd;

    ox.beginPath();
    if (flip) {
        ox.moveTo(0, 0); ox.lineTo(w, 0);
        const pts = [[0,0],[w*0.1, h*0.4],[w*0.18, h*0.2],[w*0.28, h*0.65],[w*0.35, h*0.35],
                     [w*0.45, h*0.8],[w*0.5, h*0.55],[w*0.6, h*0.92],[w*0.72, h*0.6],
                     [w*0.82, h*0.85],[w*0.9, h*0.45],[w, 0]];
        ox.moveTo(0,0);
        pts.forEach(([px,py]) => ox.lineTo(px,py));
        ox.closePath();
    } else {
        const pts = [[0,h],[w*0.1, h*0.65],[w*0.18, h*0.82],[w*0.28, h*0.35],
                     [w*0.35, h*0.65],[w*0.45, h*0.2],[w*0.5, h*0.48],[w*0.6, h*0.1],
                     [w*0.72, h*0.4],[w*0.82, h*0.18],[w*0.9, h*0.55],[w, h]];
        ox.moveTo(0,h);
        pts.forEach(([px,py]) => ox.lineTo(px,py));
        ox.closePath();
    }
    ox.fill();

    ox.strokeStyle = 'rgba(0,0,0,0.7)';
    ox.lineWidth = 1.5;
    for (let i = 0; i < 6; i++) {
        ox.beginPath();
        const sx = Math.random() * w;
        const sy = flip ? 0 : h;
        ox.moveTo(sx, sy);
        ox.lineTo(sx + (Math.random()-0.5)*15, flip ? h*0.4 : h*0.6);
        ox.stroke();
    }

    const hgrd = ox.createLinearGradient(0, 0, w*0.3, 0);
    hgrd.addColorStop(0, 'rgba(255,100,0,0.15)');
    hgrd.addColorStop(1, 'rgba(0,0,0,0)');
    ox.fillStyle = hgrd;
    ox.fill();

    const tipY = flip ? h : 0;
    const glowGrd = ox.createRadialGradient(w/2, tipY, 0, w/2, tipY, w*0.6);
    glowGrd.addColorStop(0, 'rgba(255,80,0,0.4)');
    glowGrd.addColorStop(1, 'rgba(255,0,0,0)');
    ox.fillStyle = glowGrd;
    ox.fillRect(0,0,w,h);

    return oc;
}

function makePillarSprite(w, h) {
    const oc = document.createElement('canvas');
    oc.width = w; oc.height = h;
    const ox = oc.getContext('2d');
    const grd = ox.createLinearGradient(0, 0, w, 0);
    grd.addColorStop(0,   '#0d0400');
    grd.addColorStop(0.15,'#2a0d00');
    grd.addColorStop(0.5, '#4a1800');
    grd.addColorStop(0.85,'#2a0d00');
    grd.addColorStop(1,   '#0d0400');
    ox.fillStyle = grd;
    ox.fillRect(0,0,w,h);

    ox.strokeStyle = 'rgba(0,0,0,0.5)';
    ox.lineWidth = 1;
    for (let y = 0; y < h; y += 12 + Math.random()*8) {
        ox.beginPath();
        ox.moveTo(0,y); ox.lineTo(w,y);
        ox.stroke();
    }
    const lh = ox.createLinearGradient(0,0,8,0);
    lh.addColorStop(0,'rgba(255,80,0,0.2)');
    lh.addColorStop(1,'rgba(0,0,0,0)');
    ox.fillStyle = lh;
    ox.fillRect(0,0,8,h);
    return oc;
}

function makeMountainLayer(seed, col, h) {
    const oc = document.createElement('canvas');
    oc.width = W; oc.height = h;
    const ox = oc.getContext('2d');
    ox.fillStyle = col;
    ox.beginPath();
    ox.moveTo(0, h);
    let x = 0;
    while (x <= W) {
        const peak = Math.random() * h * 0.7;
        ox.lineTo(x, peak);
        x += 20 + Math.random() * 40;
    }
    ox.lineTo(W, h); ox.closePath(); ox.fill();
    return oc;
}

const SPIKE_H = 120;
const spikeDown = makeRockySprite(PIPE_W + 16, SPIKE_H, true);
const spikeUp   = makeRockySprite(PIPE_W + 16, SPIKE_H, false);
const pillarSprite = makePillarSprite(PIPE_W, H);
const mt1 = makeMountainLayer(1, 'rgba(60,5,0,0.8)', 160);
const mt2 = makeMountainLayer(2, 'rgba(35,2,0,0.9)', 200);

// ─── Particles ─────────────────────────────────────────────────────────────

function spawnEmber(x, y) {
    return {
        x, y,
        vx: (Math.random()-0.5) * 1.5,
        vy: -(0.5 + Math.random() * 2.5),
        life: 1,
        decay: 0.008 + Math.random() * 0.012,
        size: 1 + Math.random() * 2.5,
        col: Math.random() > 0.5 ? '#ff6600' : '#ffcc00'
    };
}

function spawnBlood(x, y) {
    for (let i = 0; i < 18; i++) {
        const ang = Math.random() * Math.PI * 2;
        const spd = 1 + Math.random() * 4;
        particles.push({
            x, y,
            vx: Math.cos(ang)*spd, vy: Math.sin(ang)*spd,
            life: 1, decay: 0.022,
            size: 2 + Math.random()*4,
            col: '#cc0000'
        });
    }
}

// ─── Game Logic ─────────────────────────────────────────────────────────────

function resetGame() {
    bird.y = 220; bird.vel = 0; bird.rot = 0; bird.alive = true;
    pipes = []; particles = []; score = 0; frame = 0;
    flashAlpha = 0; shakeTime = 0; lastTier = 0; tierFlashTimer = 0;
    state = STATE.PLAYING;
}

function spawnPipe() {
    const gap = pipeGap();
    const minH = 50, maxH = GROUND_Y - gap - 50;
    const h = Math.floor(Math.random() * (maxH - minH + 1)) + minH;
    pipes.push({ x: W + 10, topH: h, gap, scored: false, phase: Math.random()*Math.PI*2 });
}

function flap() {
    if (state === STATE.START) { resetGame(); return; }
    if (state === STATE.PLAYING && bird.alive) {
        bird.vel = -6;
        bird.wingPhase = 0;
        for (let i = 0; i < 3; i++) {
            embers.push(spawnEmber(bird.x + 2, bird.y + bird.h/2));
        }
    }
    if (state === STATE.GAMEOVER) resetGame();
}

function update() {
    frame++;

    if (frame % 4 === 0) {
        embers.push(spawnEmber(Math.random() * W, GROUND_Y));
    }

    embers.forEach(e => {
        e.x += e.vx; e.y += e.vy;
        e.vx *= 0.99; e.vy -= 0.01;
        e.life -= e.decay;
    });
    embers = embers.filter(e => e.life > 0 && e.y > 0);

    particles.forEach(p => {
        p.x += p.vx; p.y += p.vy;
        p.vy += 0.15; p.life -= p.decay;
    });
    particles = particles.filter(p => p.life > 0);

    if (flashAlpha > 0) flashAlpha -= 0.04;
    if (shakeTime > 0) shakeTime--;

    if (state !== STATE.PLAYING) return;

    bird.wingPhase += 0.22;
    bird.vel += 0.3;
    bird.y += bird.vel;
    bird.rot = Math.min(Math.PI/3, Math.max(-0.5, bird.vel * 0.09));

    const interval = spawnInterval();
    if (frame % interval === 0) spawnPipe();

    // Detect speed tier increase → flash
    const tier = speedTier();
    if (tier > lastTier) {
        lastTier = tier;
        tierFlashTimer = 90; // ~1.5s at 60fps
    }
    if (tierFlashTimer > 0) tierFlashTimer--;

    const speed = pipeSpeed();
    for (let i = pipes.length - 1; i >= 0; i--) {
        const p = pipes[i];
        p.x -= speed;
        p.phase += 0.04;

        const bx1 = bird.x + 4, bx2 = bird.x + bird.w - 4;
        const by1 = bird.y + 3, by2 = bird.y + bird.h - 3;

        if (bx2 > p.x && bx1 < p.x + PIPE_W) {
            if (by1 < p.topH || by2 > p.topH + p.gap) {
                if (bird.alive) {
                    bird.alive = false;
                    state = STATE.GAMEOVER;
                    spawnBlood(bird.x + bird.w/2, bird.y + bird.h/2);
                    flashAlpha = 1; shakeTime = 18; shakeAmt = 7;
                    if (score > bestScore) bestScore = score;
                }
            }
        }

        if (!p.scored && p.x + PIPE_W < bird.x) {
            score++;
            p.scored = true;
            if (score > bestScore) bestScore = score;
        }
        if (p.x < -PIPE_W - 20) pipes.splice(i, 1);
    }

    if ((bird.y + bird.h >= GROUND_Y || bird.y < 0) && bird.alive) {
        bird.alive = false;
        state = STATE.GAMEOVER;
        spawnBlood(bird.x + bird.w/2, bird.y + bird.h/2);
        flashAlpha = 0.8; shakeTime = 14; shakeAmt = 5;
        if (score > bestScore) bestScore = score;
    }
}

// ─── Draw Helpers ────────────────────────────────────────────────────────────

function drawBackground() {
    const sky = ctx.createLinearGradient(0, 0, 0, GROUND_Y);
    sky.addColorStop(0,    '#050000');
    sky.addColorStop(0.45, '#1a0000');
    sky.addColorStop(0.75, '#5c0800');
    sky.addColorStop(1,    '#cc2200');
    ctx.fillStyle = sky;
    ctx.fillRect(0, 0, W, GROUND_Y);

    ctx.drawImage(mt2, 0, GROUND_Y - mt2.height);
    ctx.drawImage(mt1, 0, GROUND_Y - mt1.height);

    for (let i = 0; i < 3; i++) {
        const yy = 80 + i * 90 + Math.sin(frame * 0.005 + i) * 5;
        const fog = ctx.createLinearGradient(0, yy - 20, 0, yy + 20);
        fog.addColorStop(0, 'rgba(200,30,0,0)');
        fog.addColorStop(0.5, 'rgba(200,30,0,0.06)');
        fog.addColorStop(1, 'rgba(200,30,0,0)');
        ctx.fillStyle = fog;
        ctx.fillRect(0, yy - 20, W, 40);
    }
}

function drawLava() {
    const lavGrd = ctx.createLinearGradient(0, GROUND_Y, 0, H);
    lavGrd.addColorStop(0, '#ff4500');
    lavGrd.addColorStop(0.3, '#cc1500');
    lavGrd.addColorStop(1, '#550500');
    ctx.fillStyle = lavGrd;
    ctx.fillRect(0, GROUND_Y, W, H - GROUND_Y);

    ctx.beginPath();
    ctx.moveTo(0, GROUND_Y);
    for (let x = 0; x <= W; x += 4) {
        const wave = Math.sin(x * 0.04 + frame * 0.07) * 3
                   + Math.sin(x * 0.08 - frame * 0.05) * 2;
        ctx.lineTo(x, GROUND_Y + wave);
    }
    ctx.lineTo(W, H); ctx.lineTo(0, H); ctx.closePath();
    const wavGrd = ctx.createLinearGradient(0, GROUND_Y, 0, GROUND_Y + 20);
    wavGrd.addColorStop(0, '#ff7700');
    wavGrd.addColorStop(1, '#cc2200');
    ctx.fillStyle = wavGrd;
    ctx.fill();

    const glow = ctx.createLinearGradient(0, GROUND_Y - 30, 0, GROUND_Y);
    glow.addColorStop(0, 'rgba(255,80,0,0)');
    glow.addColorStop(1, 'rgba(255,80,0,0.35)');
    ctx.fillStyle = glow;
    ctx.fillRect(0, GROUND_Y - 30, W, 30);

    for (let i = 0; i < 5; i++) {
        const bx = ((frame * (0.5 + i * 0.3) + i * 80) % W);
        const by = GROUND_Y + 8 + Math.sin(frame * 0.1 + i) * 4;
        const br = 3 + Math.sin(frame * 0.08 + i * 1.2) * 2;
        const bAlpha = 0.4 + Math.sin(frame * 0.1 + i) * 0.3;
        ctx.beginPath();
        ctx.arc(bx, by, br, 0, Math.PI * 2);
        ctx.fillStyle = `rgba(255,160,0,${bAlpha})`;
        ctx.fill();
    }
}

function drawPipes() {
    pipes.forEach(p => {
        const topPillarH = p.topH;
        if (topPillarH > 0) {
            ctx.drawImage(pillarSprite, 0, 0, PIPE_W, topPillarH, p.x, 0, PIPE_W, topPillarH);
            const sh = Math.min(SPIKE_H, topPillarH);
            ctx.drawImage(spikeDown, p.x - 8, topPillarH - sh, PIPE_W + 16, sh);
        }

        const botY = p.topH + p.gap;
        const botH = GROUND_Y - botY;
        if (botH > 0) {
            ctx.drawImage(pillarSprite, 0, 0, PIPE_W, botH, p.x, botY, PIPE_W, botH);
            const sh = Math.min(SPIKE_H, botH);
            ctx.drawImage(spikeUp, p.x - 8, botY, PIPE_W + 16, sh);
        }

        const dripY = p.topH + Math.sin(frame * 0.06 + p.phase) * 4;
        ctx.beginPath();
        ctx.arc(p.x + PIPE_W/2, dripY, 4, 0, Math.PI * 2);
        ctx.fillStyle = `rgba(255,80,0,${0.5 + Math.sin(frame * 0.1 + p.phase)*0.3})`;
        ctx.shadowBlur = 10; ctx.shadowColor = '#ff4400';
        ctx.fill();
        ctx.shadowBlur = 0;

        const mgrd = ctx.createLinearGradient(0, p.topH, 0, p.topH + p.gap);
        mgrd.addColorStop(0, 'rgba(255,30,0,0.12)');
        mgrd.addColorStop(0.5, 'rgba(255,0,0,0)');
        mgrd.addColorStop(1, 'rgba(255,30,0,0.12)');
        ctx.fillStyle = mgrd;
        ctx.fillRect(p.x, p.topH, PIPE_W, p.gap);
    });
}

function drawEmbers() {
    embers.forEach(e => {
        ctx.globalAlpha = e.life * 0.9;
        ctx.shadowBlur = 6; ctx.shadowColor = e.col;
        ctx.fillStyle = e.col;
        ctx.beginPath();
        ctx.arc(e.x, e.y, e.size, 0, Math.PI * 2);
        ctx.fill();
    });
    ctx.globalAlpha = 1; ctx.shadowBlur = 0;
}

function drawParticles() {
    particles.forEach(p => {
        ctx.globalAlpha = p.life;
        ctx.fillStyle = p.col;
        ctx.beginPath();
        ctx.arc(p.x, p.y, p.size * p.life, 0, Math.PI * 2);
        ctx.fill();
    });
    ctx.globalAlpha = 1;
}

function drawCrow() {
    ctx.save();
    ctx.translate(bird.x + bird.w/2, bird.y + bird.h/2);
    ctx.rotate(bird.rot);

    const wingFlap = Math.sin(bird.wingPhase * 2.5) * 0.6;

    ctx.save();
    ctx.scale(1, 0.3);
    ctx.beginPath();
    ctx.ellipse(0, bird.h * 3 + (bird.y < GROUND_Y - 60 ? 0 : 0), bird.w * 0.6, bird.h * 0.4, 0, 0, Math.PI * 2);
    ctx.fillStyle = 'rgba(0,0,0,0.3)';
    ctx.fill();
    ctx.restore();

    ctx.save();
    ctx.rotate(-wingFlap * 0.4);
    ctx.fillStyle = '#111';
    ctx.beginPath();
    ctx.moveTo(-4, 2);
    ctx.bezierCurveTo(-18, -4 + wingFlap*14, -26, 8 + wingFlap*8, -14, 10);
    ctx.bezierCurveTo(-10, 12, -6, 8, -4, 2);
    ctx.fill();
    ctx.strokeStyle = '#333';
    ctx.lineWidth = 0.6;
    for (let f = 0; f < 3; f++) {
        ctx.beginPath();
        ctx.moveTo(-6 - f*2, 4 + f*2);
        ctx.lineTo(-16 - f*3, 2 + wingFlap * (4+f*2));
        ctx.stroke();
    }
    ctx.restore();

    const bodyGrd = ctx.createRadialGradient(-3, -3, 1, 0, 0, bird.w/2);
    bodyGrd.addColorStop(0, '#3a3a3a');
    bodyGrd.addColorStop(0.5, '#111');
    bodyGrd.addColorStop(1, '#000');
    ctx.fillStyle = bodyGrd;
    ctx.beginPath();
    ctx.ellipse(0, 0, bird.w/2, bird.h/2, 0, 0, Math.PI * 2);
    ctx.fill();

    ctx.strokeStyle = 'rgba(60,60,60,0.5)';
    ctx.lineWidth = 0.8;
    for (let i = 0; i < 4; i++) {
        ctx.beginPath();
        ctx.arc(-2, -2 + i*3, 5, 0.5, Math.PI * 1.2);
        ctx.stroke();
    }

    ctx.save();
    ctx.rotate(wingFlap * 0.5);
    ctx.fillStyle = '#0a0a0a';
    ctx.beginPath();
    ctx.moveTo(2, -2);
    ctx.bezierCurveTo(-10, -8 - wingFlap*16, -20, -2 - wingFlap*10, -10, 6);
    ctx.bezierCurveTo(-6, 9, 0, 4, 2, -2);
    ctx.fill();
    ctx.strokeStyle = '#2a2a2a';
    ctx.lineWidth = 0.6;
    for (let f = 0; f < 3; f++) {
        ctx.beginPath();
        ctx.moveTo(-2 - f, -2 + f);
        ctx.lineTo(-14 - f*2, -wingFlap * (6+f*2));
        ctx.stroke();
    }
    ctx.restore();

    ctx.fillStyle = '#0a0a0a';
    ctx.beginPath();
    ctx.moveTo(-bird.w/2 + 2, 0);
    ctx.lineTo(-bird.w/2 - 12, -4);
    ctx.lineTo(-bird.w/2 - 8, 2);
    ctx.lineTo(-bird.w/2 - 14, 5);
    ctx.lineTo(-bird.w/2 - 6, 6);
    ctx.lineTo(-bird.w/2, 4);
    ctx.fill();

    ctx.shadowBlur = 8; ctx.shadowColor = '#ff0000';
    ctx.fillStyle = '#ff1100';
    ctx.beginPath();
    ctx.arc(8, -3, 3, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#ff6666';
    ctx.beginPath();
    ctx.arc(9, -4, 1, 0, Math.PI * 2);
    ctx.fill();
    ctx.shadowBlur = 0;

    ctx.fillStyle = '#555';
    ctx.beginPath();
    ctx.moveTo(bird.w/2 - 2, -2);
    ctx.lineTo(bird.w/2 + 10, 0);
    ctx.lineTo(bird.w/2 - 2, 4);
    ctx.fill();
    ctx.fillStyle = '#222';
    ctx.beginPath();
    ctx.moveTo(bird.w/2 - 2, 0);
    ctx.lineTo(bird.w/2 + 10, 0);
    ctx.lineTo(bird.w/2 - 2, 2);
    ctx.fill();

    const sheen = ctx.createLinearGradient(-bird.w/2, -bird.h/2, bird.w/2, bird.h/2);
    sheen.addColorStop(0, 'rgba(80,0,120,0.15)');
    sheen.addColorStop(0.5, 'rgba(0,0,80,0.05)');
    sheen.addColorStop(1, 'rgba(0,80,60,0.1)');
    ctx.fillStyle = sheen;
    ctx.beginPath();
    ctx.ellipse(0, 0, bird.w/2, bird.h/2, 0, 0, Math.PI * 2);
    ctx.fill();

    ctx.restore();
}

function drawUI() {
    ctx.textAlign = 'center';
    ctx.shadowBlur = 0;

    if (state === STATE.START) {
        const vig = ctx.createRadialGradient(W/2, H/2, 80, W/2, H/2, W);
        vig.addColorStop(0, 'rgba(0,0,0,0)');
        vig.addColorStop(1, 'rgba(0,0,0,0.7)');
        ctx.fillStyle = vig;
        ctx.fillRect(0, 0, W, H);

        ctx.shadowBlur = 20; ctx.shadowColor = '#ff2200';
        ctx.fillStyle = '#ff3300';
        ctx.font = "bold 42px 'UnifrakturMaguntia', serif";
        ctx.fillText('Infernal Crow', W/2, H/2 - 70);
        ctx.shadowBlur = 0;

        ctx.fillStyle = 'rgba(255,180,100,0.9)';
        ctx.font = "italic 16px 'Crimson Text', serif";
        ctx.fillText('Escape from the Abyss', W/2, H/2 - 38);

        const pulse = 0.6 + Math.sin(frame * 0.07) * 0.4;
        ctx.globalAlpha = pulse;
        ctx.fillStyle = '#ffaa00';
        ctx.font = "15px 'Crimson Text', serif";
        ctx.fillText('— Toque ou Espaço para Voar —', W/2, H/2 + 10);
        ctx.globalAlpha = 1;

        // Mobile tap hint icon
        const tapPulse = 0.5 + Math.sin(frame * 0.07 + 1) * 0.5;
        ctx.globalAlpha = tapPulse * 0.6;
        ctx.strokeStyle = '#ff6600';
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        ctx.arc(W/2, H/2 + 48, 16, 0, Math.PI * 2);
        ctx.stroke();
        ctx.beginPath();
        ctx.arc(W/2, H/2 + 48, 10, 0, Math.PI * 2);
        ctx.fillStyle = 'rgba(255,100,0,0.3)';
        ctx.fill();
        ctx.globalAlpha = 1;

    } else if (state === STATE.PLAYING) {
        ctx.shadowBlur = 12; ctx.shadowColor = '#ff4400';
        ctx.fillStyle = '#ffffff';
        ctx.font = "bold 48px 'UnifrakturMaguntia', serif";
        ctx.fillText(score, W/2, 62);
        ctx.shadowBlur = 0;

        if (bestScore > 0) {
            ctx.fillStyle = 'rgba(255,150,100,0.6)';
            ctx.font = "13px 'Crimson Text', serif";
            ctx.fillText(`Recorde: ${bestScore}`, W/2, 84);
        }

        // Speed indicator bar (top-left)
        const tier = speedTier();
        if (tier > 0) {
            const maxTier = 13; // speed caps around tier 17
            const filled = Math.min(tier, maxTier);
            const barW = 60, barH = 5, barX = 10, barY = 14;
            // bg
            ctx.fillStyle = 'rgba(0,0,0,0.45)';
            ctx.beginPath();
            ctx.roundRect(barX - 2, barY - 2, barW + 4, barH + 4, 3);
            ctx.fill();
            // fill
            const hue = Math.min(filled / maxTier, 1);
            const r = Math.round(180 + hue * 75);
            const g = Math.round(80 - hue * 80);
            ctx.fillStyle = `rgb(${r},${g},0)`;
            ctx.shadowBlur = 6; ctx.shadowColor = `rgb(${r},${g},0)`;
            ctx.beginPath();
            ctx.roundRect(barX, barY, (barW * filled / maxTier), barH, 2);
            ctx.fill();
            ctx.shadowBlur = 0;
            // label
            ctx.fillStyle = 'rgba(255,180,80,0.75)';
            ctx.font = "10px 'Crimson Text', serif";
            ctx.textAlign = 'left';
            ctx.fillText(`VEL ${tier}`, barX, barY - 4);
            ctx.textAlign = 'center';
        }

        // "MAIS RÁPIDO!" flash on tier up
        if (tierFlashTimer > 0) {
            const t = tierFlashTimer / 90;
            const fadeIn  = t > 0.7 ? 1 : t / 0.7;
            const fadeOut = t < 0.3 ? t / 0.3 : 1;
            const alpha = Math.min(fadeIn, fadeOut);
            const scale = 1 + (1 - t) * 0.3;
            ctx.save();
            ctx.globalAlpha = alpha;
            ctx.translate(W/2, H/2 - 30);
            ctx.scale(scale, scale);
            ctx.shadowBlur = 24; ctx.shadowColor = '#ff2200';
            ctx.fillStyle = '#ff4400';
            ctx.font = "bold 28px 'UnifrakturMaguntia', serif";
            ctx.textAlign = 'center';
            ctx.fillText('⚡ MAIS RÁPIDO! ⚡', 0, 0);
            ctx.shadowBlur = 0;
            ctx.restore();
            ctx.textAlign = 'center';
        }

    } else if (state === STATE.GAMEOVER) {
        const vig = ctx.createRadialGradient(W/2, H/2, 40, W/2, H/2, W);
        vig.addColorStop(0, 'rgba(80,0,0,0.4)');
        vig.addColorStop(1, 'rgba(0,0,0,0.85)');
        ctx.fillStyle = vig;
        ctx.fillRect(0, 0, W, H);

        ctx.shadowBlur = 30; ctx.shadowColor = '#cc0000';
        ctx.fillStyle = '#ff1100';
        ctx.font = "bold 38px 'UnifrakturMaguntia', serif";
        ctx.fillText('Alma Capturada', W/2, H/2 - 70);
        ctx.shadowBlur = 0;

        ctx.fillStyle = 'rgba(0,0,0,0.55)';
        roundRect(ctx, W/2 - 90, H/2 - 40, 180, 90, 8);
        ctx.fill();
        ctx.strokeStyle = 'rgba(180,30,0,0.8)';
        ctx.lineWidth = 1.5;
        ctx.stroke();

        ctx.fillStyle = '#ffcc88';
        ctx.font = "22px 'Crimson Text', serif";
        ctx.fillText(`Pontos: ${score}`, W/2, H/2);
        ctx.fillStyle = '#ff9955';
        ctx.font = "italic 18px 'Crimson Text', serif";
        ctx.fillText(`Recorde: ${bestScore}`, W/2, H/2 + 32);

        const pulse = 0.55 + Math.sin(frame * 0.09) * 0.45;
        ctx.globalAlpha = pulse;
        ctx.fillStyle = '#ffaa44';
        ctx.font = "15px 'Crimson Text', serif";
        ctx.fillText('— Toque para Renascer —', W/2, H/2 + 70);
        ctx.globalAlpha = 1;
    }
}

function roundRect(ctx, x, y, w, h, r) {
    ctx.beginPath();
    ctx.moveTo(x + r, y);
    ctx.lineTo(x + w - r, y);
    ctx.quadraticCurveTo(x + w, y, x + w, y + r);
    ctx.lineTo(x + w, y + h - r);
    ctx.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
    ctx.lineTo(x + r, y + h);
    ctx.quadraticCurveTo(x, y + h, x, y + h - r);
    ctx.lineTo(x, y + r);
    ctx.quadraticCurveTo(x, y, x + r, y);
    ctx.closePath();
}

// ─── Main Loop ──────────────────────────────────────────────────────────────

function loop() {
    update();

    const sx = shakeTime > 0 ? (Math.random()-0.5)*shakeAmt : 0;
    const sy = shakeTime > 0 ? (Math.random()-0.5)*shakeAmt : 0;

    ctx.save();
    ctx.translate(sx, sy);

    drawBackground();
    drawEmbers();
    drawPipes();
    drawLava();
    drawParticles();
    drawCrow();
    drawUI();

    if (flashAlpha > 0) {
        ctx.fillStyle = `rgba(200,0,0,${flashAlpha * 0.45})`;
        ctx.fillRect(-10, -10, W+20, H+20);
    }

    ctx.restore();
    requestAnimationFrame(loop);
}

// ─── Input handling ──────────────────────────────────────────────────────────
window.addEventListener('keydown', e => {
    if (e.code === 'Space') { e.preventDefault(); flap(); }
});

// Touch: prevent multi-touch zoom, handle flap
canvas.addEventListener('touchstart', e => {
    e.preventDefault();
    if (e.touches.length === 1) flap();
}, { passive: false });

canvas.addEventListener('mousedown', flap);

// Also allow tapping anywhere on the wrapper (better UX on mobile)
document.getElementById('game-wrapper').addEventListener('touchstart', e => {
    e.preventDefault();
    if (e.touches.length === 1) flap();
}, { passive: false });

loop();