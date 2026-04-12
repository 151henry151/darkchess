import { knightRoutesFromTo } from './knightRoutes.js';

/** @type {import('socket.io-client').Socket | null} */
let socket = null;

let myUsername = '';
let pendingChallengeFrom = null;
let gameState = null;
let selectedSquare = null;
/** @type {Set<string> | null} destination squares from server; null = none / stale */
let legalTargets = null;
let pendingPromotion = null;

/** Knight L-path choice: flash step 0–1, then step 2 = pick */
let pendingKnight = null;

/** Post-game full-board replay */
let reviewState = null;

/** @type {ReturnType<typeof setInterval> | null} */
let clockInterval = null;

const PIECES = {
  w: { k: '♔', q: '♕', r: '♖', b: '♗', n: '♘', p: '♙' },
  b: { k: '♚', q: '♛', r: '♜', b: '♝', n: '♞', p: '♟' },
};

const ORDER = ['q', 'r', 'b', 'n', 'p'];

function $(id) {
  return document.getElementById(id);
}

function showError(elId, msg) {
  const el = $(elId);
  if (!msg) {
    el.hidden = true;
    el.textContent = '';
    return;
  }
  el.hidden = false;
  el.textContent = msg;
}

function clearKnightPick() {
  pendingKnight = null;
  $('knight-pick-bar')?.classList.add('hidden');
}

/** After choosing a knight destination: flash each L-path, then pick yellow vs green. */
function startKnightPathPick(from, to) {
  const routes = knightRoutesFromTo(from, to);
  if (!routes) return;
  pendingKnight = {
    from,
    to,
    route0: routes.route0,
    route1: routes.route1,
    step: 0,
  };
  selectedSquare = null;
  legalTargets = null;
  renderBoard();
  setTimeout(() => {
    if (!pendingKnight || pendingKnight.from !== from || pendingKnight.to !== to) return;
    pendingKnight.step = 1;
    renderBoard();
    setTimeout(() => {
      if (!pendingKnight || pendingKnight.from !== from || pendingKnight.to !== to) return;
      pendingKnight.step = 2;
      renderBoard();
      $('knight-pick-bar')?.classList.remove('hidden');
    }, 480);
  }, 480);
}

function squareColor(sq) {
  const f = sq.charCodeAt(0) - 97;
  const r = parseInt(sq[1], 10);
  return (f + r) % 2 === 0 ? 'light' : 'dark';
}

/**
 * Build rows top → bottom: opponent’s side first, your side last (closest to you).
 */
function forEachRankRow(viewerIsBlack, fn) {
  const files = 'abcdefgh';
  if (!viewerIsBlack) {
    for (let rank = 8; rank >= 1; rank--) {
      fn(rank, (fi) => files[fi] + rank);
    }
  } else {
    for (let rank = 1; rank <= 8; rank++) {
      fn(rank, (fi) => files[7 - fi] + rank);
    }
  }
}

function formatClock(ms) {
  if (ms <= 0) return '0:00';
  const s = Math.ceil(ms / 1000);
  const m = Math.floor(s / 60);
  const r = s % 60;
  return `${m}:${r.toString().padStart(2, '0')}`;
}

function stopClockLoop() {
  if (clockInterval) {
    clearInterval(clockInterval);
    clockInterval = null;
  }
}

function startClockLoop() {
  stopClockLoop();
  clockInterval = setInterval(updateClockDisplay, 200);
}

function updateClockDisplay() {
  if (!gameState || gameState.isGameOver || reviewState) {
    stopClockLoop();
    return;
  }
  const tc = gameState.timeControl;
  if (!tc) {
    $('clock-w').textContent = '—';
    $('clock-b').textContent = '—';
    return;
  }
  let w = gameState.whiteTimeMs;
  let b = gameState.blackTimeMs;
  const turn = gameState.turn;
  const last = gameState.clockLastAt;
  const now = Date.now();
  const elapsed = Math.max(0, now - last);
  if (turn === 'w') w = Math.max(0, w - elapsed);
  else b = Math.max(0, b - elapsed);
  $('clock-w').textContent = formatClock(w);
  $('clock-b').textContent = formatClock(b);
  $('clock-w-wrap').classList.toggle('clock-active', turn === 'w');
  $('clock-b-wrap').classList.toggle('clock-active', turn === 'b');
}

