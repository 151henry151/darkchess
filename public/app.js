/** @type {import('socket.io-client').Socket | null} */
let socket = null;

let myUsername = '';
let pendingChallengeFrom = null;
let gameState = null;
let selectedSquare = null;
/** @type {Set<string> | null} destination squares from server; null = none / stale */
let legalTargets = null;
let pendingPromotion = null;

const PIECES = {
  w: { k: '♔', q: '♕', r: '♖', b: '♗', n: '♘', p: '♙' },
  b: { k: '♚', q: '♛', r: '♜', b: '♝', n: '♞', p: '♟' },
};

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

function renderBoard() {
  const boardEl = $('board');
  boardEl.innerHTML = '';

  if (!gameState) return;

  const viewerIsBlack = gameState.color === 'b';
  const board = gameState.board;
  const myColor = gameState.color;
  const turn = gameState.turn;
  const inCheck = gameState.inCheck;
  const over = gameState.isGameOver;

  const makeSquare = (sq, cell) => {
    const div = document.createElement('div');
    div.className = 'square';
    div.dataset.square = sq;

    if (!cell) {
      cell = { cell: 'hidden' };
    }

    const isLegalDest = legalTargets && legalTargets.has(sq);

    if (cell.cell === 'hidden') {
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
      div.addEventListener('click', () => onSquareClick(sq, cell));
      return div;
    }

    div.classList.add(squareColor(sq));

    if (cell.cell === 'piece') {
      const { type, color } = cell.piece;
      div.textContent = PIECES[color][type] ?? '?';
      const isMine = color === myColor;
      const kingHere = type === 'k' && color === myColor;
      if (kingHere && inCheck && turn === myColor) {
        div.classList.add('in-check');
      }
      if (isMine && turn === myColor && !over) {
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
  if (!gameState || gameState.isGameOver) return;

  const myColor = gameState.color;
  if (gameState.turn !== myColor) return;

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

  sendMove(from, sq, null);
}

function sendMove(from, to, promotion) {
  if (!socket) return;
  socket.emit('move', { from, to, promotion });
  selectedSquare = null;
  legalTargets = null;
  pendingPromotion = null;
  $('promotion-modal').classList.add('hidden');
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
      socket.emit('challenge', { targetSocketId: u.socketId });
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
    showError('gate-error', message);
    showError('move-error', message);
  });

  socket.on('challenge-incoming', ({ fromSocketId, fromUsername }) => {
    pendingChallengeFrom = fromSocketId;
    $('challenger-name').textContent = fromUsername;
    $('challenge-banner').classList.remove('hidden');
  });

  socket.on('challenge-declined', () => {
    /* optional toast */
  });

  socket.on('game-start', () => {
    $('challenge-banner').classList.add('hidden');
    pendingChallengeFrom = null;
    setView('game');
  });

  socket.on('game-state', (state) => {
    gameState = state;
    const role = state.color === 'w' ? 'White' : 'Black';
    $('game-role').textContent = `You are ${role}.`;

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

    selectedSquare = null;
    legalTargets = null;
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
    setView('lobby');
    $('return-lobby').classList.add('hidden');
    socket.emit('join-lobby', { username: myUsername });
  });

  socket.on('opponent-left', () => {
    gameState = null;
    legalTargets = null;
    $('game-status').textContent = 'Opponent disconnected. Returning to lobby…';
    setTimeout(() => {
      setView('lobby');
      socket.emit('join-lobby', { username: myUsername });
    }, 2000);
  });
}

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

$('return-lobby').addEventListener('click', () => {
  if (socket) socket.emit('return-lobby');
});

connectSocket();
