import { createServer } from 'node:http';
import { randomBytes, randomUUID } from 'node:crypto';
import { WebSocket, WebSocketServer } from 'ws';

const port = Number(process.env.PORT) || 3000;
const allowedOrigins = (process.env.ALLOWED_ORIGINS || '')
    .split(',')
    .map(origin => origin.trim())
    .filter(Boolean);
const modes = { duel: 2, teams: 4, keis: 2 };
const rooms = new Map();
const clients = new Set();

const httpServer = createServer((request, response) => {
    if (request.url === '/health' || request.url === '/') {
        response.writeHead(200, { 'content-type': 'application/json; charset=utf-8' });
        response.end(JSON.stringify({ status: 'ok', service: 'jupiter-multiplayer' }));
        return;
    }

    response.writeHead(404, { 'content-type': 'text/plain; charset=utf-8' });
    response.end('Not found');
});

const webSocketServer = new WebSocketServer({
    server: httpServer,
    path: '/ws',
    maxPayload: 16 * 1024
});

function send(socket, message) {
    if (socket.readyState === WebSocket.OPEN) {
        socket.send(JSON.stringify(message));
    }
}

function lobbySnapshot(room) {
    const players = [...room.players.values()]
        .sort((a, b) => a.index - b.index)
        .map(({ id, index }) => ({ id, index }));
    return {
        type: 'lobby',
        mode: room.mode,
        count: players.length,
        needed: modes[room.mode],
        players
    };
}

function broadcastLobby(room) {
    const snapshot = lobbySnapshot(room);
    for (const player of room.players.values()) {
        send(player.socket, snapshot);
    }
}

function broadcastRoomEvent(room, payload) {
    for (const player of room.players.values()) {
        send(player.socket, { type: 'relay', senderId: 'server', payload });
    }
}

function cancelRematch(room, reason) {
    clearTimeout(room.rematchTimer);
    room.rematchTimer = null;
    room.rematchPending = false;
    room.rematchVotes.clear();
    room.started = false;
    broadcastRoomEvent(room, { type: 'rematch-cancelled', reason });
}

function removePlayer(socket) {
    clients.delete(socket);
    const room = socket.room;
    if (!room) return;

    socket.room = null;
    room.players.delete(socket.playerId);
    if (socket.playerId === room.hostId) {
        clearTimeout(room.rematchTimer);
        for (const player of room.players.values()) {
            send(player.socket, { type: 'host-left' });
            player.socket.room = null;
            player.socket.close(1000, 'host left');
        }
        rooms.delete(room.code);
        return;
    }

    if (room.rematchPending) {
        cancelRematch(room, 'A player left. Returning to the multiplayer lobby.');
    }

    if (room.started) {
        const remaining = lobbySnapshot(room).players;
        for (const player of room.players.values()) {
            send(player.socket, {
                type: 'peer-left',
                playerId: socket.playerId,
                players: remaining
            });
        }
    } else {
        broadcastLobby(room);
    }
}

function reject(socket, message) {
    send(socket, { type: 'server-error', message });
}

function createRoom(socket, message) {
    if (socket.room) return reject(socket, 'Bu bağlantı zaten bir odaya bağlı.');
    if (!Object.hasOwn(modes, message.mode)) return reject(socket, 'Geçersiz oyun modu.');

    let code;
    do {
        code = randomBytes(5).toString('hex');
    } while (rooms.has(code));

    const playerId = randomUUID();
    const room = {
        code,
        mode: message.mode,
        hostId: playerId,
        started: false,
        rematchPending: false,
        rematchVotes: new Map(),
        rematchTimer: null,
        players: new Map()
    };
    const player = { id: playerId, index: 0, socket };
    room.players.set(playerId, player);
    rooms.set(code, room);
    socket.room = room;
    socket.playerId = playerId;
    send(socket, { type: 'created', roomCode: code, playerId, mode: room.mode });
}

function joinRoom(socket, message) {
    if (socket.room) return reject(socket, 'Bu bağlantı zaten bir odaya bağlı.');
    if (!Object.hasOwn(modes, message.mode)) return reject(socket, 'Geçersiz oyun modu.');

    const code = typeof message.roomCode === 'string' ? message.roomCode.toLowerCase() : '';
    const room = rooms.get(code);
    if (!room) return reject(socket, 'Oda bulunamadı. Oda kodunu kontrol et.');
    if (room.started) return reject(socket, 'Bu maç çoktan başladı.');
    if (room.mode !== message.mode) return reject(socket, 'Odadaki herkes aynı modu seçmeli.');
    if (room.players.size >= modes[room.mode]) return reject(socket, 'Oda dolu.');

    const usedSlots = new Set([...room.players.values()].map(player => player.index));
    let index = 0;
    while (usedSlots.has(index)) index++;

    const playerId = randomUUID();
    room.players.set(playerId, { id: playerId, index, socket });
    socket.room = room;
    socket.playerId = playerId;
    send(socket, {
        type: 'joined',
        roomCode: room.code,
        playerId,
        index,
        mode: room.mode,
        players: lobbySnapshot(room).players
    });
    broadcastLobby(room);
}

function relayToRoom(room, senderId, payload) {
    const message = { type: 'relay', senderId, payload };
    for (const player of room.players.values()) {
        if (player.id !== senderId) send(player.socket, message);
    }
}

