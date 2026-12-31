# Permissions matrix

Who may call each endpoint, and whose data it may touch. Task: P6-T05. The rules come from `docs/02-decisions.md` ("Permissions"), not from the code: a table copied from the code would always agree with it, even where the code is wrong.

**Rule: a task that adds an endpoint adds its row here, its request in the Postman collection, and its operation in `src/docs/operations/`, in the same task.**

## How a request is checked
The order never changes, and the first refusal ends the request.

| Step | Question | Where | Refusal |
|---|---|---|---|
| 1. Authentication | Who are you? | `authenticate` | `401` |
| 2. Role | May this kind of user do this? | `authorize(...roles)` | `403` |
| 3. Input | Is the request well formed? | `validation(...)` | `400` |
| 4. Ownership | Is this thing yours? | the service, inside the query | `404` |

- The auth endpoints also have a rate limiter before step 1: `429`.
- `POST /orders` has one after step 2, for each customer account: `429`.
- Broken JSON (`400`) and a body that is too large (`413`) are refused before step 1, for every caller, because the body is read before any route (`app.js`). These answers say nothing about the data.
- The role is read from the database on every request, never from the token. A new role or a deactivated account counts from the next request.
- Hiding a button is not a permission: anyone can send the request without the screen.

## How to read the table
- **yes:** the guard lets the caller in. The answer can still be `400`, `404` or `409`, for other reasons.
- **401** / **403:** refused before the input is read, so the refusal says nothing about the data.
- **Ownership:**
  - **-** : no owner. The role is the only check. For staff that means every customer's data.
  - **from the token:** the request carries no id, so there is nothing to change to reach someone else.
  - **id + owner:** the caller sends an id, and the service looks it up together with the owner. Someone else's id gets the same `404` as an id that does not exist.

## The matrix
All paths start with `/api/v1`. 67 endpoints. Not counted: the public documentation pages under `/docs`.

### Health
| Endpoint | No token | Customer | Catalog manager | Order operator | Admin | Ownership |
|---|---|---|---|---|---|---|
| `GET /health` | yes | yes | yes | yes | yes | - |

### Auth
| Endpoint | No token | Customer | Catalog manager | Order operator | Admin | Ownership |
|---|---|---|---|---|---|---|
| `POST /auth/register` | yes | yes | yes | yes | yes | - |
| `POST /auth/login` | yes | yes | yes | yes | yes | - |
| `POST /auth/forgot-password` | yes | yes | yes | yes | yes | - |
| `POST /auth/reset-password` | yes | yes | yes | yes | yes | the reset token |
| `PATCH /auth/password` | 401 | yes | yes | yes | yes | from the token |

### Own profile
| Endpoint | No token | Customer | Catalog manager | Order operator | Admin | Ownership |
|---|---|---|---|---|---|---|
| `GET /users/me` | 401 | yes | yes | yes | yes | from the token |
| `PATCH /users/me` | 401 | yes | yes | yes | yes | from the token |

### Delivery addresses
| Endpoint | No token | Customer | Catalog manager | Order operator | Admin | Ownership |
|---|---|---|---|---|---|---|
| `GET /users/me/addresses` | 401 | yes | 403 | 403 | 403 | from the token |
| `POST /users/me/addresses` | 401 | yes | 403 | 403 | 403 | from the token |
| `PATCH /users/me/addresses/:addressId` | 401 | yes | 403 | 403 | 403 | id + owner |
| `DELETE /users/me/addresses/:addressId` | 401 | yes | 403 | 403 | 403 | id + owner |

### Shop (public)
| Endpoint | No token | Customer | Catalog manager | Order operator | Admin | Ownership |
|---|---|---|---|---|---|---|
| `GET /categories` | yes | yes | yes | yes | yes | - |
| `GET /categories/:slug` | yes | yes | yes | yes | yes | - |
| `GET /products` | yes | yes | yes | yes | yes | - |
| `GET /products/:slug` | yes | yes | yes | yes | yes | - |
| `GET /delivery-governorates` | yes | yes | yes | yes | yes | - |

### Cart
| Endpoint | No token | Customer | Catalog manager | Order operator | Admin | Ownership |
|---|---|---|---|---|---|---|
| `GET /cart` | 401 | yes | 403 | 403 | 403 | from the token |
| `DELETE /cart` | 401 | yes | 403 | 403 | 403 | from the token |
| `POST /cart/items` | 401 | yes | 403 | 403 | 403 | from the token |
| `PATCH /cart/items/:variantId` | 401 | yes | 403 | 403 | 403 | id + owner |
| `DELETE /cart/items/:variantId` | 401 | yes | 403 | 403 | 403 | id + owner |

