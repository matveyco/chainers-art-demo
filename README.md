# chainers.art

Playable demos from the Chainers team, live at **[chainers.art](https://chainers.art)**.

| Demo | URL | What it shows |
|---|---|---|
| Chainers City | [/demos/city/](https://chainers.art/demos/city/) | A city-builder prototype: an empty clearing with one City Center, every building placed by hand, a story of 60 tasks that opens one thing at a time, a builder's queue, residents who need food, health and a good home, a Dining Hall and a Hospital, recruited troops (infantry, archers, cavalry), six heroes with levels, stars and skills, twenty kinds of mobs in waves at the gate, watchtowers, a trading post, a world map with expeditions decided by combat power, Conquest and an Arena for the heroes, and a reward pool (other players and payouts are simulated in the browser). Phone-first UI. Built with PlayCanvas. |
| Chainers Homestead | [/demos/homestead/](https://chainers.art/demos/homestead/) | A home-building game: clear a forest clearing, farm, give Chainers orders, house Wanderers, send parties on foot to the frontier, automate the work with supply lines, pack crates for a reward pool and trade on an exchange (accounts, pool and exchange are simulated in the browser). Four seasons, phone-first UI. Built with PlayCanvas. |
| Chainers Brawl | [/demos/brawl/](https://chainers.art/demos/brawl/) | Top-down brawler against bots: Gem Grab (3 vs 3) and Solo Showdown (six players, power boxes, closing gas). Four Chainers with their own outfits, weapons and supers, bushes to hide in, breakable walls, toon / PBR / pixel-art graphics, twin-stick touch controls. Built with PlayCanvas. |
| Gaptooth Test Range | [/demos/gaptooth/](https://chainers.art/demos/gaptooth/) | An articulated voxel character with 26 animations and four weapons with moving parts. Third-person shooting range with toon VFX, 60-second score attack, animation studio, reference match; physically based and comic render styles; performance overlay. Built with PlayCanvas. |
| Chainers Expedition | [/demos/expedition/](https://chainers.art/demos/expedition/) | A first-person roguelite prototype and the ground-level side of City's expeditions: a world map of beast camps, City's heroes and troops, missions in three lands generated from a seed, 16 beasts with announced attacks and weak spots, seven guns with upgrades and tunings, perks picked on every level, a squad of AI Chainers, a beacon to hold at the end. Mouse and keyboard only. Built with PlayCanvas. |

## Layout

```
site/                     static root, served as is
  index.html              demos hub (add a tile per demo)
  assets/                 favicon, shared fonts (OFL)
  vendor/playcanvas/      engine build shared by all demos (MIT)
  demos/<slug>/           one folder per demo
src/<slug>/               demo sources (ES modules, styles, page template): gaptooth, brawl, homestead, expedition
                          (city has no sources here: it is built in its own project, straight into site/demos/city/)
tools/build.mjs           bundles src/<slug> into site/demos/<slug> (all demos, or the slugs given)
nginx/                    config for the site container
compose.yml               the site container (nginx, localhost:4190)
deploy/                   server side: host nginx vhost, update and certificate scripts, systemd units
```

## Run locally

```bash
docker compose up -d          # http://localhost:4190
```

Any static server also works (`npx serve site`), without the production headers.

## Gaptooth: what is in the build

- **Character**: 3.6k triangles, one draw call. Every convex edge is chamfered (1.2 cm) with authored normals, so edges catch the light like a moulded figure. Limbs are rigid segments that pivot over rounded joint cores at the elbows, wrists and knees; the body column bends over smooth weight zones with an edge loop every 2 cm. Metal/roughness map for vinyl skin, cotton, leather and rubber.
- **Lighting**: image-based lighting from a procedural sky and a studio light tent, built on the GPU at start-up (no HDR downloads). PCF 5×5 sun shadows in three texel-snapped cascades; the recoil FOV kick is applied through the projection matrix, so the cascades never resize and the shadows stay still.
- **Styles**: `PBR` (MSAA, SSAO, bloom, neutral tone mapping, grading) and `Comic` (cel-banded light, crisp terminators, flat ambient, rim light, ink lines found in the compose pass from the depth prepass). Toggle in the top bar or with `V`.
- **Effects**: every sprite effect (muzzle flashes, tracers, sparks, dust, smoke, fireballs, flames, shock rings) is one instanced, depth-sorted draw with premultiplied blending, so a particle can be anything from pure glow to a solid toon puff. Sprites dissolve along an erosion field; fireballs cool through a temperature ramp from white-hot to soot; soft edges come from the depth prepass; tracers keep a readable on-screen width. Smoke and fire lower the scene alpha so the comic ink lines stay behind them. Debris (brass, shells, splinters, paper flakes, chunks) is GPU-instanced, one draw per material.
- **Range**: pixel-art textures painted with an image model and cleaned to fixed palettes (nearest filtering, sRGB mip-maps); chamfered props merged per material, lathed oil drums, paper targets on hinged stands that keep their bullet holes until fresh paper goes up.
- **Run and gun**: the weapon layer is masked to the spine, so arms and aim stay on the gun while the legs walk or sprint.
- **Performance overlay**: the counter in the top bar (or `` ` ``) opens fps, a frame-time graph, draw calls, triangles drawn this frame, shadow and post settings.
- **Assets**: GLBs with 8-bit normals and weights and 16-bit UVs (`KHR_mesh_quantization`), int16 animation rotations; range textures as small palette PNGs, the effect atlas and its erosion field as WebP.

## Chainers Brawl: what is in the build

- **Gem Grab**, 3 vs 3. A gem pops out of the mine every 7 s; a team holding 10 or more (and more than the other team) for 15 s wins, knocked-out brawlers drop every gem they carry, and when the 2:30 clock runs out the team with more gems wins.
- **Solo Showdown**, six players, no teams and no respawns. Power boxes (1500 health) drop a power cube each, and every cube held adds 10% health and damage; a knocked-out brawler spills their cubes. From 0:22 poison gas closes in from the edges over 85 s (700 damage a second, doubling toward the end) down to a small square in the middle. Last one standing wins; the results list everyone's place.
- **In both**: health regenerates after 3 s out of combat, ammo reloads one bar at a time, hits charge the super.
- **Brawlers**: the Gaptooth figure with four outfits painted into the same texture layout (the atlas is repainted in 3D space, so every face stays consistent) and voxel hats on the head bone. Gaptooth (SMG bursts; super: a long burst that smashes walls), Brick (shotgun spread; super: a knock-back blast that flattens cover), Rosa (splash rockets; super: a barrage on any spot in range), Pip (fast double shots; super: heals the squad, refills ammo and hastes everyone).
- **Bots**: A* paths on the tile grid, team-shared vision (bushes hide brawlers unless an enemy is within 2.6 m or they just fired), modes for fighting at their weapon's preferred range, collecting gems, holding the mine, protecting a lead and retreating to heal; they lead their shots, sidestep incoming bullets and pick their moments for supers. In Showdown they shoot open power boxes and pick up cubes, leave loot to whoever is closer and fight only when shot at for the first half minute, then hold bushes on their own side and move in ahead of the gas. Easy, normal and hard differ in reaction time, aim error, leading and dodging.
- **Arenas**: Gem Grab 17 × 29 tiles, Showdown 29 × 29, both mirrored both ways. The floor is baked into one pixel-art texture at start-up (grass and packed sand mixed by a noise mask, a light checker, contact shade at wall feet, wet sand round the ponds); walls and bushes are chamfered voxel blocks merged per material. Bushes sway, part around brawlers walking through them and turn see-through (dithered) round the player; the see-through circle lowers the scene alpha so the ink pass leaves it clean. The gas is a ground overlay shader with a bright rim, a translucent curtain along the edges and clouds rolling off the boundary. Water is a small toon shader with foam along the banks.
- **Graphics**: `Toon` (cel light, crisp shadows, ink lines), `PBR` (SSAO, bloom, soft grade) and `Pixel` (the toon look rendered at about a quarter of the resolution and scaled up with hard pixels). Switch in the top bar or with `V`.
- **Controls**: WASD and the mouse (click to shoot, hold right click or Space and release for the super, Q for a quick shot at the nearest enemy); on touch, a floating move stick and attack and super sticks that aim while dragged and fire on release (a tap fires at the nearest enemy).

## Chainers Homestead: what is in the build

- **The game**: a fenced clearing you build up (14 kinds of building, 13 kinds of decor, land to expand), Chainers with five stats and traits that you give orders to, Wanderers who visit and stay if fed, a farm, workshops, and supply lines that automate feeding, planting, harvesting and crafting, also while you are away.
- **Frontier**: one large map beyond your gate with four zones and places that come and go. Parties walk the trails; you pick the team, an approach and transport, follow them on the map, and open a chest with a lucky draw when they return.
- **Economy**: crates uploaded to a reward pool that pays every 30 minutes, and an exchange with moving prices. In this demo both are simulated locally, there are no accounts or wallets, and progress is saved in the browser only.
- **World**: locations have no edges (painted ground, forest to the horizon, distance haze). Four seasons re-light the world and recolour foliage and snow in the shader; nothing is rebuilt when the season turns.
- **UI**: designed for a phone first. Sticker icons rendered from the game models, one-list build menu, buildings placed where you point, illustrated first-run cards, a mute button always in reach.
- **Layout here**: it bundles its own PlayCanvas (2.24) into `app.<hash>.js` as an ES module. Models, textures and icons are in `assets/` and requested with `?v=<hash>`; sounds are in `audio/` so they are served with an audio type. Sources and assets are copied in from the game's own project, so edit there, not here.

## Chainers City: what is in the build

- **The game**: a prototype of about the first forty minutes of a city builder. It starts as a small fenced clearing with only the City Center. Buildings are picked from the Build menu and put on a free tile by hand, turned, and moved later; the fence moves out as the City Center grows. One task at a time, shown on a card, opens the next building or mechanic (60 tasks in eight chapters), and each City Center level ends with a choice between two bonuses.
- **The builder's queue**: there is one builder. While the builder is busy, further buildings and upgrades wait in a queue of up to ten jobs; a job can be moved to the front or taken out again.
- **Residents**: named characters with health, food and mood. Each needs a bed in a House. They eat at the Dining Hall, which the player stocks with Biopoints, and the sick are treated at the Hospital. A hungry, ill or unhappy resident works worse and in the end leaves the city. Newcomers come to a free bed; job seekers at the gate can be hired for Gold: they work a quarter faster, want a better House and leave sooner. A tapped building gets a light outline.
- **Troops**: Infantry, Archers and Cavalry are recruited for Biopoints at the Barracks, the Archery Range and the Stable. The wounded come back to the Hospital and are healed there.
- **Heroes**: six of them (three come with the story, three are found through fragments), each with a rarity, a class, levels paid with Hero XP, stars paid with fragments, and three skills. Heroes lead expeditions, stand at the gate, climb the stages of Conquest and fight other teams in the Arena. Chests at the Hero Hall give fragments.
- **Fights and the map**: from chapter 5 mobs come to the gate (twenty kinds, in four tiers of five classes) and are fought by the heroes, the troops, a guard dog, up to two watchtowers with a lookout each, and your taps. From chapter 6 expeditions of heroes and troops go out on a world map to mob camps and resource points; combat power decides how a fight ends.
- **Gold, Relics and ETH**: residents pay Gold as tax and the Trading Post buys and sells goods for it. Relics won on expeditions go into the Reward Pool building, which pays simulated ETH by share.
- **Simulated**: Arena opponents, other players and the reward pool's payouts run locally. There are no accounts or wallets, nothing in it is real money, and progress is saved in the browser only. A city saved by an earlier version of the demo is not carried over: the game starts a new one.
- **Settings and test controls**: the gear in the top bar pauses the game and switches sound, music and season. Developer mode there shows the frame rate and adds a faster clock, a mob wave on demand and other test buttons.
- **Layout here**: same as Homestead (its own PlayCanvas in `app.<hash>.js`, assets with `?v=<hash>`, sounds in `audio/`), and it shares Homestead's look, engine code and many of its models. It is built in its own project and only the finished files are committed here, so there is nothing to edit in this repo.

## Chainers Expedition: what is in the build

- **The game**: a first-person roguelite prototype for mouse and keyboard, and the ground-level side of Chainers City's expeditions. You walk the outpost, the Scout Lodge's yard (map table, hero hall, muster post, field hospital, Reward Pool, gunsmith, quartermaster, shard forge, firing range; some open as expeditions come home), pick a target on the world map, form a squad and ride out by wagon.
- **The expedition loop, as in City**: the map table shows eight beast camps (levels 1 to 8 with City's tier names and combat power, Amber Woods, Greenmarsh, Shardfall) and three boss lairs (the Tusker, the Snapper, the Shard Golem), each with its job, the pack you will meet and its rewards: guaranteed on a win (Relics, Hero XP), up to (the scrap your squad can carry) and a chance of hero fragments. Squad formation takes up to three of City's six heroes (Rook, Vela, Brann, Tor, Ilsa, Nyx; one per class) and Infantry, Archers and Cavalry up to the squad limit, with City's two combat-power bars and odds. A march overlay covers the trip; the result card shows the loot, fragments, the wounded and the fight's numbers. Clearing a camp empties it for two expeditions; bringing down a lair's monster opens the next land.
- **Heroes and troops in first person**: the heroes are the AI squad mates (Infantry a Breacher, Archer a Sharpshooter, Cavalry a Scout), stronger with Hero XP levels and fragment stars. Every 5 Infantry are a stand (they carry you back up when you fall), every 5 Archers a volley (press Z on a spot and arrows rain on it; the arrows are the Archers', so they give no hit markers of your own), and the heroes and Cavalry carry the camp's scrap home. Troops are recruited for scrap at the muster post, whose level is their tier.
- **Wounded, the hospital and the pool**: City's loss rule (3 to 40 % of the troops on a win, 60 % on a defeat) moved by the fight: stands used, heroes left down, beasts reaching the beacon; a clean fight ends at the floor. Heroes are never wounded. The field hospital treats the wounded for scrap before two more expeditions end; the Reward Pool takes Relics and pays a simulated share every 600 s (nothing there is real money). After the first expedition a short guided chain shows both.
- **Missions**: four kinds of job (hunt, purge, rescue, great hunt) generated from the camp's land, level and a seed: goal sites, shrines, caches and ruins joined by trails. Every job ends with lighting a beacon, holding out and boarding the wagon. Fall with no stand left, and you keep part of the scrap you found.
- **Guns**: seven (revolver, nail gun, shotgun, scoped rifle, shard caster, launcher, arc coil), each with five levels and a choice between two tunings at level 3. Melee, grenades, medkits, a dash and a slide.
- **Beasts**: 16 kinds including three bosses, five roles in every land (fodder, ranged, bruiser, elite, boss), attacks announced by sound and sight before they land, weak spots and breakable armour, hit volumes taken from the models, flinches and staggers, and deaths that break the beast apart. The beacon hold-out comes in announced waves.
- **Run and progress**: experience during a run gives a choice of one perk out of three; scrap and shards brought home pay for guns, upgrades, supplies, troops and the muster post; Hero XP and fragments grow the heroes.
- **Squad**: up to three heroes who follow, hold, focus a marked target and can be picked up when they go down. There is no network play.
- **Saved** in the browser only (progress saved in this browser); there are no accounts. Saves from the earlier version are converted: guns, tunings, forge, supplies and currencies are kept, hired recruits are not, and Rook leads.
- **Layout here**: its own PlayCanvas in `app.<hash>.js`, assets with `?v=<hash>`, sounds in `audio/`. It shares Homestead's look and engine code and borrows models from Homestead and City. The sources are in `src/expedition/` and are built with `node build.mjs expedition`. They were rebuilt from the shipped bundle (the original project was not available): split into modules, un-minified and named, and checked statement by statement to compile to the same program as the bundle that shipped.

## Edit a demo

```bash
cd tools && npm install && npm run build
```

`build.mjs` writes `app.<hash>.js`, `style.<hash>.css` and `index.html` into each `site/demos/<slug>/`, and stamps the hub's tile and share images with their content hash. Assets in `site/demos/<slug>/assets/` are requested with a content-hash query, so browsers and Cloudflare never serve stale files after an update.

## Add a demo

1. Put the built demo in `site/demos/<slug>/` with an `index.html` and a `cover.jpg` (1200×750).
2. Add a tile to the Demos grid in `site/index.html`.
3. Push to `main`.

## Deploy

Pushing to `main` is the deploy. The server checks GitHub every two minutes and updates its checkout to match; the container serves `site/` straight from it.

- Checkout: `/opt/chainers-art`, container `chainers-art-web-1` on `127.0.0.1:4190` (read-only, 64 MB memory cap).
- Host nginx vhost `/etc/nginx/sites-available/chainers-art` (enabled as `zz-chainers-art`) terminates TLS and proxies to the container. Traffic arrives through Cloudflare.
- Certificate: Let's Encrypt via the certbot Docker image, renewed by `chainers-art-cert-renew.timer` (falls back to a self-signed certificate behind Cloudflare if issuance ever fails).
- Updates: `chainers-art-update.timer` runs `/usr/local/sbin/chainers-art-update` (pull only, never runs code from the repo).

Changes to `compose.yml` or `nginx/` need one manual step on the server:

```bash
cd /opt/chainers-art && docker compose up -d --force-recreate
```

`deploy/install.sh` performs the whole server setup and is safe to re-run: it only adds chainers-art files, tests nginx before every reload and rolls back a vhost that fails the test.

---

Maintained by [@matveyco](https://github.com/matveyco).
