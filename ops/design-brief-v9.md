# Hebbel: game copy and visual direction (owner brief v9)

Pasted by the owner on 30 November 2026. It is the source of truth for the next copy pass, together with `docs/demo/hebbel-v9-design.html`. One change by the owner: use the font the game already uses (the system monospace) for everything, including the HEBBEL title and the numerals (no block-pixel wordmark, no pixel numerals). See D-065. Where the brief says "Claude Code", read the queue session.

Keep the approved headline, the vector-database opener and the original v8 monospace for reading.

## Title screen

- Wordmark: HEBBEL
- Headline: Think of a better answer.
- Body: Name a vector database. The obvious one works. The one you almost forgot might light up half the network.
- Buttons: BEGIN TRAINING, TRAINING PARTY
- Line: 7 prompts / 25 seconds each
- Small links: How to play, Hall of Fame. Menu opens: Resume (when a run is active), Begin training, Training Party, How to play, Hall of Fame, Settings, FAQ. Put "Watch the fly-through" in How to play as a sample run with no score entry.

What the player sees: a full-screen pixel circuit board at night. The wordmark and the Start controls sit in a quiet patch of dark screen. The existing pixel mascot blinks on a terminal pad across from them. A few square-cornered copper traces lead toward it and end in dark sockets. One pulse gets almost all the way there. The rest of the board stays dark enough that the player can tell what has yet to light up.

What Play does: the first pulse travels from the Start button into the board. The title fades, the existing network wakes up from the same space, and the first prompt docks at the bottom. Keep the existing mascot face and first-person tunnel. Each accepted answer enters the network, lights a route, reaches the mascot, and leaves wires visibly lit after the camera pulls back. By round seven the opening world looks different because of the answers the player chose.

Visual treatment: near-black blue-green, green phosphor, cyan wireframes, and the magenta Send key. Draw stepped traces and sprites on a low-resolution pixel grid with crisp edges. Flat fills, square borders, subtle scanlines, local glow where the signal lands. Frameless page. On phones, put the title and buttons above the pixel and keep both play modes in the first view. During play, keep the prompt and the keyboard-safe answer field together. The results sit in the same world. Use the original renderer for the tunnel and the final network.

## How to play

Find a right answer. Then think of a rarer one.

1. Read an open-ended prompt about AI or computing. You have 25 seconds.
2. Type one answer that fits. A common answer still scores. A good deep cut scores more.
3. Follow your signal. The pixel gets brighter and the route it learned stays lit.

One prompt, two routes: Name a vector database. Pinecone · Slop · +5 pts. Qdrant · Fine-tuned · +45 pts. Both fit. Qdrant leaves a stronger trace. The mascot has already formed an opinion.

Actions: Begin training · Watch the fly-through

## Solo run

| State | Player-facing copy |
|---|---|
| Start | Booting… · Please provide one (1) thought. |
| First prompt readying | Training starts in {seconds} |
| HUD | Round {round} / 7 · Score {score} · Pixel charge {charge}% |
| Prompt | {prompt} |
| First-round hint | Rarer answers light up more of the network. |
| Answer field | Your answer · Type one answer… |
| Submit | Send |
| Sending | Checking answer… |
| Empty answer | Type an answer first. |
| Answer missing from the list | That answer isn’t on this round’s list. Try another. |
| Suggested spelling, if the game offers one | Did you mean {suggestion}? · Send {suggestion} · Keep editing |
| Temporary connection failure | Couldn’t check that answer. Try sending again. |
| Flight control | Skip animation |
| Successful submission | {tier} · {answer} · +{points} pts |
| Next prompt | Next round |
| Last result | See recap |
| Restart confirmation | Restart this run? Your current score will be cleared. · Keep playing · Restart run |

## Result cards