### Checkout and placing an order
| Endpoint | No token | Customer | Catalog manager | Order operator | Admin | Ownership |
|---|---|---|---|---|---|---|
| `POST /checkout/quote` | 401 | yes | 403 | 403 | 403 | id + owner (`addressId` in the body) |
| `POST /orders` | 401 | yes | 403 | 403 | 403 | id + owner (`addressId` in the body) |

### Own orders
| Endpoint | No token | Customer | Catalog manager | Order operator | Admin | Ownership |
|---|---|---|---|---|---|---|
| `GET /users/me/orders` | 401 | yes | 403 | 403 | 403 | from the token |
| `GET /users/me/orders/:id` | 401 | yes | 403 | 403 | 403 | id + owner |
| `POST /users/me/orders/:id/cancel` | 401 | yes | 403 | 403 | 403 | id + owner |

### Own return requests
| Endpoint | No token | Customer | Catalog manager | Order operator | Admin | Ownership |
|---|---|---|---|---|---|---|
| `POST /users/me/orders/:id/return-requests` | 401 | yes | 403 | 403 | 403 | id + owner |
| `GET /users/me/return-requests` | 401 | yes | 403 | 403 | 403 | from the token |

### Staff accounts
| Endpoint | No token | Customer | Catalog manager | Order operator | Admin | Ownership |
|---|---|---|---|---|---|---|
| `POST /admin/users` | 401 | 403 | 403 | 403 | yes | - |
| `GET /admin/users` | 401 | 403 | 403 | 403 | yes | - |
| `PATCH /admin/users/:id/role` | 401 | 403 | 403 | 403 | yes | - |
| `PATCH /admin/users/:id/status` | 401 | 403 | 403 | 403 | yes | - |

### Audit log
| Endpoint | No token | Customer | Catalog manager | Order operator | Admin | Ownership |
|---|---|---|---|---|---|---|
| `GET /admin/audit-logs` | 401 | 403 | 403 | 403 | yes | - |

### Catalog management
| Endpoint | No token | Customer | Catalog manager | Order operator | Admin | Ownership |
|---|---|---|---|---|---|---|
| `GET /admin/categories` | 401 | 403 | yes | 403 | yes | - |
| `POST /admin/categories` | 401 | 403 | yes | 403 | yes | - |
| `PATCH /admin/categories/:id` | 401 | 403 | yes | 403 | yes | - |
| `DELETE /admin/categories/:id` | 401 | 403 | yes | 403 | yes | - |
| `GET /admin/products` | 401 | 403 | yes | 403 | yes | - |
| `POST /admin/products` | 401 | 403 | yes | 403 | yes | - |
| `GET /admin/products/:id` | 401 | 403 | yes | 403 | yes | - |
| `PATCH /admin/products/:id` | 401 | 403 | yes | 403 | yes | - |
| `DELETE /admin/products/:id` | 401 | 403 | yes | 403 | yes | - |
| `POST /admin/products/:id/variants` | 401 | 403 | yes | 403 | yes | - |
| `PATCH /admin/products/:id/variants/:variantId` | 401 | 403 | yes | 403 | yes | - |
| `POST /admin/variants/:variantId/stock-adjustments` | 401 | 403 | yes | 403 | yes | - |

### Shipping zones
| Endpoint | No token | Customer | Catalog manager | Order operator | Admin | Ownership |
|---|---|---|---|---|---|---|
| `GET /admin/shipping-zones` | 401 | 403 | 403 | 403 | yes | - |
| `POST /admin/shipping-zones` | 401 | 403 | 403 | 403 | yes | - |
| `GET /admin/shipping-zones/:id` | 401 | 403 | 403 | 403 | yes | - |
| `PATCH /admin/shipping-zones/:id` | 401 | 403 | 403 | 403 | yes | - |
| `DELETE /admin/shipping-zones/:id` | 401 | 403 | 403 | 403 | yes | - |

### Coupons
| Endpoint | No token | Customer | Catalog manager | Order operator | Admin | Ownership |
|---|---|---|---|---|---|---|
| `GET /admin/coupons` | 401 | 403 | 403 | 403 | yes | - |
| `POST /admin/coupons` | 401 | 403 | 403 | 403 | yes | - |
| `GET /admin/coupons/:id` | 401 | 403 | 403 | 403 | yes | - |
| `PATCH /admin/coupons/:id` | 401 | 403 | 403 | 403 | yes | - |

