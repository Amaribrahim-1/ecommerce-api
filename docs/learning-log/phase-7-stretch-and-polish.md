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

## 2026-12-31 - P7-T02 Sales summary report

The learner asked the mentor to write the whole task and explain it from zero. Decisions: `docs/02-decisions.md`, "Sales summary report (P7-T02)".

**The whole task in one story**
- The owner asks: "How much did we sell in March?" The answer is in thousands of orders, and nobody can add them up by hand.
- They open the sales page and choose the days. That sends one request, and the server adds it all up at that moment. Nothing runs every night and no report is stored.

**The heart of the task: let the database add up**
- The easy way is to load every order of March into Node and loop over them. With 50,000 orders that is a lot of memory and network for eight numbers.
- An **aggregation pipeline** is a line of steps that run inside MongoDB. The result of one step goes into the next:

| Step | What it does | In a shop |
|---|---|---|
| `$match` | keeps only the orders of these days | take March's papers out of the drawer |
| `$group` | makes piles and adds up each pile | one pile for "delivered and paid", one for "cancelled", ... |

- `_id` in `$group` means "make a new pile for each different value of this". Here it holds two values, the order status and the payment status, so there is one pile for each pair.
- What comes back is a few piles, each with its count, total and discount. `getSalesReport` then picks: revenue is the pile "delivered + paid".

**How it is built, file by file**
1. `report.validation.js`, `salesReportQuerySchema`: both dates are required, in order, and at most 366 days apart.
2. `report.service.js`: `sumOf` adds one field over some piles; `getSalesReport` does the steps above.
3. `report.controller.js`, `report.admin.routes.js`, `src/routes.js`: the HTTP side, as in every module.
4. `common/validators/dateRange.js`: "from must not be after to", now in one place instead of three.

**Traps**
- Mongoose turns `"2026-03-01"` into a Date in `find()`, but **not** in `aggregate()`. A text date matches nothing, and there is no error. Zod already made them Dates.
- `$match` must come first, or the index cannot help.
- `0 / 0` is `NaN`, and JSON sends it as `null`. A month without sales needs its own answer: 0.
- A pile that is empty does not exist. So a status without orders must be filled in as 0.

**Review (`/review-task`, 2026-12-31): "Ready" after fixes.** Every number was right. Fixed:
- **A day is not always 24 hours.** 25 April 2026 to 25 April 2027 is 366 days in Cairo, but one hour longer than 366 x 24, because it starts in summer time and ends in winter time. It was refused.
- **The guard was easy to forget.** The router only asked "are you logged in?". A new report without `authorize` was open to customers. Now the router itself keeps them out.
- **Revenue trusted `paid` alone.** Now it asks for `delivered` too.

**Verification**
- Mentor: 32 checks on a temporary local MongoDB; the reviewer's own calculation gave the same numbers. **Not** on Atlas.
- Learner still to confirm in Postman: count a few orders by hand and compare; `400` without `to` and for a reversed range; `403` as a catalog manager.

**Concepts to study**
- **Aggregation pipeline:** `$match`, `$group`, `$sum`, `$cond`. Then write the pipeline again without looking.
- **Calendar days and elapsed hours** are two different things (daylight saving time).
- **Deny by default:** the forgotten case must be the closed one.

**Open questions for the learner**
- An order was placed on 31 March and paid on 2 April. In which month is its revenue? What would change with `paidAt`?
- Why is `totalDiscount / revenue` a wrong number?

**Impact on other tasks**
- P7-T03 is one more route in the same module.

## 2026-12-31 - P7-T03 Low-stock report

The learner asked the mentor to write the whole task and explain it from zero. Decisions: `docs/02-decisions.md`, "Low-stock report (P7-T03)".

**The whole task in one story**
- Sara buys the shoes for the store. She wants to know what is running out **before** it is gone, without opening 300 products.
- She opens "Low stock" and sees the worst first. Nothing tells her by itself: the list is made when she opens the page.

**What happens when Sara opens the page, step by step**
1. The request arrives with `threshold=5`. The router checks that she is an admin or a catalog manager.
2. Which products are hidden? One small query brings only their ids.
3. Which variants are active, have 5 units or fewer, and do **not** belong to those products? Sorted by stock, 20 of them.
4. How many are there in total, for the page numbers? The same filter, counted.
5. The titles of those 20 come in one more query (`populate`).

**Why step 2 exists:** a variant does not know that its product is hidden; that is written on the product. So one of them must be asked first.

**Questions the learner asked**