function renderCaptureTrays() {
  const mineEl = $('capture-mine');
  const oppEl = $('capture-opp');
  if (!gameState || !gameState.captures) {
    mineEl.textContent = '';
    oppEl.textContent = '';
    return;
  }
  const { mine, opponent } = gameState.captures;
  mineEl.textContent = talliesToGlyphs(mine, gameState.color);
  oppEl.textContent = talliesToGlyphs(opponent, gameState.color === 'w' ? 'b' : 'w');
}

function talliesToGlyphs(tallies, color) {
  if (!tallies) return '';
  const parts = [];
  for (const t of ORDER) {
    const n = tallies[t] || 0;
    const sym = PIECES[color][t] || '?';
    for (let i = 0; i < n; i++) parts.push(sym);
  }
  return parts.join('\u2009');
}

function getBoardDataForRender() {
  if (reviewState && reviewState.boards[reviewState.index] != null) {
    return { board: reviewState.boards[reviewState.index], fogOff: true };
  }
  if (!gameState) return { board: null, fogOff: false };
  return { board: gameState.board, fogOff: false };
}

function renderBoard() {
  const boardEl = $('board');
  boardEl.innerHTML = '';

  const { board, fogOff } = getBoardDataForRender();
  if (!board) return;

  const viewerIsBlack = gameState && gameState.color === 'b';
  const myColor = gameState ? gameState.color : 'w';
  const turn = gameState ? gameState.turn : 'w';
  const inCheck = gameState ? gameState.inCheck : false;
  const over = gameState ? gameState.isGameOver : true;
  const inReview = !!reviewState;

  const addKnightPathClasses = (div, sq) => {
    if (!pendingKnight || pendingKnight.step < 0 || pendingKnight.step > 2) return;
    const { route0, route1, step } = pendingKnight;
    const on0 = route0.includes(sq);
    const on1 = route1.includes(sq);
    if (step === 0 && on0) div.classList.add('knight-route-flash-a');
    if (step === 1 && on1) div.classList.add('knight-route-flash-b');
    if (step === 2) {
      if (on0) div.classList.add('knight-route-a');
      if (on1) div.classList.add('knight-route-b');
    }
  };

  const makeSquare = (sq, cell) => {
    const div = document.createElement('div');
    div.className = 'square';
    div.dataset.square = sq;

    if (!cell) {
      cell = { cell: 'hidden' };
    }

    const isLegalDest = !inReview && legalTargets && legalTargets.has(sq);

    if (!fogOff && cell.cell === 'hidden') {
      div.classList.add('fog', squareColor(sq));
      div.textContent = '';
      div.title = 'Fog — unknown';
      if (isLegalDest) {
        div.classList.add('legal-target');
        div.title = 'Legal move';
      }
      if (selectedSquare === sq) {
        div.classList.add('selected');
      }
      addKnightPathClasses(div, sq);
      div.addEventListener('click', () => onSquareClick(sq, cell));
      return div;
    }

    div.classList.add(squareColor(sq));

    if (cell.cell === 'piece') {
      const { type, color } = cell.piece;
      div.textContent = PIECES[color][type] ?? '?';
      const isMine = color === myColor;
      const kingHere = type === 'k' && color === myColor;
      if (kingHere && inCheck && turn === myColor && !inReview) {
        div.classList.add('in-check');
      }
      if (isMine && turn === myColor && !over && !inReview) {
        div.classList.add('selectable');
        div.title = 'Your piece — click to move';
      }
      if (isLegalDest) {
        div.classList.add('legal-target');
        div.title = color !== myColor ? 'Capture' : 'Legal move';
      }
    } else {
      div.textContent = '';
      if (isLegalDest) {
        div.classList.add('legal-target');
        div.title = 'Legal move';
      }
    }

    if (selectedSquare === sq) {
      div.classList.add('selected');
    }

    addKnightPathClasses(div, sq);

    div.addEventListener('click', () => onSquareClick(sq, cell));
    return div;
  };

  forEachRankRow(viewerIsBlack, (_rank, sqAt) => {
    const rowEl = document.createElement('div');
    rowEl.className = 'board-row';
    for (let fi = 0; fi < 8; fi++) {
      const sq = sqAt(fi);
      const cell = board[sq];
      rowEl.appendChild(makeSquare(sq, cell));
    }
    boardEl.appendChild(rowEl);
  });
}

