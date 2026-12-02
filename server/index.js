const { Server, Origins } = require('boardgame.io/server');
const { TerritoriesGame } = require('./game');

const PORT = Number(process.env.PORT || 8000);

const extraOrigins = process.env.CLIENT_ORIGIN
  ? process.env.CLIENT_ORIGIN.split(',').map((s) => s.trim()).filter(Boolean)
  : [];

const server = Server({
  games: [TerritoriesGame],
  origins: [
    Origins.LOCALHOST,
    Origins.LOCALHOST_IN_REGEX,
    /^http:\/\/(192\.168\.|10\.|172\.(1[6-9]|2\d|3[01])\.)/,
    'https://lehasvv2009.github.io',
    'https://kirwjb.github.io',
    ...extraOrigins,
  ],
});

server.run(PORT, () => {
  console.log(`Territories boardgame.io server listening on port ${PORT}`);
});