| Question | Answer |
|---|---|
| Who runs these reports? | The staff member, by opening the page. There is no schedule |
| Who decides the lowest number? | The request. Without one, `LOW_STOCK_THRESHOLD` in `.env`. Without that, 5 |
| Then how does the frontend always send a number? | It has its own 5 in its code, because its list must show a chosen number. Two separate numbers that happen to be equal |

**How it is built, file by file**
1. `report.validation.js`, `lowStockQuerySchema`: the page and the threshold.
2. `report.service.js`: `toLowStockRow` shapes one row; `listLowStockVariants` does the steps above.
3. `report.controller.js`, `report.admin.routes.js`: one of each.
4. `config/index.js`, `.env.example`: `LOW_STOCK_THRESHOLD`.
5. `variant.model.js`: the new index.

**The index, as a phone book**
- `{ isActive, stock, sku }` is a book sorted by active, then by stock, then by SKU. "Active, 5 or fewer, lowest first" is one piece at the beginning of it: open, read 20 lines, stop.
- Without it, MongoDB reads every variant and sorts them itself.
- The order of the fields matters: first the one with a single value, then the one we sort by.

**Traps**
- 100 variants with 3 units each have no fixed order. Without the SKU as a second sort, one can show on two pages and another on none.
- `Number('')` is `0`. An empty setting quietly became "sold out only".
- `if (threshold)` would throw 0 away, and 0 is a real question here.

**Review (`/review-task`, 2026-12-31): "Ready" after fixes.** No wrong row and no wrong total. Fixed:
- **The first version did too much work.** It joined every low variant to its product (`$lookup`), 1,000 of them, to show 20. The comment said "one query, so it is fast". It was one request, but a thousand lookups inside it. Now 6 ms instead of 170 ms with 20,000 variants.
- An empty `LOW_STOCK_THRESHOLD=` was read as 0.

**A lesson from the testing itself:** a check said that the count did not use the new index. The first explanation (an old query plan) was tested and was wrong. The real reason was the test data: all the low rows belonged to one product, which never happens in a store. Measure, and check the explanation too.

**Verification**
- Mentor: 35 checks on a temporary local MongoDB, with the real query plan. **Not** on Atlas.
- Learner still to confirm in Postman: `threshold=5`, then `0`; hide a variant and see it leave the list; `403` as an order operator.

**Concepts to study**
- **Compound index order,** and `explain()`: `IXSCAN` (used an index) and `COLLSCAN` (read everything).
- **One request is not the same as little work:** look at how many documents were read.
- **Stable sorting** for pages.

**Open questions for the learner**
- Why is `{ stock, isActive, sku }` a worse index for this question?
- Sara hides a product. Which of the five steps notices it?

**Impact on other tasks**
- P7-T05: the seed needs some low stock, or this page is empty.

## 2026-12-31 - P7-T04 Return requests

The learner asked the mentor to write the whole task and explain it from zero. Decisions: `docs/02-decisions.md`, "Return requests (P7-T04)".

**The whole task in one story**
- Mona bought 2 pairs of shoes and 1 shirt. One pair is too small, and she wants to give it back.
- She writes which items and why. Hoda, who works in the store, says yes or no. The shoes arrive. Hoda gives the money back by hand.
- The API only **writes down** these steps. It moves no money and puts nothing back in stock.

**Three separate questions, three separate states**

| Question | Field | Values |
|---|---|---|
| Where are the goods? | `status` | requested, approved, rejected, received |
| Where is the money? | `refundStatus` | not_required, pending, refunded_manually |
| What happened to the order? | the order's own fields | never changed here |

With one field for all three, "delivered and paid" would be lost as soon as something came back.

**What happens when Mona presses "return", step by step** (`requestReturn`)
1. `getMyOrder` reads the order with her id in the filter. Another customer's order -> `404`.
2. `ensureReturnable`: is it delivered, and is it not too late? Else `409`.
3. `ensureBought`: is every item in the order, and not more than she bought? Else `400`, with one message for each wrong line.
4. Her earlier requests for this order are read. One still open? `409`.
5. `ensureUnitsLeft`: what came back before + what she asks now must not pass what she bought. Else `409`.
6. The request is saved.

**What happens when Hoda moves it** (`moveReturnRequest`)
1. `PREVIOUS_RETURN_STATUS` says where the request must be now. For `approved` that is `requested`.
2. One update: "find this request **if it is still** `requested`, and make it `approved`".
3. Nothing found? Either it does not exist (`404`) or somebody moved it already (`409`).
4. The audit entry, in the same transaction.
5. `received` also makes the refund `pending`: the shoes are back, so the store owes the money.

