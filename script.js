(() => {
  const COLS = 19;
  const ROWS = 21;

  const DIRS = Object.freeze({
    up: { x: 0, y: -1, name: 'up' },
    right: { x: 1, y: 0, name: 'right' },
    down: { x: 0, y: 1, name: 'down' },
    left: { x: -1, y: 0, name: 'left' },
  });

  const DIR_LIST = [DIRS.up, DIRS.right, DIRS.down, DIRS.left];

  const canvas = document.getElementById('gameCanvas');
  const ctx = canvas.getContext('2d');
  const scoreValue = document.getElementById('scoreValue');
  const livesValue = document.getElementById('livesValue');
  const restartButton = document.getElementById('restartButton');
  const overlay = document.getElementById('overlay');
  const overlayTitle = document.getElementById('overlayTitle');
  const overlayText = document.getElementById('overlayText');
  const overlayButton = document.getElementById('overlayButton');
  const boardShell = document.getElementById('boardShell');

  let cellSize = 24;
  let boardWidth = COLS * cellSize;
  let boardHeight = ROWS * cellSize;

  let maze = [];
  let pellets = new Set();
  let initialPellets = new Set();

  let score = 0;
  let lives = 3;
  let gameState = 'ready';
  let readyUntil = 0;
  let lastTime = 0;

  let audioCtx = null;

  const playerSpawn = { x: 9, y: 18 };
  const ghostConfigs = [
    { x: 9, y: 10, color: '#ff5d73', speed: 4.25, randomness: 0.12 },
    { x: 8, y: 10, color: '#ff95d6', speed: 4.05, randomness: 0.16 },
    { x: 10, y: 10, color: '#5ae1ff', speed: 4.1, randomness: 0.15 },
    { x: 9, y: 9, color: '#ffb14a', speed: 3.9, randomness: 0.2 },
  ];

  const player = createActor({
    gridX: playerSpawn.x,
    gridY: playerSpawn.y,
    speed: 5.7,
    color: '#ffe04c',
    randomness: 0,
  });

  let ghosts = [];

  function createActor({ gridX, gridY, speed, color, randomness = 0, phase = Math.random() * Math.PI * 2 }) {
    return {
      gridX,
      gridY,
      fromX: gridX,
      fromY: gridY,
      toX: gridX,
      toY: gridY,
      progress: 0,
      moving: false,
      dir: { x: 0, y: 0 },
      queued: { x: 0, y: 0 },
      facing: { x: 1, y: 0 },
      speed,
      color,
      randomness,
      phase,
      invulnerableUntil: 0,
    };
  }

  function cellKey(x, y) {
    return `${x},${y}`;
  }

  function sameDir(a, b) {
    return a && b && a.x === b.x && a.y === b.y;
  }

  function oppositeDir(dir) {
    return { x: -dir.x, y: -dir.y };
  }

  function clamp(n, min, max) {
    return Math.max(min, Math.min(max, n));
  }

  function isInside(x, y) {
    return x >= 0 && x < COLS && y >= 0 && y < ROWS;
  }

  function isWalkable(x, y) {
    return isInside(x, y) && maze[y][x] === 0;
  }

  function openArea(grid, x, y, radius = 1) {
    for (let yy = y - radius; yy <= y + radius; yy += 1) {
      for (let xx = x - radius; xx <= x + radius; xx += 1) {
        if (isInside(xx, yy)) {
          grid[yy][xx] = 0;
        }
      }
    }
  }

  function buildMaze() {
    const grid = Array.from({ length: ROWS }, (_, y) =>
      Array.from({ length: COLS }, (_, x) => (x === 0 || y === 0 || x === COLS - 1 || y === ROWS - 1 ? 1 : 0))
    );

    const verticalBars = [
      { x: 3, gaps: [5, 10, 15] },
      { x: 7, gaps: [3, 8, 13, 17] },
      { x: 11, gaps: [4, 9, 14] },
      { x: 15, gaps: [5, 11, 16] },
    ];

    const horizontalBars = [
      { y: 4, gaps: [2, 5, 9, 13, 16] },
      { y: 8, gaps: [3, 7, 11, 15] },
      { y: 12, gaps: [2, 6, 9, 12, 16] },
      { y: 16, gaps: [3, 8, 14] },
    ];

    for (const bar of verticalBars) {
      for (let y = 2; y < ROWS - 2; y += 1) {
        if (!bar.gaps.includes(y)) {
          grid[y][bar.x] = 1;
        }
      }
    }

    for (const bar of horizontalBars) {
      for (let x = 2; x < COLS - 2; x += 1) {
        if (!bar.gaps.includes(x)) {
          grid[bar.y][x] = 1;
        }
      }
    }

    openArea(grid, playerSpawn.x, playerSpawn.y, 1);
    for (const ghost of ghostConfigs) {
      openArea(grid, ghost.x, ghost.y, 1);
    }

    return grid;
  }

  function reachableFrom(startX, startY) {
    const seen = new Set();
    const queue = [[startX, startY]];

    while (queue.length) {
      const [x, y] = queue.shift();
      const key = cellKey(x, y);

      if (seen.has(key) || !isInside(x, y) || maze[y][x] === 1) {
        continue;
      }

      seen.add(key);

      for (const dir of DIR_LIST) {
        queue.push([x + dir.x, y + dir.y]);
      }
    }

    return seen;
  }

  function initializePellets() {
    const reachable = reachableFrom(playerSpawn.x, playerSpawn.y);
    const pelletsList = [];

    for (let y = 0; y < ROWS; y += 1) {
      for (let x = 0; x < COLS; x += 1) {
        const key = cellKey(x, y);
        const isSpawn = (x === playerSpawn.x && y === playerSpawn.y) || ghostConfigs.some((ghost) => ghost.x === x && ghost.y === y);

        if (maze[y][x] === 0 && reachable.has(key) && !isSpawn) {
          pelletsList.push(key);
        }
      }
    }

    initialPellets = new Set(pelletsList);
    pellets = new Set(pelletsList);
  }

  function resetActors() {
    player.gridX = playerSpawn.x;
    player.gridY = playerSpawn.y;
    player.fromX = playerSpawn.x;
    player.fromY = playerSpawn.y;
    player.toX = playerSpawn.x;
    player.toY = playerSpawn.y;
    player.progress = 0;
    player.moving = false;
    player.dir = { x: 0, y: 0 };
    player.queued = { x: 0, y: 0 };
    player.facing = { x: 1, y: 0 };

    ghosts = ghostConfigs.map((ghost, index) => {
      const actor = createActor({
        gridX: ghost.x,
        gridY: ghost.y,
        speed: ghost.speed,
        color: ghost.color,
        randomness: ghost.randomness,
        phase: index * 0.8,
      });

      actor.dir = index % 2 === 0 ? { x: 1, y: 0 } : { x: -1, y: 0 };
      actor.facing = { ...actor.dir };
      return actor;
    });
  }

  function updateHUD() {
    scoreValue.textContent = String(score).padStart(4, '0');
    livesValue.textContent = String(lives);
  }

  function showOverlay(title, text, showButton, soft = false) {
    overlayTitle.textContent = title;
    overlayText.textContent = text;
    overlayButton.hidden = !showButton;
    overlay.classList.toggle('soft', soft);
    overlay.classList.add('visible');
  }

  function hideOverlay() {
    overlay.classList.remove('visible');
  }

  function startRound(message = 'PRONTO', duration = 1100) {
    resetActors();
    player.invulnerableUntil = performance.now() + duration + 200;
    readyUntil = performance.now() + duration;
    gameState = 'ready';
    showOverlay(message, 'Use as setas para mover.', false, true);
  }

  function resetGame() {
    score = 0;
    lives = 3;
    pellets = new Set(initialPellets);
    updateHUD();
    startRound('PRONTO', 1100);
  }

  function gameOver() {
    gameState = 'over';
    showOverlay('FIM DE JOGO', 'Reinicie para tentar de novo.', true, false);
  }

  function winGame() {
    gameState = 'win';
    showOverlay('VOCE VENCEU', 'Voce coletou todas as bolinhas.', true, false);
    playWinSound();
  }

  function worldPosition(actor) {
    if (actor.moving) {
      return {
        x: actor.fromX + (actor.toX - actor.fromX) * actor.progress,
        y: actor.fromY + (actor.toY - actor.fromY) * actor.progress,
      };
    }

    return { x: actor.gridX, y: actor.gridY };
  }

  function canMoveFrom(actor, dir) {
    return isWalkable(actor.gridX + dir.x, actor.gridY + dir.y);
  }

  function startMove(actor, dir) {
    if (!dir || !canMoveFrom(actor, dir)) {
      return false;
    }

    actor.fromX = actor.gridX;
    actor.fromY = actor.gridY;
    actor.toX = actor.gridX + dir.x;
    actor.toY = actor.gridY + dir.y;
    actor.progress = 0;
    actor.moving = true;
    actor.dir = { x: dir.x, y: dir.y };
    actor.facing = { x: dir.x, y: dir.y };
    return true;
  }

  function getPlayerTargetCell() {
    const lead = player.moving ? 2 : 1;
    const targetX = clamp(player.gridX + player.facing.x * lead, 1, COLS - 2);
    const targetY = clamp(player.gridY + player.facing.y * lead, 1, ROWS - 2);
    return { x: targetX, y: targetY };
  }

  function chooseGhostDirection(ghost) {
    const available = DIR_LIST.filter((dir) => isWalkable(ghost.gridX + dir.x, ghost.gridY + dir.y));

    if (!available.length) {
      return null;
    }

    const reverse = oppositeDir(ghost.dir);
    let candidates = available.filter((dir) => !sameDir(dir, reverse));

    if (!candidates.length) {
      candidates = available;
    }

    const target = getPlayerTargetCell();

    if (Math.random() < ghost.randomness) {
      return candidates[(Math.random() * candidates.length) | 0];
    }

    let bestScore = Infinity;
    let best = [];

    for (const dir of candidates) {
      const nx = ghost.gridX + dir.x;
      const ny = ghost.gridY + dir.y;
      const manhattan = Math.abs(nx - target.x) + Math.abs(ny - target.y);
      const straightBonus = sameDir(dir, ghost.dir) ? -0.15 : 0;
      const score = manhattan + straightBonus + Math.random() * 0.05;

      if (score < bestScore - 0.001) {
        bestScore = score;
        best = [dir];
      } else if (Math.abs(score - bestScore) <= 0.001) {
        best.push(dir);
      }
    }

    return best[(Math.random() * best.length) | 0];
  }

  function collectPellet() {
    const key = cellKey(player.gridX, player.gridY);

    if (!pellets.has(key)) {
      return;
    }

    pellets.delete(key);
    score += 10;
    updateHUD();
    playPelletSound();

    if (pellets.size === 0) {
      winGame();
    }
  }

  function updatePlayer(dt, now) {
    if (player.moving) {
      player.progress += player.speed * dt;

      if (player.progress >= 1) {
        player.gridX = player.toX;
        player.gridY = player.toY;
        player.progress = 0;
        player.moving = false;
        collectPellet(now);
      }
    }

    if (!player.moving && gameState === 'running') {
      if (player.queued && canMoveFrom(player, player.queued)) {
        player.dir = { ...player.queued };
        player.facing = { ...player.queued };
      }

      if (player.dir && canMoveFrom(player, player.dir)) {
        startMove(player, player.dir);
      }
    }
  }

  function updateGhost(ghost, dt) {
    if (ghost.moving) {
      ghost.progress += ghost.speed * dt;

      if (ghost.progress >= 1) {
        ghost.gridX = ghost.toX;
        ghost.gridY = ghost.toY;
        ghost.progress = 0;
        ghost.moving = false;
      }
    }

    if (!ghost.moving && gameState === 'running') {
      const nextDir = chooseGhostDirection(ghost);

      if (nextDir) {
        startMove(ghost, nextDir);
      }
    }
  }

  function checkCollisions(now) {
    if (now < player.invulnerableUntil || gameState !== 'running') {
      return;
    }

    const p = worldPosition(player);

    for (const ghost of ghosts) {
      const g = worldPosition(ghost);
      const dx = p.x - g.x;
      const dy = p.y - g.y;

      if (dx * dx + dy * dy < 0.22) {
        lives -= 1;
        updateHUD();
        playHitSound();

        if (lives <= 0) {
          gameOver();
        } else {
          startRound('PRONTO', 1000);
        }

        return;
      }
    }
  }

  function resizeCanvas() {
    const shellWidth = boardShell.clientWidth;
    const shellHeight = boardShell.clientHeight;
    const availableWidth = Math.max(1, shellWidth - 6);
    const availableHeight = Math.max(1, shellHeight - 6);
    cellSize = Math.max(8, Math.floor(Math.min(availableWidth / COLS, availableHeight / ROWS)));

    boardWidth = COLS * cellSize;
    boardHeight = ROWS * cellSize;

    const dpr = window.devicePixelRatio || 1;
    canvas.style.width = `${boardWidth}px`;
    canvas.style.height = `${boardHeight}px`;
    canvas.width = Math.max(1, Math.floor(boardWidth * dpr));
    canvas.height = Math.max(1, Math.floor(boardHeight * dpr));
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.imageSmoothingEnabled = true;
  }

  function drawBoardBackground() {
    const gradient = ctx.createLinearGradient(0, 0, 0, boardHeight);
    gradient.addColorStop(0, '#050916');
    gradient.addColorStop(1, '#090d1f');
    ctx.fillStyle = gradient;
    ctx.fillRect(0, 0, boardWidth, boardHeight);

    const glow = ctx.createRadialGradient(
      boardWidth * 0.5,
      boardHeight * 0.35,
      cellSize * 2,
      boardWidth * 0.5,
      boardHeight * 0.5,
      boardWidth * 0.75
    );
    glow.addColorStop(0, 'rgba(45, 98, 255, 0.14)');
    glow.addColorStop(1, 'rgba(0, 0, 0, 0)');
    ctx.fillStyle = glow;
    ctx.fillRect(0, 0, boardWidth, boardHeight);
  }

  function drawMaze() {
    for (let y = 0; y < ROWS; y += 1) {
      for (let x = 0; x < COLS; x += 1) {
        if (maze[y][x] !== 1) {
          continue;
        }

        const px = x * cellSize;
        const py = y * cellSize;

        ctx.fillStyle = '#2458ff';
        ctx.fillRect(px + 1, py + 1, cellSize - 2, cellSize - 2);

        ctx.fillStyle = 'rgba(255, 255, 255, 0.06)';
        ctx.fillRect(px + 2, py + 2, Math.max(0, cellSize - 4), Math.max(0, cellSize * 0.18));

        ctx.strokeStyle = 'rgba(2, 10, 38, 0.6)';
        ctx.strokeRect(px + 1.5, py + 1.5, cellSize - 3, cellSize - 3);
      }
    }
  }

  function drawPellets(now) {
    const pulse = 0.5 + 0.5 * Math.sin(now * 0.008);

    ctx.fillStyle = '#f7fbff';
    for (const key of pellets) {
      const [x, y] = key.split(',').map(Number);
      const cx = (x + 0.5) * cellSize;
      const cy = (y + 0.5) * cellSize;
      const radius = Math.max(1.8, cellSize * (0.09 + pulse * 0.02));

      ctx.beginPath();
      ctx.arc(cx, cy, radius, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  function drawPlayer(now) {
    const pos = worldPosition(player);
    const cx = (pos.x + 0.5) * cellSize;
    const cy = (pos.y + 0.5) * cellSize;
    const radius = cellSize * 0.38;
    const pulse = 0.22 + 0.18 * (0.5 + 0.5 * Math.sin(now * 0.03));

    let angle = 0;
    if (player.facing.x === 1) angle = 0;
    else if (player.facing.x === -1) angle = Math.PI;
    else if (player.facing.y === -1) angle = -Math.PI / 2;
    else if (player.facing.y === 1) angle = Math.PI / 2;

    const mouthStart = angle + pulse;
    const mouthEnd = angle - pulse;

    ctx.save();
    if (now < player.invulnerableUntil && Math.floor(now / 80) % 2 === 0) {
      ctx.globalAlpha = 0.45;
    }

    ctx.fillStyle = '#ffe04c';
    ctx.shadowColor = 'rgba(255, 224, 76, 0.55)';
    ctx.shadowBlur = cellSize * 0.16;
    ctx.beginPath();
    ctx.moveTo(cx, cy);
    ctx.arc(cx, cy, radius, mouthStart, mouthEnd, false);
    ctx.closePath();
    ctx.fill();

    ctx.shadowBlur = 0;
    ctx.fillStyle = 'rgba(255, 255, 255, 0.16)';
    ctx.beginPath();
    ctx.arc(cx + cellSize * 0.08, cy - cellSize * 0.14, cellSize * 0.06, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  function drawGhost(ghost, now) {
    const pos = worldPosition(ghost);
    const cx = (pos.x + 0.5) * cellSize;
    const cy = (pos.y + 0.5) * cellSize + Math.sin(now * 0.006 + ghost.phase) * cellSize * 0.03;
    const bodyWidth = cellSize * 0.78;
    const bodyHeight = cellSize * 0.8;
    const left = cx - bodyWidth / 2;
    const top = cy - bodyHeight / 2;
    const foot = bodyWidth / 4;

    ctx.save();
    ctx.fillStyle = ghost.color;
    ctx.shadowColor = ghost.color;
    ctx.shadowBlur = cellSize * 0.16;

    ctx.beginPath();
    ctx.arc(cx, top + bodyHeight * 0.36, bodyWidth * 0.42, Math.PI, 0, false);
    ctx.lineTo(left + bodyWidth, top + bodyHeight * 0.88);
    ctx.quadraticCurveTo(left + bodyWidth - foot * 0.2, top + bodyHeight * 0.72, left + bodyWidth - foot * 0.5, top + bodyHeight * 0.88);
    ctx.quadraticCurveTo(left + bodyWidth - foot * 0.9, top + bodyHeight * 0.72, left + bodyWidth - foot * 1.2, top + bodyHeight * 0.88);
    ctx.quadraticCurveTo(left + bodyWidth - foot * 1.6, top + bodyHeight * 0.72, left + bodyWidth - foot * 1.9, top + bodyHeight * 0.88);
    ctx.lineTo(left, top + bodyHeight * 0.88);
    ctx.closePath();
    ctx.fill();

    ctx.shadowBlur = 0;

    const eyeOffsetX = ghost.dir.x * cellSize * 0.05;
    const eyeOffsetY = ghost.dir.y * cellSize * 0.05;
    const eyeY = cy - cellSize * 0.08;

    ctx.fillStyle = '#f8fbff';
    ctx.beginPath();
    ctx.ellipse(cx - cellSize * 0.12, eyeY, cellSize * 0.09, cellSize * 0.12, 0, 0, Math.PI * 2);
    ctx.ellipse(cx + cellSize * 0.12, eyeY, cellSize * 0.09, cellSize * 0.12, 0, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = '#1330a8';
    ctx.beginPath();
    ctx.arc(cx - cellSize * 0.12 + eyeOffsetX, eyeY + eyeOffsetY, cellSize * 0.04, 0, Math.PI * 2);
    ctx.arc(cx + cellSize * 0.12 + eyeOffsetX, eyeY + eyeOffsetY, cellSize * 0.04, 0, Math.PI * 2);
    ctx.fill();

    ctx.restore();
  }

  function render(now) {
    drawBoardBackground(now);
    drawMaze();
    drawPellets(now);

    for (const ghost of ghosts) {
      drawGhost(ghost, now);
    }

    drawPlayer(now);
  }

  function gameLoop(now) {
    const dt = Math.min(0.035, (now - lastTime) / 1000 || 0);
    lastTime = now;

    if (gameState === 'ready' && now >= readyUntil) {
      gameState = 'running';
      hideOverlay();
    }

    if (gameState === 'running') {
      updatePlayer(dt, now);

      if (gameState !== 'running') {
        render(now);
        requestAnimationFrame(gameLoop);
        return;
      }

      for (const ghost of ghosts) {
        updateGhost(ghost, dt, now);
      }

      checkCollisions(now);
    }

    render(now);
    requestAnimationFrame(gameLoop);
  }

  function initAudio() {
    if (!audioCtx) {
      audioCtx = new (window.AudioContext || window.webkitAudioContext)();
    }

    if (audioCtx.state === 'suspended') {
      audioCtx.resume().catch(() => {});
    }
  }

  function playTone({ from, to, duration, type = 'sine', gain = 0.05 }) {
    if (!audioCtx) {
      return;
    }

    const start = audioCtx.currentTime;
    const oscillator = audioCtx.createOscillator();
    const envelope = audioCtx.createGain();

    oscillator.type = type;
    oscillator.frequency.setValueAtTime(from, start);
    if (to !== undefined && to !== from) {
      oscillator.frequency.exponentialRampToValueAtTime(Math.max(30, to), start + duration);
    }

    envelope.gain.setValueAtTime(0.0001, start);
    envelope.gain.exponentialRampToValueAtTime(gain, start + 0.008);
    envelope.gain.exponentialRampToValueAtTime(0.0001, start + duration);

    oscillator.connect(envelope).connect(audioCtx.destination);
    oscillator.start(start);
    oscillator.stop(start + duration + 0.03);
  }

  function playPelletSound() {
    playTone({ from: 840, to: 680, duration: 0.055, type: 'square', gain: 0.028 });
  }

  function playHitSound() {
    playTone({ from: 220, to: 70, duration: 0.22, type: 'sawtooth', gain: 0.06 });
  }

  function playWinSound() {
    const notes = [523, 659, 784, 1046];
    notes.forEach((freq, index) => {
      setTimeout(() => {
        playTone({ from: freq, to: freq * 1.08, duration: 0.11, type: 'triangle', gain: 0.05 });
      }, index * 120);
    });
  }

  function setQueuedDirection(dir) {
    if (gameState === 'over' || gameState === 'win') {
      return;
    }

    player.queued = { x: dir.x, y: dir.y };
    player.facing = { x: dir.x, y: dir.y };
  }

  function handleKeyDown(event) {
    initAudio();

    const key = event.key;
    let dir = null;

    if (key === 'ArrowUp') dir = DIRS.up;
    else if (key === 'ArrowRight') dir = DIRS.right;
    else if (key === 'ArrowDown') dir = DIRS.down;
    else if (key === 'ArrowLeft') dir = DIRS.left;

    if (dir) {
      event.preventDefault();
      setQueuedDirection(dir);
      return;
    }

    if ((key === 'r' || key === 'R' || key === 'Enter') && (gameState === 'over' || gameState === 'win')) {
      resetGame();
    }
  }

  function bindControls() {
    document.querySelectorAll('[data-dir]').forEach((button) => {
      button.addEventListener('pointerdown', (event) => {
        event.preventDefault();
        initAudio();

        const dirName = button.dataset.dir;
        const dir = DIRS[dirName];

        if (dir) {
          setQueuedDirection(dir);
        }
      });
    });

    restartButton.addEventListener('click', () => {
      initAudio();
      resetGame();
    });

    overlayButton.addEventListener('click', () => {
      initAudio();
      resetGame();
    });

    window.addEventListener('keydown', handleKeyDown, { passive: false });
    window.addEventListener('pointerdown', () => initAudio(), { once: true });
  }

  function boot() {
    maze = buildMaze();
    initializePellets();
    updateHUD();
    resetActors();
    resizeCanvas();
    bindControls();
    startRound('PRONTO', 1100);
    requestAnimationFrame(gameLoop);
  }

  window.addEventListener('resize', resizeCanvas);
  boot();
})();