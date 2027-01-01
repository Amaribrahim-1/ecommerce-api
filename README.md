# E-commerce API

The backend REST API of an online store with one merchant, built to practise Node.js backend work. It has no user interface: you call it with Postman, or from the web frontend in [ecommerce-web](https://github.com/Amaribrahim-1/ecommerce-web).

**Live:** [the store](https://ecommerce-web-rho-nine.vercel.app) and [the API documentation](https://ecommerce-web-rho-nine.vercel.app/api/v1/docs/). The server is on a free plan and sleeps when nobody uses it, so the first request can take about a minute.

**What it does**

- **Customers** register, log in, reset a forgotten password and save delivery addresses. They browse and search products, fill a cart, ask for a quote (prices, coupon, shipping) and place orders paid by Cash on Delivery. They follow and cancel their orders, and ask to return a delivered item.
- **Staff** have three roles. A catalog manager runs categories, products and stock. An order operator moves orders from accepted to delivered and handles returns. An admin does all of that, plus coupons, shipping zones, staff accounts, reports and the audit log.
- **The hard parts:** two customers cannot buy the same last unit, an order keeps the prices of the moment it was placed, and every amount is calculated on the server.

**Contents:** [Quick start](#quick-start) · [Demo data](#demo-data) · [Using the API](#using-the-api) · [Checks](#checks) · [Project layout](#project-layout) · [Known limitations](#known-limitations) · [Next steps](#next-steps)

## Stack

|                      |                                                                        |
| -------------------- | ---------------------------------------------------------------------- |
| Runtime              | Node.js 24 or newer, JavaScript (ES modules)                           |
| Web                  | Express 5.3, helmet 8.3, cors 2.8, express-rate-limit 8.7, morgan 1.12 |
| Data                 | MongoDB (a replica set) with Mongoose 9.12                             |
| Validation and login | Zod 4.6, jsonwebtoken 9.0, bcrypt 6.0                                  |
| Other                | Resend 6.41 (emails), slugify 1.6                                      |
| API documentation    | swagger-ui-express 5.0, OpenAPI 3.1                                    |
| Development          | nodemon 3.1, ESLint 10.15, Prettier 3.10                               |

`package-lock.json` holds the exact versions.

## Quick start

You need **Node.js 24 or newer** (`node --version`), **Git** and a **MongoDB** database. Docker is not used.

### 1. Get the code

```bash
git clone <repository-url> ecommerce-api
cd ecommerce-api
npm ci
```

### 2. Get a database

**MongoDB Atlas (recommended).** The free cluster is enough, and product search works there. In Atlas, create a cluster, add a database user, allow your IP address, then copy the connection string for Node.js drivers. [Get started with Atlas](https://www.mongodb.com/docs/atlas/getting-started/) shows each step.

**A local MongoDB** also works, with two differences:

- It must run as a **replica set**, because orders use transactions and a standalone server refuses them. One server is enough: start it with `mongod --replSet rs0`, then run `rs.initiate()` once in `mongosh`. ([MongoDB guide](https://www.mongodb.com/docs/manual/tutorial/convert-standalone-to-replica-set/))
- Product search (`?q=`) needs MongoDB Search. Without it, a search answers `500`. Everything else works.

### 3. Create `.env`

```bash
cp .env.example .env
```

Then open `.env` and set these. The other lines already have values that work, and a comment that explains them.

| Key                                           | Value                                                                                                                                                                                                                                                                                                                                           |
| --------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `MONGODB_URI`                                 | Your connection string, **with a database name after the host and before any `?`**: `...mongodb.net/shop?appName=Cluster0`, or `mongodb://127.0.0.1:27017/shop?replicaSet=rs0` for a local one. Without a name, everything goes to a database called `test`. Replace the password placeholder too; special characters in it must be URL-encoded |
| `JWT_SECRET`                                  | A random text. Make one with `node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"`                                                                                                                                                                                                                                         |
| `RESEND_API_KEY`                              | A key from [Resend](https://resend.com). No account yet? With `re_none` the server starts and orders work, but no email arrives and "forgot password" answers `500`                                                                                                                                                                             |
| `AUTH_RATE_LIMIT_MAX`, `ORDER_RATE_LIMIT_MAX` | `100` for both. The default of 10 in 15 minutes is too low for the [checks](#checks)                                                                                                                                                                                                                                                            |
| `SEED_ADMIN_*`                                | Name, email, phone (like `01012345678`) and password (8 to 64 characters) of your admin account                                                                                                                                                                                                                                                 |
| `SEED_DEMO_PASSWORD`                          | One password (8 to 64 characters) for all the demo accounts                                                                                                                                                                                                                                                                                     |

If a password contains `#` or spaces, put it in quotes. `.env` is ignored by Git: never commit it.

### 4. Add the demo data and start

```bash
npm run seed
npm run dev
```

The first seed takes a few seconds on a local database and up to 10 minutes on one that is far away. It prints its progress: let it finish.

The server says `MongoDB connected` and `Server listening on port 4000 (development)`. Leave it running and test it from a second terminal:

```bash
curl http://localhost:4000/api/v1/health
curl http://localhost:4000/api/v1/products
```

In Windows PowerShell 5.1, write `curl.exe` instead of `curl`.

### 5. Log in

In Postman, send `POST http://localhost:4000/api/v1/auth/login` with this JSON body, using your own `SEED_DEMO_PASSWORD`:

```json
{ "email": "delivered+mona@resend.dev", "password": "<SEED_DEMO_PASSWORD>" }
```

You can also try every endpoint in the browser, at [http://localhost:4000/api/v1/docs](http://localhost:4000/api/v1/docs).

The answer has a `token`. Send it with the next requests as the header `Authorization: Bearer <token>`, for example to `GET /api/v1/users/me/orders`. For ready-made requests, import the collection in [`postman/`](postman/README.md).

## Scripts

| Command                                | What it does                                                                                          |
| -------------------------------------- | ----------------------------------------------------------------------------------------------------- |
| `npm run dev`                          | Starts the server and restarts it when a file changes                                                 |
| `npm start`                            | Starts the server                                                                                     |
| `npm run seed`                         | Adds the demo data that is missing                                                                    |
| `npm run seed -- --wipe=<name>`        | **Deletes everything in the database**, then adds the demo data                                       |
| `npm run seed:admin`                   | Creates only the first admin, from `SEED_ADMIN_*`. For a real store, where the demo data has no place |
| `npm run check:docs`                   | Checks the API documentation against the routes, the matrix and the Zod schemas                       |
| `npm run check:race`                   | Shows that simultaneous orders cannot oversell                                                        |
| `npm run lint`, `npm run format:check` | Check the code with ESLint and Prettier. `lint:fix` and `format` also fix it                          |
| `node scripts/check-postman.js`        | Looks for secrets in exported Postman files                                                           |

## Demo data

`npm run seed` needs `SEED_ADMIN_*` and `SEED_DEMO_PASSWORD`. It writes to the database directly, so the server does not have to run. It is for development only: it refuses with `NODE_ENV=production`, and it sends no emails.

### Accounts

| Role            | Email                                                                                                                                               | Password              |
| --------------- | --------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------- |
| Admin           | Your `SEED_ADMIN_EMAIL`                                                                                                                             | `SEED_ADMIN_PASSWORD` |
| Catalog manager | `delivered+catalog@resend.dev`                                                                                                                      | `SEED_DEMO_PASSWORD`  |
| Order operator  | `delivered+operator@resend.dev`                                                                                                                     | `SEED_DEMO_PASSWORD`  |
| Customers       | `delivered+mona@resend.dev`, `delivered+omar@resend.dev`, `delivered+salma@resend.dev`, `delivered+youssef@resend.dev`, `delivered+nour@resend.dev` | `SEED_DEMO_PASSWORD`  |

The addresses end in `@resend.dev` because those are Resend's test addresses, so no real person gets an email. If the database already had an admin, the seed keeps that one and does not create yours. The end of its output says which password each account has.

### What is in the store

- 4 categories and 8 products. One product is hidden, one is sold out and some are low on stock.
- 18 orders, at least one in every status, and 5 return requests, one for each step.
- A cart that Mona left behind.
- 3 shipping zones. **No zone covers Aswan**, where Nour lives, so Nour's checkout answers `409`: that is on purpose.
- 4 coupons:

| Code         | What happens                                                       |
| ------------ | ------------------------------------------------------------------ |
| `DEMO10`     | Works: 10% off, at most 150 EGP, for a subtotal of 500 EGP or more |
| `DEMO75`     | Works: 75 EGP off, for a subtotal of 1,000 EGP or more             |
| `DEMOSPRING` | Refused: expired                                                   |
| `DEMOFIRST2` | Refused: used up                                                   |

### Running it again

- **`npm run seed` again** adds only what is missing.
- **It stopped halfway?** Run it again and it finishes the work. That run may stand still for a minute or two, until MongoDB gives up the interrupted transaction. Do not start two seeds at the same moment.
- **It refuses because other data is in the way?** For example, a product of yours already uses one of its SKUs. Nothing was written. Use an empty database, or wipe this one.
- **The data gets old.** The dates are counted back from the first run, so after some weeks nothing can be returned any more. Wipe to get fresh dates.

### Wiping

```bash
npm run seed -- --wipe=shop
```

> [!WARNING]
> This deletes **everything** in the database, not only the demo data. An admin that was already there goes too.

- The name must be the name of the database in your `MONGODB_URI`. With another name, nothing is deleted.
- The `--` in the middle is needed. Without it, npm keeps the option for itself, prints a warning, and the seed runs without wiping.

## Using the API

Every path starts with `/api/v1`, and staff paths with `/api/v1/admin`. The [permissions matrix](docs/design/permissions-matrix.md) lists all 67 endpoints and who may call each one.

**API documentation (Swagger UI):** with the server running, open [http://localhost:4000/api/v1/docs](http://localhost:4000/api/v1/docs). The raw OpenAPI 3.1 document is at `/api/v1/docs/openapi.json`. To send a request from the page, log in with `POST /auth/login`, paste the token into **Authorize**, then use **Try it out**. It sends real requests and changes real data.

| Topic      | Rule                                                                                                                                                                                                      |
| ---------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Login      | `Authorization: Bearer <token>`. The token lasts `JWT_EXPIRES_IN` (one day). There is no refresh token                                                                                                    |
| Success    | `{ "status": "success", "data": ... }`                                                                                                                                                                    |
| Errors     | `{ "status": "fail", "message": "..." }`, or `"error"` for a problem of the server. An invalid request also has `details`: a list of `{ location, path, message }`. In development there is a `stack` too |
| Lists      | `?page=1&limit=20`, at most 100 a page. The answer adds `meta`: `{ page, limit, total, totalPages }`                                                                                                      |
| Money      | Whole numbers in **piasters**: `15000` is 150 EGP                                                                                                                                                         |
| Dates      | UTC, ISO 8601. Show them in Africa/Cairo                                                                                                                                                                  |
| `PATCH`    | Send only what changes. `null` removes an optional field                                                                                                                                                  |
| Extra keys | Unknown keys in a body are ignored. A price, a total or a role that a customer sends has no effect. A known field that can never change, such as the `sku` of a variant, answers `400`                    |

| Status | Meaning                                                                                      |
| ------ | -------------------------------------------------------------------------------------------- |
| `400`  | The request is invalid                                                                       |
| `401`  | No valid token, or a wrong email or password                                                 |
| `403`  | Your role may not do this, or you log in to a deactivated account (its old token gets `401`) |
| `404`  | Not found, **or it belongs to another customer**                                             |
| `409`  | Valid, but not possible now: out of stock, a duplicate, or a step the order cannot take      |
| `429`  | Too many attempts. Wait, or raise the limit in `.env`                                        |

## Checks

There are no automated tests in this repo yet. These checks replace a part of them. Use a **development database**, because they leave test data behind.

**API documentation.** `npm run check:docs` fails when an endpoint is missing from the documentation or from the matrix, or when a request example no longer passes validation. It needs `.env`, but no running server.

**Roles and ownership.** The Postman collection calls every endpoint as every role: see [`postman/`](postman/README.md).

**Simultaneous orders.** `npm run check:race` sends requests at the same moment: 5 customers want the last unit, then the last use of a coupon, and 5 clicks ship one order. Only one may win each time.

1. Set these in `.env`:

   | Key                                       | Value                                                                                       |
   | ----------------------------------------- | ------------------------------------------------------------------------------------------- |
   | `RACE_BASE_URL`                           | `http://localhost:4000/api/v1`, or your own `PORT`                                          |
   | `RACE_ADMIN_EMAIL`, `RACE_ADMIN_PASSWORD` | An admin, for example the values of `SEED_ADMIN_EMAIL` and `SEED_ADMIN_PASSWORD`            |
   | `RACE_CUSTOMER_PASSWORD`                  | A new password (8 to 64 characters) for the 5 customers it creates. Keep the same one later |
   | `RACE_PRODUCT_ID`                         | The id that `npm run seed` printed in its last line. It changes after a wipe                |

2. With the server running, start it in a second terminal: `npm run check:race`.

Every check must say `PASS`, and the last line is `All scenarios passed.` If you see `429`, one of the two rate limits in `.env` is still at 10: raise it, or wait 15 minutes. `npm run dev` restarts by itself after a change of `.env`; with `npm start` you restart the server yourself.

## Project layout

One application, split into business modules. Each module in `src/modules` holds its own routes, controller, service, model and validation.

```text
src/
  server.js       connects to the database, starts and stops the server
  app.js          the Express app and its middleware
  routes.js       gives every module its path
  config/         reads and checks the environment variables
  common/         shared code: errors, responses, middleware, validators, email
  modules/        auth, users, audit, catalog, shipping, coupons, cart,
                  checkout, orders, returns, reports
  docs/           the OpenAPI document and Swagger UI
scripts/          the seed and the checks
postman/          Postman files, and how to use them
docs/             scope, decisions, design, tasks and learning logs
```

A request passes through **route → validation → controller → service → model**. The business rules are in the services only.

| To read about                             | Open                                                                                                              |
| ----------------------------------------- | ----------------------------------------------------------------------------------------------------------------- |
| What is in and out of the project         | [docs/01-scope.md](docs/01-scope.md)                                                                              |
| Why something is built this way           | [docs/02-decisions.md](docs/02-decisions.md)                                                                      |
| The collections, their fields and indexes | [docs/design/data-model.md](docs/design/data-model.md), and as a diagram [docs/design/erd.md](docs/design/erd.md) |
| The steps of orders, payments and returns | [docs/design/order-state-machine.md](docs/design/order-state-machine.md)                                          |
| Who may do what                           | [docs/design/permissions-matrix.md](docs/design/permissions-matrix.md)                                            |
| How it was built, task by task            | [docs/tasks/00-index.md](docs/tasks/00-index.md) and [docs/learning-log/](docs/learning-log/)                     |

## Known limitations

**Hosting**

- The live copy runs on Render (free plan), with the frontend on Vercel. The site calls the API through its own address, because some networks cannot reach `onrender.com`.
- On the live copy `TRUST_PROXY_HOPS` is `4`, the number of proxies between a visitor of the site and the server. A caller of the Render address has one proxy fewer, so it can send a false `X-Forwarded-For` and avoid the login limit. Strong passwords are the protection there.
- Behind a reverse proxy, set `TRUST_PROXY_HOPS` to the number of proxies. With the default `0`, all visitors look like one address and share one login limit. The limits of `100` in the quick start are for development only: use the defaults.
- The server listens on `localhost` by default. Behind a hosting platform or in a container, set `HOST=0.0.0.0`.
- On a brand-new database, the server accepts requests before MongoDB has finished building the unique indexes. In tests this gap was 0.1 seconds on an idle computer and almost 3 on a busy one. A duplicate that gets in during it also stops that index from ever being built, and the server says nothing. So start the server once and wait a little before the first users come. `npm run seed` waits for the indexes, the server does not.
- The rate limits are counted in the memory of one process. A restart clears them, and two processes count separately.
- Mongoose adds new indexes at start, but never changes or removes an old one. Do that by hand.
- Requests are logged in development only.

**Emails**

- The default sender, `onboarding@resend.dev`, reaches only the owner of the Resend account. For real customers, verify your own domain in Resend and set `EMAIL_FROM`. Until then their order emails are lost, and "forgot password" answers `500` for them.
- An email is tried once. If Resend refuses it or the server stops, it is lost, with only a line in the log.
- Nobody checks that a new customer owns the email address they register with.
- "Forgot password" waits for Resend when the address exists, so the time of the answer can reveal which addresses have an account.

**Orders and returns**

- Payment is Cash on Delivery only. There is no tax, no cart without an account, and a coupon cannot be limited to one use per customer.
- A parcel that the customer refuses has no path: a shipped order can only become delivered.
- The carrier and tracking note cannot be corrected after shipping, and "mark as paid" cannot be undone.
- An approved return can only become received. If the customer never sends the item back, the request stays open.
- A variant that was deleted gets no stock back when its return is received.
- A refund can be confirmed only after the order is marked as paid, and it cannot be undone.
- The API records a refund and its amount, but it moves no money: staff give it back by hand. The delivery fee is not refunded.

**Accounts**

- Registering with an email that has an account says so, which tells a stranger the account exists. Hiding it needs email verification.
- A customer who becomes staff keeps their orders, but cannot see or cancel them while staff. Give a staff member a separate email.
- Two admins who demote each other at the same moment can leave the store with no admin. `npm run seed:admin` creates one again, with an email that has no account yet.
- Several requests at the same moment can pass the limit of 10 addresses, or save two default addresses.

**Search**

- It looks at the product title only, and does not correct typing mistakes.
- On Atlas its index is built in the background, so on a new database `?q=` finds nothing for a short time.

**Audit log**

- Only stock, prices, money, orders, returns, coupons, roles, and adding or deleting a product or a zone are recorded. Creating a staff account, editing or hiding a product, a variant or a category, and changing a zone's name, governorates or status are not.
- Changing a role or the status of an account is recorded just after the change, not together with it, so a crash between the two loses the entry.

**How far it was tested**

- There are no automated tests, as said above.
- The order emails, the reports, the returns, the seed and the permissions collection were first tested on a temporary local MongoDB, with a fake email server.
- Later, on Atlas, these passed too: the permissions collection, the simultaneous-orders check, and orders and a return through the web frontend with every staff role.
- A password reset email arrived through the real Resend, at the address of the Resend account. Order emails to a real inbox are not confirmed.

The reasons behind these choices are in [docs/02-decisions.md](docs/02-decisions.md).

## Next steps

Left out on purpose, until after the first version:

- Online payment: a payment gateway, its webhooks with signature checks, payment attempts, and refunds through the provider
- Holding stock for a customer for a limited time during payment
- Uploading product images (products hold image URLs now)
- Automated tests

Optional extras: [brands, subcategories, reviews and ratings, and a wishlist](docs/tasks/phase-8-optional-extras.md).
