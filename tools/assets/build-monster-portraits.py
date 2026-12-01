#!/usr/bin/env python3
"""Pack the woodcut monster portraits (public/assets/monsters/*.webp, 256x256) into depth-band atlases of 96x96 cells.

A floor only downloads the atlas of its band (floors 1-7, 8-14, 15-20), so each band holds the portraits of the monsters that can
appear in it, worked out from the encounter tables by `GEN_MONSTER_FLOORS=1 npx vitest run src/ui/monsterFloors.gen.test.ts`
(writes tools/assets/monster-floors.json). A portrait that fits several bands is packed into each of them.

Writes public/assets/monsters/atlas-<band>.webp and src/ui/monsterPortraitManifest.ts (monster data id -> every cell that shows it).
Run from the repo root:  python3 tools/assets/build-monster-portraits.py
File names are the snake_case monster ids; ALIASES maps the ids that have no file of their own to another monster's portrait.
A variant of a portrait is the same name with _2 (bandit, bandit_2); an id uses every variant of its file.
"""
import json
import re
import sys
from pathlib import Path

from PIL import Image

ROOT = Path(__file__).resolve().parents[2]
DIR = ROOT / 'public' / 'assets' / 'monsters'
FLOORS = ROOT / 'tools' / 'assets' / 'monster-floors.json'
OUT_TS = ROOT / 'src' / 'ui' / 'monsterPortraitManifest.ts'
CELL = 96
COLS = 8
QUALITY = 38
# Depth bands: (first floor, last floor).
BANDS = [(1, 7), (8, 14), (15, 20)]

# Monster ids with no portrait file of their own -> the file (without .webp, variants included) that stands in for them.
ALIASES = {
    'goblin_minion': 'goblin_warrior',
    'hobgoblin_warrior': 'hobgoblin_captain',
    'bugbear_stalker': 'bugbear_warrior',
    'ogre_zombie': 'zombie',
    'priest': 'priest_acolyte',
    'guard': 'guard_captain',
    'scout': 'bandit',
    'warrior_veteran': 'knight',
    'blackguard': 'knight_2',
    'dragonsworn_knight': 'knight',
    'pirate': 'pirate_captain',
    'dread_captain': 'pirate_captain',
    'arena_champion': 'gladiator',
    'battle_mage': 'mage',
    'druid': 'mage',
    'nightblade': 'assassin',
    'tough_boss': 'bandit_captain',
    'grave_champion': 'death_knight',
    'wight_lord': 'wight',
    'bone_colossus': 'minotaur_skeleton',
    'dire_wolf': 'wolf',
    'winter_wolf': 'wolf',
    'worg': 'wolf',
    'death_dog': 'wolf',
    'werebear': 'werewolf',
    'weretiger': 'werewolf',
    'wereboar': 'werewolf',
    'wererat': 'werewolf',
    'ochre_jelly': 'black_pudding',
    'gray_ooze': 'black_pudding',
    'magma_mephit': 'fire_elemental',
    'salamander': 'fire_elemental',
    'xorn': 'earth_elemental',
    'clay_golem': 'flesh_golem',
    'stone_golem': 'iron_golem',
    'shield_guardian': 'iron_golem',
    'cloud_giant': 'stone_giant',
    'hezrou': 'vrock',
    'glabrezu': 'vrock',
    'nalfeshnee': 'vrock',
    'phase_spider': 'giant_spider',
    'giant_eagle': 'griffon',
    'hippogriff': 'griffon',
    'sea_hag': 'green_hag',
    'awakened_tree': 'treant',
    'violet_fungus': 'shambling_mound',
}
for _c in ('red', 'blue', 'green', 'black', 'white'):
    for _k in ('dragonblessed_kobold', 'kobold_scalewarden', 'kobold_trapwright', 'kobold_wyrmcaller'):
        ALIASES[f'{_k}_{_c}'] = 'kobold_warrior'
# Young chromatic dragons share the adult portrait; the ancient ones share one grey-bronze head (the lair UI tints it).
for _c in ('red', 'blue', 'green', 'black', 'white'):
    ALIASES[f'young_{_c}_dragon'] = f'adult_{_c}_dragon'
ALIASES['adult_silver_dragon'] = 'young_silver_dragon'
ALIASES['ancient_red_dragon'] = 'ancient_dragon'
ALIASES['ancient_white_dragon'] = 'ancient_dragon'
ALIASES['half_dragon'] = 'red_dragon_wyrmling'
ALIASES.update({'saber_toothed_tiger': 'tiger', 'roc': 'griffon', 'darkmantle': 'cloaker', 'invisible_stalker': 'air_elemental',
                'azer_sentinel': 'fire_elemental', 'vampire_familiar': 'vampire_spawn', 'giant_boar': 'mammoth'})
ALIASES['rug_of_smothering'] = 'cloaker'

