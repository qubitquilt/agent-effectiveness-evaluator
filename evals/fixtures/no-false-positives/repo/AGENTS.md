# Fixture Agent Guide

This document is full of values that look like paths but are not file
references. None of them may be reported.

- Every package has a README: `packages/*/README.md`
- The HTTP surface lives under `/api/v1/users` and `/api/v1/users/:id`
- The absolute path of the host file is `/etc/hosts`
- The published package is `@acme/design-system`
- The dynamic route is `app/[id]/page.tsx`
- A new surface is created at `apps/<name>/index.ts`
- The file type is `.js`
- The shared file is `shared.ts`
- The shared file is `shared.ts`
- The source of truth is `src/index.ts`
- A link label names the file and the href points at it: [`resources/persona.md`](./packages/thing/resources/persona.md)

```json
{ "command": "pnpm run definitely-not-a-script" }
```

```python
def build():
    subprocess.run(["make", "not-a-target"])
```

```bash
(source .env.local && make local-run)
```

This currently requires git clone as no installer is available. A related
project is set up in its own block:

```bash
git clone https://github.com/someone-else/other-project.git
cd other-project
pnpm run definitely-not-a-script-here
```

## Assumptions

- The fixture repository is the whole system under test.
- No external service is required for the checks in this suite.