function onSquareClick(sq, cell) {
  showError('move-error', '');
  if (reviewState) return;
  if (!gameState || gameState.isGameOver) return;

  const myColor = gameState.color;
  if (gameState.turn !== myColor) return;

  if (pendingKnight && pendingKnight.step === 2) {
    const { route0, route1, from, to } = pendingKnight;
    const s0 = new Set(route0);
    const s1 = new Set(route1);
    const ex0 = route0.filter((s) => !s1.has(s));
    const ex1 = route1.filter((s) => !s0.has(s));

    if (cell.cell === 'piece' && cell.piece.color === myColor && sq !== from) {
      clearKnightPick();
      selectedSquare = sq;
      legalTargets = null;
      if (socket) socket.emit('request-legal-moves', { from: sq });
      renderBoard();
      return;
    }

    if (ex0.includes(sq)) {
      sendMove(from, to, null, 0);
      return;
    }
    if (ex1.includes(sq)) {
      sendMove(from, to, null, 1);
      return;
    }
    if (sq === from) {
      clearKnightPick();
      renderBoard();
      return;
    }
    showError(
      'move-error',
      'Choose which L-path: click a square on only one color, or use the yellow / green buttons.',
    );
    return;
  }

  if (pendingKnight && pendingKnight.step < 2) {
    return;
  }

  if (cell.cell === 'hidden' && !selectedSquare) {
    return;
  }

  if (cell.cell === 'piece' && cell.piece.color === myColor) {
    selectedSquare = sq;
    legalTargets = null;
    if (socket) socket.emit('request-legal-moves', { from: sq });
    renderBoard();
    return;
  }

  if (!selectedSquare) return;

  const from = selectedSquare;
  const piece = gameState.board[from];
  if (!piece || piece.cell !== 'piece' || piece.piece.color !== myColor) {
    selectedSquare = null;
    legalTargets = null;
    renderBoard();
    return;
  }

  if (legalTargets != null && legalTargets.size > 0 && !legalTargets.has(sq)) {
    showError('move-error', 'That square is not a legal move.');
    return;
  }

  const pt = piece.piece.type;
  const isPawn = pt === 'p';
  const promoRank = myColor === 'w' ? '8' : '1';
  if (isPawn && sq[1] === promoRank) {
    pendingPromotion = { from, to: sq };
    $('promotion-modal').classList.remove('hidden');
    return;
  }

  if (pt === 'n') {
    startKnightPathPick(from, sq);
    return;
  }

  sendMove(from, sq, null);
}

function sendMove(from, to, promotion, knightRoute) {
  if (!socket) return;
  socket.emit('move', { from, to, promotion, knightRoute });
  clearKnightPick();
  selectedSquare = null;
  legalTargets = null;
  pendingPromotion = null;
  $('promotion-modal').classList.add('hidden');
}

function syncReplayPanel() {
  const panel = $('replay-panel');
  if (!gameState?.isGameOver || !gameState.replay?.boards?.length) {
    panel.classList.add('hidden');
    if (!gameState?.isGameOver) reviewState = null;
    return;
  }
  if (!reviewState || reviewState.boards !== gameState.replay.boards) {
    const n = gameState.replay.boards.length;
    reviewState = {
      boards: gameState.replay.boards,
      sans: gameState.replay.sans || [],
      index: n - 1,
    };
  }
  const slider = $('replay-slider');
  slider.max = String(gameState.replay.boards.length - 1);
  slider.value = String(reviewState.index);
  $('replay-san').textContent = replaySanText();
  panel.classList.remove('hidden');
}

function replaySanText() {
  if (!reviewState) return '';
  const i = reviewState.index;
  if (i <= 0) return 'Start position';
  const s = reviewState.sans[i - 1];
  return s ? `Position after ${s}` : `Ply ${i}`;
}