# Portraits of monsters that no encounter table reaches (yet), and the floors to pack them for: bestiary and future use.
EXTRA_FLOORS = {'lich': [17, 18, 19], 'pit_fiend': [19, 20]}


def variants(stem, files):
    """The file stems of one portrait and its _2, _3 variants, in order."""
    out = [stem] if stem in files else []
    n = 2
    while f'{stem}_{n}' in files:
        out.append(f'{stem}_{n}')
        n += 1
    return out


def band_of(floor):
    for i, (lo, hi) in enumerate(BANDS):
        if lo <= floor <= hi:
            return i
    return len(BANDS) - 1


def main():
    data = json.loads(FLOORS.read_text())
    files = {p.stem for p in DIR.glob('*.webp') if not p.stem.startswith('atlas-')}
    floors = {k: list(v) for k, v in data['floors'].items()}
    for k, v in EXTRA_FLOORS.items():
        floors.setdefault(k, v)
    ids = [m['id'] for m in data['monsters']]
    # monster id -> its portrait file stems
    portrait_of = {}
    for mid in ids:
        stem = mid if mid in files else ALIASES.get(mid)
        if stem is None:
            continue
        vs = variants(stem, files)
        if not vs:
            sys.exit(f'alias {mid} -> {stem}: no such portrait file')
        portrait_of[mid] = vs
    for mid, stem in ALIASES.items():
        if mid not in ids:
            sys.exit(f'alias for unknown monster id {mid}')
    # Which portrait files each band needs.
    band_files = [dict() for _ in BANDS]
    for mid, vs in portrait_of.items():
        for b in {band_of(f) for f in floors.get(mid, [])}:
            for v in vs:
                band_files[b][v] = True
    atlases = []
    cells = {}  # file stem -> list of (band, x, y)
    for b, (lo, hi) in enumerate(BANDS):
        names = sorted(band_files[b])
        rows = max(1, -(-len(names) // COLS))
        cols = min(COLS, max(1, len(names)))
        atlas = Image.new('RGBA', (cols * CELL, rows * CELL), (0, 0, 0, 0))
        for i, n in enumerate(names):
            im = Image.open(DIR / f'{n}.webp').convert('RGBA').resize((CELL, CELL), Image.LANCZOS)
            x, y = (i % cols) * CELL, (i // cols) * CELL
            atlas.paste(im, (x, y))
            cells.setdefault(n, []).append((b, x, y))
        path = DIR / f'atlas-{b + 1}.webp'
        atlas.save(path, "WEBP", quality=QUALITY, alpha_quality=60, method=6)
        print(f'{path.name}: floors {lo}-{hi}, {atlas.size[0]}x{atlas.size[1]}, {len(names)} cells, {path.stat().st_size} bytes')
        atlases.append((atlas.size, f'atlas-{b + 1}.webp'))
    used = {v for vs in portrait_of.values() for v in vs}
    with_p = [m for m in ids if m in portrait_of]
    without = [m for m in ids if m not in portrait_of]
    print(f'coverage: {len(with_p)} of {len(ids)} monster ids have a portrait, {len(without)} without')
    print('without:', ', '.join(without))
    unused = sorted(files - used)
    print('unused portrait files:', unused or 'none')
    lines = [
        '// GENERATED by tools/assets/build-monster-portraits.py. Do not edit; rerun the script after changing a portrait or the encounter tables.',
        '',
        'export const MONSTER_CELL = 96;',
        '',
        '/** The first and last floor each atlas serves (atlas i holds the portraits of the monsters that can appear on those floors). */',
        f'export const MONSTER_BANDS: readonly (readonly [number, number])[] = [{", ".join(f"[{lo}, {hi}]" for lo, hi in BANDS)}];',
        '',
        'export const MONSTER_ATLASES: readonly { file: string; width: number; height: number }[] = [',
    ]
    for (w, h), f in atlases:
        lines.append(f"  {{ file: '{f}', width: {w}, height: {h} }},")
    lines += [
        '];',
        '',
        '/** Portrait files (without .webp) that have a _2 variant or more are listed once per variant: monster data id -> every cell that shows it. */',
        'export const MONSTER_CELLS: Record<string, { atlas: number; x: number; y: number; file: string }[]> = {',
    ]
    for mid in sorted(portrait_of):
        parts = []
        for v in portrait_of[mid]:
            for b, x, y in cells.get(v, []):
                parts.append(f"{{ atlas: {b}, x: {x}, y: {y}, file: '{v}' }}")
        if parts:
            lines.append(f"  {mid}: [{', '.join(parts)}],")
    lines += ['};', '']
    OUT_TS.write_text('\n'.join(lines))
    for v in sorted(used):
        if not re.fullmatch(r'[a-z0-9_]+', v):
            sys.exit(f'odd file name {v}')


main()
