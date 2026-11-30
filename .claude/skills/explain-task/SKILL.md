---
name: explain-task
description: Explain a task to the learner before they start it, split into parts, in docs/current-task.md. Use when the learner starts a new task or asks what a task is about.
disable-model-invocation: true
---

# /explain-task

Purpose: the learner understands **what** to build and **where** it goes before writing any code, without long back-and-forth.

Reference: `example-P2-T07.md` (next to this file) is the approved result. Match its structure, tone and length.

## Steps

1. **Read first.** The task entry in `docs/tasks/`, the tasks it depends on and the next one, `docs/02-decisions.md` (folder structure and related decisions), and the current code it touches. Verify every library claim in the latest official docs (Context7 first) and name the page in the chat reply.
2. **Split the task into parts.** Natural parts, not random: each part is one thing the learner can finish alone (for example P2-T06 = own profile + password change; P2-T07 = email setup + forgot password). Order them by dependency. A small task may be one part.
3. **Write `docs/current-task.md`** (gitignored, local only; replace the previous task's content). Sections, in order:
   - **القصة:** the problem from the user's eyes, as a short story, no code. Say which tasks cover the whole feature.
   - **الـ Flow كامل (اليوزر + الكواليس):** numbered steps. Each step: what the user does (mark frontend as "ده فرونت"), then what happens behind the scenes (endpoint, what we store, which library does what). Tag each step with its task, for example **(P2-T07)**.
   - **أجزاء التاسك:** the parts, mapped to flow steps, with `← احنا هنا` on the current one.
   - **The current part only:**
     - **دوره في القصة:** why this part exists, in 2-3 lines.
     - **بيحصل إيه جواه:** numbered steps inside the part, plus any documented gotcha (cite the doc).
     - **مكانها في الكود بتاعك:** exact folders, file names, function names, env keys, config groups, and the exact install command in its own code block. One line on why it lives there.
     - **هتجربه إزاي:** how the learner will check it (Postman, or "with the next part").
     - **اقرا بنفسك:** point to the task's "Concepts to review". Do **not** explain concepts; the learner reads and asks about what is unclear.
   - **القرارات:** see the format below.
4. **Reply in chat** in a few lines: the file is ready, open it with Preview (`Ctrl+Shift+V`), read, then come back with questions and the decisions.
5. **After the learner says OK** and the decisions are settled: record the decisions in `docs/02-decisions.md` when the learner asks, as usual. The learner codes the part (`/plan-task` only if lost, `/hint` when stuck, `/review-task` when done).
6. **Next part:** replace the current-part section and decisions with the next part, move `← احنا هنا`, keep the story and flow.
7. **Task done** (`/review-task` returned "Ready" for all parts): the file is replaced on the next `/explain-task`.

## Decisions format

Only decisions the task leaves open for this part. For each one:

- **المشكلة:** what goes wrong if we ignore it, concretely.
- **السؤال:** the one question we must answer.
- **الخيارات:** each option in one or two lines with its cost. Mark the mentor's pick with **✅ اقتراحي** and give the reasons after "عشان". The decision stays with the learner.

## Style

- Egyptian Arabic in the learner's own voice: everyday words, future tense from the user's side ("اليوزر هيدوس... فيروح request على ..."), clarifications in parentheses, "يعني مثلاً". Technical terms, code, paths and commands in English.
- Short: if 4 words carry the meaning of 10, use 4. Do not drop substance.
- Wrap the Arabic in `<div dir="rtl">` with a blank line after the opening tag; close the div before every code block and reopen it after.
- This file is the exception to the "project files in English" rule, because it is local and for the learner only.

## Do not

- Write the solution: no function bodies, no code beyond file names, function names, env keys and install commands. Say **what** and **where**, leave **how** to the learner.
- Explain the next parts in detail before the current one is done.
- Guess which concepts are new to the learner.
- Commit `docs/current-task.md`.
