# Golazo Daily – Telegram football trivia

Seven daily prompts, 25 seconds each, rarer answers score more.
Rename the game and change colours as you like – it's yours.

## 1. One-time setup
1. Install Node.js (LTS) from nodejs.org.
2. In Telegram, message @BotFather → /newbot → copy the token.
3. In this folder, copy `.env.example` to a new file called `.env` and fill in BOT_TOKEN and BOT_USERNAME.
4. Open the folder in VS Code, open the terminal (Ctrl + `) and run:  npm install

## 2. Test in your browser first
Keep DEV_MODE=true in .env, run  npm start  and open http://localhost:3000.
You can play the whole game there.

## 3. Test inside Telegram
1. Install ngrok (ngrok.com, free account) and in a second terminal run:  ngrok http 3000
2. Copy the https link it shows into WEBAPP_URL in .env.
3. Stop the server (Ctrl + C) and run  npm start  again.
4. Open your bot in Telegram, send /start, tap "Play today".
(The ngrok link changes each time you restart ngrok – update .env when it does.)

## 4. Launch for real
Deploy the folder to Railway or Render (both read package.json automatically).
Add the same .env values in their dashboard, set WEBAPP_URL to the address they give you,
and set DEV_MODE=false. Note: data.json is a simple file database; on hosts with
temporary disks, move to a real database (Postgres) before you get lots of players.

## Adding prompts
Edit prompts.json. Each answer is a list: first the official name, then nicknames/spellings.
Put the MOST OBVIOUS answers first – early scoring uses that order until enough people have played.
Double-check every fact. Daily prompts come from this file, so aim for 200+ before launch.

## What's next (not built yet)
Server-side timer check, streaks, packs, leagues, Telegram Stars payments, daily reminder messages.
