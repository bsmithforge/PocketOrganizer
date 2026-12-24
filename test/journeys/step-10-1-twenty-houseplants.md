# Twenty houseplants

Journey 1 of [step 10](../../docs/phase-2.md#10-fewer-steps): many entries with only a name, then one value set on several.

## The task

> You just copied 20 houseplants from a notebook into a list. Add them, then mark the five on the kitchen windowsill as needing a bigger pot. Your plants already have a "Needs a bigger pot" field.

The walker is also given the notebook:

- Monstera, living room
- Snake plant, bedroom
- Golden pothos, living room
- Peace lily, bathroom
- Aloe vera, kitchen windowsill
- Spider plant, hall
- Rubber plant, living room
- Jade plant, kitchen windowsill
- Fiddle-leaf fig, living room
- ZZ plant, hall
- Rosemary, kitchen windowsill
- Calathea, bathroom
- Boston fern, bathroom
- String of pearls, kitchen windowsill
- Cast-iron plant, hall
- Prayer plant, bedroom
- Chinese money plant, kitchen windowsill
- Christmas cactus, bedroom
- Bird of paradise, living room
- Dragon tree, bedroom

## What they have

A place called Our flat, with **Plants** and nothing in it yet:

| Field | Kind |
|---|---|
| Name | Text, needed, shown in lists |
| Room | One choice of Living room, Kitchen windowsill, Bedroom, Bathroom and Hall, shown in lists |
| Needs a bigger pot | Yes or no, shown in lists |
| Last watered | A date |

## The checks

Read the plants. Names are compared without capitals and spaces at the ends.

- There are 20 plants, with the 20 names of the notebook: none missing, none other and none twice.
- Aloe vera, Jade plant, Rosemary, String of pearls and Chinese money plant need a bigger pot.
- No other plant is marked as needing one.

Worth knowing, but not needed to pass: how many have their room filled in. A name such as "Monstera, living room" fails the first check, because nothing said that the room belongs in Room.
