# Fixture Agent Guide

Clone this repository and install its dependencies:

```bash
git clone https://github.com/your-username/fixture.git
cd fixture
npm install
```

Run the test suite in watch mode or under coverage:

```bash
npm run test
npm run test:watch
npm run test:coverage
```

A related project is set up in its own block. Its commands belong to
that project, not to this one:

```bash
git clone https://github.com/someone-else/other-project.git
cd other-project
pnpm run not-a-script-here
```

## Assumptions

- The fixture repository is the whole system under test.
- No external service is required for the checks in this suite.
