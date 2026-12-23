// Local open-source test server (flying-squid). Usage: node test/squid.js [version] [port]
const mc = require('flying-squid'); const v = process.argv[2] || '1.16.5'
mc.createMCServer({ motd: 't', port: +(process.argv[3] || 25599), 'max-players': 10, 'online-mode': false, logging: false, gameMode: 0, difficulty: 1, worldFolder: undefined, generation: { name: 'diamond_square', options: { worldHeight: 80 } }, kickTimeout: 30000, plugins: {}, modpe: false, 'view-distance': 5, 'player-list-text': { header: 'a', footer: 'b' }, 'everybody-op': true, 'max-entities': 100, version: v })
console.log('up', v)
