# 2011 Jupiter Incident: CaseOh

A stylized 3D action-shooter and cutscene experience set on volcanic Jupiter in 2011, built as a self-contained single-file HTML5 Canvas 3D application with Web Audio synthesis, Text-to-Speech (TTS) dialogue, a FNaF-inspired security monitor start screen, a multi-wave spaceship boss ambush, and a dramatic final standoff.

## Story Overview

In **2011**, a crew wearing full planetary spacesuits—**CaseOh**, **iShowSpeed**, **Mateo Oalgo**, **KreekCraft**, and **Joe Bartolozzi**—lands on Jupiter unaware of the threat lurking in the atmosphere.

1. **The Keis Swarm**: Flying metallic **Keis** keys descend chanting *"Keis keis keis oalgo!"* and knock out iShowSpeed, Mateo Oalgo, and KreekCraft across the volcanic terrain.
2. **Surface Stand**: CaseOh draws his weapon shouting **"I GOT A GUN!"** and fights off the swarming Keis keys on the Jupiter surface, shouting **"RELOADING!"** when replenishing ammo.
3. **Return to the Ship & Betrayal**: After clearing the surface, CaseOh heads back into the spaceship cargo bay, where **Joe Bartolozzi [TRAITOR]** is revealed and unleashes waves of Keis from a containment crate.
4. **3-Wave Boss Fight & Final Scene**: Defeat all three escalating waves tracked on the top **Boss Bar**, leading to a final close-up standoff where CaseOh presses his gun barrel against Joe Bartolozzi's helmet before cutting to pitch black with a gunshot.

## Features

- **FNaF Security Camera Menu (`CAM 01`)**: Live 3D view of CaseOh in a spacesuit under a flickering spotlight, complete with CRT scanlines, static grain, a ticking 2011 timestamp, and random/manual **Keis** glitch flashes (`>> TRIGGER KEIS GLITCH`).
- **Full 3D Astronaut Spacesuits**: Every crew member features a spacesuit torso, oxygen backpack, boots, helmet, and visor, plus animated ragdoll knockbacks during the intro attack.
- **Volcanic Jupiter Arena & Spaceship Bay**: Sulfur spires, magma fissures, a swirling Jupiter sky, and a walk-in spaceship cargo bay with a blue waypoint beacon.
- **Multi-Wave Boss Encounter**: Top **Boss Bar** and wave indicator (`WAVE 1 / 3` through `WAVE 3 / 3`) against Joe Bartolozzi's Keis waves.
- **Web Audio & Text-to-Speech (TTS)**: Procedural sound effects (gunshots, reload clicks, static bursts, Keis chants, impacts) paired with browser Speech Synthesis voice lines (`TTS: ON/OFF`, `SOUND: ON/OFF`, and `CRT: ON/OFF` toggles in the top-right corner).

## Controls

- **Move**: `W`, `A`, `S`, `D` (or Arrow keys)
- **Aim**: Mouse movement (pointer lock on click) or click-and-drag
- **Shoot**: `Left Click` or `Space`
- **Reload**: `R`
- **Mobile / Touch**: On-screen directional pad, `FIRE`, and `RELOAD` buttons on touch devices

## Running the Game

No build step or external dependencies are required. Simply open `index.html` in any modern web browser (or serve it via GitHub Pages).

## Project Structure

- `index.html` — Complete self-contained game engine, 3D perspective renderer, audio/TTS system, UI, and storyline state machine.
- `README.md` — Project documentation for GitHub.