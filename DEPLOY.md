# Put Golazo Daily online (Render), laptop can be off

What it costs: Render's Starter server, $7 a month, plus a 1 GB disk for the database, $0.25 a month.
Render needs a payment card for this. Turso (the live backup) has a free plan.
You need: a GitHub account, a Render account and a Turso account.

## 0. Before you start (security)
1. In Telegram, open @BotFather, send /revoke, pick your bot, and copy the NEW token. Keep it secret.
2. Do not run the bot on your laptop with this new token any more (it would break the online bot).
   For testing on your laptop, make a second bot with /newbot and use that token in your local .env.

## 1. Live backup (Turso)
The game keeps its database on the server's disk. Turso keeps a live copy: changes are copied within 10 seconds to 3 minutes,
and a new server with an empty disk fills itself from it.
1. Sign up at turso.tech (free plan).
2. Create a database in a region close to the server (Frankfurt, if you use Frankfurt on Render).
3. Copy two things: the database URL (starts with libsql://) and an auth token (create one in the database page).

## 2. Put the code on GitHub
1. Sign up at github.com and create a NEW repository, name it golazo-daily, set it to Private.
2. Click "uploading an existing file" (or Add file > Upload files) and drag in these files and folders:
   server.js, start.js, store.js, share.js, export-data.js, render.yaml, package.json, package-lock.json, prompts.json, players.json,
   careers.json, trivia.json, clubs.json, .gitignore, README.md, DEPLOY.md, .env.example, the "fonts" folder, and the whole "public" folder
   (index.html, terms.html, privacy.html, art.js, pen3d.js, stadium3d.js, and the "3d", "art", "stickers" and "vendor" folders inside it).
3. DO NOT upload: .env, node_modules, data.json, the "data" folder, or any backup-....json file. They hold secrets or players' data.
4. Click "Commit changes".

## 3. Host it (Render)
Quickest way, using the render.yaml file:
1. Sign up at render.com ("Sign in with GitHub") and add a payment card.
2. New > Blueprint > pick your golazo-daily repository. Render reads render.yaml: a Starter server in Frankfurt with a 1 GB disk.
3. It asks for the secret values. Fill in:
   BOT_TOKEN         the NEW token from step 0
   BOT_USERNAME      your bot username without @
   ADMIN_ID          your Telegram number (from @userinfobot). Unlocks the Admin screen and /remindnow
   TURSO_URL         from step 1
   TURSO_TOKEN       from step 1
   SUPPORT_CONTACT   your email or @username for /support and /paysupport
   FOOTBALL_DATA_KEY, HIGHLIGHTLY_API_KEY and ANTHROPIC_API_KEY: optional, see the sections further down. Leave empty if you don't use them.
4. Click Apply and wait until the service says Live. Copy its address (like https://golazo-daily.onrender.com).
   You don't need to set WEBAPP_URL: on Render the game knows its own address.
5. Open the service > Settings > Edge Caching and turn it on ("All file types" is safe: the game marks player data as never-cache).
   Render then serves the app and the 3D files from servers near each player. It's included in paid plans.
6. Open  your-address/health  in a browser. It should say: ok

By hand instead of the Blueprint: New > Web Service > your repository. Build Command  npm install , Start Command  npm start ,
Instance type Starter. Under Advanced: Health Check Path /health, and Add Disk with Mount Path /var/data, size 1 GB.
Environment: the values above, plus  DATA_DIR = /var/data ,  DEV_MODE = false ,  NODE_VERSION = 22 , REMIND_HOUR_UTC = 9 .

## 3b. Free plan first (for a test period)
Same as step 3 but done by hand, so nothing costs money yet:
New > Web Service > your repository. Region Frankfurt, Build Command  npm install , Start Command  npm start , Instance Type **Free**.
Environment: the secret values from step 3, plus  DEV_MODE = false ,  NODE_VERSION = 22 ,  REMIND_HOUR_UTC = 9 . No disk and no DATA_DIR
(the free plan has no disk: the server's files are wiped on every restart, and the game refills itself from Turso, so Turso is a must).
Under Advanced: Health Check Path /health.
The free server falls asleep after 15 minutes without visitors and takes about a minute to wake. To keep it awake, make a free job at
cron-job.org that opens  your-address/health  every 10 minutes. One server running all month fits in Render's 750 free hours.
To move to the paid plan later: Settings > Instance Type > Starter, then Disks > Add Disk (mount path /var/data, 1 GB) and add DATA_DIR = /var/data.

## 4. Bring your current players (only if you already have real players)
If players have used the game on your laptop, copy them over before step 3:
1. On your laptop, add TURSO_URL and TURSO_TOKEN (from step 1) to your .env.
2. Run  npm start  once. Wait until the terminal says "Copied ... rows to Turso", then stop it (Ctrl+C).
3. Deploy on Render (step 3). On its first start the server finds an empty disk and fills it from Turso.
If you had already put the old version online with Turso, nothing to do: the new version moves that data over by itself on first start.

## 5. Test
1. Open your bot in Telegram, send /start, tap Play.
2. Play a few prompts, open the Club tab, create a club.
3. In Render, use "Manual Deploy > Restart" and check your club is still there.
4. Open Admin in the game: at the bottom it shows the database (players, memory, backup "waiting" should go back to 0).

## Backups
- Render takes a snapshot of the disk every day and keeps each one for at least 7 days (service > Disks).
- Turso has a live copy. What was paid for, leagues and clans are there within 10 seconds (a minute when the server has its own disk); a player's own data when he
  stops for 40 seconds, or every 3 minutes while he plays. A new version or a normal restart saves everything first, so only a hard crash can lose these minutes.
- Rows in Turso are packed ("~1…"), so the backup uses little traffic. To go back to a version from before 26 Dec 2026, first set BACKUP_PLAIN=1 in Render,
  wait for "Copied ... rows to Turso" in the logs, then put the old version online.
- To get the whole database as one JSON file: open the service > Shell on Render and run  node export-data.js /var/data/backup.json ,
  or on your laptop run  node export-data.js  (it writes backup-YYYY-MM-DD.json). Keep such files private.

## Low traffic: Cloudflare sends the game's files
Render's free plan includes 5 GB of traffic a month, and without a bank card Render stops the game when it is used up. So Render sends a player only
a tiny page (2 KB) and his own data. The game itself (code, styles, texts, pictures, 3D) comes from Cloudflare, which is free and has no traffic limit.
Set it up once:
1. Cloudflare > Workers & Pages > your Worker > Settings > Builds > Connect: choose GitHub, this repository, branch main, deploy command  npx wrangler deploy , Save.
   (No Worker yet? Workers & Pages > Create > Import a repository.) From then on Cloudflare takes the folder public/ after every Sync by itself.
2. The name in wrangler.jsonc must be the Worker's name. Its address (like https://NAME.….workers.dev) is FILES_URL in Render > Environment.
3. Render > Logs must say "The game's files come from https://...". If it says "come from this server", the reason is next to it. /status shows it too.
If Cloudflare is down, blocked on a phone, or still has old files, players get everything from Render by themselves. Nothing to do.
After a Sync, Cloudflare has the new version some minutes before Render. The last version's code stays there too (`public/app/` and `public/app/b/` by turns,
`tools/build.js` does it), so players don't need Render's traffic in those minutes.

After a change in public/index.html, public/art.js, public/card.js or the players' lists, the files in public/app must be made again before you Sync:
  npm i --no-save terser esbuild acorn && node tools/build.js
If that is forgotten, the game still works: the server notices it and sends the whole index.html itself (about 250 KB for each player).
Never change a file inside public/vendor, public/3d or public/fonts: phones keep those for a year. Give the new version a new name.

## Portraits on the cards, and the packs
Every player of players.json has a portrait in public/faces (400 px) and public/faces/s (160 px), photographed from the game's own 3D players. Skin, hair and beard are
roughly like the real player's (the list REAL in public/art.js: add a new player's id to the code that fits him, then run node tools/build.js). The faces are invented on
purpose: a real player's likeness, photo or club logo needs permission. When you add players, start the game (DEV_MODE=true, npm start) and in a second window run
  npm i --no-save playwright sharp && npx playwright install chromium && node tools/faces/make.js      (only the missing ones are made; ONLY=id,id ALL=1 makes some again)
A portrait that is missing is replaced by the drawn face, so nothing breaks. tools/faces/cards.js makes the fronts of the cards, tools/faces/packs.js the packs in the shop.
The opening of a pack is public/pack3d.js. Phones without 3D, with "reduce motion", or that don't get the files in 4.5 seconds see the flat opening instead.

What one player costs (measured 25 Dec 2026, before → now): first opening 290 → 4 KB, opening it again and looking at all pages 20 → 2 KB,
after an update 247 → 2 KB, a minute in a friends' game 16 → 2 KB, one shared picture about 520 → 115 KB, one played session in the Turso backup 49 → 14 KB.
Where the answers get small: files.js (compressed, and "nothing changed" when the phone already has the same answer), wait.js (a friends' game asks once
and gets the answer when something happens), names.js (lists of names that the phone keeps), store.js (the backup is packed).

## How much it can take
Tested on 25 Dec 2026 in a box with exactly 512 MB of memory and one whole processor: 100,000 saved players, 20,000 results a day for three weeks,
2,000 playing at once and pictures being shared: 324 MB of memory, about 1,100 answers a second. (Render's free server has only 0.15 of a processor,
so there the processor is full long before the memory.) What stays in memory: recently active players, today's and yesterday's results, and of older days
only each player's points. Pictures are drawn by a small program of its own (draw.js), which takes
about 50 MB more, starts when somebody shares and stops after 2 quiet minutes. On a processor like the free server's one picture takes 0.4 seconds (before: 5).
- Admin shows the server's memory. If it stays above about 400 MB, switch the instance to Standard (2 GB) in Render.
- Turso's free plan allows 10 million row writes a month. Turso's dashboard shows your usage. If you get close,
  use a disk (render.yaml has one) or move to Turso's paid plan.
- Players can make up to 90 requests every 10 seconds (far more than playing needs); spammers get "Slow down".

## The bot tells you when something is wrong
watch.js sends the admin (ADMIN_ID) a Telegram message about: errors in the game, a restart after a crash, a failing Turso backup, Cloudflare files not working,
memory almost full, a server that is too busy, Telegram not reaching the bot, no football results for 3 hours, and 70/90/100% of the month's traffic.
Send /status to the bot to see how things are now: also how many KB one player takes, and apart from that what the server sends to its own backup. TRAFFIC_GB (default 5) is the traffic your Render plan includes. MEMORY_MB is only needed if /status shows the wrong memory.
Each player gets the daily message at the hour they usually play (see "Daily message" below), about 25 messages a second. A restart neither repeats nor loses one.

## If something breaks
- Render > Logs shows errors. "Startup stopped" means TURSO_URL or TURSO_TOKEN is wrong. The game refuses to start with empty data on purpose.
- "Backup to Turso failed (will retry)" in the logs: Turso can't be reached. The game keeps working and sends the backlog when it's back.
- Bot doesn't answer /start: check BOT_TOKEN and that the logs say "Bot webhook set".
- Game opens but says "Open this game from the Telegram bot": normal in a normal browser now that DEV_MODE is false. Use Telegram.
- Never run npm start on your laptop with the live token: it switches the bot back to your laptop.

## On your laptop
npm start works as before. The database is the file data/golazo.db (the old data.json is moved into it the first time
and then left alone as a backup). Node 22.13 or newer is best; with an older Node the game still runs.

## Launch checklist (do these before you tell people)
1. Fill in the yellow [brackets] in public/terms.html and public/privacy.html: your name, contact and the date.
   Those pages are a starting point, not legal advice. Have someone qualified look at them, especially because the game sells gems and uses real player names.
2. DEV_MODE is false on Render, and ADMIN_ID is your own Telegram number.
3. In @BotFather send /setcommands, pick your bot, and paste:
start - Play Golazo Daily
remind - Turn daily reminders on
stop - Turn daily reminders off
terms - Terms of use
privacy - Privacy policy
paysupport - Help with a payment
support - Help
deleteme - Delete my data
4. In @BotFather send /setinline, pick your bot, and type a short hint such as  Invite a friend . Telegram needs inline mode switched on before players can send their result pictures to chats.
5. In @BotFather, /mybots > your bot > Bot Settings > Menu Button: set it to your Render address so the game opens from the chat.
6. Buy the smallest gem pack yourself with Stars and check the gems arrive. Your Stars balance shows in @BotFather > your bot > Balance.
7. Send /remindnow to your bot to test the daily reminder (only works for ADMIN_ID).
8. Open the game, tap Admin at the bottom of the home screen: you should see the player count, payments and any reports.


## Optional: AI writes the daily content
Claude can write tomorrow's 7 daily prompts (plus 2 spare in case one fails the checks), 10 trivia questions and 3 Career path players every evening. This is off by default: the game has 711 trivia questions, 365 Career path players and 462 daily match questions of its own.
1. Go to platform.claude.com, create an account, add a small amount of credit (the API is pay-as-you-go and needs a payment card), and create an API key.
2. Add these variables (in .env on your laptop, or Environment on Render):
   ANTHROPIC_API_KEY   your key (keep it secret, never put it in GitHub)
   AI_DAILY            true = writes every evening. Leave it out, and AI writes only when you press the button in Admin or send /aitomorrow
   AI_MODEL            claude-sonnet-5-5 (more accurate, roughly $2 a month) or claude-haiku-5-5 (cheapest, well under $1 a month)
   AI_MODE             approve  (recommended: the bot sends you each set with Publish / Rewrite / Skip buttons)
   AI_HOUR_UTC         16  (21:00 in Tashkent, so you have time to check it before the new day starts at 05:00)
3. Restart. Send /aitomorrow to your bot to try it straight away (admin only), or open Admin in the game.
Notes:
- The code checks every item (enough answers, 4 different options, no repeats) before it reaches you. AI can still get a fact wrong, which is why approve mode is the default. Players can also use "Report a problem".
- If you don't approve a set, or it fails, the game simply uses the normal question pool for that day.
- Published content is saved in the database and also added to Trivia and Career path.

## Score predictor (real fixtures)

1. Register for a free key at https://www.football-data.org (it arrives by email).
2. Add it as FOOTBALL_DATA_KEY (in .env on your laptop, or Environment on Render) and restart.
3. The server checks fixtures and results every 15 minutes for the Champions League, Premier League, LaLiga, Serie A, Bundesliga and Ligue 1.
   Without a key the predictor simply shows "Coming soon".

## Football Grid data

clubs.json lists, for each well-known player, which of the 15 big clubs he played for.
If someone tells you an answer is wrong, fix that player's line in clubs.json and restart.

## Golazo Cup (weekly)

Players sign up their club during the week. The draw is Monday 17:00 Tashkent time; matches are every evening at 20:00
(Mon–Wed groups, Thu round of 16, Fri quarter-finals, Sat semi-finals, Sun final). Computer clubs fill empty places.
To move the kick-off hour, set CUP_HOUR_UTC (default 15 = 20:00 in Tashkent). The server must be running at kick-off;
if it was off, missed rounds are played as soon as it starts again.



## Penalty 3D

The 3D games (Penalty 3D, Free kick 3D, Goalkeeper 3D, penalty duels with friends and the 3D goal replays after a match) live in public/pen3d.js. Its two players are public/3d/shooter.glb and public/3d/keeper.glb (characters and animations from Adobe Mixamo, free to use in games). The 3D library is three.js, saved in public/vendor/three (MIT licence, see the LICENSE file there), so the game needs no outside website to load.
If a phone can't show 3D, the game offers the classic 2D penalty instead.
The 3D stadium (stands, crowd, roof, floodlights, LED boards) is drawn in code by public/stadium3d.js, with no image files. Penalty 3D uses the full stadium, and the Stadium screen uses it to show each player's own ground at its level (1-8). If a phone can't show 3D, the Stadium screen shows the flat drawing instead.
All stadium sounds (crowd, chants, whistle, kick, net, post) and the tap sounds are made in code too. They follow the Sound effects slider in Settings, and the tap buzz follows the Vibration switch.

## Golo sticker pack (one time)

The game has its own Telegram sticker pack with Golo, the mascot. Once your bot is running (on your computer or on Render), send `/stickers` to your bot from your admin account. The bot creates the pack on your Telegram account and replies with the link to add it. After that, players get a Golo sticker when they win a duel or the cup, and friends can send each other stickers from the game. If the pack already exists, `/stickers` only adds what's missing.
When the sticker pictures change (like the switch to the 3D Golo), send `/stickers` once more: it swaps the pictures in your existing pack, so everyone who added it gets the new ones.

## Result pictures (sharing)

The Share button shows a picture of the result at once: the phone draws it by itself. The player can send it to any chat with a "Play Golazo Daily" button
under it, post it to a Telegram story, or save it. What is sent is always drawn by the server, from the score it saved, so nobody can fake one.
- How a picture looks is in one file for both, public/card.js. After changing it, make a new build (see "Low traffic") and raise VERSION in share.js.
- The server draws with @napi-rs/canvas (Skia). If that can't run somewhere, resvg draws the same, about ten times slower. Both are in package.json
  (`npm install`, Render does this by itself). Without them the game still runs, and Share sends the old text message instead. The log says which one is used.
- fonts/ has one file for each font and weight, with all letters: Latin, Turkish, Polish and so on, and Russian.
- Sending to chats needs inline mode: @BotFather → /setinline (see the launch checklist). Without it, story and save still work,
  and the server prints a reminder in the terminal.
- Pictures are kept for 7 days in data/share and then deleted by themselves.
- The Share button's link is the player's invite link, so new players who join through a shared picture count as their invites.

## Golazo Fantasy (European nights)
The **Fantasy** tab (between Club and Leagues) is a fantasy game that follows the real Champions League: players pick
a squad of 15 real players (2 keepers, 5 defenders, 5 midfielders, 3 forwards), choose 11 starters and a bench of 4, and
score points from the real matches. Rules follow the usual Champions League fantasy rules: budget 100.0 (105.0 from the
knockouts), at most 3 players per club (more in later rounds), 2 free transfers per matchday (unlimited before the
knockout play-offs and the round of 16), −4 for each extra transfer, captain scores double (vice-captain if the captain
doesn't play), automatic subs from the bench, Wildcard and Limitless chips once each. Private leagues work with invite
links (`t.me/<bot>?start=fl_CODE`).

- **Data: Highlightly (free plan).** Add `HIGHLIGHTLY_API_KEY` (in .env on your laptop, and in Environment on Render).
  The free plan allows 100 requests a day; the game uses at most 90 (`HIGHLIGHTLY_DAILY`) and spaces them out.
  - First start: it reads every finished matchday of this season to collect the players and their form, one request per
    match. That takes about **2 days** of requests; until then the tab shows "Opening soon".
  - Match days: it checks the scores every 30 minutes while games are on, then reads each game's player data about
    2 hours after the last game (box score + goal events, 2 requests a game) and once more 6 hours later for corrections.
    If the player data isn't out yet, the round waits and tries again later instead of giving everyone 0.
  - Highlightly's terms don't allow betting or gambling use, and they don't endorse fantasy games with money prizes.
    A free game with no money prizes is fine to run; ask them by email before adding paid entry or cash prizes.
- **Other source:** football-data.org (`FOOTBALL_DATA_KEY`) also works, but its free plan has no squads or line-ups,
  so it's only used when there's no Highlightly key (the Deep Data option, about €29 a month, would be needed).
  `FANTASY_SOURCE` (`hl` or `fd`) chooses one when both keys are set.
- **Admin:** send `/fantasy` to the bot to see its status (data source, clubs, players, keepers, next deadline,
  requests used today, errors). `/fantasy sync` fetches now. `/fantasy reprice` recalculates prices (only before the
  first deadline).
- **Bot messages:** a reminder 3 hours before each deadline, and everyone's points and rank after each round.
- **Optional settings:** `FANTASY_BUDGET` (100), `HIGHLIGHTLY_DAILY` (90), `HIGHLIGHTLY_LEAGUE`
  (UEFA Champions League), `FANTASY_SEASON` (the year the season started, worked out by itself).
- New files: `fantasy.js` (the game) and `fantasy-fake.js` (a pretend season used only for testing on a laptop).

## Welcome message and reminders
- **/start the first time:** a welcome picture (`assets/welcome-en.jpg`, `-ru`, `-uz`) with what the game has and three
  buttons: Play, Fantasy, Tables. The language follows the player's Telegram language (Russian, Uzbek, otherwise
  English), and the app starts in that language too. Later /start messages are a short "welcome back".
- **Daily message:** at most one a day, at the hour the player usually plays. The bot learns it from the last 14 hours in which
  the player opened the game, on at least 3 different days. Until then it is 14:00 Tashkent (`REMIND_HOUR_UTC`, default 9).
  It only goes out between 9:00 and 22:00 on the player's own clock.
- When something can't wait (a Fantasy deadline, a match of the player's club, a big match to predict), it comes about
  2 hours before that instead, if this is earlier than usual.