**The heart of the task: two people at the same moment**
- Two requests together: both read "nothing is open", both pass the `if`, both are saved. An `if` in JavaScript cannot stop that; a **unique index** can, because the database checks it while it saves.
- The index must allow many closed requests and one open one. A **partial** index does that: it holds only the documents that match a condition.
- One hole is left. Mona asks for 2 of 3 on her phone and on her laptop. The laptop's request is saved, approved and received while the phone's is still on its way. Nothing is open, so the first index says nothing, and 4 of 3 come back. The answer is `numberInOrder`: both want to be "request number 2", and only one can.

**Questions the learner asked**

| Question | Answer |
|---|---|
| What is `flatMap` in `ensureBought`? | `map` must give something for every line; we want only the errors. In `flatMap` each line gives an array, and the arrays are joined: `[]` = "this line is fine, add nothing", `[error]` = add one. It is a filter and a map in one step |
| What does `!order.returnableUntil` mean? | "There is no last day". It happens only when somebody moved the order to delivered by hand. Without this check it would pass, because `new Date() > undefined` is `false` |
| What is `findPage`? | One page of requests plus how many there are in total. Its own function, because the customer's list and the staff's list differ only in the filter |
| What does `moveReturnRequest` do? | The five steps above |

**Review (`/review-task`, 2026-12-31, a reviewer that had not seen the code before): "Ready".** Improved after it:
- A refund could be confirmed for an order whose cash was never recorded. Now `409` until it is marked as paid.
- The number of a request was a count. After one delete by hand the order was locked for ever. Now it is the highest number plus one.
- **An improvement that was taken back:** letting staff reject an approved request. It looked like one word in a list, but it broke "one of two staff members wins". A small change in the allowed moves can open a race.

**Verification**
- Mentor: 155 checks on a temporary local MongoDB; reviewer: 220. **Not** in the Postman app.
- Learner still to confirm in Postman: see the decisions entry.

**Concepts to study**
- **Check, then act:** why the check must be inside the write.
- **Partial unique indexes.**
- **State machines:** a list of the allowed moves, and everything else refused.

**Open questions for the learner**
- A request is `requested` and staff send `received`. What is the answer, and which of the five steps gives it?
- Why does a transaction not solve the phone and laptop story?

**Impact on other tasks**
- Frontend: "Refuse" must ask for a reason, or it gets `400`.

## 2026-12-31 - P7-T05 Full seed script

The learner asked the mentor to write the whole task and explain it from zero. Decisions: `docs/02-decisions.md`, "Full seed script (P7-T05)".

**The whole task in one story**
- Somebody downloads the project. The database is empty: no products, no orders, no accounts. Every page is blank, and there is nothing to try.
- One command, `npm run seed`, plays three months of a small store: people register, buy, cancel and return. After it, every page has something on it.

**What happens when you run it, step by step** (`scripts/seed.js`)
1. Is this production? Then stop.
2. Read the options and the passwords from `.env`. Anything missing stops it here, before the database is touched.
3. Turn the emails off.
4. Connect, and print the name of the database.
5. Wait until the unique indexes are ready.
6. Wipe, only if it was asked with the right name.
7. Look for data that would be in the way. Found some? Say what, and stop with nothing written.
8. Add the accounts, the products with their stock, the delivery zones, the coupons, then the orders.
9. Print who can log in.

**The heart of the task: three ideas**

*1. Go through the front door.* The easy way is to insert 18 orders straight into the database. Then the stock does not go down, the coupon is not counted and the audit log is empty. The seed calls `placeOrder`, `shipOrder` and the others instead, exactly as the API does.

*2. Change the clock, not the dates.* `placeOrder` writes today's date. To get an order from 75 days ago, `runAt(time, action)` makes `new Date()` answer "75 days ago" while the action runs. Every date of that order is then right by itself.

*3. Run it twice, get one store.* A script like that is **idempotent**. Before each thing it asks "is it there already?", and it asks with something that never changes: the email, the SKU, the coupon code.

**Questions the learner asked**

| Question | Answer |
|---|---|
| The frontend already has demo data. What is the difference? | `seed:demo` in the frontend repo adds categories and 30 products, through a running API and an existing staff account. This one starts from nothing and makes a whole store: accounts, zones, coupons, orders of the last 75 days, returns |
| Who has to run it? | Whoever wants the demo store, once for each new database. The app works without it |
| Where? | On a new database (another name at the end of `MONGODB_URI`). On one with other products and zones it finds a clash and stops |

**How it is built, file by file**
1. `seed/data.js`: only data. Change the store here.
2. `seed/clock.js`: `runAt`.
3. `seed/admin.js`, `accounts.js`, `store.js`: people, shelves, zones and coupons.
4. `seed/orders.js`: `STEPS` says for each step when it is due and which service does it; `buildTimeline` puts the steps of all orders in the order of time.
5. `seed/conflicts.js`: reads only.
6. `common/email/sendEmail.js`: `disableEmails`.

