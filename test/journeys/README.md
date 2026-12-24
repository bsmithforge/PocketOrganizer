# Journeys

A journey is a task someone tries in the app as a person would, to see whether it is quick and pleasant, not only whether it works. [Ease of use](../../docs/phase-2.md#ease-of-use) in phase 2 says why, and each step names its own.

Each file here is one journey: who someone is and what they want, what they have, and how to check through the API afterwards that it worked. Steps 9 and 10 of phase 2 were the first to keep theirs here. What each journey found is written in its step, not here.

The checks on GitHub don't run them.

## Trying one

1. Start an install of its own, with nothing in it, from the code being tried.
2. Set it up as "What they have" says, through the API or by hand. Pictures can be any that show what the file says. Days such as "tomorrow" are counted from the day of the walk, where the place is.
3. Keep what the API says about everything the checks call "as it was", to compare afterwards.
4. Give the walker the task, word for word, with the address of the app, the owner's email and password, and the rules below. Never where to click.
5. When they are done, check through the API, signed in as the owner. A journey passes when every check holds, passes with friction when it holds but something got in the way, and fails otherwise.

The walker is a person or an AI assistant with only a browser, who hasn't seen the code. Their word isn't proof that it worked, so the checks decide.

## What the walker is told

- Do it as someone who uses this app would, with only what you see: the mouse, the keyboard and the screen. Don't read the page's source, its code or what it sends, and don't type other addresses into the browser.
- Nobody will help you. When you get stuck, try what a person would try.
- Write down as you go what you tried, what you expected, and what happened. Say where you hesitated, guessed or went back, and any words you didn't understand.
- Don't change anything the task doesn't ask for.
- When you think it is done, say so, how sure you are, and roughly how many clicks and key presses it took. Take screenshots of the finished result, and of anything that got in your way.

A journey on a phone adds: use a browser window 390 pixels wide and 844 tall the whole time.

## Reading it back

All addresses are under `/api/v1`, and [api.md](../../docs/api.md) says what each gives.

- `GET /entries?type=<ID of the type>` lists the entries of a type, 50 at a time, and `GET /entries/<ID>` gives one whole. Add `?language=fr` for its French.
- `GET /entries/<ID>/log` gives its notes and the values of fields that keep every value, newest first.
- `GET /entries/<ID>/releases` gives where it goes: each channel and language, what is planned, and what was sent.