| Result | Points | Mascot line | What the player sees |
|---|---|---|---|
| Slop | 5 | Valid. A very short meeting was held. | One faint trace holds. The pixel barely reacts. |
| Baseline | 20 | Solid. A modest weight, a steady signal. | A steady glow travels the route. |
| Fine-tuned | 45 | Nice pick. The network takes notice. | The route forks, and the pixel perks up. |
| Emergent | 70 | Several neurons have requested a follow-up. | A pulse crosses several branches. |
| Frontier | 100 | The entire network is making a fuss. | The broadest, brightest route and the smug face. |
| Hallucination | 0 | An impressive amount of confidence. A dead end. | The signal sputters before it reaches the pixel. Use this state for an answer the game can positively identify as wrong. |
| Signal lost | 0 | Time’s up. Nothing reached the pixel. | The socket stays dark. |

For a first run, a single brief caption on arrival is enough: Connection saved. Keep the tunnel uncluttered during later rounds. The clock starts when the answer field is ready and stops when an answer is accepted. A miss can be retried in the time remaining. Award one tier per round. Pixel charge is the run score as a percentage of 700.

## First playable set (examples for the handoff and the sample flight; keep them out of the live prompt)

| Round | Prompt | Example |
|---|---|---|
| 1 | Name a programming language. | Elm |
| 2 | Name a vector database. | Qdrant |
| 3 | Name an AI benchmark. | GPQA |
| 4 | Name a company that makes AI chips. | Cerebras |
| 5 | Name an open-weight model family. | Qwen |
| 6 | Name a developer tool that uses AI. | Zed |
| 7 | Name a GPU programming framework. | Triton |

## Training Party (deferred, see D-065 item 6)

Live friends mode. Everyone answers the same seven prompts on the same clock. Other players' answers stay hidden until the end. A score-to-beat invite from the recap lets a friend take on the same set later. Show the live party entry once the room feature is supported. The solo and recap links can ship independently.

| Screen or state | Player-facing copy |
|---|---|
| Entry | Training Party · Same prompts. Same clock. See whose pixel gets the brightest. |
| Entry actions | Host a party · Join a party |
| Host lobby | Your party is open · Send the invite link. Start when everyone’s here. |
| Lobby details | Room code {code} · {count} players · Host |
| Host actions | Copy invite · Begin training · Close party |
| Invite copied | Party invite copied. |
| Host closed the room | {host} closed the party. · Back to title |
| Join via link | {host} invited you to train. · Display name · Join party |
| Join by code | Enter room code · Display name · Join party |
| Name missing | Enter the name your friends should see. |
| Guest lobby | You’re in. · Waiting for {host} to start. |
| Countdown | Training starts in {seconds} |
| Answer locked | Answer received. · Waiting for {remaining} more. |
| After each round | Round {round} complete · Next round in {seconds} |
| Interrupted connection | Reconnecting… · The round clock is still running. |
| Room unavailable | This party has ended or the code is incorrect. · Try another code |
| Round in progress on arrival | This party has already started. · Back to Training Party |
| Leave prompt | Leave this party? · Stay · Leave party |
| Results | Party results · Rank · Player · Score |
| Winner | {player} had the brightest pixel. |
| Tie for first | It’s a tie. {players} share first place. |
| End actions | My recap · Play again · Back to title |

## Run recap

TRAINING COMPLETE · {score} / 700 · Pixel charge · {charge}% · Your signal · {seven round tiles in play order}

The trained pixel and final network stay in view behind the recap. Give every tile a number, tier glyph and points for accessibility. View answers expands the player’s seven answers and scores privately. Strongest answer can show the player’s highest-scoring answer on their own screen. Use labels and symbols with colours so the route and tier stay readable without colour.

| State | Player-facing copy |
|---|---|
| First personal record | Personal best set. |
| Improved record | New personal best. +{difference} pts |
| Score at 700 | Full charge. All seven answers reached Frontier. |
| Zero | The pixel is still waiting. Give it another shot. |
| Primary actions | Copy result · Challenge a friend · Train again |
| Secondary actions | View answers · View Hall of Fame |
| Clipboard success | Result copied. |
| Clipboard fallback | Select the result and copy it. |
| Challenge setup | Set a score to beat · {score} pts. Your friend gets the same seven prompts. |
| Challenge link action | Copy challenge link |
| Challenge link success | Challenge link copied. |
| Recipient screen | {player} scored {score}. Can you beat it? · Same seven prompts. Same time limit. · Begin training |
| Beat target | You beat the challenge. +{difference} pts |
| Tie target | You tied the challenge. |
| Below target | {difference} pts short. · Train again |
| Invalid link | This challenge link couldn’t be opened. · Back to title |