- `/stats` shows how many messages went out in 7 days and how many players came within 3 hours.
- /stop turns all of these off for that player, /remind turns them back on. `/remindnow` (admin) sends today's
  reminders immediately for testing.

## Adverts in channels (`ads.js`)
- Send `/ad futbol_uz` to the bot (only `ADMIN_ID` can): you get a link for that channel only, and the finished advert in Uzbek,
  Russian and English (picture + text + button) with that link inside. Forward the one you need to the channel's admin.
- `/ad futbol_uz 150000` also keeps the price, so `/stats` can say what one new player cost. `/ad` alone lists your links,
  `/ad futbol_uz delete` removes one.
- `/stats` and the Admin screen show for every advert: how many new people pressed Start, opened the game, played, came back the next
  day and after a week, and how many Stars they paid.
- A new player is greeted in the language of the post he came from. The first question of his first game is the one in the picture.
- The texts are in `ads.js`, the pictures in `assets/ad-uz.jpg`, `-ru`, `-en`.
- **The bot's own page** (what people read before they press Start) is `ABOUT` in `server.js`. The bot sends it to Telegram by itself when it has changed.
- **New players** see one window and then an easy quiz of 7 questions (`FIRST_Q` in `server.js`). The 4 pages of the guide are in Settings > How to play.