function handleMessage(socket, message) {
    if (!message || typeof message !== 'object' || Array.isArray(message)) {
        return reject(socket, 'Geçersiz sunucu mesajı.');
    }

    if (message.type === 'create') return createRoom(socket, message);
    if (message.type === 'join') return joinRoom(socket, message);

    const room = socket.room;
    if (!room || !room.players.has(socket.playerId)) {
        return reject(socket, 'Önce bir odaya katıl.');
    }

    const isHost = socket.playerId === room.hostId;
    if (message.type === 'leave') {
        socket.close(1000, 'left room');
        return;
    }

    if (message.type === 'lobby') {
        if (isHost && !room.started) broadcastLobby(room);
        return;
    }

    if (message.type === 'start') {
        if (!isHost) return reject(socket, 'Maçı yalnızca oda sahibi başlatabilir.');
        if (room.started) return reject(socket, 'Maç zaten başladı.');
        if (room.players.size !== modes[room.mode]) return reject(socket, 'Oda henüz dolmadı.');
        room.started = true;
        const players = lobbySnapshot(room).players;
        send(socket, { type: 'match-started', players });
        relayToRoom(room, socket.playerId, {
            type: 'start',
            mode: room.mode,
            players
        });
        return;
    }

    if (message.type === 'rematch-vote') {
        if (!room.started || !room.rematchPending || typeof message.rematch !== 'boolean') return;
        room.rematchVotes.set(socket.playerId, message.rematch);
        if (!message.rematch) {
            cancelRematch(room, 'A player declined the rematch. Returning to the multiplayer lobby.');
            return;
        }

        broadcastRoomEvent(room, {
            type: 'rematch-vote-status',
            count: room.rematchVotes.size,
            total: room.players.size
        });
        if (room.rematchVotes.size === room.players.size) {
            clearTimeout(room.rematchTimer);
            room.rematchTimer = null;
            room.rematchPending = false;
            room.rematchVotes.clear();
            send(room.players.get(room.hostId).socket, { type: 'rematch-start' });
            relayToRoom(room, room.hostId, { type: 'rematch-start' });
        }
        return;
    }

    if (message.type === 'world' || message.type === 'result') {
        if (!isHost || !room.started) return;
        if (message.type === 'result') {
            if (room.rematchPending) return;
            room.rematchPending = true;
            room.rematchVotes.clear();
        }
        relayToRoom(room, socket.playerId, message);
        if (message.type === 'result') {
            if (room.players.size !== modes[room.mode]) {
                cancelRematch(room, 'A player disconnected. Returning to the multiplayer lobby.');
                return;
            }
            room.rematchTimer = setTimeout(() => {
                if (room.rematchPending) {
                    cancelRematch(room, 'Rematch timed out. Returning to the multiplayer lobby.');
                }
            }, 20000);
        }
        return;
    }

    if (message.type === 'shot-visual') {
        if (!isHost || !room.started) return;
        relayToRoom(room, socket.playerId, message);
        return;
    }

    if (message.type === 'voice-signal') {
        if (!room.started) return reject(socket, 'Voice chat maç başladıktan sonra kullanılabilir.');
        const targetId = typeof message.targetId === 'string' ? message.targetId : '';
        const signal = message.signal;
        const validDescription = signal?.kind === 'description' &&
            ['offer', 'answer'].includes(signal.description?.type) &&
            typeof signal.description.sdp === 'string';
        const validCandidate = signal?.kind === 'candidate' &&
            typeof signal.candidate?.candidate === 'string';
        const target = room.players.get(targetId);
        if (!target || targetId === socket.playerId || (!validDescription && !validCandidate)) {
            return reject(socket, 'Geçersiz voice chat sinyali.');
        }
        send(target.socket, {
            type: 'relay',
            senderId: socket.playerId,
            payload: { type: 'voice-signal', signal }
        });
        return;
    }

    if (['state', 'shot', 'keis-hit'].includes(message.type)) {
        if (isHost || !room.started) return;
        relayToRoom(room, socket.playerId, message);
    }
}

webSocketServer.on('connection', (socket, request) => {
    const origin = request.headers.origin;
    if (allowedOrigins.length && origin && !allowedOrigins.includes(origin)) {
        socket.close(1008, 'Origin not allowed');
        return;
    }

    clients.add(socket);
    socket.on('message', data => {
        let message;
        try {
            message = JSON.parse(data.toString());
        } catch {
            reject(socket, 'JSON mesajı okunamadı.');
            return;
        }
        handleMessage(socket, message);
    });
    socket.on('close', () => removePlayer(socket));
    socket.on('error', error => {
        console.error('WebSocket client error:', error.message);
        removePlayer(socket);
    });
});

httpServer.listen(port, '0.0.0.0', () => {
    console.log(`Jupiter multiplayer server listening on port ${port}`);
});

function shutdown() {
    for (const socket of clients) socket.close(1001, 'server restarting');
    webSocketServer.close();
    httpServer.close(() => process.exit(0));
    setTimeout(() => process.exit(1), 8000).unref();
}

process.on('SIGTERM', shutdown);
process.on('SIGINT', shutdown);
