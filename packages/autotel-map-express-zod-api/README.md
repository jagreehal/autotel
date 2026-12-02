# autotel-map-express-zod-api

An [`autotel map`](../autotel-cli#autotel-map) adapter for [express-zod-api](https://github.com/RobinTail/express-zod-api). The built-in Express adapter reads `app.get(...)` calls, and express-zod-api registers routes as keys of a `Routing` object, so without this adapter the map finds no endpoints.

```bash
npm install -D autotel-cli autotel-map-express-zod-api
```

```json
{
  "autotel": {
    "map": {
      "adapter": "autotel-map-express-zod-api",
      "options": {
        "routing": { "file": "src/http/routing.ts", "export": "createRouting" },
        "ambient": true,
        "ignore": ["/health", "/ready"]
      }
    }
  }
}
```

```bash
npx autotel map --check --baseline git:origin/main
```

## Options

| Option           | Default          | Meaning                                                                                                                              |
| ---------------- | ---------------- | ------------------------------------------------------------------------------------------------------------------------------------ |
| `routing.file`   | `src/routing.ts` | The file declaring the `Routing` object, relative to the package.                                                                    |
| `routing.export` | `routing`        | A const holding the object, or a function returning it.                                                                              |
| `ambient`        | `false`          | Every request already gets a span from instrumentation the scan can't see, such as `HttpInstrumentation`, so routes count as traced. |
| `ignore`         | `[]`             | Paths to leave out, such as Kubernetes probes your instrumentation ignores.                                                          |

## What it reads

- Nested objects as path segments: `{ v1: { users: { ':id': endpoint } } }` is `/v1/users/:id`.
- A method as the key (`{ ':id': { get: getUser, delete: deleteUser } }`) or in it (`'post /users': createUser`).
- An endpoint's `method` option, a string or an array; GET when it is absent.
- Endpoints built inline (`users: factory.build({...})`), declared in the same file, or imported.
- Spreads and calls (`...healthRoutes(deps)`, `tracks: trackRoutes(deps)`), followed into the function they name, local or imported by a relative path.

The adapter reads endpoints built with `build()`. Routes registered through `DependsOnMethod` or `ServeStatic` stay off the map.

Checks read the whole file an endpoint is declared in, so a file with several endpoints shares one set of findings.
