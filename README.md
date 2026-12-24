# Zolla

Un compagno per Minecraft Java che entra nel tuo server o Realm, capisce quello che gli scrivi e gioca. I modelli sono addestrati da zero e girano in locale.

**[Sito e download](https://lemon101-ctrl.github.io/zolla/)** (Windows 10/11, 64 bit)

## Come funziona

- `training/`: genera i testi e addestra il modello linguistico (4,8 milioni di parametri, a caratteri) e quello PvP (PPO contro sé stesso in un simulatore). Nessun modello preaddestrato.
- `bot/`: il giocatore. Inferenza in JavaScript puro, pianificazione di raccolta e crafting, sopravvivenza, farm, combattimento. Il protocollo di rete è gestito da [mineflayer](https://github.com/PrismarineJS/mineflayer).
- `app/`: l'interfaccia Electron. Le texture vengono lette dal Minecraft installato sul PC; qui non sono distribuite.
- `mod/`: mod Fabric (26.2, 26.4 e 26.4.1; la 26.3 compila ma non è provata) che fa giocare Zolla con il tuo personaggio. `mod/build.sh` la compila.
- `bridge/`: plugin per [ViaProxy](https://github.com/ViaVersion/ViaProxy) (GPL-3.0), scaricato dal sito ufficiale quando serve, per le versioni 26.2-26.4.1.
- `bot/relay.js`: permette di guardare e comandare la partita dal client originale, su `localhost:25570`.

## Risultati misurati

| Prova | Risultato |
|---|---|
| Frasi mai viste in addestramento | 48/56 |
| PvP nel simulatore, contro script | 91,4% |
| PvP su server 1.20.4, contro script | spada 5/6, ascia 5/8, scudo 5/8, sumo 8/8, cristalli 6/6 |
| Creeper e altri mob, 1.20.4 | 16/16 senza morire |
| Costruzione da `.schem`, 1.20.4 | 167/167 blocchi con orientamento giusto |
| Canna automatica con pistoni e osservatori | costruita dal bot, 16 canne in 80 minuti di gioco |
| Connessione e raccolta | 1.8.8, 1.16.5, 1.18.2, 1.20.4, 1.21.4, 26.4.1 (tramite ViaProxy) |

Non ancora provati: accesso Microsoft e Realms con un account reale, client originale con versioni diverse dalla 1.20.4, arco da solo, giocatori umani. Sulla 1.12.2 la connessione riesce, ma la raccolta non è stata confermata.

## Sviluppo

```
npm install
npm start
npm test
npm run dist
```

Addestramento (Python, PyTorch, GPU consigliata), dentro `training/`: `python gen.py`, `python train_lm.py`, `python train_pvp.py 400`.

Usalo solo sui server che ammettono i bot. Licenza MIT.

Non è un prodotto ufficiale Minecraft. Non approvato da Mojang o Microsoft né associato a loro.
