# Postman files

| File                                   | What it is                                                                                       |
| -------------------------------------- | ------------------------------------------------------------------------------------------------ |
| `permissions.postman_collection.json`  | Every endpoint called as every role, and the real work of each role. Its tests check the answers |
| `permissions.postman_environment.json` | The variables of that collection, with the passwords left empty                                  |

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

`node scripts/check-postman.js`, from the root of the repo, checks the files in this folder for secrets.