Share text uses the actual seven result glyphs and the challenge URL when enabled. Leave out the submitted answers and prompt text.

```
HEBBEL · 355 / 700
▨ ■ ◆ □ ✚ ▨ ◆
Pixel charge · 51%
```

## Hall of Fame

HALL OF FAME · Best finished runs on this set of seven prompts.

| State | Player-facing copy |
|---|---|
| Board | Rank · Player · Score |
| Player record | Your best · {score} / 700 |
| Player without a run | Your best · Finish a run to set your first score. |
| Opt-in after an eligible run | Post your score · Pick the name that will appear on the board. · Display name · Post score · Keep it private |
| Posted | Score posted. · View rank |
| Already posted | Your best score for this set is already on the board. |
| Empty board | No scores posted yet. · Begin training |
| Board unavailable | Rankings couldn’t load. · Try again |
| Browser-only fallback | Personal best on this device · Public rankings are unavailable right now. |

Keep scores comparable by prompt set and scoring version. Equal scores share the same rank. The sample fly-through stays outside the board. Display a player’s score history or percentile only when real results are available. A rank should say which set it belongs to. The first-screen link opens the Hall of Fame, with personal best available while public rankings are unwired.

## Settings and help

| Control | Copy |
|---|---|
| Sound | Sound · Off / On |
| Motion | Reduce effects · See the result with less movement. Your score stays the same. |
| Flight | Skip animation |
| Menu during play | Resume |
| Leave solo confirmation | Leave this run? Your current run will be lost. · Keep playing · Leave run |
| Sample run | Watch the fly-through · See how a quiet board learns to light up. · Back to title |

## FAQ

**What kind of trivia is Hebbel?** Seven open-ended questions about AI and computing. You have 25 seconds for each. “Name a vector database” can have several right answers. The trick is finding one that fits and earns a higher rarity tier.

**How does rarity work?** The answer list gives each recognized answer a tier. Slop earns 5, Baseline 20, Fine-tuned 45, Emergent 70, and Frontier 100. Common answers still count. If your answer is missing from the list, you can try another before the clock runs out. A timeout or a dead end earns zero.

**What am I seeing in the tunnel?** That’s your answer in flight. It enters at the input, lights up the route ahead, and reaches the little pixel. Then the camera pulls back and a pulse travels the other way. Watch the wires it passes over. They’re the connections your answer strengthened, and they stay lit for the rest of the run.

**Why Hebbel? What is the pixel learning?** Hebbel is Hebb + pixel. Hebb’s idea was that neurons strengthen their connection when they fire together. We turned that into a game you can see. The little pixel starts dim and keeps a bit of every answer that reaches it. By the last round the lit wires are a record of how you played. Its charge is your score as a percentage of 700. The learning happens inside the game.

**What can I share after a run?** Copy result gives you the total, pixel charge, and seven round symbols. Your typed answers stay out of it, so someone else can try the prompts without spoilers. Your private recap also shows your answers and the network you built.

**How can I play with friends?** Open Training Party to play live. Everyone gets the same prompts on the same clock. If you’ve already finished a solo run, use Challenge a friend to send a score-to-beat link. They can play the same set whenever they’re ready.

**How do I get into the Hall of Fame?** Finish all seven rounds to set a personal best. When public rankings are available, choose Post score and give your run a display name. The board ranks completed runs on the same prompt set. A sample run doesn’t count.

**Can I play without the tunnel?** Use Skip animation during a flight, or turn on Reduce effects in Settings. Your points and the connections you earned still count.

## Reference from the playthrough

The brief was written after playing Krillion's seven-round Endless Dive. Hebbel carries that continuity through a different world and payoff: a quiet circuit wakes up, the same pixel stays with the player, and each answer leaves a visible connection. Do not copy Krillion's art, characters or text.
