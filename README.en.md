# ZINTORI

English | [日本語](README.md)

[![PLAY NOW](https://img.shields.io/badge/%E2%96%B6_PLAY_NOW-zintori.orukubami.sh-blue?style=flat-square)](https://zintori.orukubami.sh/)
[![X @shimabox](https://img.shields.io/badge/%40shimabox-000000?style=flat-square&logo=x&logoColor=white)](https://x.com/shimabox)

ZINTORI is a territory-claiming arcade game for the browser. Draw lines across the field to cut off territory. In single player, you clear a stage once you have claimed enough of it, and each run has a three-minute time limit.

It is an homage to the 1981 arcade game QIX: the mechanics follow the original, and the name and visuals are its own.

The name is pronounced "jin-tori", after 陣取り, the Japanese word for taking territory.

![Gameplay. The blue territory on the left was claimed with a fast line, the red on the right with a slow line (double points). The yellow line in the middle is still being drawn. The purple streak to its left is a Wisp, and the orange dots on the border are Embers.](docs/images/readme-playing.png)

## Highlights

- **Slow lines score double.** A slow line is riskier to draw, but the territory it claims is worth twice the points. Claiming a large area in one go scores even more.
- **Split the Wisps to clear at once.** Separate the Wisps from each other with a line and the stage is cleared on the spot, whatever your percentage.
- **Stages with their own character.** Each of the first 15 stages has its own name and character. From stage 6 in NORMAL, the Wisps speed up as you claim more.
- **Feedback on every claim.** A split-second pause, glowing lines, sparks and sound effects mark each claim, with music playing throughout the run.
- **An online top 10.** NORMAL scores compete for the online top 10. Top runs can be watched as replays, and sharing to X adds a card image showing your score.
- **One on one with the CPU.** `VS CPU` on the title screen is a 60-second fight with the CPU over one field. The first to claim half of it wins, and there are three levels to choose from ([full rules](docs/how-to-play.md#13-vs-cpuコンピューター対戦), in Japanese).
- **Nothing to install.** It runs in the browser, on phones too. In single player, `MODE: EASY` has slower Wisps and more lives.

## Play

**Play in your browser: https://zintori.orukubami.sh/**

The on-screen instructions appear in Japanese when your browser's first language is Japanese, and in English otherwise. Add `?lang=en` or `?lang=ja` to the URL to choose. Sound is off at first; the `SOUND: OFF` button at the top right turns on sound effects and in-game music.

![Title screen. A top-ranked run plays in the background as a demo (tagged DEMO at the lower left). Below the ZINTORI heading are the high score, PRESS ANY KEY OR TAP TO START, and the HOW TO PLAY, RANKING and MODE: NORMAL buttons, with the framed VS CPU button under them.](docs/images/readme-title.png)

![A VS CPU match. Your territory is blue and the CPU's is red, and both are in the middle of drawing a line. The purple streak just right of your line is a Wisp. Above the field are YOU 32%, CPU 18% and TIME 0:36.5, and a bar filling with blue from the left and red from the right.](docs/images/versus-playing.png)

### Rules in brief (single player)

- Hold a line key and move off the border to draw a line. When the line reaches the border again, the side without enemies becomes your territory.
- Reach the stage's goal, 60% to 80% of the field, to clear it.
- Separating the Wisps with a line (a split) clears the stage at once and raises the score multiplier from the next stage, up to x9.
- Touching an enemy, or letting a Wisp touch the line you are drawing, costs a life and resets the multiplier to x1. You start with 3 lives in NORMAL and 5 in EASY.
- Keep pressing a direction while drawing: after about a second without input, an enemy starts up the line behind you.
- The run ends when you run out of lives or the three-minute timer reaches zero, whichever comes first.

`HOW TO PLAY` on the title screen shows the basics in pictures.

### Controls

| Action | Keys |
|---|---|
| Move | Arrow keys / `H` `J` `K` `L` (Vim-style) |
| Fast line (single player) | Hold `X` or `Space` while moving |
| Slow line (single player, double points) | Hold `Shift` or `Z` while moving |
| Pause / resume | `P` / `Esc` |
| Back to the title midway | The `TITLE` button at the top right (asks first) |

On a phone, use the on-screen D-pad with the `FAST` and `SLOW` buttons (single player only), and the `PAUSE` button to pause. On a narrow screen, the `TITLE` button is on the pause screen.

If the letter keys do nothing, a browser extension such as Vimium or an input method (IME) may be capturing them.

A detailed guide is available in Japanese: [docs/how-to-play.md](docs/how-to-play.md).

![The score card generated when you share a run to X.](docs/images/readme-share-card.png)

### Run locally

```bash
npm install
npm run dev
```

Then open the URL it prints (for example `http://localhost:5173/`).

## Development

- TypeScript (strict) + Canvas 2D, with no framework or game engine
- Vite (dev server and build), Vitest (unit tests), Playwright (end-to-end smoke tests)
- Sound effects and music are generated at runtime with the Web Audio API; there are no audio files
- Cloudflare Pages, Pages Functions, D1 and Workers KV for hosting, the ranking and the X share cards

```bash
npm run dev        # start the dev server
npm run build      # production build (dist/)
npm test           # unit tests (Vitest)
npm run e2e        # end-to-end smoke tests (Playwright)
npm run lint       # ESLint
npm run typecheck  # tsc --noEmit
npm run docs:shots # retake the documentation screenshots (docs/images/) and the link preview image (public/og-image.png)
```

The debug panel, retaking screenshots and the directory layout are covered in the [development guide](docs/development.md) (in Japanese).  
Packing the game into a ZIP for game portals is covered in [docs/portal-build.md](docs/portal-build.md) (in Japanese).

## License

[MIT](LICENSE)

The game bundles the Orbitron typeface (`public/fonts/Orbitron-wght.ttf`), which it uses for effect text. Orbitron is licensed under the SIL Open Font License 1.1; the full text is in [`public/fonts/Orbitron-OFL.txt`](public/fonts/Orbitron-OFL.txt).
