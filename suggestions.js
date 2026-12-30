/* Sunday VR Poll — suggested games (shared data).
   The suggested games: multiplayer VR games plus the multiplayer
   Dreamport catalogue games (27 Dec 2026). Single-player Dreamport
   entries stay in this file for card details but are marked
   singlePlayer and filtered out of Suggested, search and the
   Manage picker (multiplayer only, Ben 27 Dec 2026). Rec Room
   stays out as it shut down in June 2026: tag (with player count), blurb, Steam review
   score/count, release date, max players, cross-play notes, store links.
   Single source of truth, loaded by games.html, index.html and
   next-week.html before games.js. The midweek data check and the Sunday
   refresh correct this file (never games.html) when a score, review
   count, release date, player count or cross-play note changes. */
        var SUGGESTIONS = [
          {
            name: "Dungeons of Eternity", emoji: "🏰",
            tag: "Co-op dungeon crawler · up to 4 players",
            blurb: "Procedurally generated dungeons, swords, bows and magic — the classic Sunday run, best with a full party of four.",
            pollKeys: ["dungeons of eternity"], pollExclude: [],
            steamScore: 90, steamReviews: 1012, released: "2025-09-11", maxPlayers: 4,
            links: [
              { label: "Steam", url: "https://store.steampowered.com/app/3189340/Dungeons_of_Eternity/" },
              { label: "Meta Quest", url: "https://www.meta.com/experiences/6341779295861881/" }
            ]
          },
          {
            name: "Demeo x Dungeons & Dragons: Battlemarked", emoji: "⚔️",
            tag: "Co-op tactical RPG · up to 4 players",
            blurb: "Tabletop tactics with a D&D flavour — move heroes round the board, plan the turn, roll the dice.",
            pollKeys: ["battlemarked"], pollExclude: [],
            steamScore: 82, steamReviews: 1426, released: "2025-11-20", maxPlayers: 4,
            links: [
              { label: "Steam", url: "https://store.steampowered.com/app/3124340/Demeo_x_Dungeons_Dragons_Battlemarked/" },
              { label: "Meta Quest", url: "https://www.meta.com/en-gb/experiences/demeo-x-dungeons-dragons-battlemarked/7239148276178939/" },
              { label: "PlayStation", url: "https://store.playstation.com/en-gb/concept/10014283" }
            ]
          },
          {
            name: "Walkabout Mini Golf", emoji: "⛳",
            tag: "Mini golf · up to 8 players",
            blurb: "Beautiful mini-golf courses with realistic physics — easy to pick up, and a full group of eight can play a round together.",
            pollKeys: ["walkabout"], pollExclude: [],
            steamScore: 97, steamReviews: 2784, released: "2021-07-15", maxPlayers: 8,
            links: [
              { label: "Steam", url: "https://store.steampowered.com/app/1408230/Walkabout_Mini_Golf_VR/" },
              { label: "Meta Quest", url: "https://www.meta.com/en-gb/experiences/walkabout-mini-golf/2462678267173943/" }
            ]
          },
          {
            name: "Among Us 3D", emoji: "🚀",
            tag: "Social deduction · 4–10 players",
            blurb: "The party game in VR — fix the ship while an Impostor picks off the crew. Formerly Among Us VR.",
            pollKeys: ["among us"], pollExclude: [],
            steamScore: 75, steamReviews: 1883, released: "2022-11-10", maxPlayers: 10,
            demoted: true,
            links: [
              { label: "Steam", url: "https://store.steampowered.com/app/1849900/Among_Us_3D_VR/" },
              { label: "Meta Quest", url: "https://www.meta.com/experiences/among-us-3d/4948428055244413/" }
            ]
          },
          {
            name: "Demeo", emoji: "🎲",
            tag: "Tabletop RPG · 1–4 players co-op",
            blurb: "Gather round the board, roll dice and fight monsters through five campaigns — the original tabletop dungeon crawler.",
            pollKeys: ["demeo"], pollExclude: ["battlemarked"],
            steamScore: 86, steamReviews: 1717, released: "2021-05-06", maxPlayers: 4,
            links: [
              { label: "Steam", url: "https://store.steampowered.com/app/1484280/Demeo/" },
              { label: "Meta Quest", url: "https://www.meta.com/experiences/demeo/3634830803298285/" }
            ]
          },
          {
            name: "After the Fall", emoji: "🧟",
            tag: "Co-op zombie shooter · up to 4 players",
            blurb: "Frozen post-apocalyptic LA, hordes of Snowbreed, and a full squad of four — intense co-op shooting.",
            pollKeys: ["after the fall"], pollExclude: [],
            steamScore: 76, steamReviews: 1558, released: "2021-12-09", maxPlayers: 4,
            links: [
              { label: "Steam", url: "https://store.steampowered.com/app/751630/After_the_Fall/" },
              { label: "Meta Quest", url: "https://www.meta.com/experiences/after-the-fall/2160364850746031/" }
            ]
          },
          {
            name: "Gorilla Tag", emoji: "🦍",
            tag: "Social tag · public lobbies & private rooms",
            blurb: "Arm-swinging tag with no controllers at all — pure physical chaos, free on Quest, and always full of players.",
            pollKeys: ["gorilla tag"], pollExclude: [],
            steamScore: 93, steamReviews: 49025, released: "2023-01-01", maxPlayers: 20,
            links: [
              { label: "Steam", url: "https://store.steampowered.com/app/1533390/Gorilla_Tag/" },
              { label: "Meta Quest", url: "https://www.meta.com/experiences/gorilla-tag/4979055762136823/" }
            ]
          },
          {
            name: "VRChat", emoji: "💬",
            tag: "Social worlds · massively multiplayer",
            blurb: "Thousands of player-made worlds, avatars and events — the big social hangout, free on both stores.",
            pollKeys: ["vrchat"], pollExclude: [],
            steamScore: 68, steamReviews: 183973, released: "2017-02-01",
            links: [
              { label: "Steam", url: "https://store.steampowered.com/app/438100/VRChat/" },
              { label: "Meta Quest", url: "https://www.meta.com/experiences/vrchat/1856672347794301/" }
            ]
          },
          {
            name: "Pavlov", emoji: "🪖",
            tag: "Tactical shooter · 5v5",
            blurb: "Counter-Strike-style VR shooting with realistic gun handling, community maps and mods. On Quest it's the trimmed-down Pavlov Shack — a separate game with its own lobbies, so Steam/PC and Quest players can't play together.",
            pollKeys: ["pavlov", "shack"], pollExclude: [],
            steamScore: 88, steamReviews: 30978, released: "2024-12-04", maxPlayers: 10,
            // Pavlov VR (Steam/PC) and Pavlov Shack (Quest) are
            // separate games that never match together — Quest has
            // separate lobbies, and Steam/PC plays with the Meta PC
            // app and PS VR2, not with Shack. So this entry must NOT
            // claim cross-platform play: the two store links are
            // different versions of the game, not one cross-play
            // title (Ben, 29 Nov 2026).
            separateVersions: true,
            links: [
              { label: "Steam", url: "https://store.steampowered.com/app/555160/Pavlov_VR/" },
              { label: "Meta Quest (Pavlov Shack)", url: "https://www.meta.com/experiences/2443267419018232/" }
            ]
          },
          {
            name: "Population: One", emoji: "🪂",
            tag: "Battle royale · squads of 3, War 12v12, Legions 6v6v6v6",
            blurb: "Climb anything, glide anywhere, build cover mid-fight — the VR battle royale, free on Quest. Steam stopped selling new copies in Dec 2025, so Quest is the way in now.",
            pollKeys: ["population"], pollExclude: [],
            metaScore: 4.3, metaReviews: 16639, released: "2020-10-22", maxPlayers: 24,
            links: [
              { label: "Meta Quest", url: "https://www.meta.com/experiences/population-one/2564158073609422/" }
            ]
          },
          {
            name: "Breachers", emoji: "💣",
            tag: "5v5 tactical shooter",
            blurb: "Rainbow Six-style breaching — rappel in, plant the bomb, defend it. Ranked, cross-platform, and very tense.",
            pollKeys: ["breachers"], pollExclude: [],
            steamScore: 83, steamReviews: 1391, released: "2023-04-13", maxPlayers: 10,
            links: [
              { label: "Steam", url: "https://store.steampowered.com/app/1922010/Breachers/" },
              { label: "Meta Quest", url: "https://www.meta.com/experiences/breachers/5740397619319389/" }
            ]
          },
          {
            name: "Eleven Table Tennis", emoji: "🏓",
            tag: "Table tennis · 1v1 online",
            blurb: "The most realistic table tennis sim in VR — spin, bounce and rallies that feel eerily real, with ranked online play.",
            pollKeys: ["eleven"], pollExclude: [],
            steamScore: 95, steamReviews: 2055, released: "2016-09-22", maxPlayers: 4,
            links: [
              { label: "Steam", url: "https://store.steampowered.com/app/488310/Eleven_Table_Tennis/" },
              { label: "Meta Quest", url: "https://www.meta.com/experiences/eleven-table-tennis/1995434190525828/" }
            ]
          },
          {
            name: "Keep Talking and Nobody Explodes", emoji: "⏱️",
            tag: "Party puzzle · 2+ players",
            blurb: "One player in the headset defuses a bomb, everyone else reads the manual and shouts instructions. Only one copy needed — the rest just need the free manual.",
            pollKeys: ["keep talking"], pollExclude: [],
            steamScore: 98, steamReviews: 8172, released: "2015-10-08",
            links: [
              { label: "Steam", url: "https://store.steampowered.com/app/341800/Keep_Talking_and_Nobody_Explodes/" },
              { label: "Meta Quest", url: "https://www.meta.com/experiences/2010043642376517/" }
            ]
          },
          {
            name: "Contractors", emoji: "🎯",
            tag: "Tactical shooter · up to 4-player co-op",
            blurb: "Fast-paced tactical multiplayer shooter with hardcore gun handling, custom loadouts, community mods and 4-player co-op missions — Call of Duty-style firefights in VR. Quest and Steam play together in the same lobbies.",
            pollKeys: ["contractors"], pollExclude: ["showdown"],
            steamScore: 82, steamReviews: 3020, released: "2018-12-14", maxPlayers: 4,
            links: [
              { label: "Steam", url: "https://store.steampowered.com/app/963930/Contractors/" },
              { label: "Meta Quest", url: "https://www.meta.com/experiences/contractors/2436897736439055/" }
            ]
          },
          {
            name: "Resonite", emoji: "🌌",
            tag: "Social worlds · massively multiplayer",
            blurb: "A social VR platform like VRChat — player-made worlds, avatars and creations, built and shared in-game. Free on Steam.",
            pollKeys: ["resonite"], pollExclude: [],
            steamScore: 79, steamReviews: 1708, released: "2023-10-06",
            // Steam / PC VR only (Ben, 29 Nov 2026): there is no
            // native Meta Quest store version, so no Meta link is
            // shown and none is invented — honestly Steam-only.
            // Steam app 2519830, categories Multi-player / Co-op /
            // Online Co-op / Cross-Platform Multiplayer / VR
            // Supported, verified via Steam's own appdetails.
            links: [
              { label: "Steam", url: "https://store.steampowered.com/app/2519830/Resonite/" }
            ]
          },
          {
            name: "Ancient Dungeon", emoji: "🗡️",
            tag: "Co-op dungeon crawler · up to 4 players",
            blurb: "The closest thing to a second Dungeons of Eternity — blocky roguelite dungeons, physics combat, and five years of free updates. Quest and Steam play together.",
            pollKeys: ["ancient dungeon"], pollExclude: [],
            steamScore: 95, steamReviews: 1666, released: "2021-11-03", maxPlayers: 4,
            links: [
              { label: "Steam", url: "https://store.steampowered.com/app/1125240/Ancient_Dungeon/" },
              { label: "Meta Quest", url: "https://www.meta.com/experiences/ancient-dungeon/5138511912885491/" }
            ]
          },
          {
            name: "IRONSTRIKE", emoji: "🔮",
            tag: "Co-op fantasy roguelike · up to 4 players",
            blurb: "Swords, bows and gesture spellcasting in 4-player co-op — Quest and Steam play together, and it's free on Quest.",
            pollKeys: ["ironstrike"], pollExclude: [],
            steamScore: 90, steamReviews: 44, released: "2024-10-11", maxPlayers: 4,
            links: [
              { label: "Steam", url: "https://store.steampowered.com/app/3233230/IRONSTRIKE/" },
              { label: "Meta Quest", url: "https://www.meta.com/experiences/ironstrike/6376559029122173/" }
            ]
          },
          {
            name: "Arizona Sunshine 2", emoji: "🌵",
            tag: "Co-op zombie shooter · 2-player campaign, 4-player Horde",
            blurb: "The classic VR zombie co-op with a proper campaign — but the campaign is 2-player only, so the full group plays Horde together (up to 4). Full cross-play: Quest, Steam and PS VR2.",
            pollKeys: ["arizona sunshine"], pollExclude: [],
            steamScore: 84, steamReviews: 1533, released: "2023-12-07", maxPlayers: 4,
            links: [
              { label: "Steam", url: "https://store.steampowered.com/app/1540210/Arizona_Sunshine_VR_2/" },
              { label: "Meta Quest", url: "https://www.meta.com/experiences/arizona-sunshine-2/5245041552210029/" }
            ]
          },
          {
            name: "Ghosts of Tabor", emoji: "💀",
            tag: "Extraction shooter · squads up to 3",
            blurb: "The Tarkov-style VR shooter — raid, loot and extract, with a co-op PvE mode too. Hardcore: you lose your gear when you die. Full cross-play: Quest, Steam, PS VR2 and Pico.",
            pollKeys: ["ghosts of tabor", "tabor"], pollExclude: [],
            steamScore: 70, steamReviews: 7593, released: "2023-03-20", maxPlayers: 3,
            links: [
              { label: "Steam", url: "https://store.steampowered.com/app/1957780/Ghosts_of_Tabor/" },
              { label: "Meta Quest", url: "https://www.meta.com/experiences/ghosts-of-tabor/7614022262006379/" }
            ]
          },
          {
            name: "Cook-Out: A Sandwich Tale", emoji: "🍳",
            tag: "Party cooking · up to 4 players",
            blurb: "Overcooked in VR — chaotic co-op cooking in a fairytale forest, 50+ levels, from the Demeo studio. Full cross-play: Quest, Steam, Meta PC app and Pico.",
            pollKeys: ["cook-out", "cook out"], pollExclude: [],
            steamScore: 89, steamReviews: 170, released: "2021-04-20", maxPlayers: 4,
            links: [
              { label: "Steam", url: "https://store.steampowered.com/app/1523720/CookOut/" },
              { label: "Meta Quest", url: "https://www.meta.com/experiences/quest/2004774962957063/" }
            ]
          },
          {
            name: "Racket Club", emoji: "🎾",
            tag: "Racket sports · up to 4 (doubles)",
            blurb: "Tennis, pickleball, padel and table tennis in one social club with spectating — the sporty equivalent of Walkabout Mini Golf, from the Demeo studio. Quest and Steam play together.",
            pollKeys: ["racket club"], pollExclude: [],
            steamScore: 67, steamReviews: 59, released: "2023-12-14", maxPlayers: 4,
            links: [
              { label: "Steam", url: "https://store.steampowered.com/app/2407910/Racket_Club/" },
              { label: "Meta Quest", url: "https://www.meta.com/experiences/racket-club/6022041731249559/" }
            ]
          },
          {
            name: "ForeVR Bowl", emoji: "🎳",
            tag: "Bowling · up to 4 in a private room",
            blurb: "Dead-simple group bowling on 8 themed lanes — private friend rooms take up to 4. Quest and Steam play together.",
            pollKeys: ["forevr", "fore vr"], pollExclude: [],
            steamScore: 71, steamReviews: 14, released: "2023-05-24", maxPlayers: 4,
            links: [
              { label: "Steam", url: "https://store.steampowered.com/app/2341530/ForeVR_Bowl_VR/" },
              { label: "Meta Quest", url: "https://www.meta.com/experiences/quest/3420508614708029" }
            ]
          },
          {
            name: "Zero Caliber 2", emoji: "🔫",
            tag: "Military FPS · 4-player co-op campaign",
            blurb: "A proper 4-player co-op campaign (8+ hours) and PvP up to 10 — but the Steam Remastered edition and the Quest version are separate games, so the whole group needs to buy on the same store.",
            pollKeys: ["zero caliber"], pollExclude: [],
            steamScore: 78, steamReviews: 480, released: "2025-10-30", maxPlayers: 4,
            // No cross-play between Steam and Quest — the developer
            // confirmed it isn't feasible (Ben, 29 Nov 2026). Like
            // Pavlov, this must NOT claim cross-platform.
            crossNote: "Separate versions — no cross-play between Steam and Quest (the developer says it isn't feasible).",
            links: [
              { label: "Steam", url: "https://store.steampowered.com/app/2719740/Zero_Caliber_2_Remastered/" },
              { label: "Meta Quest", url: "https://www.meta.com/en-gb/experiences/zero-caliber-2/6072194326150034/" }
            ]
          },
          {
            name: "Elven Assassin", emoji: "🏹",
            tag: "Co-op tower-defence archery · up to 4 players",
            blurb: "Cheap, simple and physical — defend the elven town with a bow while orcs hurl axes at your head. Great for a mixed-skill group.",
            pollKeys: ["elven assassin"], pollExclude: [],
            steamScore: 83, steamReviews: 634, released: "2022-09-14", maxPlayers: 4,
            crossNote: "Cross-play unconfirmed — Quest and Steam both have 4-player co-op, but it's not confirmed they play together.",
            links: [
              { label: "Steam", url: "https://store.steampowered.com/app/503770/Elven_Assassin/" },
              { label: "Meta Quest", url: "https://www.meta.com/experiences/quest/2325731427501921/" }
            ]
          },
          {
            name: "Green Hell VR", emoji: "🌿",
            tag: "Survival co-op · up to 4 players",
            blurb: "The deepest survival game in VR — crafting, base-building and a 10–15 hour jungle story, a totally different genre for the list.",
            pollKeys: ["green hell"], pollExclude: [],
            steamScore: 58, steamReviews: 1172, released: "2022-06-09", maxPlayers: 4,
            crossNote: "4-player co-op is now live on Steam too (new Extended Edition — pick it at launch; the original Legacy edition stays single-player). Cross-play with Quest still unconfirmed.",
            links: [
              { label: "Steam", url: "https://store.steampowered.com/app/1782330/Green_Hell_VR/" },
              { label: "Meta Quest", url: "https://www.meta.com/experiences/green-hell-vr/3815577785147028/" }
            ]
          },
          {
            name: "Puzzling Places", emoji: "🧩",
            tag: "Cosy 3D jigsaws · 2-player co-op only",
            blurb: "The chill wind-down option — build photoreal dioramas together in VR or mixed reality. Only 2 players per session, so it's a pairs game, never the whole group at once.",
            pollKeys: ["puzzling places"], pollExclude: [],
            steamScore: 95, steamReviews: 248, released: "2026-04-09", maxPlayers: 2,
            crossNote: "Steam cross-play probable, not certain — Quest, Pico and PS VR2 confirmed.",
            links: [
              { label: "Steam", url: "https://store.steampowered.com/app/3530820/Puzzling_Places_3D_Jigsaw_Sim/" },
              { label: "Meta Quest", url: "https://www.meta.com/experiences/puzzling-places/3931148300302917/" }
            ]
          },
          {
            name: "Beat Saber", emoji: "🎵",
            tag: "Rhythm · up to 5 players, parallel play",
            blurb: "Parallel play, not co-op — everyone plays the same song side by side and compares scores, not together in a shared world. Great for a scoreboard showdown; don't expect a co-op session.",
            pollKeys: ["beat saber"], pollExclude: [],
            steamScore: 95, steamReviews: 53212, released: "2019-05-21", maxPlayers: 5,
            links: [
              { label: "Steam", url: "https://store.steampowered.com/app/620980/Beat_Saber/" },
              { label: "Meta Quest", url: "https://www.meta.com/experiences/beat-saber/2448060205267927/" }
            ]
          },
          {
            name: "Into the Radius 2", emoji: "☢️",
            tag: "Survival shooter · co-op up to 4 on Steam, 2 on Quest",
            blurb: "Survive the Pechorsk anomaly — scavenge, clean and assemble your weapons, and explore with a friend. Each platform has its own lobbies, so the group needs to be on the same store.",
            pollKeys: ["into the radius"], pollExclude: [],
            steamScore: 79, steamReviews: 4194, released: "2026-04-23", maxPlayers: 2,
            crossNote: "No cross-play — Steam, Meta Quest and PS VR2 each have their own lobbies (Steam co-op up to 4 players, Quest 2 players).",
            links: [
              { label: "Steam", url: "https://store.steampowered.com/app/2307350/Into_the_Radius_2/" },
              { label: "Meta Quest", url: "https://www.meta.com/experiences/into-the-radius-2/6605328856182465/" }
            ]
          },
          {
            name: "PAYDAY: Aces High", emoji: "💰",
            tag: "Co-op heist shooter · up to 4 players",
            blurb: "Plan the job, case the joint, grab the loot — the PAYDAY heist formula built for VR, with bots filling any empty crew slots. Full cross-play: Quest and Steam.",
            pollKeys: ["payday", "aces high"], pollExclude: [],
            steamScore: 63, steamReviews: 241, released: "2026-11-05", maxPlayers: 4,
            links: [
              { label: "Steam", url: "https://store.steampowered.com/app/3456660/PAYDAY_Aces_High/" },
              { label: "Meta Quest", url: "https://www.meta.com/experiences/payday-aces-high/9059428207447106/" }
            ]
          },
          {
            name: "Legendary Tales", emoji: "🐉",
            tag: "Co-op fantasy RPG · up to 4 players",
            blurb: "Physics-based dark-fantasy dungeon crawling — swords, magic, loot and crafting, Diablo-style. Quest players are in their own pool for now.",
            pollKeys: ["legendary tales"], pollExclude: [],
            steamScore: 75, steamReviews: 2134, released: "2024-02-08", maxPlayers: 4,
            crossNote: "Cross-play is split for now — Steam and PS VR2 play together, Quest players are in a separate pool; the unified build is targeted before the end of 2026.",
            links: [
              { label: "Steam", url: "https://store.steampowered.com/app/1465070/Legendary_Tales/" },
              { label: "Meta Quest", url: "https://www.meta.com/experiences/7355622301195522/" }
            ]
          },
          {
            name: "Age of Mythology", emoji: "🏛️",
            tag: "🌌 Dreamport · RTS, multiplayer",
            blurb: "Mythology RTS (Retold) played inside Somnium Space via Dreamport, with the group around you. Community Dreamport, you need your own copy.",
            pollKeys: ["age of mythology"], pollExclude: [],
            steamScore: 90, steamReviews: 10707, released: "2024-09-04",
            links: [
              { label: "Steam", url: "https://store.steampowered.com/app/1934680/" },
            ]
          },
          {
            name: "Assetto Corsa", emoji: "🏎️",
            tag: "🌌 Dreamport · racing, multiplayer",
            blurb: "Sim racing inside Somnium Space via Dreamport. Community Dreamport, you need your own copy.",
            pollKeys: ["assetto corsa"], pollExclude: [],
            steamScore: 93, steamReviews: 61816, released: "2014-12-19",
            links: [
              { label: "Steam", url: "https://store.steampowered.com/app/244210/" },
            ]
          },
          {
            name: "Black Ops 2", emoji: "🎖️",
            tag: "🌌 Dreamport · FPS, multiplayer",
            blurb: "Call of Duty: Black Ops II inside Somnium Space via Dreamport. Community Dreamport, you need your own copy.",
            pollKeys: ["black ops 2", "black ops ii"], pollExclude: [],
            steamScore: 84, steamReviews: 12810, released: "2012-11-12",
            links: [
              { label: "Steam", url: "https://store.steampowered.com/app/202970/" },
            ]
          },
          {
            name: "Fallout 2", emoji: "☢️", singlePlayer: true,
            tag: "🌌 Dreamport · single-player RPG, group play in Somnium",
            blurb: "The classic post-nuclear RPG inside Somnium Space via Dreamport, taking turns or watching together. Community Dreamport, you need your own copy.",
            pollKeys: ["fallout 2"], pollExclude: [],
            steamScore: 93, steamReviews: 9174, released: "2009-08-19",
            links: [
              { label: "Steam", url: "https://store.steampowered.com/app/38410/" },
            ]
          },
          {
            name: "GTA Vice City", emoji: "🌴", singlePlayer: true,
            tag: "🌌 Dreamport · single-player, group play in Somnium",
            blurb: "Grand Theft Auto: Vice City inside Somnium Space via Dreamport, taking turns or watching together. Community Dreamport, you need your own copy.",
            pollKeys: ["vice city"], pollExclude: [],
            steamScore: 89, steamReviews: 8437, released: "2008-01-04",
            links: [
              { label: "Steam", url: "https://store.steampowered.com/app/12110/" },
            ]
          },
          {
            name: "Halo", emoji: "👽",
            tag: "🌌 Dreamport · FPS, multiplayer",
            blurb: "Halo: The Master Chief Collection inside Somnium Space via Dreamport. Community Dreamport, you need your own copy.",
            pollKeys: ["halo"], pollExclude: [],
            steamScore: 91, steamReviews: 166116, released: "2019-12-03",
            links: [
              { label: "Steam", url: "https://store.steampowered.com/app/976730/" },
            ]
          },
          {
            name: "Metroid Prime", emoji: "🪐", singlePlayer: true,
            tag: "🌌 Dreamport · single-player, group play in Somnium",
            blurb: "Metroid Prime inside Somnium Space via Dreamport, taking turns or watching together. Community Dreamport, you need your own copy.",
            pollKeys: ["metroid prime"], pollExclude: [],
            links: [
            ]
          },
          {
            name: "Phasmophobia", emoji: "👻",
            tag: "🌌 Dreamport · co-op horror · up to 4 players",
            blurb: "Ghost-hunting co-op for up to 4, also playable inside Somnium Space via Dreamport. Community Dreamport, you need your own copy.",
            pollKeys: ["phasmophobia"], pollExclude: [],
            steamScore: 94, steamReviews: 362221, released: "2020-09-18", maxPlayers: 4,
            links: [
              { label: "Steam", url: "https://store.steampowered.com/app/739630/" },
            ]
          },
          {
            name: "Quake 3", emoji: "🚀",
            tag: "🌌 Dreamport · arena FPS · up to 16 players",
            blurb: "Quake III Arena inside Somnium Space via Dreamport. Community Dreamport, you need your own copy.",
            pollKeys: ["quake 3", "quake iii"], pollExclude: [],
            steamScore: 95, steamReviews: 2111, released: "2007-08-03", maxPlayers: 16,
            links: [
              { label: "Steam", url: "https://store.steampowered.com/app/2200/" },
            ]
          },
          {
            name: "Skyrim", emoji: "🐉", singlePlayer: true,
            tag: "🌌 Dreamport · single-player RPG, group play in Somnium",
            blurb: "The Elder Scrolls V: Skyrim Special Edition inside Somnium Space via Dreamport, taking turns or watching together. Community Dreamport, you need your own copy.",
            pollKeys: ["skyrim"], pollExclude: [],
            steamScore: 94, steamReviews: 134833, released: "2016-10-27",
            links: [
              { label: "Steam", url: "https://store.steampowered.com/app/489830/" },
            ]
          },
          {
            name: "World of Warcraft", emoji: "⚔️",
            tag: "🌌 Dreamport · MMO",
            blurb: "World of Warcraft inside Somnium Space via Dreamport, with the group around you. Community Dreamport, you need your own copy.",
            pollKeys: ["world of warcraft", "warcraft"], pollExclude: [],
            links: [
              { label: "World of Warcraft", url: "https://worldofwarcraft.blizzard.com/" },
            ]
          },
          {
            name: "Minecraft: Java Edition", emoji: "⛏️",
            tag: "🌌 Dreamport · sandbox, multiplayer",
            blurb: "Minecraft Java Edition inside Somnium Space via Dreamport. Community Dreamport, you need your own copy.",
            pollKeys: ["minecraft"], pollExclude: [],
            links: [
              { label: "Minecraft", url: "https://www.minecraft.net/en-us/store/minecraft-java-bedrock-edition-pc" },
            ]
          },
          {
            name: "Half-Life: Alyx", emoji: "🧤", singlePlayer: true,
            tag: "🌌 Dreamport · single-player VR, group play in Somnium",
            blurb: "The flagship VR Half-Life, also playable inside Somnium Space via Dreamport while the group watches. Community Dreamport, you need your own copy.",
            pollKeys: ["alyx"], pollExclude: ["half-life 2"],
            steamScore: 98, steamReviews: 62216, released: "2020-03-23", maxPlayers: 1,
            links: [
              { label: "Steam", url: "https://store.steampowered.com/app/546560/" },
            ]
          },
          {
            name: "Killing Floor 2", emoji: "🧟",
            tag: "🌌 Dreamport · co-op shooter · up to 6 players",
            blurb: "Wave-based co-op zombie shooting for up to 6, also playable inside Somnium Space via Dreamport. Community Dreamport, you need your own copy.",
            pollKeys: ["killing floor"], pollExclude: [],
            steamScore: 88, steamReviews: 42372, released: "2016-11-18", maxPlayers: 6,
            links: [
              { label: "Steam", url: "https://store.steampowered.com/app/232090/" },
            ]
          },
          {
            name: "Roboquest VR", emoji: "🤖",
            tag: "🌌 Dreamport · Flat2VR licensed · 2-player co-op, cross-platform Quest/SteamVR/PS VR2",
            blurb: "Fast roguelite FPS in VR, a licensed Flat2VR Dreamport inside Somnium Space. Full cross-platform 2-player co-op across Quest, SteamVR and PS VR2.",
            pollKeys: ["roboquest"], pollExclude: [],
            steamScore: 87, steamReviews: 424, released: "2025-11-20", maxPlayers: 2,
            links: [
              { label: "Steam", url: "https://store.steampowered.com/app/3151760/" },
              { label: "Meta Quest", url: "https://www.meta.com/en-gb/experiences/roboquest-vr/9269393463181825/" },
            ]
          },
          {
            name: "I Am Your Beast VR", emoji: "🌲", singlePlayer: true,
            tag: "🌌 Dreamport · Flat2VR licensed, single-player",
            blurb: "Stylish revenge FPS in VR, a licensed Flat2VR Dreamport inside Somnium Space.",
            pollKeys: ["i am your beast"], pollExclude: [],
            steamScore: 96, steamReviews: 50, released: "2026-09-17", maxPlayers: 1,
            links: [
              { label: "Steam", url: "https://store.steampowered.com/app/3844740/" },
            ]
          },
          {
            name: "FlatOut 4 VR", emoji: "💥",
            tag: "🌌 Dreamport · Flat2VR licensed, racing · up to 8 players",
            blurb: "Destruction racing in VR (FlatOut 4: Total Insanity VR), a licensed Flat2VR Dreamport inside Somnium Space.",
            pollKeys: ["flatout"], pollExclude: [],
            steamScore: 85, steamReviews: 474, released: "2026-10-23", maxPlayers: 8,
            links: [
              { label: "Steam", url: "https://store.steampowered.com/app/3844750/" },
            ]
          },
          {
            name: "WRATH: Aeon of Ruin VR", emoji: "💀", singlePlayer: true,
            tag: "🌌 Dreamport · Flat2VR licensed, single-player",
            blurb: "Dark fantasy boomer shooter in VR, a licensed Flat2VR Dreamport inside Somnium Space.",
            pollKeys: ["wrath"], pollExclude: [],
            steamScore: 92, steamReviews: 92, released: "2026-04-09", maxPlayers: 1,
            links: [
              { label: "Steam", url: "https://store.steampowered.com/app/3430260/" },
            ]
          },
          {
            name: "VRacer Hoverbike", emoji: "🏍️",
            tag: "🌌 Dreamport · Flat2VR licensed, racing · up to 6 players, cross-platform with Quest",
            blurb: "Hoverbike racing in VR, a licensed Flat2VR Dreamport inside Somnium Space.",
            pollKeys: ["vracer", "hoverbike"], pollExclude: [],
            steamScore: 89, steamReviews: 315, released: "2025-06-30", maxPlayers: 6,
            links: [
              { label: "Steam", url: "https://store.steampowered.com/app/668430/" },
            ]
          },
          {
            name: "Trombone Champ", emoji: "🎺", singlePlayer: true,
            tag: "🌌 Dreamport · Flat2VR licensed, rhythm",
            blurb: "Chaotic trombone rhythm game, a licensed Flat2VR Dreamport inside Somnium Space. Great for taking turns.",
            pollKeys: ["trombone"], pollExclude: [],
            steamScore: 98, steamReviews: 7229, released: "2022-09-15",
            links: [
              { label: "Steam", url: "https://store.steampowered.com/app/1059990/" },
            ]
          },
          {
            name: "Black Ops III Zombies", emoji: "🧟",
            tag: "🌌 Dreamport · co-op zombies · up to 4 players",
            blurb: "Call of Duty: Black Ops III Zombies co-op for up to 4, inside Somnium Space via Dreamport. Community Dreamport, you need your own copy.",
            pollKeys: ["black ops iii", "black ops 3"], pollExclude: [],
            steamScore: 90, steamReviews: 121904, released: "2015-11-06", maxPlayers: 4,
            links: [
              { label: "Steam", url: "https://store.steampowered.com/app/311210/" },
            ]
          },
          {
            name: "Half-Life 2", emoji: "λ", singlePlayer: true,
            tag: "🌌 Dreamport · single-player, group play in Somnium",
            blurb: "The classic FPS inside Somnium Space via Dreamport, taking turns or watching together. Community Dreamport, you need your own copy.",
            pollKeys: ["half-life 2", "half life 2"], pollExclude: ["alyx"],
            steamScore: 97, steamReviews: 92879, released: "2004-11-16", maxPlayers: 1,
            links: [
              { label: "Steam", url: "https://store.steampowered.com/app/220/" },
            ]
          },
          {
            name: "Euro Truck Simulator 2", emoji: "🚚",
            tag: "🌌 Dreamport · trucking, convoy multiplayer",
            blurb: "Relaxed trucking and convoys inside Somnium Space via Dreamport. Community Dreamport, you need your own copy.",
            pollKeys: ["euro truck"], pollExclude: [],
            steamScore: 97, steamReviews: 149436, released: "2012-10-18",
            links: [
              { label: "Steam", url: "https://store.steampowered.com/app/227300/" },
            ]
          },
          {
            name: "Jump Space", emoji: "🛸",
            tag: "🌌 Dreamport · co-op · up to 4 players",
            blurb: "Co-op space adventure for up to 4, also playable inside Somnium Space via Dreamport. Community Dreamport, you need your own copy.",
            pollKeys: ["jump space"], pollExclude: [],
            steamScore: 87, steamReviews: 8688, released: "2025-09-19", maxPlayers: 4,
            links: [
              { label: "Steam", url: "https://store.steampowered.com/app/1757300/" },
            ]
          }
        ];