## Golazo Premium (`premium.js`, `past.js`)
- 50 Stars every 30 days, a Telegram subscription. Telegram takes the Stars by itself and the bot gets a new payment each time; when no payment comes, Premium ends half a day after its last day.
- To change the price or the gifts: `STARS`, `GEMS`, `SAVERS`, `TRY_DAYS` at the top of `premium.js` (and the price in the shop's line, `pm_price` in `public/index.html`). People who already pay keep the old price until they stop.
- Every payment gives 100 gems and 2 streak savers. The 3 free days (once for each player) don't.
- Extra 3D games and extra duels give no coins, past daily games give nothing at all, so Premium can't be used to climb the tables.
- A free player can start 5 penalty duels a day with friends. When one of the two has Premium there is no limit.
- `/stats` shows how many have Premium. `/refund` works for it too: the Stars go back, Premium stops, and Telegram takes nothing more.
- Test it once yourself: buy it in the game, look at the message from the bot, then give the Stars back with `/refund`.

## Giving Stars back (`refund.js`)
- Send `/refund` to the bot (only `ADMIN_ID` can): the last 10 payments, each with a button. The bot asks once more, then the Stars go back,
  the gems of that payment are taken back (as many as the player still has) and he gets a message.
- It works for your own test purchase too: all the Stars come back to your account.

## My team (follow one club)
Players pick one club (Premier League, LaLiga, Serie A, Bundesliga, Ligue 1 or Champions League clubs) at the top of the
**Matches** tab, on any club's page ("Make this my club"), on their profile, or with `/myteam` in the bot. The **Change**
button next to the club changes it; the message switches stay as they were. **Alerts** on the club's page switches the
messages; everything is off until they do, and /stop silences it too:
- **Next match:** a line in the daily message on the day the club plays.
- **Line-ups and live board:** one message about 40 minutes before kick-off: a picture with both line-ups (`lineupcard.js`)
  and the button "Live board", which opens the game in the app. When there are no line-ups, a short text with the same
  button goes out at least 12 minutes before kick-off (earlier for clubs with thousands of fans, so everybody has it in time).
  These messages go before the daily ones. A restart in the middle goes on where it stopped; nobody gets it twice.
- **Full time:** the final score and the team's place in its table, in the next daily message.
Fixtures, scores and tables come from football-data.org (`FOOTBALL_DATA_KEY`). On its free plan scores are a few minutes
behind; a paid plan (about €12 a month) makes them live with no code changes. Each match is fetched once for all fans,
so more players don't use more requests. New file: `myteam.js`.

## Live games (`live.js`)
The **Matches** tab shows every game of yesterday, today and tomorrow in the Champions League and the top five
leagues, with a filter for each of them. Tapping a game opens its board: score, minute, goals, stats (possession,
shots, xG, corners, cards, passes ...), events and line-ups. The pages ask again every 40 seconds while they are open.
- The answers (`/live.json`, `/live/ID.json`) are the same for everybody and are kept ready in memory, so many people can watch at once.
- Scores come from football-data.org once a minute (a few minutes late on its free plan).
- Stats, scorers, cards and line-ups come from Highlightly, one request a game. The free plan has 100 requests a day for
  everything (Fantasy and line-up messages too), so they go to the games people are watching. On busy days a game gets new
  stats every 10 to 30 minutes. With a paid plan set `HIGHLIGHTLY_DAILY=7000` in Render: then every watched game is
  refreshed once a minute.
- `/health/live` shows what is being played, how many people watch each game and how many requests are left today.
- Settings (all optional): `HIGHLIGHTLY_DAILY` (default 90), `LIVE_MORE` (extra leagues, for example `ELC,DED,PPL`; none by default),
  `FOOTBALL_DATA_GAP` (milliseconds between two football-data requests, default 6500; 3000 with a paid plan).

## Tables (Champions League and the top 5 leagues)
**Tables** in the Matches tab (and the Tables button in Fantasy) opens league tables, with the top scorers and assists of
the same competition next to them:
- **Champions League** table (36 clubs, with the round of 16 / play-off / out places) and **Knockouts** (each tie with
  both legs, the aggregate score, extra time, penalties and who goes through). Both are worked out from the matches
  Golazo Fantasy already downloads from Highlightly, so they cost no extra requests. The knockout pairs appear as soon
  as Highlightly lists them after each draw.
- **Premier League, LaLiga, Serie A, Bundesliga, Ligue 1** from football-data.org, with the same `FOOTBALL_DATA_KEY`
  as the score predictor. Its free plan has no daily limit, so the five tables are refreshed every 30 minutes
  (5 requests). Without that key the league tables say "coming soon".
- New file: `tables.js`. Clubs are shown with shirts in their colours, not their badges (badges are trademarks).

## Games with friends: Last one standing and Football tic-tac-toe
Home > With friends. The host opens a room and sends the invite link; friends join from the bot.
- Last one standing (2-8 players): 20 seconds for each answer, 2 lives. The winner gets 40 coins + 10 for each player, the others 15.
- Football tic-tac-toe (2 players): 45 seconds for each move. Win 50 coins, draw 25, loss 10.
- Coins are paid for up to 5 games a day in each game.
- Questions are in lists.json (plus the complete lists from prompts.json). Only add a list when you have EVERY right answer: a missing one costs a player a life. The AI questions are not used here for that reason.
- Players for tic-tac-toe and Football Grid: clubs.json and gridplayers.json (every club a player has played for), plus the current squads of the 15 clubs, which the server reads from football-data.org every 3 days (needs FOOTBALL_DATA_KEY). Admin can refresh them at once with /squads.
- Rooms are kept in memory. If the server restarts or goes to sleep, open rooms close.

## Typed answers (daily match, Career path, Imposter, Last one standing)
answers.js checks them: typing mistakes, surnames only, "L. Messi", and Russian or Uzbek spellings all work. A word that is not any known country, club, player or coach gets "check the spelling" (twice a question in the daily match) instead of a miss.
- If a right answer is refused, add it to its question in prompts.json or lists.json. If a Russian or Uzbek spelling is refused, add it to CLUB_ALT or PLAYER_ALT in answers.js.
