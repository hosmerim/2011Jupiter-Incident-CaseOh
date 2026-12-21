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

function normalizeUsername(value, playerNumber) {
    if (typeof value !== 'string') return `Player ${playerNumber}`;
    const name = value.replace(/[\u0000-\u001f\u007f]/g, '').trim().slice(0, 20);
    return name || `Player ${playerNumber}`;
}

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
        .map(({ id, index, name, team }) => ({ id, index, name, team }));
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

function broadcastMapSelection(room, payload) {
    const { type: event, ...data } = payload;
    for (const player of room.players.values()) {
        send(player.socket, { type: 'map-selection', event, ...data });
    }
}

function resolveMapSelection(room) {
    if (!room.mapSelection) return;
    clearTimeout(room.mapSelectionTimer);
    room.mapSelectionTimer = null;
    room.mapSelection = false;

    const counts = { jupiter: 0, spaceship: 0 };
    for (const player of room.players.values()) {
        const vote = room.mapVotes.get(player.id) || (Math.random() < 0.5 ? 'jupiter' : 'spaceship');
        counts[vote]++;
    }
    const tiedMaps = Object.keys(counts).filter(map => counts[map] === Math.max(...Object.values(counts)));
    const map = tiedMaps[Math.floor(Math.random() * tiedMaps.length)];
    room.mapVotes.clear();
    if (room.mode === 'teams') {
        room.selectedMap = map;
        room.teamSelection = true;
        broadcastMapSelection(room, {
            type: 'map-selected',
            map,
            players: lobbySnapshot(room).players
        });
        broadcastLobby(room);
        return;
    }
    startMatch(room, map);
}

function startMatch(room, map) {
    room.started = true;
    room.teamSelection = false;
    const players = lobbySnapshot(room).players;
    send(room.players.get(room.hostId).socket, { type: 'match-started', players, map });
    relayToRoom(room, room.hostId, { type: 'start', mode: room.mode, players, map });
}

function beginMapSelection(room) {
    room.mapSelection = true;
    room.teamSelection = false;
    room.selectedMap = null;
    if (room.mode === 'teams') {
        for (const player of room.players.values()) player.team = -1;
    }
    room.mapVotes.clear();
    broadcastMapSelection(room, { type: 'map-vote-start', seconds: 15 });
    room.mapSelectionTimer = setTimeout(() => resolveMapSelection(room), 15000);
}

function removePlayer(socket) {
    clients.delete(socket);
    const room = socket.room;
    if (!room) return;

    socket.room = null;
    room.players.delete(socket.playerId);
    if (socket.playerId === room.hostId) {
        clearTimeout(room.rematchTimer);
        clearTimeout(room.mapSelectionTimer);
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

    if (room.mapSelection) {
        clearTimeout(room.mapSelectionTimer);
        room.mapSelectionTimer = null;
        room.mapSelection = false;
        room.mapVotes.clear();
        broadcastMapSelection(room, {
            type: 'map-vote-cancelled',
            reason: 'A player left. Returning to the multiplayer lobby.'
        });
    }

    if (room.teamSelection) {
        room.teamSelection = false;
        room.selectedMap = null;
        for (const player of room.players.values()) player.team = -1;
        broadcastMapSelection(room, {
            type: 'team-selection-cancelled',
            reason: 'A player left. Return to the lobby and start map selection again.'
        });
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
        mapSelection: false,
        teamSelection: false,
        selectedMap: null,
        mapSelectionTimer: null,
        mapVotes: new Map(),
        rematchPending: false,
        rematchVotes: new Map(),
        rematchTimer: null,
        players: new Map()
    };
    const player = {
        id: playerId,
        index: 0,
        name: normalizeUsername(message.username, 1),
        team: message.mode === 'teams' ? -1 : 0,
        socket
    };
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
    if (room.started || room.mapSelection || room.teamSelection) return reject(socket, 'Bu maç çoktan başladı.');
    if (room.mode !== message.mode) return reject(socket, 'Odadaki herkes aynı modu seçmeli.');
    if (room.players.size >= modes[room.mode]) return reject(socket, 'Oda dolu.');

    const usedSlots = new Set([...room.players.values()].map(player => player.index));
    let index = 0;
    while (usedSlots.has(index)) index++;

    const playerId = randomUUID();
    room.players.set(playerId, {
        id: playerId,
        index,
        name: normalizeUsername(message.username, index + 1),
        team: room.mode === 'teams' ? -1 : index,
        socket
    });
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
        if (room.started || room.mapSelection) return reject(socket, 'Maç zaten başladı.');
        if (room.players.size !== modes[room.mode]) return reject(socket, 'Oda henüz dolmadı.');
        if (room.mode === 'teams' && room.teamSelection) {
            if (!['jupiter', 'spaceship'].includes(room.selectedMap)) {
                return reject(socket, 'Önce bir harita seçilmelidir.');
            }
            const teams = [0, 0];
            for (const player of room.players.values()) {
                if (player.team === 0 || player.team === 1) teams[player.team]++;
            }
            if (teams[0] !== 2 || teams[1] !== 2) {
                return reject(socket, 'Her takımda tam iki oyuncu olmalı.');
            }
            startMatch(room, room.selectedMap);
            return;
        }
        beginMapSelection(room);
        return;
    }

    if (message.type === 'choose-team') {
        if (room.mode !== 'teams' || !room.teamSelection || room.started || room.mapSelection ||
            !Number.isInteger(message.team) || ![0, 1].includes(message.team)) {
            return reject(socket, 'Takım seçimi şu anda kullanılamıyor.');
        }
        const selectedTeamCount = [...room.players.values()]
            .filter(player => player.team === message.team && player.id !== socket.playerId).length;
        if (selectedTeamCount >= 2) return reject(socket, 'Bu takım dolu. Diğer takımı seç.');
        room.players.get(socket.playerId).team = message.team;
        broadcastLobby(room);
        return;
    }

    if (message.type === 'map-vote') {
        if (!room.mapSelection || !['jupiter', 'spaceship', 'random'].includes(message.map)) {
            return reject(socket, 'Harita seçimi şu anda kullanılamıyor.');
        }
        const map = message.map === 'random'
            ? (Math.random() < 0.5 ? 'jupiter' : 'spaceship')
            : message.map;
        room.mapVotes.set(socket.playerId, map);
        broadcastMapSelection(room, {
            type: 'map-vote-status',
            count: room.mapVotes.size,
            total: room.players.size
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
            room.started = false;
            beginMapSelection(room);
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
