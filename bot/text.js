'use strict'
const S = {
  relayHi: { it: 'Questa è la mia partita, dal vivo. Se tocchi i comandi mi fermo. Per parlarmi scrivi: zolla seguimi', en: 'This is my game, live. If you touch the controls I stop. To talk to me type: zolla follow me' },
  relayAsk: { it: 'Mi sono fermato: ora comandi tu. Posso riprendere? Scrivi: zolla sì', en: 'I stopped: you are in control. May I continue? Type: zolla yes' },
  relayBack: { it: 'Grazie, riprendo.', en: 'Thanks, carrying on.' },
  ready: { it: 'Sono in gioco come {name} (versione {version}).', en: 'I am in game as {name} (version {version}).' },
  died: { it: 'Sono morto a {pos}. Provo a recuperare gli oggetti.', en: 'I died at {pos}. I will try to recover my items.' },
  failed: { it: 'Non sono riuscito a completare "{task}": {why}', en: 'I could not complete "{task}": {why}' },
  unclear: { it: 'Non sono sicuro di aver capito. Puoi dirlo in un altro modo? Ad esempio "prendi 32 ferro" o "seguimi".', en: 'I am not sure I understood. Can you say it another way? For example "get 32 iron" or "follow me".' },
  offline: { it: 'Prima devo entrare in un server: usa il pannello di connessione.', en: 'I need to join a server first: use the connection panel.' },
  nothing: { it: 'niente', en: 'nothing' }, doing: { it: 'Sto facendo: {task}.', en: 'Doing: {task}.' }, idle: { it: 'Sono libero.', en: 'I am free.' },
  noItem: { it: 'Non conosco l\'oggetto "{x}" in questa versione.', en: 'I do not know the item "{x}" in this version.' }, noMob: { it: 'Non conosco la creatura "{x}".', en: 'I do not know the creature "{x}".' },
  noPlayer: { it: 'Non vedo {x} qui vicino.', en: 'I cannot see {x} nearby.' }, whoAreYou: { it: 'Come ti chiami in gioco? Scrivimi solo il tuo nome.', en: 'What is your in-game name? Just type the name.' }, hiOwner: { it: 'Piacere, {x}! Ora so chi sei: ridimmi pure cosa devo fare.', en: 'Nice to meet you, {x}! Now I know who you are: tell me again what to do.' },
  noRealm: { it: 'Realm non trovato. Disponibili: {list}', en: 'Realm not found. Available: {list}' }, noWeb: { it: 'Ricerca online non riuscita: {why}', en: 'Online search failed: {why}' },
  done: { it: 'Fatto: {x}.', en: 'Done: {x}.' }, noWay: { it: 'Non so come ottenere {x} da solo.', en: 'I do not know how to obtain {x} on my own.' }, notFound: { it: 'Ho cercato {x} in zona senza trovarlo.', en: 'I searched the area for {x} and did not find any.' },
  noStart: { it: 'Per sicurezza non parto: ho {hp} cuori e niente cibo.', en: 'Not safe to start: I have {hp} hearts and no food.' }, retreat: { it: 'Vita bassa, mi ritiro.', en: 'Low health, retreating.' }, won: { it: '{x} sconfitto.', en: '{x} defeated.' }, lost: { it: 'Ho perso di vista {x}.', en: 'I lost sight of {x}.' },
  noBed: { it: 'Non ho un letto e non riesco a farlo.', en: 'I have no bed and cannot make one.' }, notNight: { it: 'Si può dormire solo di notte.', en: 'Sleeping is only possible at night.' }, noHome: { it: 'Non hai ancora impostato una casa. Dimmi "questa è casa".', en: 'No home set yet. Tell me "this is home".' }, noChest: { it: 'Non trovo casse vicine.', en: 'No chest nearby.' }, noWater: { it: 'Non trovo acqua vicina.', en: 'No water nearby.' }, noFood: { it: 'Non ho cibo.', en: 'I have no food.' },
  need: { it: 'Servono {x}. Li procuro.', en: 'Needs {x}. Getting them.' }, building: { it: 'Costruisco: {x} blocchi.', en: 'Building: {x} blocks.' }, farmKnown: { it: 'Farm di {x} pronta a {pos}.', en: '{x} farm ready at {pos}.' },
  planted: { it: 'Farm di {x} a {pos}: seminate {n} caselle su 80, con acqua al centro. Quando matura dimmi "raccogli e ripianta".', en: '{x} farm at {pos}: planted {n} of 80 plots, with water in the middle. When it is ripe, tell me "harvest and replant".' },
  farmWeb: { it: 'Questa farm non è tra i progetti integrati. Ecco cosa ho trovato: {x}\nSe mi carichi un file .schem o .schematic del progetto che preferisci, raccolgo i materiali e la costruisco.', en: 'This farm is not among my built-in designs. This is what I found: {x}\nIf you load a .schem or .schematic file of the design you like, I will gather the materials and build it.' },
  noFlat: { it: 'Non trovo uno spazio libero adatto qui vicino.', en: 'I cannot find a suitable free area nearby.' }, back: { it: 'Oggetti recuperati.', en: 'Items recovered.' }, defend: { it: 'Mi attaccano, reagisco.', en: 'Under attack, fighting back.' }, caught: { it: 'Pescati {x} oggetti.', en: 'Caught {x} items.' }, harvested: { it: 'Raccolte {x} piante e ripiantate.', en: 'Harvested {x} crops and replanted.' }
}
exports.T = (l, k, v = {}) => (S[k]?.[l] || S[k]?.en || k).replace(/\{(\w+)\}/g, (m, n) => v[n] ?? m)
exports.S = S
