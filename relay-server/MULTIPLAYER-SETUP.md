# Multiplayer server setup

GitHub Pages serves the game files, but it cannot run the multiplayer server. Deploy this folder as a separate Node.js Web Service on Render.

## Deploy on Render

1. Push the `v2.8` folder, including `server.js` and `package.json`, to GitHub.
2. In Render, create a **New Web Service** connected to that repository.
3. Set **Root Directory** to `v2.8`.
4. Set **Build Command** to `npm install` and **Start Command** to `npm start`.
5. Deploy. Confirm the service health check responds with `{"status":"ok"}` at its `/health` URL.
6. Copy the service hostname, for example `https://your-service.onrender.com`.
7. Publish the game HTML on GitHub Pages. In **Multiplayer**, enter `wss://your-service.onrender.com/ws`, create a room, and share the Pages URL and room code.

Every player must use the same WebSocket server address and select the same game mode. The server address is saved in that browser.
Voice chat is opt-in. During a match, click **VOICE: OFF** and allow microphone access. Voice audio is sent directly between players using WebRTC; the server only relays connection setup messages. The game must be opened over HTTPS (GitHub Pages is HTTPS). STUN is used for NAT traversal, but restrictive networks may also require a TURN service.

If the server is already deployed, redeploy it with this folder's updated `server.js` for rematch voting, visible enemy bullets, and voice-chat signaling. If anyone declines a rematch, or not everyone agrees within 20 seconds, the group returns to the multiplayer lobby.

## Run locally

From this directory, run `npm install` and `npm start`. Open the game through a local web server and use `ws://localhost:3000/ws` as the multiplayer address.

The server stores active rooms in memory. Restarting or redeploying it closes current matches and clears the room list.
