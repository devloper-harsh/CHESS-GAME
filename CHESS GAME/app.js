(function() {
  "use strict";

  // ---------- SOUND (tiny Web Audio) ----------
  const AudioCtx = window.AudioContext || window.webkitAudioContext;
  let audioCtx = null;

  function playTone(freq, duration, type = 'sine', volume = 0.15) {
    try {
      if (!audioCtx) audioCtx = new AudioCtx();
      const osc = audioCtx.createOscillator();
      const gain = audioCtx.createGain();
      osc.type = type;
      osc.frequency.value = freq;
      gain.gain.setValueAtTime(volume, audioCtx.currentTime);
      gain.gain.exponentialRampToValueAtTime(0.001, audioCtx.currentTime + duration);
      osc.connect(gain);
      gain.connect(audioCtx.destination);
      osc.start();
      osc.stop(audioCtx.currentTime + duration);
    } catch (_) { /* silent fallback */ }
  }

  function soundMove() { playTone(520, 0.12, 'sine', 0.12); }
  function soundCapture() { playTone(320, 0.18, 'triangle', 0.14); }
  function soundCheck() { playTone(880, 0.20, 'square', 0.10); }
  function soundGameOver() { playTone(660, 0.3, 'sine', 0.15); setTimeout(() => playTone(440, 0.4, 'sine', 0.12), 200); }

  // ---------- Player names ----------
  let playerWhite = 'White';
  let playerBlack = 'Black';

  function updateNameDisplay() {
    document.getElementById('nameWhite').textContent = playerWhite;
    document.getElementById('nameBlack').textContent = playerBlack;
  }

  function askNames() {
    const w = prompt('Enter name for White player:', playerWhite);
    if (w !== null && w.trim() !== '') playerWhite = w.trim();
    const b = prompt('Enter name for Black player:', playerBlack);
    if (b !== null && b.trim() !== '') playerBlack = b.trim();
    updateNameDisplay();
    if (!gameOver) {
      const turnName = turn === 'w' ? playerWhite : playerBlack;
      setStatus(`${turnName} to move`, inCheck(board, turn));
    } else {
      checkGameEnd();
    }
    render();
  }

  // ---------- Chess engine ----------
  const FILES = ['a','b','c','d','e','f','g','h'];
  const PIECE_GLYPHS = {
    w: { K:'♔', Q:'♕', R:'♖', B:'♗', N:'♘', P:'♙' },
    b: { K:'♚', Q:'♛', R:'♜', B:'♝', N:'♞', P:'♟' }
  };

  let board, turn, castling, enPassant, lastMove, halfmoveClock;
  let selected = null, legalForSelected = [], flipped = false, gameOver = false;
  let capturedByWhite = [], capturedByBlack = [];

  function initState() {
    board = emptyBoard();
    placeBack(0,'b'); placePawns(1,'b');
    placePawns(6,'w'); placeBack(7,'w');
    turn = 'w';
    castling = { wK: true, wQ: true, bK: true, bQ: true };
    enPassant = null;
    lastMove = null;
    halfmoveClock = 0;
    selected = null; legalForSelected = []; gameOver = false;
    capturedByWhite = []; capturedByBlack = [];
  }

  function emptyBoard() {
    const b = [];
    for (let r = 0; r < 8; r++) b.push(new Array(8).fill(null));
    return b;
  }
  function placeBack(row, color) {
    const order = ['R','N','B','Q','K','B','N','R'];
    for (let c = 0; c < 8; c++) board[row][c] = { type: order[c], color };
  }
  function placePawns(row, color) {
    for (let c = 0; c < 8; c++) board[row][c] = { type: 'P', color };
  }

  function cloneBoard(b) { return b.map(row => row.map(p => p ? { type:p.type, color:p.color } : null)); }
  function inBounds(r,c) { return r >= 0 && r < 8 && c >= 0 && c < 8; }
  function opp(color) { return color === 'w' ? 'b' : 'w'; }

  function pieceMovesRaw(b, r, c, state) {
    const p = b[r][c];
    if (!p) return [];
    const moves = [];
    const color = p.color;
    const dir = color === 'w' ? -1 : 1;

    function addIfOk(nr, nc, captureOnly, nonCaptureOnly) {
      if (!inBounds(nr, nc)) return false;
      const target = b[nr][nc];
      if (target) {
        if (target.color !== color && !nonCaptureOnly) moves.push({ r:nr, c:nc, capture: true });
        return false;
      } else {
        if (!captureOnly) moves.push({ r:nr, c:nc, capture: false });
        return true;
      }
    }
    function slide(dirs) {
      for (const [dr, dc] of dirs) {
        let nr = r + dr, nc = c + dc;
        while (inBounds(nr, nc)) {
          const target = b[nr][nc];
          if (!target) moves.push({ r:nr, c:nc, capture: false });
          else { if (target.color !== color) moves.push({ r:nr, c:nc, capture: true }); break; }
          nr += dr; nc += dc;
        }
      }
    }

    if (p.type === 'P') {
      const oneR = r + dir;
      if (inBounds(oneR, c) && !b[oneR][c]) {
        moves.push({ r: oneR, c: c, capture: false });
        const startRow = color === 'w' ? 6 : 1;
        const twoR = r + 2 * dir;
        if (r === startRow && !b[twoR][c]) moves.push({ r: twoR, c: c, capture: false, double: true });
      }
      for (const dc of [-1, 1]) {
        const nr = r + dir, nc = c + dc;
        if (!inBounds(nr, nc)) continue;
        const target = b[nr][nc];
        if (target && target.color !== color) moves.push({ r: nr, c: nc, capture: true });
        else if (state && state.enPassant && state.enPassant.row === nr && state.enPassant.col === nc) {
          moves.push({ r: nr, c: nc, capture: true, enPassant: true });
        }
      }
    } else if (p.type === 'N') {
      const deltas = [[-2,-1],[-2,1],[-1,-2],[-1,2],[1,-2],[1,2],[2,-1],[2,1]];
      for (const [dr, dc] of deltas) {
        const nr = r + dr, nc = c + dc;
        if (!inBounds(nr, nc)) continue;
        const target = b[nr][nc];
        if (!target || target.color !== color) moves.push({ r: nr, c: nc, capture: !!target });
      }
    } else if (p.type === 'B') slide([[-1,-1],[-1,1],[1,-1],[1,1]]);
    else if (p.type === 'R') slide([[-1,0],[1,0],[0,-1],[0,1]]);
    else if (p.type === 'Q') slide([[-1,-1],[-1,1],[1,-1],[1,1],[-1,0],[1,0],[0,-1],[0,1]]);
    else if (p.type === 'K') {
      for (let dr = -1; dr <= 1; dr++) for (let dc = -1; dc <= 1; dc++) {
        if (dr === 0 && dc === 0) continue;
        const nr = r + dr, nc = c + dc;
        if (!inBounds(nr, nc)) continue;
        const target = b[nr][nc];
        if (!target || target.color !== color) moves.push({ r: nr, c: nc, capture: !!target });
      }
      if (state) {
        const row = color === 'w' ? 7 : 0;
        if (r === row && c === 4 && !isSquareAttacked(b, r, c, opp(color))) {
          const kFlag = color === 'w' ? 'wK' : 'bK';
          const qFlag = color === 'w' ? 'wQ' : 'bQ';
          if (state.castling[kFlag] && !b[row][5] && !b[row][6] &&
              b[row][7] && b[row][7].type === 'R' && b[row][7].color === color &&
              !isSquareAttacked(b, row, 5, opp(color)) && !isSquareAttacked(b, row, 6, opp(color))) {
            moves.push({ r: row, c: 6, capture: false, castle: 'K' });
          }
          if (state.castling[qFlag] && !b[row][3] && !b[row][2] && !b[row][1] &&
              b[row][0] && b[row][0].type === 'R' && b[row][0].color === color &&
              !isSquareAttacked(b, row, 3, opp(color)) && !isSquareAttacked(b, row, 2, opp(color))) {
            moves.push({ r: row, c: 2, capture: false, castle: 'Q' });
          }
        }
      }
    }
    return moves;
  }

  function isSquareAttacked(b, r, c, byColor) {
    for (let rr = 0; rr < 8; rr++) for (let cc = 0; cc < 8; cc++) {
      const p = b[rr][cc];
      if (p && p.color === byColor) {
        const mvs = pieceMovesRaw(b, rr, cc, null);
        for (const m of mvs) if (m.r === r && m.c === c) return true;
      }
    }
    return false;
  }

  function findKing(b, color) {
    for (let r = 0; r < 8; r++) for (let c = 0; c < 8; c++) {
      const p = b[r][c];
      if (p && p.type === 'K' && p.color === color) return { r, c };
    }
    return null;
  }

  function inCheck(b, color) {
    const k = findKing(b, color);
    if (!k) return false;
    return isSquareAttacked(b, k.r, k.c, opp(color));
  }

  function applyMoveToBoard(b, from, move, state) {
    const newB = cloneBoard(b);
    const piece = newB[from.r][from.c];
    let captured = null;
    if (move.enPassant) {
      captured = newB[from.r][move.c];
      newB[from.r][move.c] = null;
    } else if (newB[move.r][move.c]) {
      captured = newB[move.r][move.c];
    }
    newB[move.r][move.c] = piece;
    newB[from.r][from.c] = null;
    if (move.castle === 'K') {
      const row = from.r;
      newB[row][5] = newB[row][7];
      newB[row][7] = null;
    } else if (move.castle === 'Q') {
      const row = from.r;
      newB[row][3] = newB[row][0];
      newB[row][0] = null;
    }
    if (move.promotion) newB[move.r][move.c] = { type: move.promotion, color: piece.color };
    return { newB, captured };
  }

  function legalMovesFor(r, c) {
    const p = board[r][c];
    if (!p) return [];
    const raw = pieceMovesRaw(board, r, c, { castling, enPassant });
    const legal = [];
    for (const m of raw) {
      const { newB } = applyMoveToBoard(board, { r, c }, m, { castling, enPassant });
      if (!inCheck(newB, p.color)) legal.push(m);
    }
    return legal;
  }

  function allLegalMovesForColor(color) {
    const all = [];
    for (let r = 0; r < 8; r++) for (let c = 0; c < 8; c++) {
      const p = board[r][c];
      if (p && p.color === color) {
        const mvs = legalMovesFor(r, c);
        for (const m of mvs) all.push({ from: { r, c }, move: m });
      }
    }
    return all;
  }

  // ---------- Game flow with sound ----------
  function makeMove(from, move) {
    const piece = board[from.r][from.c];
    const { newB, captured } = applyMoveToBoard(board, from, move, { castling, enPassant });

    if (captured) {
      soundCapture();
      if (piece.color === 'w') capturedByWhite.push(captured);
      else capturedByBlack.push(captured);
    } else {
      soundMove();
    }

    board = newB;

    if (piece.type === 'K') {
      if (piece.color === 'w') { castling.wK = false; castling.wQ = false; }
      else { castling.bK = false; castling.bQ = false; }
    }
    if (piece.type === 'R') {
      if (from.r === 7 && from.c === 0) castling.wQ = false;
      if (from.r === 7 && from.c === 7) castling.wK = false;
      if (from.r === 0 && from.c === 0) castling.bQ = false;
      if (from.r === 0 && from.c === 7) castling.bK = false;
    }
    if (move.r === 7 && move.c === 0) castling.wQ = false;
    if (move.r === 7 && move.c === 7) castling.wK = false;
    if (move.r === 0 && move.c === 0) castling.bQ = false;
    if (move.r === 0 && move.c === 7) castling.bK = false;

    if (move.double) enPassant = { row: (from.r + move.r) / 2, col: from.c };
    else enPassant = null;

    lastMove = { from, to: { r: move.r, c: move.c } };
    turn = opp(turn);

    const inCheckNow = inCheck(board, turn);
    if (inCheckNow) soundCheck();

    checkGameEnd();
    render();
  }

  function checkGameEnd() {
    const moves = allLegalMovesForColor(turn);
    const check = inCheck(board, turn);
    if (moves.length === 0) {
      gameOver = true;
      soundGameOver();
      const winner = turn === 'w' ? playerBlack : playerWhite;
      if (check) {
        setStatus(`Checkmate! 🎉 ${winner} wins!`, false);
      } else {
        setStatus('Stalemate · game drawn.', false);
      }
    } else if (check) {
      const turnName = turn === 'w' ? playerWhite : playerBlack;
      setStatus(`${turnName} is in check`, true);
    } else {
      const turnName = turn === 'w' ? playerWhite : playerBlack;
      setStatus(`${turnName} to move`, false);
    }
  }

  function setStatus(text, isCheck) {
    const el = document.getElementById('status');
    el.textContent = text;
    el.className = 'status' + (isCheck ? ' check' : '');
  }

  // ---------- Rendering ----------
  const boardEl = document.getElementById('board');

  function render() {
    boardEl.innerHTML = '';
    const kingInCheckPos = gameOver ? null : (inCheck(board, turn) ? findKing(board, turn) : null);

    for (let displayRow = 0; displayRow < 8; displayRow++) {
      for (let displayCol = 0; displayCol < 8; displayCol++) {
        const r = flipped ? 7 - displayRow : displayRow;
        const c = flipped ? 7 - displayCol : displayCol;

        const sq = document.createElement('div');
        sq.className = 'sq ' + ((r + c) % 2 === 0 ? 'light' : 'dark');
        sq.dataset.r = r; sq.dataset.c = c;

        if (lastMove && ((lastMove.from.r === r && lastMove.from.c === c) || (lastMove.to.r === r && lastMove.to.c === c))) {
          sq.classList.add('lastmove');
        }
        if (kingInCheckPos && kingInCheckPos.r === r && kingInCheckPos.c === c) {
          sq.classList.add('check');
        }
        if (selected && selected.r === r && selected.c === c) {
          sq.classList.add('selected');
        }

        const piece = board[r][c];
        if (piece) {
          const span = document.createElement('span');
          span.className = 'piece ' + piece.color;
          span.textContent = PIECE_GLYPHS[piece.color][piece.type];
          sq.appendChild(span);
          if (!gameOver && piece.color === turn) sq.classList.add('draggable');
        }

        const moveHere = legalForSelected.find(m => m.r === r && m.c === c);
        if (moveHere) {
          const indicator = document.createElement('div');
          indicator.className = moveHere.capture ? 'ring' : 'dot';
          sq.appendChild(indicator);
        }

        if (displayCol === 0) {
          const lab = document.createElement('span');
          lab.className = 'coords-rank';
          lab.textContent = 8 - r;
          sq.appendChild(lab);
        }
        if (displayRow === 7) {
          const lab = document.createElement('span');
          lab.className = 'coords-file';
          lab.textContent = FILES[c];
          sq.appendChild(lab);
        }

        sq.addEventListener('click', onSquareClick);
        boardEl.appendChild(sq);
      }
    }

    renderCaptured();
  }

  function renderCaptured() {
    const wEl = document.getElementById('capturedWhite');
    const bEl = document.getElementById('capturedBlack');
    wEl.innerHTML = '<div>White captured: ' + capturedByWhite.map(p => PIECE_GLYPHS['b'][p.type]).join(' ') + '</div>';
    bEl.innerHTML = '<div>Black captured: ' + capturedByBlack.map(p => PIECE_GLYPHS['w'][p.type]).join(' ') + '</div>';
  }

  function onSquareClick(e) {
    if (gameOver) return;
    const r = parseInt(this.dataset.r, 10);
    const c = parseInt(this.dataset.c, 10);
    const piece = board[r][c];

    if (selected) {
      const move = legalForSelected.find(m => m.r === r && m.c === c);
      if (move) {
        if (isPromotionMove(selected, move)) {
          showPromotionPicker(board[selected.r][selected.c].color, (chosenType) => {
            const finalMove = Object.assign({}, move, { promotion: chosenType });
            const from = selected;
            selected = null; legalForSelected = [];
            makeMove(from, finalMove);
          });
          return;
        }
        const from = selected;
        selected = null; legalForSelected = [];
        makeMove(from, move);
        return;
      }
      if (piece && piece.color === turn) {
        selected = { r, c };
        legalForSelected = legalMovesFor(r, c);
        render();
        return;
      }
      selected = null; legalForSelected = [];
      render();
      return;
    } else {
      if (piece && piece.color === turn) {
        selected = { r, c };
        legalForSelected = legalMovesFor(r, c);
        render();
      }
    }
  }

  function isPromotionMove(from, move) {
    const piece = board[from.r][from.c];
    if (!piece || piece.type !== 'P') return false;
    return move.r === 0 || move.r === 7;
  }

  function showPromotionPicker(color, callback) {
    const overlay = document.createElement('div');
    overlay.className = 'promo-overlay';
    const box = document.createElement('div');
    box.className = 'promo-box';
    ['Q','R','B','N'].forEach(t => {
      const opt = document.createElement('div');
      opt.className = 'opt';
      opt.textContent = PIECE_GLYPHS[color][t];
      opt.addEventListener('click', () => {
        document.body.removeChild(overlay);
        callback(t);
      });
      box.appendChild(opt);
    });
    overlay.appendChild(box);
    document.body.appendChild(overlay);
  }

  // ---------- Controls ----------
  document.getElementById('resetBtn').addEventListener('click', () => {
    initState();
    const turnName = turn === 'w' ? playerWhite : playerBlack;
    setStatus(`${turnName} to move`, false);
    render();
  });

  document.getElementById('flipBtn').addEventListener('click', () => {
    flipped = !flipped;
    render();
  });

  document.getElementById('namesBtn').addEventListener('click', askNames);

  // ---------- Init ----------
  initState();
  updateNameDisplay();
  const turnName = turn === 'w' ? playerWhite : playerBlack;
  setStatus(`${turnName} to move`, false);
  render();
})();