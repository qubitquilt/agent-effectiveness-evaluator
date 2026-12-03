# Security

## Reporting

Report a vulnerability through the repository's GitHub security advisory form.
Do not open a public issue.

## Credentials

AEE never needs a credential to scan a repository. The Tier 2 pilot reads an
OpenRouter key from an environment variable or a file that only the operator
can read. The key is never written into the repository, never logged, and never
included in a report.
