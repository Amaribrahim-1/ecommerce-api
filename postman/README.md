# Postman files

| File                                     | What it is                                                                                       |
| ---------------------------------------- | ------------------------------------------------------------------------------------------------ |
| `permissions.postman_collection.json`    | Every endpoint called as every role, and the real work of each role. Its tests check the answers |
| `permissions.postman_environment.json`   | The variables of that collection, with the passwords left empty                                  |
| `ecommerce-api.postman_collection.json`  | **Not here yet.** The main collection: the requests used while building the API                  |
| `ecommerce-api.postman_environment.json` | **Not here yet.** The variables of the main collection                                           |

The main collection exists only in the Postman app of the person who built the API. [Export the main collection](#export-the-main-collection) says how to add it. Until then everything here works without it: the permissions collection calls all the endpoints, so it also serves as the list of example requests.

## Use the permissions collection

Use it on a **development database only**. Each run leaves test orders and accounts behind. What exactly it leaves, and what to do when a run stops halfway, is in [the permissions matrix](../docs/design/permissions-matrix.md#how-to-check-it).

1. In your local `.env`, set `AUTH_RATE_LIMIT_MAX=100` and `ORDER_RATE_LIMIT_MAX=100`, then restart the server. One run logs in 10 times, which is all that the default allows in 15 minutes, and a second run places too many orders for the default.
2. In Postman, open a workspace, then select **Use resources or import** > **Import** and drop the two `permissions.*` files there.
3. Choose the environment **E-Commerce permissions check (local)** in the environment selector (top right).
4. Open that environment and fill in three values. Type them in Postman only, never in the files:

   | Variable        | Value                                                                                             |
   | --------------- | ------------------------------------------------------------------------------------------------- |
   | `adminEmail`    | An existing admin, for example your `SEED_ADMIN_EMAIL`                                            |
   | `adminPassword` | The password of that admin                                                                        |
   | `testPassword`  | A new password of 8 to 64 characters for the four test accounts. Keep the same one for later runs |

   `baseUrl` is already `http://localhost:4000/api/v1`. Change it if your `PORT` is different. The requests fill in the other variables (tokens and ids) themselves.

5. Select the collection > **Run**, choose **Functional** and **Local**, then **Start run**. Run the whole collection, in order. Every test must pass.

## Secrets

- A value you type in an environment stays on your computer until you select **Share** on it. **Never share** a password, a token or a key. (Older versions of Postman call the shared value "initial value" and the local one "current value".)
- In a request, always write the name, for example `{{adminPassword}}`, never the password itself.
- After a run the environment holds real tokens. Do not export the environment of the permissions collection again: the file in this folder is already right.

## Export the main collection

**1. Clean it first.** A password typed in a request body, a token in the **Authorization** tab and a saved example response all go into the file. Replace the first two with `{{names}}` and delete examples that show a token.

**2. Export the collection.**

1. Select **Collections** in the sidebar.
2. Next to the main collection, select **View more actions** (the three dots) > **More** > **Export collection**.
3. Choose the reason **Store in a Git repo**. Postman then looks for secrets.
4. If it finds one, select **Move to Vault**. Do not select **Export anyway**.
5. Select **Export Collection** and save the file as `postman/ecommerce-api.postman_collection.json`.

If Postman does not ask for a reason, select **Export JSON** in the window that opens.

**3. Export the environment**, if the main collection uses one.

1. Select **Environments** in the sidebar.
2. Next to the environment, select **View more actions** > **Export**. The file downloads at once.
3. Move it to `postman/ecommerce-api.postman_environment.json`.
4. Open it in the editor. Every password, token and key must have `"value": ""`. Empty the ones that do not.

**4. Check the files before you commit them**, from the root of the repo:

```bash
node scripts/check-postman.js
```

It names the request and the kind of secret, never the value. It must say `nothing found` for every file. It only knows common names and shapes, so also read the change yourself with `git diff --cached` after `git add`.

If a real secret was already committed, deleting it in a new commit is not enough, because it stays in the history. Change the secret itself: a new password, a new API key, a new `JWT_SECRET`.
