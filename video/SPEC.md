GOAL: A judge understands that Omega keeps a real maintenance workflow alive, Tirion performs the edits, SonarQube verifies the result, and the morning report tells the truth.

OUTPUT: HyperFrames, 1920 x 1080, 30 fps, 16:9 master, MP4; no voiceover or captions track.
TIME: 96 seconds x 30 = 2880 frames; music target 108 BPM = 16.667 frames per beat, calculated per beat index.

LOOK:
- Medium: white screen-printed maintenance tickets travelling through brushed-steel machinery; real screenshots are inset as captured evidence, not redrawn pages.
- Ground: brushed steel #A9B0B6 with 2% monochromatic grain; ink #12161B; ticket #F4F5F2.
- Accent: safety orange #F45D25 only on the current action, interruption and final gate stamp. Status green #18794E is used only for actual passes; error red #B42318 only on actual failures.
- Display: Archivo Black, 64-104 px, -2% tracking. Body: Inter 400/700, 30-38 px. Evidence: JetBrains Mono 400/700, 28-32 px.
- Shadows: 0 16 px 40 px, 24% black. No glow, bloom, neon, lens flare, glass, purple/blue gradient or floating particles.
- One ticket or evidence panel fills at least 55% of frame width and 45% of frame height. Copy stays inside the central 80% title-safe box.

OBJECTS:
- Maintenance ticket with squared perforations and a visible rule/file/line from real SonarQube evidence.
- Four labelled agent stations: Scout, Repair Lead, Verifier, Reporter.
- Tirion work-order panel and actual before/after source lines.
- Omega checkpoint strip using real completedNodeIds and timestamps.
- Actual stop/resume command output and real run ID ns-1797475165853-1.
- Actual morning-report dashboard and SonarQube/GitHub status pages.

MOTION:
- Ticket arrival: expo.out, 18 frames; machine travel: power2.inOut, 24 frames; stamp: power3.in, 7 frames with no bounce.
- Evidence line reveals: opacity plus 6 px blur to 0 in 6 frames, 2-frame stagger; no repeated fade-and-slide-up pattern.
- Interruption: ticket stops in 1 frame and the stamp hits in 7 frames; resume feeds the same ticket forward over 18 frames.
- Dashboard camera: scale 1.08 to 1.0 on a media wrapper over 36 frames, power2.inOut; never animate the timed media element itself.
- Hold readable evidence for 0.5 s + 0.3 s per word where practical; final proof holds 3 seconds.

SHOTS:
1. 0.0-8.0: Real SonarQube finding feeds into the machine. Read: "20 findings. One night crew." Mechanical feed. Ticket becomes the architecture carrier.
2. 8.0-20.0: Four agent stations assemble one at a time around the ticket. Read: Scout, Repair Lead, Verifier, Reporter; Omega owns the route. Feed sound per station.
3. 20.0-32.0: Tirion work order becomes actual minimal diffs and test receipts. Read: "Tirion writes. Tests answer." Code lines replace the ticket centre.
4. 32.0-44.0: Real Omega events and agent notes advance. Read: "Every handover leaves a checkpoint." The checkpoint strip carries the ticket into the interruption.
5. 44.0-58.0: Run ns-1797475165853-1 stops mid-job. Read: "Pull the plug." then the actual command `npm run shift -- --resume ns-1797475165853-1`. One stamp sound.
6. 58.0-70.0: Checkpoint history resumes at verifier_agent and finishes without repeating completed phases. Read: "Resume. Never restart." Orange ticket moves right to green proof.
7. 70.0-84.0: Actual morning report plays, including gate and failures/needs-attention areas. Read: "A morning report with receipts." One slow camera settle.
8. 84.0-96.0: Actual quality gate OK, zero issues, CI success and repository URL land. Read: "Clock out. Keep the evidence." One impact, then a 3-second hold.

BANNED:
- Dark/navy void, small floating UI, glow, neon, particles, glass cards, purple/blue gradients.
- Cream-paper serif/mono editorial styling, numbered chapter labels, pill chips, corner HUD decoration.
- Three-card rows, KPI grids, bullet slides, generic AI brain/robot imagery, fake terminal output.
- Repeated fade/slide-up entrances, moving titles after they land, breathing/pulsing loops, auto-merged code, fabricated six-hour completion.

QA:
- Frame 0: real finding and ticket visible; no blank/black opening.
- 0.5 s, 8 s, 14 s: ticket and current station readable at phone width.
- 22 s, 27 s: actual code paths intact, especially demo-target.
- 45 s, 51 s, 59 s: stop, real resume command, real run ID readable.
- 64 s: completed phases visibly precede resumed phases.
- 74 s, 80 s: actual dashboard evidence readable.
- 88 s, 94 s: quality gate OK and repo URL visible; no unsupported Vortex claim.
- Confirm final duration under 180 seconds and final six-hour evidence is real before delivery.