function setReplayIndex(i) {
  if (!reviewState || !gameState?.replay?.boards) return;
  const max = gameState.replay.boards.length - 1;
  reviewState.index = Math.max(0, Math.min(max, i));
  $('replay-slider').value = String(reviewState.index);
  $('replay-san').textContent = replaySanText();
  renderBoard();
}

function renderLobby(users) {
  const list = $('lobby-list');
  const empty = $('lobby-empty');
  list.innerHTML = '';

  const others = users.filter((u) => u.socketId !== socket?.id);
  empty.hidden = others.length > 0;

  for (const u of others) {
    const li = document.createElement('li');
    const span = document.createElement('span');
    span.textContent = u.username;
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'btn primary';
    btn.textContent = 'Challenge';
    btn.addEventListener('click', () => {
      const tc = $('time-control')?.value || '10+0';
      socket.emit('challenge', { targetSocketId: u.socketId, timeControl: tc });
    });
    li.appendChild(span);
    li.appendChild(btn);
    list.appendChild(li);
  }
}

function setView(view) {
  $('gate').classList.toggle('hidden', view !== 'gate');
  $('lobby-section').classList.toggle('hidden', view !== 'lobby');
  $('game-section').classList.toggle('hidden', view !== 'game');
}

function connectSocket() {
  const ioFn = globalThis.io;
  if (typeof ioFn !== 'function') {
    console.error('Dark Chess: global io() not found. Is /socket.io/socket.io.js loading before app.js?');
    showError('gate-error', 'Could not load real-time connection. Hard-refresh or check the console.');
    return;
  }
  const socketPath =
    typeof window !== 'undefined' && window.location.pathname.startsWith('/darkchess')
      ? '/darkchess/socket.io'
      : '/socket.io';
  socket = ioFn({ path: socketPath, transports: ['websocket', 'polling'] });

  socket.on('joined', ({ username }) => {
    myUsername = username;
    $('lobby-me').textContent = username;
    setView('lobby');
    showError('gate-error', '');
  });

  socket.on('lobby', ({ users }) => {
    renderLobby(users);
  });

  socket.on('error-msg', ({ message }) => {
    clearKnightPick();
    showError('gate-error', message);
    showError('move-error', message);
  });

  socket.on('challenge-incoming', ({ fromSocketId, fromUsername, timeControl }) => {
    pendingChallengeFrom = fromSocketId;
    $('challenger-name').textContent = fromUsername;
    const tc = timeControl || '10+0';
    $('challenge-tc').textContent = tc;
    $('challenge-banner').classList.remove('hidden');
  });

  socket.on('challenge-declined', () => {
    /* optional toast */
  });

  socket.on('game-start', ({ timeControl }) => {
    $('challenge-banner').classList.add('hidden');
    pendingChallengeFrom = null;
    reviewState = null;
    $('game-tc').textContent = timeControl ? `Time: ${timeControl}` : '';
    $('resign')?.classList.remove('hidden');
    setView('game');
  });

  socket.on('game-state', (state) => {
    gameState = state;
    const role = state.color === 'w' ? 'White' : 'Black';
    const vs = state.vsBot ? ' (vs computer)' : '';
    $('game-role').textContent = `You are ${role}.${vs}`;
    $('game-tc').textContent = state.timeControl?.label ? `Time: ${state.timeControl.label}` : '';

    let status = '';
    if (state.isGameOver) {
      status = state.result ? `Game over — ${state.result}` : 'Game over';
    } else {
      const t = state.turn === 'w' ? 'White' : 'Black';
      status = `${t} to move`;
      if (state.inCheck) status += ' (check)';
    }
    $('game-status').textContent = status;

    $('return-lobby').classList.toggle('hidden', !state.isGameOver);
    $('resign')?.classList.toggle('hidden', state.isGameOver);

    clearKnightPick();
    selectedSquare = null;
    legalTargets = null;

    if (state.timeControl) {
      $('clocks').classList.remove('hidden');
      updateClockDisplay();
      if (!state.isGameOver) startClockLoop();
      else stopClockLoop();
    } else {
      $('clocks').classList.add('hidden');
      stopClockLoop();
    }

    renderCaptureTrays();
    syncReplayPanel();
    renderBoard();
  });

  socket.on('legal-moves', ({ from, squares }) => {
    if (from !== selectedSquare) return;
    legalTargets = new Set(Array.isArray(squares) ? squares : []);
    renderBoard();
  });

  socket.on('check-flash', ({ squares }) => {
    const list = Array.isArray(squares) ? squares : [];
    for (const sq of list) {
      const el = document.querySelector(`[data-square="${sq}"]`);
      if (el) {
        el.classList.add('check-flash');
        setTimeout(() => el.classList.remove('check-flash'), 1200);
      }
    }
  });

  socket.on('returned-to-lobby', () => {
    gameState = null;
    legalTargets = null;
    reviewState = null;
    clearKnightPick();
    stopClockLoop();
    $('replay-panel').classList.add('hidden');
    $('resign')?.classList.add('hidden');
    setView('lobby');
    $('return-lobby').classList.add('hidden');
    socket.emit('join-lobby', { username: myUsername });
  });

  socket.on('opponent-left', () => {
    gameState = null;
    legalTargets = null;
    reviewState = null;
    clearKnightPick();
    stopClockLoop();
    $('resign')?.classList.add('hidden');
    $('game-status').textContent = 'Opponent disconnected. Returning to lobby…';
    setTimeout(() => {
      setView('lobby');
      socket.emit('join-lobby', { username: myUsername });
    }, 2000);
  });
}