**Traps**
- `default: Date.now` in a schema keeps the real clock, because it holds the function itself. `() => new Date()` asks again each time.
- `npm run seed --wipe=shop` without the `--` in the middle: npm takes the option, the script never sees it.
- A killed run leaves an open transaction. The next run may wait up to a minute and a half.

**Review (`/review-task`, 2026-12-31, a reviewer that had not seen the code before): "Ready" after fixes.** No wrong data. Fixed:
- It said "about a minute" and took 8.5 on Atlas, most of it in silence. The code was not slow, the road was long: more than 1,000 requests x 0.36 s. Now it says the truth and shows its progress.
- The same five customers were read about a hundred times. Now once each.
- `SEED_ADMIN_EMAIL` equal to a demo email made a customer an admin.

**Verification**
- Mentor: 1,105 checks and 9 kills on a temporary local MongoDB, then one real run on Atlas.
- Learner still to confirm: run `npm run seed` again on the same database and see "0 added" on every line.

**Concepts to study**
- **Idempotent** scripts.
- **Round trips:** why 1,000 fast requests can be slow.
- **Dry checks first:** find every problem before the first write.

**Open questions for the learner**
- Why are the steps of all the orders sorted by time, and not one order after the other?
- What would go wrong if the wipe deleted the database and not only the documents?

**Impact on other tasks**
- P7-T06: the README explains both commands.

## 2026-12-31 - P7-T06 README, final ERD, Postman export

The learner asked the mentor to write the whole task and explain it from zero. Decisions: `docs/02-decisions.md`, "README, final ERD, Postman export (P7-T06)".

**The whole task in one story**
- A new developer, Karim, gets a link to the project. He has never seen it, and you are asleep.
- He opens the README. In twenty minutes the API must run on his computer, with data in it, and he must know how to log in and what to call.
- Every time he has to ask you something, a sentence is missing.

**What belongs where**

| File | Answers | For |
|---|---|---|
| `README.md` | How do I start? How do I use it? What does not work? | the first hour |
| `docs/design/` | What are the collections, the states, the permissions? | somebody who changes the code |
| `docs/02-decisions.md` | Why is it like this? | somebody who wants to change a rule |
| `postman/README.md` | How do I try the requests? | somebody with Postman open |

**The heart of the task: test the document like code**
- Your computer already has a `.env`, a database with data and packages installed. So you cannot see what the README forgets.
- A **fresh clone** in an empty folder has none of that. Follow the README word by word, and do nothing that is not written.
- It found real holes: the second run of the Postman collection stopped with `429`, because only one of the two rate limits was mentioned.

**The same idea for the diagrams.** A drawing does not complain when the code changes. `data-model.md` still said `passwordResetTokenHash`, and the code has said `resetTokenHash` since Phase 2. A script now read the real schemas and compared every field.

**Secrets**
- A secret in Git stays in the history. Deleting it in a new commit hides it from the page, not from `git log`. The only real fix is to change the secret itself.
- Postman files are the usual way to lose one: a password typed in a request, a token saved in an example.

**Questions the learner asked**

| Question | Answer |
|---|---|
| Is there a Postman collection with all the endpoints, like docs? | `permissions.postman_collection.json` has all 65, but it is a **test**: every endpoint as every role. Postman can show any collection as docs: select it > **Overview** > **View complete documentation** |
| Then what is missing? | A collection made for reading, by topic, with an example answer for each request. That is not made. The learner's own collection is only in their Postman app |

**Review (`/review-task`, 2026-12-31, a reviewer that had not seen the text before): "Ready" after fixes.** Every step worked. Fixed:
- "A database name at the end" of the connection string was wrong when it has options: in `...net/?appName=x/shop` the name is not `shop`, and everything goes to a database called `test`. The name goes **before** the `?`.
- Missing facts: `TRUST_PROXY_HOPS` behind a proxy, and that Resend's test sender reaches only the owner of the account.
- Three sentences in the data model were written as guarantees and were not.
- The Postman check missed a password written inside a script, and names such as `adminPwd`.

**Verification**
- Mentor and reviewer: three walks from a fresh clone on a temporary local MongoDB.
- Learner still to do: export the main collection, and run the permissions collection in the Postman app.

**Concepts to study**
- **Writing for a new reader:** they know nothing that is only in your head.
- **A guarantee or an intention?** "At most 10" is a guarantee only if something refuses the 11th in every case.
- **The parts of a connection string:** user, host, database name, options.

**Open questions for the learner**
- Read the README as Karim. Where would you stop and ask?
- Which of the known limitations would you fix first before real customers use the store, and why?