### Order queue
| Endpoint | No token | Customer | Catalog manager | Order operator | Admin | Ownership |
|---|---|---|---|---|---|---|
| `GET /admin/orders` | 401 | 403 | 403 | yes | yes | - |
| `GET /admin/orders/:id` | 401 | 403 | 403 | yes | yes | - |
| `POST /admin/orders/:id/accept` | 401 | 403 | 403 | yes | yes | - |
| `POST /admin/orders/:id/pack` | 401 | 403 | 403 | yes | yes | - |
| `POST /admin/orders/:id/ship` | 401 | 403 | 403 | yes | yes | - |
| `POST /admin/orders/:id/deliver` | 401 | 403 | 403 | yes | yes | - |
| `POST /admin/orders/:id/mark-paid` | 401 | 403 | 403 | yes | yes | - |
| `POST /admin/orders/:id/cancel` | 401 | 403 | 403 | yes | yes | - |

### Return requests
| Endpoint | No token | Customer | Catalog manager | Order operator | Admin | Ownership |
|---|---|---|---|---|---|---|
| `GET /admin/return-requests` | 401 | 403 | 403 | yes | yes | - |
| `PATCH /admin/return-requests/:id` | 401 | 403 | 403 | yes | yes | - |

### Reports
| Endpoint | No token | Customer | Catalog manager | Order operator | Admin | Ownership |
|---|---|---|---|---|---|---|
| `GET /admin/reports/sales` | 401 | 403 | 403 | 403 | yes | - |
| `GET /admin/reports/low-stock` | 401 | 403 | yes | 403 | yes | - |

Not in the brief's table, and easy to get wrong:
- **The admin is not allowed everywhere.** Addresses, cart, checkout and own orders are for customers only: an admin who wants to buy uses a customer account.
- **The order operator cannot touch stock.** A damaged unit from a cancelled order waits for a catalog manager or an admin (P6-T04). The same for a returned item: the order operator records that it is back, and somebody else puts it in the stock (P7-T04).
- **An admin cannot change their own role or status** (`409`, not `403`: the role is right, the target is not).

## Where ownership is enforced
Steps 1 and 2 can be read in the routes files. Step 4 cannot, so it is listed here.

| Data | Endpoints | Enforced by |
|---|---|---|
| Address | `PATCH` / `DELETE /users/me/addresses/:addressId`, `POST /checkout/quote`, `POST /orders` | `findAddressOrThrow`: searches only inside the current user's own addresses |
| Order | `GET /users/me/orders/:id` | `getMyOrder`: `{ _id, userId }` in one query |
| Order | `POST /users/me/orders/:id/cancel` | `cancelMyOrder`: `userId` in the filter of the update itself |
| Order list | `GET /users/me/orders` | `listMyOrders`: `userId` is always in the filter |
| Return request | `POST /users/me/orders/:id/return-requests` | `requestReturn` reads the order through `getMyOrder`: `{ _id, userId }` in one query |
| Return request list | `GET /users/me/return-requests` | `listMyReturnRequests`: `userId` is always in the filter, so the `orderId` of another customer gives an empty list |
| Cart | every `/cart` endpoint | `userId` in every query. There is no cart id, so "another customer's cart" cannot even be asked for; the nearest case is an item that is only in someone else's cart |
| Profile, password | `/users/me`, `/auth/password` | the id comes from the token |

## How to check it
`postman/permissions.postman_collection.json` sends every row of the matrix as all five callers, then tries another customer's ids, shows that the same requests work for their owner, and does the real work of every role.

**Development database only.** Each run leaves five orders, two return requests, one stopped coupon and their audit entries. The first run also creates four accounts (`permissions.*@example.com`), which later runs use again. The product, categories, address and shipping zone of the run are deleted at the end.

1. Import the two `permissions.*` files of `postman/` into Postman, and choose the environment (the clicks are in `postman/README.md`).
2. Fill in, inside Postman only: `adminEmail` and `adminPassword` (an existing admin), and `testPassword` (at least 8 characters, for the four test accounts; keep the same one for later runs). Never write them into the files.
3. Start the server, then run the **whole collection**, in order.
4. Every test must pass. A failed one names the caller, the expected status and the received one.

- One run logs in 10 times, which is exactly the default limit, and customer A places orders in every run. To run it again within 15 minutes, raise both `AUTH_RATE_LIMIT_MAX` and `ORDER_RATE_LIMIT_MAX` in your own `.env` (for example 100).
- If a run stops near the end, customer B can be left as an order operator or deactivated, and the next run fails at "Log in: customer B". As the admin, set the role back to `customer` and `isActive` to `true`.
- Do not export the environment after a run: it holds real tokens.
- Not covered: a successful password change or reset (they would change the accounts or send an email).