$('play-bot')?.addEventListener('click', () => {
  if (!socket) connectSocket();
  if (!socket) return;
  const tc = $('time-control')?.value || '10+0';
  const pick = $('bot-color')?.value || 'random';
  let color;
  if (pick === 'white') color = 'white';
  else if (pick === 'black') color = 'black';
  else color = undefined;
  socket.emit('play-bot', { timeControl: tc, color });
});

$('enter-lobby').addEventListener('click', () => {
  const name = $('username-input').value.trim();
  if (!name) {
    showError('gate-error', 'Enter a username.');
    return;
  }
  if (!socket) connectSocket();
  if (!socket) return;
  socket.emit('join-lobby', { username: name });
});

$('accept-challenge').addEventListener('click', () => {
  if (!pendingChallengeFrom || !socket) return;
  socket.emit('accept-challenge', { fromSocketId: pendingChallengeFrom });
  $('challenge-banner').classList.add('hidden');
});

$('decline-challenge').addEventListener('click', () => {
  if (!pendingChallengeFrom || !socket) return;
  socket.emit('decline-challenge', { fromSocketId: pendingChallengeFrom });
  $('challenge-banner').classList.add('hidden');
  pendingChallengeFrom = null;
});

document.querySelectorAll('.promo-buttons button').forEach((btn) => {
  btn.addEventListener('click', () => {
    const piece = btn.getAttribute('data-piece');
    if (!pendingPromotion || !piece) return;
    sendMove(pendingPromotion.from, pendingPromotion.to, piece);
  });
});

$('resign')?.addEventListener('click', () => {
  if (!socket || !gameState || gameState.isGameOver) return;
  if (!confirm('Resign this game? You will lose.')) return;
  socket.emit('resign');
});

$('knight-pick-a')?.addEventListener('click', () => {
  if (!pendingKnight || pendingKnight.step !== 2) return;
  const { from, to } = pendingKnight;
  sendMove(from, to, null, 0);
});

$('knight-pick-b')?.addEventListener('click', () => {
  if (!pendingKnight || pendingKnight.step !== 2) return;
  const { from, to } = pendingKnight;
  sendMove(from, to, null, 1);
});

$('knight-pick-cancel')?.addEventListener('click', () => {
  clearKnightPick();
  renderBoard();
});

$('return-lobby').addEventListener('click', () => {
  if (socket) socket.emit('return-lobby');
});

$('replay-slider').addEventListener('input', (e) => {
  setReplayIndex(parseInt(e.target.value, 10));
});

$('replay-prev').addEventListener('click', () => setReplayIndex((reviewState?.index ?? 1) - 1));
$('replay-next').addEventListener('click', () => setReplayIndex((reviewState?.index ?? 0) + 1));
$('replay-start').addEventListener('click', () => setReplayIndex(0));
$('replay-end').addEventListener('click', () => {
  if (reviewState?.boards) setReplayIndex(reviewState.boards.length - 1);
});

connectSocket();
