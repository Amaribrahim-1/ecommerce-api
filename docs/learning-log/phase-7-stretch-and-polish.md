# Learning log: Phase 7 (Stretch and polish)

One entry per task that reached "Ready" in `/review-task`: date, task ID, the most important feedback, concepts learned. Phase 6 is in `phase-6-fulfilment.md`.

<!-- entries are appended below -->

## 2026-12-31 - P7-T01 Order emails

The learner asked the mentor to write the whole task and explain it from zero. Decisions: `docs/02-decisions.md`, "Order emails (P7-T01)".

**The whole task in one story**
- Mona orders two shoes and closes the page. Did it work? When will it come? She knows nothing until she opens the site again.
- Now the store writes to her four times at most: we received your order, it is on its way, it was delivered, or it was cancelled.

**What happens when Mona presses "order", step by step**
1. `placeOrder` starts a transaction: the order is written, the stock goes down, the coupon use is counted, the cart is emptied.
2. The transaction commits. Only now is the order real.
3. `placeOrder` calls `sendOrderEmail` and does **not** wait for it.
4. Mona gets her answer (`201`) at once.
5. In the background, `sendOrderEmail` writes the text and gives it to Resend. If that fails, one line goes into the log and nothing else happens.

**The heart of the task: three questions**

| Question | Answer | What goes wrong otherwise |
|---|---|---|
| When do we send? | after the commit | the order is undone, but Mona already has "we received your order"; or the transaction runs twice and she gets two emails |
| Do we wait for it? | no `await` | Mona waits for Resend, and an error there looks like a failed order |
| Who catches the error? | `sendOrderEmail` itself | nobody does, and an unhandled rejection stops the whole server |

**Questions the learner asked**

| Question | Answer |
|---|---|
| What is an `EventEmitter`, and why not here? | A loudspeaker inside Node: `placeOrder` announces "an order was placed" and does not know who listens. Useful with many listeners (email, SMS, a notification). We have one, so a direct call is easier to follow |
| Which commit do you mean? | The database's, not Git's: the moment the transaction becomes final |
| Without `await` we get a promise. Is that not a problem? | Only when you need the result. The function starts when it is **called**; `await` only makes the next line wait. Here the next line needs the order, which is ready |

**How it is built, file by file**
1. `orderEmail.service.js` (new), everything about the text:
   - `formatMoney`, `dateFormat`: piasters to `EGP 1,001.00`, UTC to Cairo time.
   - `toItemLine`: one line for each item.
   - `ORDER_EMAILS`: a map from the status to its subject and first lines. A status that is not in the map has no email, so no `if` is needed for accepted and packing.
   - `buildOrderEmailText`: puts the whole email together.
   - `describeFailure`: what the log may say.
   - `sendOrderEmail`: the only export. Never rejects.
2. `order.service.js`: calls it in four places (`placeOrder`, `cancelMyOrder`, `cancelOrderAsStaff`, `moveOrder`). `findOrderWithCustomer` is new.
3. `order.routes.js`, `rateLimit.js`, `config/index.js`, `.env.example`: the limit on placing orders.

**Review (`/review-task`, 2026-12-31): "Ready" after fixes.** Done by a reviewer that had not seen how the code was written, and it found what the author had missed:
- **Our own email could be used against people.** Register with somebody else's address, order, cancel, and write a phishing link as the reason: the store sent it, as often as you liked. Fixed: no text of the customer in an email, and a limit on placing orders.
- **A failure after the commit lost the email for ever.** The change was saved, then a simple read failed: `500`, and a second try was refused. Fixed: the read is now inside the transaction.
- **The log hid the reason.** The fake Resend in our test returned the error name that we expected, so the test agreed with our mistake.
- "You pay in cash" was also sent for an order with a total of 0.

**Verification**
- Mentor: 40 checks on a temporary local MongoDB and a fake Resend. **Not** on Atlas and not with a real email.
- Learner still to confirm: register with the address of your Resend account, place an order, and find the email. Then put a wrong `RESEND_API_KEY` in `.env`: the order must still give `201`, with "Order email not sent" in the log.

**Concepts to study**
- **Side effects after commit:** a database can take a change back, the outside world cannot.
- **Fire and forget:** a promise that nobody waits for, and what that asks from the function.
- **Transactional outbox / queue:** how real stores never lose an email.
- **Abuse of a normal feature:** every function was correct, and together they were a spam machine. Ask "who writes this text, and who receives it?".

**Open questions for the learner**
- Move `sendOrderEmail` inside the transaction of `placeOrder`. When does Mona get two emails? When does she get one for an order that does not exist?
- Remove the `try` from `sendOrderEmail` and use a wrong key. What happens to the **next** customer?

**Impact on other tasks**
- P7-T05: a seed that places orders through the services sends emails too.
