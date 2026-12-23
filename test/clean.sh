# bash test/clean.sh x z : healthy bot, empty inventory, daytime, at the surface of x z
node test/rcon.js 25601 localtest "time set 0 || weather clear || clear Zolla || kill @e[type=item] || effect give Zolla instant_health 1 10 || effect give Zolla saturation 3 10 || spreadplayers $1 $2 0 20 false Zolla || execute as Zolla at @s run spawnpoint @s ~ ~ ~"
