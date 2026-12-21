# Multiplayer server setup

GitHub Pages serves the game files, but it cannot run the multiplayer server. Deploy this folder as a separate Node.js Web Service on Render.

## Deploy on Render

1. Push the `v2.9` folder, including `server.js` and `package.json`, to GitHub.
2. In Render, create a **New Web Service** connected to that repository.
3. Set **Root Directory** to `v2.9`.
4. Set **Build Command** to `npm install` and **Start Command** to `npm start`.
5. Deploy. Confirm the service health check responds with `{"status":"ok"}` at its `/health` URL.
6. Copy the service hostname, for example `https://your-service.onrender.com`.
7. Publish the game HTML on GitHub Pages. In **Multiplayer**, enter `wss://your-service.onrender.com/ws`, create a room, and share the Pages URL and room code.

Every player must use the same WebSocket server address and select the same game mode. The server address is saved in that browser. Players can set a username before creating or joining a room. The match flow is map vote first, then team selection in 2v2, then the host starts the match once each team has two players.

When the host starts a match, everyone gets a 15-second vote for Jupiter, The Spaceship, or Random; ties are resolved randomly. In 2v2, eliminated players spectate their surviving teammate. If anyone declines a rematch, or not everyone agrees within 20 seconds, the group returns to the multiplayer lobby.

If the server is already deployed, redeploy it with this folder's updated `server.js` for username/team handling, map voting, rematch voting, and visible enemy bullets.

## Run locally

From this directory, run `npm install` and `npm start`. Open the game through a local web server and use `ws://localhost:3000/ws` as the multiplayer address.

The server stores active rooms in memory. Restarting or redeploying it closes current matches and clears the room list.
